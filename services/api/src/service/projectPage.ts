import { httpErrors } from "@fastify/sensible";
import { readSpokenLanguages } from "./language.js";
import {
    projectTranslationRevision,
    readingTranslationControl,
} from "./readingTranslation.js";
import { polisAndBwsCondition } from "./conversationMethodFilter.js";
import {
    and,
    asc,
    desc,
    eq,
    gt,
    inArray,
    isNotNull,
    isNull,
    lt,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationContentTable,
    conversationContentTranslationTable,
    conversationTable,
    conversationTranslationTargetLanguageTable,
    contentTranslationWorkTable,
    mediaAssetTable,
    organizationLocalizationTable,
    organizationTable,
    projectContactTable,
    projectContentBannerLocalizationTable,
    projectContentTable,
    projectContentTranslationTable,
    projectConversationPositionTable,
    projectExternalOrganizationLocalizationTable,
    projectExternalOrganizationTable,
    projectTable,
    projectTranslationTargetLanguageTable,
    rankingConversationConfigTable,
} from "@/shared-backend/schema.js";
import {
    getDisplayLanguageFallbackChain,
    SupportedSpokenLanguageMetadataList,
    ZodSupportedDisplayLanguageCodes,
    type SupportedDisplayLanguageCodes,
    type SupportedSpokenLanguageCodes,
} from "@/shared/languages.js";
import { Dto } from "@/shared/types/dto.js";
import type {
    FetchProjectPageActivitiesRequest,
    FetchProjectPageActivitiesResponse,
    FetchProjectConversationPageRequest,
    FetchProjectConversationPageResponse,
    FetchProjectPageRequest,
    FetchProjectPageResponse,
    ConversationLanguageSettingsSource,
    ProjectPageActivity,
    ProjectPageActivityCursor,
    ProjectPageAttribution,
    ProjectPageContact,
    ProjectPageLanguageOption,
    ProjectPageProject,
    FetchParticipantProjectRequest,
    FetchParticipantProjectResponse,
    FetchParticipantProjectConversationsRequest,
    FetchParticipantProjectConversationsResponse,
    ParticipantProjectConversationCard,
    ParticipantProjectCursor,
} from "@/shared/types/dto.js";
import type {
    ConversationProjectContext,
    LanguageDetectionProvider,
    LocalizedContentTranslationStatus,
    LocalizedProjectContent,
    ProjectDisplayedContent,
} from "@/shared/types/zod.js";
import {
    imagePathToUrl,
    managedMediaUrl,
    resolveOrganizationLogoUrl,
    resolvePublicImageUrl,
} from "@/utils/organizationLogic.js";
import { publicOrganizationIdentities } from "./explore/organizations.js";
import { projectCreditRows } from "./projectPublicCredits.js";
import type { ProjectBannerGradient } from "@/shared/types/project.js";
import { resolveProjectBannerGradient } from "./projectBannerGradient.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import { translationSourceMatchesCurrentSource } from "@/shared-backend/translate.js";
import { buildTranslationMetadata } from "./contentTranslationContent.js";
import {
    type DisplayedContentTranslationControl,
    toDisplayedContent,
} from "./displayContent.js";
import {
    getImplicitDefaultDisplayLanguage,
    resolveOrganizationLocalizationRow,
    type OrganizationLocalizationRow,
} from "./projectLanguage.js";
import { resolvePreferredContentLanguage } from "./contentLanguagePreference.js";
import {
    getConversationOverrideTranslationTargetLanguagePolicy,
    getProjectTranslationTargetLanguagePolicy,
    isConfiguredTranslationTargetLanguage,
    isTranslationAllowedForTarget,
    shouldTranslateContent,
    sourceLanguageToDisplayLanguage,
    type TranslationTargetLanguagePolicy,
} from "./translationLanguageSetting.js";
import {
    fetchConversationDisplayCountsByConversationId,
    type ConversationDisplayCounts,
} from "./conversationDisplayCounts.js";
import {
    countProjectDocuments,
    fetchProjectPageDocuments,
} from "./projectDocumentReader.js";
import {
    effectiveConversationIndexing,
    projectListedForDiscovery,
} from "./conversationDiscovery.js";
import { readPublishedOrderRevision } from "./projectConversationOrderState.js";
import { resolveProjectLink } from "./projectLinks.js";

interface ProjectPageServiceParams {
    db: PostgresJsDatabase;
    baseImageServiceUrl: string;
    mediaOrigin?: string;
}

interface ProjectShellPayload {
    project: ProjectPageProject;
    languageOptions: ProjectPageLanguageOption[];
}

interface ProjectBaseRow {
    projectSlugId: string;
    directoryVisibility: "listed" | "unlisted";
    projectId: number;
    projectContentId: number;
    projectContentPublicId: string;
    projectSlug: string;
    projectTitle: string;
    dynamicTranslationEnabled: boolean;
    subtitle: string | null;
    bodyHtml: string | null;
    bannerPath: string | null;
    bannerGradient: ProjectBannerGradient | null;
    bannerAssetSlugId: string | null;
    bannerIsFullPath: boolean;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
}

type ProjectPageTranslationStatus = Exclude<
    LocalizedContentTranslationStatus,
    "completed"
>;
type ProjectActivityDisplayContent = ProjectPageActivity["displayContent"];
type UnlistedProjectActivity = Extract<
    ProjectPageActivity,
    { isIndexed: false }
>;
interface ProjectActivityContentPresentation {
    displayContent: ProjectActivityDisplayContent;
    alternateContent?: UnlistedProjectActivity["alternateContent"];
}

export interface ProjectContentResolutionProject {
    projectContentPublicId: string;
    projectTitle: string;
    dynamicTranslationEnabled: boolean;
    subtitle: string | null;
    bodyHtml: string | null;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
}

export interface ProjectContentTranslationResolutionRow {
    languageCode: SupportedDisplayLanguageCodes;
    title: string;
    subtitle: string | null;
    body: string | null;
    sourceKind: "manual" | "machine";
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
}

export interface ResolvedProjectContent {
    localizedContent: LocalizedProjectContent;
    originalTitle: string;
    translatedTitle: string | undefined;
}

interface ProjectActivityRow {
    shareWhenClosed: boolean;
    discoveryEnabled: boolean;
    conversationId: number;
    conversationContentId: number;
    conversationContentPublicId: string;
    slugId: string;
    isIndexed: boolean;
    isClosed: boolean;
    createdAt: Date;
    isEdited: boolean;
    conversationType: "polis" | "prioritizing" | "gathering";
    prioritizationType?: "comparisons" | "qv" | null;
    comparisonMethod?: "pairwise" | "bws" | null;
    title: string;
    bodyPlainText: string | null;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    languageSettingsSource: ConversationLanguageSettingsSource;
    dynamicTranslationEnabled: boolean;
}

interface ProjectActivityContentTranslationRow {
    conversationContentId: number;
    displayLanguageCode: SupportedDisplayLanguageCodes;
    translatedTitle: string;
    translatedBody?: string | null;
    translatedBodyPlainText: string | null;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
}

interface ProjectContentTranslationRow extends ProjectContentTranslationResolutionRow {
    projectContentId: number;
}

function optionalText(value: string | null): string | undefined {
    const trimmed = value?.trim();
    return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

function getInitials(displayName: string): string {
    const initials = displayName
        .split(/\s+/u)
        .filter((part) => part !== "")
        .map((part) => part[0])
        .join("")
        .slice(0, 3)
        .toUpperCase();
    return initials === "" ? displayName.slice(0, 1).toUpperCase() : initials;
}

function getAttributionAccentColor({
    role,
}: {
    role: ProjectPageAttribution["role"];
}): string {
    switch (role) {
        case "project_owner":
            return "#5b5ce2";
        case "sponsor":
            return "#177a41";
        case "partner":
            return "#d8639a";
    }
}

function toImageUrl({
    imagePath,
    isFullImagePath,
    baseImageServiceUrl,
}: {
    imagePath: string | null;
    isFullImagePath: boolean;
    baseImageServiceUrl: string;
}): string | undefined {
    return imagePathToUrl({ imagePath, isFullImagePath, baseImageServiceUrl });
}

function languageOptionFor({
    languageCode,
    isProjectSupported,
}: {
    languageCode: SupportedDisplayLanguageCodes;
    isProjectSupported: boolean;
}): ProjectPageLanguageOption {
    const metadata = SupportedSpokenLanguageMetadataList.find(
        (language) => language.code === languageCode,
    );
    return {
        label: metadata?.name ?? languageCode,
        value: languageCode,
        projectSupported: isProjectSupported ? true : undefined,
        searchText: [metadata?.name, metadata?.englishName, languageCode]
            .filter((value): value is string => value !== undefined)
            .join(" "),
        shortLabel: metadata?.name ?? languageCode,
    };
}

function getProjectDefaultDisplayLanguage({
    sourceLanguageCode,
}: {
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
}): SupportedDisplayLanguageCodes {
    return (
        sourceLanguageToDisplayLanguage({ sourceLanguageCode }) ??
        getImplicitDefaultDisplayLanguage()
    );
}

function getLanguageCandidateSet({
    effectiveLanguageCode,
    defaultLanguageCode,
}: {
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
    defaultLanguageCode: SupportedDisplayLanguageCodes;
}): Set<SupportedDisplayLanguageCodes> {
    return new Set([
        ...getDisplayLanguageFallbackChain({
            languageCode: effectiveLanguageCode,
        }),
        defaultLanguageCode,
    ]);
}

async function fetchProjectBaseBySlug({
    db,
    projectSlug,
}: {
    db: PostgresJsDatabase;
    projectSlug: string;
}): Promise<ProjectBaseRow> {
    return await fetchProjectBase({
        db,
        predicate: eq(projectTable.slug, projectSlug),
    });
}

async function fetchProjectBase({
    db,
    predicate,
}: {
    db: PostgresJsDatabase;
    predicate: SQL;
}): Promise<ProjectBaseRow> {
    const rows = await db
        .select({
            projectId: projectTable.id,
            projectSlugId: projectTable.slugId,
            directoryVisibility: projectTable.directoryVisibility,
            projectContentId: projectContentTable.id,
            projectContentPublicId: projectContentTable.publicId,
            projectSlug: projectTable.slug,
            projectTitle: projectTable.title,
            dynamicTranslationEnabled: projectTable.dynamicTranslationEnabled,
            subtitle: projectContentTable.subtitle,
            bodyHtml: projectContentTable.body,
            bannerPath: projectContentTable.bannerPath,
            bannerGradient: projectContentTable.bannerGradient,
            bannerAssetSlugId: mediaAssetTable.slugId,
            bannerIsFullPath: projectContentTable.bannerIsFullPath,
            sourceLanguageCode: projectContentTable.sourceLanguageCode,
            sourceRawLanguageCode: projectContentTable.sourceRawLanguageCode,
            sourceLanguageProvider: projectContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                projectContentTable.sourceLanguageConfidence,
        })
        .from(projectTable)
        .innerJoin(
            projectContentTable,
            eq(projectContentTable.id, projectTable.currentContentId),
        )
        .leftJoin(
            mediaAssetTable,
            eq(mediaAssetTable.id, projectContentTable.bannerMediaAssetId),
        )
        .where(
            and(
                predicate,
                isNull(projectTable.deletedAt),
                isNull(projectContentTable.deletedAt),
            ),
        )
        .limit(1);

    const project = rows.at(0);
    if (project === undefined) throw httpErrors.notFound("Project not found");
    return project;
}

async function fetchProjectBasesByConversationSlug({
    db,
    conversationSlugIds,
}: {
    db: PostgresJsDatabase;
    conversationSlugIds: readonly string[];
}) {
    const uniqueConversationSlugIds = Array.from(new Set(conversationSlugIds));
    if (uniqueConversationSlugIds.length === 0) {
        return [];
    }

    return await db
        .select({
            conversationSlugId: conversationTable.slugId,
            projectId: projectTable.id,
            projectContentId: projectContentTable.id,
            projectContentPublicId: projectContentTable.publicId,
            projectSlug: projectTable.slug,
            projectTitle: projectTable.title,
            dynamicTranslationEnabled: projectTable.dynamicTranslationEnabled,
            subtitle: projectContentTable.subtitle,
            bodyHtml: projectContentTable.body,
            sourceLanguageCode: projectContentTable.sourceLanguageCode,
            sourceRawLanguageCode: projectContentTable.sourceRawLanguageCode,
            sourceLanguageProvider: projectContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                projectContentTable.sourceLanguageConfidence,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .innerJoin(
            projectContentTable,
            eq(projectContentTable.id, projectTable.currentContentId),
        )
        .where(
            and(
                inArray(conversationTable.slugId, uniqueConversationSlugIds),
                isNull(projectTable.autoProvisionedForOrganizationId),
                isNull(projectTable.deletedAt),
                isNull(projectContentTable.deletedAt),
            ),
        );
}

async function fetchProjectTargetLanguages({
    db,
    projectId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
}): Promise<SupportedDisplayLanguageCodes[]> {
    const languagesByProjectId = await fetchProjectTargetLanguagesByProjectId({
        db,
        projectIds: [projectId],
    });
    return languagesByProjectId.get(projectId) ?? [];
}

async function fetchProjectTargetLanguagesByProjectId({
    db,
    projectIds,
}: {
    db: PostgresJsDatabase;
    projectIds: readonly number[];
}): Promise<Map<number, SupportedDisplayLanguageCodes[]>> {
    const uniqueProjectIds = Array.from(new Set(projectIds));
    if (uniqueProjectIds.length === 0) {
        return new Map();
    }

    const rows = await db
        .select({
            projectId: projectTranslationTargetLanguageTable.projectId,
            languageCode: projectTranslationTargetLanguageTable.languageCode,
        })
        .from(projectTranslationTargetLanguageTable)
        .where(
            and(
                inArray(
                    projectTranslationTargetLanguageTable.projectId,
                    uniqueProjectIds,
                ),
                isNull(projectTranslationTargetLanguageTable.deletedAt),
            ),
        );

    const languagesByProjectId = new Map<
        number,
        SupportedDisplayLanguageCodes[]
    >();
    for (const row of rows) {
        const languages = languagesByProjectId.get(row.projectId) ?? [];
        languages.push(row.languageCode);
        languagesByProjectId.set(row.projectId, languages);
    }
    return languagesByProjectId;
}

function buildProjectPageLanguageOptions({
    projectSupportedLanguageCodes,
}: {
    projectSupportedLanguageCodes: readonly SupportedDisplayLanguageCodes[];
}): ProjectPageLanguageOption[] {
    const projectSupportedLanguageSet = new Set(projectSupportedLanguageCodes);
    return ZodSupportedDisplayLanguageCodes.options.map((languageCode) =>
        languageOptionFor({
            languageCode,
            isProjectSupported: projectSupportedLanguageSet.has(languageCode),
        }),
    );
}

function projectOriginalContent(project: ProjectContentResolutionProject) {
    return {
        title: project.projectTitle,
        subtitle: optionalText(project.subtitle),
        bodyHtml: optionalText(project.bodyHtml),
    };
}

function getProjectContentTranslationPolicy({
    project,
    additionalLanguageCodes,
}: {
    project: Pick<
        ProjectContentResolutionProject,
        "dynamicTranslationEnabled" | "sourceLanguageCode"
    >;
    additionalLanguageCodes: readonly SupportedDisplayLanguageCodes[];
}): TranslationTargetLanguagePolicy {
    return getProjectTranslationTargetLanguagePolicy({
        languageSettings: {
            dynamicTranslationEnabled: project.dynamicTranslationEnabled,
            defaultLanguageCode: getProjectDefaultDisplayLanguage({
                sourceLanguageCode: project.sourceLanguageCode,
            }),
            targetLanguageCodes: additionalLanguageCodes,
        },
    });
}

export function selectProjectContentTranslation<
    Row extends Pick<
        ProjectContentTranslationResolutionRow,
        "languageCode" | "sourceKind" | "sourceLanguageCode"
    >,
>({
    project,
    translationRows,
    effectiveLanguageCode,
    additionalLanguageCodes,
}: {
    project: Pick<
        ProjectContentResolutionProject,
        | "dynamicTranslationEnabled"
        | "sourceLanguageCode"
        | "sourceRawLanguageCode"
    >;
    translationRows: readonly Row[];
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
    additionalLanguageCodes: readonly SupportedDisplayLanguageCodes[];
}):
    | { kind: "original"; row: undefined }
    | { kind: "manual"; row: Row }
    | { kind: "machine"; row: Row | undefined } {
    const policy = getProjectContentTranslationPolicy({
        project,
        additionalLanguageCodes,
    });
    const target = { policy, targetLanguageCode: effectiveLanguageCode };
    if (!isConfiguredTranslationTargetLanguage(target)) {
        return { kind: "original", row: undefined };
    }
    const manual = translationRows.find(
        (row) =>
            row.languageCode === effectiveLanguageCode &&
            row.sourceKind === "manual",
    );
    if (manual !== undefined) return { kind: "manual", row: manual };
    if (
        !isTranslationAllowedForTarget(target) ||
        !shouldTranslateContent({
            sourceLanguageCode: project.sourceLanguageCode,
            sourceRawLanguageCode: project.sourceRawLanguageCode,
            targetLanguageCode: effectiveLanguageCode,
        })
    ) {
        return { kind: "original", row: undefined };
    }
    return {
        kind: "machine",
        row: translationRows.find(
            (row) =>
                row.languageCode === effectiveLanguageCode &&
                row.sourceKind === "machine" &&
                translationSourceMatchesCurrentSource({
                    translationSourceLanguageCode: row.sourceLanguageCode,
                    currentSourceLanguageCode: project.sourceLanguageCode,
                }),
        ),
    };
}

export function resolveProjectContentForDisplay({
    project,
    translationRows,
    effectiveLanguageCode,
    additionalLanguageCodes,
    translationStatus,
}: {
    project: ProjectContentResolutionProject;
    translationRows: readonly ProjectContentTranslationResolutionRow[];
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
    additionalLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    translationStatus?: ProjectPageTranslationStatus;
}): ResolvedProjectContent {
    const original = projectOriginalContent(project);
    const selection = selectProjectContentTranslation({
        project,
        translationRows,
        effectiveLanguageCode,
        additionalLanguageCodes,
    });
    if (selection.kind === "manual") {
        const manualRow = selection.row;
        const manualOriginal = {
            title: manualRow.title,
            subtitle: optionalText(manualRow.subtitle),
            bodyHtml: optionalText(manualRow.body),
        };
        return {
            localizedContent: {
                kind: "original_only",
                sourceVersion: project.projectContentPublicId,
                initialMode: "original",
                variants: { original: manualOriginal },
            },
            originalTitle: manualOriginal.title,
            translatedTitle: undefined,
        };
    }

    if (selection.kind === "machine") {
        const machineRow = selection.row;
        if (machineRow !== undefined) {
            const translated = {
                title: machineRow.title,
                subtitle: optionalText(machineRow.subtitle),
                bodyHtml: optionalText(machineRow.body),
            };
            return {
                localizedContent: {
                    kind: "translatable",
                    sourceVersion: project.projectContentPublicId,
                    initialMode: "translated",
                    translation: buildTranslationMetadata({
                        targetLanguageCode: effectiveLanguageCode,
                        sourceMetadata: project,
                        status: "completed",
                    }),
                    variants: { original, translated },
                },
                originalTitle: original.title,
                translatedTitle: translated.title,
            };
        }

        if (translationStatus !== undefined) {
            return {
                localizedContent: {
                    kind: "translatable",
                    sourceVersion: project.projectContentPublicId,
                    initialMode: "original",
                    translation: buildTranslationMetadata({
                        targetLanguageCode: effectiveLanguageCode,
                        sourceMetadata: project,
                        status: translationStatus,
                    }),
                    variants: { original },
                },
                originalTitle: original.title,
                translatedTitle: undefined,
            };
        }
    }

    return {
        localizedContent: {
            kind: "original_only",
            sourceVersion: project.projectContentPublicId,
            initialMode: "original",
            variants: { original },
        },
        originalTitle: original.title,
        translatedTitle: undefined,
    };
}

export function projectContentNeedsTranslationStatus({
    project,
    translationRows,
    effectiveLanguageCode,
    additionalLanguageCodes,
}: {
    project: ProjectContentResolutionProject;
    translationRows: readonly ProjectContentTranslationResolutionRow[];
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
    additionalLanguageCodes: readonly SupportedDisplayLanguageCodes[];
}): boolean {
    const selection = selectProjectContentTranslation({
        project,
        translationRows,
        effectiveLanguageCode,
        additionalLanguageCodes,
    });
    return selection.kind === "machine" && selection.row === undefined;
}

async function fetchResolvedProjectContent({
    db,
    project,
    effectiveLanguageCode,
    additionalLanguageCodes,
}: {
    db: PostgresJsDatabase;
    project: ProjectBaseRow;
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
    additionalLanguageCodes: SupportedDisplayLanguageCodes[];
}): Promise<ResolvedProjectContent> {
    const translationRows = await db
        .select({
            languageCode: projectContentTranslationTable.displayLanguageCode,
            title: projectContentTranslationTable.translatedTitle,
            subtitle: projectContentTranslationTable.translatedSubtitle,
            body: projectContentTranslationTable.translatedBody,
            sourceKind: projectContentTranslationTable.sourceKind,
            sourceLanguageCode:
                projectContentTranslationTable.sourceLanguageCode,
        })
        .from(projectContentTranslationTable)
        .where(
            and(
                eq(
                    projectContentTranslationTable.projectContentId,
                    project.projectContentId,
                ),
                eq(
                    projectContentTranslationTable.displayLanguageCode,
                    effectiveLanguageCode,
                ),
                isNull(projectContentTranslationTable.deletedAt),
            ),
        );

    const translationStatus = projectContentNeedsTranslationStatus({
        project,
        translationRows,
        effectiveLanguageCode,
        additionalLanguageCodes,
    })
        ? await fetchProjectTranslationWorkStatus({
              db,
              projectContentId: project.projectContentId,
              targetLanguageCode: effectiveLanguageCode,
          })
        : undefined;

    return resolveProjectContentForDisplay({
        project,
        translationRows,
        effectiveLanguageCode,
        additionalLanguageCodes,
        translationStatus,
    });
}

async function fetchProjectContentTranslationsByContentId({
    db,
    projectContentIds,
    displayLanguage,
}: {
    db: PostgresJsDatabase;
    projectContentIds: readonly number[];
    displayLanguage: SupportedDisplayLanguageCodes;
}): Promise<Map<number, ProjectContentTranslationResolutionRow[]>> {
    const uniqueProjectContentIds = Array.from(new Set(projectContentIds));
    if (uniqueProjectContentIds.length === 0) {
        return new Map();
    }

    const rows: ProjectContentTranslationRow[] = await db
        .select({
            projectContentId: projectContentTranslationTable.projectContentId,
            languageCode: projectContentTranslationTable.displayLanguageCode,
            title: projectContentTranslationTable.translatedTitle,
            subtitle: projectContentTranslationTable.translatedSubtitle,
            body: projectContentTranslationTable.translatedBody,
            sourceKind: projectContentTranslationTable.sourceKind,
            sourceLanguageCode:
                projectContentTranslationTable.sourceLanguageCode,
        })
        .from(projectContentTranslationTable)
        .where(
            and(
                inArray(
                    projectContentTranslationTable.projectContentId,
                    uniqueProjectContentIds,
                ),
                eq(
                    projectContentTranslationTable.displayLanguageCode,
                    displayLanguage,
                ),
                isNull(projectContentTranslationTable.deletedAt),
            ),
        );

    const rowsByContentId = new Map<
        number,
        ProjectContentTranslationResolutionRow[]
    >();
    for (const row of rows) {
        const projectRows = rowsByContentId.get(row.projectContentId) ?? [];
        projectRows.push({
            languageCode: row.languageCode,
            title: row.title,
            subtitle: row.subtitle,
            body: row.body,
            sourceKind: row.sourceKind,
            sourceLanguageCode: row.sourceLanguageCode,
        });
        rowsByContentId.set(row.projectContentId, projectRows);
    }
    return rowsByContentId;
}

export function toProjectDisplayContent({
    content,
    mode,
    translationAllowed,
    displayLanguage,
    spokenLanguages,
}: {
    content: LocalizedProjectContent;
    mode?: "original" | "translated";
    translationAllowed: boolean;
    displayLanguage: SupportedDisplayLanguageCodes;
    spokenLanguages: SupportedSpokenLanguageCodes[];
}): ProjectDisplayedContent {
    return toDisplayedContent({
        content,
        mode,
        translationAllowed,
        displayLanguage,
        spokenLanguages,
        buildOriginal: ({ original, translationControl }) => ({
            sourceVersion: content.sourceVersion,
            status: "available",
            mode: "original",
            content: original,
            translationControl,
        }),
        buildTranslated: ({ translated, translationControl }) => ({
            sourceVersion: content.sourceVersion,
            status: "available",
            mode: "translated",
            content: translated,
            translationControl,
        }),
        buildUnavailable: ({ status, translationControl }) => ({
            sourceVersion: content.sourceVersion,
            status,
            translationControl,
        }),
    });
}

function toProjectActivityDisplayContent({
    row,
    translation,
    translationPolicy,
    displayLanguage,
    spokenLanguages = [],
    mode,
    canRequestAlternate,
}: {
    row: ProjectActivityRow;
    translation: ProjectActivityContentTranslationRow | undefined;
    translationPolicy: TranslationTargetLanguagePolicy;
    displayLanguage: SupportedDisplayLanguageCodes;
    spokenLanguages?: SupportedSpokenLanguageCodes[];
    mode: "original" | "translated" | undefined;
    canRequestAlternate: boolean;
}): ProjectActivityDisplayContent {
    const toActivityTranslationControl = (
        translationControl: DisplayedContentTranslationControl | null,
    ): DisplayedContentTranslationControl | null =>
        translationControl === null
            ? null
            : {
                  ...translationControl,
                  canRequestAlternate,
              };
    const original = {
        title: row.title,
        bodyPlainText: row.bodyPlainText ?? "",
    };
    const localizedContent =
        translation === undefined
            ? {
                  kind: "translatable" as const,
                  sourceVersion: row.conversationContentPublicId,
                  initialMode: "original" as const,
                  translation: buildTranslationMetadata({
                      targetLanguageCode: displayLanguage,
                      sourceMetadata: {
                          sourceLanguageCode: row.sourceLanguageCode,
                          sourceRawLanguageCode: row.sourceRawLanguageCode,
                          sourceLanguageProvider: null,
                          sourceLanguageConfidence: null,
                      },
                      status: "not_requested",
                  }),
                  variants: { original },
              }
            : {
                  kind: "translatable" as const,
                  sourceVersion: row.conversationContentPublicId,
                  initialMode: "translated" as const,
                  translation: buildTranslationMetadata({
                      targetLanguageCode: translation.displayLanguageCode,
                      sourceMetadata: {
                          sourceLanguageCode: row.sourceLanguageCode,
                          sourceRawLanguageCode: row.sourceRawLanguageCode,
                          sourceLanguageProvider: null,
                          sourceLanguageConfidence: null,
                      },
                      status: "completed",
                  }),
                  variants: {
                      original,
                      translated: {
                          title: translation.translatedTitle,
                          bodyPlainText:
                              translation.translatedBodyPlainText ?? "",
                      },
                  },
              };

    return toDisplayedContent({
        content: localizedContent,
        translationAllowed: isTranslationAllowedForTarget({
            policy: translationPolicy,
            targetLanguageCode: displayLanguage,
        }),
        displayLanguage,
        spokenLanguages,
        mode,
        buildOriginal: ({ original: content, translationControl }) => ({
            sourceVersion: localizedContent.sourceVersion,
            status: "available",
            mode: "original",
            content,
            translationControl:
                toActivityTranslationControl(translationControl),
        }),
        buildTranslated: ({ translated: content, translationControl }) => ({
            sourceVersion: localizedContent.sourceVersion,
            status: "available",
            mode: "translated",
            content,
            translationControl:
                toActivityTranslationControl(translationControl),
        }),
        buildUnavailable: ({ status, translationControl }) => ({
            sourceVersion: localizedContent.sourceVersion,
            status,
            translationControl:
                toActivityTranslationControl(translationControl),
        }),
    });
}

function toProjectActivityContentPresentation({
    row,
    translation,
    translationPolicy,
    displayLanguage,
}: {
    row: ProjectActivityRow;
    translation: ProjectActivityContentTranslationRow | undefined;
    translationPolicy: TranslationTargetLanguagePolicy;
    displayLanguage: SupportedDisplayLanguageCodes;
}): ProjectActivityContentPresentation {
    const displayContent = toProjectActivityDisplayContent({
        row,
        translation,
        translationPolicy,
        displayLanguage,
        mode: undefined,
        canRequestAlternate: row.isIndexed,
    });
    if (
        row.isIndexed ||
        displayContent.status !== "available" ||
        displayContent.translationControl === null
    ) {
        return { displayContent };
    }

    const alternateDisplayContent = toProjectActivityDisplayContent({
        row,
        translation,
        translationPolicy,
        displayLanguage,
        mode: displayContent.translationControl.alternateMode,
        canRequestAlternate: false,
    });
    if (alternateDisplayContent.status !== "available") {
        return {
            displayContent: {
                ...displayContent,
                translationControl: null,
            },
        };
    }

    return {
        displayContent: {
            ...displayContent,
            translationControl: {
                ...displayContent.translationControl,
                canRequestAlternate: true,
            },
        },
        alternateContent: {
            mode: alternateDisplayContent.mode,
            content: alternateDisplayContent.content,
        },
    };
}

export function toProjectPageActivity({
    row,
    translation,
    translationPolicy,
    displayLanguage,
    counts,
}: {
    row: ProjectActivityRow;
    translation: ProjectActivityContentTranslationRow | undefined;
    translationPolicy: TranslationTargetLanguagePolicy;
    displayLanguage: SupportedDisplayLanguageCodes;
    counts: ConversationDisplayCounts | undefined;
}): ProjectPageActivity {
    const presentation = toProjectActivityContentPresentation({
        row,
        translation,
        translationPolicy,
        displayLanguage,
    });
    const activityBase = {
        conversationType: row.conversationType,
        prioritizationType: row.prioritizationType ?? undefined,
        isClosed:
            row.prioritizationType === "qv" && counts !== undefined
                ? counts.isClosed
                : row.isClosed,
        createdAt: row.createdAt,
        isEdited: row.isEdited,
        displayContent: presentation.displayContent,
        stats: {
            opinionCount: counts?.opinionCount ?? 0,
            participantCount: counts?.participantCount ?? 0,
            voteCount: counts?.voteCount ?? 0,
            qvStatsRevision: counts?.qvStatsRevision,
        },
    };
    if (row.isIndexed) {
        return {
            ...activityBase,
            isIndexed: true,
            slugId: row.slugId,
            qvGeneration: counts?.qvLifecycle?.generation,
        };
    }
    if (presentation.alternateContent === undefined) {
        return { ...activityBase, isIndexed: false };
    }
    return {
        ...activityBase,
        isIndexed: false,
        alternateContent: presentation.alternateContent,
    };
}

async function fetchProjectTranslationWorkStatus({
    db,
    projectContentId,
    targetLanguageCode,
}: {
    db: PostgresJsDatabase;
    projectContentId: number;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}): Promise<ProjectPageTranslationStatus> {
    const rows = await db
        .select({ status: contentTranslationWorkTable.status })
        .from(contentTranslationWorkTable)
        .where(
            and(
                eq(contentTranslationWorkTable.sourceKind, "project"),
                eq(
                    contentTranslationWorkTable.projectContentId,
                    projectContentId,
                ),
                eq(
                    contentTranslationWorkTable.displayLanguageCode,
                    targetLanguageCode,
                ),
            ),
        )
        .limit(1);
    const status = rows.at(0)?.status;
    return status === "pending" || status === "running" || status === "failed"
        ? status
        : "not_requested";
}

export async function fetchResolvedBannerImageUrl({
    db,
    project,
    languageCodes,
    baseImageServiceUrl,
    mediaOrigin,
}: {
    db: PostgresJsDatabase;
    project: Pick<
        ProjectBaseRow,
        | "projectContentId"
        | "bannerPath"
        | "bannerIsFullPath"
        | "bannerAssetSlugId"
    >;
    languageCodes: SupportedDisplayLanguageCodes[];
    baseImageServiceUrl: string;
    mediaOrigin?: string;
}): Promise<string | undefined> {
    const bannerRows = await db
        .select({
            languageCode: projectContentBannerLocalizationTable.languageCode,
            bannerPath: projectContentBannerLocalizationTable.bannerPath,
            bannerIsFullPath:
                projectContentBannerLocalizationTable.bannerIsFullPath,
        })
        .from(projectContentBannerLocalizationTable)
        .where(
            and(
                eq(
                    projectContentBannerLocalizationTable.projectContentId,
                    project.projectContentId,
                ),
                inArray(
                    projectContentBannerLocalizationTable.languageCode,
                    languageCodes,
                ),
                isNull(projectContentBannerLocalizationTable.deletedAt),
            ),
        );
    const rowsByLanguage = new Map(
        bannerRows.map((row) => [row.languageCode, row]),
    );
    for (const languageCode of languageCodes) {
        const row = rowsByLanguage.get(languageCode);
        if (!row) continue;
        const url = resolvePublicImageUrl({
            imagePath: row.bannerPath,
            isFullImagePath: row.bannerIsFullPath,
            baseImageServiceUrl,
        });
        if (url) return url;
    }

    if (mediaOrigin !== undefined && project.bannerAssetSlugId !== null)
        return managedMediaUrl({
            origin: mediaOrigin,
            assetSlugId: project.bannerAssetSlugId,
        });

    return resolvePublicImageUrl({
        imagePath: project.bannerPath,
        isFullImagePath: project.bannerIsFullPath,
        baseImageServiceUrl,
    });
}

function rowToActivityCursor({
    row,
}: {
    row: ProjectActivityRow;
}): ProjectPageActivityCursor {
    return {
        isIndexed: row.isIndexed,
        createdAt: row.createdAt,
        conversationId: row.conversationId,
    };
}

function getCreatedBeforeActivityCursorWhereClause({
    activityCursor,
}: {
    activityCursor: ProjectPageActivityCursor | undefined;
}): SQL | undefined {
    if (activityCursor === undefined) {
        return undefined;
    }
    return or(
        lt(conversationTable.createdAt, activityCursor.createdAt),
        and(
            eq(conversationTable.createdAt, activityCursor.createdAt),
            lt(conversationTable.id, activityCursor.conversationId),
        ),
    );
}

function getActivityCursorWhereClause({
    activityCursor,
}: {
    activityCursor: ProjectPageActivityCursor | undefined;
}): SQL | undefined {
    const createdBeforeCursor = getCreatedBeforeActivityCursorWhereClause({
        activityCursor,
    });
    if (activityCursor === undefined || createdBeforeCursor === undefined) {
        return undefined;
    }

    if (activityCursor.isIndexed) {
        return or(
            and(effectiveConversationIndexing(), createdBeforeCursor),
            eq(effectiveConversationIndexing(), false),
        );
    }

    return and(eq(effectiveConversationIndexing(), false), createdBeforeCursor);
}

function getProjectPageConversationWhereClause({
    projectId,
}: {
    projectId: number;
}): SQL | undefined {
    return and(
        eq(conversationTable.projectId, projectId),
        eq(conversationTable.isImporting, false),
        isNull(conversationTable.deletedAt),
        isNotNull(conversationTable.currentContentId),
    );
}

async function fetchProjectActivityRows({
    db,
    polisAndBwsOnly,
    projectId,
    limit,
    activityCursor,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    limit: number;
    polisAndBwsOnly?: boolean;
    activityCursor: ProjectPageActivityCursor | undefined;
}): Promise<ProjectActivityRow[]> {
    if (limit <= 0) {
        return [];
    }
    return await selectProjectActivityRows(db)
        .where(
            and(
                // A Vue slug alone is not a project invitation. A direct
                // activity link can still open that activity independently.
                projectListedForDiscovery(),
                getProjectPageConversationWhereClause({ projectId }),
                getActivityCursorWhereClause({ activityCursor }),
                polisAndBwsOnly ? polisAndBwsCondition(db) : undefined,
            ),
        )
        .orderBy(
            desc(effectiveConversationIndexing()),
            desc(conversationTable.createdAt),
            desc(conversationTable.id),
        )
        .limit(limit);
}

function selectProjectActivityRows(db: PostgresJsDatabase) {
    return db
        .select({
            conversationId: conversationTable.id,
            conversationContentId: conversationContentTable.id,
            conversationContentPublicId: conversationContentTable.publicId,
            slugId: conversationTable.slugId,
            isIndexed: effectiveConversationIndexing(),
            discoveryEnabled: conversationTable.isIndexed,
            shareWhenClosed: conversationTable.shareWhenClosed,
            isClosed: conversationTable.isClosed,
            createdAt: conversationTable.createdAt,
            isEdited: conversationTable.isEdited,
            conversationType: conversationTable.conversationType,
            prioritizationType: conversationTable.prioritizationType,
            comparisonMethod: rankingConversationConfigTable.rankingMode,
            title: conversationContentTable.title,
            bodyPlainText: conversationContentTable.bodyPlainText,
            sourceLanguageCode: conversationContentTable.sourceLanguageCode,
            sourceRawLanguageCode:
                conversationContentTable.sourceRawLanguageCode,
            dynamicTranslationEnabled:
                conversationTable.dynamicTranslationEnabled,
            languageSettingsSource: conversationTable.languageSettingsSource,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .leftJoin(
            rankingConversationConfigTable,
            eq(
                rankingConversationConfigTable.id,
                conversationTable.rankingConfigId,
            ),
        );
}

async function fetchConversationTargetLanguagesByConversationId({
    db,
    conversationIds,
}: {
    db: PostgresJsDatabase;
    conversationIds: readonly number[];
}): Promise<Map<number, SupportedDisplayLanguageCodes[]>> {
    if (conversationIds.length === 0) {
        return new Map();
    }

    const rows = await db
        .select({
            conversationId:
                conversationTranslationTargetLanguageTable.conversationId,
            languageCode:
                conversationTranslationTargetLanguageTable.languageCode,
        })
        .from(conversationTranslationTargetLanguageTable)
        .where(
            and(
                inArray(
                    conversationTranslationTargetLanguageTable.conversationId,
                    [...conversationIds],
                ),
                isNull(conversationTranslationTargetLanguageTable.deletedAt),
            ),
        );

    const languagesByConversationId = new Map<
        number,
        SupportedDisplayLanguageCodes[]
    >();
    for (const row of rows) {
        languagesByConversationId.set(row.conversationId, [
            ...(languagesByConversationId.get(row.conversationId) ?? []),
            row.languageCode,
        ]);
    }
    return languagesByConversationId;
}

async function fetchProjectActivityTranslations({
    db,
    contentIds,
    displayLanguage,
}: {
    db: PostgresJsDatabase;
    contentIds: number[];
    displayLanguage: SupportedDisplayLanguageCodes;
}): Promise<Map<number, ProjectActivityContentTranslationRow>> {
    if (contentIds.length === 0) {
        return new Map();
    }

    const rows = await db
        .select({
            conversationContentId:
                conversationContentTranslationTable.conversationContentId,
            displayLanguageCode:
                conversationContentTranslationTable.displayLanguageCode,
            translatedTitle:
                conversationContentTranslationTable.translatedTitle,
            translatedBodyPlainText:
                conversationContentTranslationTable.translatedBodyPlainText,
            sourceLanguageCode:
                conversationContentTranslationTable.sourceLanguageCode,
        })
        .from(conversationContentTranslationTable)
        .where(
            and(
                inArray(
                    conversationContentTranslationTable.conversationContentId,
                    contentIds,
                ),
                eq(
                    conversationContentTranslationTable.displayLanguageCode,
                    displayLanguage,
                ),
            ),
        );

    const translationsByContentId = new Map<
        number,
        ProjectActivityContentTranslationRow
    >();
    for (const row of rows) {
        translationsByContentId.set(row.conversationContentId, row);
    }
    return translationsByContentId;
}

async function fetchProjectActivities({
    db,
    polisAndBwsOnly,
    projectId,
    projectTranslationPolicy,
    displayLanguage,
    activityLimit,
    activityCursor,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    projectTranslationPolicy: TranslationTargetLanguagePolicy;
    displayLanguage: SupportedDisplayLanguageCodes;
    activityLimit: number;
    polisAndBwsOnly?: boolean;
    activityCursor: ProjectPageActivityCursor | undefined;
}): Promise<FetchProjectPageActivitiesResponse> {
    const rows = await fetchProjectActivityRows({
        db,
        polisAndBwsOnly,
        projectId,
        limit: activityLimit + 1,
        activityCursor,
    });
    const pageRows = rows.slice(0, activityLimit);
    const hasMore = rows.length > activityLimit;

    const [presentations, countsByConversationId] = await Promise.all([
        localizeProjectActivityRows({
            db,
            pageRows,
            displayLanguage,
            projectTranslationPolicy,
        }),
        fetchConversationDisplayCountsByConversationId({
            db,
            conversationIds: pageRows.map((row) => row.conversationId),
        }),
    ]);
    const lastRow = pageRows.at(-1);
    return {
        activities: presentations.map((presentation) =>
            toProjectPageActivity({
                ...presentation,
                displayLanguage,
                counts: countsByConversationId.get(
                    presentation.row.conversationId,
                ),
            }),
        ),
        nextActivityCursor:
            hasMore && lastRow !== undefined
                ? rowToActivityCursor({ row: lastRow })
                : undefined,
    };
}

async function localizeProjectActivityRows({
    db,
    pageRows,
    displayLanguage,
    projectTranslationPolicy,
}: {
    db: PostgresJsDatabase;
    pageRows: ProjectActivityRow[];
    displayLanguage: SupportedDisplayLanguageCodes;
    projectTranslationPolicy: TranslationTargetLanguagePolicy;
}) {
    const projectAllowsTranslation = isTranslationAllowedForTarget({
        policy: projectTranslationPolicy,
        targetLanguageCode: displayLanguage,
    });
    const translationCandidates = pageRows.filter((row) =>
        row.languageSettingsSource === "project_inherited"
            ? projectAllowsTranslation
            : row.dynamicTranslationEnabled,
    );
    const [targetLanguagesByConversationId, translationsByContentId] =
        await Promise.all([
            fetchConversationTargetLanguagesByConversationId({
                db,
                conversationIds: translationCandidates
                    .filter(
                        (row) =>
                            row.languageSettingsSource ===
                            "conversation_override",
                    )
                    .map((row) => row.conversationId),
            }),
            fetchProjectActivityTranslations({
                db,
                contentIds: translationCandidates.map(
                    (row) => row.conversationContentId,
                ),
                displayLanguage,
            }),
        ]);
    return pageRows.map((row) => {
        const translation = translationsByContentId.get(
            row.conversationContentId,
        );
        const freshTranslation =
            translation !== undefined &&
            translationSourceMatchesCurrentSource({
                translationSourceLanguageCode: translation.sourceLanguageCode,
                currentSourceLanguageCode: row.sourceLanguageCode,
            })
                ? translation
                : undefined;
        const detectedTargetLanguageCode = sourceLanguageToDisplayLanguage({
            sourceLanguageCode: row.sourceLanguageCode,
        });
        const translationPolicy =
            row.languageSettingsSource === "project_inherited"
                ? projectTranslationPolicy
                : getConversationOverrideTranslationTargetLanguagePolicy({
                      detectedTargetLanguageCode,
                      multilingualSettings: {
                          dynamicTranslationEnabled:
                              row.dynamicTranslationEnabled,
                          additionalLanguageCodes: (
                              targetLanguagesByConversationId.get(
                                  row.conversationId,
                              ) ?? []
                          ).filter(
                              (code) => code !== detectedTargetLanguageCode,
                          ),
                      },
                  });
        return { row, translation: freshTranslation, translationPolicy };
    });
}

// Internal projection for callers that already authorized this project.
export async function readManagedProjectPresentation({
    db,
    project,
    conversationSlugIds,
    displayLanguage,
}: {
    db: PostgresJsDatabase;
    project: Pick<
        ProjectBaseRow,
        | "projectId"
        | "projectTitle"
        | "sourceLanguageCode"
        | "sourceRawLanguageCode"
        | "dynamicTranslationEnabled"
    > & { projectContentId: number | null };
    conversationSlugIds: string[];
    displayLanguage: SupportedDisplayLanguageCodes;
}) {
    const { projectId, projectContentId } = project;
    const [translations, additionalLanguageCodes, rows] = await Promise.all([
        fetchProjectContentTranslationsByContentId({
            db,
            projectContentIds:
                projectContentId === null ? [] : [projectContentId],
            displayLanguage,
        }),
        fetchProjectTargetLanguages({ db, projectId }),
        conversationSlugIds.length === 0
            ? []
            : selectProjectActivityRows(db).where(
                  and(
                      getProjectPageConversationWhereClause({ projectId }),
                      inArray(conversationTable.slugId, conversationSlugIds),
                  ),
              ),
    ]);
    const selection = selectProjectContentTranslation({
        project,
        translationRows:
            projectContentId === null
                ? []
                : (translations.get(projectContentId) ?? []),
        effectiveLanguageCode: displayLanguage,
        additionalLanguageCodes,
    });
    const presentations = await localizeProjectActivityRows({
        db,
        pageRows: rows,
        displayLanguage,
        projectTranslationPolicy: getProjectContentTranslationPolicy({
            project,
            additionalLanguageCodes,
        }),
    });
    return {
        title: selection.row?.title ?? project.projectTitle,
        conversations: new Map(
            presentations.map((presentation) => {
                const { row } = presentation;
                const display = toProjectActivityDisplayContent({
                    ...presentation,
                    displayLanguage,
                    mode: undefined,
                    canRequestAlternate: false,
                });
                return [
                    row.slugId,
                    {
                        conversationSlugId: row.slugId,
                        isIndexed: row.discoveryEnabled,
                        shareWhenClosed: row.shareWhenClosed,
                        title:
                            display.status === "available"
                                ? display.content.title
                                : row.title,
                        conversationType: row.conversationType,
                        prioritizationMethod:
                            row.prioritizationType === "qv"
                                ? "qv"
                                : (row.comparisonMethod ?? undefined),
                        status: row.isClosed ? "closed" : "open",
                    } satisfies z.infer<
                        typeof Dto.getProjectManagementOverviewResponse
                    >["conversations"][number],
                ];
            }),
        ),
    };
}

async function assertVisibleProjectConversation({
    db,
    polisAndBwsOnly,
    projectId,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    conversationSlugId: string;
    polisAndBwsOnly?: boolean;
}): Promise<void> {
    const rows = await db
        .select({ conversationId: conversationTable.id })
        .from(conversationTable)
        .where(
            and(
                getProjectPageConversationWhereClause({ projectId }),
                eq(conversationTable.slugId, conversationSlugId),
                polisAndBwsOnly ? polisAndBwsCondition(db) : undefined,
            ),
        )
        .limit(1);

    if (rows.at(0) === undefined) {
        throw httpErrors.notFound("Project conversation not found");
    }
}

interface ProjectCountParams {
    db: PostgresJsDatabase;
    polisAndBwsOnly?: boolean;
    projectId: number;
}

export async function fetchProjectAggregateCounts(params: ProjectCountParams) {
    const { totals } = await readProjectDisplayCounts(params);
    return totals;
}

async function readProjectDisplayCounts({
    db,
    polisAndBwsOnly,
    projectId,
}: ProjectCountParams) {
    const rows = await db
        .select({
            conversationId: conversationTable.id,
        })
        .from(conversationTable)
        .where(
            and(
                getProjectPageConversationWhereClause({ projectId }),
                polisAndBwsOnly ? polisAndBwsCondition(db) : undefined,
            ),
        );
    const conversationIds = rows.map((row) => row.conversationId);
    const countsByConversationId =
        await fetchConversationDisplayCountsByConversationId({
            db,
            conversationIds,
        });
    let participationCount = 0;
    let voteCount = 0;
    for (const counts of countsByConversationId.values()) {
        participationCount += counts.participantCount;
        voteCount += counts.voteCount;
    }
    return {
        totals: { activityCount: rows.length, participationCount, voteCount },
        countsByConversationId,
    };
}

function resolveLocalizationRow({
    defaultRow,
    additionalRows,
    effectiveLanguageCode,
}: {
    defaultRow: OrganizationLocalizationRow;
    additionalRows: readonly OrganizationLocalizationRow[];
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
}): OrganizationLocalizationRow {
    return resolveOrganizationLocalizationRow({
        defaultRow,
        additionalRows,
        effectiveLanguageCode,
    });
}

export async function fetchProjectAttributions({
    db,
    projectId,
    effectiveLanguageCode,
    defaultLanguageCode,
    baseImageServiceUrl,
    publicIdentityOrigin,
    source,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
    defaultLanguageCode: SupportedDisplayLanguageCodes;
    baseImageServiceUrl: string;
    publicIdentityOrigin?: string;
    source?: "public" | "explicit";
}): Promise<
    (ProjectPageAttribution & {
        organizationHandle?: string;
        organizationSlugId?: string;
    })[]
> {
    const languageCandidates = Array.from(
        getLanguageCandidateSet({ effectiveLanguageCode, defaultLanguageCode }),
    );
    const identity =
        publicIdentityOrigin === undefined
            ? undefined
            : publicOrganizationIdentities({
                  db,
                  displayLanguage: effectiveLanguageCode,
              });
    const credit = projectCreditRows({ db, source });
    const credits = db
        .select({
            role: credit.role,
            sortOrder: credit.sortOrder,
            organizationId: organizationTable.id,
            organizationHandle: identity?.organizationHandle ?? sql<null>`null`,
            organizationSlugId: identity?.organizationSlugId ?? sql<null>`null`,
            logoSlugId: identity?.logoSlugId ?? sql<null>`null`,
            publicLogoPath: identity?.imagePath ?? sql<null>`null`,
            publicLogoIsFullPath: identity?.isFullImagePath ?? sql<null>`null`,
            organizationDefaultLanguageCode:
                organizationTable.defaultLanguageCode,
            organizationDisplayName: organizationTable.displayName,
            organizationDescription: organizationTable.description,
            organizationWebsiteUrl: organizationTable.websiteUrl,
            organizationImagePath: organizationTable.imagePath,
            organizationIsFullImagePath: organizationTable.isFullImagePath,
            organizationLocalizationLanguageCode:
                organizationLocalizationTable.languageCode,
            organizationLocalizationDisplayName:
                organizationLocalizationTable.displayName,
            organizationLocalizationDescription:
                organizationLocalizationTable.description,
            organizationLocalizationWebsiteUrl:
                organizationLocalizationTable.websiteUrl,
            organizationLocalizationImagePath:
                organizationLocalizationTable.imagePath,
            organizationLocalizationIsFullImagePath:
                organizationLocalizationTable.isFullImagePath,
            externalOrganizationId: projectExternalOrganizationTable.id,
            externalDefaultLanguageCode:
                projectExternalOrganizationTable.defaultLanguageCode,
            externalDisplayName: projectExternalOrganizationTable.displayName,
            externalDescription: projectExternalOrganizationTable.description,
            externalWebsiteUrl: projectExternalOrganizationTable.websiteUrl,
            externalImagePath: projectExternalOrganizationTable.imagePath,
            externalLogoSlugId: mediaAssetTable.slugId,
            externalIsFullImagePath:
                projectExternalOrganizationTable.isFullImagePath,
            externalLocalizationLanguageCode:
                projectExternalOrganizationLocalizationTable.languageCode,
            externalLocalizationDisplayName:
                projectExternalOrganizationLocalizationTable.displayName,
            externalLocalizationDescription:
                projectExternalOrganizationLocalizationTable.description,
            externalLocalizationWebsiteUrl:
                projectExternalOrganizationLocalizationTable.websiteUrl,
            externalLocalizationImagePath:
                projectExternalOrganizationLocalizationTable.imagePath,
            externalLocalizationIsFullImagePath:
                projectExternalOrganizationLocalizationTable.isFullImagePath,
        })
        .from(credit)
        .leftJoin(
            organizationTable,
            eq(organizationTable.id, credit.organizationId),
        )
        .leftJoin(
            organizationLocalizationTable,
            and(
                eq(
                    organizationLocalizationTable.organizationId,
                    organizationTable.id,
                ),
                inArray(
                    organizationLocalizationTable.languageCode,
                    languageCandidates,
                ),
            ),
        )
        .leftJoin(
            projectExternalOrganizationTable,
            eq(
                projectExternalOrganizationTable.id,
                credit.externalOrganizationId,
            ),
        )
        .leftJoin(
            mediaAssetTable,
            eq(
                mediaAssetTable.id,
                projectExternalOrganizationTable.logoMediaAssetId,
            ),
        )
        .leftJoin(
            projectExternalOrganizationLocalizationTable,
            and(
                eq(
                    projectExternalOrganizationLocalizationTable.externalOrganizationId,
                    projectExternalOrganizationTable.id,
                ),
                inArray(
                    projectExternalOrganizationLocalizationTable.languageCode,
                    languageCandidates,
                ),
                isNull(projectExternalOrganizationLocalizationTable.deletedAt),
            ),
        );
    const rows = await (
        identity
            ? credits.leftJoin(identity, eq(identity.id, organizationTable.id))
            : credits
    )
        .where(
            and(
                eq(credit.projectId, projectId),
                publicIdentityOrigin === undefined
                    ? undefined
                    : and(
                          isNull(organizationTable.deletedAt),
                          isNull(projectExternalOrganizationTable.deletedAt),
                      ),
            ),
        )
        .orderBy(credit.role, credit.sortOrder);

    const grouped = new Map<string, (typeof rows)[number][]>();
    for (const row of rows) {
        const id = row.organizationId ?? row.externalOrganizationId;
        if (id === null) {
            continue;
        }
        const key = `${row.role}:${row.organizationId === null ? "external" : "organization"}:${String(id)}`;
        grouped.set(key, [...(grouped.get(key) ?? []), row]);
    }

    const attributions: (ProjectPageAttribution & {
        organizationHandle?: string;
        organizationSlugId?: string;
    })[] = [];
    for (const groupRows of grouped.values()) {
        const row = groupRows[0];
        const defaultRow: OrganizationLocalizationRow =
            row.organizationId !== null
                ? {
                      languageCode:
                          row.organizationDefaultLanguageCode ??
                          defaultLanguageCode,
                      displayName: row.organizationDisplayName ?? "",
                      description: row.organizationDescription ?? "",
                      websiteUrl: row.organizationWebsiteUrl,
                      imagePath: row.organizationImagePath,
                      isFullImagePath: row.organizationIsFullImagePath ?? false,
                  }
                : {
                      languageCode:
                          row.externalDefaultLanguageCode ??
                          defaultLanguageCode,
                      displayName: row.externalDisplayName ?? "",
                      description: row.externalDescription ?? "",
                      websiteUrl: row.externalWebsiteUrl,
                      imagePath: row.externalImagePath,
                      isFullImagePath: row.externalIsFullImagePath ?? false,
                  };
        const additionalRows: OrganizationLocalizationRow[] = groupRows.flatMap(
            (candidate) => {
                if (row.organizationId !== null) {
                    return candidate.organizationLocalizationLanguageCode ===
                        null
                        ? []
                        : [
                              {
                                  languageCode:
                                      candidate.organizationLocalizationLanguageCode,
                                  displayName:
                                      candidate.organizationLocalizationDisplayName ??
                                      "",
                                  description:
                                      candidate.organizationLocalizationDescription ??
                                      "",
                                  websiteUrl:
                                      candidate.organizationLocalizationWebsiteUrl,
                                  imagePath:
                                      candidate.organizationLocalizationImagePath,
                                  isFullImagePath:
                                      candidate.organizationLocalizationIsFullImagePath ??
                                      false,
                              },
                          ];
                }
                return candidate.externalLocalizationLanguageCode === null
                    ? []
                    : [
                          {
                              languageCode:
                                  candidate.externalLocalizationLanguageCode,
                              displayName:
                                  candidate.externalLocalizationDisplayName ??
                                  "",
                              description:
                                  candidate.externalLocalizationDescription ??
                                  "",
                              websiteUrl:
                                  candidate.externalLocalizationWebsiteUrl,
                              imagePath:
                                  candidate.externalLocalizationImagePath,
                              isFullImagePath:
                                  candidate.externalLocalizationIsFullImagePath ??
                                  false,
                          },
                      ];
            },
        );
        const resolved = resolveLocalizationRow({
            defaultRow,
            additionalRows,
            effectiveLanguageCode,
        });
        let imageUrl = toImageUrl({ ...resolved, baseImageServiceUrl });
        let description = optionalText(resolved.description);
        if (
            publicIdentityOrigin !== undefined &&
            row.organizationHandle !== null
        ) {
            imageUrl = resolveOrganizationLogoUrl({
                mediaOrigin: publicIdentityOrigin,
                logoSlugId: row.logoSlugId,
                imagePath: row.publicLogoPath,
                isFullImagePath: row.publicLogoIsFullPath ?? false,
                baseImageServiceUrl,
            });
        } else if (
            publicIdentityOrigin !== undefined &&
            row.externalOrganizationId !== null
        ) {
            // Svelte authors a translated name only. Retain any older
            // translated description or logo, falling back to the original.
            description ??= optionalText(defaultRow.description);
            const image = resolved.imagePath ? resolved : defaultRow;
            const hasLocalizedLogo =
                resolved.languageCode !== defaultRow.languageCode &&
                !!resolved.imagePath;
            imageUrl = resolveOrganizationLogoUrl({
                ...image,
                baseImageServiceUrl,
                mediaOrigin: publicIdentityOrigin,
                logoSlugId: hasLocalizedLogo ? null : row.externalLogoSlugId,
            });
        }
        attributions.push({
            ...(row.organizationHandle === null
                ? {}
                : {
                      organizationHandle: row.organizationHandle,
                      organizationSlugId: row.organizationSlugId ?? undefined,
                  }),
            role: row.role,
            displayName: resolved.displayName,
            description,
            // A missing public handle must not turn an Agora credit into an external link.
            websiteUrl:
                publicIdentityOrigin !== undefined &&
                row.organizationId !== null
                    ? undefined
                    : optionalHttpsUrl(resolved.websiteUrl),
            initials: getInitials(resolved.displayName),
            accentColor: getAttributionAccentColor({ role: row.role }),
            imageUrl,
        });
    }
    return attributions;
}

async function fetchProjectContact({
    db,
    projectId,
    baseImageServiceUrl,
    effectiveLanguageCode,
    defaultLanguageCode,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    baseImageServiceUrl: string;
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
    defaultLanguageCode: SupportedDisplayLanguageCodes;
}): Promise<ProjectPageContact | undefined> {
    const languageCandidates = Array.from(
        getLanguageCandidateSet({ effectiveLanguageCode, defaultLanguageCode }),
    );
    const rows = await db
        .select({
            firstName: projectContactTable.firstName,
            lastName: projectContactTable.lastName,
            roleLabel: projectContactTable.roleLabel,
            email: projectContactTable.email,
            websiteUrl: projectContactTable.websiteUrl,
            imagePath: projectContactTable.imagePath,
            isFullImagePath: projectContactTable.isFullImagePath,
            organizationDefaultLanguageCode:
                organizationTable.defaultLanguageCode,
            organizationName: organizationTable.displayName,
            organizationDescription: organizationTable.description,
            organizationWebsiteUrl: organizationTable.websiteUrl,
            organizationImagePath: organizationTable.imagePath,
            organizationIsFullImagePath: organizationTable.isFullImagePath,
            organizationLocalizationLanguageCode:
                organizationLocalizationTable.languageCode,
            organizationLocalizationDisplayName:
                organizationLocalizationTable.displayName,
            organizationLocalizationDescription:
                organizationLocalizationTable.description,
            organizationLocalizationWebsiteUrl:
                organizationLocalizationTable.websiteUrl,
            organizationLocalizationImagePath:
                organizationLocalizationTable.imagePath,
            organizationLocalizationIsFullImagePath:
                organizationLocalizationTable.isFullImagePath,
            externalDefaultLanguageCode:
                projectExternalOrganizationTable.defaultLanguageCode,
            externalName: projectExternalOrganizationTable.displayName,
            externalDescription: projectExternalOrganizationTable.description,
            externalWebsiteUrl: projectExternalOrganizationTable.websiteUrl,
            externalImagePath: projectExternalOrganizationTable.imagePath,
            externalIsFullImagePath:
                projectExternalOrganizationTable.isFullImagePath,
            externalLocalizationLanguageCode:
                projectExternalOrganizationLocalizationTable.languageCode,
            externalLocalizationDisplayName:
                projectExternalOrganizationLocalizationTable.displayName,
            externalLocalizationDescription:
                projectExternalOrganizationLocalizationTable.description,
            externalLocalizationWebsiteUrl:
                projectExternalOrganizationLocalizationTable.websiteUrl,
            externalLocalizationImagePath:
                projectExternalOrganizationLocalizationTable.imagePath,
            externalLocalizationIsFullImagePath:
                projectExternalOrganizationLocalizationTable.isFullImagePath,
        })
        .from(projectContactTable)
        .leftJoin(
            organizationTable,
            eq(organizationTable.id, projectContactTable.organizationId),
        )
        .leftJoin(
            organizationLocalizationTable,
            and(
                eq(
                    organizationLocalizationTable.organizationId,
                    organizationTable.id,
                ),
                inArray(
                    organizationLocalizationTable.languageCode,
                    languageCandidates,
                ),
            ),
        )
        .leftJoin(
            projectExternalOrganizationTable,
            eq(
                projectExternalOrganizationTable.id,
                projectContactTable.externalOrganizationId,
            ),
        )
        .leftJoin(
            projectExternalOrganizationLocalizationTable,
            and(
                eq(
                    projectExternalOrganizationLocalizationTable.externalOrganizationId,
                    projectExternalOrganizationTable.id,
                ),
                inArray(
                    projectExternalOrganizationLocalizationTable.languageCode,
                    languageCandidates,
                ),
                isNull(projectExternalOrganizationLocalizationTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(projectContactTable.projectId, projectId),
                isNull(projectContactTable.deletedAt),
            ),
        );
    const row = rows.at(0);
    if (row === undefined) {
        return undefined;
    }
    const affiliation = (() => {
        if (row.organizationName !== null) {
            const defaultRow: OrganizationLocalizationRow = {
                languageCode:
                    row.organizationDefaultLanguageCode ?? defaultLanguageCode,
                displayName: row.organizationName,
                description: row.organizationDescription ?? "",
                websiteUrl: row.organizationWebsiteUrl,
                imagePath: row.organizationImagePath,
                isFullImagePath: row.organizationIsFullImagePath ?? false,
            };
            const additionalRows: OrganizationLocalizationRow[] = rows.flatMap(
                (candidate) =>
                    candidate.organizationLocalizationLanguageCode === null
                        ? []
                        : [
                              {
                                  languageCode:
                                      candidate.organizationLocalizationLanguageCode,
                                  displayName:
                                      candidate.organizationLocalizationDisplayName ??
                                      "",
                                  description:
                                      candidate.organizationLocalizationDescription ??
                                      "",
                                  websiteUrl:
                                      candidate.organizationLocalizationWebsiteUrl,
                                  imagePath:
                                      candidate.organizationLocalizationImagePath,
                                  isFullImagePath:
                                      candidate.organizationLocalizationIsFullImagePath ??
                                      false,
                              },
                          ],
            );
            return resolveLocalizationRow({
                defaultRow,
                additionalRows,
                effectiveLanguageCode,
            });
        }

        if (row.externalName !== null) {
            const defaultRow: OrganizationLocalizationRow = {
                languageCode:
                    row.externalDefaultLanguageCode ?? defaultLanguageCode,
                displayName: row.externalName,
                description: row.externalDescription ?? "",
                websiteUrl: row.externalWebsiteUrl,
                imagePath: row.externalImagePath,
                isFullImagePath: row.externalIsFullImagePath ?? false,
            };
            const additionalRows: OrganizationLocalizationRow[] = rows.flatMap(
                (candidate) =>
                    candidate.externalLocalizationLanguageCode === null
                        ? []
                        : [
                              {
                                  languageCode:
                                      candidate.externalLocalizationLanguageCode,
                                  displayName:
                                      candidate.externalLocalizationDisplayName ??
                                      "",
                                  description:
                                      candidate.externalLocalizationDescription ??
                                      "",
                                  websiteUrl:
                                      candidate.externalLocalizationWebsiteUrl,
                                  imagePath:
                                      candidate.externalLocalizationImagePath,
                                  isFullImagePath:
                                      candidate.externalLocalizationIsFullImagePath ??
                                      false,
                              },
                          ],
            );
            return resolveLocalizationRow({
                defaultRow,
                additionalRows,
                effectiveLanguageCode,
            });
        }

        return undefined;
    })();
    return Dto.projectPageContact.parse({
        firstName: row.firstName ?? undefined,
        lastName: row.lastName ?? undefined,
        roleLabel: row.roleLabel ?? undefined,
        affiliationName: affiliation?.displayName,
        email: row.email ?? undefined,
        websiteUrl: row.websiteUrl ?? undefined,
        imageUrl: toImageUrl({
            imagePath: row.imagePath ?? affiliation?.imagePath ?? null,
            isFullImagePath:
                row.imagePath === null
                    ? (affiliation?.isFullImagePath ?? false)
                    : row.isFullImagePath,
            baseImageServiceUrl,
        }),
    });
}

async function buildProjectShellPayload({
    db,
    polisAndBwsOnly,
    baseImageServiceUrl,
    mediaOrigin,
    project,
    additionalLanguageCodes,
    currentDisplayLanguage,
    requesterUserId,
}: ProjectPageServiceParams & {
    polisAndBwsOnly?: boolean;
    project: ProjectBaseRow;
    additionalLanguageCodes: SupportedDisplayLanguageCodes[];
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    requesterUserId: string | undefined;
}): Promise<ProjectShellPayload> {
    const defaultLanguageCode = getProjectDefaultDisplayLanguage({
        sourceLanguageCode: project.sourceLanguageCode,
    });
    const displayLanguage = currentDisplayLanguage;
    const { preferredContentLanguage } = resolvePreferredContentLanguage({
        displayLanguage,
        defaultContentLanguage: defaultLanguageCode,
        configuredContentLanguages: additionalLanguageCodes,
    });
    const [
        content,
        bannerImageUrl,
        aggregateCounts,
        documents,
        attributions,
        contact,
    ] = await Promise.all([
        fetchResolvedProjectContent({
            db,
            project,
            effectiveLanguageCode: currentDisplayLanguage,
            additionalLanguageCodes,
        }),
        fetchResolvedBannerImageUrl({
            db,
            project,
            languageCodes: getDisplayLanguageFallbackChain({
                languageCode: preferredContentLanguage,
            }),
            baseImageServiceUrl,
            mediaOrigin,
        }),
        fetchProjectAggregateCounts({
            db,
            projectId: project.projectId,
            polisAndBwsOnly,
        }),
        fetchProjectPageDocuments({
            db,
            projectId: project.projectId,
            displayLanguageCode: preferredContentLanguage,
            requesterUserId,
        }),
        fetchProjectAttributions({
            db,
            projectId: project.projectId,
            effectiveLanguageCode: preferredContentLanguage,
            defaultLanguageCode,
            baseImageServiceUrl,
        }),
        fetchProjectContact({
            db,
            projectId: project.projectId,
            baseImageServiceUrl,
            effectiveLanguageCode: preferredContentLanguage,
            defaultLanguageCode,
        }),
    ]);
    const projectPayload: ProjectPageProject = {
        slug: project.projectSlug,
        displayContent: toProjectDisplayContent({
            content: content.localizedContent,
            translationAllowed: true,
            displayLanguage: currentDisplayLanguage,
            spokenLanguages: [],
        }),
        dynamicTranslationEnabled: project.dynamicTranslationEnabled,
        bannerVariant: "blue",
        bannerGradient: resolveProjectBannerGradient(project),
        bannerImageUrl,
        participationCount: aggregateCounts.participationCount,
        voteCount: aggregateCounts.voteCount,
        activityCount: aggregateCounts.activityCount,
        documents,
        attributions,
        contact,
    };
    const supportedLanguageCodes = [
        defaultLanguageCode,
        ...additionalLanguageCodes,
    ];
    return {
        project: projectPayload,
        languageOptions: buildProjectPageLanguageOptions({
            projectSupportedLanguageCodes: supportedLanguageCodes,
        }),
    };
}

export async function fetchProjectPage({
    db,
    baseImageServiceUrl,
    mediaOrigin,
    request,
    currentDisplayLanguage,
    requesterUserId,
}: ProjectPageServiceParams & {
    request: FetchProjectPageRequest;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    requesterUserId: string | undefined;
}): Promise<FetchProjectPageResponse> {
    const project = await fetchProjectBaseBySlug({
        db,
        projectSlug: request.projectSlug,
    });
    const additionalLanguageCodes = await fetchProjectTargetLanguages({
        db,
        projectId: project.projectId,
    });
    const [projectShellPayload, activityPage] = await Promise.all([
        buildProjectShellPayload({
            db,
            polisAndBwsOnly: request.polisAndBwsOnly,
            baseImageServiceUrl,
            mediaOrigin,
            project,
            additionalLanguageCodes,
            currentDisplayLanguage,
            requesterUserId,
        }),
        fetchProjectActivities({
            db,
            polisAndBwsOnly: request.polisAndBwsOnly,
            projectId: project.projectId,
            projectTranslationPolicy: getProjectContentTranslationPolicy({
                project,
                additionalLanguageCodes,
            }),
            displayLanguage: currentDisplayLanguage,
            activityLimit: request.activityLimit,
            activityCursor: request.activityCursor,
        }),
    ]);

    return {
        ...projectShellPayload,
        activities: activityPage.activities,
        nextActivityCursor: activityPage.nextActivityCursor,
    };
}

export async function fetchProjectPageActivities({
    db,
    currentDisplayLanguage,
    request,
}: {
    db: PostgresJsDatabase;
    request: FetchProjectPageActivitiesRequest;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
}): Promise<FetchProjectPageActivitiesResponse> {
    const project = await fetchProjectBaseBySlug({
        db,
        projectSlug: request.projectSlug,
    });
    const additionalLanguageCodes = await fetchProjectTargetLanguages({
        db,
        projectId: project.projectId,
    });
    return await fetchProjectActivities({
        db,
        polisAndBwsOnly: request.polisAndBwsOnly,
        projectId: project.projectId,
        projectTranslationPolicy: getProjectContentTranslationPolicy({
            project,
            additionalLanguageCodes,
        }),
        displayLanguage: currentDisplayLanguage,
        activityLimit: request.activityLimit,
        activityCursor: request.activityCursor,
    });
}

async function readParticipantProjectAddress({
    db,
    projectAddress,
}: {
    db: PostgresJsDatabase;
    projectAddress: string;
}) {
    const link = await resolveProjectLink({ db, reference: projectAddress });
    if (link === undefined) throw httpErrors.notFound("Project not found");
    const project = await fetchProjectBase({
        db,
        predicate: eq(projectTable.id, link.projectId),
    });
    const additionalLanguageCodes = await fetchProjectTargetLanguages({
        db,
        projectId: project.projectId,
    });
    return {
        project,
        publicSlug: link.publicSlug,
        additionalLanguageCodes,
        projectTranslationPolicy: getProjectContentTranslationPolicy({
            project,
            additionalLanguageCodes,
        }),
    };
}

const participantProjectPageSize = 12;

function showsProjectCardStats(row: ProjectActivityRow) {
    return row.isIndexed && row.conversationType === "polis";
}

async function readParticipantProjectConversations({
    db,
    projectId,
    projectCounts,
    cursor,
    search,
    displayLanguage,
    projectTranslationPolicy,
    spokenLanguages,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    projectCounts?: ReadonlyMap<number, ConversationDisplayCounts>;
    cursor?: ParticipantProjectCursor;
    search?: string;
    displayLanguage: SupportedDisplayLanguageCodes;
    projectTranslationPolicy: TranslationTargetLanguagePolicy;
    spokenLanguages: SupportedSpokenLanguageCodes[];
}): Promise<FetchParticipantProjectConversationsResponse> {
    const normalize = (text: string) =>
        text.normalize().toLocaleLowerCase(displayLanguage);
    const needle = normalize(search ?? "");
    const containsNeedle = (text: string | null | undefined) =>
        typeof text === "string" && normalize(text).includes(needle);
    const revision = await readPublishedOrderRevision({ db, projectId });
    if (cursor && cursor.revision !== revision)
        throw httpErrors.conflict("Project activity order changed");
    const matches: {
        row: ProjectActivityRow;
        title: string;
        bodyPlainText: string;
        translation?: ParticipantProjectConversationCard["translation"];
        position: number;
    }[] = [];
    let batchSize = needle ? 50 : participantProjectPageSize + 1;
    let afterPosition = cursor?.position;
    // Test the actual displayed text so policy-disabled or stale translations
    // cannot match a search for content that the visitor would never see.
    while (matches.length <= participantProjectPageSize) {
        const previousMatchCount = matches.length;
        const order = projectConversationPositionTable;
        const batch = await db
            .select({
                conversationId: order.conversationId,
                position: order.position,
            })
            .from(order)
            .where(
                and(
                    eq(order.projectId, projectId),
                    isNotNull(order.position),
                    afterPosition === undefined
                        ? undefined
                        : gt(order.position, afterPosition),
                ),
            )
            .orderBy(asc(order.position))
            .limit(batchSize);
        if (batch.length === 0) break;
        const pageRows = await selectProjectActivityRows(db).where(
            and(
                getProjectPageConversationWhereClause({ projectId }),
                inArray(
                    conversationTable.id,
                    batch.map(({ conversationId }) => conversationId),
                ),
            ),
        );
        const presentations = await localizeProjectActivityRows({
            db,
            pageRows,
            displayLanguage,
            projectTranslationPolicy,
        });
        const byId = new Map(
            presentations.map((item) => [item.row.conversationId, item]),
        );
        for (const { conversationId, position } of batch) {
            const presentation = byId.get(conversationId);
            if (!presentation || position === null)
                throw new Error("Missing published activity in project order");
            const { row, translation: candidate } = presentation;
            // Avoid building display metadata when neither variant can match.
            if (
                needle &&
                ![
                    row.title,
                    row.bodyPlainText,
                    candidate?.translatedTitle,
                    candidate?.translatedBodyPlainText,
                ].some(containsNeedle)
            ) {
                continue;
            }
            const display = toProjectActivityDisplayContent({
                ...presentation,
                spokenLanguages,
                displayLanguage,
                mode: undefined,
                canRequestAlternate: false,
            });
            const { title, bodyPlainText } =
                display.status === "available"
                    ? display.content
                    : {
                          title: row.title,
                          bodyPlainText: row.bodyPlainText ?? "",
                      };
            if (
                !needle ||
                containsNeedle(title) ||
                containsNeedle(bodyPlainText)
            ) {
                const alternate =
                    display.translationControl?.status === "completed"
                        ? toProjectActivityDisplayContent({
                              ...presentation,
                              displayLanguage,
                              mode: display.translationControl.alternateMode,
                              canRequestAlternate: false,
                          })
                        : undefined;
                const translation =
                    row.isIndexed || alternate?.status === "available"
                        ? readingTranslationControl({
                              display,
                              sourceVersion: row.conversationContentPublicId,
                              alternate:
                                  alternate?.status === "available"
                                      ? alternate.content
                                      : undefined,
                          })
                        : undefined;
                matches.push({
                    row,
                    title,
                    bodyPlainText,
                    position,
                    translation,
                });
                if (matches.length > participantProjectPageSize) break;
            }
        }
        if (batch.length < batchSize) break;
        afterPosition = batch.at(-1)?.position ?? undefined;
        // Only widen the scan after a full batch without a match.
        if (matches.length === previousMatchCount) batchSize = 250;
    }

    const page = matches.slice(0, participantProjectPageSize);
    const pendingContentIds = page.flatMap(({ row, translation }) =>
        row.isIndexed && translation?.status === "not_requested"
            ? [row.conversationContentId]
            : [],
    );
    const [counts, workRows] = await Promise.all([
        projectCounts ??
            fetchConversationDisplayCountsByConversationId({
                db,
                conversationIds: page
                    .filter(({ row }) => showsProjectCardStats(row))
                    .map(({ row }) => row.conversationId),
            }),
        pendingContentIds.length === 0
            ? []
            : db
                  .select({
                      contentId:
                          contentTranslationWorkTable.conversationContentId,
                      status: contentTranslationWorkTable.status,
                  })
                  .from(contentTranslationWorkTable)
                  .where(
                      and(
                          eq(
                              contentTranslationWorkTable.sourceKind,
                              "conversation",
                          ),
                          eq(
                              contentTranslationWorkTable.displayLanguageCode,
                              displayLanguage,
                          ),
                          inArray(
                              contentTranslationWorkTable.conversationContentId,
                              pendingContentIds,
                          ),
                      ),
                  ),
    ]);
    const workByContentId = new Map(
        workRows.map(({ contentId, status }) => [contentId, status]),
    );
    const conversations = page.map(
        ({
            row,
            title,
            bodyPlainText,
            translation,
        }): ParticipantProjectConversationCard => {
            const count = showsProjectCardStats(row)
                ? counts.get(row.conversationId)
                : undefined;
            const workStatus = workByContentId.get(row.conversationContentId);
            const method =
                row.conversationType !== "prioritizing"
                    ? row.conversationType
                    : row.prioritizationType === "qv"
                      ? "qv"
                      : row.comparisonMethod;
            if (!method)
                throw httpErrors.internalServerError(
                    "Missing comparison method",
                );
            const card = {
                title,
                bodyPlainText,
                translation:
                    translation && workStatus && workStatus !== "completed"
                        ? { ...translation, status: workStatus }
                        : translation,
                method,
                isClosed: row.isClosed,
                createdAt: row.createdAt.toISOString(),
                contentVersion: row.conversationContentPublicId,
            } satisfies Omit<ParticipantProjectConversationCard, "isIndexed">;
            return row.isIndexed
                ? {
                      ...card,
                      isIndexed: true,
                      conversationSlugId: row.slugId,
                      stats: count && {
                          opinionCount: count.opinionCount,
                          participantCount: count.participantCount,
                      },
                  }
                : {
                      ...card,
                      isIndexed: false,
                      conversationSlugId:
                          row.isClosed && row.shareWhenClosed
                              ? row.slugId
                              : undefined,
                  };
        },
    );
    const lastMatch = page.at(-1);
    return {
        conversations,
        nextCursor:
            matches.length > page.length && lastMatch
                ? { revision, position: lastMatch.position }
                : undefined,
    };
}

// Used after the caller has authorized the project in this transaction.
export async function readProjectPracticePresentation({
    db,
    projectId,
    displayLanguage,
    baseImageServiceUrl,
    mediaOrigin,
    includeAttributions,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    displayLanguage: SupportedDisplayLanguageCodes;
    baseImageServiceUrl: string;
    mediaOrigin: string;
    includeAttributions: boolean;
}) {
    const project = await fetchProjectBase({
        db,
        predicate: eq(projectTable.id, projectId),
    });
    const additionalLanguageCodes = await fetchProjectTargetLanguages({
        db,
        projectId,
    });
    const defaultLanguageCode = getProjectDefaultDisplayLanguage({
        sourceLanguageCode: project.sourceLanguageCode,
    });
    const [content, bannerImageUrl, attributions] = await Promise.all([
        fetchResolvedProjectContent({
            db,
            project,
            additionalLanguageCodes,
            effectiveLanguageCode: displayLanguage,
        }),
        fetchResolvedBannerImageUrl({
            db,
            project,
            baseImageServiceUrl,
            mediaOrigin,
            languageCodes: [displayLanguage],
        }),
        includeAttributions
            ? fetchProjectAttributions({
                  db,
                  projectId,
                  baseImageServiceUrl,
                  publicIdentityOrigin: mediaOrigin,
                  effectiveLanguageCode: displayLanguage,
                  defaultLanguageCode,
              })
            : [],
    ]);
    const display = toProjectDisplayContent({
        content: content.localizedContent,
        translationAllowed: true,
        displayLanguage,
        spokenLanguages: [],
    });
    return {
        title:
            display.status === "available"
                ? display.content.title
                : project.projectTitle,
        bannerImageUrl,
        bannerGradient: resolveProjectBannerGradient(project),
        attributions: attributions.map(
            ({ displayName, initials, imageUrl, role }) => ({
                displayName,
                initials,
                imageUrl,
                role,
            }),
        ),
    };
}

interface ParticipantProjectRead extends ProjectPageServiceParams {
    mediaOrigin: string;
    request: FetchParticipantProjectRequest;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    readerId?: string;
}

export async function readParticipantProjectOverview({
    db: tx,
    baseImageServiceUrl,
    mediaOrigin,
    request,
    currentDisplayLanguage,
    readerId,
}: ParticipantProjectRead & { db: PostgresTransaction }) {
    const spokenLanguages = readerId
        ? await readSpokenLanguages({ db: tx, userId: readerId })
        : [];
    const {
        project,
        publicSlug,
        additionalLanguageCodes,
        projectTranslationPolicy,
    } = await readParticipantProjectAddress({
        db: tx,
        projectAddress: request.projectAddress,
    });
    const defaultLanguageCode = getProjectDefaultDisplayLanguage({
        sourceLanguageCode: project.sourceLanguageCode,
    });
    const [content, bannerImageUrl, attributions, contact] = await Promise.all([
        fetchResolvedProjectContent({
            db: tx,
            project,
            additionalLanguageCodes,
            effectiveLanguageCode: currentDisplayLanguage,
        }),
        fetchResolvedBannerImageUrl({
            db: tx,
            project,
            baseImageServiceUrl,
            mediaOrigin,
            // Legacy artwork is independent of the project's text translation targets.
            languageCodes: [currentDisplayLanguage],
        }),
        fetchProjectAttributions({
            db: tx,
            publicIdentityOrigin: mediaOrigin,
            projectId: project.projectId,
            baseImageServiceUrl,
            effectiveLanguageCode: currentDisplayLanguage,
            defaultLanguageCode,
        }),
        fetchProjectContact({
            db: tx,
            projectId: project.projectId,
            baseImageServiceUrl,
            effectiveLanguageCode: currentDisplayLanguage,
            defaultLanguageCode,
        }),
    ]);
    const display = toProjectDisplayContent({
        content: content.localizedContent,
        translationAllowed: true,
        displayLanguage: currentDisplayLanguage,
        spokenLanguages,
    });
    const alternate =
        display.translationControl &&
        content.localizedContent.kind === "translatable"
            ? content.localizedContent.variants[
                  display.translationControl.alternateMode
              ]
            : undefined;
    return {
        projectId: project.projectId,
        publicSlug,
        projectTranslationPolicy,
        spokenLanguages,
        project: {
            sourceVersion: project.projectContentPublicId,
            projectSlugId: project.projectSlugId,
            directoryVisibility: project.directoryVisibility,
            translation: readingTranslationControl({
                display,
                alternate,
                sourceVersion: projectTranslationRevision({
                    publicId: project.projectContentPublicId,
                    title: project.projectTitle,
                    subtitle: project.subtitle,
                    body: project.bodyHtml,
                }),
            }),
            ...(display.status === "available"
                ? display.content
                : projectOriginalContent(project)),
            bannerImageUrl,
            bannerGradient: resolveProjectBannerGradient(project),
            contact,
            attributions: attributions.map(
                ({
                    displayName,
                    description,
                    websiteUrl,
                    initials,
                    imageUrl,
                    role,
                    organizationHandle,
                    organizationSlugId,
                }) => ({
                    displayName,
                    description,
                    websiteUrl,
                    organizationHandle,
                    organizationSlugId,
                    initials,
                    imageUrl,
                    role,
                }),
            ),
        },
    };
}

export async function fetchParticipantProject({
    db,
    ...params
}: ParticipantProjectRead): Promise<FetchParticipantProjectResponse> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const {
                project,
                projectId,
                publicSlug,
                spokenLanguages,
                projectTranslationPolicy,
            } = await readParticipantProjectOverview({ db: tx, ...params });
            const [{ totals, countsByConversationId }, documentCount] =
                await Promise.all([
                    readProjectDisplayCounts({ db: tx, projectId }),
                    countProjectDocuments({ db: tx, projectId }),
                ]);
            const page = await readParticipantProjectConversations({
                db: tx,
                projectId,
                projectCounts: countsByConversationId,
                displayLanguage: params.currentDisplayLanguage,
                spokenLanguages,
                projectTranslationPolicy,
            });
            return {
                project: {
                    ...project,
                    publicSlug,
                    conversationCount: totals.activityCount,
                    participationCount: totals.participationCount,
                    voteCount: totals.voteCount,
                    documentCount: documentCount || undefined,
                },
                ...page,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function fetchParticipantProjectConversations({
    db,
    request,
    currentDisplayLanguage,
    readerId,
}: {
    db: PostgresJsDatabase;
    request: FetchParticipantProjectConversationsRequest;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    readerId?: string;
}): Promise<FetchParticipantProjectConversationsResponse> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const spokenLanguages = readerId
                ? await readSpokenLanguages({ db: tx, userId: readerId })
                : [];
            const { project, projectTranslationPolicy } =
                await readParticipantProjectAddress({
                    db: tx,
                    projectAddress: request.projectAddress,
                });
            if (
                request.expectedIdentity !== undefined &&
                request.expectedIdentity !== project.projectContentPublicId
            ) {
                throw httpErrors.conflict("Project changed");
            }
            return await readParticipantProjectConversations({
                db: tx,
                projectId: project.projectId,
                search: request.search,
                cursor: request.cursor,
                displayLanguage: currentDisplayLanguage,
                spokenLanguages,
                projectTranslationPolicy,
            });
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function fetchProjectConversationPage({
    db,
    baseImageServiceUrl,
    mediaOrigin,
    request,
    currentDisplayLanguage,
    requesterUserId,
}: ProjectPageServiceParams & {
    request: FetchProjectConversationPageRequest;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    requesterUserId: string | undefined;
}): Promise<FetchProjectConversationPageResponse> {
    const project = await fetchProjectBaseBySlug({
        db,
        projectSlug: request.projectSlug,
    });

    await assertVisibleProjectConversation({
        db,
        polisAndBwsOnly: request.polisAndBwsOnly,
        projectId: project.projectId,
        conversationSlugId: request.conversationSlugId,
    });
    const additionalLanguageCodes = await fetchProjectTargetLanguages({
        db,
        projectId: project.projectId,
    });

    return await buildProjectShellPayload({
        db,
        polisAndBwsOnly: request.polisAndBwsOnly,
        baseImageServiceUrl,
        mediaOrigin,
        project,
        additionalLanguageCodes,
        currentDisplayLanguage,
        requesterUserId,
    });
}

export async function fetchConversationProjectContext({
    db,
    conversationSlugId,
    currentDisplayLanguage,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
}): Promise<ConversationProjectContext | undefined> {
    const projectContexts = await fetchConversationProjectContexts({
        db,
        conversationSlugIds: [conversationSlugId],
        currentDisplayLanguage,
    });
    return projectContexts.get(conversationSlugId);
}

export async function fetchConversationProjectContexts({
    db,
    conversationSlugIds,
    currentDisplayLanguage,
}: {
    db: PostgresJsDatabase;
    conversationSlugIds: readonly string[];
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
}): Promise<Map<string, ConversationProjectContext>> {
    const projects = await fetchProjectBasesByConversationSlug({
        db,
        conversationSlugIds,
    });
    if (projects.length === 0) {
        return new Map();
    }

    const [additionalLanguagesByProjectId, translationsByContentId] =
        await Promise.all([
            fetchProjectTargetLanguagesByProjectId({
                db,
                projectIds: projects.map((project) => project.projectId),
            }),
            fetchProjectContentTranslationsByContentId({
                db,
                displayLanguage: currentDisplayLanguage,
                projectContentIds: projects.map(
                    (project) => project.projectContentId,
                ),
            }),
        ]);

    const contexts = new Map<string, ConversationProjectContext>();
    for (const project of projects) {
        const additionalLanguageCodes =
            additionalLanguagesByProjectId.get(project.projectId) ?? [];
        const content = resolveProjectContentForDisplay({
            project,
            translationRows:
                translationsByContentId.get(project.projectContentId) ?? [],
            effectiveLanguageCode: currentDisplayLanguage,
            additionalLanguageCodes,
        });

        contexts.set(project.conversationSlugId, {
            projectSlug: project.projectSlug,
            originalProjectTitle: content.originalTitle,
            translatedProjectTitle: content.translatedTitle,
            conversationSlugId: project.conversationSlugId,
        });
    }
    return contexts;
}
