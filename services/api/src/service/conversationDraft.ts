import { httpErrors } from "@fastify/sensible";
import { isSingleChoice } from "@/shared/surveyChoice.js";
import {
    and,
    desc,
    eq,
    exists,
    getColumns,
    inArray,
    isNotNull,
    isNull,
    lt,
    or,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    activitySaveReceiptTable as receipt,
    conversationDraftTable as draftTable,
    gatheringToPolisGenerationTable as jobs,
    conversationContentTable,
    conversationTable,
    gatheringConfigTable,
    projectTable,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import {
    activeDraft,
    publishedSource,
    createRoles,
    draftSourceManagementRoles,
    eligibleOwners,
    canAccessProject,
    projectManagementMembership,
    managedLinkedSource,
} from "./draftManagementAccess.js";
import { Dto } from "@/shared/types/dto.js";
import { readConversationSettingsDefaults } from "./conversationSettingsDefaults.js";
import { eligibleGatheringResponseVersions } from "./gatheringEligibility.js";
import { readPracticeProject, type PracticePresentationOptions } from "./practiceProject.js";
import { duplicateConversationTitle } from "@/shared/duplicateConversationTitle.js";
import { toUnionUndefined } from "@/shared/shared.js";
import { DEFAULT_QV_CONFIG } from "@/shared/utils/qv.js";
import {
    checkDraftDocument,
    editMappingDraftDocument,
    linkedDraftContent,
    parseDraftPublication,
    prepareDraftContent,
    readDraftCommunityResultsVisibility,
    readDraftContent,
    readMappingDraftSeeds,
    retainMappingDraftSeedIds,
    applyDraftSeedItemChanges,
    prioritizingDraftSeedItems,
    splitDraftDocument,
    type DraftContent,
    type DraftLinkedConversation,
    type StoredLinkedPrioritizingItem,
} from "./conversationDraftContent.js";
import {
    resolveCurrentVersionPins,
    resolveDraftLinkedConversation,
} from "./draftLinkedConversation.js";
import type { DraftPublicationSource } from "./post.js";
import {
    applyMappingSuggestionReviews,
    prepareMappingSuggestionReviews,
} from "./draftMappingSuggestions.js";
import {
    applyLinkedPrioritizingItemEdits,
    linkedItemOriginKind,
    linkedPrioritizingItemForEdit,
    prepareLinkedPrioritizingItemEdits,
    removeLinkedPrioritizingItems,
} from "./draftLinkedPrioritizingItems.js";
import type { createConversationWriteService } from "./conversationWrite.js";
import { gatheringSourceVisibility } from "./communityResultsVisibility.js";
import {
    activeGeneration,
    generationColumnsFor,
    generationSummary,
    retryableGeneration,
    type GenerationRow,
    enqueueGatheringToPolisGeneration,
    retireGatheringToPolisGeneration,
    retryFailedGatheringToPolisGeneration,
    type GatheringToPolisGenerationConfig,
} from "./gatheringToPolisGeneration.js";
import {
    getProjectLanguageSettings,
    lockConversationCreateTarget,
} from "./projectAccess.js";
import type { InheritableProjectLanguageSettingsInput } from "./translationLanguageSetting.js";
import { readGatheringFormat } from "./gatheringAccess.js";
import { gatheringSelectionIsCurrent } from "./gatheringEligibility.js";
import { normalizeUserRichTextHtml } from "@/shared/richTextHtml.js";
import { readLinkedMappingOpinions } from "./linkedMappingOpinions.js";
import { listWorkshopSources, readGatheringSourcePage, readWorkshopMappingCatalogue, readWorkshopSourcePage } from "./linkedSourcePicker.js";
import {
    readDraftForDuplicate,
    readSettingsForDuplicate,
} from "./duplicateConversation.js";
import { getConversationMultilingualSetting } from "./conversationMultilingual.js";
import {
    getManualMultilingualSettingsFromEffectiveTargets,
    sourceLanguageToDisplayLanguage,
} from "./translationLanguageSetting.js";

type DraftRow = typeof draftTable.$inferSelect;
type DraftMutation = z.infer<typeof Dto.mutateConversationDraftRequest>;
type MappingPracticePreview = Extract<
    z.infer<typeof Dto.mappingDraftPreviewResponse>,
    { kind: "draft" }
>;
type GatheringDraftEditor = z.infer<typeof Dto.gatheringDraftEditor>;
type QvDraftContent = Extract<DraftContent, { prioritizationType: "qv" }>;

function qvDraftEditor({
    draftSlugId,
    projectSlugId,
    revision,
    content,
    document,
}: {
    draftSlugId: string;
    projectSlugId: string;
    revision: number;
    content: QvDraftContent;
    document: unknown;
}): z.infer<typeof Dto.qvDraftEditor> {
    const seedItems = prioritizingDraftSeedItems(content);
    return {
        draftSlugId,
        projectSlugId,
        revision,
        draftSeedItemSlugIds: readMappingDraftSeeds({ draftSlugId, document, seeds: seedItems })
            .map(({ draftSeedSlugId }) => draftSeedSlugId),
        change: {
            communityResultsVisibility: qvDraftVisibility(document),
            conversationTitle: content.conversationTitle ?? "",
            conversationBody: content.conversationBody,
            allowOpposition:
                content.allowOpposition ?? DEFAULT_QV_CONFIG.allowOpposition,
            seedItems,
        },
    };
}

function qvDraftVisibility(document: unknown) {
    return readDraftCommunityResultsVisibility(document) === "facilitators_only"
        ? "facilitators_only" : "while_closed";
}

function savedDraftVisibility({
    content,
    previous,
    unlinkingGathering,
}: {
    content: DraftContent;
    previous: unknown;
    unlinkingGathering: boolean;
}) {
    if (content.conversationType === "gathering") {
        if (content.gathering?.gatheringMode === "amend") return undefined;
        if (unlinkingGathering) return "while_closed";
    }
    if (content.conversationType === "prioritizing" && content.prioritizationType === "qv")
        return qvDraftVisibility(previous);
    return readDraftCommunityResultsVisibility(previous);
}

type ComparisonDraftContent = Exclude<
    Extract<DraftContent, { conversationType: "prioritizing" }>,
    { prioritizationType: "qv" }
>;

function sharedPrioritizingFields(
    content: ComparisonDraftContent | QvDraftContent,
) {
    const { preModerationEnabledOverride: _approval, ...method } = content;
    if (method.prioritizationType === "qv") {
        const {
            creditPricing: _pricing,
            allowOpposition: _opposition,
            seedStatements: _items,
            ...shared
        } = method;
        return shared;
    }
    if (method.prioritizationType === "comparisons") {
        const {
            comparisonMethod: _comparison,
            allowParticipantStatements: _contributions,
            externalSourceConfig: _external,
            seedOpinionList: _items,
            ...shared
        } = method;
        return shared;
    }
    return method;
}

function comparisonDraftContent({
    content,
}: {
    content: DraftContent;
}): ComparisonDraftContent | undefined {
    if (
        content.conversationType === "prioritizing" &&
        content.prioritizationType !== "qv" &&
        (content.prioritizationType !== "comparisons" ||
            content.externalSourceConfig == null)
    )
        return content;
}

function comparisonDraftEditor({
    draftSlugId,
    projectSlugId,
    revision,
    content,
    document,
}: {
    draftSlugId: string;
    projectSlugId: string;
    revision: number;
    content: ComparisonDraftContent;
    document: unknown;
}): z.infer<typeof Dto.comparisonDraftEditor> {
    const config =
        content.prioritizationType === "comparisons" ? content : undefined;
    const seedItems = prioritizingDraftSeedItems(content);
    return {
        draftSlugId,
        projectSlugId,
        revision,
        draftSeedItemSlugIds: readMappingDraftSeeds({ draftSlugId, document, seeds: seedItems })
            .map(({ draftSeedSlugId }) => draftSeedSlugId),
        change: {
            communityResultsVisibility: readDraftCommunityResultsVisibility(document) ?? "everyone",
            conversationTitle: content.conversationTitle ?? "",
            conversationBody: content.conversationBody,
            comparisonMethod: config?.comparisonMethod,
            preModerationEnabledOverride: content.preModerationEnabledOverride,
            seedItems,
            allowParticipantStatements:
                config?.allowParticipantStatements ?? false,
        },
    };
}

function gatheringDraftEditor({
    draftSlugId,
    projectSlugId,
    revision,
    content,
    source,
    communityResultsVisibility,
}: {
    draftSlugId: string;
    projectSlugId: string;
    revision: number;
    content: Extract<DraftContent, { conversationType: "gathering" }>;
    communityResultsVisibility: GatheringDraftEditor["change"]["communityResultsVisibility"];
    source?: {
        responseFormat: Awaited<ReturnType<typeof readGatheringFormat>>;
        responseVisibility: "everyone" | "facilitators";
        closeSourceOnPublish: boolean;
    };
}): GatheringDraftEditor {
    const gathering = content.gathering;
    const format = gathering?.gatheringMode === "new" ? gathering.responseFormat : undefined;
    return {
        draftSlugId,
        projectSlugId,
        revision,
        change: {
            conversationTitle: content.conversationTitle ?? "",
            conversationBody: content.conversationBody,
            responseFormat:
                source?.responseFormat ?? format?.map((field) => ({
                    fieldId: field.fieldId,
                    label: field.label ?? "",
                    required: field.required ?? false,
                    characterLimit: field.characterLimit ?? 240,
                })) ?? [],
            allowNewResponses: gathering?.gatheringMode === "amend"
                ? (gathering.allowNewResponses ?? false)
                : true,
            responseVisibility: gathering?.responseVisibility ?? source?.responseVisibility ?? "everyone",
            communityResultsVisibility:
                source === undefined ? communityResultsVisibility : undefined,
            closeSourceOnPublish: source?.closeSourceOnPublish,
            preModerationEnabledOverride: content.preModerationEnabledOverride,
            participation:
                content.participationModeSettingsSource === "conversation_override" && content.participationMode
                    ? {
                        participationModeSettingsSource: "conversation_override",
                        participationMode: content.participationMode,
                    }
                    : { participationModeSettingsSource: "project_inherited" },
            languageChoice: content.languageSettingsSource === "conversation_override"
                ? {
                    source: "conversation_override",
                    setting: content.multilingualSetting ?? {
                        additionalLanguageCodes: [], dynamicTranslationEnabled: false,
                    },
                }
                : { source: "project_inherited" },
        },
    };
}

type DraftProjectTarget =
    | { projectSlug: string }
    | { projectId: number }
    | { projectSlugId: string };
type DraftChange =
    | {
          kind: "save";
          content: DraftContent;
          selection?: DraftLinkedConversation | null;
          reviews: z.infer<
              typeof Dto.saveConversationDraftRequest
          >["mappingSuggestionReviews"];
          edits: z.infer<
              typeof Dto.saveConversationDraftRequest
          >["linkedPrioritizingItemEdits"];
      }
    | { kind: "link"; selection: DraftLinkedConversation | null; standaloneFormat?: z.infer<typeof Dto.gatheringDraftChange>["responseFormat"] }
    | {
          kind: "review";
          selection?: undefined;
          change: Exclude<
              z.infer<typeof Dto.saveLinkedDraftReviewRequest>["change"],
              { kind: "selection" }
          >;
      }
    | {
          kind: "mapping";
          edit: z.infer<typeof Dto.saveMappingDraftRequest>["change"];
      }
    | {
          kind: "gathering";
          edit: z.infer<typeof Dto.saveGatheringDraftRequest>["change"];
      }
    | {
          kind: "comparisons";
          edit: z.infer<typeof Dto.saveComparisonDraftRequest>["change"];
      }
     | { kind: "qv"; edit: z.infer<typeof Dto.saveQvDraftRequest>["change"] }
     | { kind: "settings" }
     | { kind: "discard" };
interface AuthorizedRequest<T> {
    userId: string;
    request: T;
}

type GenerationRequest<T> = AuthorizedRequest<T> & { turnstileToken?: string };

type DraftPublicationRequest = AuthorizedRequest<
    | z.infer<typeof Dto.publishConversationDraftRequest>
    | z.infer<typeof Dto.publishMappingDraftRequest>
> & {
    displayLanguage: SupportedDisplayLanguageCodes;
    bookmarkMethod?: "polis" | "gathering" | "qv" | "comparisons";
};
function mappingDraftOptions({
    content, visibility,
}: {
    content: Extract<DraftContent, {conversationType: "polis"}>;
    visibility: z.infer<typeof Dto.communityResultsVisibility> | undefined;
}): z.infer<typeof Dto.mappingDraftOptions> {
    return {
        votingPresentation: content.votingPresentation ?? "list",
        allowParticipantStatements: content.allowParticipantStatements ?? true,
        aiLabelingEnabled: content.aiLabelingEnabled ?? true,
        preferredOpinionGroupCount: content.preferredOpinionGroupCount ?? null,
        communityResultsVisibility: visibility ?? "everyone",
    };
}

const summaryColumns = {
    id: draftTable.id,
    revision: draftTable.revision,
    conversationType: draftTable.conversationType,
    createdAt: draftTable.createdAt,
    updatedAt: draftTable.updatedAt,
};
function draftNotFound() {
    return httpErrors.notFound("Conversation draft not found");
}

function checkRevision({
    revision,
    expectedRevision,
}: {
    revision: number;
    expectedRevision: number;
}) {
    if (revision !== expectedRevision) {
        throw httpErrors.conflict("Conversation draft revision changed");
    }
}

async function requireDraftEmailSetting({
    tx,
    projectId,
    userId,
    override,
}: {
    tx: PostgresTransaction;
    projectId: number;
    userId: string;
    override: boolean | null;
}) {
    const defaults = await readConversationSettingsDefaults({
        db: tx,
        userId,
        projectId,
    });
    if (!defaults.canConfigureEmailUpdates) throw httpErrors.forbidden();
    if ((override ?? defaults.emailUpdatesEnabled) && !defaults.hasContactEmail)
        throw httpErrors.badRequest("Missing project contact email");
}

async function applyDraftSettings({
    tx,
    projectId,
    userId,
    document,
    settings,
}: {
    tx: PostgresTransaction;
    projectId: number;
    userId: string;
    document: Record<string, unknown>;
    settings: z.infer<
        typeof Dto.saveConversationDraftSettingsRequest
    >["settings"];
}) {
    const {
        participation,
        language,
        surveyConfig,
        isIndexed,
        shareWhenClosed,
        conversationEmailUpdateEnabledOverride: email,
        preModerationEnabledOverride: approval,
    } = settings;
    if (approval !== undefined && document.prioritizationType === "qv")
        throw httpErrors.badRequest(
            "Approval does not apply to quadratic voting",
        );
    if (email !== undefined)
        await requireDraftEmailSetting({
            tx,
            userId,
            projectId,
            override: email,
        });
    return {
        ...document,
        ...(isIndexed !== undefined && { isIndexed }),
        ...(shareWhenClosed !== undefined && { shareWhenClosed }),
        ...(approval !== undefined && {
            preModerationEnabledOverride: approval,
        }),
        ...(email !== undefined && {
            conversationEmailUpdateEnabledOverride: email ?? undefined,
        }),
        ...(participation && {
            participationModeSettingsSource:
                participation.participationModeSettingsSource,
            participationMode:
                "participationMode" in participation
                    ? participation.participationMode
                    : undefined,
        }),
        ...(language && {
            languageSettingsSource: language.languageSettingsSource,
            multilingualSetting:
                "multilingualSetting" in language
                    ? language.multilingualSetting
                    : undefined,
        }),
        ...(surveyConfig !== undefined && { surveyConfig }),
    };
}

function toSummary({
    draft,
    projectSlug,
    conversationTitle,
}: {
    draft: Pick<DraftRow, keyof typeof summaryColumns>;
    projectSlug: string;
    conversationTitle: string | undefined;
}): z.infer<typeof Dto.conversationDraftSummary> {
    return {
        id: draft.id,
        revision: draft.revision,
        conversationType: draft.conversationType,
        createdAt: draft.createdAt.toISOString(),
        updatedAt: draft.updatedAt.toISOString(),
        projectSlug,
        conversationTitle,
    };
}

function toDraft({
    draft,
    projectSlug,
    generation,
}: {
    draft: Pick<DraftRow, keyof typeof summaryColumns | "content">;
    projectSlug: string;
    generation?: GenerationRow | null;
}): z.infer<typeof Dto.conversationDraft> {
    const {
        content,
        linkedConversation,
        linkedPrioritizingItems,
        mappingSuggestions,
    } = splitDraftDocument(draft.content);
    const parsed = readDraftContent({
        content,
        conversationType: draft.conversationType,
    });
    return {
        ...toSummary({
            draft,
            projectSlug,
            conversationTitle: parsed.conversationTitle,
        }),
        content: parsed,
        mappingSuggestions,
        linkedConversation,
        mappingGeneration: generation
            ? generationSummary(generation)
            : undefined,
        linkedPrioritizingItems: linkedPrioritizingItems?.map(
            linkedPrioritizingItemForEdit,
        ),
    };
}

async function readMappingPracticePreview({
    db,
    draft,
    content,
    project,
    presentationOptions,
}: {
    db: PostgresTransaction;
    draft: Pick<ReturnType<typeof toDraft>, "revision" | "mappingSuggestions">;
    content: Extract<DraftContent, { conversationType: "polis" }>;
    project: Pick<
        typeof projectTable.$inferSelect,
        "id" | "title" | "currentContentId" | "participationMode" | "preModerationEnabled"
    > & { emailUpdatesEnabled: boolean };
    presentationOptions: PracticePresentationOptions;
}): Promise<MappingPracticePreview> {
    return {
        kind: "draft",
        revision: draft.revision,
        conversationTitle: content.conversationTitle ?? "",
        conversationBody: content.conversationBody,
        seedOpinions: content.seedOpinionList ?? [],
        linkedSeedOpinions:
            draft.mappingSuggestions
                ?.filter(({ accepted }) => accepted)
                .map(({ content }) => content) ?? [],
        votingPresentation: content.votingPresentation ?? "list",
        allowParticipantStatements: content.allowParticipantStatements ?? true,
        participationMode:
            content.participationModeSettingsSource === "conversation_override"
                ? (content.participationMode ?? project.participationMode)
                : project.participationMode,
        emailUpdatesEnabled:
            content.conversationEmailUpdateEnabledOverride ??
            project.emailUpdatesEnabled,
        activitySurvey: content.surveyConfig?.questions
            .toSorted((left, right) => left.displayOrder - right.displayOrder)
            .map((question) => {
                const { minSelections, maxSelections } = question.constraints;
                return {
                    geography: question.constraints.geography,
                    prompt: question.questionText,
                    required: question.isRequired,
                    isPublicAggregateSuppressionEnabled:
                        question.isPublicAggregateSuppressionEnabled,
                    options: question.options
                        .toSorted(
                            (left, right) =>
                                left.displayOrder - right.displayOrder,
                        )
                        .map(({ optionText, allowsText }) => ({
                            label: optionText,
                            allowsText,
                        })),
                    ...(isSingleChoice(question.constraints)
                        ? { multiple: false as const }
                        : {
                              multiple: true as const,
                              minSelections,
                              maxSelections,
                          }),
                };
            }),
        project: await readPracticeProject({
            db, project, presentationOptions, conversationSlugId: undefined,
        }),
    };
}

async function getDraftProjectScope({
    db,
    userId,
    target,
}: {
    db: PostgresJsDatabase;
    userId: string;
    target: DraftProjectTarget;
}) {
    const owner = eligibleOwners({ db, userId }).as("eligible_draft_owner");
    const owners = await db
        .select({
            projectId: projectTable.id,
            projectSlug: projectTable.slug,
            participationMode: projectTable.participationMode,
            emailUpdatesEnabled: projectTable.conversationEmailUpdateDefaultEnabled,
            organizationId: owner.organizationId,
            organizationSlug: owner.organizationSlug,
            organizationSlugId: owner.organizationSlugId,
            organizationName: owner.organizationName,
            postAsOrganization: owner.postAsOrganization,
        })
        .from(projectTable)
        // Each row is one eligible owner of this single project.
        .innerJoinLateral(owner, sql`true`)
        .where(
            and(
                isNull(projectTable.deletedAt),
                "projectId" in target
                    ? eq(projectTable.id, target.projectId)
                    : "projectSlugId" in target
                      ? eq(
                            projectTable.slugId,
                            target.projectSlugId,
                        )
                      : eq(projectTable.slug, target.projectSlug),
            ),
        )
        .orderBy(owner.organizationId);
    const first = owners.at(0);
    if (first === undefined) throw draftNotFound();
    return { project: first, owners };
}

async function lockDraftProject({
    tx,
    userId,
    target,
}: {
    tx: PostgresTransaction;
    userId: string;
    target: DraftProjectTarget;
}) {
    const { project } = await getDraftProjectScope({ db: tx, userId, target });
    if (
        !(await lockConversationCreateTarget({
            db: tx,
            userId,
            target: project,
        }))
    ) {
        throw draftNotFound();
    }
    // Use a fresh SELECT after waiting on account/organization/project locks.
    const locked = await getDraftProjectScope({ db: tx, userId, target });
    if (locked.project.projectId !== project.projectId) throw draftNotFound();
    return locked.project;
}

async function lockDraft({
    tx,
    draftId,
    includeContent,
}: {
    tx: PostgresTransaction;
    draftId: string;
    includeContent: boolean;
}) {
    const state = (
        await tx
            .select({
                revision: draftTable.revision,
                ...(includeContent && { content: draftTable.content }),
                conversationType: draftTable.conversationType,
                publishedAt: draftTable.publishedAt,
                publishedConversationId: draftTable.publishedConversationId,
            })
            .from(draftTable)
            .where(
                and(eq(draftTable.id, draftId), isNull(draftTable.deletedAt)),
            )
            .for("update")
    ).at(0);
    if (state === undefined) throw draftNotFound();
    return state;
}

async function replayPublication({
    db,
    userId,
    projectId,
    publishedConversationId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectId: number;
    publishedConversationId: number | null;
}) {
    if (publishedConversationId === null) throw draftNotFound();
    const published = (
        await db
            .select({ conversationSlugId: conversationTable.slugId })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .where(
                and(
                    eq(conversationTable.id, publishedConversationId),
                    eq(projectTable.id, projectId),
                    canAccessProject({ db, userId }),
                    isNull(conversationTable.deletedAt),
                    isNotNull(conversationTable.currentContentId),
                ),
            )
    ).at(0);
    if (published === undefined) throw draftNotFound();
    return published;
}

function sameProjectLanguageSettings({
    before,
    after,
}: {
    before: InheritableProjectLanguageSettingsInput;
    after: InheritableProjectLanguageSettingsInput;
}): boolean {
    return (
        before.dynamicTranslationEnabled === after.dynamicTranslationEnabled &&
        before.defaultLanguageCode === after.defaultLanguageCode &&
        before.targetLanguageCodes.toSorted().join(",") ===
            after.targetLanguageCodes.toSorted().join(",")
    );
}

export function createConversationDraftService({
    db,
    createConversation,
    gatheringToPolisConfig,
    verifyGenerationChallenge,
    seedSuggestionsEnabled = false,
}: {
    db: PostgresJsDatabase;
    seedSuggestionsEnabled?: boolean;
    gatheringToPolisConfig?: GatheringToPolisGenerationConfig;
    verifyGenerationChallenge?: (token: string) => Promise<boolean>;
    createConversation: ReturnType<
        typeof createConversationWriteService
    >["create"];
}) {
    const primary = getPrimaryDatabase(db);

    // Never call Cloudflare while holding project or draft locks. Only the
    // transaction can decide whether this operation actually needs a new job.
    async function verifyGeneration(token: string | undefined) {
        if (!verifyGenerationChallenge) return true;
        if (!token) return false;
        if (!(await verifyGenerationChallenge(token)))
            throw httpErrors.forbidden("Mapping generation verification failed");
        return true;
    }

    async function createWithBookmark({
        request,
        userId,
        prioritizationType,
        turnstileToken,
    }: GenerationRequest<
        | z.infer<typeof Dto.createConversationDraftRequest>
        | z.infer<typeof Dto.createMappingDraftRequest>
        | z.infer<typeof Dto.createGatheringDraftRequest>
        | z.infer<typeof Dto.createGatheringAmendmentDraftRequest>
        | z.infer<typeof Dto.createLinkedDraftRequest>
        | z.infer<typeof Dto.createQvDraftRequest>
    > & { prioritizationType?: "comparisons" | "qv" }) {
        const generationVerified = await verifyGeneration(turnstileToken);
        return await primary.transaction(async (tx) => {
            const { projectId, projectSlug } = await lockDraftProject({
                tx,
                userId,
                target: request,
            });
            const followUp = "method" in request ? request : undefined;
            const sourceDraftSlugId =
                followUp?.source.kind === "draft"
                    ? followUp.source.draftSlugId
                    : undefined;
            const method = followUp?.method;
            const targetPrioritization =
                method === "comparisons" || method === "qv"
                    ? method
                    : prioritizationType;
            const linkedConversation =
                followUp?.source.kind === "published"
                    ? followUp.source.selection
                    : "sourceConversationSlugId" in request
                      ? {
                            sourceType: "gathering" as const,
                            sourceConversationSlugId: request.sourceConversationSlugId,
                            closeSourceOnPublish: false,
                        }
                      : undefined;
            const gathering =
                "responseFormat" in request
                    ? {
                          gatheringMode: "new",
                          responseFormat: request.responseFormat,
                          responseVisibility: "facilitators",
                      }
                    : method === "gathering" || "sourceConversationSlugId" in request
                      ? { gatheringMode: "amend", allowNewResponses: false }
                      : undefined;
            const inserted = await tx
                .insert(draftTable)
                .values({
                    projectId,
                    createdByUserId: userId,
                    conversationType:
                        "draftSlugId" in request
                            ? targetPrioritization !== undefined
                                ? "prioritizing"
                                : gathering === undefined
                                  ? "polis"
                                  : "gathering"
                            : request.conversationType,
                    ...("draftSlugId" in request && {
                        slugId: request.draftSlugId,
                        content: {
                            conversationTitle: request.conversationTitle,
                            ...(targetPrioritization && {
                                prioritizationType: targetPrioritization,
                            }),
                            ...(sourceDraftSlugId && { sourceDraftSlugId }),
                            ...(gathering && { gathering }),
                            ...("responseFormat" in request && {
                                communityResultsVisibility: "while_closed",
                            }),
                            ...(!followUp && linkedConversation && { linkedConversation }),
                        },
                    }),
                })
                .onConflictDoNothing({ target: draftTable.slugId })
                .returning({
                    ...summaryColumns,
                    content: draftTable.content,
                    draftSlugId: draftTable.slugId,
                });
            const draft = inserted.at(0);
            if (!draft)
                throw httpErrors.conflict("Draft bookmark already exists");
            if (sourceDraftSlugId) {
                // A new draft can reference an existing bookmark, never itself.
                if (sourceDraftSlugId === draft.draftSlugId)
                    throw httpErrors.badRequest("A draft cannot be its own source");
                const source = await plannedSource({
                    tx, projectId, userId, sourceDraftSlugId,
                });
                if (
                    !source ||
                    (source.type !== "gathering" &&
                        !(source.type === "polis" && targetPrioritization))
                )
                    throw draftNotFound();
            }
            if (linkedConversation && followUp) {
                const previous = splitDraftDocument(draft.content);
                const draftContent = readDraftContent({
                    content: previous.content,
                    conversationType: draft.conversationType,
                });
                const { generation: _generation, ...resolved } =
                    await resolveSelection({
                        tx,
                        generationVerified,
                        draftId: draft.id,
                        projectId,
                        userId,
                        selection: linkedConversation,
                        draftContent,
                        previous,
                        generation: undefined,
                    });
                const { conversationType: _type, ...content } = linkedDraftContent({
                    content: draftContent,
                    linkedConversation: resolved.linkedConversation,
                    savingSettings: false,
                });
                const document = { ...previous.content, ...content, ...resolved };
                checkDraftDocument(document);
                await tx
                    .update(draftTable)
                    .set({ content: document })
                    .where(eq(draftTable.id, draft.id));
                draft.content = document;
            } else if (linkedConversation)
                await lockManagedLinkedSource({
                    tx, draftId: draft.id, userId, selection: linkedConversation, lock: "share",
                });
            return {
                draftSlugId: draft.draftSlugId,
                draft: toDraft({ draft, projectSlug }),
            };
        });
    }

    async function plannedSource({
        tx,
        projectId,
        userId,
        sourceDraftSlugId,
    }: {
        tx: PostgresTransaction;
        projectId: number;
        userId: string;
        sourceDraftSlugId: string;
    }) {
        const row = (
            await tx.select({
                type: draftTable.conversationType,
                title: sql<string | null>`${draftTable.content}->>'conversationTitle'`,
                publishedAt: draftTable.publishedAt,
                publishedSlugId: conversationTable.slugId,
                publishedTitle: conversationContentTable.title,
            }).from(draftTable)
                .innerJoin(projectTable, eq(projectTable.id, draftTable.projectId))
                .leftJoin(
                    conversationTable,
                    and(
                        eq(conversationTable.id, draftTable.publishedConversationId),
                        eq(conversationTable.projectId, projectTable.id),
                        publishedSource,
                    ),
                )
                .leftJoin(
                    conversationContentTable,
                    eq(conversationContentTable.id, conversationTable.currentContentId),
                )
                .where(and(
                    eq(draftTable.slugId, sourceDraftSlugId),
                    eq(projectTable.id, projectId),
                    isNull(draftTable.deletedAt),
                    canAccessProject({ db: tx, userId, roles: draftSourceManagementRoles }),
                ))
        ).at(0);
        return row?.publishedAt && !row.publishedSlugId ? undefined : row;
    }

    async function readPublishedForDuplicate({
        tx,
        projectSlug,
        conversationSlugId,
        userId,
        bookmarkMethod,
    }: {
        tx: PostgresTransaction;
        projectSlug: string;
        conversationSlugId: string;
        userId: string;
        bookmarkMethod?: "polis" | "gathering" | "qv" | "comparisons";
    }) {
        // One snapshot for current settings, ordered organizer seeds and survey
        // definitions. Lock the granting membership/ownership until draft creation.
        const sources = await tx
            .select({
                id: conversationTable.id,
                projectId: projectTable.id,
                title: conversationContentTable.title,
                body: conversationContentTable.body,
                isIndexed: conversationTable.isIndexed,
                shareWhenClosed: conversationTable.shareWhenClosed,
                emailOverride:
                    conversationTable.conversationEmailUpdateEnabledOverride,
                gatheringConfigId: conversationTable.gatheringConfigId,
                communityResultsVisibility: conversationTable.communityResultsVisibility,
                participationMode: conversationTable.participationMode,
                preModerationEnabledOverride: conversationTable.preModerationEnabledOverride,
                participationModeSettingsSource:
                    conversationTable.participationModeSettingsSource,
                languageSettingsSource:
                    conversationTable.languageSettingsSource,
                languageCode: conversationContentTable.sourceLanguageCode,
            })
            .from(projectTable)
            .innerJoin(
                conversationTable,
                eq(conversationTable.projectId, projectTable.id),
            )
            .innerJoin(
                conversationContentTable,
                and(
                    eq(
                        conversationContentTable.id,
                        conversationTable.currentContentId,
                    ),
                    eq(
                        conversationContentTable.conversationId,
                        conversationTable.id,
                    ),
                ),
            )
            .where(
                and(
                    eq(projectTable.slug, projectSlug),
                    isNull(projectTable.deletedAt),
                    eq(conversationTable.slugId, conversationSlugId),
                    bookmarkMethod === "qv" || bookmarkMethod === "comparisons"
                        ? eq(conversationTable.prioritizationType, bookmarkMethod)
                        : bookmarkMethod
                          ? eq(conversationTable.conversationType, bookmarkMethod)
                          : undefined,
                    publishedSource,
                    exists(
                        eligibleOwners({
                            db: tx,
                            userId,
                            roles: draftSourceManagementRoles,
                        }).for("share"),
                    ),
                ),
            )
            .for("share", { of: [projectTable, conversationTable] });
        const source = sources.at(0);
        if (source === undefined)
            throw httpErrors.notFound("Conversation to duplicate not found");
        const settings = await readSettingsForDuplicate({
            tx,
            conversationId: source.id,
            gatheringConfigId: source.gatheringConfigId,
        });
        const multilingualSetting =
            source.languageSettingsSource === "conversation_override"
                ? getManualMultilingualSettingsFromEffectiveTargets({
                      effectiveMultilingualSettings:
                          await getConversationMultilingualSetting({
                              db: tx,
                              conversationId: source.id,
                          }),
                      detectedTargetLanguageCode:
                          sourceLanguageToDisplayLanguage({
                              sourceLanguageCode: source.languageCode,
                          }),
                  })
                : undefined;
        return {
            projectId: source.projectId,
            communityResultsVisibility: source.communityResultsVisibility ?? undefined,
            settings: {
                ...settings,
                conversationTitle: source.title,
                conversationBody: source.body ?? undefined,
                isIndexed: source.isIndexed,
                shareWhenClosed: source.shareWhenClosed,
                ...(bookmarkMethod && {
                    conversationEmailUpdateEnabledOverride:
                        source.emailOverride ?? undefined,
                }),
                participationModeSettingsSource:
                    source.participationModeSettingsSource,
                preModerationEnabledOverride: source.preModerationEnabledOverride,
                participationMode:
                    source.participationModeSettingsSource ===
                    "conversation_override"
                        ? source.participationMode
                        : undefined,
                languageSettingsSource: source.languageSettingsSource,
                multilingualSetting,
            } satisfies DraftContent,
        };
    }

    async function duplicateWithBookmark({
        request,
        userId,
        displayLanguage,
        bookmarkMethod = "polis",
    }: AuthorizedRequest<
        | z.infer<typeof Dto.duplicateConversationRequest>
        | z.infer<typeof Dto.duplicateMappingDraftRequest>
    > & {
        displayLanguage: SupportedDisplayLanguageCodes;
        bookmarkMethod?: "polis" | "gathering" | "qv" | "comparisons";
    }) {
        return await primary.transaction(
            async (tx) => {
                const projectSlug =
                    "projectSlug" in request
                        ? request.projectSlug
                        : (
                              await getDraftProjectScope({
                                  db: tx,
                                  userId,
                                  target: request,
                              })
                          ).project.projectSlug;
                const source = "source" in request ? request.source : request;
                const copied =
                    "conversationSlugId" in source
                        ? await readPublishedForDuplicate({
                              tx,
                              userId,
                              projectSlug,
                              conversationSlugId: source.conversationSlugId,
                              bookmarkMethod: "source" in request ? bookmarkMethod : undefined,
                          })
                         : await readDraftForDuplicate({
                              tx,
                              userId,
                              projectSlug,
                              target: source,
                              bookmarkMethod,
                           });
                const { projectId, settings } = copied;
                // This is a new write. The read schema also accepts legacy drafts
                // whose item documents exceed today's authoring limits.
                const parsed =
                    Dto.saveConversationDraftRequest.shape.content.safeParse({
                        ...settings,
                        conversationTitle: duplicateConversationTitle({
                            title: settings.conversationTitle,
                            displayLanguage,
                        }),
                    });
                if (!parsed.success)
                    throw httpErrors.badRequest(
                        "Conversation settings exceed the supported draft format",
                    );
                const { conversationType, ...content } = parsed.data;
                if (content.conversationEmailUpdateEnabledOverride)
                    await requireDraftEmailSetting({
                        tx,
                        userId,
                        projectId,
                        override: true,
                    });
                const stored = {
                    ...content,
                    ...("communityResultsVisibility" in copied && {
                        communityResultsVisibility: copied.communityResultsVisibility,
                    }),
                };
                checkDraftDocument(stored);
                const inserted = await tx
                    .insert(draftTable)
                    .values({
                        projectId,
                        createdByUserId: userId,
                        conversationType,
                        content: stored,
                        ...("source" in request && {
                            slugId: request.draftSlugId,
                        }),
                    })
                    .onConflictDoNothing({ target: draftTable.slugId })
                    .returning({
                        ...summaryColumns,
                        draftSlugId: draftTable.slugId,
                    });
                const draft = inserted.at(0);
                if (!draft)
                    throw httpErrors.conflict("Draft bookmark already exists");
                return {
                    draftSlugId: draft.draftSlugId,
                    draft: {
                        ...toSummary({
                            draft,
                            projectSlug,
                            conversationTitle: parsed.data.conversationTitle,
                        }),
                        content: parsed.data,
                    },
                };
            },
            { isolationLevel: "repeatable read" },
        );
    }

    async function listWithBookmarks({
        request: { projectSlug, before, limit },
        userId,
    }: AuthorizedRequest<z.infer<typeof Dto.listConversationDraftsRequest>>) {
        const cursorTime =
            before === undefined ? undefined : new Date(before.createdAt);
        const older =
            before === undefined || cursorTime === undefined
                ? undefined
                : or(
                      lt(draftTable.createdAt, cursorTime),
                      and(
                          eq(draftTable.createdAt, cursorTime),
                          lt(draftTable.id, before.id),
                      ),
                  );
        // The outer project row distinguishes an empty page from missing access.
        const rows = await primary
            .select({
                draft: {
                    ...summaryColumns,
                    draftSlugId: draftTable.slugId,
                    // Extract the title without transferring the JSON document.
                    conversationTitle: sql<
                        string | null
                    >`${draftTable.content}->>'conversationTitle'`,
                },
            })
            .from(projectTable)
            .leftJoin(
                draftTable,
                and(
                    eq(draftTable.projectId, projectTable.id),
                    activeDraft,
                    older,
                ),
            )
            .where(
                and(
                    eq(projectTable.slug, projectSlug),
                    canAccessProject({ db: primary, userId }),
                ),
            )
            .orderBy(desc(draftTable.createdAt), desc(draftTable.id))
            .limit(limit + 1);
        if (rows.length === 0) throw draftNotFound();
        const drafts = rows.slice(0, limit).flatMap(({ draft }) => {
            if (draft === null) return [];
            const { conversationTitle, ...summary } = draft;
            return [
                {
                    draftSlugId: summary.draftSlugId,
                    draft: toSummary({
                        draft: summary,
                        projectSlug,
                        conversationTitle: conversationTitle ?? undefined,
                    }),
                },
            ];
        });
        const last = drafts.at(-1)?.draft;
        return {
            drafts,
            nextCursor:
                rows.length > limit && last !== undefined
                    ? { id: last.id, createdAt: last.createdAt }
                    : undefined,
        };
    }

    async function readDraft({
        target,
        userId,
        view,
    }: {
        target:
            | { draftSlugId: string }
            | { draftId: string; projectId?: number; projectSlug?: string };
        userId: string;
        view?:
            | { kind: "mapping-editor" }
            | { kind: "mapping-preview"; presentation: PracticePresentationOptions }
            | {
                  kind: "gathering" | "qv" | "comparisons";
                  presentation: PracticePresentationOptions;
              };
    }) {
        const mapping = view?.kind === "mapping-editor" || view?.kind === "mapping-preview";
        const editor = mapping ? undefined : view;
        return await primary.transaction(
            async (tx) => {
                const row = (
                    await tx
                        .select({
                            draft: {
                                ...summaryColumns,
                                content: draftTable.content,
                            },
                            projectSlug: projectTable.slug,
                            draftSlugId: draftTable.slugId,
                            publishedAt: draftTable.publishedAt,
                            deletedAt: draftTable.deletedAt,
                            projectSlugId:
                                projectTable.slugId,
                            practiceProject: {
                                id: projectTable.id,
                                title: projectTable.title,
                                preModerationEnabled: projectTable.preModerationEnabled,
                                currentContentId: projectTable.currentContentId,
                                participationMode: projectTable.participationMode,
                                emailUpdatesEnabled:
                                    projectTable.conversationEmailUpdateDefaultEnabled,
                            },
                            canManageProject: projectManagementMembership({
                                db: tx,
                                userId,
                            }),
                            conversationSlugId: conversationTable.slugId,
                            publishedPrioritizationType: conversationTable.prioritizationType,
                            generation: generationColumnsFor(userId),
                        })
                        .from(draftTable)
                        .leftJoin(
                            jobs,
                            and(
                                eq(jobs.draftId, draftTable.id),
                                isNull(jobs.deletedAt),
                            ),
                        )
                        .innerJoin(
                            projectTable,
                            eq(projectTable.id, draftTable.projectId),
                        )
                        .leftJoin(
                            conversationTable,
                            and(
                                eq(
                                    conversationTable.id,
                                    draftTable.publishedConversationId,
                                ),
                                eq(
                                    conversationTable.projectId,
                                    projectTable.id,
                                ),
                                publishedSource,
                            ),
                        )
                        .where(
                            and(
                                "draftId" in target
                                    ? and(
                                          eq(draftTable.id, target.draftId),
                                          target.projectId === undefined
                                              ? undefined
                                              : eq(
                                                    projectTable.id,
                                                    target.projectId,
                                                ),
                                          target.projectSlug === undefined
                                              ? undefined
                                              : eq(
                                                    projectTable.slug,
                                                    target.projectSlug,
                                                ),
                                      )
                                    : eq(draftTable.slugId, target.draftSlugId),
                                mapping
                                    ? eq(draftTable.conversationType, "polis")
                                    : editor?.kind === "gathering"
                                      ? eq(draftTable.conversationType, "gathering")
                                      : undefined,
                                editor ? undefined : isNull(draftTable.deletedAt),
                                canAccessProject({ db: tx, userId }),
                                or(
                                    isNull(jobs.id),
                                    canAccessProject({
                                        db: tx,
                                        userId,
                                        roles: draftSourceManagementRoles,
                                    }),
                                ),
                            ),
                        )
                ).at(0);
                if (!row) return { kind: "unavailable" } as const;
                if (row.deletedAt !== null) {
                    if (editor && editor.kind !== "gathering" &&
                        (!row.canManageProject ||
                            row.draft.conversationType !== "prioritizing" ||
                            splitDraftDocument(row.draft.content).content.prioritizationType !== editor.kind))
                        return { kind: "unavailable" } as const;
                    return { kind: "discarded", revision: row.draft.revision } as const;
                }
                if (row.publishedAt !== null) {
                    if (editor && editor.kind !== "gathering" &&
                        (!row.canManageProject || row.publishedPrioritizationType !== editor.kind))
                        return { kind: "unavailable" } as const;
                    return row.conversationSlugId === null
                        ? ({ kind: "unavailable" } as const)
                        : ({
                              kind: "published",
                              conversationSlugId: row.conversationSlugId,
                          } as const);
                }
                const draft = toDraft(row);
                const practiceProject = row.practiceProject;
                if (editor?.kind === "qv") {
                    if (
                        !row.canManageProject ||
                        draft.content.conversationType !== "prioritizing" ||
                        draft.content.prioritizationType !== "qv"
                    )
                        return { kind: "unavailable" } as const;
                }
                if (
                    editor?.kind === "comparisons" &&
                    (!row.canManageProject || !comparisonDraftContent(draft))
                )
                    return { kind: "unavailable" } as const;
                const presentation = editor && row.canManageProject
                    ? await readPracticeProject({
                          db: tx,
                          project: practiceProject,
                          presentationOptions: editor.presentation,
                          conversationSlugId: undefined,
                          includeAttributions: false,
                      })
                    : undefined;
                if (
                    view?.kind !== "mapping-editor" &&
                    draft.content.conversationType === "polis" &&
                    !(await hasGatheringSourceAccess({
                        tx,
                        userId,
                        draftId: draft.id,
                        selection: draft.linkedConversation,
                        hasReview: draft.mappingSuggestions !== undefined,
                    }))
                )
                    return { kind: "unavailable" } as const;
                let gatheringSource;
                if (editor?.kind === "gathering" && draft.linkedConversation?.sourceType === "gathering") {
                    try {
                        gatheringSource = await readGatheringDraftSource({
                            tx, draftId: draft.id, userId, selection: draft.linkedConversation,
                        });
                    } catch (error) {
                        // Leave the authorized draft editable so its broken link can be removed.
                        if (!(error instanceof Error && "statusCode" in error && error.statusCode === 404))
                            throw error;
                    }
                }
                const publication =
                    view?.kind === "mapping-editor" || editor
                        ? await getDraftProjectScope({
                              db: tx,
                              userId,
                              target: {
                                  projectSlugId:
                                      row.projectSlugId,
                              },
                          })
                        : undefined;
                const preview =
                    view?.kind === "mapping-preview" &&
                    row.canManageProject &&
                    draft.content.conversationType === "polis"
                        ? await readMappingPracticePreview({
                              db: tx,
                              draft,
                              content: draft.content,
                              project: row.practiceProject,
                              presentationOptions: view.presentation,
                          })
                        : undefined;
                const { content } = draft;
                const settings: z.infer<typeof Dto.conversationDraftSettings> =
                    {
                        preModerationEnabledOverride:
                            content.conversationType === "prioritizing" &&
                            content.prioritizationType === "qv"
                                ? undefined
                                : (content.preModerationEnabledOverride ??
                                  null),
                        participation:
                            content.participationModeSettingsSource ===
                                "conversation_override" &&
                            content.participationMode !== undefined
                                ? {
                                      participationModeSettingsSource:
                                          "conversation_override",
                                      participationMode:
                                          content.participationMode,
                                  }
                                : {
                                      participationModeSettingsSource:
                                          "project_inherited",
                                  },
                        language:
                            content.languageSettingsSource ===
                                "conversation_override" &&
                            content.multilingualSetting !== undefined
                                ? {
                                      languageSettingsSource:
                                          "conversation_override",
                                      multilingualSetting:
                                          content.multilingualSetting,
                                  }
                                : {
                                      languageSettingsSource:
                                          "project_inherited",
                                  },
                        surveyConfig: content.surveyConfig ?? null,
                        isIndexed: content.isIndexed ?? true,
                        shareWhenClosed: content.shareWhenClosed ?? true,
                        conversationEmailUpdateEnabledOverride:
                            content.conversationEmailUpdateEnabledOverride ??
                            null,
                    };
                return {
                    kind: "draft",
                    editorSettings: publication && row.canManageProject ? {
                        settings,
                        projectParticipationMode: practiceProject.participationMode,
                        defaults: await readConversationSettingsDefaults({ db: tx, userId, projectId: practiceProject.id }),
                    } : undefined,
                    hasPlannedSource: typeof splitDraftDocument(row.draft.content).content.sourceDraftSlugId === "string",
                    ...(publication && {
                        publicationOwners: publication.owners.map(
                            ({ organizationSlugId, organizationName }) => ({
                                organizationSlugId,
                                name: organizationName,
                            }),
                        ),
                    }),
                    draftSlugId: row.draftSlugId,
                    draft,
                    prioritizingDocument: editor && editor.kind !== "gathering"
                        ? row.draft.content
                        : undefined,
                    mappingSeeds: view?.kind === "mapping-editor" && draft.content.conversationType === "polis"
                        ? readMappingDraftSeeds({
                              draftSlugId: row.draftSlugId,
                              document: row.draft.content,
                              seeds: draft.content.seedOpinionList ?? [],
                          })
                        : undefined,
                    preview,
                    gatheringSource,
                    communityResultsVisibility: readDraftCommunityResultsVisibility(row.draft.content),
                    practiceProject: presentation && {
                        title: presentation.title,
                        bannerGradient: presentation.bannerGradient,
                        bannerImageUrl: presentation.bannerImageUrl,
                        preModerationEnabled: presentation.preModerationEnabled,
                        emailUpdatesEnabled: presentation.emailUpdatesEnabled,
                        survey: presentation.survey,
                    },
                    projectSlugId: row.canManageProject
                        ? row.projectSlugId
                        : undefined,
                } as const;
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
    }

    async function hasGatheringSourceAccess({
        tx,
        userId,
        draftId,
        selection,
        hasReview,
    }: {
        tx: PostgresTransaction;
        userId: string;
        draftId: string;
        selection: DraftLinkedConversation | undefined;
        hasReview: boolean;
    }) {
        if (selection?.sourceType !== "gathering") return true;
        const row = (
            await tx
                .select({ sourceId: conversationTable.id })
                .from(draftTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, draftTable.projectId),
                )
                .innerJoin(
                    conversationTable,
                    eq(conversationTable.projectId, projectTable.id),
                )
                .where(
                    managedLinkedSource({
                        db: tx,
                        draftId,
                        userId,
                        sourceConversationSlugId:
                            selection.sourceConversationSlugId,
                    }),
                )
        ).at(0);
        if (!row) return false;
        if (!hasReview) return true;
        if (
            !selection.selectedResponses ||
            !(await gatheringSelectionIsCurrent({
                db: tx,
                sourceId: row.sourceId,
                versions: selection.selectedResponses.map(
                    (pin) => pin.sourceVersion,
                ),
            }))
        )
            throw httpErrors.conflict(
                "The selected Gathering responses have changed",
            );
        return true;
    }

    async function mutate({
        request,
        userId,
        turnstileToken,
        change,
        requiredMethod,
        database = primary,
    }: GenerationRequest<
        | DraftMutation
        | z.infer<typeof Dto.saveMappingDraftRequest>
        | z.infer<typeof Dto.saveGatheringDraftRequest>
        | z.infer<typeof Dto.discardGatheringDraftRequest>
        | z.infer<typeof Dto.saveComparisonDraftRequest>
        | z.infer<typeof Dto.saveQvDraftRequest>
        | z.infer<typeof Dto.saveConversationDraftSettingsRequest>
        | z.infer<typeof Dto.saveLinkedDraftReviewRequest>
    > & { change: DraftChange; requiredMethod?: "gathering" | "qv" | "comparisons"; database?: PostgresJsDatabase }) {
        const requiredPrioritizationType =
            requiredMethod === "qv" || requiredMethod === "comparisons"
                ? requiredMethod
                : undefined;
        const project = (
            await database
                .select({
                    projectId: draftTable.projectId,
                    draftId: draftTable.id,
                    draftSlugId: draftTable.slugId,
                    projectSlugId: projectTable.slugId,
                })
                .from(draftTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, draftTable.projectId),
                )
                .where(
                    and(
                        "draftSlugId" in request
                            ? eq(draftTable.slugId, request.draftSlugId)
                            : eq(draftTable.id, request.draftId),
                        activeDraft,
                        requiredMethod === undefined
                            ? undefined
                            : eq(draftTable.conversationType, requiredMethod === "gathering" ? "gathering" : "prioritizing"),
                        canAccessProject({ db: database, userId }),
                    ),
                )
        ).at(0);
        if (project === undefined) throw draftNotFound();
        const { draftId } = project;
        const settings =
            change.kind === "save"
                ? prepareDraftContent(change.content)
                : undefined;
        const prioritizingEdit =
            change.kind === "qv" || change.kind === "comparisons"
                ? change.edit
                : undefined;
        const edits = prepareLinkedPrioritizingItemEdits(
            change.kind === "save"
                ? change.edits
                : change.kind === "review" && change.change.kind === "item"
                  ? [change.change.edit]
                  : prioritizingEdit?.linkedPrioritizingItemEdits,
        );
        const reviews = prepareMappingSuggestionReviews(
            change.kind === "save"
                ? change.reviews
                : change.kind === "review" && change.change.kind === "suggestion"
                  ? [change.change.review]
                  : change.kind === "mapping" && change.edit.kind === "batch"
                    ? change.edit.mappingSuggestionReviews
                    : undefined,
        );
        const generationVerified = await verifyGeneration(turnstileToken);
        return await database.transaction(async (tx) => {
            const { projectSlug } = await lockDraftProject({
                tx,
                userId,
                target: project,
            });
            const state = await lockDraft({
                tx,
                draftId,
                includeContent: change.kind !== "discard" || requiredPrioritizationType !== undefined,
            });
            if (state.publishedAt !== null) throw draftNotFound();
            if (requiredPrioritizationType !== undefined) {
                const stored = splitDraftDocument(state.content);
                if (requiredPrioritizationType === "comparisons") {
                    if (!comparisonDraftContent({
                        content: readDraftContent({
                            conversationType: state.conversationType,
                            content: stored.content,
                        }),
                    })) throw draftNotFound();
                } else if (
                    stored.content.prioritizationType !== requiredPrioritizationType
                ) {
                    throw draftNotFound();
                }
            }
            checkRevision({
                revision: state.revision,
                expectedRevision: request.expectedRevision,
            });
            if (
                settings !== undefined &&
                settings.conversationType !== state.conversationType
            ) {
                throw httpErrors.badRequest(
                    "Conversation draft type cannot change",
                );
            }
            if (settings?.conversationEmailUpdateEnabledOverride)
                await requireDraftEmailSetting({
                    tx,
                    userId,
                    projectId: project.projectId,
                    override: true,
                });
            const now = new Date();
            const before = change.kind === "discard" ? undefined : splitDraftDocument(state.content);
            const planned = before?.content.sourceDraftSlugId;
            const editingStoredSelection =
                (change.kind !== "save" || change.selection === undefined) &&
                (edits.size > 0 ||
                    reviews.size > 0 ||
                    prioritizingEdit?.removedLinkedVersions !== undefined);
            if (editingStoredSelection) {
                const selection = before?.linkedConversation;
                if (!selection) throw draftNotFound();
                const source = await lockManagedLinkedSource({
                    tx, userId, draftId, selection, lock: "share",
                });
                await resolveCurrentVersionPins({
                    tx, conversationId: source.conversationId, selection,
                });
            }
            let document: Record<string, unknown> = requiredPrioritizationType !== undefined && change.kind === "discard"
                ? { prioritizationType: requiredPrioritizationType }
                : {};
            let gatheringSource: Awaited<ReturnType<typeof readGatheringDraftSource>> | undefined;
            let generation =
                state.conversationType === "polis"
                    ? (
                          await tx
                              .select(generationColumnsFor(userId))
                              .from(jobs)
                              .where(activeGeneration(draftId))
                      ).at(0)
                    : undefined;
            if (
                generation &&
                !(await tx.$count(
                    projectTable,
                    and(
                        eq(projectTable.id, project.projectId),
                        canAccessProject({
                            db: tx,
                            userId,
                            roles: draftSourceManagementRoles,
                        }),
                    ),
                ))
            )
                throw draftNotFound();
            if (change.kind === "mapping") {
                const stored = splitDraftDocument(state.content);
                const content = readDraftContent({
                    conversationType: state.conversationType,
                    content: stored.content,
                });
                if (content.conversationType !== "polis") throw draftNotFound();
                document = editMappingDraftDocument({
                    draftSlugId: project.draftSlugId,
                    document: state.content,
                    seeds: content.seedOpinionList ?? [],
                    edit: change.edit,
                });
                if (reviews.size)
                    document.mappingSuggestions = applyMappingSuggestionReviews(
                        {
                            suggestions: stored.mappingSuggestions,
                            reviews,
                        },
                    );
            } else if (change.kind === "gathering") {
                const stored = splitDraftDocument(state.content);
                const content = readDraftContent({
                    conversationType: state.conversationType,
                    content: stored.content,
                });
                if (content.conversationType !== "gathering") throw draftNotFound();
                const {
                    conversationTitle,
                    conversationBody,
                    responseSetup,
                    allowNewResponses,
                    responseVisibility,
                    communityResultsVisibility,
                    closeSourceOnPublish,
                    participation,
                    languageChoice,
                } = change.edit;
                const link = stored.linkedConversation;
                if (link?.sourceType === "gathering") {
                    gatheringSource = await readGatheringDraftSource({
                        tx, userId, draftId, selection: link, lock: "share",
                    });
                    if (communityResultsVisibility !== undefined)
                        throw httpErrors.badRequest("Linked Gathering visibility uses its source settings");
                    if (responseVisibility === "everyone" && gatheringSource.responseVisibility === "facilitators")
                        throw httpErrors.forbidden("Private source responses cannot become public copies");
                } else if (content.gathering?.gatheringMode === "amend" && typeof planned !== "string") {
                    throw draftNotFound();
                }
                const responseFormat =
                    content.gathering?.gatheringMode === "new"
                        ? content.gathering.responseFormat
                        : undefined;
                const amendment = gatheringSource !== undefined || typeof planned === "string";
                if (!amendment && allowNewResponses !== undefined)
                    throw httpErrors.badRequest("Only amendments can change who may submit responses");
                if (amendment && responseSetup)
                    throw httpErrors.badRequest("Amendments inherit their response format");
                const visibility = communityResultsVisibility === undefined
                    ? (responseVisibility ?? content.gathering?.responseVisibility)
                    : gatheringSourceVisibility(communityResultsVisibility);
                document = {
                    ...stored.content,
                    ...(change.edit.preModerationEnabledOverride !== undefined && {
                        preModerationEnabledOverride: change.edit.preModerationEnabledOverride,
                    }),
                    communityResultsVisibility:
                        communityResultsVisibility ??
                        readDraftCommunityResultsVisibility(stored.content),
                    ...(conversationTitle === undefined ? {} : { conversationTitle }),
                    ...(conversationBody === undefined
                        ? {}
                        : { conversationBody: normalizeUserRichTextHtml(conversationBody) }),
                    ...(participation === undefined ? {} : {
                        participationModeSettingsSource: participation.participationModeSettingsSource,
                        participationMode: participation.participationModeSettingsSource === "conversation_override"
                            ? participation.participationMode : undefined,
                    }),
                    ...(languageChoice === undefined ? {} : {
                        languageSettingsSource: languageChoice.source,
                        multilingualSetting: languageChoice.source === "conversation_override" ? languageChoice.setting : undefined,
                    }),
                    ...(link && gatheringSource ? {
                        linkedConversation: {
                            ...link, closeSourceOnPublish: closeSourceOnPublish ?? link.closeSourceOnPublish,
                        },
                    } : {}),
                    gathering: amendment
                        ? {
                              gatheringMode: "amend",
                              responseVisibility: visibility,
                              allowNewResponses: allowNewResponses ?? content.gathering?.allowNewResponses ?? false,
                          }
                        : {
                              gatheringMode: "new",
                              responseVisibility: visibility,
                              responseFormat: responseSetup?.responseFormat ?? responseFormat,
                          },
                };
                if (gatheringSource && closeSourceOnPublish !== undefined)
                    gatheringSource.closeSourceOnPublish = closeSourceOnPublish;
            } else if (change.kind === "settings") {
                const { content, linkedConversation, linkedPrioritizingItems, mappingSuggestions } =
                    splitDraftDocument(state.content);
                document = { ...content, linkedConversation, linkedPrioritizingItems, mappingSuggestions };
            } else if (change.kind === "qv" || change.kind === "comparisons") {
                const stored = splitDraftDocument(state.content);
                const content = readDraftContent({
                    conversationType: state.conversationType,
                    content: stored.content,
                });
                if (
                    content.conversationType !== "prioritizing" ||
                    (content.prioritizationType !== "qv" &&
                        !comparisonDraftContent({ content })) ||
                    (change.edit.switchTo === undefined &&
                        (content.prioritizationType === "qv") !==
                            (change.kind === "qv"))
                )
                    throw draftNotFound();
                const {
                    items,
                    itemOrder,
                    conversationBody,
                    conversationTitle,
                } = change.edit;
                const { seedItems, draftSeedSlugIds } =
                    applyDraftSeedItemChanges({
                        draftSlugId: project.draftSlugId,
                        document: state.content,
                        seeds: prioritizingDraftSeedItems(content),
                        items,
                        itemOrder,
                    });
                // Keep the link and seed identities, but replace method-specific
                // fields rather than merging incompatible configurations.
                const common = {
                    ...sharedPrioritizingFields(content),
                    conversationTitle:
                        conversationTitle ?? content.conversationTitle,
                    conversationBody:
                        conversationBody === undefined
                            ? content.conversationBody
                            : (conversationBody ?? undefined),
                };
                let prepared: DraftContent;
                if (change.kind === "qv") {
                    prepared = prepareDraftContent({
                        ...common,
                        prioritizationType: "qv",
                        creditPricing: "quadratic",
                        allowOpposition:
                            change.edit.allowOpposition ??
                            (content.prioritizationType === "qv"
                                ? content.allowOpposition
                                : undefined),
                        seedStatements: seedItems.map((content) => ({
                            content,
                        })),
                    });
                } else {
                    const previous =
                        content.prioritizationType === "comparisons"
                            ? content
                            : undefined;
                    const edit = change.edit;
                    if (
                        edit.switchTo &&
                        edit.comparisonMethod &&
                        edit.switchTo !== edit.comparisonMethod
                    )
                        throw httpErrors.badRequest(
                            "Conflicting comparison methods",
                        );
                    prepared = prepareDraftContent({
                        ...common,
                        prioritizationType: "comparisons",
                        comparisonMethod:
                            edit.switchTo ??
                            edit.comparisonMethod ??
                            previous?.comparisonMethod,
                        allowParticipantStatements:
                            edit.allowParticipantStatements ??
                            previous?.allowParticipantStatements,
                        preModerationEnabledOverride:
                            edit.preModerationEnabledOverride === undefined
                                ? content.preModerationEnabledOverride
                                : edit.preModerationEnabledOverride,
                        seedOpinionList: seedItems,
                    });
                }
                const retained = removeLinkedPrioritizingItems({
                    selection: stored.linkedConversation,
                    items: stored.linkedPrioritizingItems,
                    versions: change.edit.removedLinkedVersions,
                });
                const { conversationType: _type, ...draftContent } =
                    linkedDraftContent({
                        content: prepared,
                        linkedConversation: retained.selection,
                        savingSettings: true,
                    });
                document = {
                    communityResultsVisibility:
                        change.edit.communityResultsVisibility ??
                        (change.kind === "qv" || content.prioritizationType === "qv"
                            ? qvDraftVisibility(stored.content)
                            : stored.content.communityResultsVisibility),
                    linkedConversation: retained.selection,
                    linkedPrioritizingItems: applyLinkedPrioritizingItemEdits({
                        items: retained.items,
                        edits,
                    }),
                    ...draftContent,
                    draftSeedSlugIds,
                };
            } else if (change.kind !== "discard") {
                const stored = splitDraftDocument(state.content);
                const draftContent =
                    settings ??
                    readDraftContent({
                        conversationType: state.conversationType,
                        content: stored.content,
                    });
                // Pin-only drafts from before document generation hydrate on the next save.
                const pinsToHydrate =
                    (state.conversationType === "prioritizing" &&
                        stored.linkedPrioritizingItems === undefined) ||
                    (state.conversationType === "polis" &&
                        !generation &&
                        stored.mappingSuggestions === undefined)
                        ? stored.linkedConversation
                        : undefined;
                const selection =
                    change.selection === undefined
                        ? pinsToHydrate
                        : change.selection;
                if (change.kind === "link" && "draftSlugId" in request &&
                    (draftContent.conversationType === "gathering" && selection === null) !==
                        (change.standaloneFormat !== undefined))
                    throw httpErrors.badRequest("A standalone Gathering needs its own response format");
                if (
                    selection === undefined &&
                    change.kind !== "review" &&
                    state.conversationType === "polis" &&
                    !(await hasGatheringSourceAccess({
                        tx,
                        draftId,
                        userId,
                        selection: stored.linkedConversation,
                        hasReview: stored.mappingSuggestions !== undefined,
                    }))
                )
                    throw draftNotFound();
                const resolved =
                    selection === undefined
                        ? { ...stored, generation }
                        : await resolveSelection({
                              tx,
                              generationVerified,
                              draftId,
                              userId,
                              projectId: project.projectId,
                              draftContent,
                              selection,
                              previous: stored,
                              generation,
                          });
                generation = resolved.generation;
                const {
                    linkedConversation,
                    linkedPrioritizingItems,
                    mappingSuggestions,
                } = resolved;
                const linkedContent =
                    linkedDraftContent({
                        content: draftContent,
                        linkedConversation,
                        savingSettings: change.kind === "save",
                        standaloneFormat: change.kind === "link" ? change.standaloneFormat : undefined,
                        replacedGatheringSource:
                            selection !== undefined &&
                            (typeof planned === "string" || stored.linkedConversation
                                ?.sourceConversationSlugId !==
                                linkedConversation?.sourceConversationSlugId),
                    });
                const { conversationType: _type, ...content } = linkedContent;
                document = {
                    ...content,
                    communityResultsVisibility: savedDraftVisibility({
                        content: linkedContent,
                        previous: stored.content,
                        unlinkingGathering: change.kind === "link" && change.standaloneFormat !== undefined,
                    }),
                    linkedConversation,
                    mappingSuggestions: applyMappingSuggestionReviews({
                        suggestions: mappingSuggestions,
                        reviews,
                    }),
                    linkedPrioritizingItems: applyLinkedPrioritizingItemEdits({
                        items: linkedPrioritizingItems,
                        edits,
                    }),
                };
                if (
                    state.conversationType === "polis" ||
                    state.conversationType === "prioritizing"
                ) {
                    const previous = readDraftContent({
                        content: stored.content,
                        conversationType: state.conversationType,
                    });
                    const next = readDraftContent({
                        content,
                        conversationType: state.conversationType,
                    });
                    const ids = retainMappingDraftSeedIds({
                        previous: readMappingDraftSeeds({
                            draftSlugId: project.draftSlugId,
                            document: state.content,
                            seeds:
                                previous.conversationType === "polis"
                                    ? (previous.seedOpinionList ?? [])
                                    : prioritizingDraftSeedItems(previous),
                        }),
                        next:
                            next.conversationType === "polis"
                                ? (next.seedOpinionList ?? [])
                                : prioritizingDraftSeedItems(next),
                    });
                    if (ids.length > 0) document.draftSeedSlugIds = ids;
                }
            } else if (generation) {
                await retireGatheringToPolisGeneration(tx, draftId);
                generation = undefined;
            }
            if (typeof planned === "string" && change.kind !== "discard") {
                const selection = change.kind === "save" || change.kind === "link" ? change.selection : undefined;
                // A planned link has no selected contributions yet. Only Mapping
                // sources permit turning on submissions in a comparison.
                const enablingSubmissions =
                    document.prioritizationType === "comparisons" &&
                    document.allowParticipantStatements === true &&
                    before?.content.allowParticipantStatements !== true;
                const source = selection === undefined && enablingSubmissions
                    ? await plannedSource({ tx, projectId: project.projectId, userId, sourceDraftSlugId: planned })
                    : undefined;
                if (selection === undefined) {
                    if (enablingSubmissions && source?.type !== "polis")
                        throw httpErrors.badRequest(
                            "This linked Prioritizing draft does not allow participant statements",
                        );
                    document.sourceDraftSlugId = planned;
                } else {
                    delete document.sourceDraftSlugId;
                }
            }
            if ("settings" in request && request.settings !== undefined) {
                document = await applyDraftSettings({
                    tx,
                    projectId: project.projectId,
                    userId,
                    document,
                    settings: request.settings,
                });
            }
            if (change.kind !== "discard") checkDraftDocument(document);
            const drafts = await tx
                .update(draftTable)
                .set({
                    revision: state.revision + 1,
                    updatedAt: now,
                    deletedAt: change.kind === "discard" ? now : undefined,
                    content: document,
                })
                .from(projectTable)
                .where(
                    and(
                        eq(draftTable.id, draftId),
                        eq(projectTable.id, draftTable.projectId),
                        canAccessProject({ db: tx, userId }),
                    ),
                )
                .returning(summaryColumns);
            const draft = drafts.at(0);
            if (draft === undefined) throw draftNotFound();
            if ("saveId" in request) {
                const inserted = await tx
                    .insert(receipt)
                    .values({
                        saveId: request.saveId,
                        userId,
                        draftId,
                        revision: draft.revision,
                    })
                    .onConflictDoNothing()
                    .returning({ saveId: receipt.saveId });
                if (!inserted.length)
                    throw httpErrors.conflict("Save reference already used");
            }
            return {
                draft: { ...draft, content: document },
                projectSlug,
                projectSlugId: project.projectSlugId,
                generation,
                gatheringSource,
            };
        });
    }

    async function save({
        request,
        userId,
        turnstileToken,
    }: GenerationRequest<z.infer<typeof Dto.saveConversationDraftRequest>>) {
        return toDraft(
            await mutate({
                request,
                userId,
                turnstileToken,
                change: {
                    kind: "save",
                    content: request.content,
                    selection: request.linkedConversation,
                    edits: request.linkedPrioritizingItemEdits,
                    reviews: request.mappingSuggestionReviews,
                },
            }),
        );
    }

    async function discard(
        params: AuthorizedRequest<DraftMutation> & { database?: PostgresTransaction },
    ): Promise<z.infer<typeof Dto.discardConversationDraftResponse>> {
        await mutate({ ...params, change: { kind: "discard" } });
        return { success: true };
    }

    async function discardGathering(
        params: AuthorizedRequest<z.infer<typeof Dto.discardGatheringDraftRequest>>,
    ): Promise<z.infer<typeof Dto.discardConversationDraftResponse>> {
        await mutate({ ...params, change: { kind: "discard" }, requiredMethod: "gathering" });
        return { success: true };
    }

    async function discardQv(
        params: AuthorizedRequest<z.infer<typeof Dto.discardQvDraftRequest>>,
    ): Promise<z.infer<typeof Dto.discardConversationDraftResponse>> {
        await mutate({ ...params, change: { kind: "discard" }, requiredMethod: "qv" });
        return { success: true };
    }

    async function discardComparison(
        params: AuthorizedRequest<z.infer<typeof Dto.discardComparisonDraftRequest>>,
    ): Promise<z.infer<typeof Dto.discardConversationDraftResponse>> {
        await mutate({ ...params, change: { kind: "discard" }, requiredMethod: "comparisons" });
        return { success: true };
    }

    async function setLinkedConversation({
        request,
        userId,
        turnstileToken,
    }: GenerationRequest<
        z.infer<typeof Dto.setDraftLinkedConversationRequest>
    >) {
        return toDraft(
            await mutate({
                request,
                userId,
                turnstileToken,
                change: { kind: "link", selection: request.linkedConversation },
            }),
        );
    }

    async function retryGatheringToPolisGeneration({
        request,
        userId,
        turnstileToken,
    }: GenerationRequest<
        | z.infer<typeof Dto.retryGatheringToPolisGenerationRequest>
        | z.infer<typeof Dto.retryLinkedDraftGenerationRequest>
    >) {
        // A failed job can outlive the rollout that enabled paid generation.
        if (!gatheringToPolisConfig)
            throw httpErrors.conflict("Mapping generation is disabled");
        const generationVerified = await verifyGeneration(turnstileToken);
        return await primary.transaction(async (tx) => {
            const { expectedRevision, generationId } = request;
            const state = (
                await tx
                    .select({
                        draftId: draftTable.id,
                        content: draftTable.content,
                        revision: draftTable.revision,
                    })
                    .from(draftTable)
                    .innerJoin(
                        projectTable,
                        eq(projectTable.id, draftTable.projectId),
                    )
                    .where(
                        and(
                            "draftSlugId" in request ? eq(draftTable.slugId, request.draftSlugId) : eq(draftTable.id, request.draftId),
                            activeDraft,
                            canAccessProject({
                                db: tx,
                                userId,
                                roles: draftSourceManagementRoles,
                            }),
                        ),
                    )
                    .for("update", { of: draftTable })
            ).at(0);
            if (!state) throw draftNotFound();
            const { draftId } = state;
            const link = splitDraftDocument(state.content).linkedConversation;
            if (link?.sourceType !== "gathering" || !link.selectedResponses)
                throw draftNotFound();
            const source = await lockManagedLinkedSource({
                tx,
                draftId,
                userId,
                selection: link,
                lock: "share",
            });
            checkRevision({ revision: state.revision, expectedRevision });
            if (
                !(await gatheringSelectionIsCurrent({
                    db: tx,
                    sourceId: source.conversationId,
                    versions: link.selectedResponses.map(
                        (pin) => pin.sourceVersion,
                    ),
                }))
            )
                throw httpErrors.conflict(
                    "The selected Gathering responses have changed",
                );
            return await retryFailedGatheringToPolisGeneration({
                tx,
                userId,
                generationVerified,
                draftId,
                generationId,
            });
        });
    }

    async function resolveSelection({
        tx,
        generationVerified,
        draftId,
        userId,
        projectId,
        draftContent,
        selection,
        previous,
        generation,
    }: {
        tx: PostgresTransaction;
        generationVerified: boolean;
        draftId: string;
        userId: string;
        projectId: number;
        draftContent: DraftContent;
        selection: DraftLinkedConversation | null;
        previous: ReturnType<typeof splitDraftDocument>;
        generation: GenerationRow | undefined;
    }) {
        if (selection === null) {
            if (generation) await retireGatheringToPolisGeneration(tx, draftId);
            return {
                generation: undefined,
                linkedConversation: undefined,
                linkedPrioritizingItems: undefined,
                mappingSuggestions: undefined,
            };
        }
        const source = await lockManagedLinkedSource({
            tx,
            draftId,
            userId,
            selection,
            lock: "share",
        });
        const sameSource =
            previous.linkedConversation?.sourceConversationSlugId ===
                selection.sourceConversationSlugId &&
            previous.linkedConversation.sourceType === selection.sourceType;
        const { generationAction, ...resolved } =
            await resolveDraftLinkedConversation({
                tx,
                conversationId: source.conversationId,
                targetType: draftContent.conversationType,
                targetTitle: draftContent.conversationTitle,
                sourceTitle: source.title,
                selection,
                previous: sameSource ? previous : undefined,
                generationStatus: sameSource ? generation?.status : undefined,
                generateAsynchronously: gatheringToPolisConfig !== undefined,
            });
        if (generationAction === "keep") return { ...resolved, generation };
        if (generation) await retireGatheringToPolisGeneration(tx, draftId);
        if (generationAction === "retire")
            return { ...resolved, generation: undefined };
        if (!gatheringToPolisConfig)
            throw new Error("Missing Mapping generation configuration");
        return {
            ...resolved,
            generation: await enqueueGatheringToPolisGeneration({
                tx,
                generationVerified,
                draftId,
                userId,
                projectId,
                sourceId: source.conversationId,
                context: {
                    protocol: 1,
                    ...gatheringToPolisConfig,
                    sourceTitle: source.title,
                    sourceBody: source.body,
                    language: toUnionUndefined(source.sourceLanguageCode),
                },
            }),
        };
    }

    async function lockManagedLinkedSource({
        tx,
        draftId,
        userId,
        selection,
        lock,
    }: {
        tx: PostgresTransaction;
        draftId: string;
        userId: string;
        selection: DraftLinkedConversation;
        lock: "share" | "update" | undefined;
    }) {
        const query = tx
            .select({
                conversationId: conversationTable.id,
                slugId: conversationTable.slugId,
                title: conversationContentTable.title,
                body: conversationContentTable.body,
                sourceLanguageCode: conversationContentTable.sourceLanguageCode,
                gatheringConfigId: gatheringConfigTable.id,
                responseVisibility: gatheringConfigTable.responseVisibility,
            })
            .from(draftTable)
            .innerJoin(projectTable, eq(projectTable.id, draftTable.projectId))
            .innerJoin(
                conversationTable,
                eq(conversationTable.projectId, projectTable.id),
            )
            .innerJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
                ),
            )
            .leftJoin(gatheringConfigTable, eq(gatheringConfigTable.id, conversationTable.gatheringConfigId))
            .where(
                and(
                    managedLinkedSource({
                        db: tx,
                        userId,
                        draftId,
                        sourceConversationSlugId:
                            selection.sourceConversationSlugId,
                    }),
                    eq(
                        conversationTable.conversationType,
                        selection.sourceType,
                    ),
                ),
            );
        const sources = await (lock === undefined ? query : query.for(lock, { of: conversationTable }));
        const source = sources.at(0);
        if (source === undefined) throw draftNotFound();
        return source;
    }

    async function readGatheringDraftSource({
        tx, draftId, userId, selection, lock,
    }: {
        tx: PostgresTransaction;
        draftId: string;
        userId: string;
        selection: Extract<DraftLinkedConversation, { sourceType: "gathering" }>;
        lock?: "share";
    }) {
        const source = await lockManagedLinkedSource({ tx, draftId, userId, selection, lock });
        if (source.gatheringConfigId === null || source.responseVisibility === null)
            throw draftNotFound();
        return {
            conversationSlugId: source.slugId,
            eligibleResponseCount: await tx.$count(eligibleGatheringResponseVersions({
                db: tx, conversationId: source.conversationId,
            })),
            title: source.title,
            responseVisibility: source.responseVisibility,
            closeSourceOnPublish: selection.closeSourceOnPublish,
            responseFormat: await readGatheringFormat({ tx, configId: source.gatheringConfigId }),
        };
    }

    async function publish({
        request,
        userId,
        displayLanguage,
        bookmarkMethod = "polis",
    }: DraftPublicationRequest): Promise<z.infer<typeof Dto.publishConversationDraftResponse>> {
        const byBookmark = "draftSlugId" in request;
        const { expectedRevision } = request;
        const prioritizationType =
            bookmarkMethod === "qv" || bookmarkMethod === "comparisons"
                ? bookmarkMethod
                : undefined;
        const selectedOwner = byBookmark
            ? request.organizationSlugId
            : request.postAsOrganization;
        const draft = (
            await primary
                .select({
                    draftId: draftTable.id,
                    projectId: draftTable.projectId,
                    revision: draftTable.revision,
                    conversationType: draftTable.conversationType,
                    content: draftTable.content,
                    publishedAt: draftTable.publishedAt,
                    publishedConversationId: draftTable.publishedConversationId,
                })
                .from(draftTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, draftTable.projectId),
                )
                .where(
                    and(
                        byBookmark
                            ? and(
                                  eq(draftTable.slugId, request.draftSlugId),
                                   eq(
                                       draftTable.conversationType,
                                       bookmarkMethod === "qv" || bookmarkMethod === "comparisons"
                                           ? "prioritizing"
                                           : bookmarkMethod,
                                   ),
                                   prioritizationType !== undefined ? or(
                                       eq(sql<string>`${draftTable.content}->>'prioritizationType'`, prioritizationType),
                                      exists(primary.select({ id: conversationTable.id }).from(conversationTable).where(and(
                                          eq(conversationTable.id, draftTable.publishedConversationId),
                                           eq(conversationTable.prioritizationType, prioritizationType),
                                      ))),
                                  ) : undefined,
                              )
                            : eq(draftTable.id, request.draftId),
                        isNull(draftTable.deletedAt),
                        canAccessProject({ db: primary, userId }),
                    ),
                )
        ).at(0);
        if (draft === undefined) throw draftNotFound();
        checkRevision({ revision: draft.revision, expectedRevision });
        const { projectId, draftId } = draft;
        if (draft.publishedAt !== null) {
            return {
                success: true,
                ...(await replayPublication({
                    db: primary,
                    userId,
                    projectId,
                    publishedConversationId: draft.publishedConversationId,
                })),
            };
        }

        const scope = await getDraftProjectScope({
            db: primary,
            userId,
            target: { projectId },
        });
        if (selectedOwner === undefined && scope.owners.length > 1) {
            throw httpErrors.badRequest(
                "Select an owning organization for publication",
            );
        }
        const owner = scope.owners.find(
            (candidate) =>
                selectedOwner === undefined ||
                (byBookmark
                    ? candidate.organizationSlugId
                    : candidate.organizationSlug) === selectedOwner,
        );
        if (owner === undefined)
            throw httpErrors.forbidden(
                "Organization unavailable for publication",
            );
        const stored = splitDraftDocument(draft.content);
        const communityResultsVisibility =
            readDraftCommunityResultsVisibility(stored.content);
        const selection = stored.linkedConversation;
        if (byBookmark && bookmarkMethod === "comparisons" &&
            !comparisonDraftContent({
                content: readDraftContent({
                    content: stored.content,
                    conversationType: draft.conversationType,
                }),
            }))
            throw draftNotFound();
        if (stored.content.sourceDraftSlugId !== undefined)
            throw httpErrors.conflict("Start the source activity and review its contributions before publication");
        const linkedItems = stored.linkedPrioritizingItems;
        if (
            selection !== undefined &&
            draft.conversationType === "polis" &&
            stored.mappingSuggestions === undefined
        )
            throw httpErrors.conflict(
                "Save the draft to prepare the Mapping suggestions before publication",
            );
        if (
            draft.conversationType === "prioritizing" &&
            selection !== undefined &&
            linkedItems === undefined
        )
            throw httpErrors.conflict(
                "Save the draft to prepare the linked items before publication",
            );
        const content = linkedDraftContent({
            content: readDraftContent({
                content: stored.content,
                conversationType: draft.conversationType,
            }),
            linkedConversation: selection,
            savingSettings: true,
        });
        const projectLanguageSettings =
            content.languageSettingsSource === "conversation_override"
                ? undefined
                : await getProjectLanguageSettings({ db: primary, projectId });
        const publication = parseDraftPublication({
            content,
            linkedItems,
            mappingSuggestions: stored.mappingSuggestions,
            linkedConversation: selection,
            projectSlug: scope.project.projectSlug,
            postAsOrganization: owner.postAsOrganization ?? undefined,
            projectParticipationMode: scope.project.participationMode,
            projectLanguageSettings,
        });
        if (!publication.success) {
            return {
                success: false,
                failure: {
                    target: "draft",
                    reason: "invalid_configuration",
                    fields: [
                        ...new Set(
                            publication.error.issues.flatMap(({ path }) =>
                                path.length === 0
                                    ? []
                                    : [path.map(String).join(".")],
                            ),
                        ),
                    ],
                },
            };
        }

        // The bookmark editor promises full email reach. Vue's direct creation
        // and legacy publication flows also support partial reach.
        const inheritsEmail = publication.data.conversationEmailUpdateEnabledOverride === undefined;
        if (byBookmark &&
            (publication.data.conversationEmailUpdateEnabledOverride ?? scope.project.emailUpdatesEnabled) &&
            publication.data.participationMode !== "email_verification")
            return {
                success: false,
                failure: {
                    target: "draft",
                    reason: "invalid_configuration",
                    fields: ["conversationEmailUpdateEnabledOverride"],
                },
            };
        return await createConversation({
            request: publication.data,
            userId,
            displayLanguage,
            draft: {
                target: owner,
                projectLanguageSettings,
                linkedSourceType: selection?.sourceType,
                linkedItemCount: linkedItems?.length ?? 0,
                async claim(tx) {
                    const lockedScope = await getDraftProjectScope({
                        db: tx,
                        userId,
                        target: { projectId },
                    });
                    const lockedOwner = lockedScope.owners.find(
                        (candidate) =>
                            candidate.organizationId === owner.organizationId,
                    );
                    if (lockedOwner === undefined) {
                        throw httpErrors.forbidden(
                            "Organization unavailable for publication",
                        );
                    }
                    const state = await lockDraft({
                        tx,
                        draftId,
                        includeContent: false,
                    });
                    checkRevision({ revision: state.revision, expectedRevision });
                    if (state.publishedAt !== null) {
                        return {
                            kind: "already_published",
                            ...(await replayPublication({
                                db: tx,
                                userId,
                                projectId,
                                publishedConversationId:
                                    state.publishedConversationId,
                            })),
                        };
                    }
                    if (
                        lockedOwner.organizationSlug !==
                            owner.organizationSlug ||
                        (selectedOwner === undefined &&
                            lockedScope.owners.length > 1)
                    ) {
                        throw httpErrors.conflict(
                            "Publication organizations changed; retry publication",
                        );
                    }
                    const modeChanged =
                        publication.data.participationModeSettingsSource ===
                            "project_inherited" &&
                        lockedScope.project.participationMode !==
                            publication.data.participationMode;
                    const languagesChanged =
                        projectLanguageSettings !== undefined &&
                        !sameProjectLanguageSettings({
                            before: projectLanguageSettings,
                            after: await getProjectLanguageSettings({
                                db: tx,
                                projectId,
                            }),
                        });
                    const emailChanged = byBookmark && inheritsEmail &&
                        lockedScope.project.emailUpdatesEnabled !== scope.project.emailUpdatesEnabled;
                    if (modeChanged || languagesChanged || emailChanged) {
                        throw httpErrors.conflict(
                            "Project settings changed; retry publication",
                        );
                    }
                    return {
                        kind: "publish",
                        source:
                            selection === undefined
                                ? undefined
                                : await lockPublicationSource({
                                      tx,
                                      userId,
                                      draftId,
                                      selection,
                                      targetType: draft.conversationType,
                                      items: linkedItems ?? [],
                                  }),
                        async complete(conversationId) {
                            if (content.preModerationEnabledOverride != null &&
                                !(content.conversationType === "prioritizing" && content.prioritizationType === "qv"))
                                await tx.update(conversationTable)
                                    .set({preModerationEnabledOverride:content.preModerationEnabledOverride})
                                    .where(eq(conversationTable.id,conversationId));
                            if (
                                (content.conversationType !== "gathering" || content.gathering?.gatheringMode === "new") &&
                                communityResultsVisibility !== undefined
                            ) {
                                await tx
                                    .update(conversationTable)
                                    .set({
                                        communityResultsVisibility,
                                    })
                                    .where(eq(conversationTable.id, conversationId));
                            }
                            if (state.conversationType === "polis")
                                await retireGatheringToPolisGeneration(
                                    tx,
                                    draftId,
                                );
                            const now = new Date();
                            const completed = await tx
                                .update(draftTable)
                                .set({
                                    publishedConversationId: conversationId,
                                    publishedAt: now,
                                    updatedAt: now,
                                    content: {},
                                })
                                .from(projectTable)
                                .where(
                                    and(
                                        eq(draftTable.id, draftId),
                                        eq(
                                            projectTable.id,
                                            draftTable.projectId,
                                        ),
                                        isNull(projectTable.deletedAt),
                                        exists(
                                            eligibleOwners({
                                                db: tx,
                                                userId,
                                                organizationId:
                                                    owner.organizationId,
                                                roles:
                                                    selection === undefined
                                                        ? createRoles
                                                        : draftSourceManagementRoles,
                                            }),
                                        ),
                                    ),
                                )
                                .returning({ id: draftTable.id });
                            if (!completed.length) throw draftNotFound();
                        },
                    };
                },
            },
        });
    }

    async function lockPublicationSource({
        tx,
        userId,
        draftId,
        selection,
        items,
        targetType,
    }: {
        tx: PostgresTransaction;
        userId: string;
        draftId: string;
        selection: DraftLinkedConversation;
        items: StoredLinkedPrioritizingItem[];
        targetType: DraftContent["conversationType"];
    }): Promise<DraftPublicationSource> {
        const source = await lockManagedLinkedSource({
            tx,
            draftId,
            userId,
            selection,
            lock: "update",
        });
        if (targetType === "gathering") {
            if (
                selection.sourceType !== "gathering" ||
                selection.selectedResponses !== undefined
            )
                throw httpErrors.conflict(
                    "Invalid source for a linked Gathering amendment",
                );
            return {
                ...source,
                type: selection.sourceType,
                closeSourceOnPublish: selection.closeSourceOnPublish,
                itemOrigins: [],
            };
        }
        if (
            selection.sourceType === "gathering" &&
            selection.selectedResponses === undefined
        )
            throw httpErrors.conflict(
                "The draft has no pinned response selection",
            );
        const { pins } = await resolveCurrentVersionPins({
            tx,
            conversationId: source.conversationId,
            selection,
        });
        if (targetType === "polis") {
            if (selection.sourceType !== "gathering")
                throw httpErrors.conflict(
                    "Mapping requires a Gathering source",
                );
            return {
                ...source,
                type: selection.sourceType,
                closeSourceOnPublish: selection.closeSourceOnPublish,
                itemOrigins: [],
            };
        }
        if (pins.length !== items.length)
            throw httpErrors.conflict(
                "Linked items changed; refresh the draft selection",
            );
        return {
            ...source,
            type: selection.sourceType,
            closeSourceOnPublish: selection.closeSourceOnPublish,
            itemOrigins: pins.map((pin, index) => {
                const item = items.at(index);
                if (item?.sourceVersion !== pin.sourceVersion)
                    throw httpErrors.conflict(
                        "Linked items changed; refresh the draft selection",
                    );
                return {
                    kind: linkedItemOriginKind(item),
                    version:
                        selection.sourceType === "polis"
                            ? { opinionContentId: pin.contentId }
                            : { gatheringResponseContentId: pin.contentId },
                };
            }),
        };
    }

    async function listLinkedConversations({
        userId,
        request: { draftId, beforeId, limit },
    }: AuthorizedRequest<
        z.infer<typeof Dto.listLinkedConversationsRequest>
    >): Promise<z.infer<typeof Dto.listLinkedConversationsResponse>> {
        const candidates = primary
            .select({
                id: conversationTable.id,
                conversationSlugId: conversationTable.slugId,
                conversationType: conversationTable.conversationType,
                conversationTitle: conversationContentTable.title,
                sourceLanguageCode: conversationContentTable.sourceLanguageCode,
                isClosed: conversationTable.isClosed,
            })
            .from(conversationTable)
            .innerJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
                ),
            )
            .where(
                and(
                    eq(conversationTable.projectId, draftTable.projectId),
                    publishedSource,
                    or(
                        eq(conversationTable.conversationType, "gathering"),
                        and(
                            eq(conversationTable.conversationType, "polis"),
                            eq(draftTable.conversationType, "prioritizing"),
                        ),
                    ),
                    beforeId === undefined
                        ? undefined
                        : lt(conversationTable.id, beforeId),
                ),
            )
            .orderBy(desc(conversationTable.id))
            .limit(limit + 1)
            .as("linked_candidates");
        // The outer draft distinguishes an empty result from missing management access.
        const rows = await primary
            .select({ source: getColumns(candidates) })
            .from(draftTable)
            .innerJoin(projectTable, eq(projectTable.id, draftTable.projectId))
            .leftJoinLateral(candidates, sql`true`)
            .where(
                and(
                    eq(draftTable.id, draftId),
                    activeDraft,
                    canAccessProject({
                        db: primary,
                        userId,
                        roles: draftSourceManagementRoles,
                    }),
                ),
            )
            .orderBy(desc(candidates.id));
        if (!rows.length) throw draftNotFound();
        const page = rows.slice(0, limit);
        return {
            conversations: page.flatMap(({ source }) => {
                if (source === null) return [];
                if (
                    source.conversationType !== "gathering" &&
                    source.conversationType !== "polis"
                )
                    throw new Error(
                        "Unexpected linked conversation source type",
                    );
                const {
                    conversationSlugId,
                    conversationTitle,
                    sourceLanguageCode,
                    conversationType,
                    isClosed,
                } = source;
                return [
                    {
                        conversationSlugId,
                        conversationTitle,
                        sourceLanguageCode:
                            toUnionUndefined(sourceLanguageCode),
                        conversationType,
                        isClosed,
                    },
                ];
            }),
            nextBeforeId:
                rows.length > limit ? page.at(-1)?.source?.id : undefined,
        };
    }

    async function listLinkedGatheringResponses({
        userId,
        request: { draftId, sourceConversationSlugId, beforeId, limit },
    }: AuthorizedRequest<
        z.infer<typeof Dto.listLinkedGatheringResponsesRequest>
    >): Promise<z.infer<typeof Dto.listLinkedGatheringResponsesResponse>> {
        // Authorize and read the current versions, answers and format in the same snapshot.
        return await primary.transaction(
            async (tx) => {
                const sources = await tx
                    .select({
                        conversationId: conversationTable.id,
                        configId: gatheringConfigTable.id,
                    })
                    .from(draftTable)
                    .innerJoin(
                        projectTable,
                        eq(projectTable.id, draftTable.projectId),
                    )
                    .innerJoin(
                        conversationTable,
                        eq(conversationTable.projectId, projectTable.id),
                    )
                    .innerJoin(
                        gatheringConfigTable,
                        eq(
                            gatheringConfigTable.id,
                            conversationTable.gatheringConfigId,
                        ),
                    )
                    .where(
                        and(
                            managedLinkedSource({
                                db: tx,
                                draftId,
                                userId,
                                sourceConversationSlugId,
                            }),
                            inArray(draftTable.conversationType, [
                                "polis",
                                "prioritizing",
                            ]),
                            eq(conversationTable.conversationType, "gathering"),
                        ),
                    );
                const source = sources.at(0);
                if (source === undefined) throw draftNotFound();
                return await readGatheringSourcePage({ tx, ...source, beforeId, limit });
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
    }

    async function listLinkedMappingOpinions({
        userId,
        request: { draftId, sourceConversationSlugId, after, limit },
    }: AuthorizedRequest<
        z.infer<typeof Dto.listLinkedMappingOpinionsRequest>
    >) {
        return await primary.transaction(
            async (tx) => {
                const sources = await tx
                    .select({ conversationId: conversationTable.id })
                    .from(draftTable)
                    .innerJoin(
                        projectTable,
                        eq(projectTable.id, draftTable.projectId),
                    )
                    .innerJoin(
                        conversationTable,
                        eq(conversationTable.projectId, projectTable.id),
                    )
                    .where(
                        and(
                            managedLinkedSource({
                                db: tx,
                                draftId,
                                userId,
                                sourceConversationSlugId,
                            }),
                            eq(draftTable.conversationType, "prioritizing"),
                            eq(conversationTable.conversationType, "polis"),
                        ),
                    );
                const source = sources.at(0);
                if (source === undefined) throw draftNotFound();
                return await readLinkedMappingOpinions({
                    tx,
                    conversationId: source.conversationId,
                    after,
                    limit,
                });
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
    }

    async function readLinkedReview({ userId, request: { draftSlugId } }: AuthorizedRequest<
        z.infer<typeof Dto.mappingDraftBookmark>
    >): Promise<z.infer<typeof Dto.readLinkedDraftReviewResponse>> {
        return await primary.transaction(async (tx) => {
            const row = (await tx.select({ draft: { ...summaryColumns, content: draftTable.content },
                projectId: projectTable.id, projectSlug: projectTable.slug, generation: generationColumnsFor(userId),
                canRetry: retryableGeneration.mapWith(Boolean) })
                .from(draftTable).innerJoin(projectTable, eq(projectTable.id, draftTable.projectId))
                .leftJoin(jobs, and(eq(jobs.draftId, draftTable.id), isNull(jobs.deletedAt)))
                .where(and(eq(draftTable.slugId, draftSlugId), activeDraft,
                    canAccessProject({ db: tx, userId, roles: draftSourceManagementRoles })))).at(0);
            if (!row) throw draftNotFound();
            const bookmark = { draftSlugId, revision: row.draft.revision };
            const planned = splitDraftDocument(row.draft.content).content.sourceDraftSlugId;
            if (typeof planned === "string") {
                const source = await plannedSource({ tx, projectId: row.projectId, userId, sourceDraftSlugId: planned });
                return { ...bookmark, review: { kind: "planned", sourceDraftSlugId: planned,
                    sourceType: source?.type === "gathering" || source?.type === "polis" ? source.type : undefined,
                    sourceTitle: source?.publishedTitle ?? source?.title ?? undefined,
                    sourceConversationSlugId: source?.publishedSlugId ?? undefined, unavailable: !source } };
            }
            const draft = toDraft(row);
            const selection = draft.linkedConversation;
            if (!selection) return { ...bookmark, review: { kind: "none" } };
            try {
                const source = await lockManagedLinkedSource({ tx, userId, draftId: draft.id, selection, lock: undefined });
                const base = { kind: "selected" as const, sourceTitle: source.title, selection };
                try {
                    if (draft.content.conversationType !== "gathering")
                        await resolveCurrentVersionPins({ tx, conversationId: source.conversationId, selection });
                } catch (error) {
                    if (error instanceof Error && "statusCode" in error && error.statusCode === 409)
                        return { ...bookmark, review: { ...base, needsRefresh: true } };
                    throw error;
                }
                return { ...bookmark, review: { ...base, needsRefresh: false,
                    linkedItems: draft.linkedPrioritizingItems, mappingSuggestions: draft.mappingSuggestions,
                    mappingGeneration: draft.mappingGeneration && {
                        ...draft.mappingGeneration,
                        canRetry: gatheringToPolisConfig !== undefined && row.canRetry,
                    } } };
            } catch (error) {
                if (error instanceof Error && "statusCode" in error && error.statusCode === 404)
                    return { ...bookmark, review: { kind: "source_unavailable" } };
                throw error;
            }
        }, { isolationLevel: "repeatable read", accessMode: "read only" });
    }

    return {
        readLinkedReview,
        async listWorkshopSources({ userId, request, displayLanguage }: AuthorizedRequest<
            z.infer<typeof Dto.getProjectConversationOrderRequest>> & { displayLanguage: SupportedDisplayLanguageCodes }) {
            return await listWorkshopSources({ db, userId, ...request, displayLanguage });
        },
        async readWorkshopSourcePage(params: AuthorizedRequest<z.infer<typeof Dto.linkedSourcePageRequest>>) {
            return await readWorkshopSourcePage({ db, ...params });
        },
        async readWorkshopMappingCatalogue(params: AuthorizedRequest<z.infer<typeof Dto.linkedSourceRequest>>) {
            return await readWorkshopMappingCatalogue({ db, ...params });
        },
        async saveLinkedReview({
            userId,
            request,
            turnstileToken,
        }: GenerationRequest<z.infer<typeof Dto.saveLinkedDraftReviewRequest>>) {
            const change = request.change;
            const result = await mutate({
                request,
                userId,
                turnstileToken,
                change:
                    change.kind === "selection"
                        ? { kind: "link", selection: change.selection, standaloneFormat: change.standaloneFormat }
                        : { kind: "review", change },
            });
            return { draftSlugId: request.draftSlugId, revision: result.draft.revision };
        },
        async readMappingSeedSuggestionDraft({
            userId,
            request,
        }: AuthorizedRequest<z.infer<typeof Dto.mappingDraftBookmark>>) {
            const result = await readDraft({
                userId,
                target: request,
            });
            if (
                result.kind !== "draft" ||
                result.draft.content.conversationType !== "polis" ||
                result.draft.linkedConversation !== undefined ||
                !result.projectSlugId
            )
                throw draftNotFound();
            const { id, revision, content } = result.draft;
            return { id, revision, content };
        },
        async previewMapping({
            userId,
            request,
            ...practicePreview
        }: AuthorizedRequest<z.infer<typeof Dto.mappingDraftBookmark>> &
            PracticePresentationOptions): Promise<
            z.infer<typeof Dto.mappingDraftPreviewResponse>
        > {
            const result = await readDraft({
                userId,
                target: request,
                view: { kind: "mapping-preview", presentation: practicePreview },
            });
            const preview = result.kind === "draft" ? result.preview : undefined;
            return preview ?? { kind: "unavailable" };
        },
        async resolveMapping({
            userId,
            request,
        }: AuthorizedRequest<
            z.infer<typeof Dto.mappingDraftBookmark>
        >): Promise<z.infer<typeof Dto.resolveMappingDraftResponse>> {
            const result = await readDraft({
                userId,
                target: request,
                view: { kind: "mapping-editor" },
            });
            if (result.kind !== "draft")
                return result.kind === "discarded" ? { kind: "unavailable" } : result;
            if (
                result.draft.content.conversationType !== "polis" ||
                !result.projectSlugId ||
                !result.mappingSeeds || !result.editorSettings
            )
                return { kind: "unavailable" };
            return {
                kind: "draft",
                ...result.editorSettings,
                canRequestSeedSuggestions:
                    seedSuggestionsEnabled && !result.draft.linkedConversation
                        ? true
                        : undefined,
                publicationOwners: result.publicationOwners,
                draft: {
                    ...request,
                    projectSlugId: result.projectSlugId,
                    revision: result.draft.revision,
                    conversationTitle:
                        result.draft.content.conversationTitle ?? "",
                    conversationBody: result.draft.content.conversationBody,
                    seedOpinions: result.mappingSeeds,
                    ...mappingDraftOptions({content: result.draft.content, visibility: result.communityResultsVisibility}),
                    preModerationEnabledOverride: result.draft.content.preModerationEnabledOverride,
                },
            };
        },
        async saveMapping({
            userId,
            request,
        }: AuthorizedRequest<z.infer<typeof Dto.saveMappingDraftRequest>>) {
            const saved = await mutate({
                userId,
                request,
                change: { kind: "mapping", edit: request.change },
            });
            const draft = toDraft(saved);
            if (draft.content.conversationType !== "polis")
                throw draftNotFound();
            return {
                draftSlugId: request.draftSlugId,
                projectSlugId: saved.projectSlugId,
                revision: draft.revision,
                conversationTitle: draft.content.conversationTitle ?? "",
                ...mappingDraftOptions({content: draft.content, visibility: readDraftCommunityResultsVisibility(saved.draft.content)}),
                conversationBody: draft.content.conversationBody,
                preModerationEnabledOverride: draft.content.preModerationEnabledOverride,
                seedOpinions: readMappingDraftSeeds({
                    draftSlugId: request.draftSlugId,
                    document: saved.draft.content,
                    seeds: draft.content.seedOpinionList ?? [],
                }),
            };
        },
        async resolveQv({
            userId,
            request,
            ...presentation
        }: AuthorizedRequest<z.infer<typeof Dto.mappingDraftBookmark>> &
            PracticePresentationOptions): Promise<z.infer<typeof Dto.resolveQvDraftResponse>> {
            const result = await readDraft({
                userId,
                target: request,
                view: { kind: "qv", presentation },
            });
            if (result.kind === "published" || result.kind === "discarded") return result;
            if (result.kind !== "draft" || !result.projectSlugId)
                return { kind: "unavailable" };
            const { content, revision } = result.draft;
            if (
                content.conversationType !== "prioritizing" ||
                content.prioritizationType !== "qv" || !result.editorSettings || !result.practiceProject
            )
                return { kind: "unavailable" };
            return {
                kind: "draft",
                draft: qvDraftEditor({
                    ...request,
                    projectSlugId: result.projectSlugId,
                    revision,
                    content,
                    document: result.prioritizingDocument,
                }),
                publicationOwners: result.publicationOwners ?? [],
                ...result.editorSettings,
                participationMode:
                    content.participationModeSettingsSource === "conversation_override"
                        ? (content.participationMode ??
                          result.editorSettings.projectParticipationMode)
                        : result.editorSettings.projectParticipationMode,
                project: result.practiceProject,
                emailUpdatesEnabled:
                    content.conversationEmailUpdateEnabledOverride ??
                    result.practiceProject.emailUpdatesEnabled,
            };
        },
        async saveQv({
            userId,
            request,
        }: AuthorizedRequest<z.infer<typeof Dto.saveQvDraftRequest>>) {
            const saved = await mutate({
                userId,
                request,
                change: { kind: "qv", edit: request.change },
            });
            const { content, revision } = toDraft(saved);
            if (
                content.conversationType !== "prioritizing" ||
                content.prioritizationType !== "qv"
            )
                throw draftNotFound();
            return qvDraftEditor({
                draftSlugId: request.draftSlugId,
                projectSlugId: saved.projectSlugId,
                revision,
                content,
                document: saved.draft.content,
            });
        },
        async readSaveOutcome({
            userId,
            request,
        }: AuthorizedRequest<
            z.infer<typeof Dto.draftSaveOutcomeRequest>
        >): Promise<z.infer<typeof Dto.draftSaveOutcomeResponse>> {
            // Authorize in the same primary snapshot as the receipt. Publication
            // clears the document, but the original bookmark still identifies it.
            const rows = await primary
                .select({ revision: receipt.revision })
                .from(draftTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, draftTable.projectId),
                )
                .leftJoin(
                    conversationTable,
                    and(
                        eq(
                            conversationTable.id,
                            draftTable.publishedConversationId,
                        ),
                        eq(conversationTable.projectId, projectTable.id),
                        publishedSource,
                    ),
                )
                .leftJoin(
                    receipt,
                    and(
                        eq(receipt.draftId, draftTable.id),
                        eq(receipt.userId, userId),
                        eq(receipt.saveId, request.saveId),
                    ),
                )
                .where(
                    and(
                        eq(draftTable.slugId, request.draftSlugId),
                        isNull(draftTable.deletedAt),
                        canAccessProject({ db: primary, userId }),
                        or(
                            isNull(draftTable.publishedAt),
                            isNotNull(conversationTable.id),
                        ),
                    ),
                );
            const row = rows.at(0);
            if (!row) throw draftNotFound();
            return row.revision === null
                ? { saved: false }
                : { saved: true, revision: row.revision };
        },
        async saveSettings({
            userId,
            request,
            requiredMethod,
        }: AuthorizedRequest<z.infer<typeof Dto.saveConversationDraftSettingsRequest>> & { requiredMethod?: "qv" }) {
            const result = await mutate({
                userId,
                request,
                change: { kind: "settings" },
                requiredMethod,
            });
            return { revision: result.draft.revision };
        },
        async resolveComparison({
            userId,
            request,
            ...presentation
        }: AuthorizedRequest<z.infer<typeof Dto.mappingDraftBookmark>> &
            PracticePresentationOptions): Promise<z.infer<typeof Dto.resolveComparisonDraftResponse>> {
            const result = await readDraft({
                userId,
                target: request,
                view: { kind: "comparisons", presentation },
            });
            if (result.kind === "published" || result.kind === "discarded") return result;
            if (result.kind !== "draft" || !result.projectSlugId)
                return { kind: "unavailable" };
            const content = comparisonDraftContent(result.draft);
            if (!content || !result.editorSettings || !result.practiceProject) return { kind: "unavailable" };
            return {
                kind: "draft",
                ...result.editorSettings,
                draft: comparisonDraftEditor({
                    ...request,
                    projectSlugId: result.projectSlugId,
                    revision: result.draft.revision,
                    content,
                    document: result.prioritizingDocument,
                }),
                participationMode:
                    content.participationModeSettingsSource === "conversation_override"
                        ? (content.participationMode ?? result.editorSettings.projectParticipationMode)
                        : result.editorSettings.projectParticipationMode,
                project: result.practiceProject,
                emailUpdatesEnabled:
                    content.conversationEmailUpdateEnabledOverride ??
                    result.practiceProject.emailUpdatesEnabled,
                publicationOwners: result.publicationOwners ?? [],
            };
        },
        async saveComparison({
            userId,
            request,
        }: AuthorizedRequest<z.infer<typeof Dto.saveComparisonDraftRequest>>) {
            const saved = await mutate({
                userId,
                request,
                change: { kind: "comparisons", edit: request.change },
            });
            const draft = toDraft(saved);
            const content = comparisonDraftContent(draft);
            if (!content) throw draftNotFound();
            return comparisonDraftEditor({
                draftSlugId: request.draftSlugId,
                projectSlugId: saved.projectSlugId,
                revision: draft.revision,
                content,
                document: saved.draft.content,
            });
        },
        async resolveGathering({
            userId,
            request,
            ...presentation
        }: AuthorizedRequest<z.infer<typeof Dto.mappingDraftBookmark>> &
            PracticePresentationOptions): Promise<z.infer<typeof Dto.resolveGatheringDraftResponse>> {
            const result = await readDraft({
                userId,
                target: request,
                view: { kind: "gathering", presentation },
            });
            if (result.kind !== "draft") return result;
            if (
                !result.projectSlugId ||
                result.draft.content.conversationType !== "gathering" ||
                (result.draft.content.gathering?.gatheringMode === "amend" &&
                    result.gatheringSource === undefined && !result.hasPlannedSource &&
                    !result.draft.linkedConversation)
            )
                return { kind: "unavailable" };
            const { content, revision } = result.draft;
            if (!result.editorSettings || !result.practiceProject) return { kind: "unavailable" };
            return {
                kind: "draft",
                defaults: result.editorSettings.defaults,
                settings: result.editorSettings.settings,
                publicationOwners: result.publicationOwners,
                amendmentSource: result.gatheringSource && {
                    eligibleResponseCount: result.gatheringSource.eligibleResponseCount,
                    conversationSlugId: result.gatheringSource.conversationSlugId,
                    title: result.gatheringSource.title,
                    responseVisibility: result.gatheringSource.responseVisibility,
                },
                draft: gatheringDraftEditor({
                    ...request,
                    projectSlugId: result.projectSlugId,
                    revision,
                    content,
                    source: result.gatheringSource,
                    communityResultsVisibility: result.communityResultsVisibility,
                }),
                conversationBody: content.conversationBody,
                responseVisibility:
                    content.gathering?.responseVisibility ?? result.gatheringSource?.responseVisibility ?? "everyone",
                participationMode:
                    content.participationModeSettingsSource === "conversation_override"
                        ? (content.participationMode ??
                          result.editorSettings.projectParticipationMode)
                        : result.editorSettings.projectParticipationMode,
                project: {
                    ...result.practiceProject,
                    participationMode: result.editorSettings.projectParticipationMode,
                },
                emailUpdatesEnabled:
                    content.conversationEmailUpdateEnabledOverride ??
                    result.practiceProject.emailUpdatesEnabled,
            };
        },
        async saveGathering({
            userId,
            request,
        }: AuthorizedRequest<z.infer<typeof Dto.saveGatheringDraftRequest>>) {
            const saved = await mutate({
                userId,
                request,
                change: { kind: "gathering", edit: request.change },
            });
            const draft = toDraft(saved);
            if (draft.content.conversationType !== "gathering")
                throw draftNotFound();
            return gatheringDraftEditor({
                draftSlugId: request.draftSlugId,
                projectSlugId: saved.projectSlugId,
                revision: draft.revision,
                content: draft.content,
                source: saved.gatheringSource,
                communityResultsVisibility: readDraftCommunityResultsVisibility(
                    saved.draft.content,
                ),
            });
        },
        createWithBookmark,
        duplicateWithBookmark,
        listWithBookmarks,
        resolveBookmark: ({
            userId,
            ...target
        }: { userId: string } & (
            | { draftSlugId: string }
            | ({ draftId: string } & (
                  | { projectId: number }
                  | { projectSlug: string }
              ))
        )) => readDraft({ userId, target }),
        // Existing UUID-based callers keep their strict response shapes.
        create: async (params: Parameters<typeof createWithBookmark>[0]) =>
            (await createWithBookmark(params)).draft,
        duplicate: async (
            params: Parameters<typeof duplicateWithBookmark>[0],
        ) => (await duplicateWithBookmark(params)).draft,
        async list(params: Parameters<typeof listWithBookmarks>[0]) {
            const { drafts, nextCursor } = await listWithBookmarks(params);
            return { drafts: drafts.map(({ draft }) => draft), nextCursor };
        },
        async get({
            userId,
            request,
        }: AuthorizedRequest<z.infer<typeof Dto.conversationDraftRequest>>) {
            const result = await readDraft({ userId, target: request });
            if (result.kind !== "draft") throw draftNotFound();
            return result.draft;
        },
        save,
        discard,
        discardGathering,
        discardQv,
        discardComparison,
        publish,
        listLinkedConversations,
        listLinkedGatheringResponses,
        listLinkedMappingOpinions,
        setLinkedConversation,
        retryGatheringToPolisGeneration,
    };
}
