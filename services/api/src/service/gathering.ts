import {
    latestSiteDecision,
    reportedCondition,
    reportedCount,
    recordLocalAction,
} from "./abuseReport/facilitatorReview.js";
import { httpErrors } from "@fastify/sensible";
import { notifyContributionDecision } from "./contributionDecision.js";
import {
    matchesModerationText,
    publishedTotals,
    searchPageIds,
    type PublishedCounts,
} from "./moderationSearch.js";
import {
    and,
    count,
    exists,
    desc,
    eq,
    inArray,
    isNotNull,
    isNull,
    lt,
    ne,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationContentTable,
    conversationTable,
    userTable,
    gatheringConfigTable,
    gatheringAnswerTable,
    gatheringResponseTable,
    gatheringResponseSubmissionTable,
    gatheringResponseContentTable,
    gatheringModerationTable,
} from "@/shared-backend/schema.js";
import type { Dto } from "@/shared/types/dto.js";
import { parseGatheringAnswers } from "@/shared/gathering.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import {
    checkConversationParticipation,
    checkConversationParticipationWithDeviceStatus,
} from "./participationGate.js";
import { useCommonPost } from "./common.js";
import { fetchCurrentConversationTypeSettings } from "./conversationTypeConfig.js";
import { requireUsableActivity } from "./participationRequirements.js";
import {
    queueConversationSettingsUpdatedEvent,
    queueResultsChangeEvent,
} from "./realtimeEventOutbox.js";
import {
    gatheringOwnResponseCondition,
    gatheringResponseEligibility,
    selectedForAmendment,
} from "./gatheringEligibility.js";
import {
    insertGatheringResponse,
    readGatheringAnswersByContentId,
    saveGatheringVersion,
} from "./gatheringPersistence.js";
import {
    lockGatheringIdentity,
    lockGatheringConversation,
    getGatheringPermissions,
    readGatheringCollection,
    readGatheringFormat,
    loadGatheringContext,
    gatheringPublicCollectionRestriction,
    gatheringListCondition,
    gatheringResponseVisibilityCondition,
} from "./gatheringAccess.js";
import { buildGatheringDisplayContent } from "./gatheringTranslationDisplay.js";
import { createEagerGatheringTranslationWork } from "./gatheringTranslationScheduling.js";
import {
    originalContentDisplayRequest,
    type ContentDisplayRequest,
} from "./displayContent.js";
import { resolveConversationTranslationDisplayPreferences } from "./conversationTranslationDisplay.js";
import { loadSurveyDefinitions } from "./participantProjectSurvey.js";
import { gatheringSourceVisibility } from "./communityResultsVisibility.js";
import { GATHERING_RESPONSE_PAGE_SIZE } from "@/shared/gatheringLimits.js";
import { publicGatheringPageVersion } from "./gatheringWindow.js";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";
import { requireImmediateContributionPublication } from "./preModerationPolicy.js";

type Response = typeof gatheringResponseTable.$inferSelect;
type Answers = z.infer<typeof Dto.gatheringResponse>["answers"];
interface Context {
    db: PostgresJsDatabase;
    didWrite: string | undefined;
    displayPreferences?: ContentDisplayRequest;
}

async function displayResponse({
    tx,
    response,
    userId,
    contentId,
    conversationSlugId,
    displayPreferences = originalContentDisplayRequest,
    permitsTranslation = false,
}: {
    tx: PostgresTransaction;
    response: Response;
    userId: string | undefined;
    contentId: number;
    conversationSlugId: string;
    displayPreferences?: ContentDisplayRequest;
    permitsTranslation?: boolean;
}): Promise<z.infer<typeof Dto.gatheringResponse>> {
    const displayed = (
        await displayResponses({
            tx,
            userId,
            versions: [{ response, contentId }],
            conversationSlugId,
            displayPreferences,
            permitsTranslation,
        })
    ).at(0);
    if (displayed === undefined)
        throw httpErrors.notFound("Response not found");
    return displayed;
}

async function displayResponses(
    params: Parameters<typeof readResponsePage>[0],
) {
    return (await readResponsePage(params)).responses;
}

async function readResponsePage({
    tx,
    versions,
    userId,
    conversationSlugId,
    displayPreferences = originalContentDisplayRequest,
    permitsTranslation = false,
    publicCount,
}: {
    tx: PostgresTransaction;
    versions: { response: Response; contentId: number }[];
    publicCount?: number;
    userId: string | undefined;
    conversationSlugId: string;
    displayPreferences?: ContentDisplayRequest;
    permitsTranslation?: boolean;
}): Promise<
    Pick<z.infer<typeof Dto.gatheringListResponse>, "responses" | "pageVersion">
> {
    if (versions.length === 0) return { responses: [] };
    const contentIds = [
        ...new Set(
            versions.flatMap(({ response, contentId }) =>
                response.baselineContentId === null
                    ? [contentId]
                    : [contentId, response.baselineContentId],
            ),
        ),
    ];
    const contents = await tx
        .select()
        .from(gatheringResponseContentTable)
        .where(inArray(gatheringResponseContentTable.id, contentIds));
    const contentsById = new Map(
        contents.map((content) => [content.id, content]),
    );
    const answersByContent = await readGatheringAnswersByContentId({
        tx,
        contentIds,
    });
    const authorIds = [
        ...new Set(
            versions.flatMap(({ response }) =>
                response.authorId === null ? [] : [response.authorId],
            ),
        ),
    ];
    const authors =
        authorIds.length === 0
            ? []
            : await tx
                  .select({ id: userTable.id, username: userTable.username })
                  .from(userTable)
                  .where(
                      and(
                          inArray(userTable.id, authorIds),
                          eq(userTable.isDeleted, false),
                      ),
                  );
    const authorsById = new Map(
        authors.map((author) => [author.id, author.username]),
    );
    const responsesById = new Map(
        versions.map(({ response }) => [response.id, response]),
    );
    const preferences = await resolveConversationTranslationDisplayPreferences({
        tx,
        conversationSlugId,
        request: permitsTranslation
            ? displayPreferences
            : originalContentDisplayRequest,
    });
    const display = await buildGatheringDisplayContent({
        tx,
        preferences,
        responses: contents.map((content) => {
            const answers = answersByContent.get(content.id);
            if (answers === undefined || answers.length === 0)
                throw httpErrors.serviceUnavailable(
                    "Gathering content unavailable",
                );
            const response = responsesById.get(content.responseId);
            return {
                contentId: content.id,
                sourceVersion: content.publicId,
                answers,
                permitsTranslation:
                    permitsTranslation &&
                    response !== undefined &&
                    response.moderation !== "hide",
            };
        }),
    });
    const responses = versions.map(({ response, contentId }) => {
        const content = contentsById.get(contentId);
        if (content?.responseId !== response.id)
            throw httpErrors.notFound("Response not found");
        const displayContent = display.responses.get(contentId)?.display;
        if (displayContent === undefined)
            throw httpErrors.notFound("Response not found");
        const baseline =
            response.baselineContentId === null
                ? undefined
                : contentsById.get(response.baselineContentId);
        const baselineDisplayContent =
            baseline === undefined
                ? undefined
                : display.responses.get(baseline.id)?.display;
        return {
            responseSlugId: response.slugId,
            sourceVersion: content.publicId,
            isSeed: response.isSeed,
            isOwn: !response.isSeed && response.authorId === userId,
            authorUsername:
                response.authorId === null
                    ? undefined
                    : authorsById.get(response.authorId),
            moderation: response.moderation ?? undefined,
            answers: answersByContent.get(contentId) ?? [],
            displayContent,
            savedAt: content.createdAt,
            baseline:
                baseline === undefined || baselineDisplayContent === undefined
                    ? undefined
                    : {
                          sourceVersion: baseline.publicId,
                          answers: answersByContent.get(baseline.id) ?? [],
                          displayContent: baselineDisplayContent,
                      },
        };
    });
    if (publicCount === undefined) return { responses };
    return {
        responses,
        pageVersion: publicGatheringPageVersion({
            rows: versions.map(({ response }, index) => ({
                ...response,
                authorUsername: responses[index].authorUsername ?? null,
            })),
            accessibleCount: publicCount,
            preferences,
            translations: display.translations,
        }),
    };
}

export async function loadGathering(
    scope: Context & { conversationSlugId: string },
) {
    return await readGatheringFormatReport(scope);
}

export async function loadPublicGatheringReport(
    scope: Omit<Context, "didWrite"> & { conversationSlugId: string },
): Promise<z.infer<typeof Dto.publicGatheringReport>> {
    return await readGatheringFormatReport({
        ...scope,
        didWrite: undefined,
        report: true,
    });
}

async function readGatheringFormatReport(
    scope: Context & { conversationSlugId: string; report: true },
): Promise<z.infer<typeof Dto.publicGatheringReport>>;
async function readGatheringFormatReport(
    scope: Context & { conversationSlugId: string },
): Promise<z.infer<typeof Dto.gatheringLoadResponse>>;
async function readGatheringFormatReport({
    db,
    didWrite,
    conversationSlugId,
    displayPreferences = originalContentDisplayRequest,
    report = false,
}: Context & {
    conversationSlugId: string;
    report?: boolean;
}): Promise<
    | z.infer<typeof Dto.gatheringLoadResponse>
    | z.infer<typeof Dto.publicGatheringReport>
> {
    return await readGatheringCollection({
        db,
        didWrite,
        conversationSlugId,
        read: async ({ tx, conversation }) => {
            const responseFormat = await readGatheringFormat({
                tx,
                configId: conversation.config.id,
            });
            const display = await buildGatheringDisplayContent({
                tx,
                fields: responseFormat,
                preferences:
                    await resolveConversationTranslationDisplayPreferences({
                        tx,
                        conversationSlugId,
                        request: displayPreferences,
                    }),
            });
            const collectionRestriction =
                gatheringPublicCollectionRestriction(conversation);
            const format = {
                gatheringMode: conversation.config.gatheringMode,
                allowNewResponses: conversation.config.allowNewResponses,
                responseVisibility:
                    collectionRestriction === undefined
                        ? "everyone"
                        : "facilitators",
                responseFormat,
                fieldDisplayContent: responseFormat.map(({ fieldId }) => {
                    const displayContent = display.fields.get(fieldId)?.display;
                    if (displayContent === undefined)
                        throw httpErrors.notFound("Field not found");
                    return { fieldId, displayContent };
                }),
                isClosed: conversation.isClosed,
            } satisfies z.infer<typeof Dto.gatheringLoadResponse>;
            if (!report) return format;
            // Eligible non-seeds have an author; the schema requires seeds to
            // have none. Count both populations in one pass.
            const totals = (
                await tx
                    .select({
                        responseCount: count(),
                        participantCount: count(
                            gatheringResponseTable.authorId,
                        ),
                    })
                    .from(gatheringResponseTable)
                    .where(
                        and(
                            eq(
                                gatheringResponseTable.configId,
                                conversation.config.id,
                            ),
                            eq(
                                gatheringResponseTable.conversationId,
                                conversation.id,
                            ),
                            gatheringResponseEligibility(tx),
                            isNull(gatheringResponseTable.moderation),
                        ),
                    )
            ).at(0);
            if (totals === undefined)
                throw httpErrors.internalServerError(
                    "Gathering counts unavailable",
                );
            const survey = await loadSurveyDefinitions({
                db: tx,
                conversationId: conversation.id,
            });
            return {
                ...format,
                ...totals,
                collectionRestriction,
                hasConfiguredSurvey:
                    (survey.project?.definition?.questions.length ?? 0) > 0 ||
                    survey.activity?.deletedAt === null,
            };
        },
    });
}

type GatheringVisibilityChange = Pick<
    z.infer<typeof Dto.saveGatheringResultsVisibilityRequest>,
    "expected" | "visibility"
>;

export async function queuePublicGatheringResponseChange({
    tx,
    conversation,
}: {
    tx: PostgresTransaction;
    conversation: Awaited<ReturnType<typeof lockGatheringConversation>>;
}) {
    // The stream is anonymous; timing alone would disclose private activity.
    if (
        !conversation.isIndexed ||
        gatheringPublicCollectionRestriction(conversation) !== undefined
    )
        return;
    await queueResultsChangeEvent({
        db: tx,
        conversationSlugId: conversation.slugId,
        eventType: "gathering_responses_updated",
    });
}

export async function manageGatheringResultsVisibility({
    db,
    userId,
    conversationSlugId,
    change,
}: {
    db: PostgresJsDatabase;
    userId: string;
    conversationSlugId: string;
    change?: GatheringVisibilityChange;
}): Promise<z.infer<typeof Dto.gatheringResultsVisibilityResponse>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        await requireConversationCapabilityBySlug({
            db: tx,
            conversationSlugId,
            userId,
            capability: "conversation_edit",
        });
        const gathering = await lockGatheringConversation({
            tx,
            conversationSlugId,
            accessMode: change === undefined ? "read" : "write",
        });
        if (gathering.config.gatheringMode === "amend") {
            if (change !== undefined)
                throw httpErrors.conflict(
                    "Linked Gathering visibility uses its source settings",
                );
            return { kind: "linked" };
        }
        const visibility =
            gathering.communityResultsVisibility ??
            (gathering.config.responseVisibility === "everyone"
                ? "everyone"
                : "facilitators_only");
        if (change === undefined) return { kind: "standalone", visibility };
        if (await useCommonPost().isConversationIdLocked({ db: tx, conversationId: gathering.id }))
            throw httpErrors.forbidden();
        await requireConversationCapabilityBySlug({
            db: tx,
            conversationSlugId,
            userId,
            capability: "conversation_edit",
        });
        if (change.expected !== visibility)
            throw httpErrors.conflict("Response visibility was changed");
        await tx
            .update(conversationTable)
            .set({ communityResultsVisibility: change.visibility })
            .where(eq(conversationTable.id, gathering.id));
        await tx
            .update(gatheringConfigTable)
            .set({
                responseVisibility: gatheringSourceVisibility(
                    change.visibility,
                ),
            })
            .where(eq(gatheringConfigTable.id, gathering.config.id));
        if (visibility !== change.visibility && gathering.isIndexed)
            await queueResultsChangeEvent({
                db: tx,
                conversationSlugId,
                eventType: "conversation_results_visibility_updated",
            });
        return { kind: "standalone", visibility: change.visibility };
    });
}

export async function listGatheringResponses({
    db,
    didWrite,
    request,
    displayPreferences,
}: Context & {
    request: z.infer<typeof Dto.gatheringListRequest>;
}): Promise<z.infer<typeof Dto.gatheringListResponse>> {
    return await readGatheringCollection({
        db,
        // A signed public read personalizes language only. A visibility change
        // between pages must not switch the collection to private or own rows.
        didWrite: request.view === "public" ? undefined : didWrite,
        conversationSlugId: request.conversationSlugId,
        read: async ({ tx, conversation, userId }) => {
            const conditions = await gatheringListCondition({
                tx,
                conversation,
                userId,
                view: request.view,
            });
            if (!conditions)
                return {
                    responses: [],
                    accessibleCount: 0,
                    participantResponseCount: 0,
                };
            const rows = await tx
                .select()
                .from(gatheringResponseTable)
                .where(
                    and(
                        conditions,
                        request.beforeResponseId === undefined
                            ? undefined
                            : lt(
                                  gatheringResponseTable.id,
                                  request.beforeResponseId,
                              ),
                    ),
                )
                .orderBy(desc(gatheringResponseTable.id))
                .limit(request.limit + 1);
            // Only a complete first page proves totals for the whole authorized
            // view. Later pages (even empty ones) still need the full count.
            const counts =
                request.beforeResponseId === undefined &&
                rows.length <= request.limit
                    ? {
                          accessibleCount: rows.length,
                          participantResponseCount: rows.filter(
                              (row) => row.authorId !== null,
                          ).length,
                      }
                    : (
                          await tx
                              .select({
                                  accessibleCount: count(),
                                  participantResponseCount: count(
                                      gatheringResponseTable.authorId,
                                  ),
                              })
                              .from(gatheringResponseTable)
                              .where(conditions)
                      ).at(0);
            if (!counts)
                throw httpErrors.internalServerError(
                    "Gathering counts unavailable",
                );
            const page = rows.slice(0, request.limit);
            const displayed = await readResponsePage({
                tx,
                publicCount:
                    request.view === "public" &&
                    request.limit === GATHERING_RESPONSE_PAGE_SIZE &&
                    counts.accessibleCount > GATHERING_RESPONSE_PAGE_SIZE
                        ? counts.accessibleCount
                        : undefined,
                conversationSlugId: request.conversationSlugId,
                userId,
                displayPreferences,
                permitsTranslation:
                    conversation.config.responseVisibility === "everyone",
                versions: page.flatMap((response) =>
                    response.currentContentId === null
                        ? []
                        : [{ response, contentId: response.currentContentId }],
                ),
            });
            return {
                ...displayed,
                ...counts,
                nextCursor:
                    rows.length > request.limit ? page.at(-1)?.id : undefined,
            };
        },
    });
}

type ManagementView = z.infer<
    typeof Dto.managedGatheringResponsesRequest
>["view"];

export async function readParticipantGathering({
    db,
    userId,
    request: { conversationSlugId, outcome },
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.participantGatheringRead>;
}): Promise<z.infer<typeof Dto.participantGatheringState>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const conversation = await lockGatheringConversation({
            tx,
            conversationSlugId,
            accessMode: "read",
        });
        const root = gatheringResponseTable;
        const content = gatheringResponseContentTable;
        const own = and(
            eq(root.conversationId, conversation.id),
            gatheringOwnResponseCondition(userId),
        );
        const response = (
            await tx
                .select()
                .from(root)
                .where(and(own, isNull(root.deletedAt)))
        ).at(0);
        const receipt =
            outcome &&
            (await tx
                .select({ id: root.id })
                .from(root)
                .leftJoin(content, eq(content.responseId, root.id))
                .where(
                    and(
                        own,
                        isNull(root.accountHiddenAt),
                        outcome.kind === "save"
                            ? eq(content.publicId, outcome.newSourceVersion)
                            : and(
                                  eq(root.slugId, outcome.responseSlugId),
                                  isNotNull(root.deletedAt),
                              ),
                    ),
                )
                .limit(1));
        return {
            confirmed: receipt?.length === 1,
            canStart:
                !response &&
                (conversation.config.allowNewResponses ||
                    (await selectedForAmendment({
                        tx,
                        conversationId: conversation.id,
                        userId,
                    }))),
            response:
                response?.currentContentId != null &&
                !response.accountHiddenAt &&
                response.moderation !== "hide"
                    ? await displayResponse({
                          tx,
                          userId,
                          conversationSlugId,
                          response,
                          contentId: response.currentContentId,
                      })
                    : undefined,
        };
    });
}

export async function readOwnGatheringResponse({
    db,
    userId,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    conversationSlugId: string;
}): Promise<z.infer<typeof Dto.ownGatheringResponse>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const conversation = await lockGatheringConversation({
            tx,
            conversationSlugId,
            accessMode: "read",
        });
        const access = await getGatheringPermissions({
            tx,
            userId,
            projectId: conversation.projectId,
            projectOnly: true,
        });
        const response = (
            await tx
                .select()
                .from(gatheringResponseTable)
                .where(
                    and(
                        gatheringResponseVisibilityCondition({
                            tx,
                            conversation,
                            userId,
                            access,
                        }),
                        gatheringOwnResponseCondition(userId),
                    ),
                )
                .limit(1)
        ).at(0);
        if (response?.currentContentId == null) return { kind: "empty" };
        return {
            kind: "response",
            response: await displayResponse({
                tx,
                userId,
                conversationSlugId,
                response,
                contentId: response.currentContentId,
            }),
        };
    });
}

async function findManagedGatheringSeed({
    tx,
    conversationId,
    responseSlugId,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    responseSlugId: string;
}) {
    return (
        await tx
            .select()
            .from(gatheringResponseTable)
            .where(
                and(
                    eq(gatheringResponseTable.conversationId, conversationId),
                    eq(gatheringResponseTable.slugId, responseSlugId),
                    eq(gatheringResponseTable.isSeed, true),
                ),
            )
    ).at(0);
}

export async function readManagedGatheringSeed({
    db,
    userId,
    request,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.gatheringReadRequest>;
}): Promise<z.infer<typeof Dto.managedGatheringSeed>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const { conversation } = await loadManagedGathering({
            tx,
            userId,
            ...request,
            view: "seeds",
            accessMode: "read",
        });
        const seed = await findManagedGatheringSeed({
            tx,
            conversationId: conversation.id,
            responseSlugId: request.responseSlugId,
        });
        if (seed?.deletedAt)
            return { kind: "removed", responseSlugId: seed.slugId };
        if (
            seed?.currentContentId == null ||
            seed.accountHiddenAt !== null ||
            seed.moderation !== null
        )
            return { kind: "missing" };
        return {
            kind: "seed",
            response: await displayResponse({
                tx,
                conversationSlugId: request.conversationSlugId,
                response: seed,
                userId,
                contentId: seed.currentContentId,
            }),
        };
    });
}

export async function saveManagedGatheringSeed({
    db,
    userId,
    request,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.saveManagedGatheringSeed>;
}): Promise<z.infer<typeof Dto.managedGatheringSeed>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const result = await applyManagedGatheringSeed({ tx, userId, request, standalone: true });
        if (result.kind === "removed") return result;
        const { response } = result;
        return {
            kind: "seed",
            response: await displayResponse({
                tx,
                conversationSlugId: request.conversationSlugId,
                response,
                userId,
                contentId: response.currentContentId,
            }),
        };
    });
}

export async function applyManagedGatheringSeed({
    tx,
    userId,
    request,
    standalone = false,
}: {
    standalone?: boolean;
    tx: PostgresTransaction;
    userId: string;
    request: z.infer<typeof Dto.saveManagedGatheringSeed>;
}) {
    const { conversation } = await loadManagedGathering({
        tx,
        userId,
        ...request,
        view: "seeds",
        accessMode: "write",
    });
    const change = request.change;
    const seed = await findManagedGatheringSeed({
        tx,
        conversationId: conversation.id,
        responseSlugId: request.responseSlugId,
    });
    if (
        (change.action !== "remove" && conversation.isClosed) ||
            (await useCommonPost().isConversationIdLocked({
                db: tx,
                conversationId: conversation.id,
            }))
    )
        throw httpErrors.forbidden("Gathering is closed or locked");
    const now = new Date();
    if (change.action !== "add") {
        if (
            seed?.currentContentId == null ||
            seed.deletedAt !== null ||
            seed.accountHiddenAt !== null ||
            seed.moderation !== null
        )
            throw httpErrors.notFound("Seed not found");
        const version = (
            await tx
                .select({
                    sourceVersion: gatheringResponseContentTable.publicId,
                })
                .from(gatheringResponseContentTable)
                .where(
                    eq(gatheringResponseContentTable.id, seed.currentContentId),
                )
        ).at(0);
        if (version?.sourceVersion !== change.expectedSourceVersion)
            throw httpErrors.conflict("Response changed");
        if (change.action === "remove") {
            await tx
                .update(gatheringResponseTable)
                .set({ deletedAt: now, currentContentId: null })
                .where(eq(gatheringResponseTable.id, seed.id));
            await queuePublicGatheringResponseChange({ tx, conversation });
            if (standalone && !conversation.isClosed)
                await requireUsableActivity({ tx, conversationId: conversation.id });
            return { kind: "removed", responseSlugId: seed.slugId } as const;
        }
    } else if (seed) {
        throw httpErrors.conflict("Response already exists");
    }
    const format = await readGatheringFormat({
        tx,
        configId: conversation.config.id,
    });
    let answers: Answers;
    try {
        answers = parseGatheringAnswers({
            format,
            answers: change.answers,
        });
    } catch {
        throw httpErrors.badRequest("Invalid Gathering answers");
    }
    const response = seed
        ? {
              ...seed,
              currentContentId: (
                  await saveGatheringVersion({
                      tx,
                      response: seed,
                      answers,
                  })
              ).id,
          }
        : (
              await insertGatheringResponse({
                  tx,
                  conversationId: conversation.id,
                  configId: conversation.config.id,
                  owner: { isSeed: true, authorId: null },
                  answers,
                  slugId: request.responseSlugId,
              })
          ).response;
    await tx
        .update(conversationTable)
        .set({ lastReactedAt: now })
        .where(eq(conversationTable.id, conversation.id));
    const workIds = await createEagerGatheringTranslationWork({
        tx,
        conversationSlugId: request.conversationSlugId,
        now,
        scope: { kind: "response", contentId: response.currentContentId },
    });
    await queuePublicGatheringResponseChange({ tx, conversation });
    return { kind: "seed", response, workIds } as const;
}

async function loadManagedGathering({
    tx,
    userId,
    conversationSlugId,
    view,
    accessMode,
}: {
    tx: PostgresTransaction;
    userId: string;
    conversationSlugId: string;
    view: ManagementView;
    accessMode: "read" | "write" | "snapshot";
}) {
    const conversation = await lockGatheringConversation({
        tx,
        conversationSlugId,
        accessMode,
    });
    const access = await getGatheringPermissions({
        tx,
        userId,
        projectId: conversation.projectId,
        projectOnly: true,
    });
    const moderating =
        view === "moderation" || view === "moderated" || view === "all";
    if (!(moderating ? access.canModerate : access.canEdit))
        throw httpErrors.notFound("Gathering not found");
    const visible = gatheringResponseVisibilityCondition({
        tx,
        conversation,
        userId,
        access,
        moderating,
    });
    return {
        conversation,
        visible,
        condition: and(
            visible,
            view === "analysis" || accessMode === "snapshot"
                ? undefined
                : eq(gatheringResponseTable.isSeed, view === "seeds"),
            view === "all"
                ? undefined
                : view === "moderated"
                  ? isNotNull(gatheringResponseTable.moderation)
                  : isNull(gatheringResponseTable.moderation),
        ),
    };
}

export async function listManagedGatheringResponses({
    db,
    userId,
    request,
    displayPreferences,
    pageSize = 30,
    metadataOnly = false,
    reportedOnly = false,
    snapshot = false,
    onCounts,
    search,
}: {
    pageSize?: number;
    metadataOnly?: boolean;
    reportedOnly?: boolean;
    snapshot?: boolean;
    onCounts?: PublishedCounts;
    search?: string;
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.managedGatheringResponsesRequest>;
    displayPreferences?: ContentDisplayRequest;
}): Promise<z.infer<typeof Dto.managedGatheringResponses>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const { conversation, condition, visible } = await loadManagedGathering(
            {
                tx,
                userId,
                ...request,
                accessMode: snapshot ? "snapshot" : "read",
            },
        );
        const cursor =
            request.beforeResponseSlugId === undefined
                ? undefined
                : (
                      await tx
                          .select({ id: gatheringResponseTable.id })
                          .from(gatheringResponseTable)
                          .where(
                              and(
                                  eq(
                                      gatheringResponseTable.configId,
                                      conversation.config.id,
                                  ),
                                  eq(
                                      gatheringResponseTable.slugId,
                                      request.beforeResponseSlugId,
                                  ),
                              ),
                          )
                  ).at(0);
        if (request.beforeResponseSlugId !== undefined && !cursor)
            throw httpErrors.notFound("Response not found");
        const title = (
            await tx
                .select({ title: conversationContentTable.title })
                .from(conversationContentTable)
                .where(
                    eq(
                        conversationContentTable.id,
                        conversation.currentContentId,
                    ),
                )
        ).at(0);
        if (!title) throw httpErrors.notFound("Gathering not found");
        const matches = search
            ? exists(
                  tx
                      .select({ id: gatheringAnswerTable.contentId })
                      .from(gatheringAnswerTable)
                      .where(
                          and(
                              eq(
                                  gatheringAnswerTable.contentId,
                                  gatheringResponseTable.currentContentId,
                              ),
                              matchesModerationText({
                                  search,
                                  text: gatheringAnswerTable.value,
                              }),
                          ),
                      ),
              )
            : undefined;
        let matchedIds: number[] | undefined;
        let totals: ReturnType<typeof publishedTotals> | undefined;
        if (onCounts) {
            const collect = search && !metadataOnly && !cursor && !reportedOnly;
            const groups = await tx
                .select({
                    ...(collect
                        ? {
                              ids: searchPageIds({
                                  id: gatheringResponseTable.id,
                                  order: desc(gatheringResponseTable.id),
                                  pageSize,
                              }),
                          }
                        : {}),
                    decision: gatheringResponseTable.moderation,
                    reported: reportedCount({
                        tx,
                        table: gatheringResponseTable,
                    }),
                    total: count(),
                })
                .from(gatheringResponseTable)
                .where(
                    and(
                        visible,
                        snapshot
                            ? undefined
                            : eq(gatheringResponseTable.isSeed, false),
                        matches,
                    ),
                )
                .groupBy(gatheringResponseTable.moderation);
            totals = publishedTotals(groups);
            onCounts(totals);
            if (collect)
                matchedIds = groups.flatMap((group) => group.ids ?? []);
        }
        const counts = snapshot
            ? undefined
            : (
                  await tx
                      .select({
                          responseCount: count(),
                          participantCount:
                              sql<number>`count(*) filter (where ${eq(gatheringResponseTable.isSeed, false)})`.mapWith(
                                  Number,
                              ),
                      })
                      .from(gatheringResponseTable)
                      .where(condition)
              ).at(0);
        const rows = await tx
            .select()
            .from(gatheringResponseTable)
            .where(
                and(
                    condition,
                    reportedOnly
                        ? reportedCondition({
                              tx,
                              table: gatheringResponseTable,
                          })
                        : undefined,
                    matchedIds
                        ? inArray(gatheringResponseTable.id, matchedIds)
                        : matches,
                    cursor && lt(gatheringResponseTable.id, cursor.id),
                ),
            )
            .orderBy(desc(gatheringResponseTable.id))
            .limit(metadataOnly ? 0 : pageSize + 1);
        const page = rows.slice(0, pageSize);
        const survey =
            request.view === "analysis"
                ? await loadSurveyDefinitions({
                      db: tx,
                      conversationId: conversation.id,
                  })
                : undefined;
        return {
            conversationTitle: title.title,
            responseFormat: await readGatheringFormat({
                tx,
                configId: conversation.config.id,
            }),
            responseVisibility: conversation.config.responseVisibility,
            allowNewResponses: conversation.config.allowNewResponses,
            isClosed: conversation.isClosed,
            hasConfiguredSurvey:
                (survey?.project?.definition?.questions.length ?? 0) > 0 ||
                survey?.activity?.deletedAt === null,
            responseCount:
                counts?.responseCount ??
                (totals ? totals.visible + totals.moderated : 0),
            participantCount:
                counts?.participantCount ??
                (totals ? totals.visible + totals.moderated : 0),
            responses: await displayResponses({
                tx,
                conversationSlugId: request.conversationSlugId,
                userId,
                displayPreferences,
                permitsTranslation:
                    request.view === "analysis" &&
                    conversation.config.responseVisibility === "everyone",
                versions: page.flatMap((response) =>
                    response.currentContentId === null
                        ? []
                        : [{ response, contentId: response.currentContentId }],
                ),
            }),
            nextCursor:
                rows.length > pageSize
                    ? (page.at(-1) ?? rows[0]).slugId
                    : undefined,
        };
    });
}

async function readAccessibleResponse({
    tx,
    ctx,
    responseSlugId,
}: {
    tx: PostgresTransaction;
    ctx: Awaited<ReturnType<typeof loadGatheringContext>>;
    responseSlugId: string;
}) {
    const response = (
        await tx
            .select()
            .from(gatheringResponseTable)
            .where(
                and(
                    gatheringResponseVisibilityCondition({ ...ctx, tx }),
                    eq(gatheringResponseTable.slugId, responseSlugId),
                ),
            )
    ).at(0);
    if (response?.currentContentId == null)
        throw httpErrors.notFound("Response not found");
    return { ...response, currentContentId: response.currentContentId };
}

export async function readGatheringResponse({
    db,
    didWrite,
    request,
    displayPreferences,
}: Context & {
    request: z.infer<typeof Dto.gatheringReadRequest>;
}): Promise<z.infer<typeof Dto.gatheringResponse>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const ctx = await loadGatheringContext({
            tx,
            didWrite,
            conversationSlugId: request.conversationSlugId,
            accessMode: "read",
        });
        const response = await readAccessibleResponse({
            tx,
            ctx,
            responseSlugId: request.responseSlugId,
        });
        return await displayResponse({
            tx,
            conversationSlugId: request.conversationSlugId,
            response,
            userId: ctx.userId,
            contentId: response.currentContentId,
            displayPreferences,
            permitsTranslation:
                ctx.conversation.config.responseVisibility === "everyone",
        });
    });
}

export async function readGatheringResponseHistory({
    db,
    didWrite,
    request,
    displayPreferences,
}: Context & {
    request: z.infer<typeof Dto.gatheringHistoryRequest>;
}): Promise<z.infer<typeof Dto.gatheringHistoryResponse>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const ctx = await loadGatheringContext({
            tx,
            didWrite,
            conversationSlugId: request.conversationSlugId,
            accessMode: "read",
        });
        const response = await readAccessibleResponse({
            tx,
            ctx,
            responseSlugId: request.responseSlugId,
        });
        const { beforeSourceVersion, limit } = request;
        const before =
            beforeSourceVersion === undefined
                ? undefined
                : (
                      await tx
                          .select({ id: gatheringResponseContentTable.id })
                          .from(gatheringResponseContentTable)
                          .where(
                              and(
                                  eq(
                                      gatheringResponseContentTable.responseId,
                                      response.id,
                                  ),
                                  eq(
                                      gatheringResponseContentTable.publicId,
                                      beforeSourceVersion,
                                  ),
                              ),
                          )
                  ).at(0);
        if (beforeSourceVersion !== undefined && before === undefined)
            throw httpErrors.notFound("Version not found");
        const versions = await tx
            .select({ id: gatheringResponseContentTable.id })
            .from(gatheringResponseContentTable)
            .where(
                and(
                    eq(gatheringResponseContentTable.responseId, response.id),
                    before === undefined
                        ? undefined
                        : lt(gatheringResponseContentTable.id, before.id),
                ),
            )
            .orderBy(desc(gatheringResponseContentTable.id))
            .limit(limit);
        return await displayResponses({
            tx,
            conversationSlugId: request.conversationSlugId,
            userId: ctx.userId,
            displayPreferences,
            permitsTranslation:
                ctx.conversation.config.responseVisibility === "everyone",
            versions: versions.map((version) => ({
                response,
                contentId: version.id,
            })),
        });
    });
}

export async function saveGatheringResponse({
    db,
    didWrite,
    request,
    userAgent,
    currentDisplayLanguage,
}: {
    db: PostgresJsDatabase;
    didWrite: string;
    request:
        | z.infer<typeof Dto.gatheringSaveRequest>
        | z.infer<typeof Dto.participantGatheringSave>;
    userAgent: string;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
}) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const now = new Date();
        const admission = {
            action: "contribution" as const,
            db: tx,
            didWrite,
            conversationSlugId: request.conversationSlugId,
            userAgent,
            now,
            currentDisplayLanguage,
        };
        let identity = await lockGatheringIdentity({ tx, didWrite });
        if (identity === undefined) {
            if (request.change.action !== "submit")
                throw httpErrors.unauthorized();
            const initial = await checkConversationParticipation(admission);
            if (!initial.success) throw httpErrors.forbidden(initial.reason);
            identity = await lockGatheringIdentity({ tx, didWrite });
        }
        if (identity === undefined) throw httpErrors.unauthorized();
        const conversation = await lockGatheringConversation({
            tx,
            conversationSlugId: request.conversationSlugId,
            accessMode: "write",
        });
        if (conversation.isClosed)
            throw httpErrors.forbidden("Conversation closed");
        if (
            await useCommonPost().isConversationIdLocked({
                db: tx,
                conversationId: conversation.id,
            })
        ) {
            throw httpErrors.forbidden("Conversation locked");
        }
        const userId = identity.userId;
        const newSourceVersion =
            "newSourceVersion" in request
                ? request.newSourceVersion
                : undefined;
        const access = await getGatheringPermissions({
            tx,
            userId,
            projectId: conversation.projectId,
            projectOnly: newSourceVersion !== undefined,
        });
        const format = await readGatheringFormat({
            tx,
            configId: conversation.config.id,
        });
        let answers: Answers;
        try {
            answers = parseGatheringAnswers({
                format,
                answers: request.change.answers,
            });
        } catch {
            throw httpErrors.badRequest("Invalid Gathering answers");
        }
        let response: Response & { currentContentId: number };
        const change = request.change;
        if (change.action === "edit") {
            const existing = (
                await tx
                    .select()
                    .from(gatheringResponseTable)
                    .where(
                        and(
                            eq(
                                gatheringResponseTable.conversationId,
                                conversation.id,
                            ),
                            eq(
                                gatheringResponseTable.slugId,
                                change.responseSlugId,
                            ),
                            isNull(gatheringResponseTable.deletedAt),
                            isNull(gatheringResponseTable.accountHiddenAt),
                        ),
                    )
            ).at(0);
            if (existing?.currentContentId == null)
                throw httpErrors.notFound("Response not found");
            if (
                existing.isSeed
                    ? newSourceVersion !== undefined || !access.canEdit
                    : existing.authorId !== userId
            )
                throw httpErrors.forbidden();
            if (!existing.isSeed) {
                const allowed =
                    await checkConversationParticipationWithDeviceStatus({
                        ...admission,
                        deviceStatus: identity,
                    });
                if (!allowed.success)
                    throw httpErrors.forbidden(allowed.reason);
            }
            if (existing.moderation === "hide" && !access.isSiteModerator)
                throw httpErrors.forbidden();
            const current = (
                await tx
                    .select()
                    .from(gatheringResponseContentTable)
                    .where(
                        eq(
                            gatheringResponseContentTable.id,
                            existing.currentContentId,
                        ),
                    )
            ).at(0);
            if (
                !current ||
                (!newSourceVersion && current.publicId !== change.sourceVersion)
            )
                throw httpErrors.conflict("Response changed");
            // Legacy callers expect identical edits to be a no-op. Each
            // participant save needs its own receipt even if another tab
            // committed the same text while the editor was open.
            if (newSourceVersion === undefined) {
                const previous = (
                    await readGatheringAnswersByContentId({
                        tx,
                        contentIds: [current.id],
                    })
                ).get(current.id);
                if (
                    previous?.length === answers.length &&
                    previous.every(
                        (answer, index) =>
                            answer.fieldId === answers[index]?.fieldId &&
                            answer.value === answers[index]?.value,
                    )
                )
                    return await displayResponse({
                        tx,
                        conversationSlugId: request.conversationSlugId,
                        response: existing,
                        userId,
                        contentId: current.id,
                    });
            }
            if (!existing.isSeed) {
                await requireImmediateContributionPublication({
                    tx,
                    conversationId: conversation.id,
                });
            }
            const content = await saveGatheringVersion({
                tx,
                response: existing,
                answers,
                newSourceVersion,
            });
            response = { ...existing, currentContentId: content.id };
        } else {
            const isSeed = change.action === "seed";
            if (isSeed && !access.canEdit) throw httpErrors.forbidden();
            if (!isSeed) {
                const allowed =
                    await checkConversationParticipationWithDeviceStatus({
                        ...admission,
                        deviceStatus: identity,
                    });
                if (!allowed.success)
                    throw httpErrors.forbidden(allowed.reason);
                if (
                    !conversation.config.allowNewResponses &&
                    !(
                        newSourceVersion &&
                        (await selectedForAmendment({
                            tx,
                            conversationId: conversation.id,
                            userId,
                        }))
                    )
                )
                    throw httpErrors.forbidden("New responses disabled");
                await requireImmediateContributionPublication({
                    tx,
                    conversationId: conversation.id,
                });
                const existing = await tx
                    .select({ id: gatheringResponseTable.id })
                    .from(gatheringResponseTable)
                    .where(
                        and(
                            eq(
                                gatheringResponseTable.conversationId,
                                conversation.id,
                            ),
                            eq(gatheringResponseTable.authorId, userId),
                            eq(gatheringResponseTable.isSeed, false),
                            newSourceVersion
                                ? isNull(gatheringResponseTable.deletedAt)
                                : undefined,
                        ),
                    )
                    .limit(1);
                if (existing.length > 0)
                    throw httpErrors.conflict("Response already exists");
            }
            response = (
                await insertGatheringResponse({
                    tx,
                    newSourceVersion,
                    conversationId: conversation.id,
                    configId: conversation.config.id,
                    owner: isSeed
                        ? { isSeed: true, authorId: null }
                        : { isSeed: false, authorId: userId },
                    answers,
                })
            ).response;
        }
        await tx
            .update(conversationTable)
            .set({ lastReactedAt: now })
            .where(eq(conversationTable.id, conversation.id));
        if (response.isSeed) {
            await createEagerGatheringTranslationWork({
                tx,
                conversationSlugId: request.conversationSlugId,
                now,
                scope: {
                    kind: "response",
                    contentId: response.currentContentId,
                },
            });
        }
        if (response.moderation === null)
            await queuePublicGatheringResponseChange({ tx, conversation });
        return await displayResponse({
            tx,
            conversationSlugId: request.conversationSlugId,
            response,
            userId,
            contentId: response.currentContentId,
        });
    });
}

export async function deleteGatheringResponse({
    db,
    didWrite,
    request,
}: Context & {
    request: z.infer<typeof Dto.gatheringDeleteRequest>;
}): Promise<z.infer<typeof Dto.gatheringSuccessResponse>> {
    await getPrimaryDatabase(db).transaction(async (tx) => {
        const ctx = await loadGatheringContext({
            tx,
            didWrite,
            conversationSlugId: request.conversationSlugId,
            accessMode: "write",
        });
        if (ctx.userId === undefined) throw httpErrors.unauthorized();
        const response = (
            await tx
                .select()
                .from(gatheringResponseTable)
                .where(
                    and(
                        eq(
                            gatheringResponseTable.conversationId,
                            ctx.conversation.id,
                        ),
                        eq(
                            gatheringResponseTable.slugId,
                            request.responseSlugId,
                        ),
                        isNull(gatheringResponseTable.deletedAt),
                        isNull(gatheringResponseTable.accountHiddenAt),
                    ),
                )
        ).at(0);
        if (response?.currentContentId == null)
            throw httpErrors.notFound("Response not found");
        if (
            response.isSeed
                ? !ctx.access.canEdit
                : response.authorId !== ctx.userId
        )
            throw httpErrors.forbidden();
        if (response.isSeed && response.moderation !== null)
            throw httpErrors.conflict("Moderated seed response");
        const content = (
            await tx
                .select({ publicId: gatheringResponseContentTable.publicId })
                .from(gatheringResponseContentTable)
                .where(
                    eq(
                        gatheringResponseContentTable.id,
                        response.currentContentId,
                    ),
                )
        ).at(0);
        if (content?.publicId !== request.sourceVersion)
            throw httpErrors.conflict("Response changed");
        // A pending edit must not outlive its target or block a new submission.
        const pending = gatheringResponseSubmissionTable;
        const now = new Date();
        await tx
            .update(pending)
            .set({ status: "withdrawn", resolvedAt: now, updatedAt: now })
            .where(
                and(
                    eq(pending.conversationId, ctx.conversation.id),
                    eq(pending.authorId, ctx.userId),
                    eq(pending.status, "pending"),
                    eq(pending.baseContentId, response.currentContentId),
                ),
            );
        await tx
            .update(gatheringResponseTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(gatheringResponseTable.id, response.id));
        if (response.isSeed && !ctx.conversation.isClosed)
            await requireUsableActivity({ tx, conversationId: ctx.conversation.id });
        if (response.moderation === null)
            await queuePublicGatheringResponseChange({
                tx,
                conversation: ctx.conversation,
            });
    });
    return { success: true };
}

export async function moderateGatheringResponse({
    db,
    didWrite,
    request,
}: Context & {
    request: z.infer<typeof Dto.gatheringModerateRequest>;
}): Promise<z.infer<typeof Dto.gatheringSuccessResponse>> {
    await getPrimaryDatabase(db).transaction(async (tx) => {
        const ctx = await loadGatheringContext({
            tx,
            didWrite,
            conversationSlugId: request.conversationSlugId,
            accessMode: "write",
        });
        if (ctx.userId === undefined || !ctx.access.canModerate)
            throw httpErrors.forbidden();
        const response = (
            await tx
                .select()
                .from(gatheringResponseTable)
                .where(
                    and(
                        gatheringResponseVisibilityCondition({
                            ...ctx,
                            tx,
                            moderating: true,
                        }),
                        eq(
                            gatheringResponseTable.slugId,
                            request.responseSlugId,
                        ),
                    ),
                )
        ).at(0);
        if (response === undefined)
            throw httpErrors.notFound("Response not found");
        if (
            !ctx.access.isSiteModerator &&
            (response.isSeed || response.authorId === ctx.userId)
        )
            throw httpErrors.forbidden();
        await recordGatheringModeration({
            tx,
            current: response.moderation,
            siteDecision: ctx.access.isSiteModerator,
            responseId: response.id,
            userId: ctx.userId,
            request,
        });
        if ((response.moderation === null) !== (request.action === "restore"))
            await queuePublicGatheringResponseChange({
                tx,
                conversation: ctx.conversation,
            });
    });
    return { success: true };
}

async function recordGatheringModeration({
    tx,
    current,
    siteDecision = false,
    responseId,
    userId,
    request,
}: {
    tx: PostgresTransaction;
    current: typeof gatheringResponseTable.$inferSelect.moderation;
    siteDecision?: boolean;
    responseId: number;
    userId: string;
    request: Pick<
        z.infer<typeof Dto.gatheringModerateRequest>,
        "action" | "reason"
    >;
}) {
    if (!siteDecision && request.action === "hide")
        throw httpErrors.forbidden();
    if (
        !siteDecision &&
        current !== null &&
        (await latestSiteDecision({
            tx,
            table: gatheringResponseTable,
            id: responseId,
        }))
    )
        throw httpErrors.forbidden();
    await tx.insert(gatheringModerationTable).values({
        siteDecision,
        responseId,
        moderatorId: userId,
        action: request.action,
        reason: request.reason,
    });
    const [target] = await tx
        .update(gatheringResponseTable)
        .set({
            moderation: request.action === "restore" ? null : request.action,
        })
        .where(eq(gatheringResponseTable.id, responseId))
        .returning({
            authorId: gatheringResponseTable.authorId,
            contentId: gatheringResponseTable.currentContentId,
            isSeed: gatheringResponseTable.isSeed,
        });
    if (
        !target.isSeed &&
        target.authorId &&
        target.contentId &&
        ((current === null && request.action === "move") ||
            (current === "move" && request.action === "restore"))
    )
        await notifyContributionDecision({
            tx,
            authorId: target.authorId,
            contentId: target.contentId,
            content: "gatheringResponseContentId",
            decision: request.action === "move" ? "moved" : "restored",
        });
    if (!siteDecision)
        await recordLocalAction({
            tx,
            table: gatheringResponseTable,
            id: responseId,
            userId,
            action: request.action,
        });
}

export async function moderateManagedGatheringResponse({
    db,
    userId,
    request,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.managedGatheringModerationRequest>;
}): Promise<z.infer<typeof Dto.gatheringSuccessResponse>> {
    await getPrimaryDatabase(db).transaction(async (tx) => {
        const { visible, conversation } = await loadManagedGathering({
            tx,
            userId,
            ...request,
            view: "moderation",
            accessMode: "write",
        });
        const response = (
            await tx
                .select({
                    id: gatheringResponseTable.id,
                    moderation: gatheringResponseTable.moderation,
                    sourceVersion: gatheringResponseContentTable.publicId,
                })
                .from(gatheringResponseTable)
                .innerJoin(
                    gatheringResponseContentTable,
                    eq(
                        gatheringResponseContentTable.id,
                        gatheringResponseTable.currentContentId,
                    ),
                )
                .where(
                    and(
                        visible,
                        eq(gatheringResponseTable.isSeed, false),
                        ne(gatheringResponseTable.authorId, userId),
                        eq(
                            gatheringResponseTable.slugId,
                            request.responseSlugId,
                        ),
                    ),
                )
        ).at(0);
        if (!response) throw httpErrors.notFound("Response not found");
        if (
            response.sourceVersion !== request.expectedSourceVersion ||
            (response.moderation ?? "active") !== request.expectedModeration
        )
            throw httpErrors.conflict("Response changed");
        if (
            request.action === "restore"
                ? response.moderation === null
                : request.action === response.moderation
        )
            throw httpErrors.conflict("Moderation unchanged");
        await recordGatheringModeration({
            tx,
            current: response.moderation,
            responseId: response.id,
            userId,
            request,
        });
        if (response.moderation === null || request.action === "restore")
            await queuePublicGatheringResponseChange({ tx, conversation });
    });
    return { success: true };
}

export async function readManagedGatheringResponseHistory({
    db,
    userId,
    request,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.managedGatheringResponseHistoryRequest>;
}): Promise<z.infer<typeof Dto.managedGatheringResponseHistory>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const { visible, condition } = await loadManagedGathering({
            tx,
            userId,
            ...request,
            view: request.scope,
            accessMode: "read",
        });
        const response = (
            await tx
                .select()
                .from(gatheringResponseTable)
                .where(
                    and(
                        request.scope === "moderation"
                            ? and(
                                  visible,
                                  eq(gatheringResponseTable.isSeed, false),
                              )
                            : condition,
                        eq(
                            gatheringResponseTable.slugId,
                            request.responseSlugId,
                        ),
                    ),
                )
        ).at(0);
        if (!response) throw httpErrors.notFound("Response not found");
        const before =
            request.beforeSourceVersion === undefined
                ? undefined
                : (
                      await tx
                          .select({ id: gatheringResponseContentTable.id })
                          .from(gatheringResponseContentTable)
                          .where(
                              and(
                                  eq(
                                      gatheringResponseContentTable.responseId,
                                      response.id,
                                  ),
                                  eq(
                                      gatheringResponseContentTable.publicId,
                                      request.beforeSourceVersion,
                                  ),
                              ),
                          )
                  ).at(0);
        if (request.beforeSourceVersion !== undefined && !before)
            throw httpErrors.notFound("Version not found");
        const versions = await tx
            .select({ id: gatheringResponseContentTable.id })
            .from(gatheringResponseContentTable)
            .where(
                and(
                    eq(gatheringResponseContentTable.responseId, response.id),
                    before && lt(gatheringResponseContentTable.id, before.id),
                ),
            )
            .orderBy(desc(gatheringResponseContentTable.id))
            .limit(request.limit);
        const moderation =
            request.scope === "moderation"
                ? await tx
                      .select({
                          action: gatheringModerationTable.action,
                          reason: gatheringModerationTable.reason,
                          createdAt: gatheringModerationTable.createdAt,
                      })
                      .from(gatheringModerationTable)
                      .where(
                          eq(gatheringModerationTable.responseId, response.id),
                      )
                      .orderBy(desc(gatheringModerationTable.id))
                      .limit(50)
                : [];
        return {
            versions: await displayResponses({
                tx,
                conversationSlugId: request.conversationSlugId,
                userId,
                versions: versions.map(({ id }) => ({
                    response,
                    contentId: id,
                })),
            }),
            moderation,
        };
    });
}

export async function updateGatheringSettings({
    db,
    didWrite,
    request,
}: Context & {
    request: z.infer<typeof Dto.gatheringSettingsRequest>;
}): Promise<z.infer<typeof Dto.gatheringSuccessResponse>> {
    await getPrimaryDatabase(db).transaction(async (tx) => {
        const ctx = await loadGatheringContext({
            tx,
            didWrite,
            conversationSlugId: request.conversationSlugId,
            accessMode: "write",
        });
        if (!ctx.access.canEdit) throw httpErrors.forbidden();
        await applyGatheringAdmission({
            tx,
            conversation: ctx.conversation,
            ...request,
        });
        if (!ctx.conversation.isClosed)
            await requireUsableActivity({ tx, conversationId: ctx.conversation.id });
    });
    return { success: true };
}

export async function applyGatheringAdmission({
    tx,
    conversation,
    allowNewResponses,
    expected,
}: {
    tx: PostgresTransaction;
    conversation: Awaited<ReturnType<typeof lockGatheringConversation>>;
    allowNewResponses: boolean;
    expected?: boolean;
}) {
    if (
        expected !== undefined &&
        conversation.config.allowNewResponses !== expected
    )
        throw httpErrors.conflict("Gathering admission changed");
    if (conversation.config.allowNewResponses === allowNewResponses) return;
    if (await useCommonPost().isConversationIdLocked({ db: tx, conversationId: conversation.id }))
        throw httpErrors.forbidden();
    await tx
        .update(gatheringConfigTable)
        .set({ allowNewResponses })
        .where(eq(gatheringConfigTable.id, conversation.config.id));
    await queueConversationSettingsUpdatedEvent({
        db: tx,
        conversationSlugId: conversation.slugId,
        settings: {
            ...(await fetchCurrentConversationTypeSettings({
                db: tx,
                conversationId: conversation.id,
            })),
            isIndexed: conversation.isIndexed,
            participationMode: conversation.participationMode,
            isClosed: conversation.isClosed,
            isFinalizing: false,
            gathering: { allowNewResponses },
        },
    });
}
