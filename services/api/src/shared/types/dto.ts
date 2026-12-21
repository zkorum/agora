/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { shortSlugIdSchema } from "./zod-slug-id.js";
import { readingTranslation } from "./reading-translation.js";
import { contributionReview } from "./abuse-report.js";
import { participantModerationNotice } from "./participant-moderation.js";
import {
    organizationHandle,
    readOrganizationHandleRequest,
} from "./organization-handles.js";
import { projectSurveySchema } from "../projectSurvey.js";
import { projectBannerGradientValues } from "./project.js";
import {
    conversationLinkSlugIdSchema,
    projectAddressSchema,
    projectInvitationAddressSchema,
    projectSlugIdSchema,
    publicProjectSlugSchema,
} from "./project-links.js";
import {
    gatheringToPolisGenerationStates,
    gatheringToPolisGenerationFailures,
} from "../gatheringToPolisGeneration.js";
import { zodParticipationModeSettingsSource } from "../participationMode.js";
import {
    gatheringCreation,
    gatheringAnswers,
    gatheringFieldInput,
    gatheringResponseFormat,
    gatheringVisibility,
    gatheringText,
} from "../gathering.js";
import {
    GATHERING_RESPONSE_PAGE_SIZE,
    MAX_GATHERING_FIELDS,
    MAX_GATHERING_WINDOW_PAGES,
} from "../gatheringLimits.js";
import {
    zodOrganizationRole,
    zodOrganizationManagementPermissions,
    zodProjectManagementPermissions,
} from "../organizationAccess.js";
import { QV_CREDIT_BUDGET } from "../utils/qv.js";
import {
    MAX_SEED_OPINIONS_PER_SUBMISSION,
    getDuplicateSeedOpinionIndexes,
} from "../seedOpinions.js";
import { htmlToCountedText } from "../richText.js";
import { participationIssue } from "../participationRequirements.js";
import { zodEmailBranding } from "../branding/emailBranding.js";
import {
    conversationEmailExampleConversations,
    zodConversationEmailExample,
} from "../branding/emailExamples.js";
import {
    zodExtendedConversationData,
    zodExtendedConversationDisplayData,
    zodSlugId,
    zodOpinionItem,
    zodDisplayedOpinionItem,
    zodAnalysisOpinionItem,
    zodConversationTitle,
    zodConversationBodyInput,
    zodConversationBodyOutput,
    zodOpinionContentInput,
    zodVotingOption,
    zodVotingAction,
    zodUsername,
    zodExtendedOpinionData,
    zodModerationReason,
    zodModerationExplanation,
    zodConversationModerationAction,
    zodOpinionModerationAction,
    zodConversationModerationProperties,
    zodOpinionModerationProperties,
    zodUserReportReason,
    zodUserReportExplanation,
    zodInboxNotificationItem,
    zodRegularNotificationItem,
    zodSecurityAddEmailNotification,
    zodPolisKey,
    zodAnalysisView,
    zodAnalysisViewOptionStatus,
    zodOrganization,
    zodOrganizationSlug,
    zodFeedSortAlgorithm,
    zodLinkType,
    zodPolisUrl,
    zodLanguagePreferences,
    zodExportStatus,
    zodExportBundleInfo,
    zodDateTimeFlexible,
    zodExportFailureReason,
    zodImportFailureReason,
    zodParticipationMode,
    zodParticipationBlockedReason,
    zodRichTextValidationFailureReason,
    zodRichTextSizeValidationFailureReason,
    zodComparisonAnswer,
    zodComparisonSessionState,
    zodConversationType,
    zodConversationTypeConfig,
    zodParticipantStatements,
    zodKnownDeviceLoginStatus,
    zodPolisConversationTypeConfig,
    zodRankingConversationTypeConfig,
    zodRankingMode,
    zodQvConversationTypeConfig,
    zodPolisVotingPresentation,
    zodConversationEffectiveMultilingualSetting,
    zodConversationLanguageSettingOutput,
    zodContentLanguageMetadataOutput,
    zodConversationMultilingualSetting,
    zodProjectLanguageSettings,
    zodConversationViewSnapshotCheckpointReason,
    zodRankingItemLifecycleStatus,
    zodExternalSourceConfig,
    zodSurveyConfig,
    zodSurveyConfigInput,
    zodSurveyAggregateRow,
    zodSurveyCompletionCounts,
    zodSurveyQuestionFormItem,
    zodParticipantSurveyQuestionId,
    zodSurveyGateSummary,
    zodSurveyResultsAccessLevel,
    zodSurveyRouteResolution,
    zodSurveyAnswerSubmission,
    zodGrantablePremiumFeature,
    zodPremiumFeature,
    zodUserId,
    zodPreferredOpinionGroupCount,
    zodContentTranslationSubject,
    zodLocalizedConversationContent,
    zodLocalizedOpinionContent,
    zodLocalizedProjectContent,
    zodLocalizedRankingItemContent,
    zodLocalizedSurveyQuestionContent,
    zodLocalizedContentDisplayMode,
    zodConversationDisplayedContent,
    zodRankingItemDisplayedContent,
    zodProjectDisplayedContent,
    zodSurveyQuestionDisplayedContent,
    zodSurveyQuestionResultDisplayContent,
    zodOpinionEditingAvailability,
    zodProjectOrganizationAttributionRole,
    zodProjectSlug,
    zodConversationProjectTarget,
    zodConversationProjectAssignment,
    zodHttpsUrl,
    createZodDisplayedContent,
    zodLocalizedGatheringFieldContent,
    zodLocalizedGatheringResponseContent,
    zodGatheringFieldDisplayedContent,
    zodGatheringResponseDisplayedContent,
    zodGatheringFieldTranslationSubject,
    zodGatheringResponseTranslationSubject,
} from "./zod.js";
import { zodEmail } from "./zod-email.js";
import {
    PROJECT_DOCUMENT_AUDIENCES,
    PROJECT_DOCUMENT_CONTENT_TYPES,
} from "../projectDocument.js";
import {
    ZodSupportedSpokenLanguageCodes,
    ZodSupportedDisplayLanguageCodes,
} from "../languages.js";
import {
    MAX_BYTES_RICH_TEXT_HTML,
    MAX_BYTES_CONVERSATION_BODY_HTML,
    MAX_BYTES_CONVERSATION_EMAIL_UPDATE_HTML,
    MAX_LENGTH_CONVERSATION_EMAIL_UPDATE,
    MAX_LENGTH_CONVERSATION_TITLE,
    MAX_LENGTH_DESCRIPTION_CREATOR,
    MAX_LENGTH_NAME_CREATOR,
    MAX_LENGTH_OPINION,
    MAX_LENGTH_TITLE,
    countUnicodeCodePoints,
    countUtf8Bytes,
    hasVisiblePlainText,
    removeNonDisplayControlCharacters,
} from "../shared.js";

function hasDefinedChange(changes: Record<string, unknown>): boolean {
    return Object.values(changes).some((value) => value !== undefined);
}

function hasDisjointDraftSettings({
    change,
    settings,
}: {
    change: Record<string, unknown>;
    settings?: Record<string, unknown>;
}): boolean {
    if (!settings) return true;
    return (
        (change.preModerationEnabledOverride === undefined ||
            settings.preModerationEnabledOverride === undefined) &&
        (change.participation === undefined ||
            settings.participation === undefined) &&
        (change.languageChoice === undefined || settings.language === undefined)
    );
}

type CsvFileResult =
    | { isValid: true; error?: undefined }
    | { isValid: false; error: string };

const csvFileResult = z
    .object({ isValid: z.boolean(), error: z.string().optional() })
    .refine(
        (result): result is CsvFileResult =>
            result.isValid === (result.error === undefined),
    );

const zodConversationEditPermissions = z
    .object({
        canEditNormalSettings: z.boolean(),
        canEditConversationContent: z.boolean(),
        canEditSurvey: z.boolean(),
        canDeleteSurvey: z.boolean(),
        canUseAnalysisVariantsPreference: z.boolean(),
        canUseDynamicTranslation: z.boolean(),
        restrictedPremiumFeatures: z.array(zodPremiumFeature),
        premiumEditAccessEndsAt: zodDateTimeFlexible.optional(),
    })
    .strict();

const zodAnalysisViewOptionBase = z
    .object({
        view: zodAnalysisView,
        resolvesToView: zodAnalysisView.optional(),
    })
    .strict();
const zodFixedMappingView = zodAnalysisView.exclude([
    "facilitator_preference",
    "auto",
]);
const zodMappingScore = z.number().int().min(0).max(100);
export const zodMappingReportOption = z.union([
    z.strictObject({
        view: zodAnalysisView.extract(["facilitator_preference", "auto"]),
        status: zodAnalysisViewOptionStatus.exclude(["locked"]),
        groupCount: z.number().int().min(2).max(6).nullable(),
    }),
    z.strictObject({
        view: zodFixedMappingView,
        status: z.literal("unavailable"),
    }),
    z.strictObject({
        view: zodFixedMappingView,
        status: zodAnalysisViewOptionStatus.exclude(["locked", "unavailable"]),
        scores: z.strictObject({
            overall: zodMappingScore,
            clarity: zodMappingScore.nullable(),
            balance: zodMappingScore.nullable(),
        }),
    }),
]);
const zodAnalysisViewOptionCandidate = z
    .object({
        candidateId: z.number().int().positive(),
        groupCount: z.number().int().min(2).max(6),
        assessment: z
            .object({
                selectionScore: z.number(),
                silhouetteScore: z.number().nullable(),
                balanceScore: z.number().nullable(),
            })
            .strict(),
    })
    .strict();
const zodRecommendedAnalysisViewOption = zodAnalysisViewOptionBase.extend({
    status: z.literal("recommended"),
    candidate: zodAnalysisViewOptionCandidate,
});
const zodAvailableAnalysisViewOption = zodAnalysisViewOptionBase.extend({
    status: z.literal("available"),
    candidate: zodAnalysisViewOptionCandidate,
});
const zodDiscouragedAnalysisViewOption = zodAnalysisViewOptionBase.extend({
    status: z.literal("discouraged"),
    candidate: zodAnalysisViewOptionCandidate,
});
const zodLockedAnalysisViewOption = zodAnalysisViewOptionBase.extend({
    status: z.literal("locked"),
    reason: z.literal("analysis_variants_not_available"),
});
const zodFixedGroupCountUnavailableAnalysisViewOption =
    zodAnalysisViewOptionBase.extend({
        status: z.literal("unavailable"),
        reason: z.literal("fixed_group_count_unavailable"),
        groupCount: z.number().int().min(2).max(6),
    });
const zodRecommendedDefaultUnavailableAnalysisViewOption =
    zodAnalysisViewOptionBase.extend({
        status: z.literal("unavailable"),
        reason: z.literal("recommended_default_unavailable"),
    });
const zodAnalysisFrameOpinionListKind = z.enum([
    "agreements",
    "disagreements",
    "divisive",
]);

const zodContentTranslationConversationResponse = z
    .object({
        success: z.literal(true),
        subject: z
            .object({
                kind: z.literal("conversation"),
                conversationSlugId: zodSlugId,
            })
            .strict(),
        content: zodLocalizedConversationContent,
    })
    .strict();

const zodContentTranslationOpinionResponse = z
    .object({
        success: z.literal(true),
        subject: z
            .object({
                kind: z.literal("opinion"),
                conversationSlugId: zodSlugId,
                opinionSlugId: zodSlugId,
                sourceVersion: z.uuid(),
            })
            .strict(),
        content: zodLocalizedOpinionContent,
    })
    .strict();

const zodContentTranslationSurveyQuestionResponse = z
    .object({
        success: z.literal(true),
        subject: z
            .object({
                kind: z.literal("survey_question"),
                conversationSlugId: zodSlugId,
                questionSlugId: zodSlugId,
            })
            .strict(),
        content: zodLocalizedSurveyQuestionContent,
    })
    .strict();

const zodContentTranslationProjectResponse = z
    .object({
        success: z.literal(true),
        subject: z
            .object({
                kind: z.literal("project"),
                projectSlug: zodProjectSlug,
                sourceVersion: z.uuid(),
            })
            .strict(),
        content: zodLocalizedProjectContent,
    })
    .strict();

const zodContentTranslationRankingItemResponse = z
    .object({
        success: z.literal(true),
        subject: z
            .object({
                kind: z.literal("ranking_item"),
                conversationSlugId: zodSlugId,
                itemSlugId: zodSlugId,
                sourceVersion: z.uuid(),
            })
            .strict(),
        content: zodLocalizedRankingItemContent,
    })
    .strict();

const zodContentTranslationResponse = z.union([
    z
        .object({
            success: z.literal(true),
            subject: zodGatheringFieldTranslationSubject,
            content: zodLocalizedGatheringFieldContent,
        })
        .strict(),
    z
        .object({
            success: z.literal(true),
            subject: zodGatheringResponseTranslationSubject,
            content: zodLocalizedGatheringResponseContent,
        })
        .strict(),
    zodContentTranslationConversationResponse,
    zodContentTranslationOpinionResponse,
    zodContentTranslationSurveyQuestionResponse,
    zodContentTranslationProjectResponse,
    zodContentTranslationRankingItemResponse,
    z
        .object({
            success: z.literal(false),
            reason: z.literal("content_translation_not_enabled"),
            multilingualSetting: zodConversationEffectiveMultilingualSetting,
        })
        .strict(),
    z
        .object({
            success: z.literal(false),
            reason: z.literal("participation_blocked"),
            blockedReason: zodParticipationBlockedReason,
        })
        .strict(),
]);

const zodConversationContentMode = zodLocalizedContentDisplayMode;
const zodConversationContentRequestMode = z.enum([
    "read_existing",
    "queue_if_missing",
]);
const zodProjectTitle = z.string().trim().min(1).max(MAX_LENGTH_TITLE);
const zodOptionalNonEmptyText = z.string().trim().min(1).optional();
const zodOrganizationLocalization = z
    .object({
        languageCode: ZodSupportedDisplayLanguageCodes,
        displayName: z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR),
        description: z.string().trim().max(MAX_LENGTH_DESCRIPTION_CREATOR),
        websiteUrl: zodHttpsUrl.optional(),
        imagePath: zodOptionalNonEmptyText,
        isFullImagePath: z.boolean(),
    })
    .strict();
const zodProjectExternalOrganizationLocalizationInput = z
    .object({
        languageCode: ZodSupportedDisplayLanguageCodes,
        displayName: z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR),
        description: z.string().trim().max(MAX_LENGTH_DESCRIPTION_CREATOR),
        websiteUrl: zodHttpsUrl.optional(),
        imagePath: zodOptionalNonEmptyText,
        isFullImagePath: z.boolean().default(false),
    })
    .strict();
const zodProjectContactPersonName = z
    .string()
    .min(1)
    .max(MAX_LENGTH_NAME_CREATOR);
const zodProjectContactPersonNameInput = z
    .string()
    .trim()
    .min(1)
    .max(MAX_LENGTH_NAME_CREATOR);
const zodProjectContactBase = z
    .object({
        firstName: zodProjectContactPersonName.optional(),
        lastName: zodProjectContactPersonName.optional(),
        roleLabel: z.string().min(1).max(MAX_LENGTH_TITLE).optional(),
        email: zodEmail.optional(),
        organizationSlug: zodOrganizationSlug.optional(),
        websiteUrl: zodHttpsUrl.optional(),
        imagePath: z.string().min(1).optional(),
        isFullImagePath: z.boolean().default(false),
    })
    .strict();
// Existing contacts without email still need to round-trip through read APIs.
const zodProjectContact = z.union([
    zodProjectContactBase.extend({ firstName: zodProjectContactPersonName }),
    zodProjectContactBase.extend({
        firstName: z.never().optional(),
        lastName: zodProjectContactPersonName,
    }),
    zodProjectContactBase.extend({
        firstName: z.never().optional(),
        lastName: z.never().optional(),
        organizationSlug: zodOrganizationSlug,
    }),
    zodProjectContactBase.extend({
        firstName: z.never().optional(),
        lastName: z.never().optional(),
        organizationSlug: z.never().optional(),
        email: zodEmail,
    }),
]);
const zodCreateProjectContact = zodProjectContactBase.extend({
    firstName: zodProjectContactPersonNameInput.optional(),
    lastName: zodProjectContactPersonNameInput.optional(),
    roleLabel: z.string().trim().min(1).max(MAX_LENGTH_TITLE).optional(),
    imagePath: zodOptionalNonEmptyText,
    email: zodEmail,
});
const zodAdminOrganization = zodOrganization
    .extend({
        defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
        localizations: z.array(zodOrganizationLocalization),
        canUseDynamicTranslation: z.boolean(),
    })
    .strict();
const zodAdminOrganizationOption = z
    .object({
        name: z.string().trim().min(1),
        slug: zodOrganizationSlug,
        canUseDynamicTranslation: z.boolean(),
    })
    .strict();
const zodAdminNoProjectEmailUpdatesContact = z
    .object({
        name: z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR).optional(),
        email: zodEmail,
    })
    .strict();
const zodAdminNoProjectEmailUpdatesConfiguration = z
    .object({
        hasEntitlement: z.boolean(),
        defaultEnabled: z.boolean(),
        contact: zodAdminNoProjectEmailUpdatesContact.optional(),
        canDeleteContact: z.boolean(),
    })
    .strict();
const zodCreateProjectFailureReason = z.enum([
    "unknown_organization_slug",
    "organization_not_listed",
    "project_slug_already_exists",
    "project_conflict",
    "dynamic_translation_entitlement_required",
]);
const zodUpdateOrganizationSlugFailureReason = z.enum([
    "organization_not_found",
    "organization_slug_already_exists",
]);
const zodUpdateProjectSlugFailureReason = z.enum([
    "project_not_found",
    "project_slug_already_exists",
]);
const zodUpdateProjectFailureReason = z.enum([
    "project_not_found",
    "unknown_organization_slug",
    "organization_not_listed",
    "project_slug_already_exists",
    "project_conflict",
    "dynamic_translation_entitlement_required",
]);
const zodUpdateProjectLanguageSettingsFailureReason = z.enum([
    "project_not_found",
    "dynamic_translation_entitlement_required",
    "missing_manual_project_content_localization",
]);
const zodGetConversationCreateProjectOptionsFailureReason = z.enum([
    "organization_not_available",
    "missing_conversation_create_capability",
]);
const zodConversationCreateFailure = z.discriminatedUnion("target", [
    z
        .object({
            target: z.literal("project"),
            reason: zodGetConversationCreateProjectOptionsFailureReason,
        })
        .strict(),
    z
        .object({
            target: z.literal("conversation_body"),
            reason: zodRichTextSizeValidationFailureReason,
            count: z.number().int().nonnegative(),
            limit: z.number().int().positive(),
        })
        .strict(),
    z
        .object({
            target: z.literal("seed_opinion"),
            reason: zodRichTextValidationFailureReason,
            index: z.number().int().nonnegative(),
            count: z.number().int().nonnegative(),
            limit: z.number().int().positive(),
        })
        .strict(),
]);
const zodConversationLanguageSettingsSource = z.enum([
    "conversation_override",
    "project_inherited",
]);
const zodConversationCreateEmailUpdateConfiguration = z
    .object({
        canConfigure: z.boolean(),
        hasParticipantContactEmail: z.boolean(),
        scopeDefaultEnabled: z.boolean(),
    })
    .strict();
const zodConversationCreateProjectOption = z
    .object({
        projectSlug: zodProjectSlug,
        projectTitle: zodProjectTitle,
        participationMode: zodParticipationMode,
        defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
        languageSettings: zodProjectLanguageSettings,
    })
    .strict();
const zodConversationCreateProjectOptionWithEmailUpdates =
    zodConversationCreateProjectOption
        .extend({
            emailUpdates: zodConversationCreateEmailUpdateConfiguration,
            canUseDynamicTranslation: z.boolean(),
        })
        .strict();

const zodConversationProjectOption = z.union([
    z
        .object({
            target: zodConversationProjectTarget.options[0],
            title: zodProjectTitle,
            participationMode: zodParticipationMode,
            organizationSlugs: z.array(zodOrganizationSlug).min(1),
            premiumFeatures: z.array(zodPremiumFeature),
            defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
            languageSettings: zodProjectLanguageSettings,
            emailUpdates: zodConversationCreateEmailUpdateConfiguration,
        })
        .strict(),
    z
        .object({
            target: zodConversationProjectTarget.options[1],
            premiumFeatures: z.array(zodPremiumFeature),
            emailUpdates: zodConversationCreateEmailUpdateConfiguration,
        })
        .strict(),
]);
const zodProjectContentLocalizationInput = z
    .object({
        languageCode: ZodSupportedDisplayLanguageCodes,
        projectTitle: zodProjectTitle.optional(),
        subtitle: z.string().trim().min(1).max(MAX_LENGTH_TITLE).optional(),
        body: zodConversationBodyInput,
        bannerPath: zodOptionalNonEmptyText,
        bannerIsFullPath: z.boolean().default(false),
    })
    .strict();
const zodProjectContentLocalizationOutput = zodProjectContentLocalizationInput
    .extend({
        body: zodConversationBodyOutput,
        bodyPlainText: z.string().optional(),
    })
    .strict();
const zodProjectContentLocalizationInputs = z
    .array(zodProjectContentLocalizationInput)
    .refine(
        (localizations) =>
            new Set(
                localizations.map((localization) => localization.languageCode),
            ).size === localizations.length,
        "Project content localizations must use unique languages",
    );
const zodProjectContentLocalizationOutputs = z
    .array(zodProjectContentLocalizationOutput)
    .refine(
        (localizations) =>
            new Set(
                localizations.map((localization) => localization.languageCode),
            ).size === localizations.length,
        "Project content localizations must use unique languages",
    );
const zodProjectDirectoryVisibility = z.enum(["listed", "unlisted"]);
const zodAdminProject = z
    .object({
        projectSlug: zodProjectSlug,
        projectTitle: zodProjectTitle,
        directoryVisibility: zodProjectDirectoryVisibility,
        participationMode: zodParticipationMode,
        ownerOrganizationSlugs: z.array(zodOrganizationSlug).min(1),
        subtitle: z.string().trim().min(1).max(MAX_LENGTH_TITLE).optional(),
        body: zodConversationBodyOutput,
        bodyPlainText: z.string().optional(),
        bannerPath: zodOptionalNonEmptyText,
        bannerIsFullPath: z.boolean(),
        contentLocalizations: zodProjectContentLocalizationOutputs,
        machineContentLocalizations: zodProjectContentLocalizationOutputs,
        languageSettings: zodProjectLanguageSettings,
        attributions: z.array(
            z.lazy(() => Dto.createProjectAttributionRequest),
        ),
        contact: zodProjectContact.optional(),
    })
    .strict();
const zodAdminProjectOption = z
    .object({
        projectSlug: zodProjectSlug,
        projectTitle: zodProjectTitle,
    })
    .strict();
const zodProjectPageActivityCursor = z
    .object({
        isIndexed: z.boolean(),
        createdAt: zodDateTimeFlexible,
        conversationId: z.number().int().positive(),
    })
    .strict();
const zodProjectPageLanguageOption = z
    .object({
        label: z.string().trim().min(1),
        value: ZodSupportedDisplayLanguageCodes,
        caption: z.string().trim().min(1).optional(),
        projectSupported: z.boolean().optional(),
        searchText: z.string().trim().min(1).optional(),
        shortLabel: z.string().trim().min(1).optional(),
    })
    .strict();
const zodProjectPageActivityContentVariant = z
    .object({
        title: zodConversationTitle,
        bodyPlainText: z.string().default(""),
    })
    .strict();
const zodProjectPageActivityDisplayedContent = createZodDisplayedContent(
    zodProjectPageActivityContentVariant,
    zodProjectPageActivityContentVariant,
);
const zodProjectPageActivityAlternateContent = z
    .object({
        mode: zodLocalizedContentDisplayMode,
        content: zodProjectPageActivityContentVariant,
    })
    .strict();
const zodProjectPageActivityBase = z
    .object({
        conversationType: zodConversationType,
        qvGeneration: z.number().int().nonnegative().optional(),
        prioritizationType: z.enum(["comparisons", "qv"]).optional(),
        isClosed: z.boolean(),
        createdAt: zodDateTimeFlexible,
        isEdited: z.boolean(),
        displayContent: zodProjectPageActivityDisplayedContent,
        stats: z
            .object({
                opinionCount: z.number().int().nonnegative(),
                participantCount: z.number().int().nonnegative(),
                voteCount: z.number().int().nonnegative(),
                qvStatsRevision: z.number().int().nonnegative().optional(),
            })
            .strict(),
    })
    .strict();
const zodProjectPageActivity = z.discriminatedUnion("isIndexed", [
    zodProjectPageActivityBase
        .extend({
            isIndexed: z.literal(true),
            slugId: zodSlugId,
        })
        .strict(),
    zodProjectPageActivityBase
        .extend({
            isIndexed: z.literal(false),
            alternateContent: zodProjectPageActivityAlternateContent.optional(),
        })
        .strict(),
]);
const zodProjectPageAttribution = z
    .object({
        role: zodProjectOrganizationAttributionRole,
        displayName: z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR),
        description: z.string().trim().min(1).optional(),
        websiteUrl: zodHttpsUrl.optional(),
        initials: z.string().trim().min(1).max(4),
        accentColor: z.string().trim().min(1),
        imageUrl: z.url().optional(),
    })
    .strict();
const zodProjectPageContactBase = z
    .object({
        firstName: zodProjectContactPersonName.optional(),
        lastName: zodProjectContactPersonName.optional(),
        roleLabel: z.string().min(1).max(MAX_LENGTH_TITLE).optional(),
        affiliationName: z
            .string()
            .min(1)
            .max(MAX_LENGTH_NAME_CREATOR)
            .optional(),
        imageUrl: z.url().optional(),
        email: zodEmail.optional(),
        websiteUrl: zodHttpsUrl.optional(),
    })
    .strict();
const zodProjectPageContact = z.union([
    zodProjectPageContactBase.extend({
        firstName: zodProjectContactPersonName,
    }),
    zodProjectPageContactBase.extend({
        firstName: z.never().optional(),
        lastName: zodProjectContactPersonName,
    }),
    zodProjectPageContactBase.extend({
        firstName: z.never().optional(),
        lastName: z.never().optional(),
        affiliationName: zodProjectContactPersonName,
    }),
    zodProjectPageContactBase.extend({
        firstName: z.never().optional(),
        lastName: z.never().optional(),
        affiliationName: z.never().optional(),
        email: zodEmail,
    }),
]);
const zodProjectDocumentLocalization = z
    .object({
        languageCode: ZodSupportedDisplayLanguageCodes,
        name: z.string().trim().min(1).max(MAX_LENGTH_TITLE),
        downloadFileName: z.string().trim().min(1).max(255),
    })
    .strict();
const zodProjectDocumentLocalizations = z
    .array(zodProjectDocumentLocalization)
    .min(1)
    .refine(
        (localizations) =>
            new Set(
                localizations.map((localization) => localization.languageCode),
            ).size === localizations.length,
        "Document localizations must use unique languages",
    );
const zodProjectDocumentUploadMetadata = z
    .object({
        projectSlug: zodProjectSlug,
        defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
        localizations: zodProjectDocumentLocalizations,
    })
    .strict()
    .refine(
        ({ defaultLanguageCode, localizations }) =>
            localizations.some(
                (localization) =>
                    localization.languageCode === defaultLanguageCode,
            ),
        {
            message: "Document localizations must include the default language",
            path: ["localizations"],
        },
    );
const zodProjectDocumentContentType = z.enum(PROJECT_DOCUMENT_CONTENT_TYPES);
const zodProjectDocumentAudience = z.enum(PROJECT_DOCUMENT_AUDIENCES);
const zodProjectDocumentParticipantVersion = z
    .object({
        audience: z.literal("participant"),
        contentType: zodProjectDocumentContentType,
    })
    .strict();
const zodProjectDocumentOwnerVersion = z
    .object({
        audience: z.literal("owner"),
        contentType: zodProjectDocumentContentType,
    })
    .strict();
const zodAdminProjectDocumentFile = z
    .object({
        originalFileName: z.string().trim().min(1),
        contentType: zodProjectDocumentContentType,
        byteSize: z.number().int().positive(),
    })
    .strict();
const zodAdminProjectDocument = z
    .object({
        documentId: z.uuid(),
        defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
        localizations: zodProjectDocumentLocalizations,
        participantFile: zodAdminProjectDocumentFile,
        ownerFile: zodAdminProjectDocumentFile.optional(),
        createdByUsername: zodUsername,
        createdAt: zodDateTimeFlexible,
        publishedAt: zodDateTimeFlexible,
    })
    .strict();
const zodProjectPageDocument = z
    .object({
        documentId: z.uuid(),
        languageCode: ZodSupportedDisplayLanguageCodes,
        name: z.string().trim().min(1).max(MAX_LENGTH_TITLE),
        versions: z
            .object({
                participant: zodProjectDocumentParticipantVersion,
                owner: zodProjectDocumentOwnerVersion.optional(),
            })
            .strict(),
    })
    .strict();
const zodProjectPageProject = z
    .object({
        slug: zodProjectSlug,
        displayContent: zodProjectDisplayedContent,
        dynamicTranslationEnabled: z.boolean(),
        bannerVariant: z.enum(["blue", "purple", "green"]),
        bannerGradient: z.enum(projectBannerGradientValues).optional(),
        bannerImageUrl: z.url().optional(),
        participationCount: z.number().int().nonnegative(),
        voteCount: z.number().int().nonnegative(),
        activityCount: z.number().int().nonnegative(),
        documents: z.array(zodProjectPageDocument),
        attributions: z.array(zodProjectPageAttribution),
        contact: zodProjectPageContact.optional(),
    })
    .strict();

const participantConversationCardBase = z.object({
    translation: readingTranslation.optional(),
    contentVersion: z.uuid(),
    title: z.string(),
    bodyPlainText: z.string(),
    isClosed: z.boolean(),
    createdAt: z.iso.datetime(),
    method: z.enum(["polis", "gathering", "bws", "pairwise", "qv"]),
});
const participantConversationCard = z.discriminatedUnion("isIndexed", [
    participantConversationCardBase
        .extend({
            isIndexed: z.literal(true),
            conversationSlugId: conversationLinkSlugIdSchema,
            stats: zodProjectPageActivityBase.shape.stats
                .pick({
                    opinionCount: true,
                    participantCount: true,
                })
                .optional(),
        })
        .strict(),
    participantConversationCardBase
        .extend({ isIndexed: z.literal(false) })
        .strict(),
]);
const participantProjectCursor = z
    .object({
        position: z.int().nonnegative(),
        revision: z.int().nonnegative(),
    })
    .strict();
const participantProjectRead = z
    .object({
        projectAddress: projectAddressSchema,
    })
    .strict();
const participantProjectConversationsPage = z
    .object({
        conversations: z.array(participantConversationCard),
        nextCursor: participantProjectCursor.optional(),
    })
    .strict();

export const CONVERSATION_EMAIL_UPDATE_SUBJECT_MAX_LENGTH = 140;
export const CONVERSATION_EMAIL_UPDATE_HTML_MAX_BYTES =
    MAX_BYTES_CONVERSATION_EMAIL_UPDATE_HTML;
export const CONVERSATION_EMAIL_UPDATE_PLAIN_TEXT_MAX_LENGTH =
    MAX_LENGTH_CONVERSATION_EMAIL_UPDATE;

function isSafeEmailSubject(subject: string): boolean {
    return (
        removeNonDisplayControlCharacters(subject) === subject &&
        !/[\t\n\r\u2028\u2029]/u.test(subject)
    );
}

export const zodConversationEmailUpdateSubject = z
    .string()
    .trim()
    .refine(hasVisiblePlainText, "Email subject must contain visible text")
    .refine(
        (subject) =>
            countUnicodeCodePoints(subject) <=
            CONVERSATION_EMAIL_UPDATE_SUBJECT_MAX_LENGTH,
        `Email subject must contain at most ${CONVERSATION_EMAIL_UPDATE_SUBJECT_MAX_LENGTH.toString()} Unicode characters`,
    )
    .refine(
        isSafeEmailSubject,
        "Email subject contains unsafe control characters",
    )
    .meta({
        minLength: 1,
        maxLength: CONVERSATION_EMAIL_UPDATE_SUBJECT_MAX_LENGTH,
    });
const zodConversationEmailUpdateBodyHtml = z
    .string()
    .min(1)
    .max(CONVERSATION_EMAIL_UPDATE_HTML_MAX_BYTES)
    .refine(
        (html) =>
            countUtf8Bytes(html) <= CONVERSATION_EMAIL_UPDATE_HTML_MAX_BYTES,
        "Email body HTML exceeds the UTF-8 byte limit",
    );

const zodConversationEmailUpdatePreferenceState = z.enum([
    "disabled",
    "enabled",
    "undisclosed",
]);
const zodConversationEmailUpdatePreferenceChoice = z.enum([
    "disabled",
    "enabled",
]);
const zodConversationEmailUpdateAvailability = z.enum([
    "available",
    "temporarily_unavailable",
]);
export const CONVERSATION_EMAIL_UPDATE_PREFERENCE_SEARCH_MAX_LENGTH = 100;
const zodConversationEmailUpdateCursor = z.string().trim().min(1).max(200);
const zodConversationEmailUpdateConversationBase = z
    .object({
        conversationSlugId: zodSlugId,
        title: zodConversationTitle,
        participationMode: zodParticipationMode,
        estimatedEligibleRecipientCount: z.number().int().nonnegative(),
        sendingEnabled: z.boolean(),
    })
    .strict();
const zodConversationEmailUpdateProjectConversations = z.tuple(
    [zodConversationEmailUpdateConversationBase],
    zodConversationEmailUpdateConversationBase,
);
const zodConversationEmailUpdateNoProjectConversation =
    zodConversationEmailUpdateConversationBase
        .extend({ participantContactEmail: zodEmail })
        .strict();
const zodConversationEmailUpdateNoProjectConversations = z.tuple(
    [zodConversationEmailUpdateNoProjectConversation],
    zodConversationEmailUpdateNoProjectConversation,
);
const zodConversationEmailUpdateProjectScopeBase = z
    .object({
        kind: z.literal("project"),
        unsubscribeScope: z.enum(["project", "conversation"]),
        projectSlug: zodProjectSlug,
        title: z.string().trim().min(1).max(MAX_LENGTH_TITLE),
        participantContactEmail: zodEmail,
    })
    .strict();
const zodConversationEmailUpdateNoProjectScopeBase = z
    .object({
        kind: z.literal("no_project"),
        unsubscribeScope: z.literal("conversation"),
        title: z.string().trim().min(1).max(MAX_LENGTH_TITLE),
    })
    .strict();
const zodConversationEmailUpdateScope = z.discriminatedUnion("kind", [
    zodConversationEmailUpdateProjectScopeBase.extend({
        conversations: zodConversationEmailUpdateProjectConversations,
    }),
    zodConversationEmailUpdateNoProjectScopeBase.extend({
        conversations: zodConversationEmailUpdateNoProjectConversations,
    }),
]);
const zodConversationEmailUpdateTransportScope = z.discriminatedUnion("kind", [
    zodConversationEmailUpdateProjectScopeBase.extend({
        conversations: z
            .array(zodConversationEmailUpdateConversationBase)
            .min(1),
    }),
    zodConversationEmailUpdateNoProjectScopeBase.extend({
        conversations: z
            .array(zodConversationEmailUpdateNoProjectConversation)
            .min(1),
    }),
]);
const zodConversationEmailUpdateProjectSelectionBase = z
    .object({
        kind: z.literal("project"),
        projectSlug: zodProjectSlug,
    })
    .strict();
const zodConversationEmailUpdateNoProjectSelection = z
    .object({
        kind: z.literal("no_project"),
        conversationSlugId: zodSlugId,
    })
    .strict();
const zodConversationEmailUpdateSelection = z.discriminatedUnion("kind", [
    zodConversationEmailUpdateProjectSelectionBase.extend({
        conversationSlugIds: z
            .tuple([zodSlugId], zodSlugId)
            .refine(
                (values) => values.length <= 1_000,
                "Conversation selection exceeds 1,000 conversations",
            )
            .refine(
                (values) => new Set(values).size === values.length,
                "Conversation selection contains duplicates",
            ),
    }),
    zodConversationEmailUpdateNoProjectSelection,
]);
const zodConversationEmailUpdateTransportSelection = z.discriminatedUnion(
    "kind",
    [
        zodConversationEmailUpdateProjectSelectionBase.extend({
            conversationSlugIds: z
                .array(zodSlugId)
                .min(1)
                .max(1_000)
                .refine(
                    (values) => new Set(values).size === values.length,
                    "Conversation selection contains duplicates",
                ),
        }),
        zodConversationEmailUpdateNoProjectSelection,
    ],
);
const zodConversationEmailUpdateContext = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("global") }).strict(),
    z
        .object({
            kind: z.literal("project"),
            projectSlug: zodProjectSlug,
        })
        .strict(),
    z
        .object({
            kind: z.literal("conversation"),
            conversationSlugId: zodSlugId,
        })
        .strict(),
]);
const zodConversationEmailUpdateHistorySummaryBase = z
    .object({
        updateId: z.uuid(),
        unsubscribeScope: z.enum(["project", "conversation"]),
        subject: zodConversationEmailUpdateSubject,
        acceptedAt: zodDateTimeFlexible,
        audienceEstimate: z.number().int().nonnegative(),
        ownerCopyCount: z.number().int().nonnegative(),
        scope: z.discriminatedUnion("kind", [
            z
                .object({
                    kind: z.literal("project"),
                    title: z.string().trim().min(1).max(MAX_LENGTH_TITLE),
                    projectSlug: zodProjectSlug,
                })
                .strict(),
            z
                .object({
                    kind: z.literal("no_project"),
                    title: z.string().trim().min(1).max(MAX_LENGTH_TITLE),
                })
                .strict(),
        ]),
        conversations: z
            .array(
                z
                    .object({
                        conversationSlugId: zodSlugId,
                        title: zodConversationTitle,
                    })
                    .strict(),
            )
            .min(1),
    })
    .strict();
const managementEmailUpdateSlugId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
const managementEmailScope = z
    .object({
        projectSlugId: projectSlugIdSchema,
        conversationSlugId: zodSlugId.optional(),
    })
    .strict();
const managementEmailSelection = managementEmailScope.extend({
    conversationSlugIds: z.array(zodSlugId).min(1).max(1_000),
});
const managementEmailUpdate = managementEmailScope.extend({
    updateSlugId: managementEmailUpdateSlugId,
});
const managementEmailScopeFailure = z
    .object({
        success: z.literal(false),
        reason: z.enum(["context_not_found", "conversation_not_found"]),
    })
    .strict();
const managementEmailHistoryItem = zodConversationEmailUpdateHistorySummaryBase
    .omit({ updateId: true, scope: true, unsubscribeScope: true })
    .extend({
        updateSlugId: managementEmailUpdateSlugId,
        status: z.enum([
            "preparing",
            "queued",
            "sending",
            "completed",
            "completed_with_failures",
            "stopping",
            "stopped",
            "failed",
        ]),
    });
export const zodConversationEmailUpdateHistorySummary = z.discriminatedUnion(
    "status",
    [
        zodConversationEmailUpdateHistorySummaryBase
            .extend({
                status: z.enum([
                    "preparing",
                    "queued",
                    "sending",
                    "completed",
                    "completed_with_failures",
                ]),
            })
            .strict(),
        zodConversationEmailUpdateHistorySummaryBase
            .extend({
                status: z.enum(["stopping", "stopped"]),
                reason: z.enum(["global_kill_switch", "legal_or_abuse_block"]),
            })
            .strict(),
        zodConversationEmailUpdateHistorySummaryBase
            .extend({
                status: z.literal("failed"),
                reason: z.enum([
                    "materialization_failed",
                    "no_eligible_participants",
                    "required_owner_copy_not_accepted",
                    "no_participant_provider_accepted",
                ]),
            })
            .strict(),
    ],
);
const zodConversationEmailUpdateHistoryRecordBase =
    zodConversationEmailUpdateHistorySummaryBase
        .extend({
            bodyHtml: z
                .string()
                .min(1)
                .max(CONVERSATION_EMAIL_UPDATE_HTML_MAX_BYTES),
        })
        .strict();
const zodConversationEmailUpdateHistoryRecord = z.discriminatedUnion("status", [
    zodConversationEmailUpdateHistoryRecordBase
        .extend({
            status: z.enum([
                "preparing",
                "queued",
                "sending",
                "completed",
                "completed_with_failures",
            ]),
        })
        .strict(),
    zodConversationEmailUpdateHistoryRecordBase
        .extend({
            status: z.enum(["stopping", "stopped"]),
            reason: z.enum(["global_kill_switch", "legal_or_abuse_block"]),
        })
        .strict(),
    zodConversationEmailUpdateHistoryRecordBase
        .extend({
            status: z.literal("failed"),
            reason: z.enum([
                "materialization_failed",
                "no_eligible_participants",
                "required_owner_copy_not_accepted",
                "no_participant_provider_accepted",
            ]),
        })
        .strict(),
]);
const zodConversationEmailUpdatePreferenceAvatar = z.discriminatedUnion(
    "kind",
    [
        z
            .object({
                kind: z.literal("user"),
                displayName: z
                    .string()
                    .trim()
                    .min(1)
                    .max(MAX_LENGTH_NAME_CREATOR),
                imageUrl: z.url().optional(),
            })
            .strict(),
        z
            .object({
                kind: z.literal("organization"),
                displayName: z
                    .string()
                    .trim()
                    .min(1)
                    .max(MAX_LENGTH_NAME_CREATOR),
                imageUrl: z.url().optional(),
            })
            .strict(),
    ],
);
const zodConversationEmailUpdatePreferenceConversationBase = z
    .object({
        conversationSlugId: zodSlugId,
        conversationTitle: zodConversationTitle,
        resolvedEnabled: z.boolean(),
        availability: zodConversationEmailUpdateAvailability,
        owner: zodConversationEmailUpdatePreferenceAvatar.optional(),
    })
    .strict();
const zodConversationEmailUpdatePreferenceConversation = z.discriminatedUnion(
    "preferenceKind",
    [
        zodConversationEmailUpdatePreferenceConversationBase
            .extend({
                preferenceKind: z.literal("explicit"),
                state: zodConversationEmailUpdatePreferenceChoice,
            })
            .strict(),
        zodConversationEmailUpdatePreferenceConversationBase
            .extend({
                preferenceKind: z.literal("project_inherited"),
                state: z.literal("undisclosed"),
            })
            .strict(),
        zodConversationEmailUpdatePreferenceConversationBase
            .extend({
                preferenceKind: z.literal("undisclosed"),
                state: z.literal("undisclosed"),
            })
            .strict(),
    ],
);
const zodConversationEmailUpdatePreferenceGroup = z.discriminatedUnion("kind", [
    z
        .object({
            kind: z.literal("project"),
            projectSlug: zodProjectSlug,
            projectTitle: z.string().trim().min(1).max(MAX_LENGTH_TITLE),
            state: zodConversationEmailUpdatePreferenceState,
            resolvedEnabled: z.boolean(),
            availability: zodConversationEmailUpdateAvailability,
            owner: zodConversationEmailUpdatePreferenceAvatar.optional(),
            conversations: z.array(
                zodConversationEmailUpdatePreferenceConversation,
            ),
            conversationNextCursor: zodConversationEmailUpdateCursor.optional(),
        })
        .strict(),
    z
        .object({
            kind: z.literal("no_project"),
            availability: zodConversationEmailUpdateAvailability,
            conversations: z.array(
                zodConversationEmailUpdatePreferenceConversation,
            ),
            conversationNextCursor: zodConversationEmailUpdateCursor.optional(),
        })
        .strict(),
]);
const zodConversationEmailUpdatePreferenceFocus = z.discriminatedUnion("kind", [
    z
        .object({
            kind: z.literal("project"),
            projectSlug: zodProjectSlug,
        })
        .strict(),
    z
        .object({
            kind: z.literal("conversation"),
            conversationSlugId: zodSlugId,
        })
        .strict(),
]);
const zodConversationEmailUpdateConfiguration = z.discriminatedUnion("target", [
    z
        .object({
            target: z.literal("project"),
            projectSlug: zodProjectSlug,
            canConfigure: z.boolean(),
            defaultEnabled: z.boolean(),
            participantContactEmail: zodEmail.optional(),
        })
        .strict(),
    z
        .object({
            target: z.literal("conversation"),
            conversationSlugId: zodSlugId,
            canConfigure: z.boolean(),
            scopeKind: z.enum(["project", "no_project"]),
            scopeDefaultEnabled: z.boolean(),
            setting: z.enum(["inherit", "enabled", "disabled"]),
            sendingEnabled: z.boolean(),
            hasHistory: z.boolean(),
            participantContactEmail: zodEmail.optional(),
        })
        .strict(),
]);
const zodConversationEmailUpdateActionToken = z
    .string()
    .min(22)
    .max(128)
    .regex(/^[A-Za-z0-9_-]+$/);
const zodConversationEmailUpdateActionConversation = z
    .object({
        conversationSlugId: zodSlugId,
        title: zodConversationTitle,
    })
    .strict();
const zodConversationEmailUpdateActionScope = z.discriminatedUnion("kind", [
    z
        .object({
            kind: z.literal("project"),
            projectSlug: zodProjectSlug,
            title: z.string().trim().min(1).max(MAX_LENGTH_TITLE),
            conversations: z.array(
                zodConversationEmailUpdateActionConversation,
            ),
        })
        .strict(),
    z
        .object({
            kind: z.literal("no_project"),
            conversations: z
                .array(zodConversationEmailUpdateActionConversation)
                .min(1),
        })
        .strict(),
]);
const zodConversationEmailUpdateActionUnavailable = z
    .object({
        success: z.literal(false),
        reason: z.literal("unavailable"),
    })
    .strict();
const zodConversationEmailUpdateActionMutationResponse = z.discriminatedUnion(
    "success",
    [
        z.object({ success: z.literal(true) }).strict(),
        zodConversationEmailUpdateActionUnavailable,
    ],
);

export const zodOpinionListFilter = z.enum([
    "discover",
    "new",
    "moderated",
    "hidden",
    "my_votes",
    "my_statements",
]);

export const zodCreatedOpinionPageCursor = z
    .object({
        kind: z.literal("created"),
        opinionSlugId: zodSlugId,
        createdAt: zodDateTimeFlexible,
        opinionId: z.number().int().positive(),
    })
    .strict();
export const zodDiscoverOpinionPageCursor = z
    .object({
        kind: z.literal("discover"),
        opinionSlugId: zodSlugId,
        createdAt: zodDateTimeFlexible,
        opinionId: z.number().int().positive(),
        wasVoted: z.boolean(),
        routingPriority: z.number().nullable(),
        routingSnapshotId: z.number().int().positive().nullable(),
    })
    .strict();
export const zodVotedOpinionPageCursor = z
    .object({
        kind: z.literal("votes"),
        opinionSlugId: zodSlugId,
        voteUpdatedAt: zodDateTimeFlexible,
        voteId: z.number().int().positive(),
    })
    .strict();

// AI seed suggestions (services/api/src/service/seedSuggestion.ts)
export const SEED_SUGGESTION_TARGET_COUNT = 3;
export const MAX_LENGTH_SEED_SUGGESTION_TIP = 1000;
export const MAX_SEED_SUGGESTION_EXISTING_STATEMENTS = 100;
export const MAX_LENGTH_SEED_SUGGESTION_EXISTING_STATEMENT = 1000;

export const FEED_PAGE_SIZE = 20;
export const FEED_HEAD_SIZE = 10;
const zodFeedCursorTimestamp = zodDateTimeFlexible.pipe(
    z
        .date()
        .min(new Date("0001-01-01T00:00:00Z"))
        .max(new Date("9999-12-31T23:59:59.999Z")),
);

const zodNewFeedCursor = z
    .object({
        conversationId: z.number().int().positive().max(2_147_483_647),
        createdAt: zodFeedCursorTimestamp,
    })
    .strict();
const zodPopularFeedCursor = zodNewFeedCursor.extend({
    score: z.number().min(0).max(2_147_483_647),
    rankedAt: zodFeedCursorTimestamp,
});
const zodFeedItem = z
    .object({
        conversationData: zodExtendedConversationData,
        displayContent: zodConversationDisplayedContent.optional(),
    })
    .strict();

const comparisonResultMetadata = z.object({
    itemSlugId: z.string(),
    avgRank: z.number().nullable(),
    score: z.number().nullable(),
    participantCount: z.number(),
    lifecycleStatus: zodRankingItemLifecycleStatus,
});

// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class Dto {
    static fetchFeedRequest = z.discriminatedUnion("sortAlgorithm", [
        z
            .object({
                polisAndBwsOnly: z.boolean().optional(),
                sortAlgorithm: z.literal("new"),
                cursor: zodNewFeedCursor.nullable(),
            })
            .strict(),
        z
            .object({
                polisAndBwsOnly: z.boolean().optional(),
                sortAlgorithm: z.literal("following"),
                cursor: zodPopularFeedCursor.nullable(),
            })
            .strict(),
    ]);
    static fetchFeedResponse = z.discriminatedUnion("sortAlgorithm", [
        z
            .object({
                sortAlgorithm: z.literal("new"),
                feedItemList: z.array(zodFeedItem).max(FEED_PAGE_SIZE),
                nextCursor: zodNewFeedCursor.nullable(),
            })
            .strict(),
        z
            .object({
                sortAlgorithm: z.literal("following"),
                feedItemList: z.array(zodFeedItem).max(FEED_PAGE_SIZE),
                nextCursor: zodPopularFeedCursor.nullable(),
            })
            .strict(),
    ]);
    static fetchFeedHeadRequest = z
        .object({
            polisAndBwsOnly: z.boolean().optional(),
            sortAlgorithm: zodFeedSortAlgorithm,
        })
        .strict();
    static fetchFeedHeadResponse = z
        .object({
            topConversationSlugIdList: z.array(zodSlugId).max(FEED_HEAD_SIZE),
        })
        .strict();
    static opinionPageCursor = z.discriminatedUnion("kind", [
        zodCreatedOpinionPageCursor,
        zodDiscoverOpinionPageCursor,
        zodVotedOpinionPageCursor,
    ]);
    static fetchOpinionPageRequest = z.discriminatedUnion("filter", [
        z
            .object({
                conversationSlugId: zodSlugId,
                filter: zodOpinionListFilter.extract(["discover"]),
                cursor: zodDiscoverOpinionPageCursor.nullable(),
            })
            .strict(),
        z
            .object({
                conversationSlugId: zodSlugId,
                filter: zodOpinionListFilter.extract(["my_votes"]),
                cursor: zodVotedOpinionPageCursor.nullable(),
            })
            .strict(),
        z
            .object({
                conversationSlugId: zodSlugId,
                filter: zodOpinionListFilter.extract([
                    "new",
                    "moderated",
                    "my_statements",
                ]),
                cursor: zodCreatedOpinionPageCursor.nullable(),
            })
            .strict(),
    ]);
    static fetchOpinionPageResponse = z
        .object({
            items: z.array(zodDisplayedOpinionItem),
            nextCursor: Dto.opinionPageCursor.nullable(),
        })
        .strict();
    static managedMappingOpinionsRequest = z
        .object({
            conversationSlugId: zodSlugId,
            filter: z.enum(["new", "moderated", "all"]),
            afterOpinionSlugId: zodSlugId.optional(),
        })
        .strict();
    static managedMappingOpinions = z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("other") }).strict(),
        z
            .object({
                kind: z.literal("mapping"),
                title: z.string(),
                items: z.array(
                    zodDisplayedOpinionItem.pick({
                        opinionSlugId: true,
                        createdAt: true,
                        username: true,
                        moderation: true,
                        isSeed: true,
                        displayContent: true,
                    }),
                ),
                nextOpinionSlugId: zodSlugId.optional(),
            })
            .strict(),
    ]);
    static managedMappingOpinionRequest = z
        .object({ conversationSlugId: zodSlugId, opinionSlugId: zodSlugId })
        .strict();
    static changeManagedMappingOpinionRequest = z.discriminatedUnion("action", [
        Dto.managedMappingOpinionRequest.extend({
            action: z.literal("move"),
            reason: zodModerationReason,
            explanation: zodModerationExplanation,
        }),
        Dto.managedMappingOpinionRequest.extend({ action: z.literal("undo") }),
    ]);
    static fetchHiddenOpinionPageRequest = z
        .object({
            conversationSlugId: zodSlugId,
            cursor: zodCreatedOpinionPageCursor.nullable(),
        })
        .strict();
    static fetchNextUnansweredOpinionRequest = z
        .object({
            conversationSlugId: zodSlugId,
            order: z.enum(["discover", "new"]),
            excludedOpinionSlugIds: z.array(zodSlugId).max(100).default([]),
        })
        .strict();
    static fetchNextUnansweredOpinionResponse = z.discriminatedUnion("status", [
        z
            .object({
                status: z.literal("ready"),
                opinion: zodDisplayedOpinionItem,
                remainingCount: z.number().int().positive(),
            })
            .strict(),
        z
            .object({
                status: z.literal("caught_up"),
                remainingCount: z.literal(0),
            })
            .strict(),
    ]);
    static fetchCommentStatsRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static fetchCommentStatsResponse = z
        .object({
            conversationViewSnapshotId: z.number().int().positive(),
            opinionCount: z.number().int().nonnegative(),
            voteCount: z.number().int().nonnegative(),
            participantCount: z.number().int().nonnegative(),
            totalOpinionCount: z.number().int().nonnegative(),
            totalVoteCount: z.number().int().nonnegative(),
            totalParticipantCount: z.number().int().nonnegative(),
            moderatedOpinionCount: z.number().int().nonnegative(),
            hiddenOpinionCount: z.number().int().nonnegative(),
            isClosed: z.boolean(),
        })
        .strict();
    static analysisFreshnessRequest = z
        .object({
            enablePrimaryFallback: z.boolean(),
            minimumConversationViewSnapshotId: z
                .number()
                .int()
                .positive()
                .nullable(),
            expectedDescriptionLocales: z.array(
                ZodSupportedDisplayLanguageCodes,
            ),
        })
        .strict();
    static analysisFrameKey = z
        .object({
            mode: z.enum(["live", "checkpoint"]),
            conversationViewSnapshotId: z.number().int().positive(),
            analysisSnapshotId: z.number().int().positive(),
            candidateId: z.number().int().positive(),
        })
        .strict();
    static analysisFrameCounters = z
        .object({
            opinionCount: z.number().int().nonnegative(),
            voteCount: z.number().int().nonnegative(),
            participantCount: z.number().int().nonnegative(),
            totalOpinionCount: z.number().int().nonnegative(),
            totalVoteCount: z.number().int().nonnegative(),
            totalParticipantCount: z.number().int().nonnegative(),
            moderatedOpinionCount: z.number().int().nonnegative(),
            hiddenOpinionCount: z.number().int().nonnegative(),
            isClosed: z.boolean(),
        })
        .strict();
    static groupDescriptionDisplay = z
        .object({
            displayedLocale: ZodSupportedDisplayLanguageCodes.nullable(),
        })
        .strict();
    static fetchAnalysisFrameManifestRequest = z
        .object({
            conversationSlugId: zodSlugId,
            analysisView: zodAnalysisView.optional(),
            checkpointViewSnapshotId: z.number().int().positive().optional(),
            freshness: Dto.analysisFreshnessRequest.nullable().default(null),
        })
        .strict();
    static fetchAnalysisFrameSectionRequest = z
        .object({
            conversationSlugId: zodSlugId,
            frameKey: Dto.analysisFrameKey,
            freshness: Dto.analysisFreshnessRequest.nullable().default(null),
        })
        .strict();
    static fetchAnalysisFrameOpinionListRequest =
        Dto.fetchAnalysisFrameSectionRequest
            .extend({
                kind: zodAnalysisFrameOpinionListKind,
            })
            .strict();
    static analysisViewOption = z.union([
        zodRecommendedAnalysisViewOption,
        zodAvailableAnalysisViewOption,
        zodDiscouragedAnalysisViewOption,
        zodLockedAnalysisViewOption,
        zodFixedGroupCountUnavailableAnalysisViewOption,
        zodRecommendedDefaultUnavailableAnalysisViewOption,
    ]);
    static analysisViewState = z
        .object({
            requestedView: zodAnalysisView,
            canonicalView: zodAnalysisView,
            resolvedGroupCount: z.number().int().min(2).max(6).nullable(),
            resolvedCandidateId: z.number().int().positive().nullable(),
            resolvedBy: z.enum([
                "auto",
                "facilitator_preference",
                "facilitator_fallback",
                "fixed_count",
                "locked_fallback",
                "unavailable_fixed_count",
                "no_analysis",
            ]),
            variantsEnabled: z.boolean(),
            options: z.array(Dto.analysisViewOption),
        })
        .strict();
    static analysisViewResolution = Dto.analysisViewState;
    static analysisConversationViewSnapshot = z
        .object({
            conversationViewSnapshotId: z.number().int().positive(),
            analysisSnapshotId: z.number().int().positive(),
            opinionCount: z.number().int().nonnegative(),
            voteCount: z.number().int().nonnegative(),
            participantCount: z.number().int().nonnegative(),
            totalOpinionCount: z.number().int().nonnegative(),
            totalVoteCount: z.number().int().nonnegative(),
            totalParticipantCount: z.number().int().nonnegative(),
            moderatedOpinionCount: z.number().int().nonnegative(),
            hiddenOpinionCount: z.number().int().nonnegative(),
            isClosed: z.boolean(),
        })
        .strict();
    static closedAnalysisInputMode = z.enum(["closing", "live"]);
    static communityResultsVisibility = z.enum([
        "everyone",
        "while_closed",
        "facilitators_only",
    ]);
    static publishedMappingResultPreferenceVersion = z
        .object({
            lifecycleVersion: z.uuid(),
            isClosed: z.boolean(),
            scope: z.enum(["future", "current_and_future"]),
            defaultInputMode: Dto.closedAnalysisInputMode,
            selectionRevision: z.number().int().nonnegative().optional(),
        })
        .strict();
    static publishedMappingResultPreference = z
        .object({
            version: Dto.publishedMappingResultPreferenceVersion,
            isLocked: z.boolean(),
            currentResult: z
                .object({
                    status: z.enum(["ready", "pending", "failed"]),
                    servedInputMode: Dto.closedAnalysisInputMode,
                    requestedInputMode: Dto.closedAnalysisInputMode,
                })
                .strict()
                .optional(),
        })
        .strict();
    static savePublishedMappingResultPreference = z
        .object({
            conversationSlugId: zodSlugId,
            expected: Dto.publishedMappingResultPreferenceVersion,
            inputMode: Dto.closedAnalysisInputMode,
        })
        .strict();
    private static closedAnalysisSelectionBase = z
        .object({
            closeId: z.number().int().positive(),
            selectionRevision: z.number().int().nonnegative(),
            isSwitchable: z.boolean(),
            servedInputMode: Dto.closedAnalysisInputMode,
        })
        .strict();
    static closedAnalysisSelection = z.discriminatedUnion("status", [
        Dto.closedAnalysisSelectionBase.extend({ status: z.literal("ready") }),
        Dto.closedAnalysisSelectionBase.extend({
            status: z.enum(["pending", "failed"]),
            requestedInputMode: Dto.closedAnalysisInputMode,
        }),
    ]);
    static setClosedAnalysisInputModeRequest = z
        .object({
            conversationSlugId: zodSlugId,
            closeId: z.number().int().positive(),
            selectionRevision: z.number().int().nonnegative(),
            inputMode: Dto.closedAnalysisInputMode,
        })
        .strict();
    static setClosedAnalysisInputModeResponse =
        Dto.closedAnalysisSelectionBase.pick({
            closeId: true,
            selectionRevision: true,
        });
    static analysisFrameManifest = z
        .object({
            closedAnalysisSelection: Dto.closedAnalysisSelection.optional(),
            frameKey: Dto.analysisFrameKey.optional(),
            conversationViewSnapshot:
                Dto.analysisConversationViewSnapshot.optional(),
            counters: Dto.analysisFrameCounters.optional(),
            emptyReason: z.string().optional(),
            analysisViewResolution: Dto.analysisViewResolution,
            aiLabelsExpected: z.boolean(),
            hasVotedOnAllAvailableOpinions: z.boolean().optional(),
        })
        .strict();
    static analysisFrameGroup = z
        .object({
            key: zodPolisKey,
            numUsers: z.number().int().nonnegative(),
            isUserInCluster: z.boolean(),
            representative: z.array(zodAnalysisOpinionItem),
        })
        .strict();
    static analysisFrameGroups = z
        .object({
            frameKey: Dto.analysisFrameKey,
            clusters: z.partialRecord(zodPolisKey, Dto.analysisFrameGroup),
        })
        .strict();
    static analysisFrameGroupLabel = z
        .object({
            key: zodPolisKey,
            aiLabel: z.string(),
            aiSummary: z.string(),
        })
        .strict();
    static analysisFrameGroupLabels = z
        .object({
            frameKey: Dto.analysisFrameKey,
            groupDescriptionDisplay: Dto.groupDescriptionDisplay,
            labels: z.partialRecord(zodPolisKey, Dto.analysisFrameGroupLabel),
        })
        .strict();
    static analysisFrameOpinionListKind = zodAnalysisFrameOpinionListKind;
    static analysisFrameOpinionList = z
        .object({
            frameKey: Dto.analysisFrameKey,
            kind: Dto.analysisFrameOpinionListKind,
            items: z.array(zodAnalysisOpinionItem),
        })
        .strict();
    static fetchAnalysisCheckpointsRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static analysisFrameContent = z
        .object({
            groups: Dto.analysisFrameGroups,
            agreements: Dto.analysisFrameOpinionList.extend({
                kind: z.literal("agreements"),
            }),
            disagreements: Dto.analysisFrameOpinionList.extend({
                kind: z.literal("disagreements"),
            }),
            divisive: Dto.analysisFrameOpinionList.extend({
                kind: z.literal("divisive"),
            }),
        })
        .strict();
    static fetchAnalysisFrameContentRequest =
        Dto.fetchAnalysisFrameSectionRequest.omit({ freshness: true });
    static analysisCheckpointReason = z
        .object({
            reason: zodConversationViewSnapshotCheckpointReason,
            groupCount: z.number().int().min(2).max(6).nullable(),
            previousGroupCount: z.number().int().min(2).max(6).nullable(),
            participantCount: z.number().int().nonnegative().nullable(),
            participantMilestone: z.number().int().positive().nullable(),
            voteCount: z.number().int().nonnegative().nullable(),
            voteMilestone: z.number().int().positive().nullable(),
        })
        .strict();
    static analysisCheckpoint = z
        .object({
            conversationViewSnapshotId: z.number().int().positive(),
            createdAt: zodDateTimeFlexible,
            activatedAt: zodDateTimeFlexible,
            opinionCount: z.number().int().nonnegative(),
            voteCount: z.number().int().nonnegative(),
            participantCount: z.number().int().nonnegative(),
            totalOpinionCount: z.number().int().nonnegative(),
            totalVoteCount: z.number().int().nonnegative(),
            totalParticipantCount: z.number().int().nonnegative(),
            moderatedOpinionCount: z.number().int().nonnegative(),
            hiddenOpinionCount: z.number().int().nonnegative(),
            isClosed: z.boolean(),
            reasons: z.array(Dto.analysisCheckpointReason),
        })
        .strict();
    static fetchAnalysisCheckpointsResponse = z.array(Dto.analysisCheckpoint);
    static mappingReportLabelsRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        descriptionCursor: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/),
    });
    static mappingReportLabelsResponse = Dto.analysisFrameGroupLabels.omit({
        frameKey: true,
    });
    private static checkpointSlugId = z.string().regex(/^[A-Za-z0-9_-]{8}$/);
    static mappingReportRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        analysisView: zodAnalysisView.optional(),
        checkpointSlugId: Dto.checkpointSlugId.optional(),
    });
    private static mappingOutcome = z.strictObject({
        qualifiedOpinionIds: z.array(zodSlugId),
        lowerRankedOpinionIds: z.array(zodSlugId),
    });
    private static mappingOutcomes = z.strictObject({
        approved: Dto.mappingOutcome,
        rejected: Dto.mappingOutcome,
        divisive: Dto.mappingOutcome,
    });
    static mappingReportResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("restricted"),
            reason: z.enum(["while_closed", "facilitators_only"]),
            hasSurvey: z.literal(true).optional(),
        }),
        z.strictObject({
            kind: z.literal("report"),
            isClosed: z.boolean(),
            hasSurvey: z.boolean(),
            hasUnansweredOpinions: z.boolean().optional(),
            checkpoints: z.array(
                Dto.analysisCheckpoint
                    .omit({ conversationViewSnapshotId: true })
                    .extend({ checkpointSlugId: Dto.checkpointSlugId }),
            ),
            counters: Dto.analysisFrameCounters.optional(),
            analysisView: Dto.analysisViewState
                .pick({
                    requestedView: true,
                    canonicalView: true,
                    resolvedGroupCount: true,
                })
                .extend({
                    options: z.array(zodMappingReportOption),
                }),
            servedInputMode: Dto.closedAnalysisInputMode.optional(),
            surveyFrame: z.string().optional(),
            frame: z
                .strictObject({
                    descriptionCursor:
                        Dto.mappingReportLabelsRequest.shape.descriptionCursor,
                    groups: z.partialRecord(
                        zodPolisKey,
                        Dto.analysisFrameGroup
                            .omit({ representative: true })
                            .extend({
                                representativeOpinionIds: z.array(zodSlugId),
                            }),
                    ),
                    labels: Dto.analysisFrameGroupLabels.shape.labels,
                    outcomes: Dto.mappingOutcomes,
                })
                .optional(),
            // One newest-first catalogue for every tab, even when attribution
            // omits dates. Votes require a published snapshot.
            opinions: z
                .array(
                    zodAnalysisOpinionItem
                        .pick({
                            opinionSlugId: true,
                            createdAt: true,
                            updatedAt: true,
                            username: true,
                            isSeed: true,
                            isEdited: true,
                            content: true,
                        })
                        .extend({
                            groupVotes: z
                                .array(
                                    z.strictObject({
                                        key: zodPolisKey,
                                        numAgrees: z.int().nonnegative(),
                                        numDisagrees: z.int().nonnegative(),
                                        numPasses: z.int().nonnegative(),
                                    }),
                                )
                                .optional(),
                            votes: zodAnalysisOpinionItem
                                .pick({
                                    numAgrees: true,
                                    numDisagrees: true,
                                    numPasses: true,
                                })
                                .optional(),
                        }),
                )
                .optional(),
        }),
    ]);
    static createNewConversationBaseRequest = z
        .object({
            conversationTitle: zodConversationTitle.trim().min(1),
            conversationBody: zodConversationBodyInput,
            projectSlug: zodProjectSlug.optional(),
            languageSettingsSource:
                zodConversationLanguageSettingsSource.default(
                    "conversation_override",
                ),
            postAsOrganization: z.preprocess(
                (val) => (val === "" || val === undefined ? undefined : val),
                zodOrganizationSlug.optional(),
            ),
            isIndexed: z.boolean(),
            participationMode: zodParticipationMode,
            participationModeSettingsSource:
                zodParticipationModeSettingsSource.optional(),
            multilingualSetting: zodConversationMultilingualSetting,
            seedOpinionList: z
                .array(zodOpinionContentInput)
                .max(MAX_SEED_OPINIONS_PER_SUBMISSION),
            conversationEmailUpdateEnabledOverride: z.boolean().optional(),
            surveyConfig: zodSurveyConfigInput.nullable().optional(),
        })
        .strict();
    private static prioritizationItemHtmlInput = gatheringText
        .max(MAX_BYTES_CONVERSATION_BODY_HTML)
        .refine(
            (html) => countUtf8Bytes(html) <= MAX_BYTES_CONVERSATION_BODY_HTML,
            "Prioritizing item HTML exceeds its UTF-8 byte limit",
        );
    static qvItemInput = z.strictObject({
        content: Dto.prioritizationItemHtmlInput.trim().min(1),
    });
    static qvItemChange = z.discriminatedUnion("action", [
        z
            .object({ action: z.literal("add"), content: Dto.qvItemInput })
            .strict(),
        z
            .object({
                action: z.literal("edit"),
                slugId: zodSlugId,
                sourceVersion: z.uuid(),
                content: Dto.qvItemInput,
            })
            .strict(),
        z
            .object({
                action: z.literal("delete"),
                slugId: zodSlugId,
                sourceVersion: z.uuid(),
            })
            .strict(),
    ]);
    static qvItemList = z
        .object({
            revision: z.number().int().nonnegative(),
            editing: z.discriminatedUnion("allowed", [
                z.object({ allowed: z.literal(true) }).strict(),
                z
                    .object({
                        allowed: z.literal(false),
                        reason: z.enum([
                            "participation_started",
                            "closed",
                            "not_allowed",
                        ]),
                    })
                    .strict(),
            ]),
            items: z.array(
                z.strictObject({
                    slugId: zodSlugId,
                    sourceVersion: z.uuid(),
                    content: z.string(),
                }),
            ),
        })
        .strict();
    private static createPolisConversation =
        Dto.createNewConversationBaseRequest.extend({
            conversationType: z.literal("polis"),
            votingPresentation: zodPolisVotingPresentation.default("list"),
            allowParticipantStatements: z.boolean().default(true),
            aiLabelingEnabled: z.boolean().default(true),
            preferredOpinionGroupCount:
                zodPreferredOpinionGroupCount.default(null),
        });
    private static createComparisonConversation =
        Dto.createNewConversationBaseRequest
            .extend(zodRankingConversationTypeConfig.shape)
            .extend({
                seedOpinionList: z.array(zodOpinionContentInput),
                allowParticipantStatements: z.boolean().default(false),
                externalSourceConfig: zodExternalSourceConfig
                    .nullable()
                    .optional(),
            });
    private static createQvConversation = Dto.createNewConversationBaseRequest
        .extend(zodQvConversationTypeConfig.shape)
        .extend({
            allowOpposition: z.boolean().default(true),
            seedOpinionList: z.array(z.string()).max(0).default([]),
            seedStatements: z.array(Dto.qvItemInput).min(1),
        });
    static createNewConversationRequest = z
        .discriminatedUnion("conversationType", [
            Dto.createNewConversationBaseRequest.extend({
                conversationType: z.literal("gathering"),
                seedOpinionList: z.array(z.string()).max(0).default([]),
                gathering: gatheringCreation,
            }),
            Dto.createPolisConversation,
            z.discriminatedUnion("prioritizationType", [
                Dto.createComparisonConversation,
                Dto.createQvConversation,
            ]),
        ])
        .superRefine((request, ctx) => {
            if (request.conversationType === "gathering") {
                const input = request.gathering;
                const count =
                    input.seedGatheringResponses.length +
                    (input.gatheringMode === "amend"
                        ? input.selectedResponses.length
                        : 0);
                if (
                    participationIssue({
                        method: "gathering",
                        count,
                        allowSubmissions: input.allowNewResponses,
                    })
                )
                    ctx.addIssue({
                        code: "custom",
                        path: ["gathering", "seedGatheringResponses"],
                        message: "Add a response or allow new responses",
                    });
                return;
            }
            const qv =
                request.conversationType === "prioritizing" &&
                request.prioritizationType === "qv";
            const items = qv
                ? request.seedStatements.map((item) => item.content)
                : request.seedOpinionList;
            if (
                "allowParticipantStatements" in request &&
                // Vue starts the first GitHub sync after the activity exists.
                !("externalSourceConfig" in request && request.externalSourceConfig != null) &&
                participationIssue({
                    method:
                        request.conversationType === "polis"
                            ? "polis"
                            : "comparisons",
                    count: items.length,
                    allowSubmissions: request.allowParticipantStatements,
                })
            )
                ctx.addIssue({
                    code: "custom",
                    path: ["seedOpinionList"],
                    message:
                        "Add enough statements or allow participant statements",
                });
            for (const index of getDuplicateSeedOpinionIndexes({
                opinions: items.map((html, index) => ({
                    index,
                    plainText: htmlToCountedText(html),
                })),
                existingOpinions: [],
            }))
                ctx.addIssue({
                    code: "custom",
                    path: [qv ? "seedStatements" : "seedOpinionList", index],
                    message: "Duplicate statement",
                });
        });
    // Shape/bounds for work in progress; the create schema still decides publishability.
    private static draftBase = Dto.createNewConversationBaseRequest
        .omit({ projectSlug: true, postAsOrganization: true })
        .partial()
        .extend({
            preModerationEnabledOverride: z.boolean().nullable().optional(),
            conversationTitle: gatheringText
                .max(MAX_LENGTH_CONVERSATION_TITLE)
                .optional(),
            conversationBody: gatheringText
                .max(MAX_BYTES_RICH_TEXT_HTML)
                .optional(),
            seedOpinionList: z
                .array(gatheringText.max(MAX_BYTES_RICH_TEXT_HTML))
                .max(MAX_SEED_OPINIONS_PER_SUBMISSION)
                .optional(),
            languageSettingsSource:
                zodConversationLanguageSettingsSource.optional(),
        });
    private static draftContentWithQvHtml<T extends z.ZodString>(html: T) {
        return z.discriminatedUnion("conversationType", [
            Dto.draftBase.omit({ seedOpinionList: true }).extend({
                conversationType: z.literal("gathering"),
                gathering: z
                    .discriminatedUnion("gatheringMode", [
                        gatheringCreation.options[0].partial().extend({
                            gatheringMode: z.literal("new"),
                            responseFormat: z
                                .array(
                                    gatheringFieldInput
                                        .partial()
                                        .required({ fieldId: true })
                                        .extend({
                                            label: gatheringText
                                                .max(200)
                                                .optional(),
                                        }),
                                )
                                .max(MAX_GATHERING_FIELDS)
                                .optional(),
                        }),
                        gatheringCreation.options[1].partial().extend({
                            gatheringMode: z.literal("amend"),
                        }),
                    ])
                    .optional(),
            }),
            Dto.createPolisConversation
                .omit({ projectSlug: true, postAsOrganization: true })
                .partial()
                .extend(Dto.draftBase.shape)
                .extend({ conversationType: z.literal("polis") }),
            z.discriminatedUnion("prioritizationType", [
                Dto.draftBase.omit({ seedOpinionList: true }).extend({
                    conversationType: z.literal("prioritizing"),
                    prioritizationType: z.null().optional(),
                }),
                Dto.createComparisonConversation
                    .omit({ projectSlug: true, postAsOrganization: true })
                    .partial()
                    .extend(Dto.draftBase.shape)
                    .extend({
                        conversationType: z.literal("prioritizing"),
                        prioritizationType: z.literal("comparisons"),
                        seedOpinionList: z
                            .array(Dto.prioritizationItemHtmlInput)
                            .optional(),
                    }),
                Dto.createQvConversation
                    .omit({
                        projectSlug: true,
                        postAsOrganization: true,
                        seedOpinionList: true,
                    })
                    .partial()
                    .extend(Dto.draftBase.omit({ seedOpinionList: true }).shape)
                    .extend({
                        conversationType: z.literal("prioritizing"),
                        prioritizationType: z.literal("qv"),
                        seedStatements: z
                            .array(z.strictObject({ content: html }))
                            .optional(),
                    }),
            ]),
        ]);
    }
    // Previously stored two-field drafts may exceed today's input budget after merging.
    static conversationDraftContent = Dto.draftContentWithQvHtml(gatheringText);
    static createConversationDraftRequest = z.strictObject({
        projectSlug: zodProjectSlug,
        conversationType: zodConversationType,
    });
    static duplicateConversationRequest = z.xor([
        z.strictObject({
            projectSlug: zodProjectSlug,
            conversationSlugId: zodSlugId,
        }),
        z.strictObject({ projectSlug: zodProjectSlug, draftId: z.uuid() }),
    ]);
    private static conversationDraftCursor = z.strictObject({
        id: z.uuid(),
        createdAt: z.iso.datetime(),
    });
    static listConversationDraftsRequest = z.strictObject({
        projectSlug: zodProjectSlug,
        before: Dto.conversationDraftCursor.optional(),
        limit: z.number().int().min(1).max(100).default(50),
    });
    static conversationDraftRequest = z.strictObject({ draftId: z.uuid() });
    private static sourcePageCursor = z.int32().min(1).optional();
    private static draftSourcePageRequest = Dto.conversationDraftRequest.extend(
        {
            beforeId: Dto.sourcePageCursor,
            limit: z.number().int().min(1).max(100).default(50),
        },
    );
    static listLinkedConversationsRequest = Dto.draftSourcePageRequest;
    static listLinkedConversationsResponse = z.strictObject({
        conversations: z.array(
            z.strictObject({
                conversationSlugId: zodSlugId,
                conversationType: zodConversationType.extract([
                    "gathering",
                    "polis",
                ]),
                conversationTitle: z.string(),
                sourceLanguageCode: ZodSupportedSpokenLanguageCodes.optional(),
                isClosed: z.boolean(),
            }),
        ),
        nextBeforeId: Dto.sourcePageCursor,
    });
    private static linkedSourceContentRequest = Dto.draftSourcePageRequest
        .omit({ beforeId: true })
        .extend({
            sourceConversationSlugId: zodSlugId,
        });
    static listLinkedGatheringResponsesRequest =
        Dto.linkedSourceContentRequest.extend({
            beforeId: Dto.sourcePageCursor,
        });
    static listLinkedGatheringResponsesResponse = z.strictObject({
        responseFormat: gatheringResponseFormat,
        responses: z.array(
            z.strictObject({
                responseSlugId: zodSlugId,
                sourceVersion: z.uuid(),
                answers: gatheringAnswers,
            }),
        ),
        nextBeforeId: Dto.sourcePageCursor,
    });
    private static linkedMappingOpinionCursor = z.strictObject({
        candidateId: z.int32().positive().nullable(),
        agreement: z.number().min(0).max(1).nullable(),
        opinionId: z.int32().positive(),
    });
    static listLinkedMappingOpinionsRequest =
        Dto.linkedSourceContentRequest.extend({
            after: Dto.linkedMappingOpinionCursor.optional(),
        });
    private static linkedMappingOpinion = z.strictObject({
        opinionSlugId: zodSlugId,
        sourceVersion: z.uuid(),
        content: z.string(),
    });
    static listLinkedMappingOpinionsResponse = z.strictObject({
        opinions: z.array(Dto.linkedMappingOpinion),
        next: Dto.linkedMappingOpinionCursor.optional(),
    });
    static mutateConversationDraftRequest = Dto.conversationDraftRequest.extend(
        {
            expectedRevision: z.number().int().nonnegative(),
        },
    );
    private static draftLinkSource = z.strictObject({
        sourceConversationSlugId: zodSlugId,
        closeSourceOnPublish: z.boolean().default(true),
    });
    static draftLinkedConversation = z.discriminatedUnion("sourceType", [
        Dto.draftLinkSource.extend({
            sourceType: z.literal("gathering"),
            selectedResponses: z
                .array(
                    z.strictObject({
                        responseSlugId: zodSlugId,
                        sourceVersion: z.uuid(),
                    }),
                )
                .optional(),
        }),
        Dto.draftLinkSource.extend({
            sourceType: z.literal("polis"),
            selectedOpinions: z.array(
                z.strictObject({
                    opinionSlugId: zodSlugId,
                    sourceVersion: z.uuid(),
                }),
            ),
        }),
    ]);
    static setDraftLinkedConversationRequest =
        Dto.mutateConversationDraftRequest.extend({
            linkedConversation: Dto.draftLinkedConversation.nullable(),
        });
    private static draftLinkedPrioritizingItem = z.strictObject({
        sourceVersion: z.uuid(),
        content: gatheringText,
        originKind: z.enum(["copy", "adaptation"]),
    });
    static draftLinkedPrioritizingItemEdit = z.strictObject({
        sourceVersion: z.uuid(),
        content: Dto.prioritizationItemHtmlInput,
    });
    static draftMappingSuggestion = z.strictObject({
        suggestionId: z.uuid(),
        content: gatheringText.max(MAX_BYTES_RICH_TEXT_HTML),
        accepted: z.boolean(),
    });
    static aiUsage = z.strictObject({
        usedPercent: z.int().min(0).max(100),
        nextReleaseAt: z.iso.datetime().optional(),
    });
    static gatheringToPolisGeneration = z.strictObject({
        id: z.uuid(),
        status: z.enum(gatheringToPolisGenerationStates),
        failure: z.enum(gatheringToPolisGenerationFailures).optional(),
        omittedCandidates: z.number().int().nonnegative(),
        stateVersion: z.number().int().nonnegative(),
    });
    static retryGatheringToPolisGenerationRequest =
        Dto.mutateConversationDraftRequest.extend({
            generationId: z.uuid(),
        });
    static saveConversationDraftRequest =
        Dto.mutateConversationDraftRequest.extend({
            content: Dto.draftContentWithQvHtml(
                Dto.prioritizationItemHtmlInput,
            ),
            linkedConversation: Dto.draftLinkedConversation
                .nullable()
                .optional(),
            linkedPrioritizingItemEdits: z
                .array(Dto.draftLinkedPrioritizingItemEdit)
                .optional(),
            mappingSuggestionReviews: z
                .array(Dto.draftMappingSuggestion)
                .optional(),
        });
    static publishConversationDraftRequest =
        Dto.mutateConversationDraftRequest.extend({
            postAsOrganization: zodOrganizationSlug.optional(),
        });
    static conversationDraftSummary = Dto.createConversationDraftRequest.extend(
        {
            id: z.uuid(),
            revision: z.number().int().nonnegative(),
            conversationTitle: z.string().optional(),
            createdAt: z.iso.datetime(),
            updatedAt: z.iso.datetime(),
        },
    );
    static conversationDraft = Dto.conversationDraftSummary.extend({
        content: Dto.conversationDraftContent,
        linkedConversation: Dto.draftLinkedConversation.optional(),
        mappingSuggestions: z.array(Dto.draftMappingSuggestion).optional(),
        mappingGeneration: Dto.gatheringToPolisGeneration.optional(),
        linkedPrioritizingItems: z
            .array(Dto.draftLinkedPrioritizingItem)
            .optional(),
    });
    static listConversationDraftsResponse = z.strictObject({
        drafts: z.array(Dto.conversationDraftSummary),
        nextCursor: Dto.conversationDraftCursor.optional(),
    });
    static discardConversationDraftResponse = z.strictObject({
        success: z.literal(true),
    });
    static gatheringLoadRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static gatheringSuccessResponse = z
        .object({ success: z.literal(true) })
        .strict();
    static gatheringResponse = z
        .object({
            responseSlugId: zodSlugId,
            sourceVersion: z.uuid(),
            isSeed: z.boolean(),
            isOwn: z.boolean(),
            authorUsername: z.string().optional(),
            moderation: z.enum(["hide", "move"]).optional(),
            answers: gatheringAnswers,
            displayContent: zodGatheringResponseDisplayedContent,
            savedAt: zodDateTimeFlexible,
            baseline: z
                .object({
                    sourceVersion: z.uuid(),
                    answers: gatheringAnswers,
                    displayContent: zodGatheringResponseDisplayedContent,
                })
                .strict()
                .optional(),
        })
        .strict();
    static gatheringLoadResponse = z
        .object({
            gatheringMode: z.enum(["new", "amend"]),
            allowNewResponses: z.boolean(),
            responseVisibility: gatheringVisibility,
            responseFormat: gatheringResponseFormat,
            fieldDisplayContent: z.array(
                z
                    .object({
                        fieldId: z.uuid(),
                        displayContent: zodGatheringFieldDisplayedContent,
                    })
                    .strict(),
            ),
            isClosed: z.boolean(),
        })
        .strict();
    static publicGatheringReport = Dto.gatheringLoadResponse.extend({
        hasConfiguredSurvey: z.boolean(),
        collectionRestriction: z
            .enum(["while_closed", "facilitators_only"])
            .optional(),
        responseCount: z.int().nonnegative(),
        participantCount: z.int().nonnegative(),
    });
    static gatheringResultsVisibilityResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("standalone"),
            visibility: Dto.communityResultsVisibility,
        }),
        z.strictObject({ kind: z.literal("linked") }),
    ]);
    static saveGatheringResultsVisibilityRequest =
        Dto.gatheringLoadRequest.extend({
            expected: Dto.communityResultsVisibility,
            visibility: Dto.communityResultsVisibility,
        });
    static gatheringListRequest = Dto.gatheringLoadRequest
        .extend({
            view: z.enum(["active", "moderation", "own", "public"]).default("active"),
            beforeResponseId: z.number().int().positive().optional(),
            limit: z.number().int().min(1).max(GATHERING_RESPONSE_PAGE_SIZE).default(30),
        })
        .strict();
    static gatheringListResponse = z
        .object({
            responses: z.array(Dto.gatheringResponse),
            nextCursor: z.number().int().positive().optional(),
            pageVersion: z.string().length(43).optional(),
            // Scoped to this viewer and view, never a global private-response count.
            accessibleCount: z.number().int().nonnegative(),
            participantResponseCount: z.number().int().nonnegative(),
        })
        .strict();
    static publicGatheringWindowRequest = Dto.gatheringLoadRequest.extend({
        pageVersions: z.array(z.string().length(43)).min(2).max(MAX_GATHERING_WINDOW_PAGES),
    });
    static publicGatheringWindowResponse = z.strictObject({
        status: z.enum(["current", "changed", "restricted"]),
    });
    static gatheringReadRequest = Dto.gatheringLoadRequest
        .extend({
            responseSlugId: zodSlugId,
        })
        .strict();
    static gatheringHistoryRequest = Dto.gatheringReadRequest
        .extend({
            beforeSourceVersion: z.uuid().optional(),
            limit: z.number().int().min(1).max(100).default(50),
        })
        .strict();
    static gatheringHistoryResponse = z.array(Dto.gatheringResponse);
    static gatheringSaveRequest = Dto.gatheringLoadRequest
        .extend({
            change: z.discriminatedUnion("action", [
                z
                    .object({
                        action: z.literal("submit"),
                        answers: gatheringAnswers,
                    })
                    .strict(),
                z
                    .object({
                        action: z.literal("seed"),
                        answers: gatheringAnswers,
                    })
                    .strict(),
                z
                    .object({
                        action: z.literal("edit"),
                        responseSlugId: zodSlugId,
                        sourceVersion: z.uuid(),
                        answers: gatheringAnswers,
                    })
                    .strict(),
            ]),
        })
        .strict();
    static participantGatheringSave = Dto.gatheringLoadRequest.extend({
        newSourceVersion: z.uuid(),
        change: z.discriminatedUnion("action", [
            z.strictObject({
                action: z.literal("submit"),
                answers: gatheringAnswers,
            }),
            z.strictObject({
                action: z.literal("edit"),
                responseSlugId: zodSlugId,
                sourceVersion: z.uuid(),
                answers: gatheringAnswers,
            }),
        ]),
    });
    static participantGatheringRead = Dto.gatheringLoadRequest.extend({
        outcome: z
            .discriminatedUnion("kind", [
                z.strictObject({
                    kind: z.literal("save"),
                    newSourceVersion: z.uuid(),
                }),
                z.strictObject({
                    kind: z.literal("withdraw"),
                    responseSlugId: zodSlugId,
                }),
            ])
            .optional(),
    });
    static participantGatheringState = z.strictObject({
        response: Dto.gatheringResponse.optional(),
        canStart: z.boolean(),
        confirmed: z.boolean(),
    });
    static gatheringDeleteRequest = Dto.gatheringReadRequest
        .extend({
            sourceVersion: z.uuid(),
        })
        .strict();
    static gatheringModerateRequest = Dto.gatheringReadRequest
        .extend({
            action: z.enum(["hide", "move", "restore"]),
            reason: gatheringText.trim().min(1).max(1000),
        })
        .strict();
    static gatheringSettingsRequest = Dto.gatheringLoadRequest
        .extend({
            allowNewResponses: z.boolean(),
        })
        .strict();
    static generateSeedSuggestionsRequest = z
        .object({
            // Random identifier of the conversation draft, renewed for each new draft.
            // Only written to the usage log, to count the drafts that used suggestions.
            draftId: z.uuid(),
            conversationTitle: zodConversationTitle,
            conversationBody: zodConversationBodyInput,
            conversationType: z.enum(["polis", "prioritizing"]),
            postAsOrganization: zodOrganizationSlug.optional(),
            // Plain text of every statement already on the page, the author's and
            // earlier suggestions alike, so that new suggestions do not repeat them.
            existingStatements: z
                .array(
                    z
                        .string()
                        .max(MAX_LENGTH_SEED_SUGGESTION_EXISTING_STATEMENT),
                )
                .max(MAX_SEED_SUGGESTION_EXISTING_STATEMENTS),
        })
        .strict();
    // Suggestions are only returned when the model is confident it has enough
    // information; otherwise the author gets a tip to improve the conversation.
    static generateSeedSuggestionsResponse = z.discriminatedUnion("confident", [
        z
            .object({
                generationId: z.uuid(),
                confident: z.literal(true),
                suggestions: z
                    .array(
                        z
                            .object({
                                suggestionId: z.uuid(),
                                text: z
                                    .string()
                                    .min(1)
                                    .refine(
                                        (value) =>
                                            countUnicodeCodePoints(value) <=
                                            MAX_LENGTH_OPINION,
                                    ),
                            })
                            .strict(),
                    )
                    .min(1)
                    .max(SEED_SUGGESTION_TARGET_COUNT),
            })
            .strict(),
        z
            .object({
                generationId: z.uuid(),
                confident: z.literal(false),
                tip: z
                    .string()
                    .min(1)
                    .refine(
                        (value) =>
                            countUnicodeCodePoints(value) <=
                            MAX_LENGTH_SEED_SUGGESTION_TIP,
                    ),
            })
            .strict(),
    ]);
    // Sent when the author adds a suggestion to the statements. A suggestion never
    // reported was discarded or ignored.
    static recordSeedSuggestionUseRequest = z
        .object({
            draftId: z.uuid(),
            generationId: z.uuid(),
            suggestionId: z.uuid(),
        })
        .strict();
    static createNewConversationResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                conversationSlugId: z.string(),
            })
            .strict(),
        z
            .object({
                success: z.literal(false),
                failure: zodConversationCreateFailure,
            })
            .strict(),
    ]);
    static publishConversationDraftResponse = z.union([
        Dto.createNewConversationResponse,
        z.strictObject({
            success: z.literal(false),
            failure: z.strictObject({
                target: z.literal("draft"),
                reason: z.literal("invalid_configuration"),
                fields: z.array(z.string()),
            }),
        }),
    ]);
    static importConversationRequest = z
        .object({
            polisUrl: zodPolisUrl,
            projectSlug: zodProjectSlug.optional(),
            languageSettingsSource:
                zodConversationLanguageSettingsSource.default(
                    "conversation_override",
                ),
            postAsOrganization: z.preprocess(
                (val) => (val === "" || val === undefined ? undefined : val),
                zodOrganizationSlug.optional(),
            ),
            isIndexed: z.boolean(),
            participationMode: zodParticipationMode,
            multilingualSetting: zodConversationMultilingualSetting.default({
                additionalLanguageCodes: [],
                dynamicTranslationEnabled: false,
            }),
            aiLabelingEnabled: z.boolean().default(true),
            preferredOpinionGroupCount:
                zodPreferredOpinionGroupCount.default(null),
        })
        .strict();
    static importConversationResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                importSlugId: z.string(),
            })
            .strict(),
        z
            .object({
                success: z.literal(false),
                reason: zodGetConversationCreateProjectOptionsFailureReason,
            })
            .strict(),
    ]);
    static importCsvConversationFormRequest = z
        .object({
            postAsOrganization: z.preprocess(
                (val) => (val === "" || val === undefined ? undefined : val),
                zodOrganizationSlug.optional(),
            ),
            projectSlug: z.preprocess(
                (val) => (val === "" || val === undefined ? undefined : val),
                zodProjectSlug.optional(),
            ),
            languageSettingsSource: z.preprocess(
                (val) =>
                    val === "" || val === undefined
                        ? "conversation_override"
                        : val,
                zodConversationLanguageSettingsSource,
            ),
            isIndexed: z.preprocess(
                (val) => val === "true" || val === true,
                z.boolean(),
            ),
            participationMode: z.preprocess((val) => {
                // Handle form submission where value comes as string
                if (val === "true" || val === true)
                    return "strong_verification";
                if (val === "false" || val === false) return "guest";
                return val; // Already a valid participation mode string
            }, zodParticipationMode),
            multilingualSetting: z.preprocess(
                (val) => {
                    if (val === "" || val === undefined || val === null) {
                        return {
                            additionalLanguageCodes: [],
                            dynamicTranslationEnabled: false,
                        };
                    }
                    if (typeof val === "string") {
                        try {
                            const parsed: unknown = JSON.parse(val);
                            return parsed;
                        } catch {
                            // Let the object schema reject malformed form input.
                            return val;
                        }
                    }
                    return val;
                },
                zodConversationMultilingualSetting.default({
                    additionalLanguageCodes: [],
                    dynamicTranslationEnabled: false,
                }),
            ),
            aiLabelingEnabled: z.preprocess(
                (val) => val === "true" || val === true,
                z.boolean().default(true),
            ),
            preferredOpinionGroupCount: z.preprocess((val) => {
                if (val === "" || val === undefined || val === null) {
                    return null;
                }
                if (typeof val === "string") {
                    return Number(val);
                }
                return val;
            }, zodPreferredOpinionGroupCount.default(null)),
        })
        .strict();
    static importCsvConversationResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                importSlugId: z.string(),
            })
            .strict(),
        z
            .object({
                success: z.literal(false),
                reason: zodGetConversationCreateProjectOptionsFailureReason,
            })
            .strict(),
    ]);
    static getActiveImportResponse = z.discriminatedUnion("hasActiveImport", [
        z
            .object({
                hasActiveImport: z.literal(true),
                importSlugId: zodSlugId,
                createdAt: zodDateTimeFlexible,
            })
            .strict(),
        z
            .object({
                hasActiveImport: z.literal(false),
            })
            .strict(),
    ]);
    static getExportReadinessRequest = z
        .object({
            conversationSlugId: zodSlugId,
            includePermissions: z.boolean().optional(),
        })
        .strict();
    static getExportReadinessResponse = z.discriminatedUnion("status", [
        // User has an active export processing
        z
            .object({
                status: z.literal("active"),
                exportSlugId: zodSlugId,
                createdAt: zodDateTimeFlexible,
            })
            .strict(),
        // No active export, but cooldown is active - cannot export yet
        z
            .object({
                status: z.literal("cooldown"),
                cooldownEndsAt: zodDateTimeFlexible,
                lastExportSlugId: zodSlugId,
            })
            .strict(),
        // No active export, no cooldown - ready to export
        z
            .object({
                status: z.literal("ready"),
                canIncludeVotes: z.boolean().optional(),
            })
            .strict(),
    ]);
    static getConversationImportStatusRequest = z
        .object({
            importSlugId: zodSlugId,
        })
        .strict();
    static getConversationImportStatusResponse = z.discriminatedUnion(
        "status",
        [
            // Processing - no conversation yet
            z
                .object({
                    status: z.literal("processing"),
                    importSlugId: zodSlugId,
                    createdAt: zodDateTimeFlexible,
                    updatedAt: zodDateTimeFlexible,
                })
                .strict(),
            // Completed - has conversationSlugId
            z
                .object({
                    status: z.literal("completed"),
                    importSlugId: zodSlugId,
                    conversationSlugId: zodSlugId,
                    createdAt: zodDateTimeFlexible,
                    updatedAt: zodDateTimeFlexible,
                })
                .strict(),
            // Failed - has failure reason
            z
                .object({
                    status: z.literal("failed"),
                    importSlugId: zodSlugId,
                    failureReason: zodImportFailureReason.optional(),
                    createdAt: zodDateTimeFlexible,
                    updatedAt: zodDateTimeFlexible,
                })
                .strict(),
        ],
    );
    static validateCsvResponse = z
        .object({
            summaryFile: csvFileResult.optional(),
            commentsFile: csvFileResult.optional(),
            votesFile: csvFileResult.optional(),
        })
        .strict();
    static getConversationRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static fetchConversationPageRequest = z.strictObject({
        conversationSlugId: conversationLinkSlugIdSchema,
    });
    static fetchConversationPageResponse = z.strictObject({
        participationRestriction: z.enum(["contributions", "all"]).optional(),
        preModerationEnabled: z.boolean(),
        participantStatements: zodParticipantStatements,
        translation: readingTranslation.optional(),
        conversationSlugId: conversationLinkSlugIdSchema,
        presentation: zodConversationTypeConfig,
        isClosed: z.boolean(),
        linkedConversation: z
            .strictObject({
                conversationType: z.enum(["gathering", "polis"]),
                title: z.string().optional(),
                conversationSlugId: conversationLinkSlugIdSchema.optional(),
            })
            .optional(),
        projectTitle: z.string().optional(),
        publicProjectSlug: publicProjectSlugSchema.optional(),
        bannerImageUrl: zodProjectPageProject.shape.bannerImageUrl,
        bannerGradient: zodProjectPageProject.shape.bannerGradient,
        displayContent: zodConversationDisplayedContent,
    });
    static matchConversationProjectsRequest = z.strictObject({
        conversationSlugIds: z
            .array(conversationLinkSlugIdSchema)
            .min(1)
            .max(50),
        projectInvitationAddresses: z
            .array(projectInvitationAddressSchema)
            .min(1)
            .max(50),
    });
    static matchConversationProjectsResponse = z.strictObject({
        matches: z.array(
            z.strictObject({
                conversationSlugId: conversationLinkSlugIdSchema,
                projectInvitationAddress: projectInvitationAddressSchema,
            }),
        ),
    });
    static getConversationResponse = z.discriminatedUnion("status", [
        z
            .object({
                status: z.literal("ready"),
                conversationData: zodExtendedConversationDisplayData,
                displayContent: zodConversationDisplayedContent,
            })
            .strict(),
        z
            .object({
                status: z.literal("importing"),
                importSlugId: zodSlugId,
            })
            .strict(),
    ]);
    static getConversationForEditRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    // Existing Vue tabs strictly parse the response and reject unknown fields.
    static getConversationEditorRequest = Dto.getConversationForEditRequest.extend({
        includeSeedRemovalPermission: z.literal(true).optional(),
    });
    static conversationSeedOpinion = z
        .object({
            slugId: zodSlugId,
            content: z.string(),
        })
        .strict();
    static editableConversationSeedOpinion = Dto.conversationSeedOpinion
        .extend({
            sourceVersion: z.uuid(),
            editing: zodOpinionEditingAvailability,
        })
        .strict();
    static getConversationForEditResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                conversationSlugId: zodSlugId,
                conversationTitle: zodConversationTitle,
                conversationBody: zodConversationBodyOutput,
                conversationTypeConfig: zodConversationTypeConfig,
                contentLanguageMetadata: zodContentLanguageMetadataOutput,
                participantStatements: zodParticipantStatements,
                languageSetting: zodConversationLanguageSettingOutput,
                multilingualSetting: zodConversationMultilingualSetting,
                languageSettingsSource: zodConversationLanguageSettingsSource,
                projectLanguageProject:
                    zodConversationCreateProjectOption.optional(),
                currentProjectSlug: zodProjectSlug,
                projectTarget: zodConversationProjectTarget,
                projectOptions: z.array(zodConversationProjectOption),
                isIndexed: z.boolean(),
                participationMode: zodParticipationMode,
                participationModeSettingsSource:
                    zodParticipationModeSettingsSource,
                projectParticipationMode: zodParticipationMode,
                aiLabelingEnabled: z.boolean(),
                preferredOpinionGroupCount: zodPreferredOpinionGroupCount,
                postAsOrganizationSlug: zodOrganizationSlug.optional(),
                surveyConfig: zodSurveyConfig.nullable().optional(),
                surveyVersion: z.string().regex(/^[0-9a-f]{64}$/).optional(),
                createdAt: zodDateTimeFlexible,
                updatedAt: zodDateTimeFlexible,
                isLocked: z.boolean(),
                editPermissions: zodConversationEditPermissions,
                seedOpinions: z.array(Dto.editableConversationSeedOpinion),
                qvStatements: Dto.qvItemList.optional(),
                canAddSeedOpinions: z.boolean(),
                canRemoveSeedOpinions: z.boolean().optional(),
                externalSourceConfig: zodExternalSourceConfig.nullable(),
            })
            .strict(),
        z
            .object({
                success: z.literal(false),
                reason: z.enum(["not_found", "not_author"]),
            })
            .strict(),
    ]);
    static updateConversationTypeConfig = z.discriminatedUnion(
        "conversationType",
        [
            z.object({ conversationType: z.literal("gathering") }).strict(),
            zodPolisConversationTypeConfig
                .extend({
                    aiLabelingEnabled: z.boolean().optional(),
                    preferredOpinionGroupCount:
                        zodPreferredOpinionGroupCount.optional(),
                })
                .strict(),
            z.discriminatedUnion("prioritizationType", [
                zodRankingConversationTypeConfig,
                zodQvConversationTypeConfig,
            ]),
        ],
    );
    static updateConversationRequest = z
        .object({
            conversationSlugId: zodSlugId,
            // Older editors submit a full replacement. New editors distinguish
            // deliberate changes from the values displayed when the form opened.
            editIntent: z
                .strictObject({
                    title: z.boolean(),
                    body: z.boolean(),
                    participationMode: z.boolean(),
                    languages: z.boolean(),
                    isIndexed: z.boolean().optional(),
                })
                .optional(),
            projectChange: z
                .object({
                    expectedProjectSlug: zodProjectSlug,
                    target: zodConversationProjectTarget,
                })
                .strict()
                .optional(),
            conversationTitle: zodConversationTitle,
            conversationBody: zodConversationBodyInput,
            isIndexed: z.boolean(),
            participationMode: zodParticipationMode,
            participationModeSettingsSource:
                zodParticipationModeSettingsSource.optional(),
            multilingualSetting: zodConversationMultilingualSetting,
            languageSettingsSource:
                zodConversationLanguageSettingsSource.default(
                    "conversation_override",
                ),
            conversationTypeConfig: Dto.updateConversationTypeConfig,
            expectedConversationTypeConfig:
                zodConversationTypeConfig.optional(),
            participantStatementsChange: z
                .object({
                    expectedEnabled: z.boolean(),
                    enabled: z.boolean(),
                })
                .strict()
                .optional(),
            surveyConfig: zodSurveyConfigInput.nullable().optional(),
            expectedSurveyVersion: z.string().regex(/^[0-9a-f]{64}$/).optional(),
            newSeedOpinionList: z.array(zodOpinionContentInput).optional(),
            seedOpinionChanges: z
                .array(
                    z.discriminatedUnion("action", [
                        z
                            .object({
                                action: z.literal("edit"),
                                slugId: zodSlugId,
                                sourceVersion: z.uuid(),
                                content: zodOpinionContentInput,
                            })
                            .strict(),
                        z
                            .object({
                                action: z.literal("delete"),
                                slugId: zodSlugId,
                                sourceVersion: z.uuid(),
                            })
                            .strict(),
                    ]),
                )
                .optional(),
            qvStatementUpdate: z
                .object({
                    expectedRevision: z.number().int().nonnegative(),
                    changes: z.array(Dto.qvItemChange),
                    order: z.array(zodSlugId).optional(),
                })
                .strict()
                .optional(),
            conversationEmailUpdateEnabledOverride: z
                .boolean()
                .nullable()
                .optional(),
        })
        .strict()
        .superRefine((request, ctx) => {
            if (
                request.conversationTypeConfig.conversationType ===
                "prioritizing"
            )
                return;
            for (const field of [
                "newSeedOpinionList",
                "seedOpinionChanges",
            ] as const) {
                if (
                    (request[field]?.length ?? 0) >
                    MAX_SEED_OPINIONS_PER_SUBMISSION
                ) {
                    ctx.addIssue({
                        code: "too_big",
                        origin: "array",
                        maximum: MAX_SEED_OPINIONS_PER_SUBMISSION,
                        inclusive: true,
                        path: [field],
                    });
                }
            }
        });
    static seedOpinionValidationFailure = z.discriminatedUnion("reason", [
        z
            .object({
                index: z.number().int().nonnegative(),
                reason: zodRichTextValidationFailureReason,
                count: z.number().nonnegative(),
                limit: z.number().nonnegative(),
            })
            .strict(),
        z
            .object({
                index: z.number().int().nonnegative(),
                reason: z.literal("duplicate"),
            })
            .strict(),
    ]);
    static updateConversationResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                projectAssignment: zodConversationProjectAssignment.optional(),
                addedSeedOpinions: z
                    .array(Dto.conversationSeedOpinion)
                    .optional(),
                addedOpinions: z.array(zodDisplayedOpinionItem).optional(),
                updatedOpinions: z.array(zodDisplayedOpinionItem).optional(),
                qvStatements: Dto.qvItemList.optional(),
                conversationTypeConfig: zodConversationTypeConfig.optional(),
                participantStatements: zodParticipantStatements,
            })
            .strict(),
        z.discriminatedUnion("reason", [
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "participant_statements_unsupported",
                        "participant_statements_changed",
                    ]),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.literal("qv_statement_change_rejected"),
                    changeFailure: z.enum([
                        "closed",
                        "participation_started",
                        "version_conflict",
                        "not_found",
                        "invalid_changes",
                    ]),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.union([
                        z.enum([
                            "not_found",
                            "not_author",
                            "conversation_locked",
                            "invalid_access_settings",
                            "conversation_type_fixed",
                            "conversation_type_changed",
                            "premium_access_expired",
                            "premium_access_required",
                            "feature_not_available",
                            "missing_participant_contact_email",
                            "active_delivery_conflict",
                            "project_not_available",
                            "missing_project_capability",
                            "project_assignment_changed",
                            "seed_opinions_not_allowed",
                        ]),
                        zodRichTextSizeValidationFailureReason,
                    ]),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.literal("invalid_seed_opinion"),
                    seedOpinionFailure: Dto.seedOpinionValidationFailure,
                    seedOpinionSlugId: zodSlugId.optional(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.literal("seed_opinion_change_rejected"),
                    seedOpinionSlugId: zodSlugId,
                    changeFailure: z.enum([
                        "not_found",
                        "version_conflict",
                        "has_votes",
                        "not_allowed",
                    ]),
                })
                .strict(),
        ]),
    ]);

    static checkPremiumFeatureAccessRequest = z
        .object({
            postAsOrganization: z.preprocess(
                (val) => (val === "" || val === undefined ? undefined : val),
                zodOrganizationSlug.optional(),
            ),
            feature: zodGrantablePremiumFeature,
        })
        .strict();
    static checkPremiumFeatureAccessResponse = z
        .object({
            hasAccess: z.boolean(),
        })
        .strict();
    static contentTranslationRequest = z
        .object({
            subject: zodContentTranslationSubject,
            targetLanguageCode: ZodSupportedDisplayLanguageCodes,
            requestMode: z.enum(["read_existing", "queue_if_missing"]),
        })
        .strict();
    static contentTranslationResponse = zodContentTranslationResponse;
    static conversationContentFetchRequest = z
        .object({
            conversationSlugId: zodSlugId,
            sourceVersion: z.uuid(),
            mode: zodConversationContentMode,
            requestMode: zodConversationContentRequestMode,
        })
        .strict();
    static conversationContentFetchResponse = zodConversationDisplayedContent;
    static surveyFormFetchRequest = z
        .object({
            conversationSlugId: zodSlugId,
            scopedRevision: z.boolean().optional(),
        })
        .strict();
    static scopedSurveyRevision = z.strictObject({
        assignmentRevision: z.int().nonnegative(),
        projectRevision: z.int().nonnegative(),
        activityRevision: z.int().nonnegative(),
    });
    static surveyFormRevision = z.union([
        Dto.scopedSurveyRevision,
        z.int().positive(),
    ]);
    static surveyReviewToken = z.string().regex(/^[a-f0-9]{64}$/);
    static surveyFormSnapshot = z
        .object({
            success: z.literal(true),
            surveyConfigId: z.number().int().nonnegative(),
            reviewToken: Dto.surveyReviewToken.optional(),
            projectSurvey: z
                .strictObject({
                    projectId: z.int().positive(),
                    revision: z.int().positive(),
                })
                .optional(),
            currentRevision: Dto.surveyFormRevision,
            questions: z.array(
                zodSurveyQuestionFormItem.extend({
                    displayContent:
                        zodSurveyQuestionDisplayedContent.optional(),
                }),
            ),
            surveyGate: zodSurveyGateSummary,
        })
        .strict();
    static surveyFormFetchResponse = z.discriminatedUnion("success", [
        Dto.surveyFormSnapshot.extend({
            questions: z.array(
                zodSurveyQuestionFormItem.extend({
                    displayContent: zodSurveyQuestionDisplayedContent,
                }),
            ),
        }),
        z
            .object({
                success: z.literal(false),
                reason: z.literal("content_not_found"),
            })
            .strict(),
    ]);
    static conversationParticipationStatusRequest = z
        .object({
            conversationSlugId: zodSlugId,
            skipEmailUpdateConsent: z.boolean().optional().default(false),
        })
        .strict();
    static conversationEmailUpdateOnboardingAction = z.discriminatedUnion(
        "operation",
        [
            z
                .object({
                    operation: z.literal("set_project_preference"),
                    projectSlug: zodProjectSlug,
                    conversationSlugId: zodSlugId,
                    initialEnabled: z.boolean(),
                })
                .strict(),
            z
                .object({
                    operation: z.literal("set_conversation_preference"),
                    conversationSlugId: zodSlugId,
                    initialEnabled: z.boolean(),
                })
                .strict(),
        ],
    );
    static conversationOnboardingStep = z.discriminatedUnion("kind", [
        z
            .object({
                kind: z.enum(["account", "email", "identity"]),
                purpose: z.enum(["login", "credential"]),
            })
            .strict(),
        z
            .object({
                kind: z.literal("email_updates"),
                action: Dto.conversationEmailUpdateOnboardingAction,
            })
            .strict(),
        z
            .object({
                kind: z.literal("survey"),
                routeResolution: zodSurveyRouteResolution,
            })
            .strict(),
    ]);
    static conversationOnboardingRequiredStatus = z
        .object({
            status: z.literal("onboarding_required"),
            nextStep: Dto.conversationOnboardingStep,
        })
        .strict();
    static conversationParticipationBlockedStatus = z
        .object({
            status: z.literal("blocked"),
            reason: zodParticipationBlockedReason.extract([
                "conversation_closed",
                "conversation_locked",
            ]),
        })
        .strict();
    static conversationParticipationStatusResponse = z.discriminatedUnion(
        "status",
        [
            z.object({ status: z.literal("ready") }).strict(),
            Dto.conversationOnboardingRequiredStatus,
            Dto.conversationParticipationBlockedStatus,
        ],
    );
    static participantOnboardingStatusRequest =
        Dto.conversationParticipationStatusRequest.pick({
            conversationSlugId: true,
        });
    static participantOnboardingQuestionId = z.union([zodSlugId, z.uuid()]);
    static participantSurveyWithdrawal =
        Dto.participantOnboardingStatusRequest.extend({
            scope: z.enum(["project", "activity"]),
            reviewToken: Dto.surveyReviewToken,
        });
    static participantSurveyWithdrawalResponse = z.strictObject({
        withdrawn: z.boolean(),
    });
    static participantSurveyWithdrawalOutcome =
        Dto.participantOnboardingStatusRequest.extend({
            expectedViewerId: z.uuid(),
            target: z.discriminatedUnion("scope", [
                z.strictObject({
                    scope: z.literal("project"),
                    questionId: z.uuid(),
                }),
                z.strictObject({ scope: z.literal("activity") }),
            ]),
        });
    static participantOnboardingSurveyResolution = z.discriminatedUnion(
        "kind",
        [
            zodSurveyRouteResolution.options[0],
            zodSurveyRouteResolution.options[1].extend({
                questionSlugId: Dto.participantOnboardingQuestionId,
            }),
            zodSurveyRouteResolution.options[2],
        ],
    );
    static participantOnboardingSurveyReadResponse = z.discriminatedUnion(
        "success",
        [
            Dto.surveyFormFetchResponse.options[0]
                .pick({
                    success: true,
                    currentRevision: true,
                    surveyGate: true,
                })
                .extend({
                    reviewToken: Dto.surveyReviewToken,
                    canEdit: z.boolean(),
                    isClosed: z.boolean(),
                    questions: z.array(
                        Dto.surveyFormFetchResponse.options[0].shape.questions.element.extend(
                            {
                                questionSlugId:
                                    Dto.participantOnboardingQuestionId,
                            },
                        ),
                    ),
                }),
            Dto.surveyFormFetchResponse.options[1],
        ],
    );
    static participantOnboardingScope = z.enum(["project", "conversation"]);
    static participantOnboardingStatusResponse = z.discriminatedUnion(
        "status",
        [
            Dto.conversationParticipationStatusResponse.options[0],
            Dto.conversationOnboardingRequiredStatus.extend({
                nextStep: z.discriminatedUnion("kind", [
                    Dto.conversationOnboardingStep.options[0],
                    Dto.conversationOnboardingStep.options[2].extend({
                        routeResolution:
                            Dto.participantOnboardingSurveyResolution,
                    }),
                    z.strictObject({
                        kind: z.literal("email_updates"),
                        scope: Dto.participantOnboardingScope,
                    }),
                ]),
            }),
            Dto.conversationParticipationBlockedStatus,
        ],
    );
    static participantOnboardingConsentSaveRequest =
        Dto.participantOnboardingStatusRequest.extend({
            scope: Dto.participantOnboardingScope,
            enabled: z.boolean(),
        });
    static participantOnboardingConsentSaveResponse = z.strictObject({
        saved: z.boolean(),
        participationStatus: Dto.participantOnboardingStatusResponse,
    });
    static participantOnboardingConsentReadResponse = z.discriminatedUnion(
        "state",
        [
            z.strictObject({ state: z.literal("unavailable") }),
            z.strictObject({
                state: z.enum(["enabled", "disabled", "undisclosed"]),
                scope: Dto.participantOnboardingScope,
            }),
        ],
    );
    static conversationParticipationRejection = z
        .object({
            success: z.literal(false),
            reason: zodParticipationBlockedReason,
            participationStatus: z.discriminatedUnion("status", [
                Dto.conversationOnboardingRequiredStatus,
                Dto.conversationParticipationBlockedStatus,
            ]),
        })
        .strict();
    static surveyStatusCheckRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static surveyStatusCheckResponse = z
        .object({
            surveyGate: zodSurveyGateSummary,
            routeResolution: zodSurveyRouteResolution,
        })
        .strict();
    static surveyAnswerSaveRequest = z
        .object({
            conversationSlugId: zodSlugId,
            questionSlugId: zodParticipantSurveyQuestionId,
            expectedQuestionSemanticVersion: z.number().int().positive(),
            knownSurveyRevision: Dto.surveyFormRevision,
            reviewToken: Dto.surveyReviewToken.optional(),
            answer: zodSurveyAnswerSubmission.nullable(),
            skipEmailUpdateConsent: z.boolean().optional().default(false),
        })
        .strict();
    static surveyAnswerRecovery = z.discriminatedUnion("kind", [
        z
            .object({
                kind: z.literal("survey"),
                form: Dto.surveyFormSnapshot,
                routeResolution: zodSurveyRouteResolution,
            })
            .strict(),
        z
            .object({
                kind: z.literal("no_survey"),
                surveyGate: zodSurveyGateSummary,
                routeResolution: z.object({ kind: z.literal("none") }).strict(),
            })
            .strict(),
    ]);
    static surveyAnswerSaveResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                surveyGate: zodSurveyGateSummary,
                justCompleted: z.boolean(),
                reviewToken: Dto.surveyReviewToken.optional(),
                surveyConfigId: z.number().int().nonnegative(),
                currentRevision: Dto.surveyFormRevision,
                savedQuestion: zodSurveyQuestionFormItem,
                routeResolution: zodSurveyRouteResolution,
                recovery: Dto.surveyAnswerRecovery.optional(),
                participationStatus:
                    Dto.conversationParticipationStatusResponse,
            })
            .strict(),
        z.discriminatedUnion("reason", [
            Dto.conversationParticipationRejection,
            z
                .object({
                    success: z.literal(false),
                    reason: z.literal("survey_changed"),
                    participationStatus:
                        Dto.conversationParticipationStatusResponse,
                    recovery: Dto.surveyAnswerRecovery,
                })
                .strict(),
        ]),
    ]);
    static participantOnboardingSurveySaveRequest = Dto.surveyAnswerSaveRequest
        .omit({ skipEmailUpdateConsent: true })
        .extend({
            questionSlugId: Dto.participantOnboardingQuestionId,
        });
    static participantOnboardingSurveySaveResponse = z.strictObject({
        saved: z.boolean(),
        reviewToken: Dto.surveyReviewToken.optional(),
        participationStatus: Dto.participantOnboardingStatusResponse,
    });
    static surveyResponseWithdrawRequest = z
        .object({
            conversationSlugId: zodSlugId,
            expectedForm: Dto.surveyFormSnapshot
                .pick({
                    surveyConfigId: true,
                    currentRevision: true,
                    reviewToken: true,
                })
                .optional(),
            skipEmailUpdateConsent: z.boolean().optional().default(false),
        })
        .strict();
    static projectSurveyResponseWithdrawRequest = z.strictObject({
        projectId: z.int().positive(),
        activity: Dto.surveyResponseWithdrawRequest.optional(),
    });
    static surveyResponseWithdrawResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                participationStatus:
                    Dto.conversationParticipationStatusResponse,
                recovery: Dto.surveyAnswerRecovery,
            })
            .strict(),
        Dto.conversationParticipationRejection,
    ]);
    static projectSurveyResponseWithdrawResponse = z.union([
        Dto.surveyResponseWithdrawResponse,
        z.strictObject({ success: z.literal(true) }),
    ]);
    static surveyResultsAggregatedRequest = z
        .object({
            conversationSlugId: zodSlugId,
            analysisView: zodAnalysisView.optional(),
            checkpointViewSnapshotId: z.number().int().positive().optional(),
        })
        .strict();
    static surveyResultsAggregatedResponse = z
        .object({
            hasSurvey: z.boolean(),
            comparisonFrame: z
                .strictObject({
                    rankingStatsSnapshotId: z.int().positive(),
                    counters: Dto.analysisFrameCounters,
                })
                .optional(),
            accessLevel: zodSurveyResultsAccessLevel,
            suppressionThreshold: z.number().int().positive(),
            suppressedRows: z.array(zodSurveyAggregateRow),
            fullRows: z.array(zodSurveyAggregateRow).optional(),
            source: z
                .discriminatedUnion("kind", [
                    z.strictObject({
                        kind: z.literal("polis_frame"),
                        viewSnapshotId: z.number().int().positive(),
                        candidateId: z.number().int().positive().optional(),
                    }),
                    z.strictObject({
                        kind: z.literal("original_close"),
                        viewSnapshotId: z.number().int().positive(),
                        originalViewSnapshotId: z.number().int().positive(),
                    }),
                ])
                .optional(),
            questionDisplayContents: z.array(
                zodSurveyQuestionResultDisplayContent,
            ),
        })
        .strict();
    static activitySurveyReportRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        comparison: z
            .strictObject({
                checkpointSlugId: Dto.checkpointSlugId.optional(),
            })
            .optional(),
        mapping: Dto.mappingReportRequest
            .omit({
                conversationSlugId: true,
            })
            .optional(),
    });
    static activitySurveyReportResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("unavailable"),
            reason: z.enum(["no_capture", "no_tally"]),
        }),
        z.strictObject({
            kind: z.literal("restricted"),
            reason: z.enum(["while_closed", "facilitators_only"]),
        }),
        z.strictObject({
            kind: z.literal("report"),
            hasSurvey: z.boolean(),
            basis: z.enum(["current", "captured"]),
            surveyFrame: z.string().optional(),
            rows: z.array(zodSurveyAggregateRow),
            questionDisplayContents: z.array(
                zodSurveyQuestionResultDisplayContent.extend({
                    questionSlugId: Dto.participantOnboardingQuestionId,
                }),
            ).optional(),
            suppressionThreshold: z.number().int().positive(),
        }),
    ]);
    static surveyCompletionCountsRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static surveyCompletionCountsResponse = z
        .object({
            hasSurvey: z.boolean(),
            counts: zodSurveyCompletionCounts,
        })
        .strict();
    static surveyConfigUpdateRequest = z
        .object({
            conversationSlugId: zodSlugId,
            expectedVersion: z.string().regex(/^[0-9a-f]{64}$/),
            surveyConfig: zodSurveyConfigInput,
        })
        .strict();
    static surveyConfigUpdateResponse = z
        .object({
            currentRevision: z.number().int().positive(),
            surveyGate: zodSurveyGateSummary,
        })
        .strict();
    static surveyConfigDeleteRequest = z
        .object({
            conversationSlugId: zodSlugId,
            expectedVersion: z.string().regex(/^[0-9a-f]{64}$/),
        })
        .strict();
    static surveyConfigDeleteResponse = z
        .object({
            success: z.literal(true),
            surveyGate: zodSurveyGateSummary,
        })
        .strict();
    static createOpinionRequest = z
        .object({
            conversationSlugId: z.string(),
            opinionBody: zodOpinionContentInput,
        })
        .strict();
    static createComparisonStatementRequest = z
        .object({
            conversationSlugId: zodSlugId,
            statementBody: zodOpinionContentInput,
            newSourceVersion: z.uuid().optional(),
        })
        .strict();
    static moderateRankingItemRequest = z
        .object({
            conversationSlugId: zodSlugId,
            itemSlugId: zodSlugId,
            action: z.enum(["move", "hide", "restore"]),
            reason: z.string().trim().min(1).max(1000),
        })
        .strict();
    static rankingItemModerationHistoryRequest = z
        .object({
            conversationSlugId: zodSlugId,
            beforeId: z.number().int().positive().optional(),
        })
        .strict();
    static moderateManagedComparisonItemRequest =
        Dto.moderateRankingItemRequest.extend({
            action: z.enum(["move", "restore"]),
        });
    static managedComparisonItemsRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        afterItemSlugId: zodSlugId.optional(),
        itemSlugId: zodSlugId.optional(),
    });
    static managedComparisonItems = z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("other") }),
        z.strictObject({
            kind: z.literal("comparisons"),
            title: z.string(),
            canEditConversation: z.boolean(),
            items: z.array(
                z.strictObject({
                    itemSlugId: zodSlugId,
                    content: z.string(),
                    state: z.discriminatedUnion("kind", [
                        z.strictObject({ kind: z.literal("visible") }),
                        z.strictObject({
                            kind: z.literal("moved"),
                            reason: z.string().optional(),
                        }),
                    ]),
                }),
            ),
            nextItemSlugId: zodSlugId.optional(),
        }),
    ]);
    static rankingItemModerationHistoryResponse = z.object({
        items: z.array(
            z.object({
                id: z.number().int(),
                itemSlugId: zodSlugId,
                action: z.enum(["move", "hide"]),
                content: z.string(),
                reason: z.string(),
            }),
        ),
        nextBeforeId: z.number().int().optional(),
    });
    static createComparisonStatementResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                itemSlugId: zodSlugId,
                sourceVersion: z.uuid(),
                loginStatus: zodKnownDeviceLoginStatus,
            })
            .strict(),
        z.discriminatedUnion("reason", [
            Dto.conversationParticipationRejection,
            z
                .object({
                    success: z.literal(false),
                    reason: z.union([
                        zodRichTextValidationFailureReason,
                        z.enum([
                            "participant_statements_disabled",
                            "participant_statements_unsupported",
                        ]),
                    ]),
                })
                .strict(),
        ]),
    ]);
    static createOpinionResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                opinionSlugId: z.string(),
                opinionItem: zodOpinionItem,
                displayedOpinionItem: zodDisplayedOpinionItem,
                loginStatus: zodKnownDeviceLoginStatus,
            })
            .strict(),
        z.discriminatedUnion("reason", [
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "participant_statements_disabled",
                        "participant_statements_unsupported",
                    ]),
                })
                .strict(),
            Dto.conversationParticipationRejection,
            z
                .object({
                    success: z.literal(false),
                    reason: zodRichTextValidationFailureReason,
                })
                .strict(),
        ]),
    ]);
    static editOpinionRequest = z
        .object({
            opinionSlugId: zodSlugId,
            sourceVersion: z.uuid(),
            opinionBody: zodOpinionContentInput,
        })
        .strict();
    static editOpinionResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                displayedOpinionItem: zodDisplayedOpinionItem,
            })
            .strict(),
        z
            .object({
                success: z.literal(false),
                reason: z.union([
                    z.enum([
                        "not_allowed",
                        "not_found",
                        "has_votes",
                        "version_conflict",
                        "conversation_locked",
                    ]),
                    zodRichTextValidationFailureReason,
                ]),
            })
            .strict(),
    ]);
    static contributionSubmissionBody = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("opinion"),
            content: zodOpinionContentInput,
            sourceVersion: z.uuid().optional(),
        }),
        z.strictObject({
            kind: z.literal("prioritizationItem"),
            content: zodOpinionContentInput,
        }),
        z.strictObject({
            kind: z.literal("gatheringResponse"),
            answers: gatheringAnswers,
            sourceVersion: z.uuid().optional(),
        }),
    ]);
    static submissionSlugId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
    static contributionSubmissionSaveRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        submissionSlugId: Dto.submissionSlugId,
        expectedRevision: z.int().nonnegative(),
        body: Dto.contributionSubmissionBody,
    });
    static contributionSubmissionReadRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        audience: z.enum(["author", "facilitator"]),
        submissionSlugId: Dto.submissionSlugId.optional(),
        beforeSubmissionSlugId: Dto.submissionSlugId.optional(),
    });
    static contributionSubmissionReceipt = z.strictObject({
        submissionSlugId: Dto.submissionSlugId,
        revision: z.int().positive(),
        status: z.enum(["pending", "approved", "rejected"]),
        rejectionReason: z.string().nullable(),
        body: Dto.contributionSubmissionBody,
    });
    static participantFeedbackCursor = z.strictObject({
        pending: z.boolean(),
        at: z.iso.datetime(),
        slugId: z.union([zodSlugId, Dto.submissionSlugId]),
    });
    static participantFeedbackRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        view: z.enum(["mine", "history", "counts"]),
        before: Dto.participantFeedbackCursor.optional(),
    });
    static participantFeedbackResponse = z.strictObject({
        items: z.array(
            z.discriminatedUnion("kind", [
                z.strictObject({
                    kind: z.literal("submission"),
                    receipt: Dto.contributionSubmissionReceipt,
                }),
                z.strictObject({
                    kind: z.literal("opinion"),
                    opinion: zodDisplayedOpinionItem,
                }),
                z.strictObject({
                    kind: z.literal("prioritizationItem"),
                    itemSlugId: zodSlugId,
                    sourceVersion: z.uuid(),
                    canDelete: z.boolean(),
                    content: z.string(),
                    reason: z.string().nullable(),
                }),
                z.strictObject({
                    kind: z.literal("gatheringResponse"),
                    responseSlugId: zodSlugId,
                    sourceVersion: z.uuid(),
                    answers: gatheringAnswers,
                    reason: z.string(),
                }),
            ]),
        ),
        next: Dto.participantFeedbackCursor.optional(),
        counts: z
            .strictObject({
                pending: z.int().nonnegative(),
                rejected: z.int().nonnegative(),
                history: z.int().nonnegative(),
            })
            .optional(),
    });
    static contributionSubmissionReadResponse = z.strictObject({
        approvalRequired: z.boolean(),
        submissions: z.array(Dto.contributionSubmissionReceipt),
        nextSubmissionSlugId: Dto.submissionSlugId.optional(),
        // Only an exact lookup by the person who made the decision.
        resolution: z
            .strictObject({
                revision: z.int().positive(),
                status: z.enum(["approved", "rejected", "withdrawn"]),
            })
            .optional(),
    });
    static contributionSubmissionChangeRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        submissionSlugId: Dto.submissionSlugId,
        expectedRevision: z.int().positive(),
        change: z.discriminatedUnion("action", [
            z.strictObject({ action: z.literal("approve") }),
            z.strictObject({ action: z.literal("withdraw") }),
            z.strictObject({
                action: z.literal("reject"),
                reason: z.string().trim().min(1).max(500).optional(),
            }),
        ]),
    });
    static contributionSubmissionChanged = z.strictObject({
        revision: z.int().positive(),
    });

    static mappingVotesRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        opinionSlugIds: z.array(zodSlugId).min(1).max(100).optional(),
    });
    static mappingVotesResponse = z.array(
        z.strictObject({
            opinionSlugId: zodSlugId,
            sourceVersion: z.uuid(),
            votingAction: zodVotingOption,
        }),
    );
    static mappingOpinionPublicationRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        newSourceVersion: z.uuidv4(),
        opinionBody: zodOpinionContentInput,
        target: z.discriminatedUnion("kind", [
            z.strictObject({ kind: z.literal("create") }),
            z.strictObject({
                kind: z.literal("edit"),
                opinionSlugId: zodSlugId,
                sourceVersion: z.uuid(),
            }),
        ]),
    });
    static mappingOpinionOutcomeRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        newSourceVersion: z.uuidv4(),
    });
    static participantStatementRemovalRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        expectedViewerId: z.uuid(),
        target: z.discriminatedUnion("kind", [
            z.strictObject({
                kind: z.literal("opinion"),
                opinionSlugId: zodSlugId,
            }),
            z.strictObject({
                kind: z.literal("prioritizationItem"),
                itemSlugId: zodSlugId,
            }),
        ]),
        sourceVersion: z.uuid(),
    });
    static participantStatementRemovalResponse = z.strictObject({
        deleted: z.boolean(),
    });
    static mappingOpinionOutcomeResponse = z.discriminatedUnion("published", [
        z.strictObject({ published: z.literal(false) }),
        z.strictObject({
            published: z.literal(true),
            opinionSlugId: zodSlugId,
        }),
    ]);
    static mappingOpinionPublicationResponse = z.discriminatedUnion("success", [
        z.strictObject({ success: z.literal(true), opinionSlugId: zodSlugId }),
        z.strictObject({
            success: z.literal(false),
            reason: z.enum([
                "conversation_closed",
                "unavailable",
                "changed",
                "has_votes",
            ]),
        }),
    ]);
    static getUserVotesByConversationsRequest = z
        .object({
            conversationSlugIdList: z.array(z.string()),
        })
        .strict();
    static getUserVotesByConversationsResponse = z.array(
        z
            .object({
                opinionSlugId: z.string(),
                votingAction: zodVotingOption,
            })
            .strict(),
    );
    static castVoteRequest = z
        .object({
            opinionSlugId: z.string(),
            sourceVersion: z.uuid(),
            chosenOption: zodVotingAction,
            clientAction: z
                .object({
                    sessionId: z.uuid(),
                    sequence: z.number().int().positive(),
                })
                .strict()
                .optional(),
            returnIsUserClustered: z.boolean().optional(),
        })
        .strict();
    static castVoteResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                userIsClustered: z.boolean().optional(),
            })
            .strict(),
        z.discriminatedUnion("reason", [
            Dto.conversationParticipationRejection,
            z
                .object({
                    success: z.literal(false),
                    reason: z.literal("statement_changed"),
                })
                .strict(),
        ]),
    ]);
    static closedVoteWithdrawalStatusRequest = z
        .object({ conversationSlugId: zodSlugId })
        .strict();
    static closedVoteWithdrawalStatusResponse = z.discriminatedUnion(
        "available",
        [
            z.object({ available: z.literal(false) }).strict(),
            z
                .object({ available: z.literal(true), closeEpoch: z.uuid() })
                .strict(),
        ],
    );
    static closedVoteWithdrawalOutcomeRequest =
        Dto.closedVoteWithdrawalStatusRequest.extend({
            closeEpoch: z.uuid(),
            expectedViewerId: z.uuid(),
            target: z.discriminatedUnion("kind", [
                z.strictObject({
                    kind: z.literal("mapping"),
                    opinionSlugId: zodSlugId,
                }),
                z.strictObject({
                    kind: z.literal("comparison"),
                    position: z.int().nonnegative(),
                    revision: z.string().length(64),
                    operationId: z.uuid(),
                }),
            ]),
        });
    static closedVoteWithdrawalRequest = z.xor([
        Dto.closedVoteWithdrawalOutcomeRequest,
        // Only QV accepts a ballot-wide withdrawal.
        Dto.closedVoteWithdrawalStatusRequest.extend({
            closeEpoch: z.uuid(),
            expectedViewerId: z.uuid(),
            qvCommand: z
                .strictObject({
                    commandId: z.uuid(),
                    expectedResponseRevision: z.int().nonnegative(),
                })
                .optional(),
        }),
    ]);
    static closedVoteWithdrawalResponse = z
        .object({ success: z.literal(true) })
        .strict();
    static closedVoteWithdrawalOutcome = z.strictObject({
        withdrawn: z.boolean(),
    });
    static getUserProfileResponse = z
        .object({
            activePostCount: z.number().gte(0),
            createdAt: z.date(),
            username: zodUsername,
            isSiteModerator: z.boolean(),
            isSiteOrgAdmin: z.boolean(),
            organizationList: z.array(zodOrganization),
        })
        .strict();
    static fetchUserConversationsRequest = z
        .object({
            polisAndBwsOnly: z.boolean().optional(),
            lastConversationSlugId: zodSlugId.optional(),
        })
        .strict();
    static fetchUserConversationsResponse = z.array(
        zodExtendedConversationData,
    );
    static fetchUserOpinionsRequest = z
        .object({
            lastOpinionSlugId: zodSlugId.optional(),
        })
        .strict();
    static fetchUserOpinionsResponse = z.array(zodExtendedOpinionData);
    static deleteConversationRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static closeConversationRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static closeConversationResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
            })
            .strict(),
        z
            .object({
                success: z.literal(false),
                reason: z.enum(["not_allowed", "already_closed"]),
            })
            .strict(),
    ]);
    static openConversationRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static openConversationResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
            })
            .strict(),
        z
            .object({
                success: z.literal(false),
                reason: z.enum(["not_allowed", "already_open"]),
            })
            .strict(),
    ]);
    static deleteOpinionRequest = z
        .object({
            opinionSlugId: zodSlugId,
        })
        .strict();
    static generateVerificationLinkRequest = z.object({
        linkType: zodLinkType,
    });
    static generateVerificationLink200 = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                verificationLink: z.url(),
            })
            .strict(),
        z.object({
            success: z.literal(false),
            reason: z.literal("already_has_credential"),
        }),
    ]);
    static updateUsernameRequest = z
        .object({
            username: zodUsername,
        })
        .strict();

    static readAccountDeletionResponse = z.strictObject({
        blockingOrganizations: z.array(
            z.strictObject({
                organizationSlugId:
                    readOrganizationHandleRequest.shape.organizationSlugId,
                name: z.string(),
            }),
        ),
    });
    static readAccountDeletionOutcomeResponse = z.strictObject({
        kind: z.enum(["deleted", "active", "unconfirmed"]),
    });

    static deleteUserAccountResponse = z.discriminatedUnion("success", [
        z.object({ success: z.literal(true) }).strict(),
        z
            .object({
                success: z.literal(false),
                reason: z.literal("last_active_organization_admin"),
            })
            .strict(),
    ]);

    static moderateReportPostRequest = z
        .object({
            conversationSlugId: zodSlugId,
            moderationReason: zodModerationReason,
            moderationAction: zodConversationModerationAction,
            moderationExplanation: zodModerationExplanation,
        })
        .strict();
    static moderateReportCommentRequest = z
        .object({
            opinionSlugId: zodSlugId,
            moderationReason: zodModerationReason,
            moderationAction: zodOpinionModerationAction,
            moderationExplanation: zodModerationExplanation,
        })
        .strict();
    static moderateCancelConversationReportRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static moderateCancelOpinionReportRequest = z
        .object({
            opinionSlugId: zodSlugId,
        })
        .strict();
    static getConversationModerationStatusRequest = z.object({
        conversationSlugId: zodSlugId,
    });
    static getConversationModerationStatusResponse =
        zodConversationModerationProperties;
    static getOpinionBySlugIdListRequest = z
        .object({
            opinionSlugIdList: z.array(zodSlugId),
        })
        .strict();
    static opinionTarget = z
        .object({
            opinion: zodDisplayedOpinionItem,
            conversationSlugId: zodSlugId,
            isOwn: z.boolean(),
        })
        .strict();
    static getOpinionBySlugIdListResponse = z.array(Dto.opinionTarget);
    static getOpinionModerationStatusRequest = z
        .object({
            opinionSlugId: zodSlugId,
        })
        .strict();
    static getOpinionModerationStatusResponse = zodOpinionModerationProperties;
    static createConversationReportRequest = z
        .object({
            conversationSlugId: zodSlugId,
            reportReason: zodUserReportReason,
            reportExplanation: zodUserReportExplanation,
        })
        .strict();
    static createOpinionReportRequest = z
        .object({
            opinionSlugId: zodSlugId,
            reportReason: zodUserReportReason,
            reportExplanation: zodUserReportExplanation,
        })
        .strict();
    static checkUsernameInUseRequest = z
        .object({
            username: zodUsername,
        })
        .strict();
    static checkUsernameInUseResponse = z.boolean();
    static isUsernameInUseResponse = z.boolean();
    static generateUnusedRandomUsernameResponse = z.string();
    static fetchNotificationsRequest = z
        .object({
            lastSlugId: zodSlugId.optional(),
        })
        .strict();
    static fetchNotificationsResponse = z
        .object({
            numNewNotifications: z.number(),
            notificationList: z.array(zodRegularNotificationItem),
            stickyNotificationList: z.array(zodSecurityAddEmailNotification),
        })
        .strict();
    static contributionDecision = z.enum([
        "approved",
        "rejected",
        "moved",
        "restored",
    ]);
    static notificationDecisionRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        notificationSlugId: zodSlugId,
    });
    static notificationDecisionResponse = z.strictObject({
        decision: Dto.contributionDecision,
        reason: z.string().optional(),
        moderationReason: zodModerationReason.optional(),
        body: z.discriminatedUnion("kind", [
            z.strictObject({ kind: z.literal("opinion"), content: z.string() }),
            z.strictObject({
                kind: z.literal("prioritizationItem"),
                content: z.string(),
            }),
            z.strictObject({
                kind: z.literal("gatheringResponse"),
                responseFormat: gatheringResponseFormat,
                answers: gatheringAnswers,
            }),
        ]),
    });
    static fetchInboxResponse = z
        .object({
            notificationList: z.array(
                z.union([
                    zodInboxNotificationItem,
                    participantModerationNotice,
                    z.strictObject({
                        type: z.literal("follow_up_published"),
                        slugId: zodSlugId,
                        createdAt: z.iso.datetime(),
                        isRead: z.boolean(),
                        target: z.strictObject({
                            conversationSlugId: zodSlugId,
                            conversationTitle: z.string(),
                        }).optional(),
                    }),
                    z.strictObject({
                        type: z.literal("contribution_decision"),
                        slugId: zodSlugId,
                        createdAt: z.iso.datetime(),
                        isRead: z.boolean(),
                        target: z
                            .strictObject({
                                decision: Dto.contributionDecision,
                                conversationSlugId: zodSlugId,
                                conversationTitle: z.string(),
                            })
                            .optional(),
                    }),
                    z
                        .object({
                            type: z.literal("opinion_unavailable"),
                            slugId: zodSlugId,
                            createdAt: z.iso.datetime(),
                            isRead: z.boolean(),
                        })
                        .strict(),
                ]),
            ),
            stickyNotificationList: z.array(zodSecurityAddEmailNotification),
            nextCursor: zodSlugId.optional(),
        })
        .strict();
    static createOrganizationRequest = z
        .object({
            organizationName: z
                .string()
                .trim()
                .min(1)
                .max(MAX_LENGTH_NAME_CREATOR),
            organizationSlug: zodOrganizationSlug,
            defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
            imagePath: zodOptionalNonEmptyText,
            isFullImagePath: z.boolean(),
            websiteUrl: zodHttpsUrl.optional(),
            description: z.string().trim().max(MAX_LENGTH_DESCRIPTION_CREATOR),
        })
        .strict();
    static updateOrganizationLocalizationRequest = z
        .object({
            organizationSlug: zodOrganizationSlug,
            languageCode: ZodSupportedDisplayLanguageCodes,
            displayName: z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR),
            description: z.string().trim().max(MAX_LENGTH_DESCRIPTION_CREATOR),
            websiteUrl: zodHttpsUrl.optional(),
            imagePath: zodOptionalNonEmptyText,
            isFullImagePath: z.boolean().default(false),
            setAsDefault: z.boolean().default(false),
        })
        .strict();
    static updateOrganizationLocalizationResponse = z
        .object({ success: z.literal(true) })
        .strict();
    static updateOrganizationSlugRequest = z
        .object({
            currentOrganizationSlug: zodOrganizationSlug,
            newOrganizationSlug: zodOrganizationSlug,
        })
        .strict();
    static updateOrganizationSlugResponse = z.discriminatedUnion("success", [
        z.object({ success: z.literal(true) }).strict(),
        z
            .object({
                success: z.literal(false),
                reason: zodUpdateOrganizationSlugFailureReason,
            })
            .strict(),
    ]);
    static deleteOrganizationRequest = z
        .object({
            organizationName: zodOrganizationSlug,
        })
        .strict();
    static getOrganizationsByUsernameRequest = z
        .object({
            username: zodUsername,
        })
        .strict();
    static getOrganizationsByUsernameResponse = z
        .object({
            organizationList: z.array(zodOrganization),
        })
        .strict();
    static getAllOrganizationsResponse = z
        .object({
            organizationList: z.array(zodAdminOrganization),
        })
        .strict();
    static getManagementAccessResponse = z
        .object({
            organizations: z.array(
                z
                    .object({
                        slug: zodOrganizationSlug,
                        name: z.string(),
                        role: zodOrganizationRole,
                    })
                    .strict(),
            ),
            permissions: z
                .object({
                    canManageOrganizations: z.boolean(),
                    canManageProjects: z.boolean(),
                    canCreateProjects: z.boolean(),
                    canCreateOrganizations: z.boolean(),
                    canManagePremiumEntitlements: z.boolean(),
                })
                .strict(),
        })
        .strict();
    static getOrganizationOptionsResponse = z
        .object({
            organizationList: z.array(zodAdminOrganizationOption),
        })
        .strict();
    static getOrganizationDetailsRequest = z
        .object({
            organizationSlug: zodOrganizationSlug,
        })
        .strict();
    static getOrganizationDetailsResponse = z
        .object({
            organization: zodAdminOrganization.optional(),
            permissions: zodOrganizationManagementPermissions,
        })
        .strict();
    static getAdminNoProjectEmailUpdatesRequest = z
        .object({ organizationSlug: zodOrganizationSlug })
        .strict();
    static getAdminNoProjectEmailUpdatesResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    configuration: zodAdminNoProjectEmailUpdatesConfiguration,
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.literal("organization_not_found"),
                })
                .strict(),
        ],
    );
    static updateAdminNoProjectEmailUpdatesRequest = z.discriminatedUnion(
        "action",
        [
            z.strictObject({
                organizationSlug: zodOrganizationSlug,
                action: z.literal("set_default"),
                defaultEnabled: z.boolean(),
            }),
            z.strictObject({
                organizationSlug: zodOrganizationSlug,
                action: z.literal("save_contact"),
                contact: zodAdminNoProjectEmailUpdatesContact,
            }),
            z.strictObject({
                organizationSlug: zodOrganizationSlug,
                action: z.literal("delete_contact"),
            }),
        ],
    );
    static updateAdminNoProjectEmailUpdatesResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    configuration: zodAdminNoProjectEmailUpdatesConfiguration,
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "organization_not_found",
                        "entitlement_required",
                        "contact_in_use",
                        "missing_participant_contact_email",
                    ]),
                })
                .strict(),
        ],
    );
    static getOrganizationMembersRequest = z
        .object({
            organizationName: zodOrganizationSlug,
        })
        .strict();
    static organizationMember = z
        .object({
            username: zodUsername,
            role: zodOrganizationRole,
        })
        .strict();
    static getOrganizationMembersResponse = z
        .object({
            memberList: z.array(Dto.organizationMember),
        })
        .strict();
    static addUserOrganizationMappingRequest = z
        .object({
            username: zodUsername,
            organizationName: zodOrganizationSlug,
            role: zodOrganizationRole,
        })
        .strict();
    static removeUserOrganizationMappingRequest = z
        .object({
            username: zodUsername,
            organizationName: zodOrganizationSlug,
        })
        .strict();
    static createProjectAttributionRequest = z.discriminatedUnion("source", [
        z
            .object({
                source: z.literal("organization"),
                role: zodProjectOrganizationAttributionRole,
                organizationSlug: zodOrganizationSlug,
            })
            .strict(),
        z
            .object({
                source: z.literal("external"),
                role: zodProjectOrganizationAttributionRole,
                defaultLanguageCode: ZodSupportedDisplayLanguageCodes,
                displayName: z
                    .string()
                    .trim()
                    .min(1)
                    .max(MAX_LENGTH_NAME_CREATOR),
                description: z
                    .string()
                    .trim()
                    .min(1)
                    .max(MAX_LENGTH_DESCRIPTION_CREATOR)
                    .optional(),
                imagePath: zodOptionalNonEmptyText,
                isFullImagePath: z.boolean().default(false),
                websiteUrl: zodHttpsUrl.optional(),
                additionalLocalizations: z
                    .array(zodProjectExternalOrganizationLocalizationInput)
                    .default([]),
            })
            .strict(),
    ]);
    static createProjectContactRequest = zodCreateProjectContact;
    static adminProjectContact = zodProjectContact;
    static projectPageContact = zodProjectPageContact;
    private static projectContentSettingsRequest = z
        .object({
            projectSlug: zodProjectSlug,
            projectTitle: zodProjectTitle,
            participationMode: zodParticipationMode.optional(),
            ownerOrganizationSlugs: z
                .array(zodOrganizationSlug)
                .min(1)
                .refine(
                    (slugs) => new Set(slugs).size === slugs.length,
                    "Owner organizations must be unique",
                ),
            subtitle: z.string().trim().min(1).max(MAX_LENGTH_TITLE).optional(),
            body: zodConversationBodyInput,
            bannerPath: zodOptionalNonEmptyText,
            bannerIsFullPath: z.boolean().default(false),
            contentLocalizations: zodProjectContentLocalizationInputs.default(
                [],
            ),
            languageSettings: zodProjectLanguageSettings.default({
                dynamicTranslationEnabled: false,
                targetLanguageCodes: [],
            }),
            attributions: z
                .array(Dto.createProjectAttributionRequest)
                .default([]),
            contact: Dto.createProjectContactRequest.optional(),
        })
        .strict()
        .superRefine((request, context) => {
            const targetLanguageCodes = new Set(
                request.languageSettings.targetLanguageCodes,
            );
            const localizedLanguageCodes = new Set(
                request.contentLocalizations.map(
                    (localization) => localization.languageCode,
                ),
            );
            for (const [
                index,
                localization,
            ] of request.contentLocalizations.entries()) {
                if (!targetLanguageCodes.has(localization.languageCode)) {
                    context.addIssue({
                        code: "custom",
                        message:
                            "Project content localization language must be one of the project target languages",
                        path: ["contentLocalizations", index, "languageCode"],
                    });
                }
            }
            if (!request.languageSettings.dynamicTranslationEnabled) {
                for (const languageCode of request.languageSettings
                    .targetLanguageCodes) {
                    if (!localizedLanguageCodes.has(languageCode)) {
                        context.addIssue({
                            code: "custom",
                            message:
                                "Project content localization is required for every target language when dynamic translation is off",
                            path: ["contentLocalizations"],
                        });
                    }
                }
            }
        });
    static createProjectRequest = Dto.projectContentSettingsRequest.safeExtend({
        directoryVisibility: zodProjectDirectoryVisibility.optional(),
    });
    static setProjectDirectoryVisibilityRequest = z.strictObject({
        projectSlug: zodProjectSlug,
        directoryVisibility: zodProjectDirectoryVisibility,
    });
    static setProjectDirectoryVisibilityResponse = z.strictObject({
        directoryVisibility: zodProjectDirectoryVisibility,
    });
    static fetchProjectSurveyRequest = z.strictObject({
        projectSlug: zodProjectSlug,
    });
    static saveProjectSurveyRequest = z.strictObject({
        projectSlug: zodProjectSlug,
        projectId: z.int().positive(),
        expectedRevision: z.int().nonnegative(),
        // Removal must be explicit; an omitted field is an invalid request.
        survey: projectSurveySchema.nullable(),
    });
    static projectSurveyAuthoringResponse = z.strictObject({
        projectId: z.int().positive(),
        revision: z.int().nonnegative(),
        survey: projectSurveySchema.optional(),
    });
    static updateProjectLanguageSettingsRequest = z
        .object({
            projectSlug: zodProjectSlug,
            languageSettings: zodProjectLanguageSettings,
        })
        .strict();
    static updateProjectLanguageSettingsResponse = z.discriminatedUnion(
        "success",
        [
            z.object({ success: z.literal(true) }).strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: zodUpdateProjectLanguageSettingsFailureReason,
                })
                .strict(),
        ],
    );
    static updateProjectSlugRequest = z
        .object({
            currentProjectSlug: zodProjectSlug,
            newProjectSlug: zodProjectSlug,
        })
        .strict();
    static updateProjectSlugResponse = z.discriminatedUnion("success", [
        z.object({ success: z.literal(true) }).strict(),
        z
            .object({
                success: z.literal(false),
                reason: zodUpdateProjectSlugFailureReason,
            })
            .strict(),
    ]);
    static deleteProjectRequest = z
        .object({
            projectSlug: zodProjectSlug,
        })
        .strict();
    private static projectEditRevision = z.string().regex(/^[a-f0-9]{64}$/);
    private static attributionSlugId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
    private static editAttribution = z.discriminatedUnion("source", [
        Dto.createProjectAttributionRequest.options[0].extend({
            attributionSlugId: Dto.attributionSlugId.optional(),
        }),
        Dto.createProjectAttributionRequest.options[1].extend({
            attributionSlugId: Dto.attributionSlugId.optional(),
        }),
    ]);
    static updateProjectRequest = z.strictObject({
        ...Dto.projectContentSettingsRequest.shape,
        currentProjectSlug: zodProjectSlug,
        // Old tabs must receive the existing project_conflict outcome.
        expectedRevision: Dto.projectEditRevision.optional(),
        subtitle: Dto.projectContentSettingsRequest.shape.subtitle.nullable(),
        body: zodConversationBodyInput.nullable(),
        bannerPath: zodOptionalNonEmptyText.nullable(),
        bannerIsFullPath: z.boolean().optional(),
        languageSettings: zodProjectLanguageSettings.optional(),
        contentLocalizations: zodProjectContentLocalizationInputs.optional(),
        attributions: z.array(Dto.editAttribution).optional(),
        contact: Dto.createProjectContactRequest.nullable().optional(),
    });
    static updateProjectResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                projectId: z.number().int().positive(),
                projectSlug: zodProjectSlug,
            })
            .strict(),
        z
            .object({
                success: z.literal(false),
                reason: zodUpdateProjectFailureReason,
                organizationSlugs: z.array(zodOrganizationSlug).optional(),
            })
            .strict(),
    ]);
    static updateProjectExternalOrganizationLocalizationRequest = z
        .object({
            externalOrganizationId: z.number().int().positive(),
            languageCode: ZodSupportedDisplayLanguageCodes,
            displayName: z.string().trim().min(1).max(MAX_LENGTH_NAME_CREATOR),
            description: z.string().trim().max(MAX_LENGTH_DESCRIPTION_CREATOR),
            websiteUrl: zodHttpsUrl.optional(),
            imagePath: zodOptionalNonEmptyText,
            isFullImagePath: z.boolean().default(false),
            setAsDefault: z.boolean().default(false),
        })
        .strict();
    static updateProjectExternalOrganizationLocalizationResponse = z
        .object({ success: z.literal(true) })
        .strict();
    static createProjectResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                projectId: z.number().int().positive(),
                projectSlug: zodProjectSlug,
            })
            .strict(),
        z
            .object({
                success: z.literal(false),
                reason: zodCreateProjectFailureReason,
                organizationSlugs: z.array(zodOrganizationSlug).optional(),
            })
            .strict(),
    ]);
    private static managementSlugId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
    static draftSeedSlugId = Dto.managementSlugId;
    static workspaceDeletionTarget = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("project"),
            projectSlugId: projectSlugIdSchema,
        }),
        z.strictObject({
            kind: z.literal("conversation"),
            projectSlugId: projectSlugIdSchema,
            conversationSlugId: zodSlugId,
        }),
        z.strictObject({
            kind: z.literal("draft"),
            projectSlugId: projectSlugIdSchema,
            draftSlugId: shortSlugIdSchema,
        }),
    ]);
    static workspaceDeletionRead = z.strictObject({
        target: Dto.workspaceDeletionTarget,
    });
    static workspaceDeletionConfirm = Dto.workspaceDeletionRead.extend({
        reviewToken: z.string().length(64),
    });
    static workspaceDeletionReview = z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("removed") }),
        z.strictObject({ kind: z.literal("blocked") }),
        z.strictObject({
            kind: z.literal("project"),
            title: z.string(),
            owners: z.array(z.string()),
            reviewToken: z.string(),
        }),
        z.strictObject({
            kind: z.literal("conversation"),
            title: z.string(),
            isClosed: z.boolean(),
            reviewToken: z.string(),
        }),
        z.strictObject({
            kind: z.literal("draft"),
            title: z.string(),
            reviewToken: z.string(),
        }),
    ]);
    static workspaceDeletionResult = z.strictObject({
        kind: z.literal("removed"),
    });
    static getProjectManagementSettingsRequest = z.strictObject({
        projectSlugId: projectSlugIdSchema,
    });
    private static managedProjectContactFields = z.strictObject({
        email: zodEmail.optional(),
        firstName: zodProjectContactPersonNameInput.optional(),
        lastName: zodProjectContactPersonNameInput.optional(),
        roleLabel: z.string().trim().min(1).max(MAX_LENGTH_TITLE).optional(),
        websiteUrl: zodHttpsUrl.optional(),
    });
    private static managedProjectContentFields = z.strictObject({
        projectTitle: zodProjectTitle,
        body: z.string(),
    });
    private static projectSettingsEditToken = z
        .string()
        .regex(/^[a-f0-9]{64}$/);
    static projectManagementSettings =
        Dto.getProjectManagementSettingsRequest.extend({
            canConfigureEmailUpdates: z.boolean(),
            contactRemovalBlocked: z.boolean(),
            preModerationEnabled: z.boolean(),
            ...Dto.managedProjectContentFields.shape,
            editToken: Dto.projectSettingsEditToken,
            languageSettings: zodProjectLanguageSettings,
            participationMode: zodParticipationMode,
            emailUpdatesEnabled: z.boolean(),
            contact: Dto.managedProjectContactFields.optional(),
            surveyRevision: z.int().nonnegative(),
            survey: projectSurveySchema.optional(),
            surveyQuestionSlugIds: z.record(
                z.uuid(),
                z.string().regex(/^[A-Za-z0-9_-]{8}$/),
            ),
        });
    static saveManagedProjectDefaultsRequest =
        Dto.getProjectManagementSettingsRequest.extend({
            emailUpdatesEnabled: z.boolean().optional(),
            preModerationEnabled: z.boolean().optional(),
            editToken: Dto.projectSettingsEditToken,
            participationMode: zodParticipationMode,
            languageSettings: zodProjectLanguageSettings.extend({
                targetLanguageCodes:
                    zodProjectLanguageSettings.shape.targetLanguageCodes.max(2),
            }),
        });
    static saveManagedProjectDefaultsResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("saved"),
            settings: Dto.projectManagementSettings,
        }),
        z.strictObject({
            kind: z.literal("blocked"),
            reason: z.literal("email_updates"),
        }),
    ]);
    static saveProjectManagementSettingsRequest =
        Dto.getProjectManagementSettingsRequest
            .extend({
                editToken: Dto.projectSettingsEditToken,
                content: Dto.managedProjectContentFields.optional(),
                defaults: Dto.saveManagedProjectDefaultsRequest
                    .omit({ projectSlugId: true, editToken: true })
                    .optional(),
                contact: Dto.managedProjectContactFields
                    .required({ email: true })
                    .nullable()
                    .optional(),
                surveyEdit: z
                    .strictObject({
                        expectedRevision: z.int().nonnegative(),
                        survey: projectSurveySchema.nullable(),
                    })
                    .optional(),
            })
            .refine(
                ({ content, contact, surveyEdit, defaults }) =>
                    content !== undefined ||
                    defaults !== undefined ||
                    contact !== undefined ||
                    surveyEdit !== undefined,
                "Project settings must include a change",
            );
    static mappingDraftBookmark = z.strictObject({
        draftSlugId: shortSlugIdSchema,
    });
    static createQvDraftRequest = Dto.mappingDraftBookmark.extend({
        projectSlugId: projectSlugIdSchema,
        conversationTitle: gatheringText
            .trim()
            .min(1)
            .max(MAX_LENGTH_CONVERSATION_TITLE),
    });
    static createLinkedDraftRequest = Dto.createQvDraftRequest.extend({
        method: z.enum(["polis", "comparisons", "qv", "gathering"]),
        source: z.discriminatedUnion("kind", [
            z.strictObject({
                kind: z.literal("draft"),
                draftSlugId: shortSlugIdSchema,
            }),
            z.strictObject({
                kind: z.literal("published"),
                selection: Dto.draftLinkedConversation,
            }),
        ]),
    });
    static saveLinkedDraftReviewRequest = Dto.mappingDraftBookmark.extend({
        expectedRevision: z.int().nonnegative(),
        change: z.discriminatedUnion("kind", [
            z.strictObject({
                kind: z.literal("selection"),
                selection: Dto.draftLinkedConversation.nullable(),
                standaloneFormat: gatheringResponseFormat.optional(),
            }),
            z.strictObject({
                kind: z.literal("suggestion"),
                review: Dto.draftMappingSuggestion,
            }),
            z.strictObject({
                kind: z.literal("item"),
                edit: Dto.draftLinkedPrioritizingItemEdit,
            }),
        ]),
    });
    static linkedDraftReview = z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("none") }),
        z.strictObject({
            kind: z.literal("planned"),
            sourceDraftSlugId: shortSlugIdSchema,
            sourceType: z.enum(["gathering", "polis"]).optional(),
            sourceConversationSlugId: zodSlugId.optional(),
            sourceTitle: z.string().optional(),
            unavailable: z.boolean(),
        }),
        z.strictObject({
            kind: z.literal("selected"),
            sourceTitle: z.string(),
            selection: Dto.draftLinkedConversation,
            needsRefresh: z.boolean(),
            mappingSuggestions: Dto.conversationDraft.shape.mappingSuggestions,
            mappingGeneration: Dto.gatheringToPolisGeneration
                .extend({ canRetry: z.boolean() })
                .optional(),
            linkedItems: Dto.conversationDraft.shape.linkedPrioritizingItems,
        }),
        z.strictObject({ kind: z.literal("source_unavailable") }),
    ]);
    static readLinkedDraftReviewResponse = Dto.mappingDraftBookmark.extend({
        revision: z.int().nonnegative(),
        review: Dto.linkedDraftReview,
    });
    static retryLinkedDraftGenerationRequest = Dto.mappingDraftBookmark.extend(
        Dto.retryGatheringToPolisGenerationRequest.omit({ draftId: true })
            .shape,
    );
    static linkedSourceRequest = z.strictObject({
        projectSlugId: projectSlugIdSchema,
        sourceConversationSlugId: zodSlugId,
    });
    static linkedMappingCatalogueResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("unranked"),
            opinions: z.array(Dto.linkedMappingOpinion),
        }),
        z.strictObject({
            kind: z.literal("ranked"),
            opinions: z.array(
                Dto.linkedMappingOpinion.extend({
                    voteCount: z.int().nonnegative().nullable(),
                }),
            ),
            outcomes: Dto.mappingOutcomes,
        }),
    ]);
    static linkedSourcePageRequest = Dto.linkedSourceRequest.extend({
        cursor: z.string().max(512).optional(),
    });
    static linkedSourcePageResponse = z.discriminatedUnion("sourceType", [
        Dto.listLinkedGatheringResponsesResponse
            .omit({ nextBeforeId: true })
            .extend({
                sourceType: z.literal("gathering"),
                nextCursor: z.string().optional(),
            }),
        Dto.listLinkedMappingOpinionsResponse.omit({ next: true }).extend({
            sourceType: z.literal("polis"),
            nextCursor: z.string().optional(),
        }),
    ]);
    private static publishedActivityReference = z.strictObject({
        kind: z.literal("published"),
        conversationSlugId: conversationLinkSlugIdSchema,
    });
    private static draftActivityReference = z.strictObject({
        kind: z.literal("draft"),
        draftSlugId: shortSlugIdSchema,
    });
    private static activityReference = z.discriminatedUnion("kind", [
        Dto.publishedActivityReference,
        Dto.draftActivityReference,
    ]);
    private static linkedSourceSummary = z.strictObject({
        conversationType: zodConversationType,
        title: z.string(),
    });
    static linkedSourceCatalog = z.strictObject({
        sources: z.array(
            z.discriminatedUnion("status", [
                Dto.linkedSourceSummary.extend({
                    status: z.literal("draft"),
                    slugId: shortSlugIdSchema,
                    source: Dto.activityReference.optional(),
                }),
                Dto.linkedSourceSummary.extend({
                    status: z.enum(["open", "closed"]),
                    slugId: conversationLinkSlugIdSchema,
                    source: Dto.publishedActivityReference.optional(),
                }),
            ]),
        ),
    });
    static qvResultsVisibility = Dto.communityResultsVisibility.exclude([
        "everyone",
    ]);
    static qvDraftChange = z.strictObject({
        communityResultsVisibility: Dto.qvResultsVisibility,
        conversationTitle: Dto.createQvDraftRequest.shape.conversationTitle,
        conversationBody: Dto.draftBase.shape.conversationBody,
        allowOpposition: z.boolean(),
        seedItems: z.array(Dto.prioritizationItemHtmlInput),
    });
    static draftSeedItemChange = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("save"),
            draftSeedItemSlugId: Dto.draftSeedSlugId,
            content: Dto.prioritizationItemHtmlInput,
        }),
        z.strictObject({
            kind: z.literal("remove"),
            draftSeedItemSlugId: Dto.draftSeedSlugId,
        }),
    ]);
    private static draftSeedItemChanges = z.strictObject({
        items: z.array(Dto.draftSeedItemChange).optional(),
        itemOrder: z.array(Dto.draftSeedSlugId).optional(),
    });
    private static draftRevision = Dto.mappingDraftBookmark.extend({
        expectedRevision: z.int().nonnegative(),
    });
    static discardQvDraftRequest = Dto.draftRevision;
    static discardComparisonDraftRequest = Dto.draftRevision;
    static discardGatheringDraftRequest = Dto.draftRevision;
    static conversationSettingsDefaults = z.strictObject({
        preModerationEnabled: z.boolean(),
        directoryVisibility: zodProjectDirectoryVisibility,
        language: zodConversationMultilingualSetting,
        emailUpdatesEnabled: z.boolean(),
        hasContactEmail: z.boolean(),
        canConfigureEmailUpdates: z.boolean(),
    });
    static conversationDraftSettings = z.strictObject({
        preModerationEnabledOverride: z.boolean().nullable().optional(),
        isIndexed: z.boolean(),
        conversationEmailUpdateEnabledOverride: z.boolean().nullable(),
        participation: z.discriminatedUnion("participationModeSettingsSource", [
            z.strictObject({
                participationModeSettingsSource: z.literal("project_inherited"),
            }),
            z.strictObject({
                participationModeSettingsSource: z.literal(
                    "conversation_override",
                ),
                participationMode: zodParticipationMode,
            }),
        ]),
        language: z.discriminatedUnion("languageSettingsSource", [
            z.strictObject({
                languageSettingsSource: z.literal("project_inherited"),
            }),
            z.strictObject({
                languageSettingsSource: z.literal("conversation_override"),
                multilingualSetting: zodConversationMultilingualSetting,
            }),
        ]),
        surveyConfig: zodSurveyConfigInput.nullable(),
    });
    static draftSaveOutcomeRequest = Dto.mappingDraftBookmark.extend({
        saveId: z.uuid(),
    });
    static draftSaveOutcomeResponse = z.discriminatedUnion("saved", [
        z.strictObject({ saved: z.literal(false) }),
        z.strictObject({ saved: z.literal(true), revision: z.int().min(1) }),
    ]);
    static saveConversationDraftSettingsRequest = Dto.draftRevision.extend({
        saveId: Dto.draftSaveOutcomeRequest.shape.saveId,
        settings: Dto.conversationDraftSettings
            .partial()
            .refine(hasDefinedChange, "Draft Settings must include a change"),
    });
    private static draftMethodSave =
        Dto.saveConversationDraftSettingsRequest.partial({
            settings: true,
        });
    static saveQvDraftRequest = Dto.draftMethodSave.extend({
        change: Dto.qvDraftChange
            .omit({ seedItems: true })
            .partial()
            .extend({
                ...Dto.draftSeedItemChanges.shape,
                switchTo: z.literal("qv").optional(),
                conversationBody:
                    Dto.qvDraftChange.shape.conversationBody.nullable(),
            }),
    });
    private static draftSettingsFields = {
        projectParticipationMode: zodParticipationMode,
        defaults: Dto.conversationSettingsDefaults,
        settings: Dto.conversationDraftSettings,
    };
    private static draftEditor = Dto.mappingDraftBookmark.extend({
        projectSlugId: projectSlugIdSchema,
        revision: z.int().nonnegative(),
    });
    private static publicationOwners = z.array(
        z.strictObject({
            organizationSlugId: Dto.managementSlugId,
            name: z.string(),
        }),
    );
    private static publishedDraft = z.strictObject({
        kind: z.literal("published"),
        conversationSlugId: conversationLinkSlugIdSchema,
    });
    private static unavailableDraft = z.strictObject({
        kind: z.literal("unavailable"),
    });
    private static endedDrafts = [
        Dto.publishedDraft,
        z.strictObject({
            kind: z.literal("discarded"),
            revision: z.int().nonnegative(),
        }),
        Dto.unavailableDraft,
    ] as const;
    static qvDraftEditor = Dto.draftEditor.extend({
        draftSeedItemSlugIds: z.array(Dto.draftSeedSlugId),
        change: Dto.qvDraftChange.extend({
            conversationTitle: Dto.draftBase.shape.conversationTitle.unwrap(),
            seedItems: z.array(gatheringText),
        }),
    });
    private static practiceSurveyQuestion = z.strictObject({
        prompt: z.string(),
        required: z.boolean(),
        isPublicAggregateSuppressionEnabled: z.boolean(),
        options: z.array(
            z.strictObject({
                label: z.string(),
                allowsText: z.boolean().optional(),
            }),
        ),
    });
    private static practiceSurvey = z.array(
        z.discriminatedUnion("multiple", [
            Dto.practiceSurveyQuestion.extend({ multiple: z.literal(false) }),
            Dto.practiceSurveyQuestion.extend({
                multiple: z.literal(true),
                minSelections: z.int().positive(),
                maxSelections: z.int().positive().optional(),
            }),
        ]),
    );
    private static practiceProject = z.strictObject({
        title: z.string(),
        bannerGradient: zodProjectPageProject.shape.bannerGradient,
        bannerImageUrl: zodProjectPageProject.shape.bannerImageUrl,
        preModerationEnabled: z.boolean(),
        emailUpdatesEnabled: z.boolean(),
        survey: Dto.practiceSurvey.optional(),
    });
    private static practiceProjectPresentation = Dto.practiceProject.extend({
        attributions: z.array(
            zodProjectPageAttribution.pick({
                displayName: true,
                initials: true,
                imageUrl: true,
                role: true,
            }),
        ),
    });
    static resolveQvDraftResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("draft"),
            draft: Dto.qvDraftEditor,
            participationMode: zodParticipationMode,
            ...Dto.draftSettingsFields,
            publicationOwners: Dto.publicationOwners,
            project: Dto.practiceProject,
            emailUpdatesEnabled: z.boolean(),
        }),
        ...Dto.endedDrafts,
    ]);
    static createComparisonDraftRequest = Dto.mappingDraftBookmark.extend({
        projectSlugId: projectSlugIdSchema,
        conversationTitle: gatheringText
            .trim()
            .min(1)
            .max(MAX_LENGTH_CONVERSATION_TITLE),
    });
    static comparisonDraftChange = z.strictObject({
        communityResultsVisibility: Dto.communityResultsVisibility,
        preModerationEnabledOverride: z.boolean().nullable().optional(),
        conversationTitle:
            Dto.createComparisonDraftRequest.shape.conversationTitle,
        conversationBody: Dto.draftBase.shape.conversationBody,
        comparisonMethod: zodRankingMode.optional(),
        seedItems: z.array(Dto.prioritizationItemHtmlInput),
        allowParticipantStatements: z.boolean(),
    });
    static saveComparisonDraftRequest = Dto.draftMethodSave
        .extend({
            change: Dto.comparisonDraftChange
                .omit({ seedItems: true })
                .partial()
                .extend({
                    ...Dto.draftSeedItemChanges.shape,
                    switchTo: zodRankingMode.optional(),
                    conversationBody:
                        Dto.comparisonDraftChange.shape.conversationBody.nullable(),
                }),
        })
        .refine(hasDisjointDraftSettings, "Conflicting draft settings");
    static comparisonDraftEditor = Dto.draftEditor.extend({
        draftSeedItemSlugIds: z.array(Dto.draftSeedSlugId),
        change: Dto.comparisonDraftChange.extend({
            conversationTitle: Dto.draftBase.shape.conversationTitle.unwrap(),
        }),
    });
    static resolveComparisonDraftResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("draft"),
            draft: Dto.comparisonDraftEditor,
            ...Dto.draftSettingsFields,
            participationMode: zodParticipationMode,
            project: Dto.practiceProject,
            emailUpdatesEnabled: z.boolean(),
            publicationOwners: Dto.publicationOwners,
        }),
        ...Dto.endedDrafts,
    ]);
    static createGatheringDraftRequest = Dto.mappingDraftBookmark.extend({
        projectSlugId: projectSlugIdSchema,
        conversationTitle: gatheringText
            .trim()
            .min(1)
            .max(MAX_LENGTH_CONVERSATION_TITLE),
        responseFormat: gatheringResponseFormat,
    });
    static createGatheringAmendmentDraftRequest =
        Dto.createGatheringDraftRequest
            .omit({ responseFormat: true })
            .extend({ sourceConversationSlugId: zodSlugId });
    private static gatheringDraftLanguageChoice = z.discriminatedUnion(
        "source",
        [
            z.strictObject({ source: z.literal("project_inherited") }),
            z.strictObject({
                source: z.literal("conversation_override"),
                setting: zodConversationMultilingualSetting,
            }),
        ],
    );
    static gatheringDraftChange = z.strictObject({
        preModerationEnabledOverride: z.boolean().nullable().optional(),
        conversationTitle:
            Dto.createGatheringDraftRequest.shape.conversationTitle,
        conversationBody: Dto.draftBase.shape.conversationBody,
        responseFormat: gatheringResponseFormat,
        seedGatheringResponses:
            gatheringCreation.options[0].shape.seedGatheringResponses.unwrap(),
        allowNewResponses: z.boolean(),
        responseVisibility: gatheringVisibility.optional(),
        communityResultsVisibility: Dto.communityResultsVisibility.optional(),
        closeSourceOnPublish: z.boolean().optional(),
        participation:
            Dto.conversationDraftSettings.shape.participation.optional(),
        languageChoice: Dto.gatheringDraftLanguageChoice.optional(),
    });
    static saveGatheringDraftRequest = Dto.draftMethodSave
        .extend({
            change: Dto.gatheringDraftChange
                .omit({ responseFormat: true, seedGatheringResponses: true })
                .partial()
                .extend({
                    responseSetup: Dto.gatheringDraftChange
                        .pick({
                            responseFormat: true,
                            seedGatheringResponses: true,
                        })
                        .optional(),
                })
                .refine((change) => Object.keys(change).length > 0),
        })
        .refine(hasDisjointDraftSettings, "Conflicting draft settings");
    static gatheringDraftEditor = Dto.draftEditor.extend({
        change: Dto.gatheringDraftChange.extend({
            conversationTitle: gatheringText.max(MAX_LENGTH_CONVERSATION_TITLE),
            responseVisibility: gatheringVisibility,
            participation: Dto.conversationDraftSettings.shape.participation,
            languageChoice: Dto.gatheringDraftLanguageChoice,
            responseFormat: z
                .array(
                    gatheringFieldInput.extend({
                        label: gatheringText.max(200),
                    }),
                )
                .max(MAX_GATHERING_FIELDS),
        }),
    });
    static resolveGatheringDraftResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("draft"),
            draft: Dto.gatheringDraftEditor,
            // Gathering already exposes project.participationMode. A second
            // projectParticipationMode generates the same Axios enum name.
            defaults: Dto.conversationSettingsDefaults,
            settings: Dto.conversationDraftSettings,
            conversationBody: z.string().optional(),
            responseVisibility: gatheringVisibility,
            participationMode: zodParticipationMode,
            amendmentSource: z
                .strictObject({
                    eligibleResponseCount: z.int().nonnegative(),
                    conversationSlugId: zodSlugId,
                    title: z.string(),
                    responseVisibility: gatheringVisibility,
                })
                .optional(),
            publicationOwners: Dto.publicationOwners.optional(),
            project: Dto.practiceProject.extend({
                participationMode: zodParticipationMode,
            }),
            emailUpdatesEnabled: z.boolean(),
        }),
        ...Dto.endedDrafts,
    ]);
    static duplicateMappingDraftRequest = Dto.mappingDraftBookmark.extend({
        projectSlugId: projectSlugIdSchema,
        source: z.discriminatedUnion("kind", [
            z.strictObject({
                kind: z.literal("draft"),
                draftSlugId: shortSlugIdSchema,
            }),
            z.strictObject({
                kind: z.literal("published"),
                conversationSlugId: zodSlugId,
            }),
        ]),
    });
    static duplicateGatheringDraftRequest = Dto.duplicateMappingDraftRequest;
    static duplicateQvDraftRequest = Dto.duplicateMappingDraftRequest;
    static duplicateComparisonDraftRequest = Dto.duplicateMappingDraftRequest;
    static generateMappingDraftSeedSuggestionsRequest =
        Dto.mappingDraftBookmark.extend({
            expectedRevision: z.int().nonnegative(),
            existingStatements:
                Dto.generateSeedSuggestionsRequest.shape.existingStatements,
        });
    static useMappingDraftSeedSuggestionRequest =
        Dto.mappingDraftBookmark.extend(
            Dto.recordSeedSuggestionUseRequest.omit({ draftId: true }).shape,
        );
    static createMappingDraftRequest = Dto.mappingDraftBookmark.extend({
        projectSlugId: projectSlugIdSchema,
        conversationTitle: z.string().min(1).max(MAX_LENGTH_CONVERSATION_TITLE),
    });
    static mappingDraftOptions = z.strictObject({
        votingPresentation:
            Dto.createPolisConversation.shape.votingPresentation.unwrap(),
        allowParticipantStatements:
            Dto.createPolisConversation.shape.allowParticipantStatements.unwrap(),
        aiLabelingEnabled:
            Dto.createPolisConversation.shape.aiLabelingEnabled.unwrap(),
        preferredOpinionGroupCount:
            Dto.createPolisConversation.shape.preferredOpinionGroupCount.unwrap(),
        communityResultsVisibility: Dto.communityResultsVisibility,
    });
    static mappingDraftEditor = Dto.mappingDraftBookmark.extend({
        ...Dto.mappingDraftOptions.shape,
        preModerationEnabledOverride: z.boolean().nullable().optional(),
        projectSlugId: projectSlugIdSchema,
        revision: z.int().nonnegative(),
        conversationTitle: z.string(),
        conversationBody: z.string().optional(),
        seedOpinions: z.array(
            z.strictObject({
                draftSeedSlugId: Dto.draftSeedSlugId,
                content: z.string(),
            }),
        ),
    });
    static mappingDraftPreviewResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("draft"),
            revision: z.int().nonnegative(),
            conversationTitle: z.string(),
            conversationBody: z.string().optional(),
            seedOpinions: z.array(z.string()),
            linkedSeedOpinions: z.array(z.string()),
            votingPresentation: zodPolisVotingPresentation,
            allowParticipantStatements: z.boolean(),
            participationMode: zodParticipationMode,
            emailUpdatesEnabled: z.boolean(),
            activitySurvey: Dto.practiceSurvey.optional(),
            project: Dto.practiceProjectPresentation,
        }),
        z.strictObject({ kind: z.literal("unavailable") }),
    ]);
    static publishMappingDraftRequest = Dto.draftRevision.extend({
        organizationSlugId: Dto.managementSlugId.optional(),
    });
    static publishGatheringDraftRequest = Dto.publishMappingDraftRequest;
    static publishQvDraftRequest = Dto.publishMappingDraftRequest;
    static publishComparisonDraftRequest = Dto.publishMappingDraftRequest;
    static publishedComparisonSetupRequest = z.strictObject({
        conversationSlugId: conversationLinkSlugIdSchema,
        checkRemovedItemSlugId: conversationLinkSlugIdSchema.optional(),
    });
    static publishedComparisonSetup = z.strictObject({
        kind: z.literal("comparisons"),
        projectSlugId: projectSlugIdSchema,
        conversationTitle: z.string(),
        conversationBody: z.string().optional(),
        sourceVersion: z.uuid(),
        titleEditing: z.enum(["allowed", "locked"]),
        comparisonMethod: zodRankingMode,
        participantStatements: zodParticipantStatements,
        canChangeParticipantStatements: z.boolean(),
        canManageSeedItems: z.boolean(),
        removedItemSlugId: conversationLinkSlugIdSchema.optional(),
        isClosed: z.boolean(),
        seedItems: z.array(
            z.strictObject({
                itemSlugId: conversationLinkSlugIdSchema,
                content: z.string(),
                sourceVersion: z.uuid(),
                wordingRanked: z.boolean(),
            }),
        ),
    });
    static resolvePublishedComparisonSetup = z.discriminatedUnion("kind", [
        Dto.publishedComparisonSetup,
        z.strictObject({ kind: z.literal("other") }),
    ]);
    static savePublishedComparisonSetup = z.strictObject({
        conversationSlugId: conversationLinkSlugIdSchema,
        change: z.discriminatedUnion("action", [
            z.strictObject({
                action: z.literal("add"),
                itemSlugId: z.string().regex(/^[A-Za-z0-9_-]{8}$/),
                content: z.string(),
            }),
            z.strictObject({
                action: z.literal("edit"),
                itemSlugId: conversationLinkSlugIdSchema,
                sourceVersion: z.uuid(),
                content: z.string(),
            }),
            z.strictObject({
                action: z.literal("remove"),
                itemSlugId: conversationLinkSlugIdSchema,
                sourceVersion: z.uuid(),
            }),
            z.strictObject({
                action: z.literal("set_policy"),
                expectedEnabled: z.boolean(),
                enabled: z.boolean(),
            }),
        ]),
    });
    static savePublishedComparisonSetupResponse = z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("saved") }),
        z.strictObject({
            kind: z.literal("rejected"),
            reason: z.enum([
                "changed",
                "ranked",
                "not_allowed",
                "invalid_content",
                "duplicate",
            ]),
        }),
    ]);
    static publishedQvSetup = z.strictObject({
        conversationSlugId: conversationLinkSlugIdSchema,
        projectSlugId: projectSlugIdSchema,
        sourceVersion: z.uuid(),
        conversationTitle: z.string(),
        conversationBody: z.string().optional(),
        allowOpposition: z.boolean(),
        isClosed: z.boolean(),
        itemSet: Dto.qvItemList,
        surveyConfig: zodSurveyConfig.nullable(),
    });
    static savePublishedQvItems =
        Dto.updateConversationRequest.shape.qvStatementUpdate.unwrap().extend({
            conversationSlugId: conversationLinkSlugIdSchema,
        });
    static readPublishedActivitySurvey = z.strictObject({
        conversationSlugId: conversationLinkSlugIdSchema,
        checkSaveId: z.uuid().optional(),
    });
    static publishedActivitySurvey = z.strictObject({
        version: z.string().regex(/^[0-9a-f]{64}$/),
        access: z.enum(["edit", "closed", "locked"]),
        confirmed: z.boolean(),
        projectSlugId: projectSlugIdSchema,
        projectSurvey: projectSurveySchema.optional(),
        surveyConfig: zodSurveyConfig.nullable(),
        semanticVersions: z.record(z.string(), z.int().positive()),
        counts: zodSurveyCompletionCounts.optional(),
        affectsVotes: z.boolean(),
    });
    static savePublishedActivitySurvey = z.strictObject({
        conversationSlugId: conversationLinkSlugIdSchema,
        expectedVersion: Dto.publishedActivitySurvey.shape.version,
        saveId: z.uuid(),
        surveyConfig: zodSurveyConfigInput.nullable(),
    });
    static savePublishedQvSurvey = z.strictObject({
        conversationSlugId: conversationLinkSlugIdSchema,
        expectedSurveyConfig: zodSurveyConfig.nullable(),
        surveyConfig: zodSurveyConfig.nullable(),
    });
    static savePublishedQvItemsResponse = z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("saved"), itemSet: Dto.qvItemList }),
        z.strictObject({
            kind: z.literal("rejected"),
            reason: z.enum([
                "closed",
                "participation_started",
                "version_conflict",
                "not_found",
                "invalid_changes",
                "not_allowed",
            ]),
        }),
    ]);
    static publishedGatheringSetup = Dto.gatheringLoadResponse
        .pick({
            gatheringMode: true,
            allowNewResponses: true,
            responseVisibility: true,
            responseFormat: true,
            isClosed: true,
        })
        .extend({
            kind: z.literal("gathering"),
            sourceVersion: z.uuid(),
            projectSlugId: projectSlugIdSchema,
            conversationTitle: z.string(),
            conversationBody: z.string().optional(),
        });
    static resolvePublishedGatheringSetup = z.discriminatedUnion("kind", [
        Dto.publishedGatheringSetup,
        z.strictObject({ kind: z.literal("other") }),
    ]);
    static managedGatheringResponsesRequest = Dto.gatheringLoadRequest.extend({
        view: z.enum(["analysis", "moderation", "moderated", "all", "seeds"]),
        beforeResponseSlugId: zodSlugId.optional(),
    });
    static managedGatheringResponses = z.strictObject({
        conversationTitle: z.string(),
        responseFormat: gatheringResponseFormat,
        responseVisibility: gatheringVisibility,
        allowNewResponses: z.boolean(),
        isClosed: z.boolean(),
        hasConfiguredSurvey: z.boolean(),
        responses: z.array(Dto.gatheringResponse),
        responseCount: z.int().nonnegative(),
        participantCount: z.int().nonnegative(),
        nextCursor: zodSlugId.optional(),
    });
    static moderationSearch = z.string().trim().max(200).optional();
    static moderationCursor = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("pending"),
            slugId: Dto.submissionSlugId,
        }),
        z.strictObject({
            kind: z.literal("rejected"),
            slugId: Dto.submissionSlugId,
        }),
        z.strictObject({ kind: z.literal("published"), slugId: zodSlugId }),
    ]);
    static moderationFeedRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        filter: z.enum(["all", "pending", "visible", "moderated", "reported"]),
        search: Dto.moderationSearch,
        cursor: Dto.moderationCursor.optional(),
    });
    static moderationFeed = z.strictObject({
        reviews: z.array(contributionReview),
        isQv: z.boolean(),
        changes: z
            .strictObject({
                revision: z.string(),
                latestPendingSlugId: Dto.submissionSlugId.optional(),
            })
            .optional(),
        counts: z
            .strictObject({
                all: z.int().nonnegative(),
                pending: z.int().nonnegative(),
                visible: z.int().nonnegative(),
                moderated: z.int().nonnegative(),
                reported: z.int().nonnegative(),
            })
            .optional(),
        submissions: z.array(Dto.contributionSubmissionReceipt),
        isClosed: z.boolean(),
        published: z.discriminatedUnion("kind", [
            Dto.managedMappingOpinions.options[1].omit({
                nextOpinionSlugId: true,
            }),
            Dto.managedComparisonItems.options[1].omit({
                nextItemSlugId: true,
            }),
            Dto.managedGatheringResponses
                .omit({
                    nextCursor: true,
                    responseCount: true,
                    participantCount: true,
                })
                .extend({ kind: z.literal("gathering") }),
        ]),
        nextCursor: Dto.moderationCursor.optional(),
    });
    static newSubmissionsRequest = z.strictObject({
        sinceRevision: z.string().max(64).optional(),
        conversationSlugId: zodSlugId,
        search: Dto.moderationSearch,
        afterSubmissionSlugId: Dto.submissionSlugId.optional(),
    });
    static newSubmissionsResponse = z.strictObject({
        reported: z.int().nonnegative(),
        count: z.int().nonnegative(),
        changed: z.boolean().optional(),
    });
    static managedGatheringModerationRequest =
        Dto.gatheringModerateRequest.extend({
            expectedSourceVersion: z.uuid(),
            expectedModeration: z.enum(["active", "move", "hide"]),
        });
    static managedGatheringResponseHistoryRequest =
        Dto.gatheringHistoryRequest.extend({
            scope: z.enum(["analysis", "moderation"]),
        });
    static managedGatheringResponseHistory = z.strictObject({
        versions: Dto.gatheringHistoryResponse,
        moderation: z.array(
            z.strictObject({
                action: z.enum(["hide", "move", "restore"]),
                reason: gatheringText,
                createdAt: zodDateTimeFlexible,
            }),
        ),
    });
    static saveManagedGatheringSeed = Dto.gatheringReadRequest.extend({
        change: z.discriminatedUnion("action", [
            z.strictObject({
                action: z.literal("add"),
                answers: gatheringAnswers,
            }),
            z.strictObject({
                action: z.literal("edit"),
                expectedSourceVersion: z.uuid(),
                answers: gatheringAnswers,
            }),
            z.strictObject({
                action: z.literal("remove"),
                expectedSourceVersion: z.uuid(),
            }),
        ]),
    });
    static managedGatheringSeed = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("seed"),
            response: Dto.gatheringResponse,
        }),
        z.strictObject({
            kind: z.literal("removed"),
            responseSlugId: zodSlugId,
        }),
        z.strictObject({ kind: z.literal("missing") }),
    ]);
    static ownGatheringResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("response"),
            response: Dto.gatheringResponse,
        }),
        z.strictObject({ kind: z.literal("empty") }),
    ]);
    static resolveManagementConversationRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        section: z.enum(["setup", "analysis", "moderation"]),
    });
    static resolveManagementConversationResponse = z.strictObject({
        method: z.enum(["polis", "gathering", "comparisons", "qv"]),
        projectSlugId: projectSlugIdSchema,
    });
    static confirmPublishedMappingSetup =
        Dto.getConversationForEditRequest.extend({
            saveId: z.uuid(),
        });
    static savePublishedMappingSetup = Dto.confirmPublishedMappingSetup
        .extend({
            conversationTitle: zodConversationTitle.trim().min(1).optional(),
            description: z
                .strictObject({
                    expectedSourceVersion: z.uuid(),
                    conversationBody: z
                        .string()
                        .max(MAX_BYTES_RICH_TEXT_HTML)
                        .nullable(),
                })
                .optional(),
            newSeedOpinionList: z
                .array(zodOpinionContentInput)
                .max(MAX_SEED_OPINIONS_PER_SUBMISSION)
                .optional(),
            seedOpinionChanges:
                Dto.updateConversationRequest.shape.seedOpinionChanges
                    .unwrap()
                    .max(MAX_SEED_OPINIONS_PER_SUBMISSION)
                    .optional(),
            votingPresentation: z
                .strictObject({
                    expected: zodPolisVotingPresentation,
                    value: zodPolisVotingPresentation,
                })
                .optional(),
            allowParticipantStatements: z
                .strictObject({ expected: z.boolean(), value: z.boolean() })
                .optional(),
            aiLabelingEnabled: z
                .strictObject({ expected: z.boolean(), value: z.boolean() })
                .optional(),
            preferredOpinionGroupCount: z
                .strictObject({
                    expected: zodPreferredOpinionGroupCount,
                    value: zodPreferredOpinionGroupCount,
                })
                .optional(),
        })
        .refine(
            (request) =>
                request.conversationTitle !== undefined ||
                request.description !== undefined ||
                (request.newSeedOpinionList?.length ?? 0) > 0 ||
                (request.seedOpinionChanges?.length ?? 0) > 0 ||
                request.votingPresentation !== undefined ||
                request.allowParticipantStatements !== undefined ||
                request.aiLabelingEnabled !== undefined ||
                request.preferredOpinionGroupCount !== undefined,
        );
    static publishedMappingSuggestionTarget =
        Dto.getConversationForEditRequest.extend({
            expectedSourceVersion: z.uuid(),
        });
    static generatePublishedMappingSeedSuggestions =
        Dto.publishedMappingSuggestionTarget.extend({
            existingStatements:
                Dto.generateSeedSuggestionsRequest.shape.existingStatements,
        });
    static usePublishedMappingSeedSuggestion =
        Dto.publishedMappingSuggestionTarget.extend(
            Dto.recordSeedSuggestionUseRequest.omit({ draftId: true }).shape,
        );
    static publishedMappingSetup = z.strictObject({
        projectSlugId: projectSlugIdSchema,
        conversationTitle: z.string(),
        conversationBody: z.string().optional(),
        isClosed: z.boolean(),
        sourceVersion: z.uuid(),
        votingPresentation: zodPolisVotingPresentation,
        participantStatements: zodParticipantStatements,
        aiLabelingEnabled: z.boolean(),
        preferredOpinionGroupCount: zodPreferredOpinionGroupCount,
        canRequestSeedSuggestions: z.boolean(),
        seedOpinions: z.array(Dto.editableConversationSeedOpinion),
        titleEditing: z.enum(["allowed", "locked"]),
    });
    static savePublishedMappingTitle = Dto.getConversationForEditRequest.extend(
        {
            conversationTitle: zodConversationTitle.trim().min(1),
        },
    );
    static savePublishedMappingTitleResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("saved"),
            conversationTitle: zodConversationTitle,
        }),
        z.strictObject({ kind: z.literal("locked") }),
    ]);
    static savePublishedQvContent = Dto.savePublishedMappingTitle.extend({
        conversationBody: z.string().max(MAX_BYTES_RICH_TEXT_HTML).nullable(),
        expectedSourceVersion: z.uuid(),
    });
    static savePublishedGatheringContent = Dto.savePublishedQvContent.extend({
        expectedSourceVersion: z.uuid(),
    });
    static savePublishedComparisonContent = Dto.savePublishedGatheringContent;
    static participationModeChoice = z.discriminatedUnion(
        "participationModeSettingsSource",
        [
            z.strictObject({
                participationModeSettingsSource: z.literal("project_inherited"),
            }),
            z.strictObject({
                participationModeSettingsSource: z.literal(
                    "conversation_override",
                ),
                participationMode: zodParticipationMode,
            }),
        ],
    );
    static conversationPreferences = Dto.conversationDraftSettings.pick({
        language: true,
        conversationEmailUpdateEnabledOverride: true,
        isIndexed: true,
    });
    static conversationParticipationSettings = z.strictObject({
        defaults: Dto.conversationSettingsDefaults,
        preferences: Dto.conversationPreferences,
        preModeration: z
            .strictObject({
                projectDefault: z.boolean(),
                override: z.boolean().nullable(),
            })
            .optional(),
        choice: Dto.participationModeChoice,
        effectiveParticipationMode: zodParticipationMode,
        projectParticipationMode: zodParticipationMode,
        isLocked: z.boolean(),
    });
    static publishedPreviewContext = z.strictObject({
        linkedGathering: z.boolean(),
        project: Dto.practiceProjectPresentation,
        emailUpdatesEnabled: z.boolean(),
        participation: Dto.conversationParticipationSettings,
    });
    static saveConversationParticipationSettings =
        Dto.getConversationForEditRequest.extend({
            preferences: z
                .strictObject({
                    expected: Dto.conversationPreferences,
                    changes: Dto.conversationPreferences
                        .partial()
                        .refine(hasDefinedChange),
                })
                .optional(),
            preModeration: z
                .strictObject({
                    expected: z.boolean().nullable(),
                    override: z.boolean().nullable(),
                })
                .optional(),
            expected: Dto.participationModeChoice,
            choice: Dto.participationModeChoice,
        });
    static resolveMappingDraftResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("draft"),
            draft: Dto.mappingDraftEditor,
            ...Dto.draftSettingsFields,
            canRequestSeedSuggestions: z.literal(true).optional(),
            publicationOwners: Dto.publicationOwners.optional(),
        }),
        Dto.publishedDraft,
        Dto.unavailableDraft,
    ]);
    private static mappingSeedChange = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("seedOpinion"),
            draftSeedSlugId: Dto.draftSeedSlugId,
            content: zodOpinionContentInput,
        }),
        z.strictObject({
            kind: z.literal("removeSeedOpinion"),
            draftSeedSlugId: Dto.draftSeedSlugId,
        }),
    ]);
    static saveMappingDraftRequest = Dto.draftMethodSave
        .extend({
            change: z.discriminatedUnion("kind", [
                z.strictObject({
                    kind: z.literal("title"),
                    preModerationEnabledOverride: z
                        .boolean()
                        .nullable()
                        .optional(),
                    conversationTitle: z
                        .string()
                        .max(MAX_LENGTH_CONVERSATION_TITLE),
                    conversationBody:
                        Dto.draftBase.shape.conversationBody.nullable(),
                }),
                ...Dto.mappingSeedChange.options,
                z
                    .strictObject({
                        kind: z.literal("batch"),
                        ...Dto.mappingDraftOptions.partial().shape,
                        conversationTitle:
                            Dto.draftBase.shape.conversationTitle,
                        conversationBody:
                            Dto.draftBase.shape.conversationBody.nullable(),
                        seeds: z
                            .array(Dto.mappingSeedChange)
                            .max(2 * MAX_SEED_OPINIONS_PER_SUBMISSION)
                            .refine(
                                (seeds) =>
                                    new Set(
                                        seeds.map(
                                            (seed) => seed.draftSeedSlugId,
                                        ),
                                    ).size === seeds.length,
                                "A seed can only be changed once",
                            )
                            .optional(),
                    })
                    .refine(
                        ({ kind: _kind, seeds, ...fields }) =>
                            hasDefinedChange(fields) ||
                            (seeds?.length ?? 0) > 0,
                        "A Mapping batch must include a change",
                    ),
            ]),
        })
        .refine(hasDisjointDraftSettings, "Conflicting draft settings");
    static projectManagementCreationOptionsResponse = z.strictObject({
        organizations: z.array(
            z.strictObject({
                organizationSlugId: Dto.managementSlugId,
                canManageOwners: z.boolean(),
                name: z.string(),
                organizationHandle: z.string().optional(),
                imageUrl: z.url().optional(),
            }),
        ),
        defaultOwnerOrganizationSlugId: Dto.managementSlugId.optional(),
    });
    static setManagedProjectOwnerPreferenceRequest = z.strictObject({
        organizationSlugId: Dto.managementSlugId,
    });
    static setManagedProjectOwnerPreferenceResponse = z.strictObject({
        preferredOrganizationSlugId: Dto.managementSlugId,
    });
    static getManagedProjectOwnerPreferenceResponse =
        Dto.setManagedProjectOwnerPreferenceResponse.partial();
    static createManagedProjectRequest = z.strictObject({
        projectSlugId: projectSlugIdSchema,
        ownerOrganizationSlugIds: z
            .array(Dto.managementSlugId)
            .min(1)
            .refine(
                (ids) => new Set(ids).size === ids.length,
                "Owner organizations must be unique",
            ),
        projectTitle: zodProjectTitle,
        body: zodConversationBodyInput,
        participationMode: zodParticipationMode,
        emailUpdates: z.discriminatedUnion("enabled", [
            z.strictObject({ enabled: z.literal(false) }),
            z.strictObject({
                enabled: z.literal(true),
                contactEmail: zodEmail,
            }),
        ]),
        languageSettings: zodProjectLanguageSettings,
    });
    static createManagedProjectResponse = z.strictObject({
        projectSlugId: projectSlugIdSchema,
    });
    static listProjectManagementRequest = z.strictObject({});
    static listProjectManagementResponse = z.strictObject({
        projects: z.array(
            z.strictObject({
                access: z.enum(["managing", "moderating"]),
                projectSlugId: projectSlugIdSchema,
                // Match a public page without exposing its invitation ID there.
                sourceVersion: z.uuid().optional(),
                title: z.string(),
                description: z.string().optional(),
                translation: readingTranslation.optional(),
                coverImageUrl: z.url().optional(),
                bannerGradient: zodProjectPageProject.shape.bannerGradient,
                directoryVisibility: zodProjectDirectoryVisibility,
                managingOrganizationNames: z.array(z.string()),
                managementOrganizationSlugIds: z.array(Dto.managementSlugId),
                moderationOrganizationSlugIds: z
                    .array(Dto.managementSlugId)
                    .optional(),
                conversationCount: z.int().nonnegative(),
            }),
        ),
    });
    private static projectManagementConversation = z.strictObject({
        title: z.string(),
        conversationType: zodConversationType,
        prioritizationMethod: z.enum(["pairwise", "bws", "qv"]).optional(),
    });
    private static draftManagementCard =
        Dto.projectManagementConversation.extend({
            status: z.literal("draft"),
            draftSlugId: shortSlugIdSchema,
        });
    private static publishedManagementCard =
        Dto.projectManagementConversation.extend({
            status: z.enum(["open", "closed"]),
            conversationSlugId: conversationLinkSlugIdSchema,
        });
    static getProjectManagementNavigationRequest = z.strictObject({
        projectSlugId: projectSlugIdSchema,
    });
    static getProjectManagementNavigationResponse = z.discriminatedUnion(
        "access",
        [
            z.strictObject({
                access: z.literal("managing"),
                title: z.string(),
                conversations: z.array(
                    z.discriminatedUnion("status", [
                        Dto.draftManagementCard,
                        Dto.publishedManagementCard,
                    ]),
                ),
            }),
            z.strictObject({
                access: z.literal("moderating"),
                title: z.string(),
                conversations: z.array(Dto.publishedManagementCard),
            }),
        ],
    );
    static getProjectManagementOverviewRequest = z.strictObject({
        projectSlugId: projectSlugIdSchema,
        before: participantProjectCursor.optional(),
        limit: z.int().min(1).max(100).default(30),
    });
    static projectShareRequest = z.strictObject({
        projectSlugId: projectSlugIdSchema,
    });
    static projectShareSettings = z.discriminatedUnion("shareable", [
        z.strictObject({ shareable: z.literal(false) }),
        z.strictObject({
            shareable: z.literal(true),
            projectSlugId: projectSlugIdSchema,
            directoryVisibility: z.enum(["listed", "unlisted"]),
            publicSlug: publicProjectSlugSchema.optional(),
        }),
    ]);
    static changeProjectListingRequest = Dto.projectShareRequest.extend({
        change: z.discriminatedUnion("kind", [
            z.strictObject({
                kind: z.literal("publish"),
                publicSlug: publicProjectSlugSchema,
            }),
            z.strictObject({ kind: z.literal("unpublish") }),
            z.strictObject({
                kind: z.literal("rename"),
                expectedPublicSlug: publicProjectSlugSchema,
                publicSlug: publicProjectSlugSchema,
            }),
        ]),
    });
    static projectListingResponse = z.strictObject({
        directoryVisibility: z.enum(["listed", "unlisted"]),
        publicSlug: publicProjectSlugSchema.optional(),
    });
    static brandedConversationRequest = Dto.fetchConversationPageRequest.extend(
        {
            publicSlug: publicProjectSlugSchema,
        },
    );
    static brandedConversationResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("branded"),
            conversation: Dto.fetchConversationPageResponse,
        }),
        z.strictObject({
            kind: z.literal("standalone"),
            conversationSlugId: conversationLinkSlugIdSchema,
        }),
    ]);
    static getProjectManagementOverviewResponse = z.strictObject({
        title: z.string(),
        translation: readingTranslation.optional(),
        draftCount: z.int().nonnegative(),
        publishedCount: z.int().nonnegative(),
        conversations: z.array(
            z.discriminatedUnion("status", [
                Dto.draftManagementCard,
                Dto.publishedManagementCard.extend({
                    pendingSubmissionCount: z.int().nonnegative().optional(),
                }),
            ]),
        ),
        nextCursor: participantProjectCursor.optional(),
    });
    static getProjectConversationOrderRequest = z.strictObject({
        projectSlugId: projectSlugIdSchema,
    });
    // Publication history is supplied by the server, never by a reorder write.
    private static publishedOrderReference =
        Dto.publishedActivityReference.extend({
            publishedFromDraftSlugId: shortSlugIdSchema.optional(),
        });
    private static projectOrderSource = z.discriminatedUnion("kind", [
        Dto.publishedOrderReference,
        Dto.draftActivityReference,
    ]);
    static getProjectConversationOrderResponse = z.strictObject({
        revision: z.int().nonnegative(),
        conversations: z.array(
            z.discriminatedUnion("kind", [
                Dto.projectManagementConversation.extend({
                    ...Dto.publishedOrderReference.shape,
                    source: Dto.projectOrderSource.optional(),
                }),
                Dto.projectManagementConversation.extend({
                    ...Dto.draftActivityReference.shape,
                    source: Dto.projectOrderSource.optional(),
                }),
            ]),
        ),
    });
    static saveProjectConversationOrderRequest =
        Dto.getProjectConversationOrderRequest.extend({
            expectedRevision: z.int().nonnegative(),
            activities: z.array(Dto.activityReference),
        });
    static getAllProjectsResponse = z
        .object({
            projectList: z.array(zodAdminProject),
        })
        .strict();
    static getProjectOptionsResponse = z
        .object({
            projectList: z.array(zodAdminProjectOption),
        })
        .strict();
    static getConversationCreateProjectOptionsRequest = z
        .object({
            postAsOrganization: z.preprocess(
                (val) => (val === "" || val === undefined ? undefined : val),
                zodOrganizationSlug.optional(),
            ),
        })
        .strict();
    static conversationCreateProjectOption =
        zodConversationCreateProjectOptionWithEmailUpdates;
    static conversationProjectTarget = zodConversationProjectTarget;
    static conversationProjectOption = zodConversationProjectOption;
    static getConversationCreateProjectOptionsResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    projectList: z.array(
                        zodConversationCreateProjectOptionWithEmailUpdates,
                    ),
                    noProjectEmailUpdates:
                        zodConversationCreateEmailUpdateConfiguration,
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: zodGetConversationCreateProjectOptionsFailureReason,
                })
                .strict(),
        ],
    );
    static getProjectDetailsRequest = z
        .object({
            projectSlug: zodProjectSlug,
        })
        .strict();
    static getProjectDetailsResponse = z
        .object({
            project: zodAdminProject
                .extend({
                    editRevision: Dto.projectEditRevision,
                    attributions: z.array(Dto.editAttribution),
                })
                .optional(),
            permissions: zodProjectManagementPermissions,
        })
        .strict();
    static projectDocumentUploadMetadata = zodProjectDocumentUploadMetadata;
    static uploadProjectDocumentResponse = z
        .object({ document: zodAdminProjectDocument })
        .strict();
    static listProjectDocumentsRequest = z
        .object({ projectSlug: zodProjectSlug })
        .strict();
    static listProjectDocumentsResponse = z
        .object({
            documents: z.array(zodAdminProjectDocument),
        })
        .strict();
    static deleteProjectDocumentRequest = z
        .object({
            projectSlug: zodProjectSlug,
            documentId: z.uuid(),
        })
        .strict();
    static accessProjectDocumentRequest = z
        .object({
            projectSlug: zodProjectSlug,
            documentId: z.uuid(),
            audience: zodProjectDocumentAudience,
            languageCode: ZodSupportedDisplayLanguageCodes,
            mode: z.enum(["inline", "download"]),
        })
        .strict();
    static accessProjectDocumentResponse = z
        .object({
            url: zodHttpsUrl,
            expiresAt: zodDateTimeFlexible,
            downloadFileName: z.string().trim().min(1).max(255),
            contentType: zodProjectDocumentContentType,
            audience: zodProjectDocumentAudience,
            htmlScriptsEnabled: z.boolean(),
        })
        .strict();
    static fetchProjectPageRequest = z
        .object({
            polisAndBwsOnly: z.boolean().optional(),
            projectSlug: zodProjectSlug,
            activityLimit: z.number().int().min(1).max(50).default(12),
            activityCursor: zodProjectPageActivityCursor.optional(),
        })
        .strict();
    static fetchProjectPageResponse = z
        .object({
            project: zodProjectPageProject,
            activities: z.array(zodProjectPageActivity),
            languageOptions: z.array(zodProjectPageLanguageOption),
            nextActivityCursor: zodProjectPageActivityCursor.optional(),
        })
        .strict();
    static fetchProjectPageActivitiesRequest = z
        .object({
            polisAndBwsOnly: z.boolean().optional(),
            projectSlug: zodProjectSlug,
            activityLimit: z.number().int().min(1).max(50).default(12),
            activityCursor: zodProjectPageActivityCursor.optional(),
        })
        .strict();
    static fetchProjectPageActivitiesResponse = z
        .object({
            activities: z.array(zodProjectPageActivity),
            nextActivityCursor: zodProjectPageActivityCursor.optional(),
        })
        .strict();
    static fetchParticipantProjectRequest = participantProjectRead;
    static participantTranslationRequest = z.strictObject({
        sourceVersion: readingTranslation.shape.sourceVersion,
        subject: z.discriminatedUnion("kind", [
            participantProjectRead.extend({ kind: z.literal("project") }),
            Dto.fetchConversationPageRequest.extend({
                kind: z.literal("conversation"),
                publicSlug: publicProjectSlugSchema.optional(),
            }),
            z.strictObject({
                kind: z.literal("managed_project"),
                projectSlugId: projectSlugIdSchema,
            }),
        ]),
    });
    static participantTranslationResponse = z.strictObject({
        status: z.enum(["pending", "available"]),
    });
    static fetchParticipantProjectResponse = participantProjectConversationsPage
        .extend({
            project: z
                .object({
                    sourceVersion: z.uuid(),
                    publicSlug: publicProjectSlugSchema.optional(),
                    title: z.string(),
                    subtitle: z.string().optional(),
                    bodyHtml: z.string().optional(),
                    translation: readingTranslation.optional(),
                    bannerImageUrl: zodProjectPageProject.shape.bannerImageUrl,
                    bannerGradient: zodProjectPageProject.shape.bannerGradient,
                    contact: zodProjectPageContact.optional(),
                    attributions: z.array(
                        zodProjectPageAttribution
                            .pick({
                                displayName: true,
                                description: true,
                                websiteUrl: true,
                                initials: true,
                                imageUrl: true,
                                role: true,
                            })
                            .extend({
                                organizationHandle:
                                    organizationHandle.optional(),
                                organizationSlugId: z.string().optional(),
                            }),
                    ),
                    conversationCount: z.number().int().nonnegative(),
                    participationCount:
                        zodProjectPageProject.shape.participationCount,
                    voteCount: zodProjectPageProject.shape.voteCount,
                    documentCount: z.number().int().positive().optional(),
                })
                .strict(),
        })
        .strict();
    static fetchParticipantProjectDocumentsRequest = participantProjectRead.extend({
        expectedIdentity: z.uuid(),
        cursor: z.uuid().optional(),
        search: z.string().trim().max(200).optional(),
    });
    static fetchParticipantProjectDocumentsResponse = z.strictObject({
        projectSlug: zodProjectSlug,
        documents: z.array(
            zodProjectPageDocument.extend({
                versions: z.strictObject({
                    participant: zodProjectDocumentParticipantVersion.extend({
                        byteSize: z.number().int().positive(),
                    }),
                    owner: zodProjectDocumentOwnerVersion.extend({
                        byteSize: z.number().int().positive(),
                    }).optional(),
                }),
            }),
        ),
        nextCursor: z.uuid().optional(),
    });
    static fetchParticipantProjectConversationsRequest = participantProjectRead
        .extend({
            expectedIdentity: z.uuid().optional(),
            cursor: participantProjectCursor.optional(),
            search: z.string().trim().max(200).optional(),
        })
        .strict();
    static fetchParticipantProjectConversationsResponse =
        participantProjectConversationsPage;
    static projectContentFetchRequest = z
        .object({
            projectSlug: zodProjectSlug,
            conversationSlugId: zodSlugId.optional(),
            sourceVersion: z.uuid(),
            mode: zodConversationContentMode,
            requestMode: zodConversationContentRequestMode,
        })
        .strict();
    static projectContentFetchResponse = zodProjectDisplayedContent;
    static fetchProjectConversationPageRequest = z
        .object({
            polisAndBwsOnly: z.boolean().optional(),
            projectSlug: zodProjectSlug,
            conversationSlugId: zodSlugId,
        })
        .strict();
    static fetchProjectConversationPageResponse = z
        .object({
            project: zodProjectPageProject,
            languageOptions: z.array(zodProjectPageLanguageOption),
        })
        .strict();
    static premiumFeatureEntitlementSubjectRequest = z.union([
        z.object({ username: zodUsername }).strict(),
        z.object({ organizationName: zodOrganizationSlug }).strict(),
    ]);
    static premiumFeatureEntitlementItem = z
        .object({
            id: z.number().int().positive(),
            userId: zodUserId.optional(),
            username: zodUsername.optional(),
            organizationId: z.number().int().positive().optional(),
            organizationName: z.string().optional(),
            feature: zodPremiumFeature,
            startsAt: zodDateTimeFlexible,
            expiresAt: zodDateTimeFlexible.optional(),
            revokedAt: zodDateTimeFlexible.optional(),
            adminNote: z.string().optional(),
            createdAt: zodDateTimeFlexible,
            updatedAt: zodDateTimeFlexible,
        })
        .strict();
    static listPremiumFeatureEntitlementsRequest = z.object({}).strict();
    static listPremiumFeatureEntitlementsResponse = z
        .object({
            entitlements: z.array(Dto.premiumFeatureEntitlementItem),
        })
        .strict();
    static createPremiumFeatureEntitlementRequest = z
        .object({
            subject: Dto.premiumFeatureEntitlementSubjectRequest,
            features: z.array(zodGrantablePremiumFeature).min(1),
            startsAt: z.iso.datetime(),
            expiresAt: z.iso.datetime().optional(),
            adminNote: z.string().max(1000).optional(),
        })
        .strict()
        .superRefine(({ subject, features }, context) => {
            if (
                "username" in subject &&
                features.includes("conversation_email_update")
            ) {
                context.addIssue({
                    code: "custom",
                    path: ["features"],
                    message:
                        "Conversation Email Updates can only be granted to organizations",
                });
            }
        })
        .refine(
            ({ startsAt, expiresAt }) =>
                expiresAt === undefined ||
                new Date(expiresAt) > new Date(startsAt),
            {
                message: "expiresAt must be after startsAt",
                path: ["expiresAt"],
            },
        );
    static updatePremiumFeatureEntitlementRequest = z
        .object({
            entitlementId: z.number().int().positive(),
            startsAt: z.iso.datetime(),
            expiresAt: z.iso.datetime().optional(),
            revokedAt: z.iso.datetime().nullable().optional(),
            adminNote: z.string().max(1000).optional(),
        })
        .strict()
        .refine(
            ({ startsAt, expiresAt }) =>
                expiresAt === undefined ||
                new Date(expiresAt) > new Date(startsAt),
            {
                message: "expiresAt must be after startsAt",
                path: ["expiresAt"],
            },
        );
    static revokePremiumFeatureEntitlementRequest = z
        .object({
            entitlementId: z.number().int().positive(),
        })
        .strict();
    static verifyUserStatusAndAuthenticate200 = z.union([
        z.strictObject({
            success: z.literal(false),
            reason: z.literal("guest_review"),
            attemptId: z.uuid(),
        }),
        z
            .object({
                success: z.literal(true),
                rarimoStatus: z.literal("verified"),
                accountMerged: z.boolean(), // true when guest merged into verified, false otherwise
                userId: z.string(), // User ID (for tracking account merges in frontend)
            })
            .strict(),
        z
            .object({
                success: z.literal(true),
                rarimoStatus: z.enum([
                    "not_verified",
                    "failed_verification",
                    "uniqueness_check_failed",
                ]),
            })
            .strict(),
        // Failure cases
        z.object({
            success: z.literal(false),
            reason: z.enum([
                "already_has_credential",
                "associated_with_another_user",
            ]),
        }),
    ]);

    // Language preferences
    static getLanguagePreferencesRequest = z
        .object({
            currentDisplayLanguage: ZodSupportedDisplayLanguageCodes,
        })
        .strict();

    static getLanguagePreferencesResponse = zodLanguagePreferences;

    static updateLanguagePreferencesRequest = z
        .object({
            spokenLanguages: z
                .array(ZodSupportedSpokenLanguageCodes)
                .min(1)
                .overwrite((codes) => [...new Set(codes)])
                .brand<"DistinctSpokenLanguages">()
                .optional(),
            displayLanguage: ZodSupportedDisplayLanguageCodes.optional(),
        })
        .strict();

    static updateLanguagePreferencesResponse = z
        .object({
            success: z.literal(true),
        })
        .strict();

    // Conversation export
    static requestConversationExportRequest = z
        .object({
            conversationSlugId: zodSlugId,
            options: z
                .object({
                    format: z.enum(["xlsx", "parquet"]),
                    includeVotes: z.boolean(),
                })
                .strict(),
        })
        .strict();
    static requestConversationExportResponse = z.union([
        // Success case: queued
        z
            .object({
                success: z.literal(true),
                status: z.literal("queued"),
                exportSlugId: zodSlugId,
                createdAt: zodDateTimeFlexible,
                expiresAt: zodDateTimeFlexible,
            })
            .strict(),
        // Success case: cooldown active
        z
            .object({
                success: z.literal(true),
                status: z.literal("cooldown_active"),
                cooldownEndsAt: zodDateTimeFlexible,
            })
            .strict(),
        // Failure cases
        z
            .object({
                success: z.literal(false),
                reason: z.enum([
                    "active_export_in_progress",
                    "conversation_not_found",
                    "no_opinions",
                    "unsupported_conversation_type",
                ]),
            })
            .strict(),
    ]);
    static getConversationExportStatusRequest = z
        .object({
            exportSlugId: zodSlugId,
        })
        .strict();
    static getConversationExportStatusResponse = z.discriminatedUnion(
        "status",
        [
            // Processing - no files yet
            z
                .object({
                    status: z.literal("processing"),
                    exportSlugId: zodSlugId,
                    conversationSlugId: zodSlugId,
                    createdAt: zodDateTimeFlexible,
                    expiresAt: zodDateTimeFlexible,
                })
                .strict(),
            // A completed export has a download only while its audience is still permitted.
            z
                .object({
                    status: z.literal("completed"),
                    exportSlugId: zodSlugId,
                    conversationSlugId: zodSlugId,
                    bundle: zodExportBundleInfo.optional(),
                    createdAt: zodDateTimeFlexible,
                    expiresAt: zodDateTimeFlexible,
                })
                .strict(),
            // Failed - has failure reason, no files
            z
                .object({
                    status: z.literal("failed"),
                    exportSlugId: zodSlugId,
                    conversationSlugId: zodSlugId,
                    failureReason: zodExportFailureReason.optional(),
                    createdAt: zodDateTimeFlexible,
                    expiresAt: zodDateTimeFlexible,
                })
                .strict(),
            // Cancelled - has cancellation reason, no files
            z
                .object({
                    status: z.literal("cancelled"),
                    exportSlugId: zodSlugId,
                    conversationSlugId: zodSlugId,
                    cancellationReason: z.string(),
                    createdAt: zodDateTimeFlexible,
                    expiresAt: zodDateTimeFlexible,
                })
                .strict(),
            // Expired - has deletedAt, no files, may have failure reason/cancellation from original status
            z
                .object({
                    status: z.literal("expired"),
                    exportSlugId: zodSlugId,
                    conversationSlugId: zodSlugId,
                    failureReason: zodExportFailureReason.optional(),
                    cancellationReason: z.string().optional(),
                    createdAt: zodDateTimeFlexible,
                    expiresAt: zodDateTimeFlexible,
                    deletedAt: zodDateTimeFlexible,
                })
                .strict(),
        ],
    );
    static getConversationExportHistoryRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static conversationExportHistoryItem = z
        .object({
            exportSlugId: zodSlugId,
            status: zodExportStatus,
            createdAt: zodDateTimeFlexible,
        })
        .strict();
    static getConversationExportHistoryResponse = z.array(
        Dto.conversationExportHistoryItem,
    );
    static deleteConversationExportRequest = z
        .object({
            exportSlugId: zodSlugId,
        })
        .strict();

    // Comparison responses (BWS and binary pairwise).
    static comparisonBallotRead = z.strictObject({
        conversationSlugId: zodSlugId,
        operationId: z.uuid().optional(),
        statementSourceVersion: z.uuid().optional(),
    });
    static comparisonBallot = z.strictObject({
        linkedGathering: z.boolean(),
        revision: z.string(),
        comparisonMethod: zodRankingMode,
        items: z.array(
            z.strictObject({
                slugId: zodSlugId,
                displayContent: zodRankingItemDisplayedContent,
                mine: z.boolean(),
                identity: z.discriminatedUnion("kind", [
                    z.strictObject({
                        kind: z.enum(["seed", "configured"]),
                        createdAt: z.iso.datetime(),
                        credit: z
                            .strictObject({
                                displayName: z.string(),
                                imageUrl: z.url().optional(),
                            })
                            .optional(),
                    }),
                    z.strictObject({
                        kind: z.literal("linked"),
                        createdAt: z.iso.datetime(),
                    }),
                    z.strictObject({
                        kind: z.literal("submitted"),
                        createdAt: z.iso.datetime(),
                        participant: z.xor([
                            z.strictObject({ username: zodUsername }),
                            z.strictObject({
                                label: z.enum(["anonymous", "you"]),
                            }),
                        ]),
                    }),
                    z.strictObject({ kind: z.literal("redacted") }),
                ]),
            }),
        ),
        history: z.array(
            z.strictObject({
                position: z.int().nonnegative(),
                answer: zodComparisonAnswer,
            }),
        ),
        answerCount: z.int().nonnegative(),
        next: z.array(zodSlugId),
        progress: z.number(),
        ranking: z.array(zodSlugId).nullable(),
        operationConfirmed: z.boolean(),
        statementConfirmed: z.boolean(),
    });
    static comparisonBallotChange = z.strictObject({
        conversationSlugId: zodSlugId,
        comparisonMethod: zodRankingMode,
        revision: z.string().length(64),
        operationId: z.uuid(),
        position: z.int().nonnegative(),
        discardCount: z.int().nonnegative(),
        answer: zodComparisonAnswer.nullable(),
    });
    static comparisonBallotChanged = z.discriminatedUnion("success", [
        z.strictObject({ success: z.literal(true) }),
        Dto.conversationParticipationRejection,
    ]);
    // Deprecated Vue full-history protocol. New clients use comparisonBallotChange.
    static comparisonSaveRequest = z
        .object({
            revision: z.string().length(64),
            conversationSlugId: z.string(),
            comparisonMethod: zodRankingMode.default("bws"),
            ...zodComparisonSessionState.shape,
        })
        .strict();
    static comparisonSaveResponse = z.discriminatedUnion("success", [
        z
            .object({
                revision: z.string().length(64),
                success: z.literal(true),
                candidateSets: z.array(z.array(z.string())),
            })
            .strict(),
        Dto.conversationParticipationRejection,
    ]);
    // Deprecated Vue full-history protocol. New clients use comparisonBallotRead.
    static comparisonLoadRequest = z
        .object({
            conversationSlugId: z.string(),
        })
        .strict();
    static comparisonLoadResponse = z.object({
        revision: z.string().length(64),
        ranking: z.array(z.string()).nullable(),
        comparisons: z.array(zodComparisonAnswer).nullable(),
        isComplete: z.boolean(),
        candidateSets: z.array(z.array(z.string())),
        perUserScores: z
            .array(
                z.object({
                    entitySlugId: z.string(),
                    score: z.number(),
                }),
            )
            .nullable(),
    });
    static comparisonResultsRequest = z
        .object({
            conversationSlugId: z.string(),
            lifecycleFilter: zodRankingItemLifecycleStatus
                .or(z.literal("all"))
                .optional()
                .default("active"),
            rankingStatsSnapshotId: z
                .number()
                .int()
                .positive()
                .max(2_147_483_647)
                .optional(),
            requestedRankingStatsSnapshotId: z
                .number()
                .int()
                .positive()
                .max(2_147_483_647)
                .optional(),
        })
        .strict()
        .superRefine((request, context) => {
            if (
                request.rankingStatsSnapshotId !== undefined &&
                request.requestedRankingStatsSnapshotId !== undefined
            ) {
                context.addIssue({
                    code: "custom",
                    message:
                        "Historical and live ranking snapshot selectors cannot be combined",
                });
            }
            if (
                request.rankingStatsSnapshotId !== undefined &&
                request.lifecycleFilter !== "active"
            ) {
                context.addIssue({
                    code: "custom",
                    message:
                        "Ranking checkpoints cannot be combined with a lifecycle filter",
                });
            }
        });
    static comparisonResultItem = z.discriminatedUnion("isDeleted", [
        comparisonResultMetadata.extend({
            isDeleted: z.literal(false),
            participantSubmitted: z.boolean().optional(),
            displayContent: zodRankingItemDisplayedContent,
            externalUrl: z.string().nullable(),
        }),
        comparisonResultMetadata.extend({
            isDeleted: z.literal(true),
            redactionReason: z.literal("hidden_by_moderation").optional(),
            displayContent: z.null(),
            externalUrl: z.null(),
        }),
    ]);
    static comparisonResultsResponse = z.object({
        rankings: z.array(Dto.comparisonResultItem),
        rankingStatsSnapshotId: z.int().positive().optional(),
        closedAnalysisSelection: Dto.closedAnalysisSelection.optional(),
        counters: Dto.analysisFrameCounters.optional(),
    });
    static rankingStatsCheckpointsRequest = z
        .object({
            conversationSlugId: zodSlugId,
            requestedRankingStatsSnapshotId: z
                .number()
                .int()
                .positive()
                .max(2_147_483_647)
                .optional(),
        })
        .strict();
    static rankingStatsCheckpointReason = z.discriminatedUnion("reason", [
        z
            .object({
                reason: z.literal("major_participation_milestone"),
                participantCount: z.number().int().nonnegative(),
                participantMilestone: z.number().int().positive(),
            })
            .strict(),
        z
            .object({
                reason: z.literal("major_vote_milestone"),
                voteCount: z.number().int().nonnegative(),
                voteMilestone: z.number().int().positive(),
            })
            .strict(),
        z
            .object({
                reason: z.literal("conversation_closed"),
            })
            .strict(),
    ]);
    static rankingStatsCheckpoint = z
        .object({
            rankingStatsSnapshotId: z.number().int().positive(),
            hasSurvey: z.boolean().optional(),
            createdAt: zodDateTimeFlexible,
            itemCount: z.number().int().nonnegative(),
            voteCount: z.number().int().nonnegative(),
            participantCount: z.number().int().nonnegative(),
            totalItemCount: z.number().int().nonnegative(),
            totalVoteCount: z.number().int().nonnegative(),
            totalParticipantCount: z.number().int().nonnegative(),
            isClosed: z.boolean(),
            reasons: z.array(Dto.rankingStatsCheckpointReason),
        })
        .strict();
    static rankingStatsCheckpointsResponse = z.array(
        Dto.rankingStatsCheckpoint,
    );
    static comparisonReportRequest = z.strictObject({
        conversationSlugId: zodSlugId,
        checkpointSlugId: Dto.checkpointSlugId.optional(),
    });
    static comparisonReportCounts = z.strictObject({
        itemCount: z.int().nonnegative(),
        comparisonCount: z.int().nonnegative(),
        participantCount: z.int().nonnegative(),
        totalComparisonCount: z.int().nonnegative(),
        totalParticipantCount: z.int().nonnegative(),
    });
    static comparisonReportCheckpoint = z.strictObject({
        checkpointSlugId: Dto.checkpointSlugId,
        createdAt: zodDateTimeFlexible,
        reasons: z.array(Dto.rankingStatsCheckpointReason),
    });
    static comparisonReportResponse = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("restricted"),
            hasSurvey: z.boolean().optional(),
            reason: z.enum(["while_closed", "facilitators_only"]),
        }),
        z.strictObject({
            kind: z.literal("report"),
            method: z.enum(["pairwise", "bws"]),
            hasSurvey: z.boolean().optional(),
            isClosed: z.boolean(),
            checkpoints: z.array(Dto.comparisonReportCheckpoint),
            frame: z
                .strictObject({
                    checkpointSlugId: Dto.checkpointSlugId.optional(),
                    ranking: z.array(Dto.comparisonResultItem),
                    surveyFrame: z.string().optional(),
                    counts: Dto.comparisonReportCounts,
                    servedInputMode: Dto.closedAnalysisInputMode.optional(),
                })
                .optional(),
        }),
    ]);
    // Shared prioritization items.
    static qvAllocation = z
        .object({
            itemId: zodSlugId,
            sourceVersion: z.uuid(),
            votes: z
                .number()
                .int()
                .min(-Math.floor(Math.sqrt(QV_CREDIT_BUDGET)))
                .max(Math.floor(Math.sqrt(QV_CREDIT_BUDGET)))
                .refine((v) => v !== 0),
        })
        .strict();
    static qvSavedResponse = z
        .object({
            revision: z.number().int().nonnegative(),
            saved: z
                .object({
                    savedAt: zodDateTimeFlexible,
                    creditsSpent: z.number().int().min(1).max(QV_CREDIT_BUDGET),
                    allocations: z
                        .array(Dto.qvAllocation)
                        .min(1)
                        .max(QV_CREDIT_BUDGET),
                })
                .strict()
                .optional(),
        })
        .strict();
    static qvLoadRequest = z.object({ conversationSlugId: zodSlugId }).strict();
    static qvResultsRequest = z
        .object({ conversationSlugId: zodSlugId })
        .strict();
    private static readyQvResults = z
        .object({
            status: z.literal("ready"),
            // Lifecycle generation of this read; calculationId remains the
            // immutable accepted result while a later correction is pending.
            generation: z.number().int().positive(),
            calculationId: z.uuid(),
            refreshStatus: z.enum(["calculating", "failed"]).optional(),
            closedAnalysisSelection: Dto.closedAnalysisSelection.optional(),
            capturedAt: zodDateTimeFlexible,
            participantCount: z.number().int().nonnegative(),
            items: z.array(
                z
                    .object({
                        itemSlugId: zodSlugId,
                        sourceVersion: z.uuid(),
                        displayContent: zodRankingItemDisplayedContent,
                        supportUnits: z.number().int().nonnegative(),
                        oppositionUnits: z.number().int().nonnegative(),
                        netUnits: z.number().int(),
                        supportingParticipantCount: z
                            .number()
                            .int()
                            .nonnegative(),
                        opposingParticipantCount: z
                            .number()
                            .int()
                            .nonnegative(),
                        rank: z.number().int().positive(),
                    })
                    .strict(),
            ),
        })
        .strict();
    private static qvUnavailableResults = [
        z.strictObject({
            status: z.literal("open"),
            generation: z.number().int().nonnegative(),
        }),
        z.strictObject({
            status: z.literal("calculating"),
            generation: z.number().int().positive(),
        }),
        z.strictObject({
            status: z.literal("failed"),
            generation: z.number().int().positive(),
        }),
    ] as const;
    static qvResultsResponse = z.discriminatedUnion("status", [
        ...Dto.qvUnavailableResults,
        Dto.readyQvResults,
    ]);
    static qvPluralQuestion = z.strictObject({
        semanticVersion: z.int().positive(),
        revision: z.int().positive(),
        options: z.array(z.string()).optional(),
    });
    static qvPluralRanking = z.strictObject({
        optionId: z.uuid(),
        label: z.string(),
        sources: z.array(
            z.discriminatedUnion("kind", [
                z.strictObject({ kind: z.literal("unavailable") }),
                z.strictObject({
                    kind: z.enum([
                        "mapping",
                        "project_question",
                        "activity_question",
                        "linked_mapping_question",
                    ]),
                    label: z.string(),
                    resultStatus: z.enum(["available", "hidden", "unavailable"]),
                    question: Dto.qvPluralQuestion.optional(),
                    mapping: z
                        .strictObject({
                            checkpointAt: z.iso.datetime(),
                            inputMode: z.enum(["live", "closing"]),
                            groupCount: z.int().positive(),
                            participantCount: z.int().nonnegative().optional(),
                            groups: z
                                .array(
                                    z.strictObject({
                                        key: z.string(),
                                        participantCount: z.int().nonnegative(),
                                    }),
                                )
                                .optional(),
                        })
                        .optional(),
                    coverage: z
                        .enum([
                            "no_ballots",
                            "no_matches",
                            "incomplete",
                            "complete",
                            "undisclosed",
                        ])
                        .optional(),
                }),
            ]),
        ),
        items: z.array(
            z.strictObject({
                itemSlugId: zodSlugId,
                rank: z.int().positive(),
                supportHundredths: z.int().nonnegative(),
                oppositionHundredths: z.int().nonnegative(),
                netHundredths: z.int(),
            }),
        ),
    });
    static qvPluralSource = z.discriminatedUnion("kind", [
        z.strictObject({
            kind: z.literal("project_question"),
            questionId: z.uuid(),
        }),
        z.strictObject({
            kind: z.enum(["activity_question", "linked_mapping_question"]),
            questionSlugId: zodSlugId,
        }),
        z.strictObject({
            kind: z.literal("mapping"),
            conversationSlugId: zodSlugId,
        }),
    ]);
    static qvPluralConfiguration = z.strictObject({
        revision: z.int().nonnegative(),
        sourceVersion: z.string().length(64),
        closedMappingSlugIds: z.array(zodSlugId).optional(),
        enabled: z.boolean(),
        defaultOptionId: z.uuid().optional(),
        choices: z.array(
            z.strictObject({
                optionId: z.uuid(),
                label: z.string(),
                sources: z.array(
                    z.union([
                        Dto.qvPluralSource,
                        z.strictObject({ kind: z.literal("unavailable") }),
                    ]),
                ),
            }),
        ),
        availableSources: z.array(
            z.strictObject({
                source: Dto.qvPluralSource,
                label: z.string(),
                question: Dto.qvPluralQuestion.optional(),
                mapping: z
                    .strictObject({
                        conversationSlugId: zodSlugId,
                        title: z.string(),
                        canClose: z.boolean(),
                    })
                    .optional(),
            }),
        ),
        batchStatus: z
            .enum(["queued", "ready", "superseded", "failed"])
            .optional(),
        latestRequestId: z.uuid().optional(),
        canSubmit: z.boolean(),
    });
    static saveQvPluralConfiguration = Dto.qvResultsRequest.extend({
        expectedRevision: z.int().nonnegative(),
        expectedSourceVersion: z.string().length(64),
        saveId: z.uuid(),
        closeMappingSlugIds: z.array(zodSlugId).max(144),
        enabled: z.boolean(),
        defaultOptionId: z.uuid().optional(),
        choices: z
            .array(
                z.discriminatedUnion("kind", [
                    z.strictObject({
                        kind: z.literal("existing"),
                        optionId: z.uuid(),
                        label: z.string().trim().min(1).max(120),
                    }),
                    z.strictObject({
                        kind: z.literal("new"),
                        optionId: z.uuid(),
                        label: z.string().trim().min(1).max(120),
                        sources: z.array(Dto.qvPluralSource).min(1).max(12),
                    }),
                ]),
            )
            .max(12),
    });
    static submitQvPluralCalculation = Dto.qvResultsRequest.extend({
        expectedRevision: z.int().positive(),
        requestId: z.uuid(),
    });
    static participantQvResultsResponse = z.discriminatedUnion("status", [
        Dto.qvUnavailableResults[0].extend({
            hasSurvey: z.boolean().optional(),
        }),
        Dto.qvUnavailableResults[1].extend({
            hasSurvey: z.boolean().optional(),
        }),
        Dto.qvUnavailableResults[2].extend({
            hasSurvey: z.boolean().optional(),
        }),
        Dto.readyQvResults.extend({
            hasSurvey: z.boolean().optional(),
            defaultPluralOptionId: z.uuid().optional(),
            pluralRankings: z.array(Dto.qvPluralRanking).optional(),
        }),
        z.strictObject({
            status: z.literal("restricted"),
            hasSurvey: z.boolean().optional(),
            reason: z.enum(["while_closed", "facilitators_only"]),
        }),
    ]);
    static qvResultsVisibilityResponse = z.strictObject({
        visibility: Dto.qvResultsVisibility,
    });
    static saveQvResultsVisibilityRequest = Dto.qvResultsRequest.extend({
        expected: Dto.qvResultsVisibility,
        visibility: Dto.qvResultsVisibility,
    });
    static getCommunityResultsVisibilityRequest = z.strictObject({
        conversationSlugId: zodSlugId,
    });
    static communityResultsVisibilityResponse = z.strictObject({
        visibility: Dto.communityResultsVisibility,
    });
    static saveCommunityResultsVisibilityRequest =
        Dto.getCommunityResultsVisibilityRequest.extend({
            expected: Dto.communityResultsVisibility,
            visibility: Dto.communityResultsVisibility,
        });
    static qvLoadResponse = z
        .object({
            viewerId: z.uuid().optional(),
            statementSetRevision: z.number().int().nonnegative(),
            allowOpposition: z.boolean(),
            isClosed: z.boolean(),
            items: z.array(
                z
                    .object({
                        slugId: zodSlugId,
                        displayContent: zodRankingItemDisplayedContent,
                    })
                    .strict(),
            ),
            response: Dto.qvSavedResponse,
        })
        .strict();
    static qvBallotReadRequest = Dto.qvLoadRequest.extend({
        commandId: z.uuid().optional(),
    });
    static qvBallotReadResponse = Dto.qvLoadResponse.extend({
        linkedGathering: z.boolean(),
        confirmedRevision: z.int().positive().optional(),
        participantCount: z.int().nonnegative().optional(),
    });
    static qvWithdrawRequest = z
        .object({
            conversationSlugId: zodSlugId,
            expectedViewerId: z.uuid().optional(),
            commandId: z.uuid(),
            expectedResponseRevision: z.number().int().nonnegative(),
        })
        .strict();
    static qvSaveRequest = Dto.qvWithdrawRequest
        .extend({
            expectedStatementSetRevision: z.number().int().nonnegative(),
            allocations: z.array(Dto.qvAllocation).min(1).max(QV_CREDIT_BUDGET),
        })
        .strict();
    static qvMutationResponse = z.union([
        z
            .object({
                success: z.literal(true),
                response: Dto.qvSavedResponse,
                loginStatus: zodKnownDeviceLoginStatus,
            })
            .strict(),
        Dto.conversationParticipationRejection,
        z
            .object({
                success: z.literal(false),
                reason: z.enum([
                    "statement_conflict",
                    "response_conflict",
                    "idempotency_conflict",
                    "identity_conflict",
                    "invalid_allocations",
                ]),
            })
            .strict(),
    ]);

    static prioritizationItemsFetchRequest = z
        .object({
            conversationSlugId: z.string(),
            lifecycleFilter: zodRankingItemLifecycleStatus
                .or(z.literal("all"))
                .optional()
                .default("active"),
        })
        .strict();
    static prioritizationItem = z.object({
        slugId: z.string(),
        displayContent: zodRankingItemDisplayedContent,
        lifecycleStatus: zodRankingItemLifecycleStatus,
        externalUrl: z.string().nullable(),
        snapshotScore: z.number().nullable(),
        snapshotRank: z.number().nullable(),
        snapshotParticipantCount: z.number().nullable(),
        createdAt: z.string(),
    });
    static prioritizationItemsFetchResponse = z.object({
        items: z.array(Dto.prioritizationItem),
    });

    // Prioritization item lifecycle update.
    static prioritizationItemLifecycleUpdateRequest = z
        .object({
            conversationSlugId: z.string(),
            itemSlugId: z.string(),
            newStatus: zodRankingItemLifecycleStatus,
        })
        .strict();

    // Comparison external source sync.
    static comparisonSyncRequest = z
        .object({
            conversationSlugId: z.string(),
        })
        .strict();
    static comparisonSyncResponse = z.object({
        created: z.number(),
        updated: z.number(),
    });

    // Comparison GitHub preview (before conversation creation).
    static comparisonGitHubPreviewRequest = z
        .object({
            repository: z.string(), // "owner/repo"
            label: z.string(),
        })
        .strict();
    static comparisonGitHubPreviewItem = z.object({
        number: z.number(),
        title: z.string(),
        body: z.string().nullable(),
        state: z.enum(["open", "closed"]),
        htmlUrl: z.string(),
    });
    static comparisonGitHubPreviewResponse = z.object({
        issues: z.array(Dto.comparisonGitHubPreviewItem),
    });

    static conversationEmailUpdateSelection =
        zodConversationEmailUpdateSelection;
    static conversationEmailUpdateWorkspaceRequest = z
        .object({
            context: zodConversationEmailUpdateContext,
        })
        .strict();
    private static emailWorkspace = z.strictObject({
        success: z.literal(true),
        resolvedContext: zodConversationEmailUpdateContext,
        initialSelection: zodConversationEmailUpdateSelection.optional(),
        testDestinationEmail: zodEmail.optional(),
        scopes: z.array(zodConversationEmailUpdateScope),
    });
    private static emailWorkspaceFailure = z.strictObject({
        success: z.literal(false),
        reason: z.enum(["context_not_found", "feature_not_available"]),
    });
    static conversationEmailUpdateWorkspaceResponse = z.discriminatedUnion(
        "success",
        [Dto.emailWorkspace, Dto.emailWorkspaceFailure],
    );
    static conversationEmailUpdateWorkspaceOpenApiResponse =
        z.discriminatedUnion("success", [
            Dto.emailWorkspace.extend({
                initialSelection:
                    zodConversationEmailUpdateTransportSelection.optional(),
                scopes: z.array(zodConversationEmailUpdateTransportScope),
            }),
            Dto.emailWorkspaceFailure,
        ]);
    static conversationEmailUpdateHistoryListRequest = z
        .object({
            context: zodConversationEmailUpdateContext,
            cursor: zodConversationEmailUpdateCursor.optional(),
            limit: z.number().int().min(1).max(50).optional().default(20),
        })
        .strict();
    static conversationEmailUpdateHistoryListResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    items: z.array(zodConversationEmailUpdateHistoryRecord),
                    nextCursor: zodConversationEmailUpdateCursor.optional(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum(["context_not_found", "invalid_cursor"]),
                })
                .strict(),
        ],
    );
    static conversationEmailUpdateHistoryDetailRequest = z
        .object({ updateId: z.uuid() })
        .strict();
    private static emailHistoryRecordResponse = z.strictObject({
        success: z.literal(true),
        record: zodConversationEmailUpdateHistoryRecord,
    });
    static conversationEmailUpdateHistoryDetailResponse = z.discriminatedUnion(
        "success",
        [
            Dto.emailHistoryRecordResponse,
            z
                .object({
                    success: z.literal(false),
                    reason: z.literal("update_not_found"),
                })
                .strict(),
        ],
    );
    static conversationEmailUpdateAudienceEstimateRequest = z
        .object({
            selection: zodConversationEmailUpdateSelection,
        })
        .strict();
    static conversationEmailUpdateAudienceEstimateOpenApiRequest = z
        .object({
            selection: zodConversationEmailUpdateTransportSelection,
        })
        .strict();
    static conversationEmailUpdateAudienceEstimateResponse =
        z.discriminatedUnion("success", [
            z
                .object({
                    success: z.literal(true),
                    estimatedEligibleRecipientCount: z
                        .number()
                        .int()
                        .nonnegative(),
                    requiredOwnerCopyCount: z.number().int().nonnegative(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "scope_not_found",
                        "conversation_not_in_scope",
                        "sending_disabled",
                    ]),
                })
                .strict(),
        ]);
    private static emailDraftContent = {
        subject: zodConversationEmailUpdateSubject,
        bodyHtml: zodConversationEmailUpdateBodyHtml,
    };
    static conversationEmailUpdatePrepareDraftRequest =
        Dto.conversationEmailUpdateAudienceEstimateRequest.extend(
            Dto.emailDraftContent,
        );
    static conversationEmailUpdatePrepareDraftOpenApiRequest =
        Dto.conversationEmailUpdateAudienceEstimateOpenApiRequest.extend(
            Dto.emailDraftContent,
        );
    static conversationEmailUpdatePreview = z
        .object({
            subject: z.string(),
            html: z.string(),
            text: z.string(),
        })
        .strict();
    private static emailDraftFailure = z.enum([
        "scope_not_found",
        "conversation_not_in_scope",
        "content_invalid",
        "missing_participant_contact_email",
        "no_verified_test_email",
        "no_eligible_participants",
        "sending_disabled",
    ]);
    static conversationEmailUpdatePrepareDraftResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    review: z
                        .object({
                            updateId: z.uuid(),
                            preview: Dto.conversationEmailUpdatePreview,
                            language: ZodSupportedDisplayLanguageCodes,
                            senderName: z.string(),
                            replyToName: z.string(),
                            replyToEmail: z.email(),
                            branding: zodEmailBranding,
                            unsubscribeScope: z.enum([
                                "project",
                                "conversation",
                            ]),
                            estimatedEligibleRecipientCount: z
                                .number()
                                .int()
                                .nonnegative(),
                            requiredOwnerCopyCount: z
                                .number()
                                .int()
                                .nonnegative(),
                            testDestinationEmail: z.email(),
                            expiresAt: zodDateTimeFlexible,
                        })
                        .strict(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    error: z.discriminatedUnion("reason", [
                        z.strictObject({ reason: Dto.emailDraftFailure }),
                        z
                            .object({
                                reason: z.literal("review_rate_limited"),
                                retryAt: zodDateTimeFlexible,
                            })
                            .strict(),
                    ]),
                })
                .strict(),
        ],
    );
    static conversationEmailUpdateCancelDraftRequest = z
        .object({ updateId: z.uuid() })
        .strict();
    static conversationEmailUpdateCancelDraftResponse = z.discriminatedUnion(
        "success",
        [
            z.object({ success: z.literal(true) }).strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "review_not_found",
                        "delivery_already_accepted",
                    ]),
                })
                .strict(),
        ],
    );
    static conversationEmailUpdatePreviewRequest = z
        .object({
            updateId: z.uuid(),
            language: ZodSupportedDisplayLanguageCodes,
        })
        .strict();
    static conversationEmailUpdatePreviewResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    preview: Dto.conversationEmailUpdatePreview,
                    reconstructed: z.boolean(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.literal("update_not_found"),
                })
                .strict(),
        ],
    );
    static conversationEmailUpdateDevPreviewContent = z
        .object({
            subject: zodConversationEmailUpdateSubject,
            bodyHtml: zodConversationEmailUpdateBodyHtml,
            conversationSlugIds: z
                .array(
                    z.enum(
                        conversationEmailExampleConversations.map(
                            (conversation) => conversation.id,
                        ),
                    ),
                )
                .min(1)
                .max(conversationEmailExampleConversations.length)
                .refine((ids) => new Set(ids).size === ids.length)
                .optional(),
        })
        .strict();
    static conversationEmailUpdateDevPreviewFields = {
        language: ZodSupportedDisplayLanguageCodes,
        variant: z.enum(["participant", "owner_copy", "test"]),
        content: Dto.conversationEmailUpdateDevPreviewContent.optional(),
    };
    static conversationEmailUpdateDevPreviewRequest = z.discriminatedUnion(
        "fixture",
        [
            zodConversationEmailExample.options[0].extend(
                Dto.conversationEmailUpdateDevPreviewFields,
            ),
            zodConversationEmailExample.options[1].extend(
                Dto.conversationEmailUpdateDevPreviewFields,
            ),
            zodConversationEmailExample.options[2].extend(
                Dto.conversationEmailUpdateDevPreviewFields,
            ),
        ],
    );
    static conversationEmailUpdateDevComparisonRequest =
        Dto.conversationEmailUpdatePrepareDraftRequest
            .extend({
                language: ZodSupportedDisplayLanguageCodes,
                // Reject raw header controls before the shared subject parser trims.
                subject: z
                    .string()
                    .refine(
                        isSafeEmailSubject,
                        "Email subject contains unsafe control characters",
                    )
                    .pipe(zodConversationEmailUpdateSubject),
                participantConversationSlugIds: z
                    .array(zodSlugId)
                    .min(1)
                    .max(1_000)
                    .refine(
                        (values) => new Set(values).size === values.length,
                        "Participant simulation contains duplicate conversations",
                    )
                    .optional(),
            })
            .strict();
    static conversationEmailUpdateDevComparisonOpenApiRequest =
        Dto.conversationEmailUpdateDevComparisonRequest.extend({
            selection: zodConversationEmailUpdateTransportSelection,
        });
    static conversationEmailUpdateDevComparisonResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    metadata: z
                        .object({
                            senderName: z.string(),
                            replyToName: z.string(),
                            replyToEmail: z.email(),
                            branding: zodEmailBranding,
                            language: ZodSupportedDisplayLanguageCodes,
                            unsubscribeScope: z.enum([
                                "project",
                                "conversation",
                            ]),
                            sendingEnabled: z.boolean(),
                        })
                        .strict(),
                    previews: z
                        .object({
                            participant: Dto.conversationEmailUpdatePreview,
                            ownerCopy: Dto.conversationEmailUpdatePreview,
                            test: Dto.conversationEmailUpdatePreview,
                        })
                        .strict(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "scope_not_found",
                        "conversation_not_in_scope",
                        "content_invalid",
                        "missing_participant_contact_email",
                        "configuration_disabled",
                    ]),
                })
                .strict(),
        ],
    );
    static conversationEmailUpdateSendTestRequest = z
        .object({ updateId: z.uuid(), requestId: z.uuid() })
        .strict();
    static conversationEmailUpdateSendTestOpenApiRequest =
        Dto.conversationEmailUpdateSendTestRequest;
    static conversationEmailUpdateSendTestResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    updateId: z.uuid(),
                    testAttemptId: z.uuid(),
                    status: z.literal("pending"),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    error: z.discriminatedUnion("reason", [
                        z
                            .object({
                                reason: z.enum([
                                    ...Dto.emailDraftFailure.options,
                                    "review_not_found",
                                    "review_required",
                                    "review_expired",
                                    "review_cancelled",
                                    "request_id_conflict",
                                    "delivery_already_accepted",
                                ]),
                            })
                            .strict(),
                        z
                            .object({
                                reason: z.literal("test_rate_limited"),
                                retryAt: zodDateTimeFlexible,
                            })
                            .strict(),
                    ]),
                })
                .strict(),
        ],
    );
    static conversationEmailUpdateTestStatusRequest = z
        .object({ testAttemptId: z.uuid() })
        .strict();
    static conversationEmailUpdateTestStatusResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    status: z.discriminatedUnion("state", [
                        z
                            .object({
                                state: z.enum([
                                    "pending",
                                    "claimed",
                                    "attempting",
                                ]),
                            })
                            .strict(),
                        z
                            .object({
                                state: z.literal("provider_accepted"),
                                providerAcceptedAt: zodDateTimeFlexible,
                            })
                            .strict(),
                        z
                            .object({
                                state: z.literal("failed"),
                                reason: z.enum([
                                    "retryable_rejected",
                                    "permanent_rejected",
                                    "authorization_rejected",
                                    "unknown",
                                ]),
                            })
                            .strict(),
                    ]),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "test_not_found",
                        "test_status_unavailable",
                        "review_cancelled",
                    ]),
                })
                .strict(),
        ],
    );
    static conversationEmailUpdateSendRequest = z
        .object({
            updateId: z.uuid(),
            testAttemptId: z.uuid(),
            displayedParticipantEstimate: z
                .number()
                .int()
                .nonnegative()
                .max(2_147_483_647),
            contentPolicyAcknowledged: z.literal(true),
        })
        .strict();
    static conversationEmailUpdateSendResponse = z.discriminatedUnion(
        "success",
        [
            Dto.emailHistoryRecordResponse,
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "test_not_found",
                        "test_not_accepted",
                        "test_used",
                        "sending_disabled",
                        "no_eligible_participants",
                        "delivery_already_active",
                        "required_owner_copy_unavailable",
                        "review_not_found",
                        "review_required",
                        "review_expired",
                        "review_cancelled",
                    ]),
                })
                .strict(),
        ],
    );
    static managementEmailWorkspaceRequest = managementEmailScope.extend({
        suggestedConversationSlugId: zodSlugId.optional(),
    });
    static managementEmailWorkspaceResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                conversations: z.array(
                    zodConversationEmailUpdateConversationBase.pick({
                        conversationSlugId: true,
                        title: true,
                        sendingEnabled: true,
                    }),
                ),
                testDestinationEmail: z.email().optional(),
                maxSelection: z.number().int().positive(),
            })
            .strict(),
        managementEmailScopeFailure,
    ]);
    static managementEmailEstimateRequest = managementEmailSelection;
    static managementEmailPrepareRequest = managementEmailSelection.extend(
        Dto.emailDraftContent,
    );
    static managementEmailPrepareResponse = z.discriminatedUnion("success", [
        Dto.conversationEmailUpdatePrepareDraftResponse.options[0].extend({
            review: Dto.conversationEmailUpdatePrepareDraftResponse.options[0].shape.review
                .omit({ updateId: true })
                .extend({ updateSlugId: managementEmailUpdateSlugId }),
        }),
        Dto.conversationEmailUpdatePrepareDraftResponse.options[1],
    ]);
    static managementEmailTestRequest = managementEmailUpdate.extend({
        requestId: z.uuid(),
    });
    static managementEmailTestResponse = z.discriminatedUnion("success", [
        Dto.conversationEmailUpdateSendTestResponse.options[0].omit({
            updateId: true,
        }),
        Dto.conversationEmailUpdateSendTestResponse.options[1],
    ]);
    static managementEmailCancelRequest = managementEmailUpdate;
    static managementEmailSendRequest = managementEmailUpdate.extend(
        Dto.conversationEmailUpdateSendRequest.omit({ updateId: true }).shape,
    );
    static managementEmailSendResponse = z.discriminatedUnion("success", [
        z
            .object({
                success: z.literal(true),
                updateSlugId: managementEmailUpdateSlugId,
            })
            .strict(),
        Dto.conversationEmailUpdateSendResponse.options[1],
    ]);
    static managementEmailHistoryListRequest = managementEmailScope.extend({
        cursor: managementEmailUpdateSlugId.optional(),
        limit: z.number().int().min(1).max(50).optional(),
    });
    static managementEmailHistoryListResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    items: z.array(managementEmailHistoryItem),
                    nextCursor: managementEmailUpdateSlugId.optional(),
                })
                .strict(),
            managementEmailScopeFailure.extend({
                reason: managementEmailScopeFailure.shape.reason.or(
                    z.literal("invalid_cursor"),
                ),
            }),
        ],
    );
    static managementEmailHistoryDetailRequest = managementEmailUpdate;
    static managementEmailHistoryDetailResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    record: managementEmailHistoryItem,
                })
                .strict(),
            managementEmailScopeFailure.extend({
                reason: z.enum([
                    "context_not_found",
                    "conversation_not_found",
                    "update_not_found",
                ]),
            }),
        ],
    );
    static managementEmailHistoryPreviewRequest = managementEmailUpdate.extend({
        language: ZodSupportedDisplayLanguageCodes,
    });
    static managementEmailHistoryPreviewResponse = z.discriminatedUnion(
        "success",
        [
            Dto.conversationEmailUpdatePreviewResponse.options[0],
            Dto.managementEmailHistoryDetailResponse.options[1].extend({
                reason: z.enum([
                    "context_not_found",
                    "conversation_not_found",
                    "update_not_found",
                    "preview_unavailable",
                ]),
            }),
        ],
    );
    static conversationEmailUpdatePreferencesRequest = z.discriminatedUnion(
        "mode",
        [
            z
                .object({
                    mode: z.literal("browse"),
                    search: z
                        .string()
                        .trim()
                        .min(1)
                        .max(
                            CONVERSATION_EMAIL_UPDATE_PREFERENCE_SEARCH_MAX_LENGTH,
                        )
                        .optional(),
                    cursor: zodConversationEmailUpdateCursor.optional(),
                    limit: z
                        .number()
                        .int()
                        .min(1)
                        .max(50)
                        .optional()
                        .default(20),
                })
                .strict(),
            z
                .object({
                    mode: z.literal("focus"),
                    focus: zodConversationEmailUpdatePreferenceFocus,
                })
                .strict(),
        ],
    );
    static conversationEmailUpdatePreferencesResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    globalPaused: z.boolean(),
                    groups: z.array(zodConversationEmailUpdatePreferenceGroup),
                    nextCursor: zodConversationEmailUpdateCursor.optional(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "verified_email_required",
                        "preferences_unavailable",
                    ]),
                })
                .strict(),
        ],
    );
    static conversationEmailUpdatePreferenceConversationsRequest = z
        .object({
            scope: z.discriminatedUnion("kind", [
                z
                    .object({
                        kind: z.literal("project"),
                        projectSlug: zodProjectSlug,
                    })
                    .strict(),
                z.object({ kind: z.literal("no_project") }).strict(),
            ]),
            search: z
                .string()
                .trim()
                .min(1)
                .max(CONVERSATION_EMAIL_UPDATE_PREFERENCE_SEARCH_MAX_LENGTH)
                .optional(),
            cursor: zodConversationEmailUpdateCursor,
        })
        .strict();
    static conversationEmailUpdatePreferenceConversationsResponse =
        z.discriminatedUnion("success", [
            z
                .object({
                    success: z.literal(true),
                    conversations: z.array(
                        zodConversationEmailUpdatePreferenceConversation,
                    ),
                    nextCursor: zodConversationEmailUpdateCursor.optional(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "verified_email_required",
                        "preferences_unavailable",
                    ]),
                })
                .strict(),
        ]);
    static conversationEmailUpdatePreferenceUpdateRequest =
        z.discriminatedUnion("operation", [
            z
                .object({
                    operation: z.literal("set_global_pause"),
                    paused: z.boolean(),
                })
                .strict(),
            z
                .object({
                    operation: z.literal("set_project_preference"),
                    projectSlug: zodProjectSlug,
                    enabled: z.boolean(),
                    source: z.discriminatedUnion("kind", [
                        z
                            .object({
                                kind: z.literal("onboarding"),
                                conversationSlugId: zodSlugId,
                            })
                            .strict(),
                        z.object({ kind: z.literal("menu") }).strict(),
                        z.object({ kind: z.literal("settings") }).strict(),
                    ]),
                })
                .strict(),
            z
                .object({
                    operation: z.literal("set_conversation_preference"),
                    conversationSlugId: zodSlugId,
                    enabled: z.boolean(),
                    source: z.enum(["onboarding", "menu", "settings"]),
                })
                .strict(),
        ]);
    static conversationEmailUpdatePreferenceUpdateResponse =
        z.discriminatedUnion("success", [
            z
                .object({
                    success: z.literal(true),
                    result: z.discriminatedUnion("operation", [
                        z
                            .object({
                                operation: z.literal("set_global_pause"),
                                globalPaused: z.boolean(),
                            })
                            .strict(),
                        z
                            .object({
                                operation: z.literal("set_project_preference"),
                                projectSlug: zodProjectSlug,
                                state: zodConversationEmailUpdatePreferenceChoice,
                                globalResumed: z.boolean(),
                            })
                            .strict(),
                        z
                            .object({
                                operation: z.literal(
                                    "set_conversation_preference",
                                ),
                                projectPreference: z
                                    .object({
                                        projectSlug: zodProjectSlug,
                                        state: zodConversationEmailUpdatePreferenceChoice,
                                    })
                                    .strict()
                                    .optional(),
                                globalResumed: z.boolean(),
                                conversationPreferences: z.array(
                                    z
                                        .object({
                                            conversationSlugId: zodSlugId,
                                            state: zodConversationEmailUpdatePreferenceChoice,
                                            resolvedEnabled: z.boolean(),
                                        })
                                        .strict(),
                                ),
                            })
                            .strict(),
                    ]),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "project_not_found",
                        "conversation_not_found",
                        "feature_not_available",
                        "verified_email_required",
                    ]),
                })
                .strict(),
        ]);
    static conversationOnboardingPreferenceSaveRequest = z.discriminatedUnion(
        "operation",
        [
            z
                .object({
                    operation: z.literal("set_project_preference"),
                    projectSlug: zodProjectSlug,
                    conversationSlugId: zodSlugId,
                    enabled: z.boolean(),
                })
                .strict(),
            z
                .object({
                    operation: z.literal("set_conversation_preference"),
                    conversationSlugId: zodSlugId,
                    enabled: z.boolean(),
                })
                .strict(),
        ],
    );
    static conversationOnboardingPreferenceSaveResponse = z.discriminatedUnion(
        "success",
        [
            Dto.conversationEmailUpdatePreferenceUpdateResponse.options[0].extend(
                {
                    participationStatus:
                        Dto.conversationParticipationStatusResponse,
                },
            ),
            Dto.conversationEmailUpdatePreferenceUpdateResponse.options[1],
        ],
    );
    static conversationEmailUpdateConfigurationRequest = z.discriminatedUnion(
        "target",
        [
            z
                .object({
                    target: z.literal("project"),
                    projectSlug: zodProjectSlug,
                })
                .strict(),
            z
                .object({
                    target: z.literal("conversation"),
                    conversationSlugId: zodSlugId,
                })
                .strict(),
        ],
    );
    private static emailConfigurationSuccess = z.strictObject({
        success: z.literal(true),
        configuration: zodConversationEmailUpdateConfiguration,
    });
    static conversationEmailUpdateConfigurationResponse = z.discriminatedUnion(
        "success",
        [
            Dto.emailConfigurationSuccess,
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "target_not_found",
                        "feature_not_available",
                    ]),
                })
                .strict(),
        ],
    );
    static conversationEmailUpdateConfigurationUpdateRequest =
        z.discriminatedUnion("target", [
            z
                .object({
                    target: z.literal("project"),
                    projectSlug: zodProjectSlug,
                    defaultEnabled: z.boolean(),
                })
                .strict(),
            z
                .object({
                    target: z.literal("conversation"),
                    conversationSlugId: zodSlugId,
                    setting: z.enum(["inherit", "enabled", "disabled"]),
                })
                .strict(),
        ]);
    static conversationEmailUpdateConfigurationUpdateResponse =
        z.discriminatedUnion("success", [
            Dto.emailConfigurationSuccess,
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "target_not_found",
                        "feature_not_available",
                        "missing_participant_contact_email",
                        "active_delivery_conflict",
                        "configuration_conflict",
                    ]),
                })
                .strict(),
        ]);
    static conversationEmailUpdateConversationSummaryRequest = z
        .object({
            conversationSlugId: zodSlugId,
        })
        .strict();
    static conversationEmailUpdateConversationSummaryResponse =
        z.discriminatedUnion("success", [
            z
                .object({
                    success: z.literal(true),
                    authoringAction: z.enum(["none", "compose", "history"]),
                    participantPreference: z
                        .object({
                            state: zodConversationEmailUpdatePreferenceState,
                            resolvedEnabled: z.boolean(),
                            onboardingAction:
                                Dto.conversationEmailUpdateOnboardingAction.optional(),
                        })
                        .strict()
                        .optional(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "conversation_not_found",
                        "feature_not_available",
                    ]),
                })
                .strict(),
        ]);
    static conversationEmailUpdateProjectSummaryRequest = z
        .object({
            projectSlug: zodProjectSlug,
        })
        .strict();
    static conversationEmailUpdateProjectSummaryResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    authoringAction: z.enum(["none", "compose", "history"]),
                    participantPreference: z
                        .object({
                            state: zodConversationEmailUpdatePreferenceState,
                            resolvedEnabled: z.boolean(),
                        })
                        .strict()
                        .optional(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "project_not_found",
                        "feature_not_available",
                    ]),
                })
                .strict(),
        ],
    );
    private static projectAddressTarget = z.strictObject({
        kind: z.literal("project"),
        projectAddress: projectAddressSchema,
    });
    private static projectVisit = Dto.projectAddressTarget.extend({
        projectIdentity: z.uuid().optional(),
    });
    private static conversationTarget = z.strictObject({
        kind: z.literal("activity"),
        conversationSlugId: zodSlugId.min(1),
    });
    static participantVisit = z.discriminatedUnion("kind", [
        Dto.projectVisit,
        Dto.conversationTarget,
    ]);
    static participantHistoryRequest = z.strictObject({
        before: z.number().int().positive().optional(),
        language: ZodSupportedDisplayLanguageCodes.optional(),
    });
    static guestHistoryRequest = z.strictObject({
        visits: z
            .array(
                z.discriminatedUnion("kind", [
                    Dto.conversationTarget.extend({
                        visitedAt: z.number().int().nonnegative(),
                    }),
                    Dto.projectVisit.extend({
                        visitedAt: z.number().int().nonnegative(),
                    }),
                ]),
            )
            .max(40),
        language: ZodSupportedDisplayLanguageCodes,
    });
    static participantHistoryResponse = z.strictObject({
        next: z.number().int().positive().optional(),
        visits: z.array(
            z.discriminatedUnion("kind", [
                z.strictObject({
                    kind: z.literal("project"),
                    projectAddress: projectAddressSchema,
                    invitationExpiresAt: z.number().int().positive().optional(),
                    title: z.string(),
                    conversationCount: z.number(),
                    participated: z.boolean(),
                    description: z.string().optional(),
                    organization: z.string().optional(),
                    visitedAt: z.number(),
                }),
                z.strictObject({
                    kind: z.literal("activity"),
                    conversationSlugId: zodSlugId,
                    title: z.string(),
                    conversationType: z.enum([
                        "polis",
                        "gathering",
                        "prioritizing",
                    ]),
                    closed: z.boolean(),
                    participated: z.boolean(),
                    method: z.enum(["pairwise", "bws", "qv"]).optional(),
                    projectAddress: projectAddressSchema.optional(),
                    invitationExpiresAt: z.number().int().positive().optional(),
                    projectTitle: z.string().optional(),
                    description: z.string().optional(),
                    visitedAt: z.number(),
                }),
            ]),
        ),
    });
    static emailSettingsTarget = z.union([
        z.discriminatedUnion("kind", [
            Dto.projectAddressTarget,
            Dto.conversationTarget,
        ]),
        z.strictObject({ kind: z.literal("account") }),
        z.strictObject({
            kind: z.literal("group"),
            projectKey: z.string().length(64),
        }),
    ]);
    static emailSettingsReadRequest = z.strictObject({
        target: Dto.emailSettingsTarget,
        search: z.string().trim().max(200),
        filter: z.enum(["all", "on", "off"]),
        language: ZodSupportedDisplayLanguageCodes,
        cursor: z.string().length(64).optional(),
    });
    static emailSettingsReadResponse = z.strictObject({
        paused: z.boolean(),
        verified: z.boolean(),
        next: z.string().optional(),
        items: z.array(
            z.strictObject({
                key: z.string(),
                title: z.string(),
                choice: z.enum(["on", "off", "inherit"]),
                enabled: z.boolean(),
                available: z.boolean(),
                projectTitle: z.string(),
                projectKey: z.string(),
                activity: z.boolean(),
            }),
        ),
    });
    static emailSettingsSaveRequest = z.strictObject({
        target: Dto.emailSettingsTarget,
        reference: z.uuid(),
        resume: z.boolean(),
        change: z.discriminatedUnion("kind", [
            z.strictObject({ kind: z.literal("global"), paused: z.boolean() }),
            z.strictObject({
                kind: z.literal("project"),
                key: z.string().length(64),
                value: z.enum(["on", "off", "unsubscribe"]),
            }),
            z.strictObject({
                kind: z.literal("activity"),
                key: z.string().length(64),
                value: z.enum(["on", "off", "inherit"]),
            }),
        ]),
    });
    static emailSettingsOutcomeRequest = z.strictObject({
        reference: z.uuid(),
    });
    static emailActionOutcomeRequest = z.strictObject({
        reference: z.uuid(),
        token: zodConversationEmailUpdateActionToken,
    });
    static emailConfirmation = z.strictObject({ confirmed: z.boolean() });
    static conversationEmailUpdateActionResolveRequest = z
        .object({ token: zodConversationEmailUpdateActionToken })
        .strict();
    static conversationEmailUpdateActionResolveResponse = z.union([
        z.discriminatedUnion("action", [
            z
                .object({
                    success: z.literal(true),
                    action: z.literal("unsubscribe_project"),
                    scope: z
                        .object({
                            kind: z.literal("project"),
                            projectSlug: zodProjectSlug,
                            title: z
                                .string()
                                .trim()
                                .min(1)
                                .max(MAX_LENGTH_TITLE),
                        })
                        .strict(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(true),
                    action: z.literal("unsubscribe_conversation"),
                    scope: z
                        .object({
                            kind: z.literal("no_project"),
                            conversations: z
                                .array(
                                    zodConversationEmailUpdateActionConversation,
                                )
                                .min(1),
                        })
                        .strict(),
                })
                .strict(),
            z
                .object({
                    success: z.literal(true),
                    action: z.literal("manage_preferences"),
                    scope: zodConversationEmailUpdateActionScope,
                })
                .strict(),
            z
                .object({
                    success: z.literal(true),
                    action: z.literal("report"),
                    subject: zodConversationEmailUpdateSubject,
                    scope: zodConversationEmailUpdateActionScope,
                })
                .strict(),
        ]),
        zodConversationEmailUpdateActionUnavailable,
    ]);
    static conversationEmailUpdateActionUnsubscribeRequest = z
        .object({
            token: zodConversationEmailUpdateActionToken,
            reference: z.uuid().optional(),
        })
        .strict();
    static conversationEmailUpdateActionUnsubscribeResponse =
        zodConversationEmailUpdateActionMutationResponse;
    static conversationEmailUpdateActionManageOptOutRequest = z
        .object({
            reference: z.uuid().optional(),
            token: zodConversationEmailUpdateActionToken,
            target: z.discriminatedUnion("kind", [
                z
                    .object({
                        kind: z.literal("project"),
                        projectSlug: zodProjectSlug,
                    })
                    .strict(),
                z
                    .object({
                        kind: z.literal("conversation"),
                        conversationSlugId: zodSlugId,
                    })
                    .strict(),
            ]),
        })
        .strict();
    static conversationEmailUpdateActionManageOptOutResponse =
        zodConversationEmailUpdateActionMutationResponse;
    static conversationEmailUpdateActionReportRequest = z
        .object({
            reference: z.uuid().optional(),
            token: zodConversationEmailUpdateActionToken,
            reason: z.enum(["spam", "abuse", "unrelated_content", "other"]),
            details: z.string().trim().min(1).max(2_000).optional(),
        })
        .strict();
    static conversationEmailUpdateActionReportResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    availableAction: z
                        .object({
                            action: z.literal("unsubscribe"),
                            token: zodConversationEmailUpdateActionToken,
                            scope: zodConversationEmailUpdateActionScope,
                        })
                        .strict()
                        .optional(),
                })
                .strict(),
            zodConversationEmailUpdateActionUnavailable,
        ],
    );
    static conversationEmailUpdateActionOneClickParams = z
        .object({ token: zodConversationEmailUpdateActionToken })
        .strict();
    static conversationEmailUpdateActionOneClickBody = z.literal(
        "List-Unsubscribe=One-Click",
    );
    static conversationEmailUpdateActionOneClickResponse =
        zodConversationEmailUpdateActionMutationResponse;
    static conversationEmailUpdateSnsSimulatorRequest = z
        .object({
            target: z.discriminatedUnion("kind", [
                z
                    .object({
                        kind: z.literal("test"),
                        testAttemptId: z.uuid(),
                    })
                    .strict(),
                z
                    .object({
                        kind: z.literal("delivery"),
                        deliveryAttemptId: z.uuid(),
                    })
                    .strict(),
            ]),
            event: z.discriminatedUnion("type", [
                z.object({ type: z.literal("send") }).strict(),
                z.object({ type: z.literal("delivery") }).strict(),
                z
                    .object({
                        type: z.literal("bounce"),
                        bounceType: z.enum(["Permanent", "Transient"]),
                    })
                    .strict(),
                z.object({ type: z.literal("complaint") }).strict(),
                z.object({ type: z.literal("delivery_delay") }).strict(),
                z.object({ type: z.literal("reject") }).strict(),
                z.object({ type: z.literal("rendering_failure") }).strict(),
            ]),
            idempotencyKey: z
                .string()
                .trim()
                .min(1)
                .max(100)
                .regex(/^[A-Za-z0-9_-]+$/)
                .optional(),
        })
        .strict();
    static conversationEmailUpdateSnsSimulatorResponse = z.discriminatedUnion(
        "success",
        [
            z
                .object({
                    success: z.literal(true),
                    result: z.enum(["stored", "duplicate"]),
                })
                .strict(),
            z
                .object({
                    success: z.literal(false),
                    reason: z.enum([
                        "attempt_not_found",
                        "provider_message_not_available",
                    ]),
                })
                .strict(),
        ],
    );

    static publishedActivitySaveOutcome = Dto.confirmPublishedMappingSetup;
    private static publishedActivitySaveBase =
        Dto.publishedActivitySaveOutcome.extend({
            participation: Dto.saveConversationParticipationSettings
                .omit({ conversationSlugId: true })
                .optional(),
            survey: Dto.savePublishedActivitySurvey
                .omit({ conversationSlugId: true, saveId: true })
                .optional(),
        });
    private static publishedVisibilityChange =
        Dto.saveCommunityResultsVisibilityRequest
            .omit({ conversationSlugId: true })
            .optional();
    private static publishedContentChange = Dto.savePublishedQvContent
        .omit({ conversationSlugId: true })
        .optional();

    static savePublishedActivity = z
        .discriminatedUnion("method", [
            Dto.publishedActivitySaveBase.extend({
                method: z.literal("polis"),
                setup: z
                    .strictObject(Dto.savePublishedMappingSetup.shape)
                    .omit({ conversationSlugId: true, saveId: true })
                    .extend({
                        visibility: Dto.publishedVisibilityChange,
                        resultPreference: Dto.savePublishedMappingResultPreference
                            .omit({ conversationSlugId: true })
                            .optional(),
                    })
                    .refine(
                        ({ newSeedOpinionList, seedOpinionChanges, ...changes }) =>
                            (newSeedOpinionList?.length ?? 0) > 0 ||
                            (seedOpinionChanges?.length ?? 0) > 0 ||
                            hasDefinedChange(changes),
                    )
                    .optional(),
            }),
            Dto.publishedActivitySaveBase.extend({
                method: z.literal("comparisons"),
                setup: z
                    .strictObject({
                        content: Dto.publishedContentChange,
                        changes: z
                            .array(Dto.savePublishedComparisonSetup.shape.change)
                            .min(1)
                            .max(2 * MAX_SEED_OPINIONS_PER_SUBMISSION + 1)
                            .optional(),
                        visibility: Dto.publishedVisibilityChange,
                    })
                    .refine(hasDefinedChange)
                    .optional(),
            }),
            Dto.publishedActivitySaveBase.extend({
                method: z.literal("gathering"),
                setup: z
                    .strictObject({
                        content: Dto.publishedContentChange,
                        seeds: z
                            .array(
                                Dto.saveManagedGatheringSeed.omit({
                                    conversationSlugId: true,
                                }),
                            )
                            .min(1)
                            .max(2 * MAX_SEED_OPINIONS_PER_SUBMISSION)
                            .optional(),
                        admission: Dto.gatheringSettingsRequest
                            .omit({ conversationSlugId: true })
                            .extend({ expected: z.boolean() })
                            .optional(),
                        visibility: Dto.publishedVisibilityChange,
                    })
                    .refine(hasDefinedChange)
                    .optional(),
            }),
            Dto.publishedActivitySaveBase.extend({
                method: z.literal("qv"),
                setup: z
                    .strictObject({
                        content: Dto.publishedContentChange,
                        itemSet: Dto.savePublishedQvItems
                            .omit({ conversationSlugId: true })
                            .optional(),
                        visibility: Dto.saveQvResultsVisibilityRequest
                            .omit({ conversationSlugId: true })
                            .optional(),
                    })
                    .refine(hasDefinedChange)
                    .optional(),
                survey: Dto.savePublishedQvSurvey
                    .omit({ conversationSlugId: true })
                    .optional(),
            }),
        ])
        .refine(({ setup, participation, survey }) =>
            hasDefinedChange({ setup, participation, survey }),
        );
}

export type CreateNewConversationRequest = z.infer<
    typeof Dto.createNewConversationRequest
>;
export type CreateNewConversationResponse = z.infer<
    typeof Dto.createNewConversationResponse
>;
export type GenerateSeedSuggestionsRequest = z.infer<
    typeof Dto.generateSeedSuggestionsRequest
>;
export type GenerateSeedSuggestionsResponse = z.infer<
    typeof Dto.generateSeedSuggestionsResponse
>;
export type RecordSeedSuggestionUseRequest = z.infer<
    typeof Dto.recordSeedSuggestionUseRequest
>;
export type ImportConversationResponse = z.infer<
    typeof Dto.importConversationResponse
>;
export type ImportCsvConversationResponse = z.infer<
    typeof Dto.importCsvConversationResponse
>;
export type GetConversationResponse = z.infer<
    typeof Dto.getConversationResponse
>;
export type GetConversationForEditResponse = z.infer<
    typeof Dto.getConversationForEditResponse
>;
export type UpdateConversationRequest = z.infer<
    typeof Dto.updateConversationRequest
>;
export type UpdateConversationResponse = z.infer<
    typeof Dto.updateConversationResponse
>;
export type SeedOpinionValidationFailure = z.infer<
    typeof Dto.seedOpinionValidationFailure
>;
export type CheckPremiumFeatureAccessRequest = z.infer<
    typeof Dto.checkPremiumFeatureAccessRequest
>;
export type CheckPremiumFeatureAccessResponse = z.infer<
    typeof Dto.checkPremiumFeatureAccessResponse
>;
export type ConversationContentFetchRequest = z.infer<
    typeof Dto.conversationContentFetchRequest
>;
export type ConversationContentFetchResponse = z.infer<
    typeof Dto.conversationContentFetchResponse
>;
export type CreateCommentResponse = z.infer<typeof Dto.createOpinionResponse>;
export type CreateOpinionRequest = z.infer<typeof Dto.createOpinionRequest>;
export type FetchUserVotesForPostSlugIdsResponse = z.infer<
    typeof Dto.getUserVotesByConversationsResponse
>;
export type FetchOpinionPageResponse = z.infer<
    typeof Dto.fetchOpinionPageResponse
>;
export type OpinionPageCursor = z.infer<typeof Dto.opinionPageCursor>;
export type FetchNextUnansweredOpinionResponse = z.infer<
    typeof Dto.fetchNextUnansweredOpinionResponse
>;
export type FetchCommentStatsResponse = z.infer<
    typeof Dto.fetchCommentStatsResponse
>;
export type FetchFeedResponse = z.infer<typeof Dto.fetchFeedResponse>;
export type FetchFeedRequest = z.infer<typeof Dto.fetchFeedRequest>;
export type FetchFeedHeadResponse = z.infer<typeof Dto.fetchFeedHeadResponse>;
export type GetUserProfileResponse = z.infer<typeof Dto.getUserProfileResponse>;
export type LinkType = z.infer<typeof Dto.generateVerificationLink200>;
export type GenerateVerificationLink200 = z.infer<
    typeof Dto.generateVerificationLink200
>;
export type VerifyUserStatusAndAuthenticate200 = z.infer<
    typeof Dto.verifyUserStatusAndAuthenticate200
>;
export type OpinionListFilter = z.infer<typeof zodOpinionListFilter>;
export type OpinionTarget = z.infer<typeof Dto.opinionTarget>;
export type GetOpinionBySlugIdListResponse = z.infer<
    typeof Dto.getOpinionBySlugIdListResponse
>;
export type FetchNotificationsResponse = z.infer<
    typeof Dto.fetchNotificationsResponse
>;
export type GetOrganizationsByUsernameResponse = z.infer<
    typeof Dto.getOrganizationsByUsernameResponse
>;
export type GetAllOrganizationsResponse = z.infer<
    typeof Dto.getAllOrganizationsResponse
>;
export type AdminOrganizationOption = z.infer<
    typeof zodAdminOrganizationOption
>;
export type GetOrganizationOptionsResponse = z.infer<
    typeof Dto.getOrganizationOptionsResponse
>;
export type GetOrganizationDetailsRequest = z.infer<
    typeof Dto.getOrganizationDetailsRequest
>;
export type GetOrganizationDetailsResponse = z.infer<
    typeof Dto.getOrganizationDetailsResponse
>;
export type AdminNoProjectEmailUpdatesConfiguration = z.infer<
    typeof zodAdminNoProjectEmailUpdatesConfiguration
>;
export type GetAdminNoProjectEmailUpdatesResponse = z.infer<
    typeof Dto.getAdminNoProjectEmailUpdatesResponse
>;
export type UpdateAdminNoProjectEmailUpdatesRequest = z.infer<
    typeof Dto.updateAdminNoProjectEmailUpdatesRequest
>;
export type UpdateAdminNoProjectEmailUpdatesResponse = z.infer<
    typeof Dto.updateAdminNoProjectEmailUpdatesResponse
>;
export type OrganizationMember = z.infer<typeof Dto.organizationMember>;
export type GetOrganizationMembersResponse = z.infer<
    typeof Dto.getOrganizationMembersResponse
>;
export type AdminOrganizationProperties = z.infer<typeof zodAdminOrganization>;
export type CreateOrganizationRequest = z.infer<
    typeof Dto.createOrganizationRequest
>;
export type PremiumFeatureEntitlementItem = z.infer<
    typeof Dto.premiumFeatureEntitlementItem
>;
export type ListPremiumFeatureEntitlementsResponse = z.infer<
    typeof Dto.listPremiumFeatureEntitlementsResponse
>;
export type CreatePremiumFeatureEntitlementRequest = z.infer<
    typeof Dto.createPremiumFeatureEntitlementRequest
>;
export type UpdatePremiumFeatureEntitlementRequest = z.infer<
    typeof Dto.updatePremiumFeatureEntitlementRequest
>;
export type RevokePremiumFeatureEntitlementRequest = z.infer<
    typeof Dto.revokePremiumFeatureEntitlementRequest
>;
export type CreateProjectAttributionRequest = z.infer<
    typeof Dto.createProjectAttributionRequest
>;
export type CreateProjectContactRequest = z.infer<
    typeof Dto.createProjectContactRequest
>;
export type CreateProjectRequest = z.infer<typeof Dto.createProjectRequest>;
export type SetProjectDirectoryVisibilityRequest = z.infer<
    typeof Dto.setProjectDirectoryVisibilityRequest
>;
export type SetProjectDirectoryVisibilityResponse = z.infer<
    typeof Dto.setProjectDirectoryVisibilityResponse
>;
export type SaveProjectSurveyRequest = z.infer<
    typeof Dto.saveProjectSurveyRequest
>;
export type ProjectSurveyAuthoringResponse = z.infer<
    typeof Dto.projectSurveyAuthoringResponse
>;
export type CreateProjectResponse = z.infer<typeof Dto.createProjectResponse>;
export type AdminProject = z.infer<typeof zodAdminProject>;
export type AdminProjectOption = z.infer<typeof zodAdminProjectOption>;
export type ProjectDocumentLocalization = z.infer<
    typeof zodProjectDocumentLocalization
>;
export type ProjectDocumentUploadMetadata = z.infer<
    typeof Dto.projectDocumentUploadMetadata
>;
export type AdminProjectDocument = z.infer<typeof zodAdminProjectDocument>;
export type UploadProjectDocumentResponse = z.infer<
    typeof Dto.uploadProjectDocumentResponse
>;
export type ListProjectDocumentsRequest = z.infer<
    typeof Dto.listProjectDocumentsRequest
>;
export type ListProjectDocumentsResponse = z.infer<
    typeof Dto.listProjectDocumentsResponse
>;
export type DeleteProjectDocumentRequest = z.infer<
    typeof Dto.deleteProjectDocumentRequest
>;
export type AccessProjectDocumentRequest = z.infer<
    typeof Dto.accessProjectDocumentRequest
>;
export type AccessProjectDocumentResponse = z.infer<
    typeof Dto.accessProjectDocumentResponse
>;
export type GetAllProjectsResponse = z.infer<typeof Dto.getAllProjectsResponse>;
export type GetProjectOptionsResponse = z.infer<
    typeof Dto.getProjectOptionsResponse
>;
export type ConversationCreateProjectOption = z.infer<
    typeof Dto.conversationCreateProjectOption
>;
export type GetConversationCreateProjectOptionsResponse = z.infer<
    typeof Dto.getConversationCreateProjectOptionsResponse
>;
export type ConversationLanguageSettingsSource = z.infer<
    typeof zodConversationLanguageSettingsSource
>;
export type GetProjectDetailsRequest = z.infer<
    typeof Dto.getProjectDetailsRequest
>;
export type GetProjectDetailsResponse = z.infer<
    typeof Dto.getProjectDetailsResponse
>;
export type UpdateOrganizationLocalizationRequest = z.infer<
    typeof Dto.updateOrganizationLocalizationRequest
>;
export type UpdateOrganizationLocalizationResponse = z.infer<
    typeof Dto.updateOrganizationLocalizationResponse
>;
export type UpdateOrganizationSlugRequest = z.infer<
    typeof Dto.updateOrganizationSlugRequest
>;
export type UpdateOrganizationSlugResponse = z.infer<
    typeof Dto.updateOrganizationSlugResponse
>;
export type UpdateProjectLanguageSettingsRequest = z.infer<
    typeof Dto.updateProjectLanguageSettingsRequest
>;
export type UpdateProjectLanguageSettingsResponse = z.infer<
    typeof Dto.updateProjectLanguageSettingsResponse
>;
export type UpdateProjectLanguageSettingsFailureReason = z.infer<
    typeof zodUpdateProjectLanguageSettingsFailureReason
>;
export type UpdateProjectSlugRequest = z.infer<
    typeof Dto.updateProjectSlugRequest
>;
export type UpdateProjectSlugResponse = z.infer<
    typeof Dto.updateProjectSlugResponse
>;
export type DeleteProjectRequest = z.infer<typeof Dto.deleteProjectRequest>;
export type UpdateProjectRequest = z.infer<typeof Dto.updateProjectRequest>;
export type UpdateProjectResponse = z.infer<typeof Dto.updateProjectResponse>;
export type UpdateProjectExternalOrganizationLocalizationRequest = z.infer<
    typeof Dto.updateProjectExternalOrganizationLocalizationRequest
>;
export type UpdateProjectExternalOrganizationLocalizationResponse = z.infer<
    typeof Dto.updateProjectExternalOrganizationLocalizationResponse
>;
export type ProjectPageActivityCursor = z.infer<
    typeof zodProjectPageActivityCursor
>;
export type ProjectPageActivity = z.infer<typeof zodProjectPageActivity>;
export type ParticipantProjectCursor = z.infer<typeof participantProjectCursor>;
export type ParticipantProjectConversationCard = z.infer<
    typeof participantConversationCard
>;
export type FetchParticipantProjectRequest = z.infer<
    typeof Dto.fetchParticipantProjectRequest
>;
export type FetchParticipantProjectResponse = z.infer<
    typeof Dto.fetchParticipantProjectResponse
>;
export type FetchParticipantProjectDocumentsRequest = z.infer<
    typeof Dto.fetchParticipantProjectDocumentsRequest
>;
export type FetchParticipantProjectDocumentsResponse = z.infer<
    typeof Dto.fetchParticipantProjectDocumentsResponse
>;
export type FetchParticipantProjectConversationsRequest = z.infer<
    typeof Dto.fetchParticipantProjectConversationsRequest
>;
export type FetchParticipantProjectConversationsResponse = z.infer<
    typeof Dto.fetchParticipantProjectConversationsResponse
>;
export type ProjectPageAttribution = z.infer<typeof zodProjectPageAttribution>;
export type ProjectPageContact = z.infer<typeof zodProjectPageContact>;
export type ProjectPageDocument = z.infer<typeof zodProjectPageDocument>;
export type ProjectDocumentVersion =
    | z.infer<typeof zodProjectDocumentParticipantVersion>
    | z.infer<typeof zodProjectDocumentOwnerVersion>;
export type ProjectPageProject = z.infer<typeof zodProjectPageProject>;
export type ProjectPageLanguageOption = z.infer<
    typeof zodProjectPageLanguageOption
>;
export type FetchProjectPageRequest = z.infer<
    typeof Dto.fetchProjectPageRequest
>;
export type FetchProjectPageResponse = z.infer<
    typeof Dto.fetchProjectPageResponse
>;
export type FetchProjectPageActivitiesRequest = z.infer<
    typeof Dto.fetchProjectPageActivitiesRequest
>;
export type FetchProjectPageActivitiesResponse = z.infer<
    typeof Dto.fetchProjectPageActivitiesResponse
>;
export type ProjectContentFetchRequest = z.infer<
    typeof Dto.projectContentFetchRequest
>;
export type ProjectContentFetchResponse = z.infer<
    typeof Dto.projectContentFetchResponse
>;
export type FetchProjectConversationPageRequest = z.infer<
    typeof Dto.fetchProjectConversationPageRequest
>;
export type FetchProjectConversationPageResponse = z.infer<
    typeof Dto.fetchProjectConversationPageResponse
>;
export type CreateProjectFailureReason = z.infer<
    typeof zodCreateProjectFailureReason
>;
export type GetLanguagePreferencesRequest = z.infer<
    typeof Dto.getLanguagePreferencesRequest
>;
export type GetLanguagePreferencesResponse = z.infer<
    typeof Dto.getLanguagePreferencesResponse
>;
export type UpdateLanguagePreferencesRequest = z.infer<
    typeof Dto.updateLanguagePreferencesRequest
>;
export type AnalysisFrameKey = z.infer<typeof Dto.analysisFrameKey>;
export type AnalysisFrameManifest = z.infer<typeof Dto.analysisFrameManifest>;
export type SetClosedAnalysisInputModeRequest = z.infer<
    typeof Dto.setClosedAnalysisInputModeRequest
>;
export type SetClosedAnalysisInputModeResponse = z.infer<
    typeof Dto.setClosedAnalysisInputModeResponse
>;
export type ClosedAnalysisInputMode = z.infer<
    typeof Dto.closedAnalysisInputMode
>;
export type ClosedAnalysisSelection = z.infer<
    typeof Dto.closedAnalysisSelection
>;
export type AnalysisFrameGroups = z.infer<typeof Dto.analysisFrameGroups>;
export type AnalysisFrameContent = z.infer<typeof Dto.analysisFrameContent>;
export type AnalysisFrameGroupLabels = z.infer<
    typeof Dto.analysisFrameGroupLabels
>;
export type AnalysisFrameOpinionListKind = z.infer<
    typeof Dto.analysisFrameOpinionListKind
>;
export type AnalysisFrameOpinionList = z.infer<
    typeof Dto.analysisFrameOpinionList
>;
export type GroupDescriptionDisplay = z.infer<
    typeof Dto.groupDescriptionDisplay
>;
export type AnalysisViewOptionCandidate = z.infer<
    typeof zodAnalysisViewOptionCandidate
>;
export type AnalysisViewOption = z.infer<typeof Dto.analysisViewOption>;
export type AnalysisViewState = z.infer<typeof Dto.analysisViewState>;
export type AnalysisConversationViewSnapshot = z.infer<
    typeof Dto.analysisConversationViewSnapshot
>;
export type AnalysisCheckpoint = z.infer<typeof Dto.analysisCheckpoint>;
export type FetchAnalysisCheckpointsResponse = z.infer<
    typeof Dto.fetchAnalysisCheckpointsResponse
>;
export type CastVoteResponse = z.infer<typeof Dto.castVoteResponse>;
export type ConversationOnboardingStep = z.infer<
    typeof Dto.conversationOnboardingStep
>;
export type ConversationOnboardingPreferenceSaveRequest = z.infer<
    typeof Dto.conversationOnboardingPreferenceSaveRequest
>;
export type ConversationOnboardingPreferenceSaveResponse = z.infer<
    typeof Dto.conversationOnboardingPreferenceSaveResponse
>;
export type ConversationEmailUpdateOnboardingAction = z.infer<
    typeof Dto.conversationEmailUpdateOnboardingAction
>;
export type ConversationParticipationRejection = z.infer<
    typeof Dto.conversationParticipationRejection
>;
export type ConversationParticipationStatus = z.infer<
    typeof Dto.conversationParticipationStatusResponse
>;
export type CloseConversationResponse = z.infer<
    typeof Dto.closeConversationResponse
>;
export type OpenConversationResponse = z.infer<
    typeof Dto.openConversationResponse
>;
export type ValidateCsvResponse = z.infer<typeof Dto.validateCsvResponse>;
export type GetActiveImportResponse = z.infer<
    typeof Dto.getActiveImportResponse
>;
export type GetExportReadinessResponse = z.infer<
    typeof Dto.getExportReadinessResponse
>;
export type GetConversationImportStatusResponse = z.infer<
    typeof Dto.getConversationImportStatusResponse
>;
export type RequestConversationExportRequest = z.infer<
    typeof Dto.requestConversationExportRequest
>;
export type RequestConversationExportResponse = z.infer<
    typeof Dto.requestConversationExportResponse
>;
export type GetConversationExportStatusResponse = z.infer<
    typeof Dto.getConversationExportStatusResponse
>;
export type SurveyFormFetchResponse = z.infer<
    typeof Dto.surveyFormFetchResponse
>;
export type SurveyStatusCheckResponse = z.infer<
    typeof Dto.surveyStatusCheckResponse
>;
export type SurveyAnswerSaveRequest = z.infer<
    typeof Dto.surveyAnswerSaveRequest
>;
export type SurveyFormSnapshot = z.infer<typeof Dto.surveyFormSnapshot>;
export type SurveyAnswerRecovery = z.infer<typeof Dto.surveyAnswerRecovery>;
export type SurveyAnswerSaveResponse = z.infer<
    typeof Dto.surveyAnswerSaveResponse
>;
export type SurveyResponseWithdrawRequest = z.infer<
    typeof Dto.surveyResponseWithdrawRequest
>;
export type SurveyResponseWithdrawResponse = z.infer<
    typeof Dto.surveyResponseWithdrawResponse
>;
export type SurveyResultsAggregatedRequest = z.infer<
    typeof Dto.surveyResultsAggregatedRequest
>;
export type SurveyResultsAggregatedResponse = z.infer<
    typeof Dto.surveyResultsAggregatedResponse
>;
export type SurveyCompletionCountsResponse = z.infer<
    typeof Dto.surveyCompletionCountsResponse
>;
export type SurveyConfigUpdateResponse = z.infer<
    typeof Dto.surveyConfigUpdateResponse
>;
export type SurveyConfigDeleteResponse = z.infer<
    typeof Dto.surveyConfigDeleteResponse
>;
export type GetConversationExportHistoryResponse = z.infer<
    typeof Dto.getConversationExportHistoryResponse
>;
export type ComparisonSaveRequest = z.infer<typeof Dto.comparisonSaveRequest>;
export type ComparisonLoadResponse = z.infer<typeof Dto.comparisonLoadResponse>;
export type ComparisonResultItem = z.infer<typeof Dto.comparisonResultItem>;
export type ComparisonResultsResponse = z.infer<
    typeof Dto.comparisonResultsResponse
>;
export type RankingStatsCheckpointsResponse = z.infer<
    typeof Dto.rankingStatsCheckpointsResponse
>;
export type RankingStatsCheckpointReason = z.infer<
    typeof Dto.rankingStatsCheckpointReason
>;
export type ComparisonSaveResponse = z.infer<typeof Dto.comparisonSaveResponse>;
export type PrioritizationItem = z.infer<typeof Dto.prioritizationItem>;
export type PrioritizationItemsFetchResponse = z.infer<
    typeof Dto.prioritizationItemsFetchResponse
>;
export type ComparisonSyncResponse = z.infer<typeof Dto.comparisonSyncResponse>;
export type ConversationEmailUpdateWorkspaceRequest = z.infer<
    typeof Dto.conversationEmailUpdateWorkspaceRequest
>;
export type ConversationEmailUpdatePrepareDraftRequest = z.infer<
    typeof Dto.conversationEmailUpdatePrepareDraftRequest
>;
export type ConversationEmailUpdatePrepareDraftResponse = z.infer<
    typeof Dto.conversationEmailUpdatePrepareDraftResponse
>;
export type ConversationEmailUpdateCancelDraftRequest = z.infer<
    typeof Dto.conversationEmailUpdateCancelDraftRequest
>;
export type ConversationEmailUpdateCancelDraftResponse = z.infer<
    typeof Dto.conversationEmailUpdateCancelDraftResponse
>;
export type ConversationEmailUpdatePreviewRequest = z.infer<
    typeof Dto.conversationEmailUpdatePreviewRequest
>;
export type ConversationEmailUpdatePreviewResponse = z.infer<
    typeof Dto.conversationEmailUpdatePreviewResponse
>;
export type ConversationEmailUpdateDevPreviewRequest = z.infer<
    typeof Dto.conversationEmailUpdateDevPreviewRequest
>;
export type ConversationEmailUpdateDevComparisonRequest = z.infer<
    typeof Dto.conversationEmailUpdateDevComparisonRequest
>;
export type ConversationEmailUpdateDevComparisonResponse = z.infer<
    typeof Dto.conversationEmailUpdateDevComparisonResponse
>;
export type ConversationEmailUpdateWorkspaceResponse = z.infer<
    typeof Dto.conversationEmailUpdateWorkspaceResponse
>;
export type ConversationEmailUpdateHistoryListRequest = z.infer<
    typeof Dto.conversationEmailUpdateHistoryListRequest
>;
export type ConversationEmailUpdateHistoryListRequestInput = z.input<
    typeof Dto.conversationEmailUpdateHistoryListRequest
>;
export type ConversationEmailUpdateHistoryListResponse = z.infer<
    typeof Dto.conversationEmailUpdateHistoryListResponse
>;
export type ConversationEmailUpdateHistoryDetailRequest = z.infer<
    typeof Dto.conversationEmailUpdateHistoryDetailRequest
>;
export type ConversationEmailUpdateHistoryDetailResponse = z.infer<
    typeof Dto.conversationEmailUpdateHistoryDetailResponse
>;
export type ConversationEmailUpdateAudienceEstimateRequest = z.infer<
    typeof Dto.conversationEmailUpdateAudienceEstimateRequest
>;
export type ConversationEmailUpdateAudienceEstimateResponse = z.infer<
    typeof Dto.conversationEmailUpdateAudienceEstimateResponse
>;
export type ConversationEmailUpdateSendTestRequest = z.infer<
    typeof Dto.conversationEmailUpdateSendTestRequest
>;
export type ConversationEmailUpdateSendTestResponse = z.infer<
    typeof Dto.conversationEmailUpdateSendTestResponse
>;
export type ConversationEmailUpdateTestStatusRequest = z.infer<
    typeof Dto.conversationEmailUpdateTestStatusRequest
>;
export type ConversationEmailUpdateTestStatusResponse = z.infer<
    typeof Dto.conversationEmailUpdateTestStatusResponse
>;
export type ConversationEmailUpdateSendRequest = z.infer<
    typeof Dto.conversationEmailUpdateSendRequest
>;
export type ConversationEmailUpdateSendResponse = z.infer<
    typeof Dto.conversationEmailUpdateSendResponse
>;
export type ConversationEmailUpdatePreferencesRequest = z.infer<
    typeof Dto.conversationEmailUpdatePreferencesRequest
>;
export type ConversationEmailUpdatePreferencesRequestInput = z.input<
    typeof Dto.conversationEmailUpdatePreferencesRequest
>;
export type ConversationEmailUpdatePreferenceFocus = z.infer<
    typeof zodConversationEmailUpdatePreferenceFocus
>;
export type ConversationEmailUpdatePreferencesResponse = z.infer<
    typeof Dto.conversationEmailUpdatePreferencesResponse
>;
export type ConversationEmailUpdatePreferenceConversationsRequest = z.infer<
    typeof Dto.conversationEmailUpdatePreferenceConversationsRequest
>;
export type ConversationEmailUpdatePreferenceConversationsResponse = z.infer<
    typeof Dto.conversationEmailUpdatePreferenceConversationsResponse
>;
export type ConversationEmailUpdatePreferenceUpdateRequest = z.infer<
    typeof Dto.conversationEmailUpdatePreferenceUpdateRequest
>;
export type ConversationEmailUpdatePreferenceUpdateResponse = z.infer<
    typeof Dto.conversationEmailUpdatePreferenceUpdateResponse
>;
export type ConversationEmailUpdateConfigurationRequest = z.infer<
    typeof Dto.conversationEmailUpdateConfigurationRequest
>;
export type ConversationEmailUpdateConfigurationResponse = z.infer<
    typeof Dto.conversationEmailUpdateConfigurationResponse
>;
export type ConversationEmailUpdateConfigurationUpdateRequest = z.infer<
    typeof Dto.conversationEmailUpdateConfigurationUpdateRequest
>;
export type ConversationEmailUpdateConfigurationUpdateResponse = z.infer<
    typeof Dto.conversationEmailUpdateConfigurationUpdateResponse
>;
export type ConversationEmailUpdateConversationSummaryRequest = z.infer<
    typeof Dto.conversationEmailUpdateConversationSummaryRequest
>;
export type ConversationEmailUpdateConversationSummaryResponse = z.infer<
    typeof Dto.conversationEmailUpdateConversationSummaryResponse
>;
export type ConversationEmailUpdateProjectSummaryRequest = z.infer<
    typeof Dto.conversationEmailUpdateProjectSummaryRequest
>;
export type ConversationEmailUpdateProjectSummaryResponse = z.infer<
    typeof Dto.conversationEmailUpdateProjectSummaryResponse
>;
export type ConversationEmailUpdateSnsSimulatorRequest = z.infer<
    typeof Dto.conversationEmailUpdateSnsSimulatorRequest
>;
export type ConversationEmailUpdateSnsSimulatorResponse = z.infer<
    typeof Dto.conversationEmailUpdateSnsSimulatorResponse
>;
export type ConversationEmailUpdateHistoryRecord = z.infer<
    typeof zodConversationEmailUpdateHistoryRecord
>;
export type ConversationEmailUpdateHistorySummary = z.infer<
    typeof zodConversationEmailUpdateHistorySummary
>;
export type ConversationEmailUpdateScope = z.infer<
    typeof zodConversationEmailUpdateScope
>;
export type ConversationEmailUpdateSelection = z.infer<
    typeof zodConversationEmailUpdateSelection
>;
export type ConversationEmailUpdatePreferenceGroup = z.infer<
    typeof zodConversationEmailUpdatePreferenceGroup
>;
export type ConversationEmailUpdatePreferenceAvatar = z.infer<
    typeof zodConversationEmailUpdatePreferenceAvatar
>;
export type ConversationEmailUpdateActionResolveRequest = z.infer<
    typeof Dto.conversationEmailUpdateActionResolveRequest
>;
export type ConversationEmailUpdateActionResolveResponse = z.infer<
    typeof Dto.conversationEmailUpdateActionResolveResponse
>;
export type ConversationEmailUpdateActionUnsubscribeRequest = z.infer<
    typeof Dto.conversationEmailUpdateActionUnsubscribeRequest
>;
export type ConversationEmailUpdateActionUnsubscribeResponse = z.infer<
    typeof Dto.conversationEmailUpdateActionUnsubscribeResponse
>;
export type ConversationEmailUpdateActionManageOptOutRequest = z.infer<
    typeof Dto.conversationEmailUpdateActionManageOptOutRequest
>;
export type ConversationEmailUpdateActionManageOptOutResponse = z.infer<
    typeof Dto.conversationEmailUpdateActionManageOptOutResponse
>;
export type ConversationEmailUpdateActionReportRequest = z.infer<
    typeof Dto.conversationEmailUpdateActionReportRequest
>;
export type ConversationEmailUpdateActionReportResponse = z.infer<
    typeof Dto.conversationEmailUpdateActionReportResponse
>;

// Export SSE types
export * from "./sse.js";
