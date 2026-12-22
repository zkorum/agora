import { createHash } from "node:crypto";
import {
    reviewedEmailOrigin,
    type EmailSites,
} from "@/shared-backend/email/linkOrigin.js";
import type { z } from "zod";
import { httpErrors } from "@fastify/sensible";
import { hasScopedProjectCapability } from "./organizationAuthorization.js";
import { requireEmailParticipation } from "./projectEmailContact.js";
import {
    lockActor,
    lockListedProjectOrganizations,
} from "./projectOwnership.js";
import { getEffectiveConversationParticipationMode } from "./conversationParticipationMode.js";
import { effectiveConversationIndexing } from "./conversationDiscovery.js";
import {
    organizationRoleHasCapability,
    organizationRolesWithCapability,
} from "@/shared/organizationAccess.js";
import { parseSupportedDisplayLanguageOrUndefined } from "@/shared/languages.js";
import {
    conversationLinkSlugIdSchema,
    publicProjectSlugSchema,
} from "@/shared/types/project-links.js";
import {
    fetchProjectAttributions,
    readManagedProjectPresentation,
} from "./projectPage.js";
import { publishedSource, resolveManagementProject } from "./draftManagementAccess.js";
import {
    conversationEmailImageOrigins,
    resolveConversationEmailImage,
} from "./conversationEmailUpdateImages.js";
import { createConversationEmailExampleBranding } from "../runtimeProviders.js";
import { conversationEmailExampleConversations } from "@/shared/branding/emailExamples.js";
import {
    renderConversationEmail,
    EMAIL_TEMPLATE_VERSION,
    createConversationEmailPreviewDocument,
} from "@/generated/email/render.js";
import {
    zodEmailBranding,
    type EmailBranding,
} from "@/shared/branding/emailBranding.js";
import {
    and,
    countDistinct,
    desc,
    eq,
    exists,
    gt,
    gte,
    inArray,
    isNotNull,
    isNull,
    lt,
    lte,
    notExists,
    notInArray,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import type { PgAsyncSelect } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { emailSubscribers } from "@/shared-backend/emailSubscribers.js";
import { buildConversationEmailParticipationQuery } from "@/shared-backend/conversationEmailUpdateParticipation.js";
import {
    buildConversationEmailGlobalPreferenceCondition,
    buildConversationEmailPreferenceCondition,
    type ConversationEmailUpdatePreferenceScope,
    resolveConversationEmailPreference,
    resolveConversationEmailPreferenceChoice,
} from "@/shared-backend/conversationEmailUpdatePreference.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationEmailUpdateConversationTable,
    conversationEmailUpdateDeliveryTable,
    conversationEmailUpdateEmailSuppressionTable,
    conversationEmailUpdateRecipientConversationTable,
    conversationEmailUpdateRecipientTable,
    conversationEmailUpdateScopeSafetyBlockTable,
    conversationEmailUpdateTable,
    conversationEmailUpdateTestAttemptTable,
    conversationEmailUpdateUserComplaintSuppressionTable,
    conversationEmailUpdateUserConversationPreferenceTable,
    conversationEmailUpdateUserGlobalSettingTable,
    conversationEmailUpdateUserProjectPreferenceTable,
    conversationContentTable,
    conversationTable,
    emailTable,
    organizationMembershipTable,
    organizationTable,
    projectContactTable,
    projectContentTable,
    projectExternalOrganizationTable,
    projectOrganizationAttributionTable,
    projectOrganizationOwnershipTable,
    projectTable,
    projectPublicSlugTable,
    userDisplayLanguageTable,
    userTable,
} from "@/shared-backend/schema.js";
import type {
    ConversationEmailUpdatePrepareDraftRequest,
    ConversationEmailUpdatePrepareDraftResponse,
    ConversationEmailUpdateCancelDraftResponse,
    ConversationEmailUpdatePreviewRequest,
    ConversationEmailUpdatePreviewResponse,
    ConversationEmailUpdateDevPreviewRequest,
    ConversationEmailUpdateDevComparisonRequest,
    ConversationEmailUpdateDevComparisonResponse,
    ConversationEmailUpdateAudienceEstimateRequest,
    ConversationEmailUpdateAudienceEstimateResponse,
    ConversationEmailUpdateConfigurationRequest,
    ConversationEmailUpdateConfigurationResponse,
    ConversationEmailUpdateConfigurationUpdateRequest,
    ConversationEmailUpdateConfigurationUpdateResponse,
    ConversationEmailUpdateConversationSummaryRequest,
    ConversationEmailUpdateConversationSummaryResponse,
    ConversationEmailUpdateHistoryDetailRequest,
    ConversationEmailUpdateHistoryDetailResponse,
    ConversationEmailUpdateHistoryListRequest,
    ConversationEmailUpdateHistoryListResponse,
    ConversationEmailUpdateHistoryRecord,
    ConversationEmailUpdateHistorySummary,
    ConversationEmailUpdatePreferenceAvatar,
    ConversationEmailUpdatePreferenceConversationsRequest,
    ConversationEmailUpdatePreferenceConversationsResponse,
    ConversationEmailUpdatePreferenceFocus,
    ConversationEmailUpdatePreferenceGroup,
    ConversationEmailUpdatePreferenceUpdateRequest,
    ConversationEmailUpdatePreferenceUpdateResponse,
    ConversationEmailUpdatePreferencesRequest,
    ConversationEmailUpdatePreferencesResponse,
    ConversationEmailUpdateProjectSummaryRequest,
    ConversationEmailUpdateProjectSummaryResponse,
    ConversationEmailUpdateScope,
    ConversationEmailUpdateSelection,
    ConversationEmailUpdateSendRequest,
    ConversationEmailUpdateSendResponse,
    ConversationEmailUpdateSendTestRequest,
    ConversationEmailUpdateSendTestResponse,
    ConversationEmailUpdateTestStatusResponse,
    ConversationEmailUpdateWorkspaceRequest,
    ConversationEmailUpdateWorkspaceResponse,
} from "@/shared/types/dto.js";
import { Dto } from "@/shared/types/dto.js";
import type { ConversationEmailUpdateOnboardingAction } from "@/shared/types/dto.js";
import { imagePathToUrl } from "@/utils/organizationLogic.js";
import {
    decideConversationEmailFinalSend,
    decideConversationEmailTestRateLimit,
    isConversationEmailUpdateConfigured,
    resolveConversationEmailOnboardingAction,
    NEW_EMAIL_UPDATE_PREFERENCE_SCOPE,
    resolveConversationEmailSendingAvailability,
} from "./conversationEmailUpdatePolicy.js";
import { lockConversationEmailUpdateProject } from "./conversationEmailUpdateProjectLock.js";
import {
    normalizeContactEmail,
    recordEmailDependencyChange,
} from "./projectEmailContact.js";
import { getConversationEmailUpdateActor } from "./conversationEmailUpdateAuthorization.js";
import { normalizeUserRichTextInput } from "./richText.js";

type ConversationEmailUpdateAuthoringAction = Extract<
    ConversationEmailUpdateConversationSummaryResponse,
    { success: true }
>["authoringAction"];

export function resolveConversationEmailUpdateAuthoringAction({
    canAccessWorkspace,
    hasConfiguredConversation,
    hasHistory,
}: {
    canAccessWorkspace: boolean;
    hasConfiguredConversation: boolean;
    hasHistory: boolean;
}): ConversationEmailUpdateAuthoringAction {
    if (canAccessWorkspace && hasConfiguredConversation) {
        return "compose";
    }
    return hasHistory ? "history" : "none";
}

export function shouldExposeConversationEmailUpdateParticipantPreference({
    featureAvailable,
    hasPrimaryEmail,
    configuredEnabled,
    safetyBlocked,
}: {
    featureAvailable: boolean;
    hasPrimaryEmail: boolean;
    configuredEnabled: boolean;
    safetyBlocked: boolean;
}): boolean {
    return (
        featureAvailable &&
        hasPrimaryEmail &&
        configuredEnabled &&
        !safetyBlocked
    );
}

interface AuthenticatedRequest<Request> {
    userId: string;
    request: Request;
}

export interface AuthoringRequest<
    Request,
> extends AuthenticatedRequest<Request> {
    organizationIds: readonly number[];
}

export interface ConversationEmailUpdateService {
    prepareDraft: (
        params: AuthenticatedRequest<ConversationEmailUpdatePrepareDraftRequest>,
    ) => Promise<ConversationEmailUpdatePrepareDraftResponse>;
    prepareManagementDraft: (
        params: AuthenticatedRequest<ConversationEmailUpdatePrepareDraftRequest> & {
            projectSlugId?: string;
        },
    ) => Promise<PreparedEmailUpdate>;
    cancelDraft: (params: {
        ownedReviewId: number | undefined;
    }) => Promise<ConversationEmailUpdateCancelDraftResponse>;
    previewHistory: (
        params: AuthoringRequest<
            | ConversationEmailUpdatePreviewRequest
            | {
                  updateSlugId: string;
                  language: DisplayLanguage;
                  context: ManagementHistoryContext;
              }
        >,
    ) => Promise<ConversationEmailUpdatePreviewResponse>;
    previewDev: (
        request: ConversationEmailUpdateDevPreviewRequest,
    ) => Promise<ConversationEmailUpdatePreviewResponse>;
    compareDev: (
        params: AuthoringRequest<ConversationEmailUpdateDevComparisonRequest>,
    ) => Promise<ConversationEmailUpdateDevComparisonResponse>;
    getWorkspace: (
        params: AuthoringRequest<ConversationEmailUpdateWorkspaceRequest>,
    ) => Promise<ConversationEmailUpdateWorkspaceResponse>;
    listHistory: (
        params: AuthoringRequest<ConversationEmailUpdateHistoryListRequest>,
    ) => Promise<ConversationEmailUpdateHistoryListResponse>;
    getHistoryDetail: (
        params: AuthoringRequest<ConversationEmailUpdateHistoryDetailRequest>,
    ) => Promise<ConversationEmailUpdateHistoryDetailResponse>;
    estimateAudience: (
        params: AuthoringRequest<ConversationEmailUpdateAudienceEstimateRequest> & {
            projectId?: number;
        },
    ) => Promise<ConversationEmailUpdateAudienceEstimateResponse>;
    sendTest: (
        params: AuthenticatedRequest<ConversationEmailUpdateSendTestRequest> & {
            ownedReviewId: number | undefined;
        },
    ) => Promise<ConversationEmailUpdateSendTestResponse>;
    getTestStatus: (params: {
        ownedTestId: number | undefined;
    }) => Promise<ConversationEmailUpdateTestStatusResponse>;
    send: (
        params: AuthenticatedRequest<ConversationEmailUpdateSendRequest> & {
            ownedReviewId: number | undefined;
        },
    ) => Promise<ConversationEmailUpdateSendResponse>;
    getPreferences: (
        params: AuthenticatedRequest<ConversationEmailUpdatePreferencesRequest>,
    ) => Promise<ConversationEmailUpdatePreferencesResponse>;
    getPreferenceConversations: (
        params: AuthenticatedRequest<ConversationEmailUpdatePreferenceConversationsRequest>,
    ) => Promise<ConversationEmailUpdatePreferenceConversationsResponse>;
    updatePreference: (
        params: AuthenticatedRequest<ConversationEmailUpdatePreferenceUpdateRequest>,
    ) => Promise<ConversationEmailUpdatePreferenceUpdateResponse>;
    getConfiguration: (params: {
        request: ConversationEmailUpdateConfigurationRequest;
        userId: string;
    }) => Promise<ConversationEmailUpdateConfigurationResponse>;
    updateConfiguration: (
        params: AuthenticatedRequest<ConversationEmailUpdateConfigurationUpdateRequest>,
    ) => Promise<ConversationEmailUpdateConfigurationUpdateResponse>;
    getConversationSummary: (
        params: AuthoringRequest<ConversationEmailUpdateConversationSummaryRequest>,
    ) => Promise<ConversationEmailUpdateConversationSummaryResponse>;
    getParticipationOnboardingAction: (params: {
        database: PostgresJsDatabase;
        userId: string;
        conversationSlugId: string;
    }) => Promise<ConversationEmailUpdateOnboardingAction | undefined>;
    getParticipationConsent: (params: {
        database: PostgresJsDatabase;
        userId: string;
        conversationSlugId: string;
    }) => Promise<
        | {
              scope: ConversationEmailUpdatePreferenceScope;
              state: "enabled" | "disabled" | "undisclosed";
              action: ConversationEmailUpdateOnboardingAction | undefined;
          }
        | undefined
    >;
    getProjectSummary: (
        params: AuthoringRequest<ConversationEmailUpdateProjectSummaryRequest>,
    ) => Promise<ConversationEmailUpdateProjectSummaryResponse>;
}

type ManagementEmailScope = Omit<ManagementHistoryContext, "kind">;

function managementHistoryItem({
    updateSlugId,
    record,
}: {
    updateSlugId: string;
    record: ConversationEmailUpdateHistoryRecord;
}) {
    return {
        updateSlugId,
        subject: record.subject,
        acceptedAt: record.acceptedAt,
        audienceEstimate: record.audienceEstimate,
        ownerCopyCount: record.ownerCopyCount,
        status: record.status,
        conversations: record.conversations,
    };
}

export function createManagementEmailUpdateService({
    db,
    service,
    sendingEnabled,
}: {
    db: PostgresJsDatabase;
    service: ConversationEmailUpdateService;
    sendingEnabled: boolean;
}) {
    const primary = getPrimaryDatabase(db);

    async function resolveScope({
        userId,
        scope,
        suggestedConversationSlugId,
    }: {
        userId: string;
        scope: ManagementEmailScope;
        suggestedConversationSlugId?: string;
    }) {
        const actor = await getConversationEmailUpdateActor({
            db: primary,
            userId,
        });
        const context: ManagementHistoryContext = {
            kind: "management_project",
            projectSlugId: scope.projectSlugId,
            conversationSlugId: scope.conversationSlugId,
        };
        const projects = await primary
            .select({
                id: projectTable.id,
                slug: projectTable.slug,
            })
            .from(projectTable)
            .where(
                and(
                    historyProjectPredicate(context),
                    historyProjectVisibilityPredicate({
                        db: primary,
                        organizationIds: actor.organizationIds,
                    }),
                ),
            )
            .limit(1);
        const project = projects.at(0);
        if (project === undefined)
            return { success: false, reason: "context_not_found" } as const;
        if (
            scope.conversationSlugId !== undefined &&
            suggestedConversationSlugId !== undefined
        )
            return {
                success: false,
                reason: "conversation_not_found",
            } as const;
        const requestedSlug =
            scope.conversationSlugId ?? suggestedConversationSlugId;
        let fixedConversationId: number | undefined;
        if (requestedSlug !== undefined) {
            const rows = await primary
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(
                    and(
                        eq(conversationTable.projectId, project.id),
                        eq(conversationTable.slugId, requestedSlug),
                        publishedSource,
                    ),
                )
                .limit(1);
            const conversation = rows.at(0);
            if (conversation === undefined)
                return {
                    success: false,
                    reason: "conversation_not_found",
                } as const;
            if (scope.conversationSlugId !== undefined)
                fixedConversationId = conversation.id;
        }
        return {
            success: true,
            actor,
            context,
            project,
            fixedConversationId,
        } as const;
    }

    async function resolveAuthoringSelection({
        userId,
        request,
    }: AuthenticatedRequest<
        z.infer<typeof Dto.managementEmailEstimateRequest>
    >) {
        const scope = await resolveScope({ userId, scope: request });
        if (!scope.success)
            return { success: false, reason: "scope_not_found" } as const;
        const first = request.conversationSlugIds.at(0);
        const others = request.conversationSlugIds.slice(1);
        if (
            first === undefined ||
            (request.conversationSlugId !== undefined &&
                (first !== request.conversationSlugId || others.length > 0))
        )
            return {
                success: false,
                reason: "conversation_not_in_scope",
            } as const;
        const selection: ConversationEmailUpdateSelection = {
            kind: "project",
            projectSlug: scope.project.slug,
            conversationSlugIds: [first, ...others],
        };
        return { ...scope, selection };
    }

    async function resolveReview({
        userId,
        request,
    }: AuthenticatedRequest<z.infer<typeof Dto.managementEmailCancelRequest>>) {
        const scope = await resolveScope({ userId, scope: request });
        if (!scope.success) return undefined;
        const fixedConversationId = scope.fixedConversationId;
        const linkedConversations = primary
            .select({
                id: conversationEmailUpdateConversationTable.conversationId,
            })
            .from(conversationEmailUpdateConversationTable);
        const relatedUpdate = eq(
            conversationEmailUpdateConversationTable.updateId,
            conversationEmailUpdateTable.id,
        );
        const rows = await primary
            .select({
                id: conversationEmailUpdateTable.id,
                updateId: conversationEmailUpdateTable.publicId,
            })
            .from(conversationEmailUpdateTable)
            .innerJoin(
                userTable,
                and(
                    eq(
                        userTable.id,
                        conversationEmailUpdateTable.createdByUserId,
                    ),
                    eq(userTable.isDeleted, false),
                ),
            )
            .where(
                and(
                    eq(
                        conversationEmailUpdateTable.projectId,
                        scope.project.id,
                    ),
                    eq(
                        conversationEmailUpdateTable.slugId,
                        request.updateSlugId,
                    ),
                    eq(conversationEmailUpdateTable.createdByUserId, userId),
                    fixedConversationId === undefined
                        ? undefined
                        : and(
                              exists(
                                  linkedConversations.where(
                                      and(
                                          relatedUpdate,
                                          eq(
                                              conversationEmailUpdateConversationTable.conversationId,
                                              fixedConversationId,
                                          ),
                                      ),
                                  ),
                              ),
                              notExists(
                                  primary
                                      .select({
                                          id: conversationEmailUpdateConversationTable.conversationId,
                                      })
                                      .from(
                                          conversationEmailUpdateConversationTable,
                                      )
                                      .where(
                                          and(
                                              relatedUpdate,
                                              notInArray(
                                                  conversationEmailUpdateConversationTable.conversationId,
                                                  [fixedConversationId],
                                              ),
                                          ),
                                      ),
                              ),
                          ),
                ),
            )
            .limit(1);
        return rows.at(0);
    }

    return {
        workspace: async ({
            userId,
            request,
            displayLanguage,
        }: AuthenticatedRequest<
            z.infer<typeof Dto.managementEmailWorkspaceRequest>
        > & { displayLanguage: DisplayLanguage }) => {
            const scope = await resolveScope({
                userId,
                scope: request,
                suggestedConversationSlugId:
                    request.suggestedConversationSlugId,
            });
            if (!scope.success) return scope;
            const [rows, destination, project] = await Promise.all([
                listAuthorizedConversations({
                    db: primary,
                    ...scope.actor,
                    projectId: scope.project.id,
                    conversationId: scope.fixedConversationId,
                }),
                getPrimaryEmail({ db: primary, userId }),
                resolveManagementProject({
                    db: primary,
                    userId,
                    projectId: scope.project.id,
                }),
            ]);
            if (!project)
                return { success: false, reason: "context_not_found" } as const;
            const presentation = await readManagedProjectPresentation({
                db: primary,
                project,
                conversationSlugIds: rows.map(
                    (row) => row.conversation_slug_id,
                ),
                displayLanguage,
            });
            return {
                success: true,
                conversations: rows.map((row) => ({
                    conversationSlugId: row.conversation_slug_id,
                    title:
                        presentation.conversations.get(row.conversation_slug_id)
                            ?.title ?? row.conversation_title,
                    sendingEnabled: isSendingEnabled({
                        row,
                        operationallyEnabled: sendingEnabled,
                    }),
                })),
                testDestinationEmail: destination?.email,
                maxSelection:
                    scope.fixedConversationId !== undefined ? 1 : 1_000,
            } as const;
        },
        estimate: async ({
            userId,
            request,
        }: AuthenticatedRequest<
            z.infer<typeof Dto.managementEmailEstimateRequest>
        >) => {
            if (!sendingEnabled)
                return { success: false, reason: "sending_disabled" } as const;
            const scope = await resolveAuthoringSelection({ userId, request });
            if (!scope.success) return scope;
            return await service.estimateAudience({
                ...scope.actor,
                projectId: scope.project.id,
                request: { selection: scope.selection },
            });
        },
        prepare: async ({
            userId,
            request,
        }: AuthenticatedRequest<
            z.infer<typeof Dto.managementEmailPrepareRequest>
        >) => {
            const scope = await resolveAuthoringSelection({ userId, request });
            if (!scope.success)
                return {
                    success: false,
                    error: { reason: scope.reason },
                } as const;
            const result = await service.prepareManagementDraft({
                userId,
                projectSlugId: request.projectSlugId,
                request: {
                    selection: scope.selection,
                    subject: request.subject,
                    bodyHtml: request.bodyHtml,
                },
            });
            if (!result.success) return result;
            const { updateId: _updateId, ...review } = result.review;
            return { success: true, review } as const;
        },
        test: async ({
            userId,
            request,
        }: AuthenticatedRequest<
            z.infer<typeof Dto.managementEmailTestRequest>
        >) => {
            const review = await resolveReview({ userId, request });
            if (!review)
                return {
                    success: false,
                    error: { reason: "review_not_found" },
                } as const;
            const result = await service.sendTest({
                userId,
                ownedReviewId: review.id,
                request: {
                    updateId: review.updateId,
                    requestId: request.requestId,
                },
            });
            if (!result.success) return result;
            return {
                success: true,
                testAttemptId: result.testAttemptId,
                status: result.status,
            } as const;
        },
        cancel: async ({
            userId,
            request,
        }: AuthenticatedRequest<
            z.infer<typeof Dto.managementEmailCancelRequest>
        >) => {
            const review = await resolveReview({ userId, request });
            return service.cancelDraft({ ownedReviewId: review?.id });
        },
        send: async ({
            userId,
            request,
        }: AuthenticatedRequest<
            z.infer<typeof Dto.managementEmailSendRequest>
        >) => {
            const review = await resolveReview({ userId, request });
            if (!review)
                return { success: false, reason: "review_not_found" } as const;
            const result = await service.send({
                userId,
                ownedReviewId: review.id,
                request: {
                    updateId: review.updateId,
                    testAttemptId: request.testAttemptId,
                    displayedParticipantEstimate:
                        request.displayedParticipantEstimate,
                    contentPolicyAcknowledged:
                        request.contentPolicyAcknowledged,
                },
            });
            return result.success
                ? ({
                      success: true,
                      updateSlugId: request.updateSlugId,
                  } as const)
                : result;
        },
        list: async ({
            userId,
            request,
        }: AuthenticatedRequest<
            z.infer<typeof Dto.managementEmailHistoryListRequest>
        >) => {
            const scope = await resolveScope({ userId, scope: request });
            if (!scope.success) return scope;
            const result = await readHistoryPage({
                db: primary,
                organizationIds: scope.actor.organizationIds,
                context: scope.context,
                cursor: request.cursor,
                limit: request.limit ?? 20,
            });
            if (!result.success) return result;
            return {
                success: true,
                items: result.items.map(managementHistoryItem),
                nextCursor: result.nextCursor,
            } as const;
        },
        detail: async ({
            userId,
            request,
        }: AuthenticatedRequest<
            z.infer<typeof Dto.managementEmailHistoryDetailRequest>
        >) => {
            const scope = await resolveScope({ userId, scope: request });
            if (!scope.success) return scope;
            const result = await readHistoryPage({
                db: primary,
                organizationIds: scope.actor.organizationIds,
                context: scope.context,
                updateSlugId: request.updateSlugId,
                limit: 1,
            });
            if (!result.success)
                return { success: false, reason: "context_not_found" } as const;
            const item = result.items.at(0);
            return item === undefined
                ? ({ success: false, reason: "update_not_found" } as const)
                : ({
                      success: true,
                      record: managementHistoryItem(item),
                  } as const);
        },
        preview: async ({
            userId,
            request,
        }: AuthenticatedRequest<
            z.infer<typeof Dto.managementEmailHistoryPreviewRequest>
        >) => {
            const scope = await resolveScope({ userId, scope: request });
            if (!scope.success) return scope;
            return await service.previewHistory({
                ...scope.actor,
                request: {
                    context: scope.context,
                    updateSlugId: request.updateSlugId,
                    language: request.language,
                },
            });
        },
    };
}

type PreparedEmailUpdate =
    | Extract<ConversationEmailUpdatePrepareDraftResponse, { success: false }>
    | {
          success: true;
          review: Extract<
              ConversationEmailUpdatePrepareDraftResponse,
              { success: true }
          >["review"] & { updateSlugId: string };
      };

type AuthorizedConversationDao = Awaited<
    ReturnType<typeof listAuthorizedConversations>
>[number];
interface WorkspaceContextRow {
    scope_kind: "project" | "no_project";
    project_slug: string;
    conversation_slug_id: string;
}
type NoProjectScope = Extract<
    ConversationEmailUpdateScope,
    { kind: "no_project" }
>;
type ProjectScope = Extract<ConversationEmailUpdateScope, { kind: "project" }>;
type NonEmptyArray<Value> = [Value, ...Value[]];
type PreferenceProjectDao = Awaited<
    ReturnType<typeof queryPreferenceProjects>
>[number];
type PreferenceConversationDao = ReturnType<
    typeof preferenceConversationPage
>["rows"][number];
type HistoryDao = Awaited<ReturnType<typeof queryVisibleHistoryRows>>[number];
interface ManagementHistoryContext {
    kind: "management_project";
    projectSlugId: string;
    conversationSlugId?: string;
}
type HistoryContext =
    | ConversationEmailUpdateHistoryListRequest["context"]
    | ManagementHistoryContext;

function historyProjectPredicate(context: HistoryContext) {
    if (context.kind === "management_project")
        return eq(projectTable.slugId, context.projectSlugId);
    if (context.kind === "project")
        return and(
            eq(projectTable.slug, context.projectSlug),
            isNull(projectTable.autoProvisionedForOrganizationId),
        );
}
type HistoryConversationDao = Awaited<
    ReturnType<typeof loadHistoryConversations>
>[number];
type ConfigurationProjectDao = Awaited<
    ReturnType<typeof queryProjectConfigurationRows>
>[number];
type ConfigurationConversationDao = Awaited<
    ReturnType<typeof queryConversationConfigurationRows>
>[number];
type DisplayLanguage =
    (typeof userDisplayLanguageTable.$inferSelect)["languageCode"];
type TestAttemptStatus =
    (typeof conversationEmailUpdateTestAttemptTable.$inferSelect)["status"];
type TestStatus = Extract<
    ConversationEmailUpdateTestStatusResponse,
    { success: true }
>["status"];

const WORKSPACE_AUDIENCE_QUERY_BATCH_SIZE = 1_000;

export function splitWorkspaceAudienceEstimateBatches<Value>({
    items,
}: {
    items: readonly Value[];
}): NonEmptyArray<Value>[] {
    const batches: NonEmptyArray<Value>[] = [];
    for (
        let offset = 0;
        offset < items.length;
        offset += WORKSPACE_AUDIENCE_QUERY_BATCH_SIZE
    ) {
        const batch = items.slice(
            offset,
            offset + WORKSPACE_AUDIENCE_QUERY_BATCH_SIZE,
        );
        const firstItem = batch.at(0);
        if (firstItem !== undefined) {
            batches.push([firstItem, ...batch.slice(1)]);
        }
    }
    return batches;
}

export function resolveConversationEmailUpdateWorkspaceContext({
    rows,
    context,
}: {
    rows: readonly WorkspaceContextRow[];
    context: ConversationEmailUpdateWorkspaceRequest["context"];
}):
    | { initialSelection: ConversationEmailUpdateSelection | undefined }
    | undefined {
    if (context.kind === "global") {
        return rows.length === 0 ? undefined : { initialSelection: undefined };
    }
    if (context.kind === "project") {
        const contextAvailable = rows.some(
            (row) =>
                row.scope_kind === "project" &&
                row.project_slug === context.projectSlug,
        );
        return contextAvailable ? { initialSelection: undefined } : undefined;
    }

    const selected = rows.find(
        (row) => row.conversation_slug_id === context.conversationSlugId,
    );
    if (selected === undefined) return undefined;
    const initialSelection = Dto.conversationEmailUpdateSelection.parse(
        selected.scope_kind === "project"
            ? {
                  kind: "project",
                  projectSlug: selected.project_slug,
                  conversationSlugIds: [selected.conversation_slug_id],
              }
            : {
                  kind: "no_project",
                  conversationSlugId: selected.conversation_slug_id,
              },
    );
    return { initialSelection };
}

export function isConversationEmailUpdateWorkspaceContextRepresented({
    scopes,
    context,
}: {
    scopes: readonly ConversationEmailUpdateScope[];
    context: ConversationEmailUpdateWorkspaceRequest["context"];
}): boolean {
    if (context.kind === "global") return scopes.length > 0;
    if (context.kind === "project") {
        return scopes.some(
            (scope) =>
                scope.kind === "project" &&
                scope.projectSlug === context.projectSlug,
        );
    }
    return scopes.some((scope) =>
        scope.conversations.some(
            (conversation) =>
                conversation.conversationSlugId === context.conversationSlugId,
        ),
    );
}

export function mapConversationEmailUpdateTestStatus({
    status,
    finishedAt,
    errorCode,
}: {
    status: TestAttemptStatus;
    finishedAt: Date | null;
    errorCode: string | null;
}): TestStatus | undefined {
    if (status === "provider_accepted") {
        return finishedAt === null
            ? undefined
            : { state: "provider_accepted", providerAcceptedAt: finishedAt };
    }
    if (
        status === "retryable_rejected" ||
        status === "permanent_rejected" ||
        status === "unknown"
    ) {
        return {
            state: "failed",
            reason:
                status === "permanent_rejected" &&
                errorCode === "authorization_failed"
                    ? "authorization_rejected"
                    : status,
        };
    }
    return { state: status };
}

export interface RequiredOwnerSnapshot {
    userId: string;
    emailCredentialId: number;
    email: string;
    displayLanguage: DisplayLanguage;
}

export interface RequiredOwnerCopySet {
    requiredOwnerUserIds: string[];
    ownerSnapshots: RequiredOwnerSnapshot[] | undefined;
}

export function resolveDeliverableOwnerSnapshots({
    requiredOwnerUserIds,
    facilitatorUserId,
    candidates,
}: {
    requiredOwnerUserIds: readonly string[];
    facilitatorUserId: string;
    candidates: readonly RequiredOwnerSnapshot[];
}): RequiredOwnerSnapshot[] | undefined {
    const requiredIds = [...new Set(requiredOwnerUserIds)];
    const requiredIdSet = new Set(requiredIds);
    const candidateByUserId = new Map<string, RequiredOwnerSnapshot>();
    for (const candidate of candidates) {
        if (!requiredIdSet.has(candidate.userId)) continue;
        if (candidateByUserId.has(candidate.userId)) return undefined;
        candidateByUserId.set(candidate.userId, candidate);
    }
    if (!candidateByUserId.has(facilitatorUserId)) return undefined;
    return requiredIds.flatMap((userId) => {
        const candidate = candidateByUserId.get(userId);
        return candidate === undefined ? [] : [candidate];
    });
}

export function resolveRequiredOwnerCopySet({
    requiredOwnerUserIds,
    facilitatorUserId,
    candidates,
}: {
    requiredOwnerUserIds: readonly string[];
    facilitatorUserId: string;
    candidates: readonly RequiredOwnerSnapshot[];
}): RequiredOwnerCopySet {
    const uniqueRequiredOwnerUserIds = [...new Set(requiredOwnerUserIds)];
    return {
        requiredOwnerUserIds: uniqueRequiredOwnerUserIds,
        ownerSnapshots: resolveDeliverableOwnerSnapshots({
            requiredOwnerUserIds: uniqueRequiredOwnerUserIds,
            facilitatorUserId,
            candidates,
        }),
    };
}

interface BuildPreferenceGroupsParams {
    globalPaused: boolean;
    projectRows: readonly PreferenceProjectDao[];
    conversationRows: readonly PreferenceConversationDao[];
    ownerByProjectId: ReadonlyMap<
        number,
        ConversationEmailUpdatePreferenceAvatar
    >;
    conversationNextCursorByGroup: ReadonlyMap<string, string>;
}

export function buildConversationEmailPreferenceGroups({
    globalPaused,
    projectRows,
    conversationRows,
    ownerByProjectId,
    conversationNextCursorByGroup,
}: BuildPreferenceGroupsParams): ConversationEmailUpdatePreferenceGroup[] {
    const projectById = new Map(
        projectRows.map((row) => [row.project_id, row]),
    );
    const conversationByProject = new Map<
        number,
        PreferenceConversationDao[]
    >();
    const noProjectRows: PreferenceConversationDao[] = [];
    for (const row of conversationRows) {
        if (row.scope_kind === "no_project") {
            noProjectRows.push(row);
            continue;
        }
        const rows = conversationByProject.get(row.project_id) ?? [];
        rows.push(row);
        conversationByProject.set(row.project_id, rows);
    }

    const projectIds = new Set([
        ...projectRows.map((row) => row.project_id),
        ...conversationByProject.keys(),
    ]);
    const groups: ConversationEmailUpdatePreferenceGroup[] = [];
    for (const projectId of [...projectIds].sort(
        (left, right) => left - right,
    )) {
        const project = projectById.get(projectId);
        const children = conversationByProject.get(projectId) ?? [];
        const firstChild = children.at(0);
        if (project === undefined && firstChild === undefined) continue;
        const projectEnabled = project?.enabled;
        const owner = ownerByProjectId.get(projectId);
        const conversationNextCursor = conversationNextCursorByGroup.get(
            `project:${project?.project_slug ?? firstChild?.project_slug ?? ""}`,
        );
        groups.push({
            kind: "project",
            projectSlug:
                project?.project_slug ?? firstChild?.project_slug ?? "",
            projectTitle:
                project?.project_title ?? firstChild?.project_title ?? "",
            state:
                projectEnabled === undefined
                    ? "undisclosed"
                    : projectEnabled
                      ? "enabled"
                      : "disabled",
            resolvedEnabled: !globalPaused && projectEnabled === true,
            ...(owner === undefined ? {} : { owner }),
            ...(conversationNextCursor === undefined
                ? {}
                : { conversationNextCursor }),
            availability:
                (project?.available ??
                children.some((conversation) => conversation.available))
                    ? "available"
                    : "temporarily_unavailable",
            conversations: children.map((row) => ({
                conversationSlugId: row.conversation_slug_id,
                conversationTitle: row.conversation_title,
                ...(row.conversation_enabled === undefined
                    ? row.scope_kind === "project" &&
                      row.project_enabled !== undefined
                        ? {
                              preferenceKind: "project_inherited",
                              state: "undisclosed",
                          }
                        : {
                              preferenceKind: "undisclosed",
                              state: "undisclosed",
                          }
                    : {
                          preferenceKind: "explicit",
                          state: row.conversation_enabled
                              ? "enabled"
                              : "disabled",
                      }),
                resolvedEnabled: resolveConversationEmailPreference({
                    globalPaused,
                    projectEnabled: row.project_enabled,
                    conversationEnabled: row.conversation_enabled,
                    scopeKind: "project",
                }),
                availability: row.available
                    ? "available"
                    : "temporarily_unavailable",
            })),
        });
    }
    if (noProjectRows.length > 0) {
        const conversationNextCursor =
            conversationNextCursorByGroup.get("no-project");
        groups.push({
            kind: "no_project",
            ...(conversationNextCursor === undefined
                ? {}
                : { conversationNextCursor }),
            availability: noProjectRows.some((row) => row.available)
                ? "available"
                : "temporarily_unavailable",
            conversations: noProjectRows.map((row) => {
                const owner = ownerByProjectId.get(row.project_id);
                return {
                    conversationSlugId: row.conversation_slug_id,
                    conversationTitle: row.conversation_title,
                    ...(owner === undefined ? {} : { owner }),
                    ...(row.conversation_enabled === undefined
                        ? {
                              preferenceKind: "undisclosed",
                              state: "undisclosed",
                          }
                        : {
                              preferenceKind: "explicit",
                              state: row.conversation_enabled
                                  ? "enabled"
                                  : "disabled",
                          }),
                    resolvedEnabled: resolveConversationEmailPreference({
                        globalPaused,
                        projectEnabled: undefined,
                        conversationEnabled: row.conversation_enabled,
                        scopeKind: "no_project",
                    }),
                    availability: row.available
                        ? "available"
                        : "temporarily_unavailable",
                };
            }),
        });
    }
    return groups;
}

function isUniqueViolation(error: unknown): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
    );
}

function getProjectScopeKind(
    autoProvisionedForOrganizationId: number | null,
): "project" | "no_project" {
    return autoProvisionedForOrganizationId === null ? "project" : "no_project";
}

async function getPrimaryEmail({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}) {
    const rows = await db
        .select({
            credential_id: emailTable.id,
            email: emailTable.email,
            display_language: userDisplayLanguageTable.languageCode,
        })
        .from(emailTable)
        .innerJoin(
            userTable,
            and(
                eq(userTable.id, emailTable.userId),
                eq(userTable.isDeleted, false),
            ),
        )
        .leftJoin(
            userDisplayLanguageTable,
            eq(userDisplayLanguageTable.userId, emailTable.userId),
        )
        .where(
            and(
                eq(emailTable.userId, userId),
                eq(emailTable.type, "primary"),
                eq(emailTable.isDeleted, false),
            ),
        )
        .limit(1);
    return rows.at(0);
}

async function listAuthorizedConversations({
    db,
    userId,
    organizationIds,
    projectId,
    conversationId,
    conversationIds,
    selection,
}: {
    db: PostgresJsDatabase;
    userId: string;
    organizationIds: readonly number[];
    projectId?: number;
    conversationId?: number;
    conversationIds?: readonly number[];
    selection?: ConversationEmailUpdateSelection;
}) {
    const authorizedProject = db
        .selectDistinctOn([projectTable.id], {
            projectId: sql<number>`${projectTable.id}`.as(
                "authorized_project_id",
            ),
            organizationId:
                sql<number>`${projectOrganizationOwnershipTable.organizationId}`.as(
                    "authorized_organization_id",
                ),
        })
        .from(projectTable)
        .innerJoin(
            projectOrganizationOwnershipTable,
            and(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    projectTable.id,
                ),
                isNull(projectOrganizationOwnershipTable.deletedAt),
            ),
        )
        .innerJoin(
            organizationTable,
            and(
                eq(
                    organizationTable.id,
                    projectOrganizationOwnershipTable.organizationId,
                ),
                isNull(organizationTable.deletedAt),
            ),
        )
        .where(
            and(
                isNull(projectTable.deletedAt),
                inArray(organizationTable.id, [...organizationIds]),
                projectId === undefined
                    ? undefined
                    : eq(projectTable.id, projectId),
                selection?.kind === "project"
                    ? eq(projectTable.slug, selection.projectSlug)
                    : undefined,
            ),
        )
        .orderBy(
            projectTable.id,
            projectOrganizationOwnershipTable.organizationId,
        )
        .as("authorized_project");

    const rows = await db
        .select({
            project_id: projectTable.id,
            project_slug: projectTable.slug,
            project_title: projectTable.title,
            project_visibility: projectTable.directoryVisibility,
            projectSlugId: projectTable.slugId,
            publicSlug: projectPublicSlugTable.slug,
            auto_provisioned_for_organization_id:
                projectTable.autoProvisionedForOrganizationId,
            project_default_enabled:
                projectTable.conversationEmailUpdateDefaultEnabled,
            conversation_id: conversationTable.id,
            conversation_slug_id: conversationTable.slugId,
            conversation_title: conversationContentTable.title,
            participation_mode: getEffectiveConversationParticipationMode(
                projectTable.participationMode,
            ),
            conversation_override:
                conversationTable.conversationEmailUpdateEnabledOverride,
            contact_first_name: projectContactTable.firstName,
            contact_last_name: projectContactTable.lastName,
            contact_email: projectContactTable.email,
            authorizing_organization_id: authorizedProject.organizationId,
            safety_blocked: exists(
                db
                    .select({
                        id: conversationEmailUpdateScopeSafetyBlockTable.id,
                    })
                    .from(conversationEmailUpdateScopeSafetyBlockTable)
                    .where(
                        and(
                            isNull(
                                conversationEmailUpdateScopeSafetyBlockTable.liftedAt,
                            ),
                            or(
                                and(
                                    eq(
                                        conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                                        "organization",
                                    ),
                                    eq(
                                        conversationEmailUpdateScopeSafetyBlockTable.organizationId,
                                        authorizedProject.organizationId,
                                    ),
                                ),
                                and(
                                    eq(
                                        conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                                        "project",
                                    ),
                                    eq(
                                        conversationEmailUpdateScopeSafetyBlockTable.projectId,
                                        projectTable.id,
                                    ),
                                ),
                                and(
                                    eq(
                                        conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                                        "conversation",
                                    ),
                                    eq(
                                        conversationEmailUpdateScopeSafetyBlockTable.conversationId,
                                        conversationTable.id,
                                    ),
                                ),
                                and(
                                    eq(
                                        conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                                        "facilitator",
                                    ),
                                    eq(
                                        conversationEmailUpdateScopeSafetyBlockTable.facilitatorUserId,
                                        userId,
                                    ),
                                ),
                            ),
                        ),
                    ),
            ),
        })
        .from(authorizedProject)
        .innerJoin(
            projectTable,
            eq(projectTable.id, authorizedProject.projectId),
        )
        .leftJoin(
            projectPublicSlugTable,
            and(
                eq(projectPublicSlugTable.projectId, projectTable.id),
                eq(projectPublicSlugTable.isCurrent, true),
            ),
        )
        .innerJoin(
            conversationTable,
            and(
                eq(conversationTable.projectId, projectTable.id),
                publishedSource,
                conversationId === undefined
                    ? undefined
                    : eq(conversationTable.id, conversationId),
                conversationIds === undefined
                    ? undefined
                    : inArray(conversationTable.id, [...conversationIds]),
                selection === undefined
                    ? undefined
                    : selection.kind === "project"
                      ? inArray(
                            conversationTable.slugId,
                            selection.conversationSlugIds,
                        )
                      : eq(
                            conversationTable.slugId,
                            selection.conversationSlugId,
                        ),
            ),
        )
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .leftJoin(
            projectContactTable,
            and(
                eq(projectContactTable.projectId, projectTable.id),
                isNull(projectContactTable.deletedAt),
            ),
        )
        .orderBy(projectTable.slug, conversationTable.slugId);

    return rows.map((row) => {
        const contactName =
            `${row.contact_first_name ?? ""} ${row.contact_last_name ?? ""}`.trim();
        return {
            project_id: row.project_id,
            project_slug: row.project_slug,
            project_title: row.project_title,
            project_listed: row.project_visibility === "listed",
            projectSlugId: row.projectSlugId,
            publicSlug: row.publicSlug ?? undefined,
            scope_kind: getProjectScopeKind(
                row.auto_provisioned_for_organization_id,
            ),
            configured: isConversationEmailUpdateConfigured({
                projectDefaultEnabled: row.project_default_enabled,
                conversationOverrideEnabled: row.conversation_override,
            }),
            conversation_id: row.conversation_id,
            conversation_slug_id: row.conversation_slug_id,
            conversation_title: row.conversation_title,
            participation_mode: row.participation_mode,
            contact_name: contactName === "" ? null : contactName,
            contact_email: row.contact_email,
            authorizing_organization_id: row.authorizing_organization_id,
            safety_blocked: row.safety_blocked === true,
        };
    });
}

function historyProjectVisibilityPredicate({
    db,
    organizationIds,
}: {
    db: PostgresJsDatabase;
    organizationIds: readonly number[];
}) {
    return and(
        isNull(projectTable.deletedAt),
        exists(
            db
                .select({ id: projectOrganizationOwnershipTable.id })
                .from(projectOrganizationOwnershipTable)
                .innerJoin(
                    organizationTable,
                    and(
                        eq(
                            organizationTable.id,
                            projectOrganizationOwnershipTable.organizationId,
                        ),
                        isNull(organizationTable.deletedAt),
                    ),
                )
                .where(
                    and(
                        eq(
                            projectOrganizationOwnershipTable.projectId,
                            projectTable.id,
                        ),
                        isNull(projectOrganizationOwnershipTable.deletedAt),
                        inArray(organizationTable.id, [...organizationIds]),
                    ),
                ),
        ),
    );
}

async function isHistoryContextVisible({
    db,
    organizationIds,
    context,
}: {
    db: PostgresJsDatabase;
    organizationIds: readonly number[];
    context: HistoryContext;
}): Promise<boolean> {
    const visibility = and(
        historyProjectPredicate(context),
        historyProjectVisibilityPredicate({
            db,
            organizationIds,
        }),
    );
    if (
        "conversationSlugId" in context &&
        context.conversationSlugId !== undefined
    ) {
        const rows = await db
            .select({ id: conversationTable.id })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .where(
                and(
                    visibility,
                    eq(conversationTable.slugId, context.conversationSlugId),
                    context.kind === "management_project"
                        ? publishedSource
                        : undefined,
                ),
            )
            .limit(1);
        return rows.length > 0;
    }

    const rows = await db
        .select({ id: projectTable.id })
        .from(projectTable)
        .where(visibility)
        .limit(1);
    return rows.length > 0;
}

function isSendingEnabled({
    row,
    operationallyEnabled,
}: {
    row: AuthorizedConversationDao;
    operationallyEnabled: boolean;
}): boolean {
    return resolveConversationEmailSendingAvailability({
        operationallyEnabled,
        featureAvailable: true,
        safetyBlocked: row.safety_blocked,
        configuredEnabled: row.configured,
        hasParticipantContactEmail:
            normalizeContactEmail(row.contact_email) !== undefined,
    }).available;
}

interface ResolvedSelection {
    project: AuthorizedConversationDao;
    conversations: AuthorizedConversationDao[];
}

type ResolveSelectionResult =
    | { success: true; value: ResolvedSelection }
    | {
          success: false;
          reason: "scope_not_found" | "conversation_not_in_scope";
      };

async function readAuthorizedSelection(params: {
    db: PostgresJsDatabase;
    userId: string;
    organizationIds: readonly number[];
    projectId: number | undefined;
    selection: ConversationEmailUpdateSelection;
}): Promise<ResolveSelectionResult> {
    const { db, organizationIds, projectId, selection } = params;
    const rows = await listAuthorizedConversations(params);
    if (selection.kind === "project") {
        const project = rows.at(0);
        if (project === undefined) {
            // Only an empty selection result needs a second query to distinguish
            // a visible workspace from an inaccessible project.
            const visible = await db
                .select({ id: projectTable.id })
                .from(projectTable)
                .innerJoin(
                    conversationTable,
                    eq(conversationTable.projectId, projectTable.id),
                )
                .where(
                    and(
                        historyProjectVisibilityPredicate({
                            db,
                            organizationIds,
                        }),
                        eq(projectTable.slug, selection.projectSlug),
                        projectId === undefined
                            ? undefined
                            : eq(projectTable.id, projectId),
                        publishedSource,
                    ),
                )
                .limit(1);
            return {
                success: false,
                reason: visible.length
                    ? "conversation_not_in_scope"
                    : "scope_not_found",
            };
        }
        if (rows.length !== selection.conversationSlugIds.length) {
            return { success: false, reason: "conversation_not_in_scope" };
        }
        return { success: true, value: { project, conversations: rows } };
    }
    const conversation = rows.at(0);
    if (!conversation && projectId !== undefined)
        return { success: false, reason: "scope_not_found" };
    return conversation?.scope_kind !== "no_project"
        ? { success: false, reason: "conversation_not_in_scope" }
        : {
              success: true,
              value: { project: conversation, conversations: [conversation] },
          };
}

// Both estimates start with the same deliverable subscribers. Project scope
// and owner exclusions differ between one selection and a workspace batch.
function audienceSubscribers({
    db,
    conversationIds,
    cutoffAt,
}: {
    db: PostgresJsDatabase;
    conversationIds: readonly number[];
    cutoffAt: Date;
}) {
    const participation = emailSubscribers({
        db,
        cutoffAt,
        scope: { kind: "conversation_ids", conversationIds },
    }).as("participation");
    const complaint = conversationEmailUpdateUserComplaintSuppressionTable;
    const suppression = conversationEmailUpdateEmailSuppressionTable;
    return db
        .select({
            userId: participation.userId,
            conversationId: participation.conversationId,
        })
        .from(participation)
        .innerJoin(
            userTable,
            and(
                eq(userTable.id, participation.userId),
                eq(userTable.isDeleted, false),
            ),
        )
        .innerJoin(
            emailTable,
            and(
                eq(emailTable.userId, participation.userId),
                eq(emailTable.type, "primary"),
                eq(emailTable.isDeleted, false),
            ),
        )
        .leftJoin(
            conversationEmailUpdateUserGlobalSettingTable,
            eq(
                conversationEmailUpdateUserGlobalSettingTable.userId,
                participation.userId,
            ),
        )
        .where(
            and(
                buildConversationEmailGlobalPreferenceCondition({
                    choiceAtOrBefore: cutoffAt,
                }),
                notExists(
                    db
                        .select({ id: complaint.id })
                        .from(complaint)
                        .where(
                            and(
                                eq(complaint.userId, participation.userId),
                                isNull(complaint.liftedAt),
                            ),
                        ),
                ),
                notExists(
                    db
                        .select({ id: suppression.id })
                        .from(suppression)
                        .where(
                            and(
                                eq(
                                    suppression.canonicalEmail,
                                    emailTable.email,
                                ),
                                isNull(suppression.liftedAt),
                            ),
                        ),
                ),
            ),
        )
        .as("subscribers");
}

async function countEligibleAudience({
    db,
    selection,
    cutoffAt,
    excludedUserIds,
}: {
    db: PostgresJsDatabase;
    selection: ResolvedSelection;
    cutoffAt: Date;
    excludedUserIds: readonly string[];
}): Promise<number> {
    if (!selection.conversations.at(0)?.configured) return 0;
    const subscribers = audienceSubscribers({
        db,
        cutoffAt,
        conversationIds: selection.conversations.map(
            (row) => row.conversation_id,
        ),
    });
    const project = conversationEmailUpdateUserProjectPreferenceTable;
    const activity = conversationEmailUpdateUserConversationPreferenceTable;
    const rows = await db
        .select({ eligible_count: countDistinct(subscribers.userId) })
        .from(subscribers)
        .leftJoin(
            project,
            and(
                eq(project.userId, subscribers.userId),
                eq(project.projectId, selection.project.project_id),
            ),
        )
        .leftJoin(
            activity,
            and(
                eq(activity.userId, subscribers.userId),
                eq(activity.conversationId, subscribers.conversationId),
            ),
        )
        .where(
            and(
                buildConversationEmailPreferenceCondition({
                    preferenceScope: NEW_EMAIL_UPDATE_PREFERENCE_SCOPE,
                    choiceAtOrBefore: cutoffAt,
                }),
                excludedUserIds.length === 0
                    ? undefined
                    : notInArray(subscribers.userId, [...excludedUserIds]),
            ),
        );
    return rows.at(0)?.eligible_count ?? 0;
}

function buildRequiredOwnerRowsQuery({
    db,
    projectIds,
}: {
    db: PostgresJsDatabase;
    projectIds: NonEmptyArray<number>;
}) {
    return db
        .selectDistinct({
            projectId: projectOrganizationOwnershipTable.projectId,
            userId: organizationMembershipTable.userId,
        })
        .from(organizationMembershipTable)
        .innerJoin(
            projectOrganizationOwnershipTable,
            and(
                eq(
                    projectOrganizationOwnershipTable.organizationId,
                    organizationMembershipTable.organizationId,
                ),
                isNull(projectOrganizationOwnershipTable.deletedAt),
            ),
        )
        .innerJoin(
            organizationTable,
            and(
                eq(
                    organizationTable.id,
                    organizationMembershipTable.organizationId,
                ),
                isNull(organizationTable.deletedAt),
            ),
        )
        .where(
            and(
                inArray(projectOrganizationOwnershipTable.projectId, [
                    ...projectIds,
                ]),
                isNull(organizationMembershipTable.deletedAt),
                inArray(
                    organizationMembershipTable.role,
                    organizationRolesWithCapability(
                        "conversation_email_update",
                    ),
                ),
            ),
        );
}

function buildWorkspaceAudienceEstimateQuery({
    db,
    cutoffAt,
    conversationIds,
    projectIds,
}: {
    db: PostgresJsDatabase;
    cutoffAt: Date;
    conversationIds: NonEmptyArray<number>;
    projectIds: NonEmptyArray<number>;
}) {
    const subscribers = audienceSubscribers({ db, cutoffAt, conversationIds });
    const project = conversationEmailUpdateUserProjectPreferenceTable;
    const activity = conversationEmailUpdateUserConversationPreferenceTable;
    const requiredOwners = buildRequiredOwnerRowsQuery({
        db,
        projectIds,
    }).as("workspace_required_owner");
    return db
        .select({
            conversationId: subscribers.conversationId,
            eligibleCount: countDistinct(subscribers.userId),
        })
        .from(subscribers)
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, subscribers.conversationId),
        )
        .leftJoin(
            project,
            and(
                eq(project.userId, subscribers.userId),
                eq(project.projectId, conversationTable.projectId),
            ),
        )
        .leftJoin(
            activity,
            and(
                eq(activity.userId, subscribers.userId),
                eq(activity.conversationId, subscribers.conversationId),
            ),
        )
        .leftJoin(
            requiredOwners,
            and(
                eq(requiredOwners.projectId, conversationTable.projectId),
                eq(requiredOwners.userId, subscribers.userId),
            ),
        )
        .where(
            and(
                isNull(requiredOwners.userId),
                buildConversationEmailPreferenceCondition({
                    preferenceScope: NEW_EMAIL_UPDATE_PREFERENCE_SCOPE,
                    choiceAtOrBefore: cutoffAt,
                }),
            ),
        )
        .groupBy(subscribers.conversationId);
}

async function listRequiredOwnerUserIds({
    db,
    projectId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
}): Promise<string[]> {
    const rows = await buildRequiredOwnerRowsQuery({
        db,
        projectIds: [projectId],
    });
    return rows.map((row) => row.userId);
}

async function listWorkspaceAudienceEstimates({
    db,
    rows,
    cutoffAt,
}: {
    db: PostgresJsDatabase;
    rows: readonly AuthorizedConversationDao[];
    cutoffAt: Date;
}): Promise<ReadonlyMap<number, number>> {
    const estimates = new Map<number, number>();
    for (const batchRows of splitWorkspaceAudienceEstimateBatches({
        items: rows.filter((row) => row.configured),
    })) {
        const [firstBatchRow, ...remainingBatchRows] = batchRows;
        const conversationIds: NonEmptyArray<number> = [
            firstBatchRow.conversation_id,
            ...remainingBatchRows.map((row) => row.conversation_id),
        ];
        const [firstProjectId, ...remainingProjectIds] = new Set(
            batchRows.map((row) => row.project_id),
        );
        const estimateRows = await buildWorkspaceAudienceEstimateQuery({
            db,
            cutoffAt,
            conversationIds,
            projectIds: [firstProjectId, ...remainingProjectIds],
        });
        for (const row of estimateRows) {
            estimates.set(row.conversationId, row.eligibleCount);
        }
    }
    return estimates;
}

export async function lockRequiredOwnerUserIds({
    db,
    organizationIds,
}: {
    db: PostgresJsDatabase;
    organizationIds: readonly number[];
}): Promise<string[]> {
    const orderedOrganizationIds = [...new Set(organizationIds)].sort(
        (left, right) => left - right,
    );
    if (orderedOrganizationIds.length === 0) return [];

    // Freeze the required-copy recipient set, not the caller's authorization.
    // Parent UPDATE locks make concurrent FK inserts wait; keep organization
    // then membership order across projects.
    const organizations = await db
        .select({ id: organizationTable.id })
        .from(organizationTable)
        .where(
            and(
                inArray(organizationTable.id, orderedOrganizationIds),
                isNull(organizationTable.deletedAt),
            ),
        )
        .orderBy(organizationTable.id)
        .for("update");
    if (organizations.length === 0) return [];

    const memberships = await db
        .select({
            id: organizationMembershipTable.id,
            userId: organizationMembershipTable.userId,
            role: organizationMembershipTable.role,
        })
        .from(organizationMembershipTable)
        .where(
            and(
                inArray(
                    organizationMembershipTable.organizationId,
                    organizations.map((organization) => organization.id),
                ),
                isNull(organizationMembershipTable.deletedAt),
            ),
        )
        .orderBy(organizationMembershipTable.id)
        .for("update");
    if (memberships.length === 0) return [];

    return [
        ...new Set(
            memberships
                .filter((membership) =>
                    organizationRoleHasCapability({
                        role: membership.role,
                        capability: "conversation_email_update",
                    }),
                )
                .map((membership) => membership.userId),
        ),
    ];
}

async function resolveRequiredOwnerCopies({
    db,
    projectId,
    conversationIds,
    facilitatorUserId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    conversationIds: readonly number[];
    facilitatorUserId: string;
}): Promise<RequiredOwnerCopySet> {
    const ownerships = await db
        .select({
            organizationId: projectOrganizationOwnershipTable.organizationId,
        })
        .from(projectOrganizationOwnershipTable)
        .innerJoin(
            organizationTable,
            and(
                eq(
                    organizationTable.id,
                    projectOrganizationOwnershipTable.organizationId,
                ),
                isNull(organizationTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(projectOrganizationOwnershipTable.projectId, projectId),
                isNull(projectOrganizationOwnershipTable.deletedAt),
            ),
        )
        .orderBy(projectOrganizationOwnershipTable.organizationId)
        .for("update", { of: projectOrganizationOwnershipTable });
    const organizationIds = ownerships.map((row) => row.organizationId);
    if (organizationIds.length === 0) {
        return { requiredOwnerUserIds: [], ownerSnapshots: undefined };
    }

    const activeSafetyBlocks = await db
        .select({ id: conversationEmailUpdateScopeSafetyBlockTable.id })
        .from(conversationEmailUpdateScopeSafetyBlockTable)
        .where(
            and(
                isNull(conversationEmailUpdateScopeSafetyBlockTable.liftedAt),
                or(
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "organization",
                        ),
                        inArray(
                            conversationEmailUpdateScopeSafetyBlockTable.organizationId,
                            organizationIds,
                        ),
                    ),
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "project",
                        ),
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.projectId,
                            projectId,
                        ),
                    ),
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "conversation",
                        ),
                        inArray(
                            conversationEmailUpdateScopeSafetyBlockTable.conversationId,
                            conversationIds,
                        ),
                    ),
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "facilitator",
                        ),
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.facilitatorUserId,
                            facilitatorUserId,
                        ),
                    ),
                ),
            ),
        )
        .limit(1);
    const requiredOwnerUserIds = await lockRequiredOwnerUserIds({
        db,
        organizationIds,
    });
    if (requiredOwnerUserIds.length === 0) {
        return { requiredOwnerUserIds, ownerSnapshots: undefined };
    }
    if (activeSafetyBlocks.length > 0) {
        return { requiredOwnerUserIds, ownerSnapshots: undefined };
    }

    const accounts = await db
        .select({
            userId: userTable.id,
            emailCredentialId: emailTable.id,
            email: emailTable.email,
            displayLanguage: userDisplayLanguageTable.languageCode,
        })
        .from(userTable)
        .innerJoin(
            emailTable,
            and(
                eq(emailTable.userId, userTable.id),
                eq(emailTable.type, "primary"),
                eq(emailTable.isDeleted, false),
            ),
        )
        .leftJoin(
            userDisplayLanguageTable,
            eq(userDisplayLanguageTable.userId, userTable.id),
        )
        .where(
            and(
                inArray(userTable.id, requiredOwnerUserIds),
                eq(userTable.isDeleted, false),
            ),
        )
        .orderBy(userTable.id);
    const complaintRows = await db
        .select({
            userId: conversationEmailUpdateUserComplaintSuppressionTable.userId,
        })
        .from(conversationEmailUpdateUserComplaintSuppressionTable)
        .where(
            and(
                inArray(
                    conversationEmailUpdateUserComplaintSuppressionTable.userId,
                    requiredOwnerUserIds,
                ),
                isNull(
                    conversationEmailUpdateUserComplaintSuppressionTable.liftedAt,
                ),
            ),
        );
    const accountEmails = accounts.map((row) => row.email);
    const suppressedEmailRows =
        accountEmails.length === 0
            ? []
            : await db
                  .select({
                      email: conversationEmailUpdateEmailSuppressionTable.canonicalEmail,
                  })
                  .from(conversationEmailUpdateEmailSuppressionTable)
                  .where(
                      and(
                          inArray(
                              conversationEmailUpdateEmailSuppressionTable.canonicalEmail,
                              accountEmails,
                          ),
                          isNull(
                              conversationEmailUpdateEmailSuppressionTable.liftedAt,
                          ),
                      ),
                  );
    const complainedUserIds = new Set(complaintRows.map((row) => row.userId));
    const suppressedEmails = new Set(
        suppressedEmailRows.map((row) => row.email),
    );
    return resolveRequiredOwnerCopySet({
        requiredOwnerUserIds,
        facilitatorUserId,
        candidates: accounts.flatMap((account) =>
            complainedUserIds.has(account.userId) ||
            suppressedEmails.has(account.email)
                ? []
                : [
                      {
                          userId: account.userId,
                          emailCredentialId: account.emailCredentialId,
                          email: account.email,
                          displayLanguage: account.displayLanguage ?? "en",
                      },
                  ],
        ),
    });
}

async function estimateResolvedSelection({
    db,
    selection,
    cutoffAt,
}: {
    db: PostgresJsDatabase;
    selection: ResolvedSelection;
    cutoffAt: Date;
}): Promise<{
    estimatedEligibleRecipientCount: number;
    requiredOwnerCopyCount: number;
}> {
    const requiredOwnerUserIds = await listRequiredOwnerUserIds({
        db,
        projectId: selection.project.project_id,
    });
    const estimatedEligibleRecipientCount = await countEligibleAudience({
        db,
        selection,
        cutoffAt,
        excludedUserIds: requiredOwnerUserIds,
    });
    return {
        estimatedEligibleRecipientCount,
        requiredOwnerCopyCount: requiredOwnerUserIds.length,
    };
}

function mapProjectScopeConversation({
    row,
    estimates,
    operationalSendingEnabled,
}: {
    row: AuthorizedConversationDao;
    estimates: ReadonlyMap<number, number>;
    operationalSendingEnabled: boolean;
}): ProjectScope["conversations"][number] {
    return {
        conversationSlugId: row.conversation_slug_id,
        title: row.conversation_title,
        participationMode: row.participation_mode,
        estimatedEligibleRecipientCount:
            estimates.get(row.conversation_id) ?? 0,
        sendingEnabled: isSendingEnabled({
            row,
            operationallyEnabled: operationalSendingEnabled,
        }),
    };
}

function createNoProjectScope({
    title,
    conversations,
}: {
    title: string;
    conversations: readonly NoProjectScope["conversations"][number][];
}): NoProjectScope | undefined {
    const firstConversation = conversations.at(0);
    return firstConversation === undefined
        ? undefined
        : {
              kind: "no_project",
              // The legacy Vue workspace DTO requires this literal. Reviews
              // and deliveries use the project's actual preference scope.
              unsubscribeScope: "conversation",
              title,
              conversations: [firstConversation, ...conversations.slice(1)],
          };
}

function groupScopes({
    rows,
    estimates,
    operationalSendingEnabled,
}: {
    rows: readonly AuthorizedConversationDao[];
    estimates: ReadonlyMap<number, number>;
    operationalSendingEnabled: boolean;
}): ConversationEmailUpdateScope[] {
    const projectRows = new Map<
        number,
        NonEmptyArray<AuthorizedConversationDao>
    >();
    for (const row of rows) {
        const current = projectRows.get(row.project_id);
        if (current === undefined) {
            projectRows.set(row.project_id, [row]);
        } else {
            current.push(row);
        }
    }
    const scopes: ConversationEmailUpdateScope[] = [];
    const noProjectScopes: NoProjectScope[] = [];
    for (const rowsInProject of projectRows.values()) {
        const [project, ...remainingRows] = rowsInProject;
        if (project.scope_kind === "no_project") {
            const scope = createNoProjectScope({
                title: project.project_title,
                conversations: rowsInProject.flatMap((row) => {
                    const participantContactEmail = normalizeContactEmail(
                        row.contact_email,
                    );
                    return participantContactEmail === undefined
                        ? []
                        : [
                              {
                                  ...mapProjectScopeConversation({
                                      row,
                                      estimates,
                                      operationalSendingEnabled,
                                  }),
                                  participantContactEmail,
                              },
                          ];
                }),
            });
            if (scope !== undefined) noProjectScopes.push(scope);
            continue;
        }
        const participantContactEmail = normalizeContactEmail(
            project.contact_email,
        );
        if (participantContactEmail === undefined) {
            continue;
        }
        scopes.push({
            kind: "project",
            unsubscribeScope: NEW_EMAIL_UPDATE_PREFERENCE_SCOPE,
            projectSlug: project.project_slug,
            title: project.project_title,
            participantContactEmail,
            conversations: [
                mapProjectScopeConversation({
                    row: project,
                    estimates,
                    operationalSendingEnabled,
                }),
                ...remainingRows.map((row) =>
                    mapProjectScopeConversation({
                        row,
                        estimates,
                        operationalSendingEnabled,
                    }),
                ),
            ],
        });
    }
    return [...scopes, ...noProjectScopes];
}

function historyBase(
    row: HistoryDao,
): Omit<
    ConversationEmailUpdateHistorySummary,
    "status" | "reason" | "conversations"
> {
    return {
        updateId: row.update_id,
        unsubscribeScope: row.participant_preference_scope,
        subject: row.subject,
        acceptedAt: row.accepted_at,
        audienceEstimate: row.audience_estimate,
        ownerCopyCount: row.owner_copy_count,
        scope:
            row.scope_kind === "listed_project"
                ? {
                      kind: "project",
                      title: row.project_title,
                      projectSlug: row.project_slug,
                  }
                : { kind: "no_project", title: row.project_title },
    };
}

function mapHistorySummary({
    row,
    conversations,
}: {
    row: HistoryDao;
    conversations: HistoryConversationDao[];
}): ConversationEmailUpdateHistorySummary {
    const base = {
        ...historyBase(row),
        conversations: conversations.map((conversation) => ({
            conversationSlugId: conversation.conversation_slug_id,
            title: conversation.conversation_title,
        })),
    };
    if (row.status === "failed") {
        return {
            ...base,
            status: row.status,
            reason: row.failure_reason ?? "materialization_failed",
        };
    }
    if (row.status === "stopping" || row.status === "stopped") {
        return {
            ...base,
            status: row.status,
            reason: row.stop_reason ?? "legal_or_abuse_block",
        };
    }
    return { ...base, status: row.status };
}

function mapHistoryRecord({
    row,
    conversations,
}: {
    row: HistoryDao;
    conversations: HistoryConversationDao[];
}): ConversationEmailUpdateHistoryRecord {
    return {
        ...mapHistorySummary({ row, conversations }),
        bodyHtml: row.body_html,
    };
}

async function loadHistoryConversations({
    db,
    updateIds,
}: {
    db: PostgresJsDatabase;
    updateIds: number[];
}) {
    if (updateIds.length === 0) return [];
    return await db
        .select({
            update_id: conversationEmailUpdateConversationTable.updateId,
            conversation_slug_id: conversationTable.slugId,
            conversation_title:
                conversationEmailUpdateConversationTable.conversationTitleSnapshot,
        })
        .from(conversationEmailUpdateConversationTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationEmailUpdateConversationTable.conversationId,
            ),
        )
        .where(
            inArray(
                conversationEmailUpdateConversationTable.updateId,
                updateIds,
            ),
        )
        .orderBy(
            conversationEmailUpdateConversationTable.updateId,
            conversationTable.slugId,
        );
}

const historyRowSelection = {
    internal_update_id: conversationEmailUpdateTable.id,
    update_id: conversationEmailUpdateTable.publicId,
    update_slug_id: conversationEmailUpdateTable.slugId,
    project_slug: projectTable.slug,
    scope_kind: conversationEmailUpdateTable.scopeKind,
    participant_preference_scope:
        conversationEmailUpdateDeliveryTable.participantPreferenceScope,
    project_title: conversationEmailUpdateTable.projectTitleSnapshot,
    subject: conversationEmailUpdateTable.subject,
    body_html: conversationEmailUpdateTable.bodyHtml,
    accepted_at: conversationEmailUpdateDeliveryTable.acceptedAt,
    audience_estimate:
        conversationEmailUpdateDeliveryTable.displayedParticipantEstimate,
    owner_copy_count:
        conversationEmailUpdateDeliveryTable.requiredOwnerCopyCount,
    status: conversationEmailUpdateDeliveryTable.status,
    failure_reason: conversationEmailUpdateDeliveryTable.failureReason,
    stop_reason: conversationEmailUpdateDeliveryTable.stopReason,
};

function historyContextPredicate({
    db,
    context,
}: {
    db: PostgresJsDatabase;
    context: HistoryContext;
}) {
    const project = historyProjectPredicate(context);
    if (
        "conversationSlugId" in context &&
        context.conversationSlugId !== undefined
    ) {
        return and(
            project,
            exists(
                db
                    .select({
                        update_id:
                            conversationEmailUpdateConversationTable.updateId,
                    })
                    .from(conversationEmailUpdateConversationTable)
                    .innerJoin(
                        conversationTable,
                        eq(
                            conversationTable.id,
                            conversationEmailUpdateConversationTable.conversationId,
                        ),
                    )
                    .where(
                        and(
                            eq(
                                conversationEmailUpdateConversationTable.updateId,
                                conversationEmailUpdateDeliveryTable.updateId,
                            ),
                            eq(
                                conversationTable.slugId,
                                context.conversationSlugId,
                            ),
                            context.kind === "management_project"
                                ? publishedSource
                                : undefined,
                        ),
                    ),
            ),
        );
    }
    return project;
}

function historyAccessPredicate({
    db,
    organizationIds,
    context,
}: {
    db: PostgresJsDatabase;
    organizationIds: readonly number[];
    context: HistoryContext;
}) {
    return and(
        historyProjectVisibilityPredicate({ db, organizationIds }),
        historyContextPredicate({ db, context }),
    );
}

interface HistoryCursorPosition {
    acceptedAt: Date;
    internalUpdateId: number;
}

async function resolveHistoryCursorPosition({
    db,
    organizationIds,
    context,
    cursor,
}: {
    db: PostgresJsDatabase;
    organizationIds: readonly number[];
    context: HistoryContext;
    cursor: string;
}): Promise<HistoryCursorPosition | undefined> {
    const rows = await db
        .select({
            acceptedAt: conversationEmailUpdateDeliveryTable.acceptedAt,
            internalUpdateId: conversationEmailUpdateDeliveryTable.updateId,
        })
        .from(conversationEmailUpdateDeliveryTable)
        .innerJoin(
            conversationEmailUpdateTable,
            eq(
                conversationEmailUpdateTable.id,
                conversationEmailUpdateDeliveryTable.updateId,
            ),
        )
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationEmailUpdateDeliveryTable.projectId),
        )
        .where(
            and(
                historyAccessPredicate({ db, organizationIds, context }),
                context.kind === "management_project"
                    ? eq(conversationEmailUpdateTable.slugId, cursor)
                    : eq(conversationEmailUpdateTable.publicId, cursor),
            ),
        )
        .limit(1);
    return rows.at(0);
}

async function queryVisibleHistoryRows({
    db,
    organizationIds,
    context,
    cursorPosition,
    publicUpdateId,
    updateSlugId,
    limit,
}: {
    db: PostgresJsDatabase;
    organizationIds: readonly number[];
    context: HistoryContext;
    cursorPosition: HistoryCursorPosition | undefined;
    publicUpdateId: string | undefined;
    updateSlugId?: string;
    limit: number;
}) {
    const keysetPredicate =
        cursorPosition === undefined
            ? undefined
            : or(
                  lt(
                      conversationEmailUpdateDeliveryTable.acceptedAt,
                      cursorPosition.acceptedAt,
                  ),
                  and(
                      eq(
                          conversationEmailUpdateDeliveryTable.acceptedAt,
                          cursorPosition.acceptedAt,
                      ),
                      lt(
                          conversationEmailUpdateDeliveryTable.updateId,
                          cursorPosition.internalUpdateId,
                      ),
                  ),
              );
    return await db
        .select(historyRowSelection)
        .from(conversationEmailUpdateDeliveryTable)
        .innerJoin(
            conversationEmailUpdateTable,
            eq(
                conversationEmailUpdateTable.id,
                conversationEmailUpdateDeliveryTable.updateId,
            ),
        )
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationEmailUpdateDeliveryTable.projectId),
        )
        .where(
            and(
                historyAccessPredicate({ db, organizationIds, context }),
                keysetPredicate,
                updateSlugId === undefined
                    ? undefined
                    : eq(conversationEmailUpdateTable.slugId, updateSlugId),
                publicUpdateId === undefined
                    ? undefined
                    : eq(conversationEmailUpdateTable.publicId, publicUpdateId),
            ),
        )
        .orderBy(
            desc(conversationEmailUpdateDeliveryTable.acceptedAt),
            desc(conversationEmailUpdateDeliveryTable.updateId),
        )
        .limit(limit);
}

async function readHistoryPage({
    db,
    organizationIds,
    context,
    cursor,
    limit,
    updateSlugId,
    publicUpdateId,
}: {
    db: PostgresJsDatabase;
    organizationIds: readonly number[];
    context: HistoryContext;
    cursor?: string;
    limit: number;
    updateSlugId?: string;
    publicUpdateId?: string;
}) {
    if (!(await isHistoryContextVisible({ db, organizationIds, context })))
        return { success: false, reason: "context_not_found" } as const;
    const cursorPosition =
        cursor === undefined
            ? undefined
            : await resolveHistoryCursorPosition({
                  db,
                  organizationIds,
                  context,
                  cursor,
              });
    if (cursor !== undefined && !cursorPosition)
        return { success: false, reason: "invalid_cursor" } as const;
    const rows = await queryVisibleHistoryRows({
        db,
        organizationIds,
        context,
        cursorPosition,
        publicUpdateId,
        updateSlugId,
        limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const conversations = await loadHistoryConversations({
        db,
        updateIds: page.map((row) => row.internal_update_id),
    });
    const last = rows.length > limit ? page.at(-1) : undefined;
    return {
        success: true,
        items: page.map((row) => ({
            updateSlugId: row.update_slug_id,
            record: mapHistoryRecord({
                row,
                conversations: conversations.filter(
                    (item) => item.update_id === row.internal_update_id,
                ),
            }),
        })),
        nextCursor:
            context.kind === "management_project"
                ? last?.update_slug_id
                : last?.update_id,
    } as const;
}

/** Project-scoped sent history and detail use the same membership, audience and delivery predicates. */
export async function readManagementEmailHistory({
    db,
    userId,
    projectSlugId,
    conversationSlugId,
    selection,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectSlugId: string;
    conversationSlugId?: string;
    selection:
        | { kind: "list"; cursor?: string; limit: number }
        | { kind: "legacy-sent"; updateId: string }
        | { kind: "sent"; updateSlugId: string };
}) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const { organizationIds } = await getConversationEmailUpdateActor({
                db: tx,
                userId,
            });
            const context: ManagementHistoryContext = {
                kind: "management_project",
                projectSlugId,
                conversationSlugId,
            };
            const params = { db: tx, organizationIds, context };
            if (selection.kind === "list")
                return await readHistoryPage({
                    ...params,
                    limit: selection.limit,
                    cursor: selection.cursor,
                });
            const detail = await readHistoryPage({
                ...params,
                limit: 1,
                ...(selection.kind === "sent"
                    ? { updateSlugId: selection.updateSlugId }
                    : { publicUpdateId: selection.updateId }),
            });
            if (!detail.success) return detail;
            const item = detail.items.at(0);
            return item
                ? ({ success: true, ...item } as const)
                : ({ success: false, reason: "update_not_found" } as const);
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

async function hasVisibleHistory({
    db,
    organizationIds,
    context,
}: {
    db: PostgresJsDatabase;
    organizationIds: readonly number[];
    context: HistoryContext;
}): Promise<boolean> {
    const rows = await db
        .select({ id: conversationEmailUpdateDeliveryTable.id })
        .from(conversationEmailUpdateDeliveryTable)
        .innerJoin(
            conversationEmailUpdateTable,
            eq(
                conversationEmailUpdateTable.id,
                conversationEmailUpdateDeliveryTable.updateId,
            ),
        )
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationEmailUpdateDeliveryTable.projectId),
        )
        .where(historyAccessPredicate({ db, organizationIds, context }))
        .limit(1);
    return rows.length > 0;
}

export type PreferenceGroupKey =
    | { kind: "project"; projectId: number; projectSlug: string }
    | { kind: "no_project" };

function preferenceGroupKey(group: PreferenceGroupKey): string {
    return group.kind === "project"
        ? `project:${group.projectSlug}`
        : "no-project";
}

function preferenceSearchFingerprint(search: string | undefined): string {
    return createHash("sha256")
        .update(search?.toLocaleLowerCase() ?? "")
        .digest("base64url");
}

function encodePreferenceGroupCursor({
    projectId,
    search,
}: {
    projectId: number;
    search: string | undefined;
}): string {
    return `preference-groups:v1:${preferenceSearchFingerprint(search)}:${projectId.toString()}`;
}

function parsePreferenceGroupCursor({
    cursor,
    search,
}: {
    cursor: string;
    search: string | undefined;
}): number | undefined {
    const match = /^preference-groups:v1:([A-Za-z0-9_-]{43}):(\d+)$/.exec(
        cursor,
    );
    if (match?.[1] !== preferenceSearchFingerprint(search)) {
        return undefined;
    }
    const projectId = Number(match[2]);
    return Number.isSafeInteger(projectId) ? projectId : undefined;
}

async function resolvePreferenceProjectGroupKey({
    db,
    projectSlug,
}: {
    db: PostgresJsDatabase;
    projectSlug: string;
}): Promise<PreferenceGroupKey | undefined> {
    const rows = await db
        .select({ projectId: projectTable.id, projectSlug: projectTable.slug })
        .from(projectTable)
        .where(
            and(
                eq(projectTable.slug, projectSlug),
                isNull(projectTable.deletedAt),
            ),
        )
        .limit(1);
    const project = rows.at(0);
    return project === undefined
        ? undefined
        : {
              kind: "project",
              projectId: project.projectId,
              projectSlug: project.projectSlug,
          };
}

const PREFERENCE_CONVERSATION_PAGE_SIZE = 10;

function buildPreferenceParticipationCondition({
    db,
    userId,
    now,
}: {
    db: PostgresJsDatabase;
    userId: string;
    now: Date;
}): SQL {
    const participation = buildConversationEmailParticipationQuery({
        db,
        cutoffAt: now,
        scope: { kind: "user", userId },
    }).as("preference_participation");
    return exists(
        db
            .select({ conversationId: participation.conversationId })
            .from(participation)
            .where(eq(participation.conversationId, conversationTable.id)),
    );
}

// Shared by configuration and participant preferences. A blocked owner
// cannot make the scope available, but a different active owner can.
function hasAvailableEmailOwner(db: PostgresJsDatabase) {
    const owner = projectOrganizationOwnershipTable;
    const block = conversationEmailUpdateScopeSafetyBlockTable;
    const blocked = db
        .select({ id: block.id })
        .from(block)
        .where(
            and(
                eq(block.targetKind, "organization"),
                eq(block.organizationId, owner.organizationId),
                isNull(block.liftedAt),
            ),
        );
    return exists(
        db
            .select({ id: owner.id })
            .from(owner)
            .innerJoin(
                organizationTable,
                eq(organizationTable.id, owner.organizationId),
            )
            .where(
                and(
                    eq(owner.projectId, projectTable.id),
                    isNull(owner.deletedAt),
                    isNull(organizationTable.deletedAt),
                    notExists(blocked),
                ),
            ),
    );
}

function activeProjectEmailBlocks(db: PostgresJsDatabase) {
    const block = conversationEmailUpdateScopeSafetyBlockTable;
    return db
        .select({ id: block.id })
        .from(block)
        .where(
            and(
                eq(block.targetKind, "project"),
                eq(block.projectId, projectTable.id),
                isNull(block.liftedAt),
            ),
        );
}

function buildPreferenceScopeAvailabilityCondition({
    db,
    scopeKind,
    userId,
    participationCondition,
}: {
    db: PostgresJsDatabase;
    scopeKind: "project" | "no_project";
    userId: string;
    participationCondition: SQL | undefined;
}) {
    const hasContactEmail = exists(
        db
            .select({ id: projectContactTable.id })
            .from(projectContactTable)
            .where(
                and(
                    eq(projectContactTable.projectId, projectTable.id),
                    isNull(projectContactTable.deletedAt),
                    isNotNull(projectContactTable.email),
                ),
            ),
    );
    const availableToUser =
        scopeKind === "project"
            ? undefined
            : exists(
                  db
                      .select({ id: organizationTable.id })
                      .from(organizationTable)
                      .where(
                          and(
                              eq(
                                  organizationTable.id,
                                  projectTable.autoProvisionedForOrganizationId,
                              ),
                              isNull(organizationTable.deletedAt),
                              or(
                                  eq(
                                      organizationTable.autoProvisionedForUserId,
                                      userId,
                                  ),
                                  exists(
                                      db
                                          .select({
                                              id: organizationMembershipTable.id,
                                          })
                                          .from(organizationMembershipTable)
                                          .where(
                                              and(
                                                  eq(
                                                      organizationMembershipTable.organizationId,
                                                      organizationTable.id,
                                                  ),
                                                  eq(
                                                      organizationMembershipTable.userId,
                                                      userId,
                                                  ),
                                                  isNull(
                                                      organizationMembershipTable.deletedAt,
                                                  ),
                                              ),
                                          ),
                                  ),
                              ),
                          ),
                      ),
              );
    return and(
        isNull(projectTable.deletedAt),
        scopeKind === "project"
            ? isNull(projectTable.autoProvisionedForOrganizationId)
            : isNotNull(projectTable.autoProvisionedForOrganizationId),
        hasContactEmail,
        hasAvailableEmailOwner(db),
        notExists(activeProjectEmailBlocks(db)),
        scopeKind === "no_project"
            ? or(availableToUser, participationCondition)
            : undefined,
    );
}

function buildPreferenceConversationAvailabilityCondition({
    db,
    participationCondition,
    scopeKind,
    userId,
}: {
    db: PostgresJsDatabase;
    participationCondition: SQL;
    scopeKind: "project" | "no_project";
    userId: string;
}) {
    return and(
        buildPreferenceScopeAvailabilityCondition({
            db,
            scopeKind,
            userId,
            participationCondition,
        }),
        isNotNull(conversationTable.currentContentId),
        eq(conversationTable.isImporting, false),
        notExists(
            db
                .select({ id: conversationEmailUpdateScopeSafetyBlockTable.id })
                .from(conversationEmailUpdateScopeSafetyBlockTable)
                .where(
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "conversation",
                        ),
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.conversationId,
                            conversationTable.id,
                        ),
                        isNull(
                            conversationEmailUpdateScopeSafetyBlockTable.liftedAt,
                        ),
                    ),
                ),
        ),
    );
}

function buildPreferenceConversationConfiguredCondition() {
    return sql<boolean>`coalesce(
        ${conversationTable.conversationEmailUpdateEnabledOverride},
        ${projectTable.conversationEmailUpdateDefaultEnabled}
    ) = true`;
}

function buildPreferenceConversationDiscoveryCondition({
    focusConversationSlugId,
    participationCondition,
}: {
    focusConversationSlugId: string | undefined;
    participationCondition: SQL;
}) {
    // Settings must not disclose an unlisted parent through an indexed
    // activity or an activity bookmark. Saved choices are matched separately.
    return and(
        or(
            eq(projectTable.directoryVisibility, "listed"),
            isNotNull(projectTable.autoProvisionedForOrganizationId),
            participationCondition,
        ),
        focusConversationSlugId === undefined
            ? or(effectiveConversationIndexing(), participationCondition)
            : eq(conversationTable.slugId, focusConversationSlugId),
    );
}

function preferenceConversationMatches(search: string | undefined) {
    if (search === undefined) return undefined;
    // Unlike LIKE, strpos treats % and _ in a search as literal characters.
    return or(
        gt(
            sql<number>`strpos(lower(coalesce(${conversationContentTable.title}, ${conversationTable.slugId})), ${search})`,
            0,
        ),
        gt(
            sql<number>`strpos(lower(${conversationTable.slugId}), ${search})`,
            0,
        ),
    );
}

function preferenceProjectMatches(search: string | undefined) {
    if (search === undefined) return undefined;
    return or(
        gt(sql<number>`strpos(lower(${projectTable.title}), ${search})`, 0),
        gt(sql<number>`strpos(lower(${projectTable.slug}), ${search})`, 0),
    );
}

function conversationPreferenceForUser(userId: string) {
    const preference = conversationEmailUpdateUserConversationPreferenceTable;
    return and(
        eq(preference.conversationId, conversationTable.id),
        eq(preference.userId, userId),
    );
}

function projectPreferenceForUser(userId: string) {
    const preference = conversationEmailUpdateUserProjectPreferenceTable;
    return and(
        eq(preference.projectId, projectTable.id),
        eq(preference.userId, userId),
    );
}

export async function queryPreferenceGroupPage({
    db,
    userId,
    request,
    now = new Date(),
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: ConversationEmailUpdatePreferencesRequest;
    now?: Date;
}): Promise<
    | {
          success: true;
          groupKeys: PreferenceGroupKey[];
          nextCursor: string | undefined;
      }
    | { success: false }
> {
    const focus = request.mode === "focus" ? request.focus : undefined;
    const participationCondition = buildPreferenceParticipationCondition({
        db,
        userId,
        now,
    });
    const conversationDiscoveryCondition =
        buildPreferenceConversationDiscoveryCondition({
            focusConversationSlugId:
                focus?.kind === "conversation"
                    ? focus.conversationSlugId
                    : undefined,
            participationCondition,
        });
    const groupLimit = request.mode === "browse" ? request.limit : 1;
    const search =
        request.mode === "browse"
            ? request.search?.toLocaleLowerCase()
            : undefined;
    const cursor = request.mode === "browse" ? request.cursor : undefined;
    const explicitConversationPreference = exists(
        db
            .select({
                id: conversationEmailUpdateUserConversationPreferenceTable.conversationId,
            })
            .from(conversationEmailUpdateUserConversationPreferenceTable)
            .innerJoin(
                conversationTable,
                eq(
                    conversationTable.id,
                    conversationEmailUpdateUserConversationPreferenceTable.conversationId,
                ),
            )
            .where(
                and(
                    eq(
                        conversationEmailUpdateUserConversationPreferenceTable.userId,
                        userId,
                    ),
                    eq(conversationTable.projectId, projectTable.id),
                    buildPreferenceConversationConfiguredCondition(),
                ),
            ),
    );
    const projectPreference = exists(
        db
            .select({
                id: conversationEmailUpdateUserProjectPreferenceTable.projectId,
            })
            .from(conversationEmailUpdateUserProjectPreferenceTable)
            .where(projectPreferenceForUser(userId)),
    );
    const discoverableProject = and(
        eq(projectTable.directoryVisibility, "listed"),
        buildPreferenceScopeAvailabilityCondition({
            db,
            scopeKind: "project",
            userId,
            participationCondition: undefined,
        }),
    );
    const projectConversationAvailable =
        buildPreferenceConversationAvailabilityCondition({
            db,
            participationCondition,
            scopeKind: "project",
            userId,
        });
    const conversationMatchesRequest =
        focus?.kind === "conversation"
            ? eq(conversationTable.slugId, focus.conversationSlugId)
            : preferenceConversationMatches(search);
    const matchingConversation = exists(
        db
            .select({ id: conversationTable.id })
            .from(conversationTable)
            .leftJoin(
                conversationEmailUpdateUserConversationPreferenceTable,
                conversationPreferenceForUser(userId),
            )
            .leftJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
                ),
            )
            .where(
                and(
                    eq(conversationTable.projectId, projectTable.id),
                    buildPreferenceConversationConfiguredCondition(),
                    or(
                        isNotNull(
                            conversationEmailUpdateUserConversationPreferenceTable.enabled,
                        ),
                        and(
                            projectConversationAvailable,
                            conversationDiscoveryCondition,
                        ),
                    ),
                    conversationMatchesRequest,
                ),
            ),
    );
    const persistedProjectIntent = or(
        projectPreference,
        and(
            isNull(projectTable.autoProvisionedForOrganizationId),
            explicitConversationPreference,
        ),
    );
    const participatedProject = exists(
        db
            .select({ id: conversationTable.id })
            .from(conversationTable)
            .where(
                and(
                    eq(conversationTable.projectId, projectTable.id),
                    buildPreferenceConversationConfiguredCondition(),
                    projectConversationAvailable,
                    participationCondition,
                ),
            ),
    );
    const visibleProject = or(
        persistedProjectIntent,
        discoverableProject,
        participatedProject,
    );
    const matchingProjectConversation = and(
        isNull(projectTable.autoProvisionedForOrganizationId),
        matchingConversation,
    );
    const projectConditions =
        focus?.kind === "project"
            ? and(eq(projectTable.slug, focus.projectSlug), visibleProject)
            : focus?.kind === "conversation"
              ? matchingProjectConversation
              : search === undefined
                ? or(persistedProjectIntent, participatedProject)
                : or(
                      and(preferenceProjectMatches(search), visibleProject),
                      matchingProjectConversation,
                  );
    const noProjectConversationAvailable =
        buildPreferenceConversationAvailabilityCondition({
            db,
            participationCondition,
            scopeKind: "no_project",
            userId,
        });
    const noProjectConditions = and(
        isNotNull(projectTable.autoProvisionedForOrganizationId),
        buildPreferenceConversationConfiguredCondition(),
        or(
            isNotNull(
                conversationEmailUpdateUserConversationPreferenceTable.enabled,
            ),
            and(noProjectConversationAvailable, conversationDiscoveryCondition),
        ),
        conversationMatchesRequest ??
            or(
                isNotNull(
                    conversationEmailUpdateUserConversationPreferenceTable.enabled,
                ),
                participationCondition,
            ),
    );
    let cursorProjectId: number | undefined;
    if (cursor !== undefined) {
        const parsedCursorProjectId = parsePreferenceGroupCursor({
            cursor,
            search,
        });
        if (parsedCursorProjectId === undefined) {
            return { success: false };
        }
        const cursorRows = await db
            .select({ projectId: projectTable.id })
            .from(projectTable)
            .where(
                and(
                    eq(projectTable.id, parsedCursorProjectId),
                    projectConditions,
                ),
            )
            .orderBy(projectTable.id)
            .limit(1);
        const cursorProject = cursorRows.at(0);
        if (cursorProject === undefined) {
            return { success: false };
        }
        cursorProjectId = cursorProject.projectId;
    }

    const noProjectRows =
        focus?.kind === "project"
            ? []
            : await db
                  .select({ id: conversationTable.id })
                  .from(conversationTable)
                  .innerJoin(
                      projectTable,
                      eq(projectTable.id, conversationTable.projectId),
                  )
                  .leftJoin(
                      conversationEmailUpdateUserConversationPreferenceTable,
                      conversationPreferenceForUser(userId),
                  )
                  .leftJoin(
                      conversationContentTable,
                      eq(
                          conversationContentTable.id,
                          conversationTable.currentContentId,
                      ),
                  )
                  .where(noProjectConditions)
                  .limit(1);
    const hasNoProject = noProjectRows.length === 1;

    const projectRows = await db
        .select({
            projectId: projectTable.id,
            projectSlug: projectTable.slug,
        })
        .from(projectTable)
        .where(
            and(
                projectConditions,
                cursorProjectId === undefined
                    ? undefined
                    : gt(projectTable.id, cursorProjectId),
            ),
        )
        .orderBy(projectTable.id)
        .limit(focus === undefined ? groupLimit + 1 : 1);
    const projectKeys = projectRows.map(
        (row): PreferenceGroupKey => ({
            kind: "project",
            projectId: row.projectId,
            projectSlug: row.projectSlug,
        }),
    );
    const hasMoreProjects =
        focus === undefined && projectKeys.length > groupLimit;
    const groupKeys = projectKeys.slice(0, groupLimit);
    if (!hasMoreProjects && hasNoProject && groupKeys.length < groupLimit) {
        groupKeys.push({ kind: "no_project" });
    }
    const lastGroup = groupKeys.at(-1);
    const hasMore =
        hasMoreProjects ||
        (hasNoProject &&
            !groupKeys.some((group) => group.kind === "no_project"));
    return {
        success: true,
        groupKeys,
        nextCursor:
            hasMore && lastGroup?.kind === "project"
                ? encodePreferenceGroupCursor({
                      projectId: lastGroup.projectId,
                      search,
                  })
                : undefined,
    };
}

async function queryPreferenceProjects({
    db,
    userId,
    projectIds,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectIds: readonly number[];
}) {
    if (projectIds.length === 0) return [];
    const rows = await db
        .select({
            project_id: projectTable.id,
            project_slug: projectTable.slug,
            project_title: projectTable.title,
            enabled: conversationEmailUpdateUserProjectPreferenceTable.enabled,
            available: sql<boolean>`${buildPreferenceScopeAvailabilityCondition(
                {
                    db,
                    scopeKind: "project",
                    userId,
                    participationCondition: undefined,
                },
            )}`,
        })
        .from(projectTable)
        .leftJoin(
            conversationEmailUpdateUserProjectPreferenceTable,
            projectPreferenceForUser(userId),
        )
        .where(inArray(projectTable.id, projectIds))
        .orderBy(projectTable.id);
    return rows.map((row) => ({
        ...row,
        enabled: row.enabled ?? undefined,
    }));
}

interface PreferenceConversationCursor {
    tier: "explicit" | "undisclosed";
    conversationId: number;
}

const PREFERENCE_CONVERSATION_CURSOR_PATTERN =
    /^preference-conversations:v1:(p\d+|n):([A-Za-z0-9_-]{43}):(explicit|undisclosed):(\d+)$/;

function encodePreferenceConversationCursor({
    tier,
    conversationId,
    group,
    search,
}: PreferenceConversationCursor & {
    group: PreferenceGroupKey;
    search: string | undefined;
}): string {
    const scope =
        group.kind === "project" ? `p${group.projectId.toString()}` : "n";
    return `preference-conversations:v1:${scope}:${preferenceSearchFingerprint(search)}:${tier}:${conversationId.toString()}`;
}

function parsePreferenceConversationCursor({
    cursor,
    group,
    search,
}: {
    cursor: string;
    group: PreferenceGroupKey;
    search: string | undefined;
}): PreferenceConversationCursor | undefined {
    const match = PREFERENCE_CONVERSATION_CURSOR_PATTERN.exec(cursor);
    const expectedScope =
        group.kind === "project" ? `p${group.projectId.toString()}` : "n";
    if (
        match?.[1] !== expectedScope ||
        match[2] !== preferenceSearchFingerprint(search)
    ) {
        return undefined;
    }
    const tier = match[3];
    const conversationId = Number(match[4]);
    if (
        (tier !== "explicit" && tier !== "undisclosed") ||
        !Number.isSafeInteger(conversationId)
    ) {
        return undefined;
    }
    return { tier, conversationId };
}

function buildPreferenceConversationScopeConditions({
    db,
    userId,
    now,
    scopeKind,
    search,
    focusConversationSlugId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    now: Date;
    scopeKind: "project" | "no_project";
    search: string | undefined;
    focusConversationSlugId: string | undefined;
}) {
    const participationCondition = buildPreferenceParticipationCondition({
        db,
        userId,
        now,
    });
    const availableCondition = buildPreferenceConversationAvailabilityCondition(
        {
            db,
            participationCondition,
            scopeKind,
            userId,
        },
    );
    const explicitPreference = isNotNull(
        conversationEmailUpdateUserConversationPreferenceTable.enabled,
    );
    const undisclosedPreference = isNull(
        conversationEmailUpdateUserConversationPreferenceTable.enabled,
    );
    const normalizedSearch = search?.toLocaleLowerCase();
    const matchesSearch = or(
        preferenceConversationMatches(normalizedSearch),
        scopeKind === "project"
            ? preferenceProjectMatches(normalizedSearch)
            : undefined,
    );
    return {
        availableCondition,
        baseCondition: and(
            scopeKind === "project"
                ? isNull(projectTable.autoProvisionedForOrganizationId)
                : isNotNull(projectTable.autoProvisionedForOrganizationId),
            buildPreferenceConversationConfiguredCondition(),
            or(
                explicitPreference,
                and(
                    availableCondition,
                    buildPreferenceConversationDiscoveryCondition({
                        focusConversationSlugId,
                        participationCondition,
                    }),
                ),
            ),
            focusConversationSlugId === undefined
                ? undefined
                : eq(conversationTable.slugId, focusConversationSlugId),
            matchesSearch,
        ),
        explicitPreference,
        undisclosedPreference,
    };
}

function joinConversationPreferences<Query extends PgAsyncSelect>({
    query,
    userId,
}: {
    query: Query;
    userId: string;
}) {
    return query
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .leftJoin(
            conversationEmailUpdateUserConversationPreferenceTable,
            conversationPreferenceForUser(userId),
        )
        .leftJoin(
            conversationEmailUpdateUserProjectPreferenceTable,
            projectPreferenceForUser(userId),
        )
        .leftJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        );
}

// Distinct SQL aliases keep the project and activity columns unambiguous
// when the initial page is read through the ranked subquery.
const preferenceConversationFields = {
    project_id: sql<number>`${projectTable.id}`.as("project_id"),
    project_slug: projectTable.slug,
    project_title: sql<string>`${projectTable.title}`.as("project_title"),
    conversation_id: sql<number>`${conversationTable.id}`.as("conversation_id"),
    conversation_slug_id: conversationTable.slugId,
    conversation_title: sql<
        string | null
    >`${conversationContentTable.title}`.as("conversation_title"),
    conversation_enabled: sql<
        boolean | null
    >`${conversationEmailUpdateUserConversationPreferenceTable.enabled}`.as(
        "conversation_enabled",
    ),
    project_enabled: sql<
        boolean | null
    >`${conversationEmailUpdateUserProjectPreferenceTable.enabled}`.as(
        "project_enabled",
    ),
};
const explicitPreferenceFirst = sql<number>`CASE
    WHEN ${conversationEmailUpdateUserConversationPreferenceTable.enabled} IS NULL THEN 1 ELSE 0
END`;

function preferenceConversationPage({
    candidates,
    group,
    search,
}: {
    candidates: readonly {
        project_id: number;
        project_slug: string;
        project_title: string;
        conversation_id: number;
        conversation_slug_id: string;
        conversation_title: string | null;
        conversation_enabled: boolean | null;
        project_enabled: boolean | null;
        available: boolean;
    }[];
    group: PreferenceGroupKey;
    search: string | undefined;
}) {
    const pageRows = candidates.slice(0, PREFERENCE_CONVERSATION_PAGE_SIZE);
    const lastRow = pageRows.at(-1);
    return {
        rows: pageRows.map((row) => ({
            project_id: row.project_id,
            project_slug: row.project_slug,
            project_title: row.project_title,
            scope_kind: group.kind,
            conversation_id: row.conversation_id,
            conversation_slug_id: row.conversation_slug_id,
            conversation_title:
                row.conversation_title ?? row.conversation_slug_id,
            conversation_enabled: row.conversation_enabled ?? undefined,
            project_enabled: row.project_enabled ?? undefined,
            available: row.available,
        })),
        nextCursor:
            candidates.length > PREFERENCE_CONVERSATION_PAGE_SIZE &&
            lastRow !== undefined
                ? encodePreferenceConversationCursor({
                      tier:
                          lastRow.conversation_enabled === null
                              ? "undisclosed"
                              : "explicit",
                      conversationId: lastRow.conversation_id,
                      group,
                      search,
                  })
                : undefined,
    };
}

export async function queryPreferenceConversationPage({
    db,
    userId,
    now,
    group,
    search,
    focusConversationSlugId,
    cursor,
}: {
    db: PostgresJsDatabase;
    userId: string;
    now: Date;
    group: PreferenceGroupKey;
    search: string | undefined;
    focusConversationSlugId: string | undefined;
    cursor: string | undefined;
}): Promise<
    | {
          success: true;
          rows: PreferenceConversationDao[];
          nextCursor: string | undefined;
      }
    | { success: false }
> {
    const parsedCursor =
        cursor === undefined
            ? undefined
            : parsePreferenceConversationCursor({ cursor, group, search });
    if (cursor !== undefined && parsedCursor === undefined) {
        return { success: false };
    }
    const {
        availableCondition,
        baseCondition: scopeCondition,
        explicitPreference,
        undisclosedPreference,
    } = buildPreferenceConversationScopeConditions({
        db,
        userId,
        now,
        scopeKind: group.kind,
        search,
        focusConversationSlugId,
    });
    const cursorCondition =
        parsedCursor === undefined
            ? undefined
            : parsedCursor.tier === "explicit"
              ? or(
                    and(
                        explicitPreference,
                        gt(conversationTable.id, parsedCursor.conversationId),
                    ),
                    undisclosedPreference,
                )
              : and(
                    undisclosedPreference,
                    gt(conversationTable.id, parsedCursor.conversationId),
                );
    const baseCondition = and(
        scopeCondition,
        group.kind === "project"
            ? eq(projectTable.id, group.projectId)
            : undefined,
    );
    if (parsedCursor !== undefined) {
        const anchorRows = await joinConversationPreferences({
            query: db
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .$dynamic(),
            userId,
        })
            .where(
                and(
                    baseCondition,
                    eq(conversationTable.id, parsedCursor.conversationId),
                    parsedCursor.tier === "explicit"
                        ? explicitPreference
                        : undisclosedPreference,
                ),
            )
            .limit(1);
        if (anchorRows.length === 0) {
            return { success: false };
        }
    }
    const candidates = await joinConversationPreferences({
        userId,
        query: db
            .select({
                ...preferenceConversationFields,
                available: sql<boolean>`${availableCondition}`,
            })
            .from(conversationTable)
            .$dynamic(),
    })
        .where(and(baseCondition, cursorCondition))
        .orderBy(explicitPreferenceFirst, conversationTable.id)
        .limit(PREFERENCE_CONVERSATION_PAGE_SIZE + 1);
    return {
        success: true,
        ...preferenceConversationPage({ candidates, group, search }),
    };
}

export async function queryInitialPreferenceConversationPages({
    db,
    userId,
    now,
    groupKeys,
    search,
    focusConversationSlugId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    now: Date;
    groupKeys: readonly PreferenceGroupKey[];
    search: string | undefined;
    focusConversationSlugId: string | undefined;
}): Promise<{
    rows: PreferenceConversationDao[];
    nextCursorByGroup: ReadonlyMap<string, string>;
}> {
    if (groupKeys.length === 0) {
        return { rows: [], nextCursorByGroup: new Map() };
    }
    const projectIds = groupKeys.flatMap((group) =>
        group.kind === "project" ? [group.projectId] : [],
    );
    const includeNoProject = groupKeys.some(
        (group) => group.kind === "no_project",
    );
    const projectScope = buildPreferenceConversationScopeConditions({
        db,
        userId,
        now,
        scopeKind: "project",
        search,
        focusConversationSlugId,
    });
    const noProjectScope = buildPreferenceConversationScopeConditions({
        db,
        userId,
        now,
        scopeKind: "no_project",
        search,
        focusConversationSlugId,
    });
    const candidateCondition = or(
        projectIds.length === 0
            ? undefined
            : and(
                  projectScope.baseCondition,
                  inArray(projectTable.id, projectIds),
              ),
        includeNoProject ? noProjectScope.baseCondition : undefined,
    );
    if (candidateCondition === undefined) {
        return { rows: [], nextCursorByGroup: new Map() };
    }
    const groupPartition = sql<number>`CASE
        WHEN ${projectTable.autoProvisionedForOrganizationId} IS NULL
            THEN ${projectTable.id}
        ELSE 0
    END`;
    const rankedConversations = joinConversationPreferences({
        userId,
        query: db
            .select({
                ...preferenceConversationFields,
                available: sql<boolean>`CASE
                    WHEN ${projectTable.autoProvisionedForOrganizationId} IS NULL
                        THEN ${projectScope.availableCondition}
                    ELSE ${noProjectScope.availableCondition}
                END`.as("available"),
                group_partition: groupPartition.as("group_partition"),
                preference_row_number: sql<number>`CAST(
                    row_number() OVER (
                        PARTITION BY ${groupPartition}
                        ORDER BY ${explicitPreferenceFirst}, ${conversationTable.id}
                    ) AS integer
                )`.as("preference_row_number"),
            })
            .from(conversationTable)
            .$dynamic(),
    })
        .where(candidateCondition)
        .as("ranked_preference_conversations");
    const candidateRows = await db
        .select()
        .from(rankedConversations)
        .where(
            lte(
                rankedConversations.preference_row_number,
                PREFERENCE_CONVERSATION_PAGE_SIZE + 1,
            ),
        )
        .orderBy(
            rankedConversations.group_partition,
            rankedConversations.preference_row_number,
        );
    const candidatesByPartition = new Map<number, typeof candidateRows>();
    for (const row of candidateRows) {
        const candidates = candidatesByPartition.get(row.group_partition) ?? [];
        candidates.push(row);
        candidatesByPartition.set(row.group_partition, candidates);
    }
    const rows: PreferenceConversationDao[] = [];
    const nextCursorByGroup = new Map<string, string>();
    for (const group of groupKeys) {
        const partition = group.kind === "project" ? group.projectId : 0;
        const page = preferenceConversationPage({
            candidates: candidatesByPartition.get(partition) ?? [],
            group,
            search,
        });
        rows.push(...page.rows);
        if (page.nextCursor !== undefined) {
            nextCursorByGroup.set(preferenceGroupKey(group), page.nextCursor);
        }
    }
    return { rows, nextCursorByGroup };
}

interface PreferenceAvatarSource {
    organizationId: number | null;
    organizationDisplayName: string | null;
    organizationImagePath: string | null;
    organizationIsFullImagePath: boolean | null;
    organizationDeletedAt: Date | null;
    username: string | null;
    externalOrganizationId: number | null;
    externalDisplayName: string | null;
    externalImagePath: string | null;
    externalIsFullImagePath: boolean | null;
    externalDeletedAt: Date | null;
}

export function resolvePreferenceAvatar({
    source,
    baseImageServiceUrl,
}: {
    source: PreferenceAvatarSource;
    baseImageServiceUrl: string;
}): ConversationEmailUpdatePreferenceAvatar | undefined {
    if (
        source.organizationId !== null &&
        source.organizationDisplayName !== null &&
        source.organizationDeletedAt === null
    ) {
        const imageUrl = imagePathToUrl({
            imagePath: source.organizationImagePath,
            isFullImagePath: source.organizationIsFullImagePath ?? false,
            baseImageServiceUrl,
        });
        return {
            kind: source.username === null ? "organization" : "user",
            displayName: source.username ?? source.organizationDisplayName,
            ...(imageUrl === undefined ? {} : { imageUrl }),
        };
    }
    if (
        source.externalOrganizationId !== null &&
        source.externalDisplayName !== null &&
        source.externalDeletedAt === null
    ) {
        const imageUrl = imagePathToUrl({
            imagePath: source.externalImagePath,
            isFullImagePath: source.externalIsFullImagePath ?? false,
            baseImageServiceUrl,
        });
        return {
            kind: "organization",
            displayName: source.externalDisplayName,
            ...(imageUrl === undefined ? {} : { imageUrl }),
        };
    }
    return undefined;
}

async function loadPreferenceOwnerByProjectId({
    db,
    projectIds,
    noProjectProjectIds,
    baseImageServiceUrl,
}: {
    db: PostgresJsDatabase;
    projectIds: readonly number[];
    noProjectProjectIds: ReadonlySet<number>;
    baseImageServiceUrl: string;
}): Promise<ReadonlyMap<number, ConversationEmailUpdatePreferenceAvatar>> {
    const uniqueProjectIds = [...new Set(projectIds)];
    if (uniqueProjectIds.length === 0) {
        return new Map();
    }
    const [attributionRows, ownershipRows] = await Promise.all([
        db
            .select({
                projectId: projectOrganizationAttributionTable.projectId,
                organizationId: organizationTable.id,
                organizationDisplayName: organizationTable.displayName,
                organizationImagePath: organizationTable.imagePath,
                organizationIsFullImagePath: organizationTable.isFullImagePath,
                organizationDeletedAt: organizationTable.deletedAt,
                username: userTable.username,
                externalOrganizationId: projectExternalOrganizationTable.id,
                externalDisplayName:
                    projectExternalOrganizationTable.displayName,
                externalImagePath: projectExternalOrganizationTable.imagePath,
                externalIsFullImagePath:
                    projectExternalOrganizationTable.isFullImagePath,
                externalDeletedAt: projectExternalOrganizationTable.deletedAt,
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
                userTable,
                eq(userTable.id, organizationTable.autoProvisionedForUserId),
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
                        uniqueProjectIds,
                    ),
                    eq(
                        projectOrganizationAttributionTable.role,
                        "project_owner",
                    ),
                    isNull(projectOrganizationAttributionTable.deletedAt),
                ),
            )
            .orderBy(
                projectOrganizationAttributionTable.projectId,
                projectOrganizationAttributionTable.sortOrder,
                projectOrganizationAttributionTable.id,
            ),
        db
            .select({
                projectId: projectOrganizationOwnershipTable.projectId,
                organizationId: organizationTable.id,
                organizationDisplayName: organizationTable.displayName,
                organizationImagePath: organizationTable.imagePath,
                organizationIsFullImagePath: organizationTable.isFullImagePath,
                organizationDeletedAt: organizationTable.deletedAt,
                username: userTable.username,
                externalOrganizationId: sql<null>`NULL`,
                externalDisplayName: sql<null>`NULL`,
                externalImagePath: sql<null>`NULL`,
                externalIsFullImagePath: sql<null>`NULL`,
                externalDeletedAt: sql<null>`NULL`,
            })
            .from(projectOrganizationOwnershipTable)
            .innerJoin(
                organizationTable,
                eq(
                    organizationTable.id,
                    projectOrganizationOwnershipTable.organizationId,
                ),
            )
            .leftJoin(
                userTable,
                eq(userTable.id, organizationTable.autoProvisionedForUserId),
            )
            .where(
                and(
                    inArray(
                        projectOrganizationOwnershipTable.projectId,
                        uniqueProjectIds,
                    ),
                    isNull(projectOrganizationOwnershipTable.deletedAt),
                ),
            )
            .orderBy(
                projectOrganizationOwnershipTable.projectId,
                projectOrganizationOwnershipTable.organizationId,
            ),
    ]);
    const ownerByProjectId = new Map<
        number,
        ConversationEmailUpdatePreferenceAvatar
    >();
    for (const row of attributionRows) {
        if (
            noProjectProjectIds.has(row.projectId) ||
            ownerByProjectId.has(row.projectId)
        ) {
            continue;
        }
        const owner = resolvePreferenceAvatar({
            source: row,
            baseImageServiceUrl,
        });
        if (owner !== undefined) {
            ownerByProjectId.set(row.projectId, owner);
        }
    }
    for (const row of ownershipRows) {
        if (ownerByProjectId.has(row.projectId)) continue;
        const owner = resolvePreferenceAvatar({
            source: row,
            baseImageServiceUrl,
        });
        if (owner !== undefined) {
            ownerByProjectId.set(row.projectId, owner);
        }
    }
    return ownerByProjectId;
}

async function isEmailGloballyPaused({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}): Promise<boolean> {
    const setting = conversationEmailUpdateUserGlobalSettingTable;
    const rows = await db
        .select({ pausedAt: setting.pausedAt })
        .from(setting)
        .where(eq(setting.userId, userId))
        .limit(1);
    const row = rows.at(0);
    return row !== undefined && row.pausedAt !== null;
}

async function readProjectEmailPreference({
    db,
    userId,
    projectId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectId: number;
}): Promise<boolean | undefined> {
    const preference = conversationEmailUpdateUserProjectPreferenceTable;
    const rows = await db
        .select({ enabled: preference.enabled })
        .from(preference)
        .where(
            and(
                eq(preference.userId, userId),
                eq(preference.projectId, projectId),
            ),
        )
        .limit(1);
    return rows.at(0)?.enabled;
}

async function loadPreferenceRows({
    db,
    userId,
    now,
    baseImageServiceUrl,
    groupKeys,
    search,
    focus,
}: {
    db: PostgresJsDatabase;
    userId: string;
    now: Date;
    baseImageServiceUrl: string;
    groupKeys: readonly PreferenceGroupKey[];
    search: string | undefined;
    focus: ConversationEmailUpdatePreferenceFocus | undefined;
}): Promise<{
    globalPaused: boolean;
    projectRows: PreferenceProjectDao[];
    conversationRows: PreferenceConversationDao[];
    ownerByProjectId: ReadonlyMap<
        number,
        ConversationEmailUpdatePreferenceAvatar
    >;
    conversationNextCursorByGroup: ReadonlyMap<string, string>;
}> {
    const projectIds = groupKeys.flatMap((group) =>
        group.kind === "project" ? [group.projectId] : [],
    );
    const [globalPaused, projectRows, conversationPages] = await Promise.all([
        isEmailGloballyPaused({ db, userId }),
        queryPreferenceProjects({ db, userId, projectIds }),
        queryInitialPreferenceConversationPages({
            db,
            userId,
            now,
            groupKeys,
            search,
            focusConversationSlugId:
                focus?.kind === "conversation"
                    ? focus.conversationSlugId
                    : undefined,
        }),
    ]);
    const conversationRows = conversationPages.rows;
    const ownerByProjectId = await loadPreferenceOwnerByProjectId({
        db,
        projectIds: [
            ...projectRows.map((row) => row.project_id),
            ...conversationRows.map((row) => row.project_id),
        ],
        noProjectProjectIds: new Set(
            conversationRows.flatMap((row) =>
                row.scope_kind === "no_project" ? [row.project_id] : [],
            ),
        ),
        baseImageServiceUrl,
    });
    return {
        globalPaused,
        projectRows,
        conversationRows,
        ownerByProjectId,
        conversationNextCursorByGroup: conversationPages.nextCursorByGroup,
    };
}

async function loadConversationPreferenceState({
    db,
    userId,
    projectId,
    conversationId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectId?: number;
    conversationId: number;
}): Promise<{
    globalPaused: boolean;
    projectEnabled: boolean | undefined;
    conversationEnabled: boolean | undefined;
}> {
    const [globalPaused, projectEnabled, conversationRows] = await Promise.all([
        isEmailGloballyPaused({ db, userId }),
        projectId === undefined
            ? undefined
            : readProjectEmailPreference({ db, userId, projectId }),
        db
            .select({
                enabled:
                    conversationEmailUpdateUserConversationPreferenceTable.enabled,
            })
            .from(conversationEmailUpdateUserConversationPreferenceTable)
            .where(
                and(
                    eq(
                        conversationEmailUpdateUserConversationPreferenceTable.userId,
                        userId,
                    ),
                    eq(
                        conversationEmailUpdateUserConversationPreferenceTable.conversationId,
                        conversationId,
                    ),
                ),
            )
            .limit(1),
    ]);
    return {
        globalPaused,
        projectEnabled,
        conversationEnabled: conversationRows.at(0)?.enabled ?? undefined,
    };
}

async function queryProjectConfigurationRows({
    db,
    projectSlug,
}: {
    db: PostgresJsDatabase;
    projectSlug: string;
}) {
    const rows = await db
        .select({
            project_id: projectTable.id,
            participation_mode: projectTable.participationMode,
            project_slug: projectTable.slug,
            directory_visibility: projectTable.directoryVisibility,
            auto_provisioned_for_organization_id:
                projectTable.autoProvisionedForOrganizationId,
            default_enabled: projectTable.conversationEmailUpdateDefaultEnabled,
            contact_email: projectContactTable.email,
            safety_blocked: exists(activeProjectEmailBlocks(db)),
            feature_available: hasAvailableEmailOwner(db),
        })
        .from(projectTable)
        .leftJoin(
            projectContactTable,
            and(
                eq(projectContactTable.projectId, projectTable.id),
                isNull(projectContactTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(projectTable.slug, projectSlug),
                isNull(projectTable.deletedAt),
            ),
        )
        .limit(1);
    return rows.map((row) => ({
        ...row,
        safety_blocked: row.safety_blocked === true,
        feature_available: row.feature_available === true,
    }));
}

export async function getProjectConfigurationRow({
    db,
    projectSlug,
}: {
    db: PostgresJsDatabase;
    projectSlug: string;
}): Promise<ConfigurationProjectDao | undefined> {
    const rows = await queryProjectConfigurationRows({ db, projectSlug });
    return rows.at(0);
}

export function projectEmailUpdateFields({
    enabled, now, userId,
}: {
    enabled: boolean;
    now: Date;
    userId: string;
}) {
    return {
        conversationEmailUpdateDefaultEnabled: enabled,
        conversationEmailUpdateDefaultUpdatedAt: now,
        conversationEmailUpdateDefaultUpdatedByUserId: userId,
    };
}

/** The project and its monitored contact have just been inserted in this transaction. */
export async function enableNewProjectEmailUpdates({
    db,
    projectSlug,
    userId,
}: {
    db: PostgresTransaction;
    projectSlug: string;
    userId: string;
}) {
    const now = new Date();
    const rows = await queryProjectConfigurationRows({
        db,
        projectSlug,
    });
    const row = rows.at(0);
    if (!row?.feature_available || !normalizeContactEmail(row.contact_email))
        throw httpErrors.forbidden(
            "Email updates unavailable for this project",
        );
    requireEmailParticipation({enabled: true, participationMode: row.participation_mode});
    await db.update(projectTable)
        .set(projectEmailUpdateFields({enabled: true, userId, now}))
        .where(eq(projectTable.id, row.project_id));
}

export function emailAvailabilityConditions({
    db,
}: {
    db: PostgresJsDatabase;
}) {
    return {
        safety_blocked: exists(
            db
                .select({
                    id: conversationEmailUpdateScopeSafetyBlockTable.id,
                })
                .from(conversationEmailUpdateScopeSafetyBlockTable)
                .where(
                    and(
                        isNull(
                            conversationEmailUpdateScopeSafetyBlockTable.liftedAt,
                        ),
                        or(
                            and(
                                eq(
                                    conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                                    "project",
                                ),
                                eq(
                                    conversationEmailUpdateScopeSafetyBlockTable.projectId,
                                    projectTable.id,
                                ),
                            ),
                            and(
                                eq(
                                    conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                                    "conversation",
                                ),
                                eq(
                                    conversationEmailUpdateScopeSafetyBlockTable.conversationId,
                                    conversationTable.id,
                                ),
                            ),
                        ),
                    ),
                ),
        ),
        feature_available: hasAvailableEmailOwner(db),
    };
}
async function queryConversationConfigurationRows({
    db,
    conversationSlugId,
    projectIdOverride,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    projectIdOverride?: number;
}) {
    const rows = await db
        .select({
            project_id: projectTable.id,
            directory_visibility: projectTable.directoryVisibility,
            project_slug: projectTable.slug,
            default_enabled: projectTable.conversationEmailUpdateDefaultEnabled,
            contact_email: projectContactTable.email,
            auto_provisioned_for_organization_id:
                projectTable.autoProvisionedForOrganizationId,
            conversation_id: conversationTable.id,
            conversation_slug_id: conversationTable.slugId,
            override_enabled:
                conversationTable.conversationEmailUpdateEnabledOverride,
            has_history: exists(
                db
                    .select({
                        conversationId:
                            conversationEmailUpdateConversationTable.conversationId,
                    })
                    .from(conversationEmailUpdateConversationTable)
                    .where(
                        eq(
                            conversationEmailUpdateConversationTable.conversationId,
                            conversationTable.id,
                        ),
                    ),
            ),
            ...emailAvailabilityConditions({ db }),
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            and(
                eq(
                    projectTable.id,
                    projectIdOverride ?? conversationTable.projectId,
                ),
                isNull(projectTable.deletedAt),
            ),
        )
        .leftJoin(
            projectContactTable,
            and(
                eq(projectContactTable.projectId, projectTable.id),
                isNull(projectContactTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                isNotNull(conversationTable.currentContentId),
                isNull(conversationTable.deletedAt),
            ),
        )
        .limit(1);
    return rows.map((row) => ({
        project_id: row.project_id,
        directory_visibility: row.directory_visibility,
        project_slug: row.project_slug,
        default_enabled: row.default_enabled,
        contact_email: row.contact_email,
        conversation_id: row.conversation_id,
        conversation_slug_id: row.conversation_slug_id,
        override_enabled: row.override_enabled,
        scope_kind: getProjectScopeKind(
            row.auto_provisioned_for_organization_id,
        ),
        has_history: row.has_history === true,
        safety_blocked: row.safety_blocked === true,
        feature_available: row.feature_available === true,
    }));
}

export async function getConversationConfigurationRow({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
}): Promise<ConfigurationConversationDao | undefined> {
    const rows = await queryConversationConfigurationRows({
        db,
        conversationSlugId,
    });
    return rows.at(0);
}

async function hasAvailableEmailUpdateScope({
    db,
    organizationIds,
    projectId,
}: {
    db: PostgresJsDatabase;
    organizationIds: readonly number[];
    projectId: number;
}): Promise<boolean> {
    const rows = await db
        .select({ id: projectOrganizationOwnershipTable.id })
        .from(projectOrganizationOwnershipTable)
        .innerJoin(
            organizationTable,
            and(
                eq(
                    organizationTable.id,
                    projectOrganizationOwnershipTable.organizationId,
                ),
                isNull(organizationTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(projectOrganizationOwnershipTable.projectId, projectId),
                isNull(projectOrganizationOwnershipTable.deletedAt),
                inArray(organizationTable.id, [...organizationIds]),
            ),
        )
        .limit(1);
    return rows.length > 0;
}

export async function lockUser({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}): Promise<void> {
    await db
        .select({ id: userTable.id })
        .from(userTable)
        .where(eq(userTable.id, userId))
        .for("update");
}

export async function hasActiveDelivery({
    db,
    projectId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
}): Promise<boolean> {
    const rows = await db
        .select({ id: conversationEmailUpdateDeliveryTable.id })
        .from(conversationEmailUpdateDeliveryTable)
        .where(
            and(
                eq(conversationEmailUpdateDeliveryTable.projectId, projectId),
                inArray(conversationEmailUpdateDeliveryTable.status, [
                    "preparing",
                    "queued",
                    "sending",
                    "stopping",
                ]),
            ),
        )
        .limit(1);
    return rows.length > 0;
}

export type ConversationEmailUpdateOverrideUpdateResult =
    | { success: true; row: ConfigurationConversationDao }
    | {
          success: false;
          reason:
              | "target_not_found"
              | "feature_not_available"
              | "missing_participant_contact_email"
              | "active_delivery_conflict";
      };

export async function prepareConversationEmailUpdateProjectMove({
    db,
    conversationSlugId,
    projectId,
    enabledOverride,
}: {
    db: PostgresTransaction;
    conversationSlugId: string;
    projectId: number;
    enabledOverride: boolean | null | undefined;
}): Promise<
    | { success: true }
    | {
          success: false;
          reason: "feature_not_available" | "missing_participant_contact_email";
      }
> {
    const row = (
        await queryConversationConfigurationRows({
            db,
            conversationSlugId,
            projectIdOverride: projectId,
        })
    ).at(0);
    if (row === undefined)
        return { success: false, reason: "feature_not_available" };
    const override =
        enabledOverride === undefined ? row.override_enabled : enabledOverride;
    const configured = isConversationEmailUpdateConfigured({
        projectDefaultEnabled: row.default_enabled,
        conversationOverrideEnabled: override,
    });
    if (configured && normalizeContactEmail(row.contact_email) === undefined)
        return { success: false, reason: "missing_participant_contact_email" };
    if (configured && !row.feature_available)
        return { success: false, reason: "feature_not_available" };
    if (override !== false)
        await recordEmailDependencyChange({ db, projectId });
    return { success: true };
}

export function conversationEmailUpdateFields({
    enabledOverride, now, userId,
}: {
    enabledOverride: boolean | null;
    now: Date;
    userId: string;
}) {
    return {
        conversationEmailUpdateEnabledOverride: enabledOverride,
        conversationEmailUpdateOverrideUpdatedAt: now,
        conversationEmailUpdateOverrideUpdatedByUserId: userId,
    };
}

export async function prepareConversationEmailUpdateOverride({
    db,
    userId,
    conversationSlugId,
    enabledOverride,
}: {
    db: PostgresTransaction;
    userId: string;
    conversationSlugId: string;
    enabledOverride: boolean | null;
}): Promise<ConversationEmailUpdateOverrideUpdateResult> {
    // Match published settings and moves: the project is always locked first.
    const projects = await db
        .select({ id: projectTable.id })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                isNull(projectTable.deletedAt),
            ),
        )
        .for("no key update", { of: projectTable });
    const project = projects.at(0);
    if (!project) {
        return { success: false, reason: "target_not_found" };
    }
    const row = await getConversationConfigurationRow({
        db,
        conversationSlugId,
    });
    if (row?.project_id !== project.id) {
        return { success: false, reason: "target_not_found" };
    }
    if (
        !(await hasScopedProjectCapability({
            db,
            userId,
            target: { kind: "conversation", conversationSlugId },
            capability: "conversation_email_update",
        }))
    )
        throw httpErrors.forbidden("Missing Email Updates capability");
    if (!row.feature_available) {
        return { success: false, reason: "feature_not_available" };
    }
    if (
        isConversationEmailUpdateConfigured({
            projectDefaultEnabled: row.default_enabled,
            conversationOverrideEnabled: enabledOverride,
        }) &&
        normalizeContactEmail(row.contact_email) === undefined
    ) {
        return {
            success: false,
            reason: "missing_participant_contact_email",
        };
    }
    if (await hasActiveDelivery({ db, projectId: row.project_id })) {
        return { success: false, reason: "active_delivery_conflict" };
    }
    if (enabledOverride !== false && enabledOverride !== row.override_enabled)
        await recordEmailDependencyChange({ db, projectId: row.project_id });
    return {
        success: true,
        row: { ...row, override_enabled: enabledOverride },
    };
}

function mapConfiguration({
    row,
    canConfigure,
    operationalSendingEnabled,
}: {
    row: ConfigurationConversationDao;
    canConfigure: boolean;
    operationalSendingEnabled: boolean;
}): Extract<ConversationEmailUpdateConfigurationResponse, { success: true }> {
    const participantContactEmail = normalizeContactEmail(row.contact_email);
    const setting =
        row.override_enabled === null
            ? "inherit"
            : row.override_enabled
              ? "enabled"
              : "disabled";
    return {
        success: true,
        configuration: {
            target: "conversation",
            conversationSlugId: row.conversation_slug_id,
            canConfigure,
            scopeKind: row.scope_kind,
            scopeDefaultEnabled: row.default_enabled,
            setting,
            sendingEnabled:
                operationalSendingEnabled &&
                row.feature_available &&
                !row.safety_blocked &&
                participantContactEmail !== undefined &&
                (row.override_enabled ?? row.default_enabled),
            hasHistory: row.has_history,
            participantContactEmail:
                canConfigure || row.directory_visibility === "listed"
                    ? participantContactEmail
                    : undefined,
        },
    };
}

type ReviewUpdate = typeof conversationEmailUpdateTable.$inferSelect;

function parseConversationEmailReview({
    update,
    now,
}: {
    update: ReviewUpdate;
    now: Date;
}) {
    if (update.cancelledAt !== null)
        return { success: false, reason: "review_cancelled" } as const;
    if (
        update.reviewExpiresAt === null ||
        update.templateVersion !== EMAIL_TEMPLATE_VERSION ||
        update.brandingSnapshot === null ||
        update.reviewTestEmailCredentialId === null ||
        update.reviewTestEmailSnapshot === null ||
        update.participantPreferenceScopeSnapshot === null
    )
        return { success: false, reason: "review_required" } as const;
    const branding = zodEmailBranding.safeParse(update.brandingSnapshot);
    if (!branding.success)
        return { success: false, reason: "review_required" } as const;
    if (update.reviewExpiresAt <= now)
        return { success: false, reason: "review_expired" } as const;
    return {
        success: true,
        update: {
            ...update,
            reviewExpiresAt: update.reviewExpiresAt,
            templateVersion: update.templateVersion,
            participantPreferenceScopeSnapshot:
                update.participantPreferenceScopeSnapshot,
            brandingSnapshot: branding.data,
            reviewTestEmailCredentialId: update.reviewTestEmailCredentialId,
            reviewTestEmailSnapshot: update.reviewTestEmailSnapshot,
        },
    } as const;
}

export function createConversationEmailUpdateService({
    db,
    sendingEnabled,
    baseImageServiceUrl,
    ...sites
}: {
    db: PostgresJsDatabase;
    sendingEnabled: boolean;
    baseImageServiceUrl: string;
} & EmailSites): ConversationEmailUpdateService {
    const { siteBaseUrl } = sites;
    const conversationUrl = ({
        row,
        useProjectLinks,
        management = false,
        origin = siteBaseUrl,
    }: {
        row: Pick<
            WorkspaceContextRow,
            "project_slug" | "conversation_slug_id"
        > & { publicSlug?: string };
        useProjectLinks: boolean;
        management?: boolean;
        origin?: string;
    }): string => {
        const address = management
            ? row.publicSlug
            : useProjectLinks
              ? row.project_slug
              : undefined;
        const prefix = address ? `/project/${encodeURIComponent(address)}` : "";
        const segment = management ? "activity" : "conversation";
        return new URL(
            `${prefix}/${segment}/${encodeURIComponent(row.conversation_slug_id)}/`,
            origin,
        ).href;
    };
    const resolveBranding = async ({
        database,
        project,
        origin,
        useProjectLinks,
        management,
    }: {
        database: PostgresJsDatabase;
        project: AuthorizedConversationDao;
        origin: string;
        useProjectLinks: boolean;
        management: boolean;
    }): Promise<EmailBranding> => {
        const rows = await database
            .select({
                defaultLanguageCode: projectContentTable.sourceLanguageCode,
                bannerPath: projectContentTable.bannerPath,
                bannerIsFullPath: projectContentTable.bannerIsFullPath,
            })
            .from(projectTable)
            .leftJoin(
                projectContentTable,
                eq(projectContentTable.id, projectTable.currentContentId),
            )
            .where(eq(projectTable.id, project.project_id))
            .limit(1);
        const row = rows.at(0);
        const brandingLanguage =
            parseSupportedDisplayLanguageOrUndefined(
                row?.defaultLanguageCode ?? "en",
            ) ?? "en";
        const attributions = await fetchProjectAttributions({
            db: database,
            source: "explicit",
            projectId: project.project_id,
            effectiveLanguageCode: brandingLanguage,
            defaultLanguageCode: brandingLanguage,
            baseImageServiceUrl,
        });
        return zodEmailBranding.parse({
            name: project.project_title,
            projectUrl: management
                ? new URL(
                      `/project/${project.publicSlug ?? `p_${project.projectSlugId}`}/`,
                      origin,
                  ).href
                : useProjectLinks
                  ? new URL(
                        `/project/${encodeURIComponent(project.project_slug)}/`,
                        origin,
                    ).href
                  : undefined,
            scopeKind: "project",
            palette: "blue",
            attributions:
                attributions.length === 0
                    ? undefined
                    : attributions.map((entry) => ({
                          role: entry.role,
                          displayName: entry.displayName,
                          imageUrl: resolveConversationEmailImage({
                              imagePath: entry.imageUrl ?? null,
                              isFullImagePath: true,
                              baseImageServiceUrl,
                          }),
                          websiteUrl: entry.websiteUrl,
                      })),
            bannerImageUrl: row?.bannerPath
                ? resolveConversationEmailImage({
                      imagePath: row.bannerPath,
                      isFullImagePath: row.bannerIsFullPath ?? false,
                      baseImageServiceUrl,
                  })
                : undefined,
        });
    };
    const renderPreview = async ({
        subject,
        bodyHtml,
        bodyPlainText,
        branding,
        conversations,
        language,
        unsubscribeScope,
        variant = "participant",
    }: {
        subject: string;
        bodyHtml: string;
        bodyPlainText: string;
        branding: EmailBranding;
        conversations: { title: string; url: string }[];
        language: DisplayLanguage;
        unsubscribeScope: "project" | "conversation";
        variant?: "participant" | "owner_copy" | "test";
    }) => {
        const common = {
            subject,
            bodyHtml,
            bodyPlainText,
            branding,
            conversations,
            language,
        };
        const email = await renderConversationEmail(
            variant === "test"
                ? { ...common, variant }
                : variant === "owner_copy"
                  ? { ...common, variant, actions: { reportUrl: "#" } }
                  : {
                        ...common,
                        variant,
                        actions: {
                            conversationUnsubscribeUrl: "#",
                            projectUnsubscribeUrl:
                                unsubscribeScope === "project"
                                    ? "#"
                                    : undefined,
                            manageUrl: "#",
                            reportUrl: "#",
                        },
                    },
        );
        return createConversationEmailPreviewDocument({
            email,
            imageOrigins: conversationEmailImageOrigins(branding),
        });
    };
    const resolveRenderContent = async ({
        management = false,
        database,
        origin,
        selection,
        subject,
        bodyHtml,
        bodyPlainText,
        language,
    }: {
        database: PostgresJsDatabase;
        selection: ResolvedSelection;
        management?: boolean;
        origin: string;
        subject: string;
        bodyHtml: string;
        bodyPlainText: string;
        language: DisplayLanguage;
    }) => {
        const contactEmail = normalizeContactEmail(
            selection.project.contact_email,
        );
        if (contactEmail === undefined) {
            return {
                success: false,
                reason: "missing_participant_contact_email",
            } as const;
        }
        if (
            selection.conversations.length === 0 ||
            selection.conversations.some(
                (row) =>
                    row.safety_blocked ||
                    !row.configured ||
                    !conversationLinkSlugIdSchema.safeParse(
                        row.conversation_slug_id,
                    ).success,
            )
        ) {
            return {
                success: false,
                reason: "configuration_disabled",
            } as const;
        }
        const useProjectLinks =
            selection.project.project_listed &&
            publicProjectSlugSchema.safeParse(selection.project.project_slug)
                .success;
        const branding = await resolveBranding({
            management,
            database,
            project: selection.project,
            origin,
            useProjectLinks,
        });
        return {
            success: true,
            replyToName:
                selection.project.contact_name ??
                selection.project.project_title,
            replyToEmail: contactEmail,
            content: {
                subject: subject.trim(),
                bodyHtml,
                bodyPlainText,
                branding,
                language,
                unsubscribeScope: NEW_EMAIL_UPDATE_PREFERENCE_SCOPE,
                conversations: selection.conversations.map((row) => ({
                    title: row.conversation_title,
                    url: conversationUrl({
                        row,
                        origin,
                        useProjectLinks,
                        management,
                    }),
                })),
            },
        } as const;
    };
    const lockReview = async ({
        database,
        ownedReviewId,
    }: {
        database: PostgresJsDatabase;
        ownedReviewId: number | undefined;
    }) => {
        if (ownedReviewId === undefined) return undefined;
        const updates = await database
            .select()
            .from(conversationEmailUpdateTable)
            .where(eq(conversationEmailUpdateTable.id, ownedReviewId))
            .for("update");
        return updates.at(0);
    };
    const readMatchingReview = async ({
        database,
        update,
        userId,
        organizationIds,
    }: {
        database: PostgresJsDatabase;
        update: Extract<
            ReturnType<typeof parseConversationEmailReview>,
            { success: true }
        >["update"];
        userId: string;
        organizationIds: readonly number[];
    }): Promise<ResolvedSelection | undefined> => {
        const snapshots = await database
            .select()
            .from(conversationEmailUpdateConversationTable)
            .where(
                eq(
                    conversationEmailUpdateConversationTable.updateId,
                    update.id,
                ),
            );
        const rows = await listAuthorizedConversations({
            db: database,
            userId,
            organizationIds: organizationIds.filter(
                (id) => id === update.authorizingOrganizationId,
            ),
            projectId: update.projectId,
            conversationIds: snapshots.map(
                ({ conversationId }) => conversationId,
            ),
        });
        const project = rows.at(0);
        if (
            project === undefined ||
            rows.length !== snapshots.length ||
            rows.some(
                (row) =>
                    !isSendingEnabled({
                        row,
                        operationallyEnabled: sendingEnabled,
                    }),
            )
        )
            return undefined;
        if (
            project.authorizing_organization_id !==
                update.authorizingOrganizationId ||
            project.project_title !== update.projectTitleSnapshot ||
            (project.contact_name ?? project.project_title) !==
                update.replyToNameSnapshot ||
            normalizeContactEmail(project.contact_email) !==
                update.replyToEmailSnapshot
        )
            return undefined;
        if (
            update.participantPreferenceScopeSnapshot !==
            NEW_EMAIL_UPDATE_PREFERENCE_SCOPE
        )
            return undefined;
        const management = snapshots.some(
            (row) =>
                row.conversationUrlSnapshot?.split("/").at(-3) === "activity",
        );
        const useProjectLinks =
            update.brandingSnapshot.projectUrl !== undefined;
        if (
            !management &&
            useProjectLinks &&
            !publicProjectSlugSchema.safeParse(project.project_slug).success
        )
            return undefined;
        const origin = reviewedEmailOrigin({
            sites,
            urls: snapshots.map((row) => row.conversationUrlSnapshot),
            projectUrl: update.brandingSnapshot.projectUrl,
        });
        if (!origin) return undefined;
        const byId = new Map(snapshots.map((row) => [row.conversationId, row]));
        for (const row of rows) {
            const snapshot = byId.get(row.conversation_id);
            if (
                !snapshot ||
                !conversationLinkSlugIdSchema.safeParse(
                    row.conversation_slug_id,
                ).success ||
                snapshot.conversationTitleSnapshot !== row.conversation_title ||
                snapshot.conversationUrlSnapshot !==
                    conversationUrl({
                        row,
                        useProjectLinks,
                        origin,
                        management,
                    })
            )
                return undefined;
        }
        const branding = await resolveBranding({
            management,
            database,
            project,
            useProjectLinks,
            origin,
        });
        if (
            JSON.stringify(branding) !== JSON.stringify(update.brandingSnapshot)
        )
            return undefined;
        return { project, conversations: rows };
    };
    const estimateAudience = async ({
        userId,
        organizationIds,
        request,
        projectId,
    }: Parameters<
        ConversationEmailUpdateService["estimateAudience"]
    >[0]): Promise<ConversationEmailUpdateAudienceEstimateResponse> => {
        if (!sendingEnabled) {
            return { success: false, reason: "sending_disabled" };
        }
        const now = new Date();
        const resolved = await readAuthorizedSelection({
            db: getPrimaryDatabase(db),
            userId,
            organizationIds,
            projectId,
            selection: request.selection,
        });
        if (!resolved.success) return resolved;
        if (
            resolved.value.conversations.some(
                (row) =>
                    !isSendingEnabled({
                        row,
                        operationallyEnabled: sendingEnabled,
                    }),
            )
        ) {
            return { success: false, reason: "sending_disabled" };
        }
        const estimate = await estimateResolvedSelection({
            db: projectId === undefined ? db : getPrimaryDatabase(db),
            selection: resolved.value,
            cutoffAt: now,
        });
        return { success: true, ...estimate };
    };

    const getConfigurationWithDatabase = async ({
        database,
        canConfigure,
        request,
    }: {
        request: ConversationEmailUpdateConfigurationRequest;
        canConfigure: boolean;
        database: PostgresJsDatabase;
    }): Promise<ConversationEmailUpdateConfigurationResponse> => {
        if (request.target === "project") {
            const row = await getProjectConfigurationRow({
                db: database,
                projectSlug: request.projectSlug,
            });
            if (
                row === undefined ||
                (!canConfigure && row.directory_visibility !== "listed")
            ) {
                return { success: false, reason: "target_not_found" };
            }
            if (!row.feature_available) {
                return { success: false, reason: "feature_not_available" };
            }
            return {
                success: true,
                configuration: {
                    target: "project",
                    projectSlug: row.project_slug,
                    canConfigure,
                    defaultEnabled: row.default_enabled,
                    participantContactEmail: normalizeContactEmail(
                        row.contact_email,
                    ),
                },
            };
        }
        const row = await getConversationConfigurationRow({
            db: database,
            conversationSlugId: request.conversationSlugId,
        });
        if (row === undefined) {
            return { success: false, reason: "target_not_found" };
        }
        if (!row.feature_available) {
            return { success: false, reason: "feature_not_available" };
        }
        return mapConfiguration({
            row,
            canConfigure,
            operationalSendingEnabled: sendingEnabled,
        });
    };
    const canConfigureEmail = ({
        database,
        userId,
        request,
    }: {
        database: PostgresJsDatabase;
        userId: string;
        request: ConversationEmailUpdateConfigurationRequest;
    }) =>
        hasScopedProjectCapability({
            db: database,
            userId,
            capability: "conversation_email_update",
            target:
                request.target === "project"
                    ? { kind: "project", projectSlug: request.projectSlug }
                    : {
                          kind: "conversation",
                          conversationSlugId: request.conversationSlugId,
                      },
        });

    const getConfiguration: ConversationEmailUpdateService["getConfiguration"] =
        async ({ userId, request }) =>
            await getPrimaryDatabase(db).transaction(
                async (database) =>
                    await getConfigurationWithDatabase({
                        database,
                        request,
                        canConfigure: await canConfigureEmail({
                            database,
                            userId,
                            request,
                        }),
                    }),
                { isolationLevel: "repeatable read", accessMode: "read only" },
            );

    const service: Omit<ConversationEmailUpdateService, "prepareDraft"> = {
        getWorkspace: async ({ userId, organizationIds, request }) => {
            const now = new Date();
            const [allRows, testDestination] = await Promise.all([
                listAuthorizedConversations({
                    db,
                    userId,
                    organizationIds,
                }),
                getPrimaryEmail({ db: getPrimaryDatabase(db), userId }),
            ]);
            const workspaceContext =
                resolveConversationEmailUpdateWorkspaceContext({
                    rows: allRows,
                    context: request.context,
                });
            if (workspaceContext === undefined) {
                if (request.context.kind === "global") {
                    return {
                        success: false,
                        reason: "feature_not_available",
                    };
                }
                if (request.context.kind === "conversation") {
                    const context = await getConversationConfigurationRow({
                        db,
                        conversationSlugId: request.context.conversationSlugId,
                    });
                    return context === undefined
                        ? { success: false, reason: "context_not_found" }
                        : {
                              success: false,
                              reason: "feature_not_available",
                          };
                }
                const contextRows = await db
                    .select({ id: projectTable.id })
                    .from(projectTable)
                    .where(
                        and(
                            eq(projectTable.slug, request.context.projectSlug),
                            isNull(projectTable.deletedAt),
                            // No authorized workspace matched. Only a listed
                            // project may be acknowledged by its public slug.
                            eq(projectTable.directoryVisibility, "listed"),
                            isNull(
                                projectTable.autoProvisionedForOrganizationId,
                            ),
                        ),
                    )
                    .limit(1);
                return contextRows.length === 0
                    ? { success: false, reason: "context_not_found" }
                    : {
                          success: false,
                          reason: "feature_not_available",
                      };
            }
            const { initialSelection } = workspaceContext;
            const estimates = await listWorkspaceAudienceEstimates({
                db,
                rows: allRows,
                cutoffAt: now,
            });
            const scopes = groupScopes({
                rows: allRows,
                estimates,
                operationalSendingEnabled: sendingEnabled,
            });
            if (
                !isConversationEmailUpdateWorkspaceContextRepresented({
                    scopes,
                    context: request.context,
                })
            ) {
                return { success: false, reason: "feature_not_available" };
            }
            return Dto.conversationEmailUpdateWorkspaceResponse.parse({
                success: true,
                resolvedContext: request.context,
                initialSelection,
                testDestinationEmail: testDestination?.email,
                scopes,
            });
        },

        listHistory: async ({ organizationIds, request }) => {
            const result = await readHistoryPage({
                db: getPrimaryDatabase(db),
                organizationIds,
                ...request,
            });
            if (!result.success) return result;
            return {
                success: true,
                items: result.items.map(({ record }) => record),
                nextCursor: result.nextCursor,
            };
        },

        getHistoryDetail: async ({ organizationIds, request }) => {
            const rows = await queryVisibleHistoryRows({
                db,
                organizationIds,
                context: { kind: "global" },
                cursorPosition: undefined,
                publicUpdateId: request.updateId,
                limit: 1,
            });
            const row = rows.at(0);
            if (row === undefined) {
                return { success: false, reason: "update_not_found" };
            }
            const conversations = await loadHistoryConversations({
                db,
                updateIds: [row.internal_update_id],
            });
            return {
                success: true,
                record: mapHistoryRecord({ row, conversations }),
            };
        },

        previewHistory: async ({ organizationIds, request }) => {
            // Historical content is immutable, but access revocations must be current.
            const historyDb = getPrimaryDatabase(db);
            const rows = await queryVisibleHistoryRows({
                db: historyDb,
                organizationIds,
                context:
                    "context" in request ? request.context : { kind: "global" },
                cursorPosition: undefined,
                publicUpdateId:
                    "updateId" in request ? request.updateId : undefined,
                updateSlugId:
                    "updateSlugId" in request
                        ? request.updateSlugId
                        : undefined,
                limit: 1,
            });
            const row = rows.at(0);
            if (row === undefined)
                return { success: false, reason: "update_not_found" };
            const updates = await historyDb
                .select()
                .from(conversationEmailUpdateTable)
                .where(
                    eq(conversationEmailUpdateTable.id, row.internal_update_id),
                );
            const update = updates.at(0);
            if (update === undefined)
                return { success: false, reason: "update_not_found" };
            const conversations = await historyDb
                .select({
                    title: conversationEmailUpdateConversationTable.conversationTitleSnapshot,
                    url: conversationEmailUpdateConversationTable.conversationUrlSnapshot,
                    slug: conversationTable.slugId,
                    projectSlug: projectTable.slug,
                })
                .from(conversationEmailUpdateConversationTable)
                .innerJoin(
                    conversationTable,
                    eq(
                        conversationTable.id,
                        conversationEmailUpdateConversationTable.conversationId,
                    ),
                )
                .innerJoin(
                    projectTable,
                    eq(
                        projectTable.id,
                        conversationEmailUpdateConversationTable.projectId,
                    ),
                )
                .where(
                    eq(
                        conversationEmailUpdateConversationTable.updateId,
                        update.id,
                    ),
                )
                .orderBy(conversationTable.slugId);
            const preview = await renderPreview({
                subject: update.subject,
                bodyHtml: update.bodyHtml,
                bodyPlainText: update.bodyPlainText,
                branding:
                    update.brandingSnapshot === null
                        ? { name: update.projectTitleSnapshot, palette: "blue" }
                        : zodEmailBranding.parse(update.brandingSnapshot),
                language: request.language,
                unsubscribeScope:
                    update.participantPreferenceScopeSnapshot ??
                    row.participant_preference_scope,
                conversations: conversations.map((conversation) => ({
                    title: conversation.title,
                    url:
                        conversation.url ??
                        conversationUrl({
                            useProjectLinks:
                                update.scopeKind === "listed_project",
                            row: {
                                project_slug: conversation.projectSlug,
                                conversation_slug_id: conversation.slug,
                            },
                        }),
                })),
            });
            return {
                success: true,
                preview,
                reconstructed:
                    update.templateVersion !== EMAIL_TEMPLATE_VERSION ||
                    update.brandingSnapshot === null ||
                    conversations.some(
                        (conversation) => conversation.url === null,
                    ),
            };
        },

        previewDev: async (request) => {
            const content = normalizeUserRichTextInput({
                html:
                    request.content?.bodyHtml ??
                    "<p>Thank you for taking part in our community conversations.</p>",
                validationMode: "conversation_email_update",
            });
            if (!content.success)
                throw httpErrors.badRequest("Invalid example email content");
            return {
                success: true,
                reconstructed: false,
                preview: await renderPreview({
                    subject: request.content?.subject ?? "Community update",
                    bodyHtml: content.content.html,
                    bodyPlainText: content.content.plainText,
                    branding: createConversationEmailExampleBranding({
                        example: request,
                        language: request.language,
                        siteBaseUrl,
                    }),
                    language: request.language,
                    variant: request.variant,
                    unsubscribeScope:
                        request.fixture === "project"
                            ? "project"
                            : "conversation",
                    conversations: conversationEmailExampleConversations
                        .filter(
                            (conversation) =>
                                request.content?.conversationSlugIds?.includes(
                                    conversation.id,
                                ) ??
                                (request.fixture === "project" ||
                                    conversation.id === "demo0001"),
                        )
                        .map((conversation) => ({
                            title: conversation.title,
                            url: new URL(
                                request.fixture === "project"
                                    ? `/project/amplify/conversation/${conversation.id}/`
                                    : `/conversation/${conversation.id}/`,
                                siteBaseUrl,
                            ).href,
                        })),
                }),
            };
        },

        estimateAudience,

        compareDev: async ({ userId, organizationIds, request }) => {
            const parsed =
                Dto.conversationEmailUpdateDevComparisonRequest.safeParse(
                    request,
                );
            if (!parsed.success)
                return { success: false, reason: "content_invalid" };
            const input = parsed.data;
            const normalized = normalizeUserRichTextInput({
                html: input.bodyHtml,
                validationMode: "conversation_email_update",
            });
            if (!normalized.success)
                return { success: false, reason: "content_invalid" };
            return await getPrimaryDatabase(db).transaction(
                async (tx) => {
                    const projects =
                        input.selection.kind === "project"
                            ? await tx
                                  .select({ id: projectTable.id })
                                  .from(projectTable)
                                  .where(
                                      eq(
                                          projectTable.slug,
                                          input.selection.projectSlug,
                                      ),
                                  )
                                  .limit(1)
                            : await tx
                                  .select({ id: conversationTable.projectId })
                                  .from(conversationTable)
                                  .where(
                                      eq(
                                          conversationTable.slugId,
                                          input.selection.conversationSlugId,
                                      ),
                                  )
                                  .limit(1);
                    const project = projects.at(0);
                    if (project === undefined)
                        return { success: false, reason: "scope_not_found" };
                    const resolved = await readAuthorizedSelection({
                        db: tx,
                        userId,
                        organizationIds,
                        projectId: project.id,
                        selection: input.selection,
                    });
                    if (!resolved.success) return resolved;
                    // This is a manually simulated subset, never a recipient lookup.
                    const participantSlugs =
                        input.participantConversationSlugIds;
                    if (
                        participantSlugs?.some(
                            (slug) =>
                                !resolved.value.conversations.some(
                                    (row) => row.conversation_slug_id === slug,
                                ),
                        )
                    )
                        return {
                            success: false,
                            reason: "conversation_not_in_scope",
                        };
                    const rendered = await resolveRenderContent({
                        database: tx,
                        origin: siteBaseUrl,
                        selection: resolved.value,
                        subject: input.subject,
                        bodyHtml: normalized.content.html,
                        bodyPlainText: normalized.content.plainText,
                        language: input.language,
                    });
                    if (!rendered.success) return rendered;
                    const { content } = rendered;
                    const [participant, ownerCopy, test] = await Promise.all([
                        renderPreview({
                            ...content,
                            conversations: resolved.value.conversations
                                .filter(
                                    (row) =>
                                        participantSlugs === undefined ||
                                        participantSlugs.includes(
                                            row.conversation_slug_id,
                                        ),
                                )
                                .map((row) => ({
                                    title: row.conversation_title,
                                    url: conversationUrl({
                                        row,
                                        useProjectLinks:
                                            content.branding.projectUrl !==
                                            undefined,
                                    }),
                                })),
                            variant: "participant",
                        }),
                        renderPreview({ ...content, variant: "owner_copy" }),
                        renderPreview({ ...content, variant: "test" }),
                    ]);
                    return Dto.conversationEmailUpdateDevComparisonResponse.parse(
                        {
                            success: true,
                            metadata: {
                                senderName: content.branding.name,
                                replyToName: rendered.replyToName,
                                replyToEmail: rendered.replyToEmail,
                                branding: content.branding,
                                language: content.language,
                                unsubscribeScope: content.unsubscribeScope,
                                sendingEnabled,
                            },
                            previews: { participant, ownerCopy, test },
                        },
                    );
                },
                { isolationLevel: "repeatable read", accessMode: "read only" },
            );
        },

        prepareManagementDraft: async ({ userId, request, projectSlugId }) => {
            if (!sendingEnabled) {
                return {
                    success: false,
                    error: { reason: "sending_disabled" },
                };
            }
            const normalized = normalizeUserRichTextInput({
                html: request.bodyHtml,
                validationMode: "conversation_email_update",
            });
            if (!normalized.success) {
                return {
                    success: false,
                    error: { reason: "content_invalid" },
                };
            }
            const result = await getPrimaryDatabase(db).transaction(
                async (tx) => {
                    const selectedProjects =
                        request.selection.kind === "project"
                            ? await tx
                                  .select({ id: projectTable.id })
                                  .from(projectTable)
                                  .where(
                                      and(
                                          eq(
                                              projectTable.slug,
                                              request.selection.projectSlug,
                                          ),
                                          projectSlugId === undefined
                                              ? undefined
                                              : eq(
                                                    projectTable.slugId,
                                                    projectSlugId,
                                                ),
                                      ),
                                  )
                                  .limit(1)
                            : await tx
                                  .select({ id: conversationTable.projectId })
                                  .from(conversationTable)
                                  .innerJoin(
                                      projectTable,
                                      eq(
                                          projectTable.id,
                                          conversationTable.projectId,
                                      ),
                                  )
                                  .where(
                                      and(
                                          eq(
                                              conversationTable.slugId,
                                              request.selection
                                                  .conversationSlugId,
                                          ),
                                          projectSlugId === undefined
                                              ? undefined
                                              : eq(
                                                    projectTable.slugId,
                                                    projectSlugId,
                                                ),
                                      ),
                                  )
                                  .limit(1);
                    const selectedProject = selectedProjects.at(0);
                    if (selectedProject === undefined) {
                        return {
                            success: false,
                            reason: "scope_not_found",
                        } as const;
                    }
                    if (
                        !(await lockConversationEmailUpdateProject({
                            db: tx,
                            projectId: selectedProject.id,
                            lockMode: "no key update",
                        }))
                    )
                        return {
                            success: false,
                            reason: "scope_not_found",
                        } as const;
                    const now = new Date(Math.floor(Date.now() / 1000) * 1000);
                    const { organizationIds } =
                        await getConversationEmailUpdateActor({
                            db: tx,
                            userId,
                        });
                    const [resolved, requesterEmail] = await Promise.all([
                        readAuthorizedSelection({
                            db: tx,
                            userId,
                            organizationIds,
                            projectId: selectedProject.id,
                            selection: request.selection,
                        }),
                        getPrimaryEmail({ db: tx, userId }),
                    ]);
                    if (!resolved.success) return resolved;
                    if (requesterEmail === undefined) {
                        return {
                            success: false,
                            reason: "no_verified_test_email",
                        } as const;
                    }
                    if (
                        resolved.value.conversations.some(
                            (row) =>
                                !isSendingEnabled({
                                    row,
                                    operationallyEnabled: sendingEnabled,
                                }),
                        )
                    ) {
                        return {
                            success: false,
                            reason: "sending_disabled",
                        } as const;
                    }
                    const rendered = await resolveRenderContent({
                        database: tx,
                        management: projectSlugId !== undefined,
                        origin:
                            projectSlugId === undefined
                                ? siteBaseUrl
                                : (sites.managementSiteBaseUrl ?? siteBaseUrl),
                        selection: resolved.value,
                        subject: request.subject,
                        bodyHtml: normalized.content.html,
                        bodyPlainText: normalized.content.plainText,
                        language: requesterEmail.display_language ?? "en",
                    });
                    if (!rendered.success) {
                        return {
                            success: false,
                            reason:
                                rendered.reason === "configuration_disabled"
                                    ? "sending_disabled"
                                    : rendered.reason,
                        } as const;
                    }
                    const { branding, unsubscribeScope } = rendered.content;
                    const requiredOwnerUserIds = await listRequiredOwnerUserIds(
                        {
                            db: tx,
                            projectId: resolved.value.project.project_id,
                        },
                    );
                    const participantEstimate = await countEligibleAudience({
                        db: tx,
                        selection: resolved.value,
                        cutoffAt: now,
                        excludedUserIds: requiredOwnerUserIds,
                    });
                    if (participantEstimate === 0) {
                        return {
                            success: false,
                            reason: "no_eligible_participants",
                        } as const;
                    }
                    const recentAttempts = await tx
                        .select({
                            createdAt: conversationEmailUpdateTable.createdAt,
                        })
                        .from(conversationEmailUpdateTable)
                        .where(
                            and(
                                eq(
                                    conversationEmailUpdateTable.createdByUserId,
                                    userId,
                                ),
                                gte(
                                    conversationEmailUpdateTable.createdAt,
                                    new Date(
                                        now.getTime() - 24 * 60 * 60 * 1_000,
                                    ),
                                ),
                            ),
                        );
                    const rateLimit = decideConversationEmailTestRateLimit({
                        now,
                        attemptCreatedAt: recentAttempts.map(
                            (attempt) => attempt.createdAt,
                        ),
                    });
                    if (!rateLimit.allowed) {
                        return {
                            success: false,
                            reason: "review_rate_limited",
                            retryAt: rateLimit.retryAt,
                        } as const;
                    }
                    const expiresAt = new Date(
                        now.getTime() + 24 * 60 * 60 * 1000,
                    );
                    const updateRows = await tx
                        .insert(conversationEmailUpdateTable)
                        .values({
                            projectId: resolved.value.project.project_id,
                            // Keep the historical database value for ordinary
                            // projects, regardless of directory visibility.
                            scopeKind: "listed_project",
                            createdByUserId: userId,
                            authorizingOrganizationId:
                                resolved.value.project
                                    .authorizing_organization_id,
                            projectTitleSnapshot:
                                resolved.value.project.project_title,
                            replyToNameSnapshot: rendered.replyToName,
                            replyToEmailSnapshot: rendered.replyToEmail,
                            subject: request.subject.trim(),
                            bodyHtml: normalized.content.html,
                            bodyPlainText: normalized.content.plainText,
                            createdAt: now,
                            reviewExpiresAt: expiresAt,
                            templateVersion: EMAIL_TEMPLATE_VERSION,
                            participantPreferenceScopeSnapshot:
                                unsubscribeScope,
                            brandingSnapshot: branding,
                            reviewTestEmailCredentialId:
                                requesterEmail.credential_id,
                            reviewTestEmailSnapshot: requesterEmail.email,
                        })
                        .returning({
                            id: conversationEmailUpdateTable.id,
                            publicId: conversationEmailUpdateTable.publicId,
                            slugId: conversationEmailUpdateTable.slugId,
                        });
                    const update = updateRows.at(0);
                    if (update === undefined) {
                        throw new Error("Test update insert returned no row");
                    }
                    await tx
                        .insert(conversationEmailUpdateConversationTable)
                        .values(
                            resolved.value.conversations.map((row, index) => ({
                                updateId: update.id,
                                projectId: row.project_id,
                                conversationId: row.conversation_id,
                                conversationTitleSnapshot:
                                    row.conversation_title,
                                conversationUrlSnapshot:
                                    rendered.content.conversations[index].url,
                            })),
                        );
                    const preview = await renderPreview(rendered.content);
                    return {
                        success: true,
                        review: {
                            updateId: update.publicId,
                            updateSlugId: update.slugId,
                            preview,
                            language: rendered.content.language,
                            senderName: branding.name,
                            replyToName: rendered.replyToName,
                            replyToEmail: rendered.replyToEmail,
                            branding,
                            unsubscribeScope,
                            estimatedEligibleRecipientCount:
                                participantEstimate,
                            requiredOwnerCopyCount: requiredOwnerUserIds.length,
                            testDestinationEmail: requesterEmail.email,
                            expiresAt,
                        },
                    } as const;
                },
            );
            if (!result.success) {
                return result.reason === "review_rate_limited"
                    ? {
                          success: false,
                          error: {
                              reason: result.reason,
                              retryAt: result.retryAt,
                          },
                      }
                    : {
                          success: false,
                          error: { reason: result.reason },
                      };
            }
            return result;
        },

        cancelDraft: async ({ ownedReviewId }) =>
            await getPrimaryDatabase(db).transaction(async (tx) => {
                const update = await lockReview({
                    database: tx,
                    ownedReviewId,
                });
                if (update?.reviewExpiresAt == null)
                    return { success: false, reason: "review_not_found" };
                const deliveries = await tx
                    .select({ id: conversationEmailUpdateDeliveryTable.id })
                    .from(conversationEmailUpdateDeliveryTable)
                    .where(
                        eq(
                            conversationEmailUpdateDeliveryTable.updateId,
                            update.id,
                        ),
                    );
                if (deliveries.length > 0)
                    return {
                        success: false,
                        reason: "delivery_already_accepted",
                    };
                if (update.cancelledAt === null)
                    await tx
                        .update(conversationEmailUpdateTable)
                        .set({ cancelledAt: new Date() })
                        .where(eq(conversationEmailUpdateTable.id, update.id));
                return { success: true };
            }),

        sendTest: async ({ userId, ownedReviewId, request }) =>
            await getPrimaryDatabase(db).transaction(async (tx) => {
                const update = await lockReview({
                    database: tx,
                    ownedReviewId,
                });
                if (update === undefined)
                    return {
                        success: false,
                        error: { reason: "review_not_found" },
                    };
                const review = parseConversationEmailReview({
                    update,
                    now: new Date(),
                });
                if (!review.success)
                    return { success: false, error: { reason: review.reason } };
                const existingAttempts = await tx
                    .select()
                    .from(conversationEmailUpdateTestAttemptTable)
                    .where(
                        eq(
                            conversationEmailUpdateTestAttemptTable.publicId,
                            request.requestId,
                        ),
                    );
                const existing = existingAttempts.at(0);
                if (existing !== undefined) {
                    return existing.updateId === update.id &&
                        existing.requestedByUserId === userId
                        ? {
                              success: true,
                              updateId: update.publicId,
                              testAttemptId: existing.publicId,
                              status: "pending",
                          }
                        : {
                              success: false,
                              error: { reason: "request_id_conflict" },
                          };
                }
                if (!sendingEnabled)
                    return {
                        success: false,
                        error: { reason: "sending_disabled" },
                    };
                if (
                    !(await lockConversationEmailUpdateProject({
                        db: tx,
                        projectId: update.projectId,
                        lockMode: "no key update",
                    }))
                )
                    return {
                        success: false,
                        error: { reason: "review_required" },
                    };
                const { organizationIds } =
                    await getConversationEmailUpdateActor({ db: tx, userId });
                if (
                    !(await readMatchingReview({
                        database: tx,
                        update: review.update,
                        userId,
                        organizationIds,
                    }))
                )
                    return {
                        success: false,
                        error: { reason: "review_required" },
                    };
                const deliveries = await tx
                    .select({ id: conversationEmailUpdateDeliveryTable.id })
                    .from(conversationEmailUpdateDeliveryTable)
                    .where(
                        eq(
                            conversationEmailUpdateDeliveryTable.updateId,
                            update.id,
                        ),
                    );
                if (deliveries.length > 0)
                    return {
                        success: false,
                        error: { reason: "delivery_already_accepted" },
                    };
                const now = new Date();
                const currentReview = parseConversationEmailReview({
                    update,
                    now,
                });
                if (!currentReview.success)
                    return {
                        success: false,
                        error: { reason: currentReview.reason },
                    };
                const requesterEmail = await getPrimaryEmail({
                    db: tx,
                    userId,
                });
                if (
                    requesterEmail?.credential_id !==
                        review.update.reviewTestEmailCredentialId ||
                    requesterEmail.email !==
                        review.update.reviewTestEmailSnapshot
                )
                    return {
                        success: false,
                        error: { reason: "review_required" },
                    };
                const attempts = await tx
                    .select({
                        createdAt:
                            conversationEmailUpdateTestAttemptTable.createdAt,
                    })
                    .from(conversationEmailUpdateTestAttemptTable)
                    .where(
                        and(
                            eq(
                                conversationEmailUpdateTestAttemptTable.requestedByUserId,
                                userId,
                            ),
                            gte(
                                conversationEmailUpdateTestAttemptTable.createdAt,
                                new Date(now.getTime() - 24 * 60 * 60 * 1000),
                            ),
                        ),
                    );
                const rateLimit = decideConversationEmailTestRateLimit({
                    now,
                    attemptCreatedAt: attempts.map(
                        (attempt) => attempt.createdAt,
                    ),
                });
                if (!rateLimit.allowed)
                    return {
                        success: false,
                        error: {
                            reason: "test_rate_limited",
                            retryAt: rateLimit.retryAt,
                        },
                    };
                const insertedAttempts = await tx
                    .insert(conversationEmailUpdateTestAttemptTable)
                    .values({
                        publicId: request.requestId,
                        updateId: update.id,
                        requestedByUserId: userId,
                        destinationEmailCredentialId:
                            review.update.reviewTestEmailCredentialId,
                        destinationEmailSnapshot:
                            review.update.reviewTestEmailSnapshot,
                        status: "pending",
                    })
                    .onConflictDoNothing({
                        target: conversationEmailUpdateTestAttemptTable.publicId,
                    })
                    .returning({
                        publicId:
                            conversationEmailUpdateTestAttemptTable.publicId,
                    });
                const inserted = insertedAttempts.at(0);
                if (inserted === undefined)
                    return {
                        success: false,
                        error: { reason: "request_id_conflict" },
                    };
                return {
                    success: true,
                    updateId: update.publicId,
                    testAttemptId: inserted.publicId,
                    status: "pending",
                };
            }),

        getTestStatus: async ({ ownedTestId }) => {
            if (ownedTestId === undefined)
                return { success: false, reason: "test_not_found" };
            const rows = await getPrimaryDatabase(db)
                .select({
                    status: conversationEmailUpdateTestAttemptTable.status,
                    finished_at:
                        conversationEmailUpdateTestAttemptTable.finishedAt,
                    error_code:
                        conversationEmailUpdateTestAttemptTable.errorCode,
                    cancelled_at: conversationEmailUpdateTable.cancelledAt,
                })
                .from(conversationEmailUpdateTestAttemptTable)
                .innerJoin(
                    conversationEmailUpdateTable,
                    eq(
                        conversationEmailUpdateTable.id,
                        conversationEmailUpdateTestAttemptTable.updateId,
                    ),
                )
                .where(
                    eq(conversationEmailUpdateTestAttemptTable.id, ownedTestId),
                )
                .limit(1);
            const attempt = rows.at(0);
            if (attempt === undefined) {
                return { success: false, reason: "test_not_found" };
            }
            if (attempt.cancelled_at !== null)
                return { success: false, reason: "review_cancelled" };
            const status = mapConversationEmailUpdateTestStatus({
                status: attempt.status,
                finishedAt: attempt.finished_at,
                errorCode: attempt.error_code,
            });
            if (status === undefined) {
                return {
                    success: false,
                    reason: "test_status_unavailable",
                };
            }
            return { success: true, status };
        },

        send: async ({ userId, ownedReviewId, request }) => {
            try {
                const result = await getPrimaryDatabase(db).transaction(
                    async (tx) => {
                        const update = await lockReview({
                            database: tx,
                            ownedReviewId,
                        });
                        if (update === undefined)
                            return {
                                success: false,
                                reason: "review_not_found",
                            } as const;
                        const accepted = await tx
                            .select({
                                id: conversationEmailUpdateDeliveryTable.id,
                            })
                            .from(conversationEmailUpdateDeliveryTable)
                            .where(
                                eq(
                                    conversationEmailUpdateDeliveryTable.updateId,
                                    update.id,
                                ),
                            );
                        if (accepted.length > 0) {
                            const { organizationIds } =
                                await getConversationEmailUpdateActor({
                                    db: tx,
                                    userId,
                                });
                            const rows = await queryVisibleHistoryRows({
                                db: tx,
                                organizationIds,
                                context: { kind: "global" },
                                cursorPosition: undefined,
                                publicUpdateId: request.updateId,
                                limit: 1,
                            });
                            const row = rows.at(0);
                            if (row === undefined)
                                return {
                                    success: false,
                                    reason: "review_not_found",
                                } as const;
                            return {
                                success: true,
                                record: mapHistoryRecord({
                                    row,
                                    conversations:
                                        await loadHistoryConversations({
                                            db: tx,
                                            updateIds: [update.id],
                                        }),
                                }),
                            } as const;
                        }
                        const review = parseConversationEmailReview({
                            update,
                            now: new Date(),
                        });
                        if (!review.success)
                            return {
                                success: false,
                                reason: review.reason,
                            } as const;
                        if (!sendingEnabled)
                            return {
                                success: false,
                                reason: "sending_disabled",
                            } as const;
                        const attemptRows = await tx
                            .select({
                                attempt_id:
                                    conversationEmailUpdateTestAttemptTable.id,
                                update_id:
                                    conversationEmailUpdateTestAttemptTable.updateId,
                                update_public_id:
                                    conversationEmailUpdateTable.publicId,
                                scope_kind:
                                    conversationEmailUpdateTable.scopeKind,
                                project_title:
                                    conversationEmailUpdateTable.projectTitleSnapshot,
                                subject: conversationEmailUpdateTable.subject,
                                body_html:
                                    conversationEmailUpdateTable.bodyHtml,
                                project_id:
                                    conversationEmailUpdateTable.projectId,
                                authorizing_organization_id:
                                    conversationEmailUpdateTable.authorizingOrganizationId,
                                reply_to_name:
                                    conversationEmailUpdateTable.replyToNameSnapshot,
                                reply_to_email:
                                    conversationEmailUpdateTable.replyToEmailSnapshot,
                                status: conversationEmailUpdateTestAttemptTable.status,
                                destination_email_credential_id:
                                    conversationEmailUpdateTestAttemptTable.destinationEmailCredentialId,
                                destination_email:
                                    conversationEmailUpdateTestAttemptTable.destinationEmailSnapshot,
                            })
                            .from(conversationEmailUpdateTestAttemptTable)
                            .innerJoin(
                                conversationEmailUpdateTable,
                                eq(
                                    conversationEmailUpdateTable.id,
                                    conversationEmailUpdateTestAttemptTable.updateId,
                                ),
                            )
                            .where(
                                and(
                                    eq(
                                        conversationEmailUpdateTestAttemptTable.publicId,
                                        request.testAttemptId,
                                    ),
                                    eq(
                                        conversationEmailUpdateTable.publicId,
                                        request.updateId,
                                    ),
                                    eq(
                                        conversationEmailUpdateTestAttemptTable.requestedByUserId,
                                        userId,
                                    ),
                                ),
                            )
                            .for("update", {
                                of: [
                                    conversationEmailUpdateTestAttemptTable,
                                    conversationEmailUpdateTable,
                                ],
                            });
                        const attempt = attemptRows.at(0);
                        if (attempt === undefined) {
                            return {
                                success: false,
                                reason: "test_not_found",
                            } as const;
                        }
                        // Match ownership changes: organizations before the project.
                        await lockListedProjectOrganizations({
                            db: tx,
                            projectId: attempt.project_id,
                            organizationIds: [],
                            requireListed: false,
                        });
                        if (
                            !(await lockConversationEmailUpdateProject({
                                db: tx,
                                projectId: attempt.project_id,
                                lockMode: "no key update",
                            }))
                        ) {
                            return {
                                success: false,
                                reason: "sending_disabled",
                            } as const;
                        }
                        const { organizationIds } =
                            await getConversationEmailUpdateActor({
                                db: tx,
                                userId,
                            });
                        const selection = await readMatchingReview({
                            database: tx,
                            update: review.update,
                            userId,
                            organizationIds,
                        });
                        if (!selection)
                            return {
                                success: false,
                                reason: "review_required",
                            } as const;
                        const existing = await tx
                            .select({
                                id: conversationEmailUpdateDeliveryTable.id,
                            })
                            .from(conversationEmailUpdateDeliveryTable)
                            .where(
                                eq(
                                    conversationEmailUpdateDeliveryTable.acceptedTestAttemptId,
                                    attempt.attempt_id,
                                ),
                            )
                            .limit(1);
                        const activeDelivery = await hasActiveDelivery({
                            db: tx,
                            projectId: attempt.project_id,
                        });
                        const { conversations, project } = selection;
                        const conversationIds = conversations.map(
                            (row) => row.conversation_id,
                        );
                        const currentContactEmail = normalizeContactEmail(
                            project.contact_email,
                        );
                        const sendDecision = decideConversationEmailFinalSend({
                            testStatus: attempt.status,
                            testUsed: existing.length > 0,
                            activeDelivery,
                            testedBasis: {
                                authorizingOrganizationId:
                                    attempt.authorizing_organization_id,
                                replyToName: attempt.reply_to_name,
                                replyToEmail: attempt.reply_to_email,
                                conversationIds,
                            },
                            currentBasis:
                                currentContactEmail === undefined
                                    ? undefined
                                    : {
                                          authorizingOrganizationId:
                                              project.authorizing_organization_id,
                                          replyToName:
                                              project.contact_name ??
                                              project.project_title,
                                          replyToEmail: currentContactEmail,
                                          conversationIds,
                                      },
                            // readMatchingReview checked each selected activity.
                            everyConversationSendingEnabled: true,
                        });
                        if (!sendDecision.allowed) {
                            const reason =
                                sendDecision.reason === "test_used" ||
                                sendDecision.reason ===
                                    "delivery_already_active" ||
                                sendDecision.reason === "test_not_accepted"
                                    ? sendDecision.reason
                                    : "sending_disabled";
                            return {
                                success: false,
                                reason,
                            } as const;
                        }
                        const ownerCopySet = await resolveRequiredOwnerCopies({
                            db: tx,
                            projectId: attempt.project_id,
                            conversationIds,
                            facilitatorUserId: userId,
                        });
                        const now = new Date();
                        const acceptanceParticipantEstimate =
                            await countEligibleAudience({
                                db: tx,
                                selection,
                                cutoffAt: now,
                                excludedUserIds:
                                    ownerCopySet.requiredOwnerUserIds,
                            });
                        if (acceptanceParticipantEstimate === 0) {
                            return {
                                success: false,
                                reason: "no_eligible_participants",
                            } as const;
                        }
                        const ownerSnapshots = ownerCopySet.ownerSnapshots;
                        if (
                            ownerSnapshots === undefined ||
                            ownerSnapshots.length === 0
                        ) {
                            return {
                                success: false,
                                reason: "required_owner_copy_unavailable",
                            } as const;
                        }
                        const testedOwner = ownerSnapshots.find(
                            (owner) => owner.userId === userId,
                        );
                        if (
                            testedOwner?.emailCredentialId !==
                                attempt.destination_email_credential_id ||
                            testedOwner.email !== attempt.destination_email
                        )
                            return {
                                success: false,
                                reason: "test_not_accepted",
                            } as const;
                        const acceptanceReview = parseConversationEmailReview({
                            update,
                            now: new Date(),
                        });
                        if (!acceptanceReview.success)
                            return {
                                success: false,
                                reason: acceptanceReview.reason,
                            } as const;
                        const deliveryRows = await tx
                            .insert(conversationEmailUpdateDeliveryTable)
                            .values({
                                updateId: attempt.update_id,
                                projectId: attempt.project_id,
                                acceptedTestAttemptId: attempt.attempt_id,
                                acceptedByUserId: userId,
                                status: "preparing",
                                participantPreferenceScope:
                                    NEW_EMAIL_UPDATE_PREFERENCE_SCOPE,
                                audienceCutoffAt: now,
                                displayedParticipantEstimate:
                                    request.displayedParticipantEstimate,
                                acceptanceParticipantEstimate:
                                    acceptanceParticipantEstimate,
                                requiredOwnerCopyCount: ownerSnapshots.length,
                                acceptedAt: now,
                            })
                            .returning({
                                id: conversationEmailUpdateDeliveryTable.id,
                                acceptedAt:
                                    conversationEmailUpdateDeliveryTable.acceptedAt,
                            });
                        const delivery = deliveryRows.at(0);
                        if (delivery === undefined) {
                            throw new Error(
                                "Accepted delivery insert returned no row",
                            );
                        }
                        await recordEmailDependencyChange({ db: tx, projectId: attempt.project_id });
                        const insertedOwners = await tx
                            .insert(conversationEmailUpdateRecipientTable)
                            .values(
                                ownerSnapshots.map(
                                    (
                                        owner,
                                    ): typeof conversationEmailUpdateRecipientTable.$inferInsert => ({
                                        deliveryId: delivery.id,
                                        userId: owner.userId,
                                        kind: "conversation_owner_copy",
                                        status: "pending",
                                        materializedEmailCredentialId:
                                            owner.emailCredentialId,
                                        materializedEmailSnapshot: owner.email,
                                        displayLanguage: owner.displayLanguage,
                                    }),
                                ),
                            )
                            .returning({
                                id: conversationEmailUpdateRecipientTable.id,
                            });
                        if (insertedOwners.length !== ownerSnapshots.length) {
                            throw new Error(
                                "Required owner snapshot insert was incomplete",
                            );
                        }
                        // Expand the owner × activity scope in PostgreSQL so
                        // the number of bind parameters stays constant.
                        const owner = conversationEmailUpdateRecipientTable;
                        const activity =
                            conversationEmailUpdateConversationTable;
                        await tx
                            .insert(
                                conversationEmailUpdateRecipientConversationTable,
                            )
                            .select(
                                tx
                                    .select({
                                        recipientId: owner.id,
                                        deliveryId: owner.deliveryId,
                                        updateId: activity.updateId,
                                        conversationId: activity.conversationId,
                                    })
                                    .from(owner)
                                    .crossJoin(activity)
                                    .where(
                                        and(
                                            eq(owner.deliveryId, delivery.id),
                                            eq(
                                                owner.kind,
                                                "conversation_owner_copy",
                                            ),
                                            eq(
                                                activity.updateId,
                                                attempt.update_id,
                                            ),
                                        ),
                                    ),
                            );
                        const record: ConversationEmailUpdateHistoryRecord = {
                            updateId: attempt.update_public_id,
                            unsubscribeScope: NEW_EMAIL_UPDATE_PREFERENCE_SCOPE,
                            subject: attempt.subject,
                            acceptedAt: delivery.acceptedAt,
                            audienceEstimate:
                                request.displayedParticipantEstimate,
                            ownerCopyCount: ownerSnapshots.length,
                            scope:
                                attempt.scope_kind === "listed_project"
                                    ? {
                                          kind: "project",
                                          title: attempt.project_title,
                                          projectSlug: project.project_slug,
                                      }
                                    : {
                                          kind: "no_project",
                                          title: attempt.project_title,
                                      },
                            conversations: conversations.map((row) => ({
                                conversationSlugId: row.conversation_slug_id,
                                title: row.conversation_title,
                            })),
                            bodyHtml: attempt.body_html,
                            status: "preparing",
                        };
                        return { success: true, record } as const;
                    },
                );
                return result;
            } catch (error: unknown) {
                if (isUniqueViolation(error)) {
                    return {
                        success: false,
                        reason: "delivery_already_active",
                    };
                }
                throw error;
            }
        },

        getPreferences: async ({ userId, request }) => {
            const preferenceDb = getPrimaryDatabase(db);
            if (
                (await getPrimaryEmail({ db: preferenceDb, userId })) ===
                undefined
            ) {
                return {
                    success: false,
                    reason: "verified_email_required",
                };
            }
            const now = new Date();
            const page = await queryPreferenceGroupPage({
                db: preferenceDb,
                userId,
                request,
                now,
            });
            if (!page.success) {
                return {
                    success: false,
                    reason: "preferences_unavailable",
                };
            }
            const rows = await loadPreferenceRows({
                db: preferenceDb,
                userId,
                now,
                baseImageServiceUrl,
                groupKeys: page.groupKeys,
                search: request.mode === "browse" ? request.search : undefined,
                focus: request.mode === "focus" ? request.focus : undefined,
            });
            return Dto.conversationEmailUpdatePreferencesResponse.parse({
                success: true,
                globalPaused: rows.globalPaused,
                groups: buildConversationEmailPreferenceGroups(rows),
                nextCursor: page.nextCursor,
            });
        },

        getPreferenceConversations: async ({ userId, request }) => {
            const preferenceDb = getPrimaryDatabase(db);
            if (
                (await getPrimaryEmail({ db: preferenceDb, userId })) ===
                undefined
            ) {
                return {
                    success: false,
                    reason: "verified_email_required",
                };
            }
            if (!PREFERENCE_CONVERSATION_CURSOR_PATTERN.test(request.cursor)) {
                return {
                    success: false,
                    reason: "preferences_unavailable",
                };
            }
            const group: PreferenceGroupKey | undefined =
                request.scope.kind === "no_project"
                    ? { kind: "no_project" }
                    : await resolvePreferenceProjectGroupKey({
                          db: preferenceDb,
                          projectSlug: request.scope.projectSlug,
                      });
            if (group === undefined) {
                return {
                    success: false,
                    reason: "preferences_unavailable",
                };
            }
            const now = new Date();
            const page = await queryPreferenceConversationPage({
                db: preferenceDb,
                userId,
                now,
                group,
                search: request.search,
                focusConversationSlugId: undefined,
                cursor: request.cursor,
            });
            if (!page.success) {
                return {
                    success: false,
                    reason: "preferences_unavailable",
                };
            }
            const projectIds = [
                ...new Set(page.rows.map((row) => row.project_id)),
            ];
            const [globalPaused, projectRows, ownerByProjectId] =
                await Promise.all([
                    isEmailGloballyPaused({ db: preferenceDb, userId }),
                    queryPreferenceProjects({
                        db: preferenceDb,
                        userId,
                        projectIds: group.kind === "project" ? projectIds : [],
                    }),
                    group.kind === "no_project"
                        ? loadPreferenceOwnerByProjectId({
                              db: preferenceDb,
                              projectIds,
                              noProjectProjectIds: new Set(projectIds),
                              baseImageServiceUrl,
                          })
                        : Promise.resolve(new Map()),
                ]);
            const groups = buildConversationEmailPreferenceGroups({
                globalPaused,
                projectRows,
                conversationRows: page.rows,
                ownerByProjectId,
                conversationNextCursorByGroup: new Map(),
            });
            return Dto.conversationEmailUpdatePreferenceConversationsResponse.parse(
                {
                    success: true,
                    conversations: groups.flatMap(
                        (preferenceGroup) => preferenceGroup.conversations,
                    ),
                    nextCursor: page.nextCursor,
                },
            );
        },

        updatePreference: async ({ userId, request }) => {
            return await getPrimaryDatabase(db).transaction(async (tx) => {
                const now = new Date();
                if (request.operation === "set_global_pause") {
                    await lockUser({ db: tx, userId });
                    if (
                        (await getPrimaryEmail({ db: tx, userId })) ===
                        undefined
                    ) {
                        return {
                            success: false,
                            reason: "verified_email_required",
                        };
                    }
                    await tx
                        .insert(conversationEmailUpdateUserGlobalSettingTable)
                        .values({
                            userId,
                            pausedAt: request.paused ? now : null,
                            updatedAt: now,
                        })
                        .onConflictDoUpdate({
                            target: conversationEmailUpdateUserGlobalSettingTable.userId,
                            set: {
                                pausedAt: request.paused ? now : null,
                                updatedAt: now,
                            },
                        });
                    return {
                        success: true,
                        result: {
                            operation: request.operation,
                            globalPaused: request.paused,
                        },
                    };
                }
                if (request.operation === "set_project_preference") {
                    const projectRows = await tx
                        .select({
                            id: projectTable.id,
                            visibility: projectTable.directoryVisibility,
                        })
                        .from(projectTable)
                        .where(
                            and(
                                eq(projectTable.slug, request.projectSlug),
                                isNull(projectTable.deletedAt),
                            ),
                        )
                        .for("update")
                        .limit(1);
                    const project = projectRows.at(0);
                    if (project === undefined) {
                        return {
                            success: false,
                            reason: "project_not_found",
                        };
                    }
                    // A standalone onboarding visit can opt in. Manual
                    // settings must not make an unlisted project discoverable
                    // to an account without a saved choice.
                    if (
                        project.visibility === "unlisted" &&
                        request.source.kind !== "onboarding"
                    ) {
                        const preference = await readProjectEmailPreference({
                            db: tx,
                            userId,
                            projectId: project.id,
                        });
                        if (preference === undefined)
                            return {
                                success: false,
                                reason: "project_not_found",
                            };
                    }
                    await lockUser({ db: tx, userId });
                    const existingOnboardingPreference =
                        request.source.kind === "onboarding"
                            ? await readProjectEmailPreference({
                                  db: tx,
                                  userId,
                                  projectId: project.id,
                              })
                            : undefined;
                    if (existingOnboardingPreference === request.enabled) {
                        return {
                            success: true,
                            result: {
                                operation: request.operation,
                                projectSlug: request.projectSlug,
                                state: request.enabled ? "enabled" : "disabled",
                                globalResumed: false,
                            },
                        };
                    }
                    if (
                        (await getPrimaryEmail({ db: tx, userId })) ===
                        undefined
                    ) {
                        return {
                            success: false,
                            reason: "verified_email_required",
                        };
                    }
                    if (request.source.kind === "onboarding") {
                        const sourceConfig =
                            await getConversationConfigurationRow({
                                db: tx,
                                conversationSlugId:
                                    request.source.conversationSlugId,
                            });
                        const sourceAvailability =
                            sourceConfig === undefined
                                ? undefined
                                : resolveConversationEmailSendingAvailability({
                                      operationallyEnabled: sendingEnabled,
                                      featureAvailable:
                                          sourceConfig.feature_available,
                                      safetyBlocked:
                                          sourceConfig.safety_blocked,
                                      configuredEnabled:
                                          sourceConfig.override_enabled ??
                                          sourceConfig.default_enabled,
                                      hasParticipantContactEmail:
                                          normalizeContactEmail(
                                              sourceConfig.contact_email,
                                          ) !== undefined,
                                  });
                        if (
                            sourceConfig?.project_id !== project.id ||
                            sourceAvailability?.available !== true ||
                            existingOnboardingPreference !== undefined
                        ) {
                            return {
                                success: false,
                                reason: "feature_not_available",
                            };
                        }
                    } else {
                        const config = await getProjectConfigurationRow({
                            db: tx,
                            projectSlug: request.projectSlug,
                        });
                        if (config === undefined) {
                            return {
                                success: false,
                                reason: "project_not_found",
                            };
                        }
                        if (
                            !config.feature_available ||
                            config.safety_blocked ||
                            (request.enabled &&
                                normalizeContactEmail(config.contact_email) ===
                                    undefined)
                        ) {
                            return {
                                success: false,
                                reason: "feature_not_available",
                            };
                        }
                    }
                    await tx
                        .insert(
                            conversationEmailUpdateUserProjectPreferenceTable,
                        )
                        .values({
                            userId,
                            projectId: project.id,
                            enabled: request.enabled,
                            choiceAt: now,
                            choiceSource: request.source.kind,
                        })
                        .onConflictDoUpdate({
                            target: [
                                conversationEmailUpdateUserProjectPreferenceTable.userId,
                                conversationEmailUpdateUserProjectPreferenceTable.projectId,
                            ],
                            set: {
                                enabled: request.enabled,
                                choiceAt: now,
                                choiceSource: request.source.kind,
                            },
                        });
                    return {
                        success: true,
                        result: {
                            operation: request.operation,
                            projectSlug: request.projectSlug,
                            state: request.enabled ? "enabled" : "disabled",
                            globalResumed: false,
                        },
                    };
                }
                const initialConfig = await getConversationConfigurationRow({
                    db: tx,
                    conversationSlugId: request.conversationSlugId,
                });
                if (
                    initialConfig === undefined ||
                    !(await lockConversationEmailUpdateProject({
                        db: tx,
                        projectId: initialConfig.project_id,
                    }))
                ) {
                    return {
                        success: false,
                        reason: "conversation_not_found",
                    };
                }
                await lockUser({ db: tx, userId });
                const config = await getConversationConfigurationRow({
                    db: tx,
                    conversationSlugId: request.conversationSlugId,
                });
                if (config?.project_id !== initialConfig.project_id) {
                    return {
                        success: false,
                        reason: "conversation_not_found",
                    };
                }
                const configured =
                    config.override_enabled ?? config.default_enabled;
                const preferenceState = await loadConversationPreferenceState({
                    db: tx,
                    userId,
                    conversationId: config.conversation_id,
                });
                if (
                    request.source === "onboarding" &&
                    preferenceState.conversationEnabled === request.enabled
                ) {
                    const resolvedEnabled =
                        request.enabled && !preferenceState.globalPaused;
                    return {
                        success: true,
                        result: {
                            operation: request.operation,
                            projectPreference: undefined,
                            globalResumed: false,
                            conversationPreferences: [
                                {
                                    conversationSlugId:
                                        request.conversationSlugId,
                                    state: request.enabled
                                        ? "enabled"
                                        : "disabled",
                                    resolvedEnabled,
                                },
                            ],
                        },
                    };
                }
                if ((await getPrimaryEmail({ db: tx, userId })) === undefined) {
                    return {
                        success: false,
                        reason: "verified_email_required",
                    };
                }
                // Only an idempotent retry above may use legacy activity
                // onboarding. New onboarding choices are project-wide.
                if (
                    !config.feature_available ||
                    config.safety_blocked ||
                    !configured ||
                    (request.enabled &&
                        normalizeContactEmail(config.contact_email) ===
                            undefined) ||
                    request.source === "onboarding"
                ) {
                    return {
                        success: false,
                        reason: "feature_not_available",
                    };
                }
                await tx
                    .insert(
                        conversationEmailUpdateUserConversationPreferenceTable,
                    )
                    .values({
                        userId,
                        conversationId: config.conversation_id,
                        enabled: request.enabled,
                        choiceAt: now,
                        choiceSource: request.source,
                    })
                    .onConflictDoUpdate({
                        target: [
                            conversationEmailUpdateUserConversationPreferenceTable.userId,
                            conversationEmailUpdateUserConversationPreferenceTable.conversationId,
                        ],
                        set: {
                            enabled: request.enabled,
                            choiceAt: now,
                            choiceSource: request.source,
                        },
                    });
                const state = request.enabled ? "enabled" : "disabled";
                return {
                    success: true,
                    result: {
                        operation: request.operation,
                        projectPreference: undefined,
                        globalResumed: false,
                        conversationPreferences: [
                            {
                                conversationSlugId: request.conversationSlugId,
                                state,
                                resolvedEnabled:
                                    request.enabled &&
                                    !preferenceState.globalPaused,
                            },
                        ],
                    },
                };
            });
        },

        getConfiguration,

        updateConfiguration: async ({ userId, request }) => {
            return await getPrimaryDatabase(db).transaction(async (tx) => {
                await lockActor({ db: tx, userId });
                const now = new Date();
                if (request.target === "project") {
                    const projects = await tx
                        .select({ id: projectTable.id })
                        .from(projectTable)
                        .where(
                            and(
                                eq(projectTable.slug, request.projectSlug),
                                isNull(projectTable.deletedAt),
                            ),
                        )
                        .for("no key update");
                    const project = projects.at(0);
                    if (!project)
                        return { success: false, reason: "target_not_found" };
                    if (
                        !(await canConfigureEmail({
                            database: tx,
                            userId,
                            request,
                        }))
                    )
                        throw httpErrors.forbidden(
                            "Missing Email Updates capability",
                        );
                    const row = await getProjectConfigurationRow({
                        db: tx,
                        projectSlug: request.projectSlug,
                    });
                    if (row?.project_id !== project.id) {
                        return {
                            success: false,
                            reason: "target_not_found",
                        };
                    }
                    if (!row.feature_available) {
                        return {
                            success: false,
                            reason: "feature_not_available",
                        };
                    }
                    if (
                        request.defaultEnabled &&
                        normalizeContactEmail(row.contact_email) === undefined
                    ) {
                        return {
                            success: false,
                            reason: "missing_participant_contact_email",
                        };
                    }
                    if (
                        await hasActiveDelivery({
                            db: tx,
                            projectId: row.project_id,
                        })
                    ) {
                        return {
                            success: false,
                            reason: "active_delivery_conflict",
                        };
                    }
                    await tx.update(projectTable)
                        .set(projectEmailUpdateFields({enabled: request.defaultEnabled, now, userId}))
                        .where(eq(projectTable.id, row.project_id));
                    return {
                        success: true,
                        configuration: {
                            target: "project",
                            projectSlug: row.project_slug,
                            defaultEnabled: request.defaultEnabled,
                            canConfigure: true,
                            participantContactEmail: normalizeContactEmail(
                                row.contact_email,
                            ),
                        },
                    };
                } else {
                    const result =
                        await prepareConversationEmailUpdateOverride(
                            {
                                db: tx,
                                userId,
                                conversationSlugId: request.conversationSlugId,
                                enabledOverride:
                                    request.setting === "inherit"
                                        ? null
                                        : request.setting === "enabled",
                            },
                        );
                    if (!result.success) {
                        return result;
                    }
                    await tx.update(conversationTable)
                        .set(conversationEmailUpdateFields({
                            enabledOverride: result.row.override_enabled, userId, now,
                        }))
                        .where(eq(conversationTable.id, result.row.conversation_id));
                    return mapConfiguration({
                        row: result.row,
                        canConfigure: true,
                        operationalSendingEnabled: sendingEnabled,
                    });
                }
            });
        },

        getParticipationOnboardingAction: async (params) => {
            return (await service.getParticipationConsent(params))?.action;
        },

        getParticipationConsent: async (params) =>
            await readEmailConsent({ ...params, sendingEnabled }),
        getConversationSummary: async ({
            userId,
            organizationIds,
            request,
        }) => {
            const row = await getConversationConfigurationRow({
                db,
                conversationSlugId: request.conversationSlugId,
            });
            if (row === undefined) {
                return {
                    success: false,
                    reason: "conversation_not_found",
                };
            }
            const hasHistory = await hasVisibleHistory({
                db,
                organizationIds,
                context: {
                    kind: "conversation",
                    conversationSlugId: request.conversationSlugId,
                },
            });
            if (!row.feature_available && !hasHistory) {
                return {
                    success: false,
                    reason: "feature_not_available",
                };
            }
            const hasParticipantContactEmail =
                normalizeContactEmail(row.contact_email) !== undefined;
            const configured = row.override_enabled ?? row.default_enabled;
            const canOfferUpdates = configured && hasParticipantContactEmail;
            const [canAccessWorkspace, primaryEmail, preferenceState] =
                await Promise.all([
                    hasAvailableEmailUpdateScope({
                        db,
                        organizationIds,
                        projectId: row.project_id,
                    }),
                    getPrimaryEmail({ db, userId }),
                    loadConversationPreferenceState({
                        db,
                        userId,
                        projectId: configured ? row.project_id : undefined,
                        conversationId: row.conversation_id,
                    }),
                ]);
            const applicablePreference =
                resolveConversationEmailPreferenceChoice({
                    projectEnabled: preferenceState.projectEnabled,
                    conversationEnabled: preferenceState.conversationEnabled,
                    scopeKind: "project",
                });
            const state =
                applicablePreference === undefined
                    ? "undisclosed"
                    : applicablePreference
                      ? "enabled"
                      : "disabled";
            const availability = resolveConversationEmailSendingAvailability({
                operationallyEnabled: sendingEnabled,
                featureAvailable: row.feature_available,
                safetyBlocked: row.safety_blocked,
                configuredEnabled: configured,
                hasParticipantContactEmail,
            });
            return {
                success: true,
                authoringAction: resolveConversationEmailUpdateAuthoringAction({
                    canAccessWorkspace,
                    hasConfiguredConversation: canOfferUpdates,
                    hasHistory,
                }),
                participantPreference:
                    !shouldExposeConversationEmailUpdateParticipantPreference({
                        featureAvailable: row.feature_available,
                        hasPrimaryEmail: primaryEmail !== undefined,
                        configuredEnabled: canOfferUpdates,
                        safetyBlocked: row.safety_blocked,
                    })
                        ? undefined
                        : {
                              state,
                              resolvedEnabled:
                                  resolveConversationEmailPreference({
                                      ...preferenceState,
                                      scopeKind: "project",
                                  }),
                              onboardingAction:
                                  resolveConversationEmailOnboardingAction({
                                      preferenceState: state,
                                      availability,
                                      projectSlug: row.project_slug,
                                      conversationSlugId:
                                          row.conversation_slug_id,
                                  }),
                          },
            };
        },

        getProjectSummary: async ({ userId, organizationIds, request }) => {
            const configuration = await getProjectConfigurationRow({
                db,
                projectSlug: request.projectSlug,
            });
            if (configuration?.auto_provisioned_for_organization_id !== null) {
                return { success: false, reason: "project_not_found" };
            }

            const [
                access,
                hasHistory,
                primaryEmail,
                globalPaused,
                projectPreference,
            ] = await Promise.all([
                // A summary needs existence and configuration, not every
                // activity title, contact, and per-activity safety projection.
                db
                    .select({
                        configured:
                            sql<boolean>`bool_or(coalesce(${conversationTable.conversationEmailUpdateEnabledOverride}, ${projectTable.conversationEmailUpdateDefaultEnabled}))`.mapWith(
                                Boolean,
                            ),
                    })
                    .from(projectTable)
                    .innerJoin(
                        conversationTable,
                        eq(conversationTable.projectId, projectTable.id),
                    )
                    .where(
                        and(
                            eq(projectTable.id, configuration.project_id),
                            publishedSource,
                            historyProjectVisibilityPredicate({
                                db,
                                organizationIds,
                            }),
                        ),
                    )
                    .groupBy(projectTable.id),
                hasVisibleHistory({
                    db,
                    organizationIds,
                    context: {
                        kind: "project",
                        projectSlug: request.projectSlug,
                    },
                }),
                getPrimaryEmail({ db, userId }),
                isEmailGloballyPaused({ db, userId }),
                readProjectEmailPreference({
                    db,
                    userId,
                    projectId: configuration.project_id,
                }),
            ]);
            const canAccessWorkspace = access.length > 0;
            if (
                configuration.directory_visibility === "unlisted" &&
                !canAccessWorkspace &&
                !hasHistory
            ) {
                return { success: false, reason: "project_not_found" };
            }
            const hasConfiguredConversation =
                normalizeContactEmail(configuration.contact_email) !==
                    undefined && access.at(0)?.configured === true;
            if (!configuration.feature_available && !hasHistory) {
                return {
                    success: false,
                    reason: "feature_not_available",
                };
            }

            const state =
                projectPreference === undefined
                    ? "undisclosed"
                    : projectPreference
                      ? "enabled"
                      : "disabled";
            return {
                success: true,
                authoringAction: resolveConversationEmailUpdateAuthoringAction({
                    canAccessWorkspace,
                    hasConfiguredConversation,
                    hasHistory,
                }),
                participantPreference:
                    !shouldExposeConversationEmailUpdateParticipantPreference({
                        featureAvailable: configuration.feature_available,
                        hasPrimaryEmail: primaryEmail !== undefined,
                        configuredEnabled: hasConfiguredConversation,
                        safetyBlocked: configuration.safety_blocked,
                    })
                        ? undefined
                        : {
                              state,
                              resolvedEnabled:
                                  resolveConversationEmailPreference({
                                      globalPaused,
                                      projectEnabled: projectPreference,
                                      conversationEnabled: undefined,
                                      scopeKind: "project",
                                  }),
                          },
            };
        },
    };
    return {
        ...service,
        prepareDraft: async (params) => {
            const result = await service.prepareManagementDraft(params);
            if (!result.success) return result;
            const { updateSlugId: _updateSlugId, ...review } = result.review;
            return { success: true, review };
        },
    };
}

export async function readEmailConsent({
    database,
    userId,
    conversationSlugId,
    sendingEnabled,
}: Parameters<ConversationEmailUpdateService["getParticipationConsent"]>[0] & {
    sendingEnabled: boolean;
}): ReturnType<ConversationEmailUpdateService["getParticipationConsent"]> {
    if (!sendingEnabled) return undefined;
    const row = await getConversationConfigurationRow({
        db: database,
        conversationSlugId,
    });
    if (row === undefined) return undefined;
    const availability = resolveConversationEmailSendingAvailability({
        operationallyEnabled: sendingEnabled,
        featureAvailable: row.feature_available,
        safetyBlocked: row.safety_blocked,
        configuredEnabled: row.override_enabled ?? row.default_enabled,
        hasParticipantContactEmail:
            normalizeContactEmail(row.contact_email) !== undefined,
    });
    if (!availability.available) return undefined;
    // Consent needs only the existence of a verified primary email and
    // the applicable choices, not addresses, history, or authoring rights.
    const preferences = await database
        .select({
            projectEnabled:
                conversationEmailUpdateUserProjectPreferenceTable.enabled,
        })
        .from(emailTable)
        .innerJoin(
            userTable,
            and(
                eq(userTable.id, emailTable.userId),
                eq(userTable.isDeleted, false),
            ),
        )
        .leftJoin(
            conversationEmailUpdateUserProjectPreferenceTable,
            and(
                eq(
                    conversationEmailUpdateUserProjectPreferenceTable.userId,
                    emailTable.userId,
                ),
                eq(
                    conversationEmailUpdateUserProjectPreferenceTable.projectId,
                    row.project_id,
                ),
            ),
        )
        .where(
            and(
                eq(emailTable.userId, userId),
                eq(emailTable.type, "primary"),
                eq(emailTable.isDeleted, false),
            ),
        )
        .limit(1);
    const preference = preferences.at(0);
    if (preference === undefined) return undefined;
    const enabled = preference.projectEnabled ?? undefined;
    const state =
        enabled === undefined
            ? "undisclosed"
            : enabled
              ? "enabled"
              : "disabled";
    const action = resolveConversationEmailOnboardingAction({
        preferenceState: state,
        availability,
        projectSlug: row.project_slug,
        conversationSlugId: row.conversation_slug_id,
    });
    return { scope: NEW_EMAIL_UPDATE_PREFERENCE_SCOPE, state, action };
}
