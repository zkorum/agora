import {
    and,
    desc,
    eq,
    exists,
    ilike,
    isNull,
    lt,
    ne,
    or,
    notInArray,
    sql,
    type SQL,
} from "drizzle-orm";
import {
    conversationTable as conversation,
    mediaAssetTable as mediaAsset,
    projectContentTable as content,
    projectContentTranslationTable as translation,
    projectPublicSlugTable as address,
    projectTable as project,
    projectTranslationTargetLanguageTable as target,
} from "@/shared-backend/schema.js";
import {
    managedMediaUrl,
    resolvePublicImageUrl,
} from "@/utils/organizationLogic.js";
import { ZodSupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { getImplicitDefaultDisplayLanguage } from "../projectLanguage.js";
import { resolveProjectBannerGradient } from "../projectBannerGradient.js";
import { readProjectReadingSummaries } from "../projectReadingSummaries.js";
import { discoverableProjectConversation } from "./activity.js";
import { matchesPublicCredit, readProjectCredits } from "./organizations.js";
import {
    directoryProject,
    currentProjectAddress,
    literalSearch,
    olderProject,
    type ProjectPosition,
    type ExploreReader,
} from "./directory.js";

export interface ProjectCursor extends ProjectPosition {
    titleMatch: boolean;
}

export function localizedProjectContent({
    db,
    displayLanguage,
    requirePublicAddress,
}: Pick<ExploreReader, "db" | "displayLanguage" | "requirePublicAddress">) {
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
    return {
        configuredLanguage: or(matchesDefault, exists(configuredLanguage)),
        translationMatch: and(
            eq(translation.projectContentId, content.id),
            eq(translation.displayLanguageCode, displayLanguage),
            or(
                eq(translation.sourceKind, "manual"),
                requirePublicAddress
                    ? and(
                          eq(project.dynamicTranslationEnabled, true),
                          eq(translation.sourceKind, "machine"),
                          sql`${translation.sourceLanguageCode} is not distinct from ${content.sourceLanguageCode}`,
                          or(
                              isNull(content.sourceLanguageCode),
                              ne(content.sourceLanguageCode, displayLanguage),
                          ),
                      )
                    : undefined,
            ),
            isNull(translation.deletedAt),
            or(matchesDefault, exists(configuredLanguage)),
        ),
        title: sql<string>`coalesce(${translation.translatedTitle}, ${content.title})`,
        description: sql<
            string | null
        >`case when ${translation.id} is null then ${content.bodyPlainText} else ${translation.translatedBodyPlainText} end`,
    };
}

export async function readExploreProjects({
    reader,
    scope,
    query,
    searchCredits = true,
    cursor,
    limit,
}: {
    reader: ExploreReader;
    scope?: SQL;
    query?: string;
    searchCredits?: boolean;
    cursor?: ProjectCursor;
    limit: number;
}) {
    const { db, baseImageServiceUrl, mediaOrigin } = reader;
    const { title, description, translationMatch } =
        localizedProjectContent(reader);
    const pattern = query?.trim() ? literalSearch(query) : undefined;
    const titleMatch = pattern ? ilike(title, pattern) : sql<boolean>`false`;
    const matches = pattern
        ? or(
              titleMatch,
              ilike(description, pattern),
              searchCredits
                  ? matchesPublicCredit({ reader, pattern })
                  : undefined,
          )
        : undefined;
    const after =
        cursor &&
        (pattern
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
            projectSlugId: project.slugId,
            publicSlug: address.slug,
            sourceVersion: content.publicId,
            title,
            bannerPath: content.bannerPath,
            bannerGradient: content.bannerGradient,
            isFullImagePath: content.bannerIsFullPath,
            bannerAssetSlugId: mediaAsset.slugId,
            createdAt: project.createdAt,
            titleMatch,
            conversationCount: db.$count(conversation, visible),
        })
        .from(project)
        .innerJoin(content, eq(content.id, project.currentContentId))
        .leftJoin(address, currentProjectAddress)
        .leftJoin(mediaAsset, eq(mediaAsset.id, content.bannerMediaAssetId))
        .leftJoin(translation, translationMatch)
        .where(and(directoryProject(), scope, matches, after))
        .orderBy(
            ...(pattern ? [desc(titleMatch)] : []),
            desc(project.createdAt),
            desc(project.id),
        )
        .limit(limit + 1);
    const page = rows.slice(0, limit);
    const projectIds = page.map((row) => row.projectId);
    const [creditsByProject, summaries] = await Promise.all([
        readProjectCredits({ reader, projectIds }),
        readProjectReadingSummaries({
            db,
            projectIds,
            displayLanguage: reader.displayLanguage,
        }),
    ]);
    const projects = page.map((row) => ({
        projectSlugId: row.projectSlugId,
        publicSlug: row.publicSlug ?? `p_${row.projectSlugId}`,
        sourceVersion: row.sourceVersion,
        title: summaries.get(row.projectId)?.title ?? row.title,
        description: summaries.get(row.projectId)?.description,
        translation: summaries.get(row.projectId)?.translation,
        createdAt: row.createdAt,
        bannerGradient: resolveProjectBannerGradient(row),
        imageUrl: row.bannerAssetSlugId
            ? managedMediaUrl({
                  origin: mediaOrigin,
                  assetSlugId: row.bannerAssetSlugId,
              })
            : resolvePublicImageUrl({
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
                  titleMatch: last.titleMatch === true,
                  createdAt: last.createdAt,
                  projectId: last.projectId,
              }
            : undefined;
    return { projects, nextCursor };
}
