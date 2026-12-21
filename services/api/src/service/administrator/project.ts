import { httpErrors } from "@fastify/sensible";
import {
    wakeProjectSurveyAnalysis,
    type ProjectSurveyRefreshes,
} from "../projectSurveyAnalysis.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { createHash } from "node:crypto";
import type { z } from "zod";
import { eligibleOwners, projectManagementMembership } from "../draftManagementAccess.js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import { insertOwnedProject } from "../projectCreation.js";
import { claimProjectAddress } from "../projectAddress.js";
import { requireProjectListingAccess } from "../projectDirectoryVisibility.js";
import {
    enableNewProjectEmailUpdates, getProjectConfigurationRow,
    hasActiveDelivery, projectEmailUpdateFields,
} from "../conversationEmailUpdate.js";
import {
    explicitlyEnabledConversations,
    hasExplicitlyEnabledConversation,
    normalizeContactEmail,
    requireCompatibleEmailDefaults,
} from "../projectEmailContact.js";
import {
    authorizeProjectManagement,
    requireProjectCapabilityBySlug,
    requireProjectCreation,
} from "../organizationAuthorization.js";
import { isSiteOrgAdminAccount } from "../authUtil.js";
import { retireUnusedExternalOrganizations } from "../projectAttributions.js";
import { isDeepStrictEqual } from "node:util";
import { Dto } from "@/shared/types/dto.js";
import {
    and,
    asc,
    eq,
    exists,
    inArray,
    isNotNull,
    isNull,
    notInArray,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { alias } from "drizzle-orm/pg-core";
import {
    conversationTable,
    conversationTranslationTargetLanguageTable,
    organizationTable,
    projectContentBannerLocalizationTable,
    projectContentTranslationTable,
    projectContactTable,
    projectContentTable,
    projectExternalOrganizationTable,
    projectExternalOrganizationLocalizationTable,
    projectOrganizationAttributionTable,
    projectOrganizationOwnershipTable,
    projectPublicSlugTable,
    projectTable,
    projectTranslationTargetLanguageTable,
} from "@/shared-backend/schema.js";
import type {
    AdminProjectOption,
    CreateProjectAttributionRequest,
    CreateProjectContactRequest,
    CreateProjectFailureReason,
    CreateProjectRequest,
    CreateProjectResponse,
    GetAllProjectsResponse,
    GetProjectDetailsResponse,
    GetProjectOptionsResponse,
    UpdateProjectRequest,
    UpdateProjectResponse,
    UpdateProjectExternalOrganizationLocalizationRequest,
    UpdateProjectExternalOrganizationLocalizationResponse,
    UpdateProjectLanguageSettingsRequest,
    UpdateProjectLanguageSettingsResponse,
    UpdateProjectSlugResponse,
} from "@/shared/types/dto.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import { normalizeEmail } from "@/shared/types/zod-email.js";
import {
    contentLanguageMetadataUpdateValues,
    type ContentLanguageMetadata,
    UNKNOWN_CONTENT_LANGUAGE_METADATA,
} from "../contentLanguageMetadata.js";
import {
    checkedProjectLanguage,
    prepareProjectLanguage,
    resolveProjectContentLanguageMetadata,
    storedProjectBodyText,
    type PreparedLanguage,
} from "./projectLanguageDetection.js";
import { getImplicitDefaultDisplayLanguage } from "../projectLanguage.js";
import {
    getProjectTranslationTargetLanguagePolicy,
    normalizeProjectLanguageSettings,
    sourceLanguageToDisplayLanguage,
} from "../translationLanguageSetting.js";
import {
    htmlToCountedTextWithWarning,
    normalizeUserRichTextInput,
} from "../richText.js";
import {
    scheduleInheritedConversationTranslations,
    createEagerContentTranslationWorkForKnownProject,
    type ProjectContentSource,
} from "../contentTranslation.js";
import { wakeTranslationWorker } from "../translationWakeup.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    lockActor,
    lockListedProjectOrganizations,
    revokeProjectOwnershipInvitations,
    withProjectOwnershipTransaction,
    type ProjectOwnershipDatabase,
} from "../projectOwnership.js";
import {
    saveProjectSurveyInTransaction,
    withProjectSettingsWrite,
} from "../projectSurvey.js";
import { readProjectSurveyConfig } from "../survey/questions.js";

type ProjectOrganizationAttributionRole =
    CreateProjectAttributionRequest["role"];

type UpdateProjectLanguageSettingsServiceResponse =
    | (Extract<UpdateProjectLanguageSettingsResponse, { success: true }> & {
          projectId: number;
          eagerContentTranslationWorkIds: number[];
      })
    | Extract<UpdateProjectLanguageSettingsResponse, { success: false }>;

type CreateProjectServiceResponse =
    | Exclude<CreateProjectResponse, { success: true }>
    | (Extract<CreateProjectResponse, { success: true }> & {
          projectId: number;
          projectSlugId: string;
          eagerContentTranslationWorkIds: number[];
      });

type UpdateProjectServiceResponse =
    | Exclude<UpdateProjectResponse, { success: true }>
    | (Extract<UpdateProjectResponse, { success: true }> & {
          projectId: number;
          eagerContentTranslationWorkIds: number[];
      });

interface OrganizationRecord {
    id: number;
    slug: string;
    directoryVisibility: "listed" | "unlisted";
}

interface RealAttribution {
    source: "organization";
    role: ProjectOrganizationAttributionRole;
    organizationId: number;
}

interface ExternalAttribution {
    source: "external";
    role: ProjectOrganizationAttributionRole;
    defaultLanguageCode: SupportedDisplayLanguageCodes;
    displayName: string;
    description: string | null;
    imagePath: string | null;
    isFullImagePath: boolean;
    websiteUrl: string | null;
    additionalLocalizations: ExternalAttributionLocalization[];
}

interface ExternalAttributionLocalization {
    languageCode: SupportedDisplayLanguageCodes;
    displayName: string;
    description: string;
    imagePath: string | null;
    isFullImagePath: boolean;
    websiteUrl: string | null;
}

interface SanitizedProjectBody {
    body: string | undefined;
    bodyPlainText: string;
}

type ProjectContentLocalization =
    CreateProjectRequest["contentLocalizations"][number];
interface SanitizedProjectContentLocalization {
    languageCode: SupportedDisplayLanguageCodes;
    projectTitle: string | null;
    subtitle: string | null;
    body: string | null;
    bodyPlainText: string | undefined;
    bannerPath: string | null;
    bannerIsFullPath: boolean;
}
interface SanitizedProjectContentTextLocalization extends SanitizedProjectContentLocalization {
    projectTitle: string;
}
type AttributionToInsert = RealAttribution | ExternalAttribution;

function getStringErrorProperty({
    error,
    property,
}: {
    error: unknown;
    property: string;
}): string | undefined {
    if (typeof error !== "object" || error === null) {
        return undefined;
    }

    const descriptor = Object.getOwnPropertyDescriptor(error, property);
    if (
        descriptor !== undefined &&
        "value" in descriptor &&
        typeof descriptor.value === "string"
    ) {
        return descriptor.value;
    }

    return undefined;
}

function isUniqueViolation(error: unknown): boolean {
    return (
        getStringErrorProperty({
            error,
            property: "code",
        }) === "23505"
    );
}

function getUniqueViolationReason(error: unknown): CreateProjectFailureReason {
    const constraint =
        getStringErrorProperty({ error, property: "constraint_name" }) ??
        getStringErrorProperty({
            error,
            property: "constraint",
        });
    if (constraint?.includes("slug") === true) {
        return "project_slug_already_exists";
    }

    return "project_conflict";
}

function uniqueStrings(values: string[]): string[] {
    return Array.from(new Set(values));
}

function normalizeOptionalString(value: string | undefined): string | null {
    const trimmed = value?.trim();
    return trimmed === undefined || trimmed === "" ? null : trimmed;
}

async function insertProjectContact({
    db,
    projectId,
    contact,
    organizationsBySlug,
    externalOrganizationId = null,
}: {
    db: PostgresTransaction;
    projectId: number;
    contact: CreateProjectContactRequest | undefined;
    organizationsBySlug: Map<string, OrganizationRecord>;
    externalOrganizationId?: number | null;
}): Promise<void> {
    if (contact === undefined) return;

    await db.insert(projectContactTable).values({
        projectId,
        firstName: normalizeOptionalString(contact.firstName),
        lastName: normalizeOptionalString(contact.lastName),
        roleLabel: normalizeOptionalString(contact.roleLabel),
        email: normalizeEmail(contact.email),
        websiteUrl: normalizeOptionalString(contact.websiteUrl),
        imagePath: normalizeOptionalString(contact.imagePath),
        isFullImagePath: contact.isFullImagePath,
        organizationId:
            contact.organizationSlug === undefined
                ? null
                : getOrganizationId({
                      organizationsBySlug,
                      slug: contact.organizationSlug,
                  }),
        externalOrganizationId: contact.organizationSlug
            ? null
            : externalOrganizationId,
    });
}

function sanitizeProjectBody(body: string | undefined): SanitizedProjectBody {
    if (body === undefined) {
        return { body: undefined, bodyPlainText: "" };
    }

    try {
        const normalizationResult = normalizeUserRichTextInput({
            html: body,
            validationMode: "conversation",
        });
        if (!normalizationResult.success) {
            throw httpErrors.badRequest(normalizationResult.reason);
        }

        const normalizedBody = normalizeOptionalString(
            normalizationResult.content.html,
        );
        if (normalizedBody === null) {
            return { body: undefined, bodyPlainText: "" };
        }

        return {
            body: normalizedBody,
            bodyPlainText: normalizationResult.content.plainText,
        };
    } catch (error) {
        if (error instanceof Error) {
            throw httpErrors.badRequest(error.message);
        }
        throw httpErrors.badRequest("Error while sanitizing project body");
    }
}

function buildProjectBannerLocalizationRows({
    projectContentId,
    localizations,
}: {
    projectContentId: number;
    localizations: readonly SanitizedProjectContentLocalization[];
}): {
    projectContentId: number;
    languageCode: SupportedDisplayLanguageCodes;
    bannerPath: string;
    bannerIsFullPath: boolean;
}[] {
    return localizations.flatMap((localization) => {
        if (localization.bannerPath === null) {
            return [];
        }

        return [
            {
                projectContentId,
                languageCode: localization.languageCode,
                bannerPath: localization.bannerPath,
                bannerIsFullPath: localization.bannerIsFullPath,
            },
        ];
    });
}

function sanitizeProjectContentLocalizations({
    localizations,
    targetLanguageCodes,
    localizedSubtitleRequired,
    localizedBodyRequired,
}: {
    localizations: readonly ProjectContentLocalization[];
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    localizedSubtitleRequired: boolean;
    localizedBodyRequired: boolean;
}): SanitizedProjectContentLocalization[] {
    const targetLanguageCodeSet = new Set(targetLanguageCodes);
    return localizations.map((localization) => {
        if (!targetLanguageCodeSet.has(localization.languageCode)) {
            throw httpErrors.badRequest(
                "Project content localization language must be one of the active project target languages",
            );
        }

        const projectTitle = normalizeOptionalString(localization.projectTitle);
        const sanitizedBody = sanitizeProjectBody(localization.body);
        const subtitle = normalizeOptionalString(localization.subtitle);
        if (
            projectTitle === null &&
            (subtitle !== null || sanitizedBody.body !== undefined)
        ) {
            throw httpErrors.badRequest(
                "Project content localization title is required when localized subtitle or body is set",
            );
        }
        if (
            projectTitle !== null &&
            localizedSubtitleRequired &&
            subtitle === null
        ) {
            throw httpErrors.badRequest(
                "Project content localization subtitle is required when the project subtitle is set",
            );
        }
        if (
            projectTitle !== null &&
            localizedBodyRequired &&
            sanitizedBody.body === undefined
        ) {
            throw httpErrors.badRequest(
                "Project content localization body is required when the project body is set",
            );
        }

        return {
            languageCode: localization.languageCode,
            projectTitle,
            subtitle,
            body: sanitizedBody.body ?? null,
            bodyPlainText:
                sanitizedBody.body === undefined
                    ? undefined
                    : sanitizedBody.bodyPlainText,
            bannerPath: normalizeOptionalString(localization.bannerPath),
            bannerIsFullPath: localization.bannerIsFullPath,
        };
    });
}

function assertCompleteManualProjectContentLocalizations({
    targetLanguageCodes,
    localizations,
    sourceSubtitleRequired,
    sourceBodyRequired,
}: {
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    localizations: readonly SanitizedProjectContentLocalization[];
    sourceSubtitleRequired: boolean;
    sourceBodyRequired: boolean;
}): void {
    const localizationsByLanguageCode = new Map(
        localizations.map((localization) => [
            localization.languageCode,
            localization,
        ]),
    );

    for (const languageCode of targetLanguageCodes) {
        const localization = localizationsByLanguageCode.get(languageCode);
        if (
            localization?.projectTitle === undefined ||
            localization.projectTitle === null ||
            (sourceSubtitleRequired && localization.subtitle === null) ||
            (sourceBodyRequired && localization.body === null)
        ) {
            throw httpErrors.badRequest(
                "Complete project content localization is required for every active target language when dynamic translation is off",
            );
        }
    }
}

function projectBodyRequiresLocalization(
    bodyPlainText: string | null | undefined,
): boolean {
    return normalizeOptionalString(bodyPlainText ?? undefined) !== null;
}

function projectSubtitleRequiresLocalization(
    subtitle: string | null | undefined,
): boolean {
    return normalizeOptionalString(subtitle ?? undefined) !== null;
}

async function hasCompleteStoredManualProjectContentLocalizations({
    db,
    projectContentId,
    targetLanguageCodes,
    sourceSubtitleRequired,
    sourceBodyRequired,
}: {
    db: PostgresJsDatabase;
    projectContentId: number;
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    sourceSubtitleRequired: boolean;
    sourceBodyRequired: boolean;
}): Promise<boolean> {
    if (targetLanguageCodes.length === 0) {
        return true;
    }

    const rows = await db
        .select({
            languageCode: projectContentTranslationTable.displayLanguageCode,
            title: projectContentTranslationTable.translatedTitle,
            subtitle: projectContentTranslationTable.translatedSubtitle,
            body: projectContentTranslationTable.translatedBody,
        })
        .from(projectContentTranslationTable)
        .where(
            and(
                eq(
                    projectContentTranslationTable.projectContentId,
                    projectContentId,
                ),
                eq(projectContentTranslationTable.sourceKind, "manual"),
                isNull(projectContentTranslationTable.deletedAt),
                inArray(
                    projectContentTranslationTable.displayLanguageCode,
                    targetLanguageCodes,
                ),
            ),
        );
    const rowsByLanguageCode = new Map(
        rows.map((row) => [row.languageCode, row]),
    );

    return targetLanguageCodes.every((languageCode) => {
        const row = rowsByLanguageCode.get(languageCode);
        return (
            row !== undefined &&
            row.title.trim() !== "" &&
            (!sourceSubtitleRequired ||
                projectSubtitleRequiresLocalization(row.subtitle)) &&
            (!sourceBodyRequired ||
                projectBodyRequiresLocalization(
                    htmlToCountedTextWithWarning({
                        html: row.body ?? "",
                        context: "project localization requirement",
                    }),
                ))
        );
    });
}

async function syncProjectContentLocalizations({
    db,
    projectContentId,
    localizations,
    removableLanguageCodes,
    sourceLanguageMetadata,
    now,
}: {
    db: PostgresTransaction;
    projectContentId: number;
    localizations: readonly SanitizedProjectContentLocalization[];
    removableLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    sourceLanguageMetadata: ContentLanguageMetadata;
    now: Date;
}): Promise<SupportedDisplayLanguageCodes[]> {
    const textLocalizations = localizations.filter(
        (
            localization,
        ): localization is SanitizedProjectContentTextLocalization =>
            localization.projectTitle !== null,
    );
    const manualLanguages = textLocalizations.map(
        (localization) => localization.languageCode,
    );
    const omittedTargetLanguageCodes = removableLanguageCodes.filter(
        (languageCode) => !manualLanguages.includes(languageCode),
    );
    if (omittedTargetLanguageCodes.length > 0) {
        await db
            .update(projectContentTranslationTable)
            .set({ deletedAt: now, updatedAt: now })
            .where(
                and(
                    eq(
                        projectContentTranslationTable.projectContentId,
                        projectContentId,
                    ),
                    eq(projectContentTranslationTable.sourceKind, "manual"),
                    inArray(
                        projectContentTranslationTable.displayLanguageCode,
                        omittedTargetLanguageCodes,
                    ),
                    isNull(projectContentTranslationTable.deletedAt),
                ),
            );
    }

    if (textLocalizations.length > 0) {
        const excluded = alias(projectContentTranslationTable, "excluded");
        await db
            .insert(projectContentTranslationTable)
            .values(
                textLocalizations.map((localization) => ({
                    projectContentId,
                    displayLanguageCode: localization.languageCode,
                    translatedTitle: localization.projectTitle,
                    translatedSubtitle: localization.subtitle,
                    translatedBody: localization.body,
                    translatedBodyPlainText: localization.bodyPlainText ?? null,
                    sourceKind: "manual" as const,
                    ...contentLanguageMetadataUpdateValues(
                        sourceLanguageMetadata,
                    ),
                })),
            )
            .onConflictDoUpdate({
                target: [
                    projectContentTranslationTable.projectContentId,
                    projectContentTranslationTable.displayLanguageCode,
                ],
                targetWhere: isNull(projectContentTranslationTable.deletedAt),
                set: {
                    translatedTitle: excluded.translatedTitle,
                    translatedSubtitle: excluded.translatedSubtitle,
                    translatedBody: excluded.translatedBody,
                    translatedBodyPlainText: excluded.translatedBodyPlainText,
                    sourceKind: "manual",
                    deletedAt: null,
                    ...contentLanguageMetadataUpdateValues(
                        sourceLanguageMetadata,
                    ),
                    updatedAt: now,
                },
            });
    }
    return manualLanguages;
}

async function deleteMachineProjectContentTranslations({
    db,
    projectContentId,
    now,
}: {
    db: PostgresTransaction;
    projectContentId: number;
    now: Date;
}): Promise<void> {
    await db
        .update(projectContentTranslationTable)
        .set({ deletedAt: now, updatedAt: now })
        .where(
            and(
                eq(
                    projectContentTranslationTable.projectContentId,
                    projectContentId,
                ),
                eq(projectContentTranslationTable.sourceKind, "machine"),
                isNull(projectContentTranslationTable.deletedAt),
            ),
        );
}

async function syncProjectBannerLocalizations({
    db,
    projectContentId,
    localizations,
    removableLanguageCodes,
    now,
}: {
    db: PostgresTransaction;
    projectContentId: number;
    localizations: readonly SanitizedProjectContentLocalization[];
    removableLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    now: Date;
}): Promise<void> {
    const requestedRows = buildProjectBannerLocalizationRows({
        projectContentId,
        localizations,
    });
    const requestedRowsByLanguageCode = new Map(
        requestedRows.map((row) => [row.languageCode, row]),
    );
    const targetLanguageCodes = [
        ...new Set([
            ...removableLanguageCodes,
            ...requestedRowsByLanguageCode.keys(),
        ]),
    ];
    const activeRows =
        targetLanguageCodes.length === 0
            ? []
            : await db
                  .select({
                      id: projectContentBannerLocalizationTable.id,
                      languageCode:
                          projectContentBannerLocalizationTable.languageCode,
                  })
                  .from(projectContentBannerLocalizationTable)
                  .where(
                      and(
                          eq(
                              projectContentBannerLocalizationTable.projectContentId,
                              projectContentId,
                          ),
                          inArray(
                              projectContentBannerLocalizationTable.languageCode,
                              targetLanguageCodes,
                          ),
                          isNull(
                              projectContentBannerLocalizationTable.deletedAt,
                          ),
                      ),
                  );
    const activeRowsByLanguageCode = new Map(
        activeRows.map((row) => [row.languageCode, row]),
    );

    for (const activeRow of activeRows) {
        if (!requestedRowsByLanguageCode.has(activeRow.languageCode)) {
            await db
                .update(projectContentBannerLocalizationTable)
                .set({ deletedAt: now, updatedAt: now })
                .where(
                    eq(projectContentBannerLocalizationTable.id, activeRow.id),
                );
        }
    }

    for (const requestedRow of requestedRows) {
        const activeRow = activeRowsByLanguageCode.get(
            requestedRow.languageCode,
        );
        if (activeRow === undefined) {
            await db
                .insert(projectContentBannerLocalizationTable)
                .values(requestedRow);
            continue;
        }

        await db
            .update(projectContentBannerLocalizationTable)
            .set({
                bannerPath: requestedRow.bannerPath,
                bannerIsFullPath: requestedRow.bannerIsFullPath,
                deletedAt: null,
                updatedAt: now,
            })
            .where(eq(projectContentBannerLocalizationTable.id, activeRow.id));
    }
}

async function refreshInheritedConversationLanguageSettings({
    db,
    projectId,
    dynamicTranslationEnabled,
    targetLanguageCodes,
    now,
}: {
    db: PostgresTransaction;
    projectId: number;
    dynamicTranslationEnabled: boolean;
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    now: Date;
}): Promise<number[]> {
    const inheritedConversationRows = await db
        .update(conversationTable)
        .set({ dynamicTranslationEnabled, updatedAt: now })
        .where(
            and(
                eq(conversationTable.projectId, projectId),
                eq(
                    conversationTable.languageSettingsSource,
                    "project_inherited",
                ),
                isNotNull(conversationTable.currentContentId),
                isNull(conversationTable.deletedAt),
            ),
        )
        .returning({
            conversationId: conversationTable.id,
            conversationType: conversationTable.conversationType,
            isImporting: conversationTable.isImporting,
        });
    const conversationIds = inheritedConversationRows.map(
        (row) => row.conversationId,
    );
    if (conversationIds.length === 0) {
        return [];
    }

    // Bound the number of parameters for large inherited projects.
    for (let start = 0; start < conversationIds.length; start += 1000) {
        const batch = conversationIds.slice(start, start + 1000);
        await db
            .update(conversationTranslationTargetLanguageTable)
            .set({ deletedAt: now })
            .where(
                and(
                    inArray(
                        conversationTranslationTargetLanguageTable.conversationId,
                        batch,
                    ),
                    isNull(
                        conversationTranslationTargetLanguageTable.deletedAt,
                    ),
                ),
            );

        if (targetLanguageCodes.length === 0) continue;
        await db.insert(conversationTranslationTargetLanguageTable).values(
            batch.flatMap((conversationId) =>
                targetLanguageCodes.map((languageCode) => ({
                    conversationId,
                    languageCode,
                    createdAt: now,
                })),
            ),
        );
    }

    if (!dynamicTranslationEnabled) return [];
    // The update locked precisely the inheriting activities. Keep work for
    // their current versions in this transaction; wake the worker after commit.
    return await scheduleInheritedConversationTranslations({
        db,
        inheritedConversationRows,
        targetLanguageCodes,
        now,
    });
}

async function writeProjectLanguageTargets({
    db,
    projectId,
    targetLanguageCodes,
    now,
}: {
    db: PostgresTransaction;
    projectId: number;
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    now: Date;
}) {
    await db
        .update(projectTranslationTargetLanguageTable)
        .set({ deletedAt: now })
        .where(
            and(
                eq(projectTranslationTargetLanguageTable.projectId, projectId),
                isNull(projectTranslationTargetLanguageTable.deletedAt),
            ),
        );
    if (targetLanguageCodes.length > 0) {
        await db.insert(projectTranslationTargetLanguageTable).values(
            targetLanguageCodes.map((languageCode) => ({
                projectId,
                languageCode,
            })),
        );
    }
}

function getNextSortOrder({
    role,
    sortOrdersByRole,
}: {
    role: ProjectOrganizationAttributionRole;
    sortOrdersByRole: Map<ProjectOrganizationAttributionRole, number>;
}): number {
    const sortOrder = sortOrdersByRole.get(role) ?? 0;
    sortOrdersByRole.set(role, sortOrder + 1);
    return sortOrder;
}

async function getListedOrganizationsBySlug({
    db,
    slugs,
    allowUnlistedSlugs = [],
}: {
    db: PostgresJsDatabase;
    slugs: string[];
    allowUnlistedSlugs?: readonly string[];
}): Promise<
    | { success: true; organizationsBySlug: Map<string, OrganizationRecord> }
    | {
          success: false;
          reason: "unknown_organization_slug" | "organization_not_listed";
          organizationSlugs: string[];
      }
> {
    const uniqueSlugs = uniqueStrings(slugs);
    if (uniqueSlugs.length === 0) {
        return { success: true, organizationsBySlug: new Map() };
    }

    const rows = await db
        .select({
            id: organizationTable.id,
            slug: organizationTable.slug,
            directoryVisibility: organizationTable.directoryVisibility,
        })
        .from(organizationTable)
        .where(
            and(
                inArray(organizationTable.slug, uniqueSlugs),
                isNull(organizationTable.deletedAt),
            ),
        );

    const organizationsBySlug = new Map(
        rows.map((organization) => [organization.slug, organization]),
    );
    const missingSlugs = uniqueSlugs.filter(
        (slug) => !organizationsBySlug.has(slug),
    );
    if (missingSlugs.length > 0) {
        return {
            success: false,
            reason: "unknown_organization_slug",
            organizationSlugs: missingSlugs,
        };
    }

    const unlistedSlugs = rows
        .filter(
            (organization) =>
                organization.directoryVisibility !== "listed" &&
                !allowUnlistedSlugs.includes(organization.slug),
        )
        .map((organization) => organization.slug);
    if (unlistedSlugs.length > 0) {
        return {
            success: false,
            reason: "organization_not_listed",
            organizationSlugs: unlistedSlugs,
        };
    }

    return { success: true, organizationsBySlug };
}

function getOrganizationId({
    organizationsBySlug,
    slug,
}: {
    organizationsBySlug: Map<string, OrganizationRecord>;
    slug: string;
}): number {
    const organization = organizationsBySlug.get(slug);
    if (organization === undefined) {
        throw httpErrors.internalServerError(
            `Organization slug was not loaded before project creation: ${slug}`,
        );
    }

    return organization.id;
}

function buildAttributions({
    requestedAttributions,
    organizationsBySlug,
}: {
    requestedAttributions: CreateProjectAttributionRequest[];
    organizationsBySlug: Map<string, OrganizationRecord>;
}): AttributionToInsert[] {
    const attributions: AttributionToInsert[] = [];
    const realAttributionKeys = new Set<string>();

    const addRealAttribution = ({
        role,
        organizationSlug,
    }: {
        role: ProjectOrganizationAttributionRole;
        organizationSlug: string;
    }): void => {
        const organizationId = getOrganizationId({
            organizationsBySlug,
            slug: organizationSlug,
        });
        const key = `${role}:${String(organizationId)}`;
        if (realAttributionKeys.has(key)) {
            return;
        }

        realAttributionKeys.add(key);
        attributions.push({
            source: "organization",
            role,
            organizationId,
        });
    };

    for (const attribution of requestedAttributions) {
        if (attribution.source === "organization") {
            addRealAttribution({
                role: attribution.role,
                organizationSlug: attribution.organizationSlug,
            });
            continue;
        }

        attributions.push({
            source: "external",
            role: attribution.role,
            defaultLanguageCode: attribution.defaultLanguageCode,
            displayName: attribution.displayName,
            description: normalizeOptionalString(attribution.description),
            imagePath: normalizeOptionalString(attribution.imagePath),
            isFullImagePath: attribution.isFullImagePath,
            websiteUrl: normalizeOptionalString(attribution.websiteUrl),
            additionalLocalizations: attribution.additionalLocalizations.map(
                (localization) => ({
                    languageCode: localization.languageCode,
                    displayName: localization.displayName,
                    description: localization.description,
                    imagePath: normalizeOptionalString(localization.imagePath),
                    isFullImagePath: localization.isFullImagePath,
                    websiteUrl: normalizeOptionalString(
                        localization.websiteUrl,
                    ),
                }),
            ),
        });
    }

    return attributions;
}

export async function createProject({
    db,
    userId,
    data,
    googleCloudCredentials,
    management,
}: {
    db: ProjectOwnershipDatabase;
    userId: string;
    data: CreateProjectRequest;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
    management?: {
        organizations: readonly OrganizationRecord[];
        projectSlugId: string;
        enableEmailUpdates: boolean;
    };
}): Promise<CreateProjectServiceResponse> {
    const existingProject = await db
        .select({ id: projectTable.id })
        .from(projectTable)
        .where(
            and(
                eq(projectTable.slug, data.projectSlug),
                isNull(projectTable.deletedAt),
            ),
        )
        .limit(1);
    if (existingProject.at(0) !== undefined) {
        return {
            success: false,
            reason: "project_slug_already_exists",
        };
    }

    const ownerOrganizationSlugs = uniqueStrings(data.ownerOrganizationSlugs);
    const attributionOrganizationSlugs = data.attributions.flatMap(
        (attribution) =>
            attribution.source === "organization"
                ? [attribution.organizationSlug]
                : [],
    );
    const contactOrganizationSlugs =
        data.contact?.organizationSlug === undefined
            ? []
            : [data.contact.organizationSlug];
    const organizationLookup: Awaited<
        ReturnType<typeof getListedOrganizationsBySlug>
    > = management
        ? {
              success: true,
              organizationsBySlug: new Map(
                  management.organizations.map((owner) => [owner.slug, owner]),
              ),
          }
        : await getListedOrganizationsBySlug({
              db,
              slugs: [
                  ...ownerOrganizationSlugs,
                  ...attributionOrganizationSlugs,
                  ...contactOrganizationSlugs,
              ],
          });
    if (!organizationLookup.success) {
        return organizationLookup;
    }

    const ownerOrganizationIds = ownerOrganizationSlugs.map((slug) =>
        getOrganizationId({
            organizationsBySlug: organizationLookup.organizationsBySlug,
            slug,
        }),
    );
    const attributions = buildAttributions({
        requestedAttributions: data.attributions,
        organizationsBySlug: organizationLookup.organizationsBySlug,
    });

    const sanitizedProjectBody = sanitizeProjectBody(data.body);
    const bodyPlainText = sanitizedProjectBody.bodyPlainText;
    const projectLanguageMetadata = await resolveProjectContentLanguageMetadata(
        {
            projectTitle: data.projectTitle,
            subtitle: data.subtitle ?? null,
            bodyPlainText,
            googleCloudCredentials,
            useGoogleLanguageDetection:
                data.languageSettings.dynamicTranslationEnabled,
        },
    );
    const normalizedLanguageSettings = normalizeProjectLanguageSettings({
        languageSettings: data.languageSettings,
    });
    const targetLanguagePolicy = getProjectTranslationTargetLanguagePolicy({
        languageSettings: {
            dynamicTranslationEnabled:
                normalizedLanguageSettings.dynamicTranslationEnabled,
            defaultLanguageCode:
                sourceLanguageToDisplayLanguage({
                    sourceLanguageCode:
                        projectLanguageMetadata.sourceLanguageCode,
                }) ?? getImplicitDefaultDisplayLanguage(),
            targetLanguageCodes: normalizedLanguageSettings.targetLanguageCodes,
        },
    });
    const sourceSubtitleRequired = projectSubtitleRequiresLocalization(
        data.subtitle,
    );
    const sourceBodyRequired = projectBodyRequiresLocalization(bodyPlainText);
    const contentLocalizations = sanitizeProjectContentLocalizations({
        localizations: data.contentLocalizations,
        targetLanguageCodes: normalizedLanguageSettings.targetLanguageCodes,
        localizedSubtitleRequired: sourceSubtitleRequired,
        localizedBodyRequired: sourceBodyRequired,
    });
    if (
        management === undefined &&
        !normalizedLanguageSettings.dynamicTranslationEnabled
    ) {
        assertCompleteManualProjectContentLocalizations({
            targetLanguageCodes: normalizedLanguageSettings.targetLanguageCodes,
            localizations: contentLocalizations,
            sourceSubtitleRequired,
            sourceBodyRequired,
        });
    }

    try {
        const persistProject = async (
            tx: PostgresTransaction,
        ): Promise<CreateProjectServiceResponse> => {
            await lockActor({ db: tx, userId });
            if (
                !(await lockListedProjectOrganizations({
                    db: tx,
                    requireListed: !management,
                    organizationIds: [
                        ...organizationLookup.organizationsBySlug.values(),
                    ].map((organization) => organization.id),
                }))
            ) {
                if (management)
                    throw httpErrors.forbidden("Project owner is unavailable");
                return {
                    success: false,
                    reason: "unknown_organization_slug",
                    organizationSlugs: [
                        ...organizationLookup.organizationsBySlug.keys(),
                    ],
                };
            }
            if (
                management ||
                !(await isSiteOrgAdminAccount({ db: tx, userId }))
            )
                await requireProjectCreation({
                    db: tx,
                    userId,
                    ownerOrganizationIds,
                });
            const { insertedProject, insertedContent } =
                await insertOwnedProject({
                    tx,
                    project: {
                        slug: data.projectSlug,
                        slugId: management?.projectSlugId,
                        title: data.projectTitle,
                        directoryVisibility:
                            data.directoryVisibility ?? "listed",
                        participationMode: data.participationMode,
                        autoProvisionedForOrganizationId: null,
                        currentContentId: null,
                        dynamicTranslationEnabled:
                            normalizedLanguageSettings.dynamicTranslationEnabled,
                    },
                    content: {
                        subtitle: normalizeOptionalString(data.subtitle),
                        body: sanitizedProjectBody.body ?? null,
                        bodyPlainText,
                        bannerPath: normalizeOptionalString(data.bannerPath),
                        bannerIsFullPath: data.bannerIsFullPath,
                        ...contentLanguageMetadataUpdateValues(
                            projectLanguageMetadata,
                        ),
                    },
                    ownerOrganizationIds,
                });
            // Only a caller choosing an address reserves it. Managed creation
            // supplies an internal UUID placeholder until first publication.
            if (!management) {
                await tx.insert(projectPublicSlugTable).values({
                    projectId: insertedProject.projectId,
                    slug: data.projectSlug,
                    isCurrent: true,
                });
            }
            const projectSource: ProjectContentSource = {
                projectId: insertedProject.projectId,
                projectSlug: data.projectSlug,
                dynamicTranslationEnabled:
                    targetLanguagePolicy.dynamicTranslationEnabled,
                contentId: insertedContent.contentId,
                publicId: insertedContent.publicId,
                title: data.projectTitle,
                subtitle: normalizeOptionalString(data.subtitle),
                body: sanitizedProjectBody.body ?? null,
                sourceLanguageCode: projectLanguageMetadata.sourceLanguageCode,
                sourceRawLanguageCode:
                    projectLanguageMetadata.sourceRawLanguageCode,
                sourceLanguageProvider:
                    projectLanguageMetadata.sourceLanguageProvider,
                sourceLanguageConfidence:
                    projectLanguageMetadata.sourceLanguageConfidence,
            };

            await syncProjectBannerLocalizations({
                db: tx,
                projectContentId: insertedContent.contentId,
                localizations: contentLocalizations,
                removableLanguageCodes: [],
                now: new Date(),
            });

            const manualLanguages = await syncProjectContentLocalizations({
                db: tx,
                projectContentId: insertedContent.contentId,
                localizations: contentLocalizations,
                removableLanguageCodes: [],
                sourceLanguageMetadata: projectLanguageMetadata,
                now: new Date(),
            });

            if (normalizedLanguageSettings.targetLanguageCodes.length > 0) {
                await tx.insert(projectTranslationTargetLanguageTable).values(
                    normalizedLanguageSettings.targetLanguageCodes.map(
                        (languageCode) => ({
                            projectId: insertedProject.projectId,
                            languageCode,
                        }),
                    ),
                );
            }

            const sortOrdersByRole = new Map<
                ProjectOrganizationAttributionRole,
                number
            >();
            for (const attribution of attributions) {
                const sortOrder = getNextSortOrder({
                    role: attribution.role,
                    sortOrdersByRole,
                });

                if (attribution.source === "organization") {
                    await tx
                        .insert(projectOrganizationAttributionTable)
                        .values({
                            projectId: insertedProject.projectId,
                            role: attribution.role,
                            sortOrder,
                            organizationId: attribution.organizationId,
                            externalOrganizationId: null,
                        });
                    continue;
                }

                const insertedExternalOrganizations = await tx
                    .insert(projectExternalOrganizationTable)
                    .values({
                        projectId: insertedProject.projectId,
                        displayName: attribution.displayName,
                        defaultLanguageCode: attribution.defaultLanguageCode,
                        description: attribution.description,
                        imagePath: attribution.imagePath,
                        isFullImagePath: attribution.isFullImagePath,
                        websiteUrl: attribution.websiteUrl,
                    })
                    .returning({
                        externalOrganizationId:
                            projectExternalOrganizationTable.id,
                    });
                const insertedExternalOrganization =
                    insertedExternalOrganizations.at(0);
                if (insertedExternalOrganization === undefined) {
                    throw httpErrors.internalServerError(
                        "Failed to create external organization",
                    );
                }

                await tx
                    .insert(projectExternalOrganizationLocalizationTable)
                    .values({
                        externalOrganizationId:
                            insertedExternalOrganization.externalOrganizationId,
                        languageCode: attribution.defaultLanguageCode,
                        displayName: attribution.displayName,
                        description: attribution.description ?? "",
                        websiteUrl: attribution.websiteUrl,
                        imagePath: attribution.imagePath,
                        isFullImagePath: attribution.isFullImagePath,
                    });

                const additionalLocalizations =
                    attribution.additionalLocalizations
                        .filter(
                            (localization) =>
                                localization.languageCode !==
                                attribution.defaultLanguageCode,
                        )
                        .map((localization) => ({
                            externalOrganizationId:
                                insertedExternalOrganization.externalOrganizationId,
                            languageCode: localization.languageCode,
                            displayName: localization.displayName,
                            description: localization.description,
                            websiteUrl: localization.websiteUrl,
                            imagePath: localization.imagePath,
                            isFullImagePath: localization.isFullImagePath,
                        }));
                if (additionalLocalizations.length > 0) {
                    await tx
                        .insert(projectExternalOrganizationLocalizationTable)
                        .values(additionalLocalizations)
                        .onConflictDoNothing();
                }

                await tx.insert(projectOrganizationAttributionTable).values({
                    projectId: insertedProject.projectId,
                    role: attribution.role,
                    sortOrder,
                    organizationId: null,
                    externalOrganizationId:
                        insertedExternalOrganization.externalOrganizationId,
                });
            }

            await insertProjectContact({
                db: tx,
                projectId: insertedProject.projectId,
                contact: data.contact,
                organizationsBySlug: organizationLookup.organizationsBySlug,
            });

            if (management?.enableEmailUpdates) {
                await enableNewProjectEmailUpdates({
                    db: tx,
                    projectSlug: data.projectSlug,
                    userId,
                });
            }

            const eagerContentTranslationWorkIds =
                await createEagerContentTranslationWorkForKnownProject({
                    db: tx,
                    source: projectSource,
                    targetLanguagePolicy,
                    manualLanguages,
                    now: new Date(),
                });

            return {
                success: true,
                projectId: insertedProject.projectId,
                projectSlugId: insertedProject.projectSlugId,
                projectSlug: data.projectSlug,
                eagerContentTranslationWorkIds,
            };
        };
        return await withProjectOwnershipTransaction({
            db,
            operation: persistProject,
        });
    } catch (error) {
        if (
            management &&
            error instanceof Error &&
            isUniqueViolation(error.cause)
        ) {
            throw httpErrors.conflict(
                "Project creation could not be completed",
            );
        }
        const cause = error instanceof Error ? (error.cause ?? error) : error;
        if (isUniqueViolation(cause)) {
            return {
                success: false,
                reason: getUniqueViolationReason(cause),
            };
        }

        throw error;
    }
}

export async function getAllProjects({
    db,
    projectIds,
}: {
    db: PostgresJsDatabase;
    projectIds?: readonly number[];
}): Promise<GetAllProjectsResponse> {
    const { projectList } = await readProjects({ db, projectIds });
    return { projectList };
}

async function readProjects({
    db,
    projectSlug,
    projectIds: allowedProjectIds,
}: {
    db: PostgresJsDatabase;
    projectSlug?: string;
    projectIds?: readonly number[];
}) {
    const projectWhereClause =
        projectSlug === undefined
            ? and(
                  isNull(projectTable.autoProvisionedForOrganizationId),
                  isNull(projectTable.deletedAt),
              )
            : and(
                  isNull(projectTable.deletedAt),
                  eq(projectTable.slug, projectSlug),
              );
    const projectRows = await db
        .select({
            projectId: projectTable.id,
            projectContentId: projectContentTable.id,
            contentTitle: projectContentTable.title,
            currentContentPublicId: projectContentTable.publicId,
            sourceLanguageCode: projectContentTable.sourceLanguageCode,
            sourceRawLanguageCode: projectContentTable.sourceRawLanguageCode,
            sourceLanguageProvider: projectContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                projectContentTable.sourceLanguageConfidence,
            bannerMediaAssetId: projectContentTable.bannerMediaAssetId,
            emailUpdatesEnabled:
                projectTable.conversationEmailUpdateDefaultEnabled,
            preModerationEnabled: projectTable.preModerationEnabled,
            projectSlug: projectTable.slug,
            projectTitle: projectTable.title,
            directoryVisibility: projectTable.directoryVisibility,
            subtitle: projectContentTable.subtitle,
            body: projectContentTable.body,
            bodyPlainText: projectContentTable.bodyPlainText,
            bannerPath: projectContentTable.bannerPath,
            bannerIsFullPath: projectContentTable.bannerIsFullPath,
            dynamicTranslationEnabled: projectTable.dynamicTranslationEnabled,
            participationMode: projectTable.participationMode,
        })
        .from(projectTable)
        .leftJoin(
            projectContentTable,
            eq(projectContentTable.id, projectTable.currentContentId),
        )
        .where(
            and(
                projectWhereClause,
                allowedProjectIds === undefined
                    ? undefined
                    : inArray(projectTable.id, [...allowedProjectIds]),
            ),
        );

    const projectIds = projectRows.map((project) => project.projectId);
    const projectContentIds = projectRows.flatMap((project) =>
        project.projectContentId === null ? [] : [project.projectContentId],
    );
    const targetLanguageRows =
        projectIds.length === 0
            ? []
            : await db
                  .select({
                      projectId:
                          projectTranslationTargetLanguageTable.projectId,
                      languageCode:
                          projectTranslationTargetLanguageTable.languageCode,
                  })
                  .from(projectTranslationTargetLanguageTable)
                  .orderBy(
                      asc(projectTranslationTargetLanguageTable.languageCode),
                  )
                  .where(
                      and(
                          inArray(
                              projectTranslationTargetLanguageTable.projectId,
                              projectIds,
                          ),
                          isNull(
                              projectTranslationTargetLanguageTable.deletedAt,
                          ),
                      ),
                  );

    const ownerRows =
        projectIds.length === 0
            ? []
            : await db
                  .select({
                      projectId: projectOrganizationOwnershipTable.projectId,
                      ownershipId: projectOrganizationOwnershipTable.id,
                      organizationSlug: organizationTable.slug,
                  })
                  .from(projectOrganizationOwnershipTable)
                  .orderBy(asc(projectOrganizationOwnershipTable.id))
                  .innerJoin(
                      organizationTable,
                      eq(
                          organizationTable.id,
                          projectOrganizationOwnershipTable.organizationId,
                      ),
                  )
                  .where(
                      and(
                          inArray(
                              projectOrganizationOwnershipTable.projectId,
                              projectIds,
                          ),
                          isNull(projectOrganizationOwnershipTable.deletedAt),
                      ),
                  );

    const bannerLocalizationRows =
        projectContentIds.length === 0
            ? []
            : await db
                  .select({
                      projectContentId:
                          projectContentBannerLocalizationTable.projectContentId,
                      languageCode:
                          projectContentBannerLocalizationTable.languageCode,
                      bannerPath:
                          projectContentBannerLocalizationTable.bannerPath,
                      bannerIsFullPath:
                          projectContentBannerLocalizationTable.bannerIsFullPath,
                  })
                  .from(projectContentBannerLocalizationTable)
                  .orderBy(
                      asc(projectContentBannerLocalizationTable.languageCode),
                  )
                  .where(
                      and(
                          inArray(
                              projectContentBannerLocalizationTable.projectContentId,
                              projectContentIds,
                          ),
                          isNull(
                              projectContentBannerLocalizationTable.deletedAt,
                          ),
                      ),
                  );

    const contentLocalizationRows =
        projectContentIds.length === 0
            ? []
            : await db
                  .select({
                      projectContentId:
                          projectContentTranslationTable.projectContentId,
                      languageCode:
                          projectContentTranslationTable.displayLanguageCode,
                      projectTitle:
                          projectContentTranslationTable.translatedTitle,
                      subtitle:
                          projectContentTranslationTable.translatedSubtitle,
                      body: projectContentTranslationTable.translatedBody,
                      sourceKind: projectContentTranslationTable.sourceKind,
                  })
                  .from(projectContentTranslationTable)
                  .orderBy(
                      asc(projectContentTranslationTable.displayLanguageCode),
                  )
                  .where(
                      and(
                          inArray(
                              projectContentTranslationTable.projectContentId,
                              projectContentIds,
                          ),
                          isNull(projectContentTranslationTable.deletedAt),
                      ),
                  );

    const attributionRows =
        projectIds.length === 0
            ? []
            : await db
                  .select({
                      projectId: projectOrganizationAttributionTable.projectId,
                      attributionSlugId:
                          projectOrganizationAttributionTable.slugId,
                      logoMediaAssetId:
                          projectExternalOrganizationTable.logoMediaAssetId,
                      role: projectOrganizationAttributionTable.role,
                      sortOrder: projectOrganizationAttributionTable.sortOrder,
                      organizationSlug: organizationTable.slug,
                      externalOrganizationId:
                          projectExternalOrganizationTable.id,
                      defaultLanguageCode:
                          projectExternalOrganizationTable.defaultLanguageCode,
                      displayName: projectExternalOrganizationTable.displayName,
                      description: projectExternalOrganizationTable.description,
                      imagePath: projectExternalOrganizationTable.imagePath,
                      isFullImagePath:
                          projectExternalOrganizationTable.isFullImagePath,
                      websiteUrl: projectExternalOrganizationTable.websiteUrl,
                  })
                  .from(projectOrganizationAttributionTable)
                  .orderBy(asc(projectOrganizationAttributionTable.id))
                  .leftJoin(
                      organizationTable,
                      eq(
                          organizationTable.id,
                          projectOrganizationAttributionTable.organizationId,
                      ),
                  )
                  .leftJoin(
                      projectExternalOrganizationTable,
                      eq(
                          projectExternalOrganizationTable.id,
                          projectOrganizationAttributionTable.externalOrganizationId,
                      ),
                  )
                  .where(
                      and(
                          inArray(
                              projectOrganizationAttributionTable.projectId,
                              projectIds,
                          ),
                          isNull(projectOrganizationAttributionTable.deletedAt),
                      ),
                  );

    const externalOrganizationIds = attributionRows.flatMap((attribution) =>
        attribution.externalOrganizationId === null
            ? []
            : [attribution.externalOrganizationId],
    );
    const externalLocalizationRows =
        externalOrganizationIds.length === 0
            ? []
            : await db
                  .select({
                      externalOrganizationId:
                          projectExternalOrganizationLocalizationTable.externalOrganizationId,
                      languageCode:
                          projectExternalOrganizationLocalizationTable.languageCode,
                      displayName:
                          projectExternalOrganizationLocalizationTable.displayName,
                      description:
                          projectExternalOrganizationLocalizationTable.description,
                      websiteUrl:
                          projectExternalOrganizationLocalizationTable.websiteUrl,
                      imagePath:
                          projectExternalOrganizationLocalizationTable.imagePath,
                      isFullImagePath:
                          projectExternalOrganizationLocalizationTable.isFullImagePath,
                  })
                  .from(projectExternalOrganizationLocalizationTable)
                  .orderBy(asc(projectExternalOrganizationLocalizationTable.id))
                  .where(
                      and(
                          inArray(
                              projectExternalOrganizationLocalizationTable.externalOrganizationId,
                              externalOrganizationIds,
                          ),
                          isNull(
                              projectExternalOrganizationLocalizationTable.deletedAt,
                          ),
                      ),
                  );

    const contactRows =
        projectIds.length === 0
            ? []
            : await db
                  .select({
                      projectId: projectContactTable.projectId,
                      externalOrganizationId:
                          projectContactTable.externalOrganizationId,
                      firstName: projectContactTable.firstName,
                      lastName: projectContactTable.lastName,
                      roleLabel: projectContactTable.roleLabel,
                      email: projectContactTable.email,
                      websiteUrl: projectContactTable.websiteUrl,
                      imagePath: projectContactTable.imagePath,
                      isFullImagePath: projectContactTable.isFullImagePath,
                      organizationSlug: organizationTable.slug,
                  })
                  .from(projectContactTable)
                  .leftJoin(
                      organizationTable,
                      eq(
                          organizationTable.id,
                          projectContactTable.organizationId,
                      ),
                  )
                  .where(
                      and(
                          inArray(projectContactTable.projectId, projectIds),
                          isNull(projectContactTable.deletedAt),
                      ),
                  );

    const additionalLanguagesByProjectId = new Map<
        number,
        GetAllProjectsResponse["projectList"][number]["languageSettings"]["targetLanguageCodes"]
    >();
    for (const targetLanguage of targetLanguageRows) {
        const targetLanguageCodes =
            additionalLanguagesByProjectId.get(targetLanguage.projectId) ?? [];
        targetLanguageCodes.push(targetLanguage.languageCode);
        additionalLanguagesByProjectId.set(
            targetLanguage.projectId,
            targetLanguageCodes,
        );
    }
    const activeLanguageCodesByProjectContentId = new Map<
        number,
        Set<SupportedDisplayLanguageCodes>
    >();
    for (const project of projectRows) {
        if (project.projectContentId === null) {
            continue;
        }

        activeLanguageCodesByProjectContentId.set(
            project.projectContentId,
            new Set(
                additionalLanguagesByProjectId.get(project.projectId) ?? [],
            ),
        );
    }

    const bannerLocalizationsByProjectContentId = new Map<
        number,
        {
            languageCode: SupportedDisplayLanguageCodes;
            bannerPath: string;
            bannerIsFullPath: boolean;
        }[]
    >();
    for (const localization of bannerLocalizationRows) {
        const bannerLocalizations =
            bannerLocalizationsByProjectContentId.get(
                localization.projectContentId,
            ) ?? [];
        bannerLocalizations.push({
            languageCode: localization.languageCode,
            bannerPath: localization.bannerPath,
            bannerIsFullPath: localization.bannerIsFullPath,
        });
        bannerLocalizationsByProjectContentId.set(
            localization.projectContentId,
            bannerLocalizations,
        );
    }

    const contentLocalizationsByProjectContentId = new Map<
        number,
        GetAllProjectsResponse["projectList"][number]["contentLocalizations"]
    >();
    const machineContentLocalizationsByProjectContentId = new Map<
        number,
        GetAllProjectsResponse["projectList"][number]["machineContentLocalizations"]
    >();
    for (const localization of contentLocalizationRows) {
        if (
            activeLanguageCodesByProjectContentId
                .get(localization.projectContentId)
                ?.has(localization.languageCode) !== true
        ) {
            continue;
        }

        const contentLocalizationsBySourceKind =
            localization.sourceKind === "manual"
                ? contentLocalizationsByProjectContentId
                : machineContentLocalizationsByProjectContentId;
        const contentLocalizations =
            contentLocalizationsBySourceKind.get(
                localization.projectContentId,
            ) ?? [];
        const bannerLocalization = bannerLocalizationsByProjectContentId
            .get(localization.projectContentId)
            ?.find(
                (banner) => banner.languageCode === localization.languageCode,
            );
        contentLocalizations.push({
            languageCode: localization.languageCode,
            projectTitle: localization.projectTitle,
            subtitle: localization.subtitle ?? undefined,
            body: localization.body ?? undefined,
            bodyPlainText:
                localization.body === null
                    ? undefined
                    : htmlToCountedTextWithWarning({
                          html: localization.body,
                          context: "project localization response",
                      }),
            bannerPath: bannerLocalization?.bannerPath,
            bannerIsFullPath: bannerLocalization?.bannerIsFullPath ?? false,
        });
        contentLocalizationsBySourceKind.set(
            localization.projectContentId,
            contentLocalizations,
        );
    }

    for (const [
        projectContentId,
        bannerLocalizations,
    ] of bannerLocalizationsByProjectContentId) {
        const activeLanguageCodes =
            activeLanguageCodesByProjectContentId.get(projectContentId);
        const contentLocalizations =
            contentLocalizationsByProjectContentId.get(projectContentId) ?? [];
        const existingLocalizationLanguageCodes = new Set(
            contentLocalizations.map(
                (localization) => localization.languageCode,
            ),
        );
        for (const bannerLocalization of bannerLocalizations) {
            if (
                activeLanguageCodes?.has(bannerLocalization.languageCode) !==
                    true ||
                existingLocalizationLanguageCodes.has(
                    bannerLocalization.languageCode,
                )
            ) {
                continue;
            }

            contentLocalizations.push({
                languageCode: bannerLocalization.languageCode,
                bannerPath: bannerLocalization.bannerPath,
                bannerIsFullPath: bannerLocalization.bannerIsFullPath,
            });
        }
        contentLocalizationsByProjectContentId.set(
            projectContentId,
            contentLocalizations,
        );
    }

    const ownerSlugsByProjectId = new Map<number, string[]>();
    for (const owner of ownerRows) {
        const ownerSlugs = ownerSlugsByProjectId.get(owner.projectId) ?? [];
        ownerSlugs.push(owner.organizationSlug);
        ownerSlugsByProjectId.set(owner.projectId, ownerSlugs);
    }

    const localizationsByExternalOrganizationId = new Map<
        number,
        Extract<
            GetAllProjectsResponse["projectList"][number]["attributions"][number],
            { source: "external" }
        >["additionalLocalizations"]
    >();
    for (const localization of externalLocalizationRows) {
        const localizations =
            localizationsByExternalOrganizationId.get(
                localization.externalOrganizationId,
            ) ?? [];
        localizations.push({
            languageCode: localization.languageCode,
            displayName: localization.displayName,
            description: localization.description,
            websiteUrl: optionalHttpsUrl(localization.websiteUrl),
            imagePath: localization.imagePath ?? undefined,
            isFullImagePath: localization.isFullImagePath,
        });
        localizationsByExternalOrganizationId.set(
            localization.externalOrganizationId,
            localizations,
        );
    }

    const attributionsByProjectId = new Map<
        number,
        NonNullable<UpdateProjectRequest["attributions"]>
    >();
    for (const attribution of attributionRows.toSorted(
        (first, second) => first.sortOrder - second.sortOrder,
    )) {
        const attributions =
            attributionsByProjectId.get(attribution.projectId) ?? [];
        const identity =
            projectSlug === undefined
                ? {}
                : { attributionSlugId: attribution.attributionSlugId };
        if (attribution.organizationSlug !== null) {
            attributions.push({
                ...identity,
                source: "organization",
                role: attribution.role,
                organizationSlug: attribution.organizationSlug,
            });
        } else if (
            attribution.externalOrganizationId !== null &&
            attribution.defaultLanguageCode !== null &&
            attribution.displayName !== null
        ) {
            const variants =
                localizationsByExternalOrganizationId.get(
                    attribution.externalOrganizationId,
                ) ?? [];
            const original = variants.find(
                (item) => item.languageCode === attribution.defaultLanguageCode,
            );
            const additionalLocalizations = variants.filter(
                (item) => item !== original,
            );
            attributions.push({
                ...identity,
                source: "external",
                role: attribution.role,
                defaultLanguageCode: attribution.defaultLanguageCode,
                displayName: original?.displayName ?? attribution.displayName,
                description:
                    normalizeOptionalString(
                        original?.description ??
                            attribution.description ??
                            undefined,
                    ) ?? undefined,
                imagePath:
                    original?.imagePath ?? attribution.imagePath ?? undefined,
                isFullImagePath: original?.imagePath
                    ? original.isFullImagePath
                    : (attribution.isFullImagePath ?? false),
                websiteUrl:
                    original?.websiteUrl ??
                    optionalHttpsUrl(attribution.websiteUrl),
                additionalLocalizations,
            });
        }
        attributionsByProjectId.set(attribution.projectId, attributions);
    }

    const contactsByProjectId = new Map<
        number,
        NonNullable<GetAllProjectsResponse["projectList"][number]["contact"]>
    >();
    for (const contact of contactRows) {
        contactsByProjectId.set(
            contact.projectId,
            Dto.adminProjectContact.parse({
                firstName: contact.firstName ?? undefined,
                lastName: contact.lastName ?? undefined,
                roleLabel: contact.roleLabel ?? undefined,
                email: contact.email ?? undefined,
                websiteUrl: contact.websiteUrl ?? undefined,
                imagePath: contact.imagePath ?? undefined,
                isFullImagePath: contact.isFullImagePath,
                organizationSlug: contact.organizationSlug ?? undefined,
            }),
        );
    }

    // Hash the same snapshot used to populate the form, including references
    // Vue cannot render. Machine translations are not editable form data.
    const editRevision =
        projectSlug === undefined
            ? undefined
            : createHash("sha256")
                  .update(
                      JSON.stringify([
                          // Email Updates saves independently. Validate its live
                          // value against contact and participation edits below.
                          projectRows.map(
                              ({ emailUpdatesEnabled: _enabled, ...row }) => row,
                          ),
                          ownerRows,
                          targetLanguageRows,
                          bannerLocalizationRows,
                          contentLocalizationRows.filter(
                              (row) => row.sourceKind === "manual",
                          ),
                          attributionRows,
                          externalLocalizationRows,
                          contactRows,
                      ]),
                  )
                  .digest("hex");
    return {
        editRevision,
        attributionRows,
        contactRow: contactRows.at(0),
        projectRow: projectRows.at(0),
        projectList: projectRows.map((project) => ({
            projectSlug: project.projectSlug,
            projectTitle: project.projectTitle,
            directoryVisibility: project.directoryVisibility,
            participationMode: project.participationMode,
            ownerOrganizationSlugs:
                ownerSlugsByProjectId.get(project.projectId) ?? [],
            subtitle: project.subtitle ?? undefined,
            body: project.body ?? undefined,
            bodyPlainText: project.bodyPlainText ?? undefined,
            bannerPath: project.bannerPath ?? undefined,
            bannerIsFullPath: project.bannerIsFullPath ?? false,
            contentLocalizations:
                project.projectContentId === null
                    ? []
                    : (contentLocalizationsByProjectContentId.get(
                          project.projectContentId,
                      ) ?? []),
            machineContentLocalizations:
                project.projectContentId === null
                    ? []
                    : (machineContentLocalizationsByProjectContentId.get(
                          project.projectContentId,
                      ) ?? []),
            languageSettings: {
                dynamicTranslationEnabled: project.dynamicTranslationEnabled,
                targetLanguageCodes:
                    additionalLanguagesByProjectId.get(project.projectId) ?? [],
            },
            attributions: attributionsByProjectId.get(project.projectId) ?? [],
            contact: contactsByProjectId.get(project.projectId),
        })),
    };
}

export async function getProjectOptions({
    db,
    projectIds,
}: {
    db: PostgresJsDatabase;
    projectIds?: readonly number[];
}): Promise<GetProjectOptionsResponse> {
    const projectList: AdminProjectOption[] = await db
        .select({
            projectSlug: projectTable.slug,
            projectTitle: projectTable.title,
        })
        .from(projectTable)
        .where(
            and(
                isNull(projectTable.autoProvisionedForOrganizationId),
                isNull(projectTable.deletedAt),
                projectIds === undefined
                    ? undefined
                    : inArray(projectTable.id, [...projectIds]),
            ),
        );

    return { projectList };
}

export async function getProjectDetails({
    db,
    userId,
    projectSlug,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectSlug: string;
}): Promise<Omit<GetProjectDetailsResponse, "permissions">> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            await requireProjectListingAccess({ tx, userId, projectSlug });
            const { projectList, editRevision } = await readProjects({
                db: tx,
                projectSlug,
            });
            const project = projectList.at(0);
            return {
                project:
                    project && editRevision
                        ? { ...project, editRevision }
                        : undefined,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

type ProjectSettings = z.infer<typeof Dto.projectManagementSettings>;
type ProjectSettingsSave = z.infer<
    typeof Dto.saveProjectManagementSettingsRequest
>;
type ProjectDefaultsSaveResult = z.infer<
    typeof Dto.saveManagedProjectDefaultsResponse
>;
interface ProjectSettingsWrite {
    valkey?: Valkey;
    db: ProjectOwnershipDatabase;
    userId: string;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
    enqueueTranslationWork: (workIds: number[]) => Promise<void>;
}
interface ProjectSettingsScope {
    db: PostgresTransaction;
    userId: string;
    projectSlugId: string;
}

async function readProjectSettings(scope: ProjectSettingsScope) {
    const { db, userId, projectSlugId } = scope;
    const projectRows = await db
        .select({
            id: projectTable.id,
            slug: projectTable.slug,
            title: projectTable.title,
            participationMode: projectTable.participationMode,
            preModerationEnabled: projectTable.preModerationEnabled,
            dynamicTranslationEnabled: projectTable.dynamicTranslationEnabled,
            emailUpdatesEnabled:
                projectTable.conversationEmailUpdateDefaultEnabled,
            canConfigureEmailUpdates: exists(
                eligibleOwners({
                    db,
                    userId,
                    roles: organizationRolesWithCapability("conversation_email_update"),
                }),
            ).mapWith(Boolean),
            hasEnabledActivity: exists(
                explicitlyEnabledConversations({ db, projectId: projectTable.id }),
            ).mapWith(Boolean),
            content: projectContentTable,
        })
        .from(projectTable)
        .leftJoin(
            projectContentTable,
            and(
                eq(projectContentTable.id, projectTable.currentContentId),
                isNull(projectContentTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(projectTable.slugId, projectSlugId),
                isNull(projectTable.deletedAt),
                projectManagementMembership({ db, userId }),
            ),
        );
    const row = projectRows.at(0);
    if (row === undefined) throw httpErrors.notFound("Project not found");
    const { canConfigureEmailUpdates, hasEnabledActivity, ...project } = row;

    const [targets, contacts, survey] = await Promise.all([
        db
            .select({
                languageCode:
                    projectTranslationTargetLanguageTable.languageCode,
            })
            .from(projectTranslationTargetLanguageTable)
            .where(
                and(
                    eq(
                        projectTranslationTargetLanguageTable.projectId,
                        project.id,
                    ),
                    isNull(projectTranslationTargetLanguageTable.deletedAt),
                ),
            )
            .orderBy(asc(projectTranslationTargetLanguageTable.languageCode)),
        db
            .select()
            .from(projectContactTable)
            .where(
                and(
                    eq(projectContactTable.projectId, project.id),
                    isNull(projectContactTable.deletedAt),
                ),
            ),
        readProjectSurveyConfig({ db, projectId: project.id }),
    ]);
    const contact = contacts.at(0);
    const contactRemovalBlocked =
        hasEnabledActivity ||
        contact?.organizationId != null ||
        contact?.externalOrganizationId != null ||
        contact?.imagePath != null;
    const targetLanguageCodes = targets.map(({ languageCode }) => languageCode);
    const settings: ProjectSettings = {
        projectSlugId,
        ...survey,
        editToken: createHash("sha256")
            .update(
                JSON.stringify({
                    project,
                    targets,
                    contact,
                }),
            )
            .digest("hex"),
        projectTitle: project.content?.title ?? project.title,
        body: project.content?.body ?? "",
        languageSettings: {
            dynamicTranslationEnabled: project.dynamicTranslationEnabled,
            targetLanguageCodes,
        },
        participationMode: project.participationMode,
        preModerationEnabled: project.preModerationEnabled,
        emailUpdatesEnabled: project.emailUpdatesEnabled,
        canConfigureEmailUpdates,
        contactRemovalBlocked,
        contact:
            contact === undefined
                ? undefined
                : {
                      email: contact.email ?? undefined,
                      firstName: contact.firstName ?? undefined,
                      lastName: contact.lastName ?? undefined,
                      roleLabel: contact.roleLabel ?? undefined,
                      websiteUrl: optionalHttpsUrl(contact.websiteUrl),
                  },
    };
    return { project, settings, contact };
}

export async function getProjectManagementSettings({
    db,
    ...scope
}: Omit<ProjectSettingsScope, "db"> & {
    db: PostgresJsDatabase;
}): Promise<ProjectSettings> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) =>
            (await readProjectSettings({ db: tx, ...scope })).settings,
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function saveManagedProjectDefaults({
    request: { projectSlugId, editToken, ...defaults },
    ...scope
}: ProjectSettingsWrite & {
    request: z.infer<typeof Dto.saveManagedProjectDefaultsRequest>;
}): Promise<ProjectDefaultsSaveResult> {
    return await saveProjectSettingsBatch({
        ...scope,
        request: { projectSlugId, editToken, defaults },
    });
}

async function applyManagedProjectDefaults({
    tx,
    emailFields,
    current: { project, settings },
    request,
    prepared,
    replacingContent,
    now,
}: {
    tx: PostgresTransaction;
    emailFields: ReturnType<typeof projectEmailUpdateFields> | undefined;
    current: Awaited<ReturnType<typeof readProjectSettings>>;
    request: NonNullable<ProjectSettingsSave["defaults"]>;
    prepared: PreparedLanguage;
    replacingContent: boolean;
    now: Date;
}): Promise<{ workIds: number[]; languageChanged: boolean }> {
    const { dynamicTranslationEnabled, targetLanguageCodes } =
        request.languageSettings;
    const previousTargets = settings.languageSettings.targetLanguageCodes;
    const languageChanged =
        dynamicTranslationEnabled !== project.dynamicTranslationEnabled ||
        previousTargets.length !== targetLanguageCodes.length ||
        targetLanguageCodes.some((code) => !previousTargets.includes(code));
    if (
        !emailFields && !languageChanged &&
        (request.preModerationEnabled ?? project.preModerationEnabled) ===
            project.preModerationEnabled &&
        request.participationMode === project.participationMode
    )
        return { languageChanged, workIds: [] };

    await tx
        .update(projectTable)
        .set({
            ...emailFields,
            participationMode: request.participationMode,
            preModerationEnabled: request.preModerationEnabled,
            dynamicTranslationEnabled,
            updatedAt: now,
        })
        .where(eq(projectTable.id, project.id));

    if (!languageChanged) return { languageChanged, workIds: [] };
    await writeProjectLanguageTargets({
        db: tx,
        projectId: project.id,
        targetLanguageCodes,
        now,
    });
    // Resolve the new text's language and schedule inherited translations only once.
    if (replacingContent) return { languageChanged, workIds: [] };
    const source = project.content;
    const sourceLanguageMetadata =
        source &&
        dynamicTranslationEnabled &&
        !project.dynamicTranslationEnabled
            ? checkedProjectLanguage({
                  prepared,
                  projectId: project.id,
                  source: {
                      projectTitle: source.title,
                      subtitle: source.subtitle,
                      bodyPlainText: storedProjectBodyText(source),
                      useGoogleLanguageDetection: true,
                  },
              })
            : undefined;
    if (source && sourceLanguageMetadata) {
        await tx
            .update(projectContentTable)
            .set(contentLanguageMetadataUpdateValues(sourceLanguageMetadata))
            .where(eq(projectContentTable.id, source.id));
    }
    const targetLanguagePolicy = getProjectTranslationTargetLanguagePolicy({
        languageSettings: {
            dynamicTranslationEnabled,
            defaultLanguageCode:
                sourceLanguageToDisplayLanguage({
                    sourceLanguageCode:
                        (sourceLanguageMetadata ?? source)
                            ?.sourceLanguageCode ?? null,
                }) ?? getImplicitDefaultDisplayLanguage(),
            targetLanguageCodes,
        },
    });
    const inheritedWorkIds = await refreshInheritedConversationLanguageSettings(
        {
            db: tx,
            projectId: project.id,
            dynamicTranslationEnabled,
            targetLanguageCodes:
                targetLanguagePolicy.effectiveTargetLanguageCodes,
            now,
        },
    );
    const workIds =
        source && dynamicTranslationEnabled
            ? await createEagerContentTranslationWorkForKnownProject({
                  db: tx,
                  source: {
                      ...contentLanguageMetadataUpdateValues(
                          sourceLanguageMetadata ?? source,
                      ),
                      projectId: project.id,
                      projectSlug: project.slug,
                      contentId: source.id,
                      publicId: source.publicId,
                      title: source.title,
                      subtitle: source.subtitle,
                      body: source.body,
                      dynamicTranslationEnabled,
                  },
                  targetLanguagePolicy,
                  now,
              })
            : [];
    return {
        workIds: inheritedWorkIds.concat(workIds),
        languageChanged,
    };
}

async function saveManagedProjectContent({
    db,
    current: { project, settings },
    content,
    prepared,
    now,
    languageChanged,
    languageSettings,
}: {
    db: PostgresTransaction;
    current: Awaited<ReturnType<typeof readProjectSettings>>;
    content: SanitizedProjectBody & { projectTitle: string };
    languageChanged: boolean;
    languageSettings: ProjectSettings["languageSettings"];
    prepared: PreparedLanguage;
    now: Date;
}): Promise<number[]> {
    const { targetLanguageCodes, dynamicTranslationEnabled } = languageSettings;
    const { body, bodyPlainText } = content;
    const subtitle = project.content?.subtitle ?? null;

    const sourceChanged =
        project.content === null ||
        settings.projectTitle !== content.projectTitle ||
        project.content.body !== (body ?? null);
    const sourceLanguageMetadata =
        project.content === null ||
        settings.projectTitle !== content.projectTitle ||
        storedProjectBodyText(project.content) !== bodyPlainText ||
        (dynamicTranslationEnabled && !project.dynamicTranslationEnabled)
            ? checkedProjectLanguage({
                  prepared,
                  projectId: project.id,
                  source: {
                      projectTitle: content.projectTitle,
                      subtitle,
                      bodyPlainText,
                      useGoogleLanguageDetection: dynamicTranslationEnabled,
                  },
              })
            : project.content;
    const values = {
        title: content.projectTitle,
        body: body ?? null,
        bodyPlainText,
        ...contentLanguageMetadataUpdateValues(sourceLanguageMetadata),
    };
    const savedContents =
        project.content === null
            ? await db
                  .insert(projectContentTable)
                  .values({ projectId: project.id, ...values })
                  .returning({
                      id: projectContentTable.id,
                      publicId: projectContentTable.publicId,
                  })
            : await db
                  .update(projectContentTable)
                  .set(values)
                  .where(eq(projectContentTable.id, project.content.id))
                  .returning({
                      id: projectContentTable.id,
                      publicId: projectContentTable.publicId,
                  });
    const savedContent = savedContents.at(0);
    if (savedContent === undefined)
        throw httpErrors.internalServerError(
            "Project content was not persisted",
        );
    await db
        .update(projectTable)
        .set({
            title: content.projectTitle,
            currentContentId: savedContent.id,
            updatedAt: now,
        })
        .where(eq(projectTable.id, project.id));
    if (sourceChanged)
        await deleteMachineProjectContentTranslations({
            db,
            projectContentId: savedContent.id,
            now,
        });
    const previousDefault =
        sourceLanguageToDisplayLanguage({
            sourceLanguageCode: project.content?.sourceLanguageCode ?? null,
        }) ?? getImplicitDefaultDisplayLanguage();
    const targetLanguagePolicy = getProjectTranslationTargetLanguagePolicy({
        languageSettings: {
            dynamicTranslationEnabled,
            defaultLanguageCode:
                sourceLanguageToDisplayLanguage({
                    sourceLanguageCode:
                        sourceLanguageMetadata.sourceLanguageCode,
                }) ?? getImplicitDefaultDisplayLanguage(),
            targetLanguageCodes,
        },
    });
    // Editing the original text can change the detected language even when
    // the facilitator made no explicit change to the project defaults.
    const inheritedWorkIds =
        languageChanged ||
        targetLanguagePolicy.detectedTargetLanguageCode !== previousDefault
            ? await refreshInheritedConversationLanguageSettings({
                  db,
                  projectId: project.id,
                  dynamicTranslationEnabled,
                  targetLanguageCodes:
                      targetLanguagePolicy.effectiveTargetLanguageCodes,
                  now,
              })
            : [];
    if (!dynamicTranslationEnabled) return inheritedWorkIds;
    const projectWorkIds =
        await createEagerContentTranslationWorkForKnownProject({
            db,
            source: {
                ...contentLanguageMetadataUpdateValues(sourceLanguageMetadata),
                projectId: project.id,
                projectSlug: project.slug,
                contentId: savedContent.id,
                publicId: savedContent.publicId,
                title: content.projectTitle,
                subtitle,
                body: body ?? null,
                dynamicTranslationEnabled:
                    targetLanguagePolicy.dynamicTranslationEnabled,
            },
            targetLanguagePolicy,
            now,
        });
    return inheritedWorkIds.concat(projectWorkIds);
}

export async function saveProjectManagementSettings(
    input: ProjectSettingsWrite & { request: ProjectSettingsSave },
): Promise<ProjectSettings> {
    const result = await saveProjectSettingsBatch(input);
    if (result.kind === "blocked")
        throw httpErrors.conflict("Email updates require email verification");
    return result.settings;
}

async function saveProjectSettingsBatch({
    db,
    valkey,
    userId,
    request,
    googleCloudCredentials,
    enqueueTranslationWork,
}: ProjectSettingsWrite & {
    request: ProjectSettingsSave;
}): Promise<ProjectDefaultsSaveResult> {
    const dynamicTranslationEnabled =
        request.defaults?.languageSettings.dynamicTranslationEnabled;
    const content = request.content && {
        projectTitle: request.content.projectTitle,
        ...sanitizeProjectBody(request.content.body),
    };
    const prepared =
        content || dynamicTranslationEnabled
            ? await prepareProjectLanguage({
                  db,
                  userId,
                  googleCloudCredentials,
                  target: { projectSlugId: request.projectSlugId },
                  changes: {
                      projectTitle: content?.projectTitle,
                      bodyPlainText: content?.bodyPlainText,
                      dynamicTranslationEnabled,
                  },
              })
            : undefined;
    const saved = await withProjectSettingsWrite({
        db,
        userId,
        surveyOwner: request.surveyEdit
            ? { projectSlugId: request.projectSlugId }
            : undefined,
        operation: async (
            tx,
        ): Promise<{
            result: ProjectDefaultsSaveResult;
            workIds: number[];
            refreshes?: ProjectSurveyRefreshes;
        }> => {
            const scope = {
                db: tx,
                userId,
                projectSlugId: request.projectSlugId,
            };
            const current = await readProjectSettings(scope);
            const changesSettings =
                request.content !== undefined ||
                request.contact !== undefined ||
                request.defaults !== undefined;
            if (
                changesSettings &&
                request.editToken !== current.settings.editToken
            )
                throw httpErrors.conflict("Project settings changed");

            const emailEnabled =
                request.defaults?.emailUpdatesEnabled ?? current.project.emailUpdatesEnabled;
            const emailChanged = emailEnabled !== current.project.emailUpdatesEnabled;
            const participationMode =
                request.defaults?.participationMode ?? current.project.participationMode;
            const participationChanged = participationMode !== current.project.participationMode;
            const enablingUpdates = emailChanged && emailEnabled;
            if (emailChanged && !current.settings.canConfigureEmailUpdates)
                throw httpErrors.forbidden("Missing Email Updates capability");
            if (emailEnabled && participationMode !== "email_verification" &&
                (emailChanged || participationChanged))
                return {
                    result: { kind: "blocked", reason: "email_updates" },
                    workIds: [],
                };

            if (enablingUpdates || participationChanged)
                await requireCompatibleEmailDefaults({
                    db: tx,
                    projectId: current.project.id,
                    enablingUpdates,
                    participationMode,
                });
            const now = new Date();
            // Serialize two first-time contact inserts against the same project.
            if (
                request.content !== undefined ||
                request.contact !== undefined
            ) {
                await tx
                    .update(projectTable)
                    .set({ updatedAt: now })
                    .where(eq(projectTable.id, current.project.id));
            }
            const { workIds, languageChanged } = request.defaults
                ? await applyManagedProjectDefaults({
                      tx,
                      emailFields: emailChanged
                          ? projectEmailUpdateFields({ enabled: emailEnabled, now, userId })
                          : undefined,
                      current,
                      request: request.defaults,
                      prepared,
                      replacingContent: content !== undefined,
                      now,
                  })
                : { workIds: [], languageChanged: false };
            if (content !== undefined) {
                workIds.push(
                    ...(await saveManagedProjectContent({
                        db: tx,
                        current,
                        content,
                        prepared,
                        languageChanged,
                        languageSettings:
                            request.defaults?.languageSettings ??
                            current.settings.languageSettings,
                        now,
                    })),
                );
            }
            if (request.contact !== undefined) {
                const { contact, project } = current;
                if (request.contact === null) {
                    if (emailEnabled || current.settings.contactRemovalBlocked)
                        throw httpErrors.badRequest(
                            "This project contact cannot be removed",
                        );
                    if (contact !== undefined)
                        await tx
                            .update(projectContactTable)
                            .set({ deletedAt: now, updatedAt: now })
                            .where(eq(projectContactTable.id, contact.id));
                } else {
                    const {
                        email,
                        firstName,
                        lastName,
                        roleLabel,
                        websiteUrl,
                    } = request.contact;
                    const values = {
                        email: normalizeEmail(email),
                        firstName: firstName ?? null,
                        lastName: lastName ?? null,
                        roleLabel: roleLabel ?? null,
                        websiteUrl: websiteUrl ?? null,
                        updatedAt: now,
                    };
                    if (contact === undefined) {
                        await tx
                            .insert(projectContactTable)
                            .values({ ...values, projectId: project.id });
                    } else {
                        await tx
                            .update(projectContactTable)
                            .set(values)
                            .where(eq(projectContactTable.id, contact.id));
                    }
                }
            }
            if (emailChanged) {
                const row = await getProjectConfigurationRow({db: tx, projectSlug: current.project.slug});
                if (!row || (emailEnabled && !row.feature_available)) throw httpErrors.forbidden();
                if (emailEnabled && !normalizeContactEmail(row.contact_email))
                    throw httpErrors.badRequest("Email updates require a project contact email");
                if (await hasActiveDelivery({db: tx, projectId: row.project_id}))
                    throw httpErrors.locked("An email update is being delivered");
            }
            let refreshes: ProjectSurveyRefreshes | undefined;
            if (request.surveyEdit !== undefined) {
                const savedSurvey = await saveProjectSurveyInTransaction({
                    db: tx,
                    current: {
                        projectId: current.project.id,
                        revision: current.settings.surveyRevision,
                        survey: current.settings.survey,
                    },
                    request: request.surveyEdit,
                });
                workIds.push(...savedSurvey.workIds);
                refreshes = savedSurvey.refreshes;
            }
            return {
                result: {
                    kind: "saved",
                    settings: (await readProjectSettings(scope)).settings,
                },
                workIds,
                refreshes,
            };
        },
    });
    const { result, workIds, refreshes } = saved;
    await wakeProjectSurveyAnalysis({ valkey, refreshes });
    await wakeTranslationWorker({ workIds, enqueueTranslationWork });
    return result;
}

export async function updateProjectSlug({
    db,
    userId,
    currentProjectSlug,
    newProjectSlug,
}: {
    db: ProjectOwnershipDatabase;
    userId: string;
    currentProjectSlug: string;
    newProjectSlug: string;
}): Promise<UpdateProjectSlugResponse> {
    return await withProjectOwnershipTransaction<UpdateProjectSlugResponse>({
        db,
        retrySerializationFailure: true,
        operation: async (tx) => {
            await requireProjectListingAccess({
                tx,
                userId,
                projectSlug: currentProjectSlug,
            });
            const projects = await tx
                .select({ id: projectTable.id })
                .from(projectTable)
                .where(
                    and(
                        eq(projectTable.slug, currentProjectSlug),
                        isNull(projectTable.autoProvisionedForOrganizationId),
                        isNull(projectTable.deletedAt),
                    ),
                )
                .for("no key update");
            const project = projects.at(0);
            if (!project)
                return { success: false, reason: "project_not_found" };
            const claimed = await claimProjectAddress({
                tx,
                projectId: project.id,
                publicSlug: newProjectSlug,
            });
            return claimed
                ? { success: true }
                : { success: false, reason: "project_slug_already_exists" };
        },
    });
}

export async function updateProjectAndScheduleTranslations({
    db,
    userId,
    data,
    googleCloudCredentials,
    enqueueTranslationWork,
}: {
    db: ProjectOwnershipDatabase;
    userId: string;
    data: UpdateProjectRequest;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
    enqueueTranslationWork: (workIds: number[]) => Promise<void>;
}): Promise<UpdateProjectResponse> {
    let result: UpdateProjectServiceResponse;
    try {
        result = await updateProject({
            db,
            userId,
            data,
            googleCloudCredentials,
        });
    } catch (error) {
        if (
            error instanceof Error &&
            "statusCode" in error &&
            error.statusCode === 409
        )
            return { success: false, reason: "project_conflict" };
        throw error;
    }
    if (!result.success) return result;

    await wakeTranslationWorker({
        workIds: result.eagerContentTranslationWorkIds,
        enqueueTranslationWork,
    });
    return {
        success: true,
        projectId: result.projectId,
        projectSlug: result.projectSlug,
    };
}

export async function updateProject({
    db,
    userId,
    data,
    googleCloudCredentials,
}: {
    db: ProjectOwnershipDatabase;
    userId: string;
    data: UpdateProjectRequest;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
}): Promise<UpdateProjectServiceResponse> {
    // The address is changed exclusively by the dedicated rename operation.
    if (!data.expectedRevision || data.currentProjectSlug !== data.projectSlug)
        return { success: false, reason: "project_conflict" };
    const replacementBody =
        data.body === undefined
            ? undefined
            : sanitizeProjectBody(data.body ?? undefined);
    const prepared = await prepareProjectLanguage({
        db,
        userId,
        googleCloudCredentials,
        target: { projectSlug: data.currentProjectSlug },
        changes: {
            projectTitle: data.projectTitle,
            subtitle: data.subtitle,
            bodyPlainText: replacementBody?.bodyPlainText,
            dynamicTranslationEnabled:
                data.languageSettings?.dynamicTranslationEnabled,
        },
    });
    try {
        return await withProjectOwnershipTransaction({
            db,
            operation: (tx) =>
                editProject({
                    tx,
                    userId,
                    request: data,
                    replacementBody,
                    prepared,
                }),
        });
    } catch (error) {
        if (isUniqueViolation(error))
            return { success: false, reason: getUniqueViolationReason(error) };
        throw error;
    }
}

async function editProject({
    tx,
    userId,
    request,
    replacementBody,
    prepared,
}: {
    tx: PostgresTransaction;
    userId: string;
    request: UpdateProjectRequest;
    replacementBody: SanitizedProjectBody | undefined;
    prepared: PreparedLanguage;
}): Promise<UpdateProjectServiceResponse> {
    const snapshot = await readProjects({
        db: tx,
        projectSlug: request.currentProjectSlug,
    });
    const current = snapshot.projectList.at(0);
    const project = snapshot.projectRow;
    if (!current || !project) {
        return { success: false, reason: "project_not_found" };
    }
    if (!(await isSiteOrgAdminAccount({ db: tx, userId }))) {
        await requireProjectCapabilityBySlug({
            db: tx,
            userId,
            projectSlug: request.currentProjectSlug,
            capability: "project_update",
            ownerOrganizationSlugs: request.ownerOrganizationSlugs,
        });
    }
    if (snapshot.editRevision !== request.expectedRevision)
        return { success: false, reason: "project_conflict" };
    if (
        request.contact === null &&
        (await hasExplicitlyEnabledConversation({
            db: tx,
            projectId: project.projectId,
        }))
    )
        throw httpErrors.badRequest(
            "Email updates require a project contact email",
        );
    if (
        project.emailUpdatesEnabled &&
        (request.contact === null ||
            (request.participationMode !== undefined &&
                request.participationMode !== project.participationMode &&
                request.participationMode !== "email_verification"))
    )
        throw httpErrors.badRequest(
            "Email updates require a contact email and email verification",
        );

    const data = {
        ...request,
        subtitle:
            request.subtitle === undefined
                ? current.subtitle
                : (request.subtitle ?? undefined),
        bannerPath:
            request.bannerPath === undefined
                ? current.bannerPath
                : (request.bannerPath ?? undefined),
        bannerIsFullPath: request.bannerIsFullPath ?? current.bannerIsFullPath,
        languageSettings: request.languageSettings ?? current.languageSettings,
    };

    const ownerOrganizationSlugs = uniqueStrings(data.ownerOrganizationSlugs);
    const newLinks = new Set(
        ownerOrganizationSlugs.filter(
            (slug) => !current.ownerOrganizationSlugs.includes(slug),
        ),
    );
    const slugs = new Set(ownerOrganizationSlugs);
    for (const item of request.attributions ?? []) {
        if (item.source !== "organization") continue;
        slugs.add(item.organizationSlug);
        if (
            !current.attributions.some(
                (previous) =>
                    previous.source === "organization" &&
                    previous.organizationSlug === item.organizationSlug &&
                    previous.role === item.role &&
                    previous.attributionSlugId === item.attributionSlugId,
            )
        )
            newLinks.add(item.organizationSlug);
    }
    if (data.contact?.organizationSlug) {
        slugs.add(data.contact.organizationSlug);
        if (current.contact?.organizationSlug !== data.contact.organizationSlug)
            newLinks.add(data.contact.organizationSlug);
    }
    const retained = [...slugs].filter((slug) => !newLinks.has(slug));
    const organizationLookup = await getListedOrganizationsBySlug({
        db: tx,
        allowUnlistedSlugs: retained,
        slugs: [...slugs],
    });
    if (!organizationLookup.success) {
        return organizationLookup;
    }
    const requestedOwnerIds = ownerOrganizationSlugs.map((slug) =>
        getOrganizationId({
            organizationsBySlug: organizationLookup.organizationsBySlug,
            slug,
        }),
    );

    const currentBodyPlainText = storedProjectBodyText(project);
    const sanitizedProjectBody = replacementBody ?? {
        body: current.body,
        bodyPlainText: currentBodyPlainText,
    };
    const bodyPlainText = sanitizedProjectBody.bodyPlainText;
    const languageTextChanged =
        project.projectContentId === null ||
        project.contentTitle !== data.projectTitle ||
        current.subtitle !== data.subtitle ||
        currentBodyPlainText !== bodyPlainText;
    const translatedContentChanged =
        languageTextChanged || current.body !== sanitizedProjectBody.body;
    const shouldRefreshLanguageMetadata =
        languageTextChanged ||
        (data.languageSettings.dynamicTranslationEnabled &&
            !project.dynamicTranslationEnabled);
    const projectLanguageMetadata = shouldRefreshLanguageMetadata
        ? checkedProjectLanguage({
              prepared,
              projectId: project.projectId,
              source: {
                  projectTitle: data.projectTitle,
                  subtitle: data.subtitle ?? null,
                  bodyPlainText,
                  useGoogleLanguageDetection:
                      data.languageSettings.dynamicTranslationEnabled,
              },
          })
        : undefined;
    const normalizedLanguageSettings = normalizeProjectLanguageSettings({
        languageSettings: data.languageSettings,
    });
    const sourceSubtitleRequired = projectSubtitleRequiresLocalization(
        data.subtitle,
    );
    const sourceBodyRequired = projectBodyRequiresLocalization(bodyPlainText);
    const languageChanged =
        !isDeepStrictEqual(
            normalizedLanguageSettings.targetLanguageCodes.toSorted(),
            current.languageSettings.targetLanguageCodes.toSorted(),
        ) ||
        normalizedLanguageSettings.dynamicTranslationEnabled !==
            project.dynamicTranslationEnabled;
    const contentLocalizations =
        data.contentLocalizations === undefined
            ? undefined
            : sanitizeProjectContentLocalizations({
                  localizations: data.contentLocalizations,
                  targetLanguageCodes:
                      normalizedLanguageSettings.targetLanguageCodes,
                  localizedSubtitleRequired: sourceSubtitleRequired,
                  localizedBodyRequired: sourceBodyRequired,
              });
    if (languageChanged && !contentLocalizations)
        throw httpErrors.badRequest("Expected project localizations");
    if (
        contentLocalizations &&
        !normalizedLanguageSettings.dynamicTranslationEnabled
    ) {
        assertCompleteManualProjectContentLocalizations({
            targetLanguageCodes: normalizedLanguageSettings.targetLanguageCodes,
            localizations: contentLocalizations,
            sourceSubtitleRequired,
            sourceBodyRequired,
        });
    }
    const sourceLanguageMetadata: ContentLanguageMetadata =
        projectLanguageMetadata ?? {
            sourceLanguageCode: project.sourceLanguageCode,
            sourceRawLanguageCode: project.sourceRawLanguageCode,
            sourceLanguageProvider: project.sourceLanguageProvider,
            sourceLanguageConfidence: project.sourceLanguageConfidence,
        };
    const targetLanguagePolicy = getProjectTranslationTargetLanguagePolicy({
        languageSettings: {
            dynamicTranslationEnabled:
                normalizedLanguageSettings.dynamicTranslationEnabled,
            defaultLanguageCode:
                sourceLanguageToDisplayLanguage({
                    sourceLanguageCode:
                        sourceLanguageMetadata.sourceLanguageCode,
                }) ?? getImplicitDefaultDisplayLanguage(),
            targetLanguageCodes: normalizedLanguageSettings.targetLanguageCodes,
        },
    });

    const activeOwnerRows = await tx
        .select({
            organizationId: projectOrganizationOwnershipTable.organizationId,
        })
        .from(projectOrganizationOwnershipTable)
        .where(
            and(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    project.projectId,
                ),
                isNull(projectOrganizationOwnershipTable.deletedAt),
            ),
        );
    const activeOwnerIds = new Set(
        activeOwnerRows.map(({ organizationId }) => organizationId),
    );
    if (
        !(await lockListedProjectOrganizations({
            db: tx,
            projectId: project.projectId,
            allowUnlistedOrganizationIds: [
                ...organizationLookup.organizationsBySlug,
            ]
                .filter(([slug]) => retained.includes(slug))
                .map(([, org]) => org.id),
            organizationIds: [
                ...organizationLookup.organizationsBySlug.values(),
            ].map((organization) => organization.id),
        }))
    ) {
        throw httpErrors.conflict(
            "Project organization is no longer available",
        );
    }
    const now = new Date();
    const updatedProjects = await tx
        .update(projectTable)
        .set({
            title: data.projectTitle,
            participationMode: data.participationMode,
            dynamicTranslationEnabled: languageChanged
                ? normalizedLanguageSettings.dynamicTranslationEnabled
                : undefined,
            updatedAt: now,
        })
        .where(
            and(
                eq(projectTable.id, project.projectId),
                eq(projectTable.slug, data.currentProjectSlug),
                isNull(projectTable.deletedAt),
            ),
        )
        .returning({ currentContentId: projectTable.currentContentId });
    const updatedProject = updatedProjects.at(0);
    if (!updatedProject) {
        throw httpErrors.conflict("Project address changed");
    }
    if (updatedProject.currentContentId !== project.projectContentId)
        throw httpErrors.conflict("Project content changed");

    const bannerChanged =
        data.bannerPath !== current.bannerPath ||
        (data.bannerPath !== undefined &&
            data.bannerIsFullPath !== current.bannerIsFullPath);
    let projectContentId = project.projectContentId;
    let projectContentPublicId = project.currentContentPublicId;
    if (project.projectContentId === null) {
        const insertedContents = await tx
            .insert(projectContentTable)
            .values({
                projectId: project.projectId,
                title: data.projectTitle,
                subtitle: normalizeOptionalString(data.subtitle),
                body: sanitizedProjectBody.body ?? null,
                bodyPlainText,
                bannerPath: normalizeOptionalString(data.bannerPath),
                bannerIsFullPath: data.bannerIsFullPath,
                ...contentLanguageMetadataUpdateValues(
                    projectLanguageMetadata ??
                        UNKNOWN_CONTENT_LANGUAGE_METADATA,
                ),
            })
            .returning({
                contentId: projectContentTable.id,
                publicId: projectContentTable.publicId,
            });
        const insertedContent = insertedContents.at(0);
        if (insertedContent === undefined) {
            throw httpErrors.internalServerError(
                "Failed to create project content",
            );
        }
        projectContentId = insertedContent.contentId;
        projectContentPublicId = insertedContent.publicId;
        await tx
            .update(projectTable)
            .set({ currentContentId: insertedContent.contentId })
            .where(eq(projectTable.id, project.projectId));
    } else if (
        translatedContentChanged ||
        projectLanguageMetadata ||
        bannerChanged
    ) {
        await tx
            .update(projectContentTable)
            .set({
                title:
                    project.contentTitle === data.projectTitle
                        ? undefined
                        : data.projectTitle,
                subtitle: request.subtitle,
                body: replacementBody && (replacementBody.body ?? null),
                bodyPlainText: replacementBody?.bodyPlainText,
                ...(bannerChanged
                    ? {
                          bannerPath: data.bannerPath ?? null,
                          bannerGradient: null,
                          bannerIsFullPath: data.bannerIsFullPath,
                          bannerMediaAssetId: null,
                      }
                    : {}),
                ...(projectLanguageMetadata === undefined
                    ? {}
                    : contentLanguageMetadataUpdateValues(
                          projectLanguageMetadata,
                      )),
            })
            .where(eq(projectContentTable.id, project.projectContentId));

        if (translatedContentChanged) {
            await deleteMachineProjectContentTranslations({
                db: tx,
                projectContentId: project.projectContentId,
                now,
            });
        }
    }
    if (projectContentId === null || projectContentPublicId === null)
        throw httpErrors.internalServerError(
            "Project content was not persisted",
        );
    let manualLanguages: SupportedDisplayLanguageCodes[] = [];
    if (contentLocalizations) {
        // Vue only receives active variants. An omission can mean removal
        // only for a language visible both before and after the edit.
        const removableLanguageCodes =
            current.languageSettings.targetLanguageCodes.filter((code) =>
                normalizedLanguageSettings.targetLanguageCodes.includes(code),
            );
        await syncProjectBannerLocalizations({
            db: tx,
            projectContentId,
            localizations: contentLocalizations,
            removableLanguageCodes,
            now,
        });

        manualLanguages = await syncProjectContentLocalizations({
            db: tx,
            projectContentId,
            localizations: contentLocalizations,
            removableLanguageCodes,
            sourceLanguageMetadata,
            now,
        });
    }

    const projectSource: ProjectContentSource = {
        projectId: project.projectId,
        projectSlug: data.projectSlug,
        dynamicTranslationEnabled:
            targetLanguagePolicy.dynamicTranslationEnabled,
        contentId: projectContentId,
        publicId: projectContentPublicId,
        title: data.projectTitle,
        subtitle: normalizeOptionalString(data.subtitle),
        body: sanitizedProjectBody.body ?? null,
        sourceLanguageCode: sourceLanguageMetadata.sourceLanguageCode,
        sourceRawLanguageCode: sourceLanguageMetadata.sourceRawLanguageCode,
        sourceLanguageProvider: sourceLanguageMetadata.sourceLanguageProvider,
        sourceLanguageConfidence:
            sourceLanguageMetadata.sourceLanguageConfidence,
    };

    const removedOwners = await tx
        .update(projectOrganizationOwnershipTable)
        .set({ deletedAt: now })
        .where(
            and(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    project.projectId,
                ),
                isNull(projectOrganizationOwnershipTable.deletedAt),
                notInArray(
                    projectOrganizationOwnershipTable.organizationId,
                    requestedOwnerIds,
                ),
            ),
        )
        .returning({
            ownershipId: projectOrganizationOwnershipTable.id,
            organizationId: projectOrganizationOwnershipTable.organizationId,
        });
    const newOwners = requestedOwnerIds.filter((id) => !activeOwnerIds.has(id));
    if (newOwners.length > 0)
        await tx.insert(projectOrganizationOwnershipTable).values(
            newOwners.map((organizationId) => ({
                projectId: project.projectId,
                organizationId,
            })),
        );
    if (removedOwners.length > 0) {
        await revokeProjectOwnershipInvitations({
            db: tx,
            projectId: project.projectId,
            userId,
            removed: removedOwners,
        });
    }

    if (languageChanged) {
        await writeProjectLanguageTargets({
            db: tx,
            projectId: project.projectId,
            targetLanguageCodes: normalizedLanguageSettings.targetLanguageCodes,
            now,
        });
    }
    let inheritedWorkIds: number[] = [];
    const previousDefault =
        sourceLanguageToDisplayLanguage(project) ??
        getImplicitDefaultDisplayLanguage();
    if (
        languageChanged ||
        previousDefault !== targetLanguagePolicy.detectedTargetLanguageCode
    ) {
        inheritedWorkIds = await refreshInheritedConversationLanguageSettings({
            db: tx,
            projectId: project.projectId,
            dynamicTranslationEnabled:
                normalizedLanguageSettings.dynamicTranslationEnabled,
            targetLanguageCodes:
                targetLanguagePolicy.effectiveTargetLanguageCodes,
            now,
        });
    }
    if (data.contact !== undefined) {
        await tx
            .update(projectContactTable)
            .set({ deletedAt: now, updatedAt: now })
            .where(
                and(
                    eq(projectContactTable.projectId, project.projectId),
                    isNull(projectContactTable.deletedAt),
                ),
            );
        await insertProjectContact({
            db: tx,
            projectId: project.projectId,
            contact: data.contact ?? undefined,
            organizationsBySlug: organizationLookup.organizationsBySlug,
            externalOrganizationId: snapshot.contactRow?.externalOrganizationId,
        });
    }
    if (request.attributions !== undefined) {
        await saveLegacyCredits({
            tx,
            projectId: project.projectId,
            now,
            snapshot,
            organizationsBySlug: organizationLookup.organizationsBySlug,
            attributions: request.attributions,
            current: current.attributions,
        });
    }
    const eagerContentTranslationWorkIds =
        translatedContentChanged || languageChanged || contentLocalizations
            ? await createEagerContentTranslationWorkForKnownProject({
                  db: tx,
                  source: projectSource,
                  targetLanguagePolicy,
                  manualLanguages,
                  now,
              })
            : [];
    return {
        success: true,
        projectId: project.projectId,
        projectSlug: data.projectSlug,
        eagerContentTranslationWorkIds: inheritedWorkIds.concat(
            eagerContentTranslationWorkIds,
        ),
    };
}

type LegacyCredits = NonNullable<UpdateProjectRequest["attributions"]>;

async function saveLegacyCredits({
    tx,
    projectId,
    now,
    snapshot,
    organizationsBySlug,
    attributions,
    current,
}: {
    tx: PostgresTransaction;
    projectId: number;
    now: Date;
    snapshot: Pick<Awaited<ReturnType<typeof readProjects>>, "attributionRows">;
    organizationsBySlug: Map<string, OrganizationRecord>;
    attributions: LegacyCredits;
    current: LegacyCredits;
}) {
    // Release order/role slots while keeping the identities of retained credits.
    await tx
        .update(projectOrganizationAttributionTable)
        .set({ deletedAt: now })
        .where(
            and(
                eq(projectOrganizationAttributionTable.projectId, projectId),
                isNull(projectOrganizationAttributionTable.deletedAt),
            ),
        );
    const sortOrdersByRole = new Map<
        ProjectOrganizationAttributionRole,
        number
    >();
    const used = new Set<string>();
    for (const attribution of attributions) {
        const previous = snapshot.attributionRows.find(
            (row) => row.attributionSlugId === attribution.attributionSlugId,
        );
        const original = current.find(
            (row) => row.attributionSlugId === attribution.attributionSlugId,
        );
        if (attribution.attributionSlugId !== undefined) {
            if (
                !previous ||
                original?.source !== attribution.source ||
                used.has(attribution.attributionSlugId)
            )
                throw httpErrors.conflict("Project credit changed");
            used.add(attribution.attributionSlugId);
        }
        const sortOrder = getNextSortOrder({
            role: attribution.role,
            sortOrdersByRole,
        });

        const saveCredit = async (
            target:
                | { organizationId: number }
                | { externalOrganizationId: number },
        ) => {
            const values = {
                role: attribution.role,
                sortOrder,
                ...target,
                deletedAt: null,
            };
            if (previous) {
                await tx
                    .update(projectOrganizationAttributionTable)
                    .set(values)
                    .where(
                        eq(
                            projectOrganizationAttributionTable.slugId,
                            previous.attributionSlugId,
                        ),
                    );
            } else {
                await tx
                    .insert(projectOrganizationAttributionTable)
                    .values({ ...values, projectId });
            }
        };
        if (attribution.source === "organization") {
            await saveCredit({
                organizationId: getOrganizationId({
                    slug: attribution.organizationSlug,
                    organizationsBySlug,
                }),
            });
            continue;
        }
        if (
            previous?.externalOrganizationId != null &&
            original?.source === "external" &&
            JSON.stringify({
                ...original,
                attributionSlugId: undefined,
                role: attribution.role,
            }) ===
                JSON.stringify({ ...attribution, attributionSlugId: undefined })
        ) {
            await saveCredit({
                externalOrganizationId: previous.externalOrganizationId,
            });
            continue;
        }
        const keepLogo =
            original?.source === "external" &&
            original.imagePath === attribution.imagePath &&
            (!attribution.imagePath ||
                original.isFullImagePath === attribution.isFullImagePath);
        const insertedExternalOrganizations = await tx
            .insert(projectExternalOrganizationTable)
            .values({
                projectId,
                logoMediaAssetId: keepLogo ? previous?.logoMediaAssetId : null,
                displayName: attribution.displayName,
                defaultLanguageCode: attribution.defaultLanguageCode,
                description: attribution.description,
                imagePath: attribution.imagePath,
                isFullImagePath: attribution.isFullImagePath,
                websiteUrl: attribution.websiteUrl,
            })
            .returning({
                externalOrganizationId: projectExternalOrganizationTable.id,
            });
        const insertedExternalOrganization =
            insertedExternalOrganizations.at(0);
        if (insertedExternalOrganization === undefined) {
            throw httpErrors.internalServerError(
                "Failed to create external organization",
            );
        }

        await tx.insert(projectExternalOrganizationLocalizationTable).values({
            externalOrganizationId:
                insertedExternalOrganization.externalOrganizationId,
            languageCode: attribution.defaultLanguageCode,
            displayName: attribution.displayName,
            description: attribution.description ?? "",
            websiteUrl: attribution.websiteUrl,
            imagePath: attribution.imagePath,
            isFullImagePath: attribution.isFullImagePath,
        });

        const additionalLocalizations = attribution.additionalLocalizations
            .filter(
                (localization) =>
                    localization.languageCode !==
                    attribution.defaultLanguageCode,
            )
            .map((localization) => ({
                externalOrganizationId:
                    insertedExternalOrganization.externalOrganizationId,
                languageCode: localization.languageCode,
                displayName: localization.displayName,
                description: localization.description,
                websiteUrl: localization.websiteUrl,
                imagePath: localization.imagePath,
                isFullImagePath: localization.isFullImagePath,
            }));
        if (additionalLocalizations.length > 0) {
            await tx
                .insert(projectExternalOrganizationLocalizationTable)
                .values(additionalLocalizations)
                .onConflictDoNothing();
        }

        await saveCredit({
            externalOrganizationId:
                insertedExternalOrganization.externalOrganizationId,
        });
    }
    await retireUnusedExternalOrganizations({
        tx,
        projectId,
        now,
        externalIds: snapshot.attributionRows.flatMap((row) =>
            row.externalOrganizationId === null
                ? []
                : [row.externalOrganizationId],
        ),
    });
}

export async function updateProjectLanguageSettings({
    db,
    userId,
    data,
    googleCloudCredentials,
}: {
    db: PostgresJsDatabase;
    userId: string;
    data: UpdateProjectLanguageSettingsRequest;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
}): Promise<UpdateProjectLanguageSettingsServiceResponse> {
    const prepared = data.languageSettings.dynamicTranslationEnabled
        ? await prepareProjectLanguage({
              db,
              userId,
              googleCloudCredentials,
              target: { projectSlug: data.projectSlug },
              changes: { dynamicTranslationEnabled: true },
          })
        : undefined;
    const languageSettingsUpdate = await getPrimaryDatabase(db).transaction(
        async (tx) => {
            await lockActor({ db: tx, userId });
            const projects = await tx
                .select({ projectId: projectTable.id })
                .from(projectTable)
                .where(
                    and(
                        eq(projectTable.slug, data.projectSlug),
                        isNull(projectTable.deletedAt),
                    ),
                )
                .for("no key update");
            const project = projects.at(0);
            if (!project)
                return { success: false, reason: "project_not_found" } as const;
            await authorizeProjectManagement({
                db: tx,
                userId,
                projectSlug: data.projectSlug,
                capability: "project_update",
            });
            const now = new Date();
            const currentContentRows = await tx
                .select({
                    contentId: projectContentTable.id,
                    publicId: projectContentTable.publicId,
                    title: projectContentTable.title,
                    subtitle: projectContentTable.subtitle,
                    body: projectContentTable.body,
                    bodyPlainText: projectContentTable.bodyPlainText,
                    sourceLanguageCode: projectContentTable.sourceLanguageCode,
                    sourceRawLanguageCode:
                        projectContentTable.sourceRawLanguageCode,
                    sourceLanguageProvider:
                        projectContentTable.sourceLanguageProvider,
                    sourceLanguageConfidence:
                        projectContentTable.sourceLanguageConfidence,
                })
                .from(projectTable)
                .innerJoin(
                    projectContentTable,
                    eq(projectContentTable.id, projectTable.currentContentId),
                )
                .where(eq(projectTable.id, project.projectId))
                .limit(1);
            const currentContent = currentContentRows.at(0);
            let sourceLanguageMetadata: ContentLanguageMetadata | undefined;

            if (
                currentContent !== undefined &&
                data.languageSettings.dynamicTranslationEnabled
            ) {
                sourceLanguageMetadata = checkedProjectLanguage({
                    prepared,
                    projectId: project.projectId,
                    source: {
                        projectTitle: currentContent.title,
                        subtitle: currentContent.subtitle,
                        bodyPlainText: storedProjectBodyText(currentContent),
                        useGoogleLanguageDetection: true,
                    },
                });
            }

            const normalizedLanguageSettings = normalizeProjectLanguageSettings(
                {
                    languageSettings: data.languageSettings,
                },
            );

            if (!normalizedLanguageSettings.dynamicTranslationEnabled) {
                if (currentContent === undefined) {
                    return {
                        success: false,
                        reason: "missing_manual_project_content_localization",
                    } as const;
                }

                const bodyPlainText = storedProjectBodyText(currentContent);
                if (
                    !(await hasCompleteStoredManualProjectContentLocalizations({
                        db: tx,
                        projectContentId: currentContent.contentId,
                        targetLanguageCodes:
                            normalizedLanguageSettings.targetLanguageCodes,
                        sourceSubtitleRequired:
                            projectSubtitleRequiresLocalization(
                                currentContent.subtitle,
                            ),
                        sourceBodyRequired:
                            projectBodyRequiresLocalization(bodyPlainText),
                    }))
                ) {
                    return {
                        success: false,
                        reason: "missing_manual_project_content_localization",
                    } as const;
                }
            }

            await tx
                .update(projectTable)
                .set({
                    dynamicTranslationEnabled:
                        normalizedLanguageSettings.dynamicTranslationEnabled,
                    updatedAt: now,
                })
                .where(eq(projectTable.id, project.projectId));

            if (
                sourceLanguageMetadata !== undefined &&
                currentContent !== undefined
            ) {
                await tx
                    .update(projectContentTable)
                    .set(
                        contentLanguageMetadataUpdateValues(
                            sourceLanguageMetadata,
                        ),
                    )
                    .where(
                        eq(projectContentTable.id, currentContent.contentId),
                    );
            }

            await writeProjectLanguageTargets({
                db: tx,
                projectId: project.projectId,
                targetLanguageCodes:
                    normalizedLanguageSettings.targetLanguageCodes,
                now,
            });
            const defaultLanguageCode =
                sourceLanguageToDisplayLanguage({
                    sourceLanguageCode:
                        (sourceLanguageMetadata ?? currentContent)
                            ?.sourceLanguageCode ?? null,
                }) ?? getImplicitDefaultDisplayLanguage();
            const inheritedTargetLanguagePolicy =
                getProjectTranslationTargetLanguagePolicy({
                    languageSettings: {
                        dynamicTranslationEnabled:
                            normalizedLanguageSettings.dynamicTranslationEnabled,
                        defaultLanguageCode,
                        targetLanguageCodes:
                            normalizedLanguageSettings.targetLanguageCodes,
                    },
                });
            const inheritedWorkIds =
                await refreshInheritedConversationLanguageSettings({
                    db: tx,
                    projectId: project.projectId,
                    dynamicTranslationEnabled:
                        inheritedTargetLanguagePolicy.dynamicTranslationEnabled,
                    targetLanguageCodes:
                        inheritedTargetLanguagePolicy.effectiveTargetLanguageCodes,
                    now,
                });

            if (currentContent === undefined) {
                return {
                    success: true as const,
                    projectId: project.projectId,
                    eagerContentTranslationWorkIds: inheritedWorkIds,
                };
            }

            const projectSource: ProjectContentSource = {
                projectId: project.projectId,
                projectSlug: data.projectSlug,
                dynamicTranslationEnabled:
                    inheritedTargetLanguagePolicy.dynamicTranslationEnabled,
                contentId: currentContent.contentId,
                publicId: currentContent.publicId,
                title: currentContent.title,
                subtitle: currentContent.subtitle,
                body: currentContent.body,
                ...contentLanguageMetadataUpdateValues(
                    sourceLanguageMetadata ?? currentContent,
                ),
            };

            return {
                success: true as const,
                projectId: project.projectId,
                eagerContentTranslationWorkIds: inheritedWorkIds.concat(
                    await createEagerContentTranslationWorkForKnownProject({
                        db: tx,
                        source: projectSource,
                        targetLanguagePolicy: inheritedTargetLanguagePolicy,
                        now,
                    }),
                ),
            };
        },
    );

    return languageSettingsUpdate;
}

export async function updateProjectExternalOrganizationLocalization({
    db,
    data,
}: {
    db: PostgresJsDatabase;
    data: UpdateProjectExternalOrganizationLocalizationRequest;
}): Promise<UpdateProjectExternalOrganizationLocalizationResponse> {
    const imagePath =
        data.imagePath === undefined || data.imagePath.trim() === ""
            ? null
            : data.imagePath;
    const websiteUrl = data.websiteUrl ?? null;

    await db.transaction(async (tx) => {
        const now = new Date();
        await tx
            .select({ id: projectTable.id })
            .from(projectExternalOrganizationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, projectExternalOrganizationTable.projectId),
            )
            .where(
                eq(
                    projectExternalOrganizationTable.id,
                    data.externalOrganizationId,
                ),
            )
            .for("update", { of: projectTable });
        await tx
            .insert(projectExternalOrganizationLocalizationTable)
            .values({
                externalOrganizationId: data.externalOrganizationId,
                languageCode: data.languageCode,
                displayName: data.displayName,
                description: data.description,
                websiteUrl,
                imagePath,
                isFullImagePath: data.isFullImagePath,
            })
            .onConflictDoUpdate({
                target: [
                    projectExternalOrganizationLocalizationTable.externalOrganizationId,
                    projectExternalOrganizationLocalizationTable.languageCode,
                ],
                targetWhere: isNull(
                    projectExternalOrganizationLocalizationTable.deletedAt,
                ),
                set: {
                    displayName: data.displayName,
                    description: data.description,
                    websiteUrl,
                    imagePath,
                    isFullImagePath: data.isFullImagePath,
                    deletedAt: null,
                    updatedAt: now,
                },
            });

        if (data.setAsDefault) {
            await tx
                .update(projectExternalOrganizationTable)
                .set({
                    defaultLanguageCode: data.languageCode,
                    displayName: data.displayName,
                    description: data.description,
                    websiteUrl,
                    imagePath,
                    isFullImagePath: data.isFullImagePath,
                    updatedAt: now,
                })
                .where(
                    and(
                        eq(
                            projectExternalOrganizationTable.id,
                            data.externalOrganizationId,
                        ),
                        isNull(projectExternalOrganizationTable.deletedAt),
                    ),
                );
        }
    });

    return { success: true };
}
