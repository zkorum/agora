import { httpErrors } from "@fastify/sensible";
import { and, eq, exists, isNull, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import {
    projectTable as project,
    projectContentTable as content,
    userTable as account,
} from "@/shared-backend/schema.js";
import { activeManagementAccount } from "../authUtil.js";
import { resolveContentLanguageMetadata } from "../contentLanguageMetadata.js";
import {
    buildConversationLanguageDetectionCorpus,
    buildGoogleConversationLanguageDetectionCorpus,
} from "../conversationLanguage.js";
import { projectManagementMembership } from "../draftManagementAccess.js";
import { htmlToCountedTextWithWarning } from "../richText.js";

interface ProjectLanguageSource {
    projectTitle: string;
    subtitle: string | null;
    bodyPlainText: string;
    useGoogleLanguageDetection: boolean;
}

export function storedProjectBodyText({
    body,
    bodyPlainText,
}: Pick<typeof content.$inferSelect, "body" | "bodyPlainText">) {
    return (
        bodyPlainText ??
        htmlToCountedTextWithWarning({
            html: body ?? "",
            context: "project language settings source body",
        })
    );
}

export async function resolveProjectContentLanguageMetadata({
    projectTitle,
    subtitle,
    bodyPlainText,
    googleCloudCredentials,
    useGoogleLanguageDetection,
}: ProjectLanguageSource & {
    googleCloudCredentials: GoogleCloudCredentials | undefined;
}) {
    const corpus = {
        conversationTitle: projectTitle,
        bodyPlainText: [subtitle ?? "", bodyPlainText]
            .map((text) => text.trim())
            .filter(Boolean)
            .join("\n\n"),
    };
    return await resolveContentLanguageMetadata({
        text: buildConversationLanguageDetectionCorpus(corpus),
        googleText: buildGoogleConversationLanguageDetectionCorpus(corpus),
        googleCloudCredentials,
        useGoogleLanguageDetection,
    });
}

// Detection can call a remote provider. Read only the authorized source fields
// before starting the write and check the actual inputs again inside it. Legacy
// edits can change the text in place without changing the content ID.
export async function prepareProjectLanguage({
    db,
    userId,
    target,
    changes,
    googleCloudCredentials,
}: {
    db: PostgresJsDatabase;
    userId: string;
    target: { projectSlugId: string } | { projectSlug: string };
    changes: {
        projectTitle?: string;
        subtitle?: string | null;
        bodyPlainText?: string;
        dynamicTranslationEnabled?: boolean;
    };
    googleCloudCredentials: GoogleCloudCredentials | undefined;
}) {
    const primary = getPrimaryDatabase(db);
    const managed = "projectSlugId" in target;
    const rows = await primary
        .select({
            id: project.id,
            title: content.title,
            subtitle: content.subtitle,
            body: content.body,
            bodyPlainText: content.bodyPlainText,
            enabled: project.dynamicTranslationEnabled,
        })
        .from(project)
        .leftJoin(
            content,
            and(
                eq(content.id, project.currentContentId),
                isNull(content.deletedAt),
            ),
        )
        .where(
            and(
                managed
                    ? eq(project.slugId, target.projectSlugId)
                    : eq(project.slug, target.projectSlug),
                isNull(project.deletedAt),
                or(
                    projectManagementMembership({ db: primary, userId }),
                    managed
                        ? undefined
                        : exists(
                              primary
                                  .select({ id: account.id })
                                  .from(account)
                                  .where(
                                      and(
                                          eq(account.id, userId),
                                          eq(account.isSiteOrgAdmin, true),
                                          activeManagementAccount(),
                                      ),
                                  ),
                          ),
                ),
            ),
        );
    const row = rows.at(0);
    if (!row) return undefined;
    const projectTitle = changes.projectTitle ?? row.title;
    if (projectTitle === null) return undefined;
    if (managed && changes.projectTitle === undefined && row.enabled)
        return undefined;
    const currentBodyPlainText = storedProjectBodyText(row);
    const source = {
        projectTitle,
        subtitle:
            changes.subtitle === undefined ? row.subtitle : changes.subtitle,
        bodyPlainText: changes.bodyPlainText ?? currentBodyPlainText,
        useGoogleLanguageDetection:
            changes.dynamicTranslationEnabled ?? row.enabled,
    };
    if (
        changes.projectTitle !== undefined &&
        row.title === projectTitle &&
        row.subtitle === source.subtitle &&
        currentBodyPlainText === source.bodyPlainText &&
        (row.enabled || !source.useGoogleLanguageDetection)
    )
        return undefined;
    const metadata = await resolveProjectContentLanguageMetadata({
        ...source,
        googleCloudCredentials,
    });
    return { projectId: row.id, source, metadata };
}

export type PreparedLanguage = Awaited<
    ReturnType<typeof prepareProjectLanguage>
>;

export function checkedProjectLanguage({
    prepared,
    projectId,
    source,
}: {
    prepared: PreparedLanguage;
    projectId: number;
    source: ProjectLanguageSource;
}) {
    if (
        prepared?.projectId !== projectId ||
        prepared.source.projectTitle !== source.projectTitle ||
        prepared.source.subtitle !== source.subtitle ||
        prepared.source.bodyPlainText !== source.bodyPlainText ||
        prepared.source.useGoogleLanguageDetection !==
            source.useGoogleLanguageDetection
    )
        throw httpErrors.conflict("Project language source changed");
    return prepared.metadata;
}
