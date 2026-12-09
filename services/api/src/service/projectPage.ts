import { httpErrors } from "@fastify/sensible";
import { polisAndBwsCondition } from "./conversationMethodFilter.js";
import {
    and,
    desc,
    eq,
    inArray,
    isNotNull,
    isNull,
    lt,
    or,
    type SQL,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    conversationContentTable,
    conversationContentTranslationTable,
    conversationTable,
    conversationTranslationTargetLanguageTable,
    contentTranslationWorkTable,
    organizationLocalizationTable,
    organizationTable,
    projectContactTable,
    projectContentBannerLocalizationTable,
    projectContentTable,
    projectContentTranslationTable,
    projectExternalOrganizationLocalizationTable,
    projectExternalOrganizationTable,
    projectOrganizationAttributionTable,
    projectTable,
    projectTranslationTargetLanguageTable,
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
} from "@/shared/types/dto.js";
import type {
    ConversationProjectContext,
    LanguageDetectionProvider,
    LocalizedContentTranslationStatus,
    LocalizedProjectContent,
    ProjectDisplayedContent,
} from "@/shared/types/zod.js";
import { imagePathToUrl } from "@/utils/organizationLogic.js";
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
import { fetchProjectPageDocuments } from "./projectDocument.js";
import { effectiveConversationIndexing } from "./conversationDiscovery.js";

interface ProjectPageServiceParams {
    db: PostgresJsDatabase;
    baseImageServiceUrl: string;
}

interface ProjectShellPayload {
    project: ProjectPageProject;
    languageOptions: ProjectPageLanguageOption[];
}

interface ProjectBaseRow {
    projectId: number;
    projectContentId: number;
    projectContentPublicId: string;
    projectSlug: string;
    projectTitle: string;
    dynamicTranslationEnabled: boolean;
    subtitle: string | null;
    bodyHtml: string | null;
    bannerPath: string | null;
    bannerIsFullPath: boolean;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
}

interface ConversationProjectBaseRow extends ProjectBaseRow {
    conversationSlugId: string;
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
    translatedBody: string | null;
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
    const rows = await db
        .select({
            projectId: projectTable.id,
            projectContentId: projectContentTable.id,
            projectContentPublicId: projectContentTable.publicId,
            projectSlug: projectTable.slug,
            projectTitle: projectTable.title,
            dynamicTranslationEnabled: projectTable.dynamicTranslationEnabled,
            subtitle: projectContentTable.subtitle,
            bodyHtml: projectContentTable.body,
            bannerPath: projectContentTable.bannerPath,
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
        .where(
            and(
                eq(projectTable.slug, projectSlug),
                isNull(projectTable.deletedAt),
                isNull(projectContentTable.deletedAt),
            ),
        )
        .limit(1);

    const project = rows.at(0);
    if (project === undefined) {
        throw httpErrors.notFound("Project not found");
    }
    return project;
}

async function fetchProjectBasesByConversationSlug({
    db,
    conversationSlugIds,
}: {
    db: PostgresJsDatabase;
    conversationSlugIds: readonly string[];
}): Promise<ConversationProjectBaseRow[]> {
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
            bannerPath: projectContentTable.bannerPath,
            bannerIsFullPath: projectContentTable.bannerIsFullPath,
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
    project: ProjectContentResolutionProject;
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

function canUseProjectMachineTranslation({
    project,
    effectiveLanguageCode,
    additionalLanguageCodes,
}: {
    project: ProjectContentResolutionProject;
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
    additionalLanguageCodes: readonly SupportedDisplayLanguageCodes[];
}): boolean {
    return (
        isTranslationAllowedForTarget({
            policy: getProjectContentTranslationPolicy({
                project,
                additionalLanguageCodes,
            }),
            targetLanguageCode: effectiveLanguageCode,
        }) &&
        shouldTranslateContent({
            sourceLanguageCode: project.sourceLanguageCode,
            sourceRawLanguageCode: project.sourceRawLanguageCode,
            targetLanguageCode: effectiveLanguageCode,
        })
    );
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
    const manualRow = isConfiguredTranslationTargetLanguage({
        policy: getProjectContentTranslationPolicy({
            project,
            additionalLanguageCodes,
        }),
        targetLanguageCode: effectiveLanguageCode,
    })
        ? findManualProjectContentTranslationRow({
              translationRows,
              effectiveLanguageCode,
          })
        : undefined;
    if (manualRow !== undefined) {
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

    if (
        canUseProjectMachineTranslation({
            project,
            effectiveLanguageCode,
            additionalLanguageCodes,
        })
    ) {
        const machineRow = findFreshMachineProjectContentTranslationRow({
            project,
            translationRows,
            effectiveLanguageCode,
        });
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

function findManualProjectContentTranslationRow({
    translationRows,
    effectiveLanguageCode,
}: {
    translationRows: readonly ProjectContentTranslationResolutionRow[];
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
}): ProjectContentTranslationResolutionRow | undefined {
    return translationRows.find(
        (row) =>
            row.languageCode === effectiveLanguageCode &&
            row.sourceKind === "manual",
    );
}

function findFreshMachineProjectContentTranslationRow({
    project,
    translationRows,
    effectiveLanguageCode,
}: {
    project: ProjectContentResolutionProject;
    translationRows: readonly ProjectContentTranslationResolutionRow[];
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
}): ProjectContentTranslationResolutionRow | undefined {
    return translationRows.find(
        (row) =>
            row.languageCode === effectiveLanguageCode &&
            row.sourceKind === "machine" &&
            translationSourceMatchesCurrentSource({
                translationSourceLanguageCode: row.sourceLanguageCode,
                currentSourceLanguageCode: project.sourceLanguageCode,
            }),
    );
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
    return (
        findManualProjectContentTranslationRow({
            translationRows,
            effectiveLanguageCode,
        }) === undefined &&
        canUseProjectMachineTranslation({
            project,
            effectiveLanguageCode,
            additionalLanguageCodes,
        }) &&
        findFreshMachineProjectContentTranslationRow({
            project,
            translationRows,
            effectiveLanguageCode,
        }) === undefined
    );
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
    mode,
    canRequestAlternate,
}: {
    row: ProjectActivityRow;
    translation: ProjectActivityContentTranslationRow | undefined;
    translationPolicy: TranslationTargetLanguagePolicy;
    displayLanguage: SupportedDisplayLanguageCodes;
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
        spokenLanguages: [],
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

async function fetchResolvedBannerImageUrl({
    db,
    project,
    languageCandidateSet,
    effectiveLanguageCode,
    baseImageServiceUrl,
}: {
    db: PostgresJsDatabase;
    project: ProjectBaseRow;
    languageCandidateSet: Set<SupportedDisplayLanguageCodes>;
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
    baseImageServiceUrl: string;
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
                    Array.from(languageCandidateSet),
                ),
                isNull(projectContentBannerLocalizationTable.deletedAt),
            ),
        );
    const rowsByLanguage = new Map(
        bannerRows.map((row) => [row.languageCode, row]),
    );
    for (const languageCode of getDisplayLanguageFallbackChain({
        languageCode: effectiveLanguageCode,
    })) {
        const row = rowsByLanguage.get(languageCode);
        if (row !== undefined) {
            return toImageUrl({
                imagePath: row.bannerPath,
                isFullImagePath: row.bannerIsFullPath,
                baseImageServiceUrl,
            });
        }
    }

    return toImageUrl({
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
    const rows = await db
        .select({
            conversationId: conversationTable.id,
            conversationContentId: conversationContentTable.id,
            conversationContentPublicId: conversationContentTable.publicId,
            slugId: conversationTable.slugId,
            isIndexed: effectiveConversationIndexing(),
            isClosed: conversationTable.isClosed,
            createdAt: conversationTable.createdAt,
            isEdited: conversationTable.isEdited,
            conversationType: conversationTable.conversationType,
            prioritizationType: conversationTable.prioritizationType,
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
        .where(
            and(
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

    return rows.map((row) => ({
        conversationId: row.conversationId,
        conversationContentId: row.conversationContentId,
        conversationContentPublicId: row.conversationContentPublicId,
        slugId: row.slugId,
        isIndexed: row.isIndexed,
        isClosed: row.isClosed,
        createdAt: row.createdAt,
        isEdited: row.isEdited,
        conversationType: row.conversationType,
        title: row.title,
        prioritizationType: row.prioritizationType,
        bodyPlainText: row.bodyPlainText,
        sourceLanguageCode: row.sourceLanguageCode,
        sourceRawLanguageCode: row.sourceRawLanguageCode,
        dynamicTranslationEnabled: row.dynamicTranslationEnabled,
        languageSettingsSource: row.languageSettingsSource,
    }));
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
            translatedBody: conversationContentTranslationTable.translatedBody,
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

    const conversationIds = pageRows.map((row) => row.conversationId);
    const [
        targetLanguagesByConversationId,
        countsByConversationId,
        translationsByContentId,
    ] = await Promise.all([
        fetchConversationTargetLanguagesByConversationId({
            db,
            conversationIds,
        }),
        fetchConversationDisplayCountsByConversationId({
            db,
            conversationIds,
        }),
        fetchProjectActivityTranslations({
            db,
            contentIds: pageRows.map((row) => row.conversationContentId),
            displayLanguage,
        }),
    ]);
    const activities: ProjectPageActivity[] = pageRows.map((row) => {
        const counts = countsByConversationId.get(row.conversationId);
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
        return toProjectPageActivity({
            row,
            translation: freshTranslation,
            translationPolicy,
            displayLanguage,
            counts,
        });
    });
    const lastRow = pageRows.at(-1);
    return {
        activities,
        nextActivityCursor:
            hasMore && lastRow !== undefined
                ? rowToActivityCursor({ row: lastRow })
                : undefined,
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

export async function fetchProjectAggregateCounts({
    db,
    polisAndBwsOnly,
    projectId,
}: {
    db: PostgresJsDatabase;
    polisAndBwsOnly?: boolean;
    projectId: number;
}): Promise<{
    activityCount: number;
    participationCount: number;
    voteCount: number;
}> {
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
        activityCount: rows.length,
        participationCount,
        voteCount,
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
}: {
    db: PostgresJsDatabase;
    projectId: number;
    effectiveLanguageCode: SupportedDisplayLanguageCodes;
    defaultLanguageCode: SupportedDisplayLanguageCodes;
    baseImageServiceUrl: string;
}): Promise<ProjectPageAttribution[]> {
    const languageCandidates = Array.from(
        getLanguageCandidateSet({ effectiveLanguageCode, defaultLanguageCode }),
    );
    const rows = await db
        .select({
            role: projectOrganizationAttributionTable.role,
            sortOrder: projectOrganizationAttributionTable.sortOrder,
            organizationId: organizationTable.id,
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
        .from(projectOrganizationAttributionTable)
        .leftJoin(
            organizationTable,
            eq(
                organizationTable.id,
                projectOrganizationAttributionTable.organizationId,
            ),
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
                projectOrganizationAttributionTable.externalOrganizationId,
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
                eq(projectOrganizationAttributionTable.projectId, projectId),
                isNull(projectOrganizationAttributionTable.deletedAt),
            ),
        )
        .orderBy(
            projectOrganizationAttributionTable.role,
            projectOrganizationAttributionTable.sortOrder,
        );

    const grouped = new Map<string, (typeof rows)[number][]>();
    for (const row of rows) {
        const id = row.organizationId ?? row.externalOrganizationId;
        if (id === null) {
            continue;
        }
        const key = `${row.role}:${row.organizationId === null ? "external" : "organization"}:${String(id)}`;
        grouped.set(key, [...(grouped.get(key) ?? []), row]);
    }

    const attributions: ProjectPageAttribution[] = [];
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
        attributions.push({
            role: row.role,
            displayName: resolved.displayName,
            description: optionalText(resolved.description),
            websiteUrl: optionalHttpsUrl(resolved.websiteUrl),
            initials: getInitials(resolved.displayName),
            accentColor: getAttributionAccentColor({ role: row.role }),
            imageUrl: toImageUrl({
                imagePath: resolved.imagePath,
                isFullImagePath: resolved.isFullImagePath,
                baseImageServiceUrl,
            }),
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
    const languageCandidateSet = getLanguageCandidateSet({
        effectiveLanguageCode: preferredContentLanguage,
        defaultLanguageCode,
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
            languageCandidateSet,
            effectiveLanguageCode: preferredContentLanguage,
            baseImageServiceUrl,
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

async function buildProjectPagePayload({
    db,
    baseImageServiceUrl,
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

export async function fetchProjectPage({
    db,
    baseImageServiceUrl,
    request,
    currentDisplayLanguage,
    requesterUserId,
}: ProjectPageServiceParams & {
    request: FetchProjectPageRequest;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    requesterUserId: string | undefined;
}): Promise<FetchProjectPageResponse> {
    return await buildProjectPagePayload({
        db,
        baseImageServiceUrl,
        request,
        currentDisplayLanguage,
        requesterUserId,
    });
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

export async function fetchProjectConversationPage({
    db,
    baseImageServiceUrl,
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
