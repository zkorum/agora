import { httpErrors } from "@fastify/sensible";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import type { z } from "zod";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    currentOpinionSourceCondition,
    readableRankingItemSourceCondition,
} from "@/shared-backend/opinionEligibility.js";
import {
    opinionTable as opinion,
    opinionContentTable as wording,
    opinionModerationTable as moderation,
    rankingItemTable as item,
    rankingItemContentTable as document,
    rankingItemExternalSourceTable as external,
    conversationTable as activity,
    conversationContentTable as description,
    gatheringResponseTable as response,
    gatheringResponseContentTable as version,
    gatheringAnswerTable as answer,
    mediaAssetTable as media,
    organizationTable as organization,
    projectTable as project,
    projectContentTable as content,
    userTable,
    type abuseReportTable,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { abuseTarget } from "@/shared/types/abuse-report.js";
import { publicOrganizationIdentities } from "../explore/organizations.js";
import {
    activeProjectContent,
    publishedConversation,
} from "../participantConversationAccess.js";
import { resolveProjectLink } from "../projectLinks.js";
import { readParticipantProjectOverview } from "../projectPage.js";
import {
    gatheringResponseVisibilityCondition,
    getGatheringPermissions,
    lockGatheringConversation,
} from "../gatheringAccess.js";

type Target = z.infer<typeof abuseTarget>;
export interface Presentation {
    displayLanguage: SupportedDisplayLanguageCodes;
    baseImageServiceUrl: string;
    mediaOrigin: string;
}
type Key = Pick<
    typeof abuseReportTable.$inferInsert,
    | "opinionId"
    | "itemId"
    | "responseId"
    | "projectId"
    | "conversationId"
    | "organizationId"
    | "reportedUserId"
>;
interface Resolved {
    key: Key;
    sourceVersion?: string;
    field: string;
    evidence: object;
    mediaAssetId?: number;
}

function checkVersion({
    actual,
    expected,
}: {
    actual: string;
    expected?: string;
}) {
    if (expected !== undefined && expected !== actual)
        throw httpErrors.conflict("Content changed");
}

async function holdImage({
    tx,
    asset,
}: {
    tx: PostgresTransaction;
    asset: string | number | null;
}) {
    if (asset === null) return undefined;
    const row = (
        await tx
            .select({ id: media.id })
            .from(media)
            .where(
                and(
                    typeof asset === "string"
                        ? eq(media.slugId, asset)
                        : eq(media.id, asset),
                    isNull(media.retiredAt),
                    isNull(media.deletedAt),
                ),
            )
            .for("share")
    ).at(0);
    if (!row) throw httpErrors.conflict("Image changed");
    return row.id;
}

export async function resolveReportTarget({
    tx,
    target,
    userId,
    presentation,
}: {
    tx: PostgresTransaction;
    target: Target;
    userId: string;
    presentation: Presentation;
}): Promise<Resolved> {
    if (target.kind === "organization") {
        const original = (
            await tx
                .select({
                    id: organization.id,
                    language: organization.defaultLanguageCode,
                    displayName: organization.displayName,
                    description: organization.description,
                    websiteUrl: organization.websiteUrl,
                    imagePath: organization.imagePath,
                })
                .from(organization)
                .where(
                    and(
                        eq(organization.slugId, target.organizationSlugId),
                        isNull(organization.deletedAt),
                    ),
                )
                .for("share")
        ).at(0);
        if (!original) throw httpErrors.notFound();
        const org = publicOrganizationIdentities({
            db: tx,
            displayLanguage: presentation.displayLanguage,
        });
        const profile = (
            await tx
                .select()
                .from(org)
                .where(
                    and(
                        eq(org.id, original.id),
                        eq(org.organizationHandle, target.organizationHandle),
                    ),
                )
        ).at(0);
        if (!profile) throw httpErrors.notFound();
        const asset =
            target.field === "logo"
                ? profile.logoSlugId
                : target.field === "cover"
                  ? profile.coverSlugId
                  : null;
        return {
            key: { organizationId: profile.id },
            field: target.field,
            evidence: { original, displayed: profile },
            mediaAssetId: await holdImage({ tx, asset }),
        };
    }
    if (target.kind === "project") {
        const link = await resolveProjectLink({
            db: tx,
            reference: target.projectAddress,
        });
        if (!link) throw httpErrors.notFound();
        const row = (
            await tx
                .select({
                    version: content.publicId,
                    title: content.title,
                    subtitle: content.subtitle,
                    body: content.body,
                    banner: content.bannerPath,
                    asset: content.bannerMediaAssetId,
                })
                .from(project)
                .innerJoin(content, activeProjectContent)
                .where(
                    and(
                        eq(project.id, link.projectId),
                        isNull(project.deletedAt),
                    ),
                )
                .for("share", { of: project })
        ).at(0);
        if (!row) throw httpErrors.notFound();
        checkVersion({ actual: row.version, expected: target.sourceVersion });
        const page = await readParticipantProjectOverview({
            db: tx,
            request: { projectAddress: target.projectAddress },
            baseImageServiceUrl: presentation.baseImageServiceUrl,
            mediaOrigin: presentation.mediaOrigin,
            currentDisplayLanguage: presentation.displayLanguage,
            readerId: userId,
        });
        if (
            page.projectId !== link.projectId ||
            page.project.sourceVersion !== row.version
        )
            throw httpErrors.conflict("Project changed");
        return {
            key: { projectId: link.projectId },
            field: target.field,
            sourceVersion: row.version,
            evidence: { original: row, displayed: page.project },
            mediaAssetId: await holdImage({
                tx,
                asset: target.field === "banner" ? row.asset : null,
            }),
        };
    }
    const subject = target.kind === "user" ? target.origin : target;
    let address;
    if (subject.kind === "projectConversation") {
        const link = await resolveProjectLink({
            db: tx,
            reference: subject.projectAddress,
        });
        if (!link) throw httpErrors.notFound();
        address = and(
            eq(description.publicId, subject.sourceVersion),
            eq(project.id, link.projectId),
        );
    } else address = eq(activity.slugId, subject.conversationSlugId);
    const parent = (
        await tx
            .select({
                id: activity.id,
                version: description.publicId,
                title: description.title,
                body: description.body,
            })
            .from(activity)
            .innerJoin(project, eq(project.id, activity.projectId))
            .innerJoin(content, activeProjectContent)
            .innerJoin(
                description,
                eq(description.id, activity.currentContentId),
            )
            .where(and(address, publishedConversation))
            .for("share", { of: activity })
    ).at(0);
    if (!parent) throw httpErrors.notFound();
    if (
        subject.kind === "conversation" ||
        subject.kind === "projectConversation"
    ) {
        checkVersion({
            actual: parent.version,
            expected: subject.sourceVersion,
        });
        return {
            key: { conversationId: parent.id },
            field: "activity",
            sourceVersion: parent.version,
            evidence: parent,
        };
    }
    function authored(
        row: {
            isSeed: boolean;
            authorId: string | null;
            username: string | null;
            version: string;
        },
        key: Key,
        evidence: object,
    ): Resolved {
        checkVersion({ actual: row.version, expected: subject.sourceVersion });
        if (target.kind === "user") {
            if (
                row.isSeed ||
                !row.authorId ||
                row.authorId === userId ||
                row.username !== target.username
            )
                throw httpErrors.notFound();
            return {
                key: { reportedUserId: row.authorId },
                field: "identity",
                sourceVersion: row.version,
                evidence: {
                    username: row.username,
                    origin: target.origin,
                    content: evidence,
                },
            };
        }
        return { key, field: "content", sourceVersion: row.version, evidence };
    }
    if (subject.kind === "opinion") {
        const row = (
            await tx
                .select({
                    id: opinion.id,
                    authorId: opinion.authorId,
                    isSeed: opinion.isSeed,
                    username: userTable.username,
                    version: wording.publicId,
                    text: wording.content,
                })
                .from(opinion)
                .innerJoin(wording, eq(wording.id, opinion.currentContentId))
                .leftJoin(userTable, eq(userTable.id, opinion.authorId))
                .leftJoin(
                    moderation,
                    and(
                        eq(moderation.opinionId, opinion.id),
                        isNull(moderation.deletedAt),
                    ),
                )
                .where(
                    and(
                        eq(opinion.conversationId, parent.id),
                        eq(opinion.slugId, subject.opinionSlugId),
                        currentOpinionSourceCondition(),
                        or(
                            isNull(moderation.id),
                            ne(moderation.moderationAction, "hide"),
                        ),
                    ),
                )
                .for("share", { of: opinion })
        ).at(0);
        if (!row) throw httpErrors.notFound();
        return authored(
            row,
            { opinionId: row.id },
            { text: row.text, isSeed: row.isSeed },
        );
    }
    if (subject.kind === "gatheringResponse") {
        const gathering = await lockGatheringConversation({
            tx,
            conversationSlugId: subject.conversationSlugId,
            accessMode: "read",
        });
        const access = await getGatheringPermissions({
            tx,
            userId,
            projectId: gathering.projectId,
            projectOnly: true,
        });
        const row = (
            await tx
                .select({
                    id: response.id,
                    authorId: response.authorId,
                    isSeed: response.isSeed,
                    username: userTable.username,
                    version: version.publicId,
                    contentId: version.id,
                })
                .from(response)
                .innerJoin(version, eq(version.id, response.currentContentId))
                .leftJoin(userTable, eq(userTable.id, response.authorId))
                .where(
                    and(
                        eq(response.slugId, subject.responseSlugId),
                        gatheringResponseVisibilityCondition({
                            tx,
                            conversation: gathering,
                            userId,
                            access,
                        }),
                    ),
                )
                .for("share", { of: response })
        ).at(0);
        if (!row) throw httpErrors.notFound();
        const answers = await tx
            .select({ fieldId: answer.fieldId, value: answer.value })
            .from(answer)
            .where(eq(answer.contentId, row.contentId));
        return authored(
            row,
            { responseId: row.id },
            { answers, isSeed: row.isSeed },
        );
    }
    const row = (
        await tx
            .select({
                id: item.id,
                version: document.publicId,
                content: document.content,
                title: document.title,
                body: document.body,
                url: external.externalUrl,
                isSeed: item.isSeed,
            })
            .from(item)
            .innerJoin(document, eq(document.id, item.currentContentId))
            .leftJoin(userTable, eq(userTable.id, item.authorId))
            .leftJoin(external, eq(external.rankingItemId, item.id))
            .where(
                and(
                    eq(item.conversationId, parent.id),
                    eq(item.slugId, subject.itemSlugId),
                    readableRankingItemSourceCondition(),
                    or(isNull(item.moderation), eq(item.moderation, "move")),
                ),
            )
            .for("share", { of: item })
    ).at(0);
    if (!row) throw httpErrors.notFound();
    checkVersion({ actual: row.version, expected: subject.sourceVersion });
    return {
        key: { itemId: row.id },
        field: "content",
        sourceVersion: row.version,
        evidence: row,
    };
}
