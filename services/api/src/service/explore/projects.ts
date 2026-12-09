import {
    and,
    desc,
    eq,
    exists,
    ilike,
    isNull,
    lt,
    or,
    notInArray,
    sql,
    type SQL,
} from "drizzle-orm";
import {
    conversationTable as conversation,
    projectContentTable as content,
    projectContentTranslationTable as translation,
    projectTable as project,
    projectTranslationTargetLanguageTable as target,
} from "@/shared-backend/schema.js";
import { toUnionUndefined } from "@/shared/shared.js";
import { resolvePublicImageUrl } from "@/utils/organizationLogic.js";
import { ZodSupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { getImplicitDefaultDisplayLanguage } from "../projectLanguage.js";
import { discoverableProjectConversation } from "./activity.js";
import {
    projectCreditedToOrganization,
    matchesPublicCredit,
    readProjectCredits,
} from "./organizations.js";
import {
    directoryProject,
    literalSearch,
    olderProject,
    type ProjectPosition,
    type ExploreReader,
} from "./directory.js";

export interface ProjectCursor extends ProjectPosition {
    titleMatch: boolean;
}

export async function readExploreProjects({
    reader,
    scope,
    query,
    organizationSlug,
    cursor,
    limit,
}: {
    reader: ExploreReader;
    scope?: SQL;
    query?: string;
    organizationSlug?: string;
    cursor?: ProjectCursor;
    limit: number;
}) {
    const { db, displayLanguage, baseImageServiceUrl } = reader;
    // The detected project language is a configured target even without a target row.
    // An absent or unsupported source language gets the implicit project default.
    const defaultLanguage = getImplicitDefaultDisplayLanguage();
    const matchesDefault =
        displayLanguage === defaultLanguage
            ? or(
                  isNull(content.sourceLanguageCode),
                  notInArray(
                      content.sourceLanguageCode,
                      ZodSupportedDisplayLanguageCodes.options.filter(
                          (code) => code !== defaultLanguage,
                      ),
                  ),
              )
            : eq(content.sourceLanguageCode, displayLanguage);
    const configuredLanguage = db
        .select({ id: target.id })
        .from(target)
        .where(
            and(
                eq(target.projectId, project.id),
                eq(target.languageCode, displayLanguage),
                isNull(target.deletedAt),
            ),
        );
    const title = sql<string>`coalesce(${translation.translatedTitle}, ${content.title})`;
    const description = sql<
        string | null
    >`case when ${translation.id} is null then ${content.bodyPlainText} else ${translation.translatedBodyPlainText} end`;
    const pattern = query?.trim() ? literalSearch(query) : undefined;
    const globalSearch =
        pattern !== undefined && organizationSlug === undefined;
    const titleMatch = globalSearch
        ? ilike(title, pattern)
        : sql<boolean>`false`;
    const belongsToOrganization =
        organizationSlug === undefined
            ? undefined
            : exists(
                  projectCreditedToOrganization({ db, slug: organizationSlug }),
              );
    const matches = pattern
        ? or(
              ilike(title, pattern),
              ilike(description, pattern),
              globalSearch
                  ? matchesPublicCredit({ reader, pattern })
                  : undefined,
          )
        : undefined;
    const after =
        cursor &&
        (globalSearch
            ? or(
                  lt(titleMatch, cursor.titleMatch),
                  and(eq(titleMatch, cursor.titleMatch), olderProject(cursor)),
              )
            : olderProject(cursor));
    const visible = and(
        eq(conversation.projectId, project.id),
        discoverableProjectConversation(db),
    );
    const rows = await db
        .select({
            projectId: project.id,
            projectSlug: project.slug,
            title,
            description,
            bannerPath: content.bannerPath,
            isFullImagePath: content.bannerIsFullPath,
            createdAt: project.createdAt,
            titleMatch,
            conversationCount: db.$count(conversation, visible),
        })
        .from(project)
        .innerJoin(content, eq(content.id, project.currentContentId))
        .leftJoin(
            translation,
            and(
                eq(translation.projectContentId, content.id),
                eq(translation.displayLanguageCode, displayLanguage),
                eq(translation.sourceKind, "manual"),
                isNull(translation.deletedAt),
                or(matchesDefault, exists(configuredLanguage)),
            ),
        )
        .where(
            and(
                directoryProject(),
                scope,
                belongsToOrganization,
                matches,
                after,
            ),
        )
        .orderBy(
            ...(globalSearch ? [desc(titleMatch)] : []),
            desc(project.createdAt),
            desc(project.id),
        )
        .limit(limit + 1);
    const page = rows.slice(0, limit);
    const creditsByProject = await readProjectCredits({
        reader,
        projectIds: page.map((row) => row.projectId),
    });
    const projects = page.map((row) => ({
        projectSlug: row.projectSlug,
        title: row.title,
        description: toUnionUndefined(row.description),
        createdAt: row.createdAt,
        imageUrl: resolvePublicImageUrl({
            imagePath: row.bannerPath,
            isFullImagePath: row.isFullImagePath,
            baseImageServiceUrl,
        }),
        conversationCount: row.conversationCount,
        credits: creditsByProject.get(row.projectId) ?? [],
    }));
    const last = page.at(-1);
    const nextCursor =
        last && rows.length > limit
            ? {
                  titleMatch: last.titleMatch,
                  createdAt: last.createdAt,
                  projectId: last.projectId,
              }
            : undefined;
    return { projects, nextCursor };
}
