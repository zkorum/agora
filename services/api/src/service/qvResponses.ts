import { createHash } from "node:crypto";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import { httpErrors } from "@fastify/sensible";
import { and, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { Dto } from "@/shared/types/dto.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { parseQvBallot } from "@/shared/utils/qv.js";
import { scheduleQvStatsRefresh } from "@/shared-backend/qvStatsRefresh.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationLinkTable,
    conversationParticipantTable,
    conversationTable,
    projectTable,
    projectContentTable,
    qvLiveStatsTable,
    qvConfigTable,
    deviceTable,
    qvAllocationTable,
    qvResponseCommandTable,
    qvResponseTable,
    qvResponseVersionTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    getDeviceStatus,
    projectKnownDeviceLoginStatus,
    type DeviceLoginStatusInternal,
} from "./authUtil.js";
import {
    checkConversationParticipation,
    checkConversationParticipationWithDeviceStatus,
} from "./participationGate.js";
import { withQvItemSetForResponseSave } from "./qvParticipation.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import {
    buildQvAllocationItemsQuery,
    buildQvCommandReceiptQuery,
    buildQvOwnerResponseQuery,
    buildQvSavedAllocationsQuery,
    buildQvItemSourcesQuery,
} from "./qvQueries.js";
import {
    buildRankingItemDisplayContentByContentId,
    type RankingItemDisplayPreferences,
} from "./rankingItemDisplay.js";

type SavedResponse = z.infer<typeof Dto.qvSavedResponse>;
type MutationResponse = z.infer<typeof Dto.qvMutationResponse>;
type Failure = Extract<MutationResponse, { success: false }>;
type SaveRequest = z.infer<typeof Dto.qvSaveRequest>;
type WithdrawRequest = z.infer<typeof Dto.qvWithdrawRequest>;
type Command =
    | { action: "save"; request: SaveRequest }
    | { action: "withdraw"; request: WithdrawRequest };
type PreparedCommand =
    | (Extract<Command, { action: "save" }> & { allowOpposition: boolean })
    | Extract<Command, { action: "withdraw" }>;

// A rejected command must roll back guest/root creation and the first-save boundary.
class RejectedCommand extends Error {
    constructor(readonly result: Failure) {
        super("QV command rejected");
    }
}
function reject(
    reason:
        | "statement_conflict"
        | "response_conflict"
        | "idempotency_conflict"
        | "identity_conflict"
        | "invalid_allocations",
): never {
    throw new RejectedCommand({ success: false, reason });
}

type ObservedIdentity = { isKnown: true; userId: string } | { isKnown: false };

async function observeDeviceIdentity({
    tx,
    didWrite,
}: {
    tx: PostgresTransaction;
    didWrite: string;
}): Promise<ObservedIdentity> {
    const device = (
        await tx
            .select({ userId: deviceTable.userId })
            .from(deviceTable)
            .where(eq(deviceTable.didWrite, didWrite))
    ).at(0);
    return device === undefined
        ? { isKnown: false }
        : { isKnown: true, userId: device.userId };
}

/** Match account deletion/merge order: account SHARE, device SHARE, conversation SHARE, config, response. */
async function lockIdentity({
    tx,
    didWrite,
    now,
    observedIdentity,
}: {
    tx: PostgresTransaction;
    didWrite: string;
    now: Date;
    observedIdentity: ObservedIdentity | undefined;
}): Promise<Extract<DeviceLoginStatusInternal, { isKnown: true }> | undefined> {
    const observed =
        observedIdentity ?? (await observeDeviceIdentity({ tx, didWrite }));
    if (!observed.isKnown) return undefined;
    const accounts = await tx
        .select({ id: userTable.id })
        .from(userTable)
        .where(
            and(
                eq(userTable.id, observed.userId),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
            ),
        )
        .for("share");
    if (accounts.length === 0)
        throw httpErrors.unauthorized("Account unavailable");
    const devices = await tx
        .select({ userId: deviceTable.userId })
        .from(deviceTable)
        .where(eq(deviceTable.didWrite, didWrite))
        .for("share");
    if (devices.at(0)?.userId !== observed.userId)
        throw httpErrors.conflict("Identity changed; reload before saving");
    const current = await getDeviceStatus({ db: tx, didWrite, now });
    if (!current.isKnown) return undefined;
    return current;
}

async function lockConversation({
    tx,
    conversationSlugId,
}: {
    tx: PostgresTransaction;
    conversationSlugId: string;
}) {
    const rows = await tx
        .select({
            id: conversationTable.id,
            configId: conversationTable.creditVotingConfigId,
            visibility: conversationTable.communityResultsVisibility,
            contentId: conversationTable.currentContentId,
            isClosed: conversationTable.isClosed,
            prioritizationType: conversationTable.prioritizationType,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .innerJoin(projectContentTable, activeProjectContent)
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                publishedConversation,
            ),
        )
        .for("share", { of: [conversationTable, projectTable] });
    const row = rows.at(0);
    if (row?.contentId == null)
        throw httpErrors.notFound("Conversation not found");
    if (row.prioritizationType !== "qv" || row.configId === null)
        throw httpErrors.conflict("Conversation voting method changed");
    return { ...row, configId: row.configId };
}

async function readSavedResponse({
    tx,
    revision,
    versionId,
}: {
    tx: PostgresTransaction;
    revision: number;
    versionId: string | null;
}): Promise<SavedResponse> {
    if (versionId === null) return { revision };
    const rows = await buildQvSavedAllocationsQuery({ db: tx, versionId });
    const saved = rows.at(0);
    if (saved === undefined)
        throw httpErrors.conflict("Saved response unavailable");
    return Dto.qvSavedResponse.parse({
        revision,
        saved: {
            savedAt: saved.savedAt,
            creditsSpent: saved.creditsSpent,
            allocations: rows.map(({ itemId, sourceVersion, votes }) => ({
                itemId,
                sourceVersion,
                votes,
            })),
        },
    });
}

export async function loadQvSession({
    db,
    conversationSlugId,
    didWrite,
    now,
    displayPreferences,
    ballot,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    didWrite: string | undefined;
    now: Date;
    displayPreferences: RankingItemDisplayPreferences;
    ballot?: z.infer<typeof Dto.qvBallotReadRequest>;
}): Promise<z.infer<typeof Dto.qvBallotReadResponse>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const identity =
            didWrite === undefined
                ? undefined
                : await lockIdentity({
                      tx,
                      didWrite,
                      now,
                      observedIdentity: undefined,
                  });
        const userId =
            identity?.isRegistered && !identity.isLoggedIn
                ? undefined
                : identity?.userId;
        const conversation = await lockConversation({ tx, conversationSlugId });
        const configs = await tx
            .select({
                statementSetRevision: qvConfigTable.statementSetRevision,
                allowOpposition: qvConfigTable.allowOpposition,
                linkedSourceType: conversationLinkTable.sourceTypeAtPublish,
            })
            .from(qvConfigTable)
            .leftJoin(
                conversationLinkTable,
                eq(conversationLinkTable.targetConversationId, conversation.id),
            )
            .where(eq(qvConfigTable.id, conversation.configId));
        const config = configs.at(0);
        if (config === undefined)
            throw httpErrors.notFound("Conversation not found");
        const response =
            userId === undefined
                ? undefined
                : (
                      await buildQvOwnerResponseQuery({
                          db: tx,
                          userId,
                          conversationId: conversation.id,
                      })
                  ).at(0);
        // Check the command on the owner's root, even after a later replacement.
        const receipt =
            response && ballot?.commandId
                ? (
                      await buildQvCommandReceiptQuery({
                          db: tx,
                          responseId: response.id,
                          commandId: ballot.commandId,
                      })
                  ).at(0)
                : undefined;
        const stats =
            ballot &&
            !conversation.isClosed &&
            conversation.visibility !== "facilitators_only"
                ? (
                      await tx
                          .select({
                              count: qvLiveStatsTable.participantCount,
                              refreshedAt: qvLiveStatsTable.refreshedAt,
                          })
                          .from(qvLiveStatsTable)
                          .where(
                              eq(
                                  qvLiveStatsTable.conversationId,
                                  conversation.id,
                              ),
                          )
                  ).at(0)
                : undefined;
        // The lifecycle lock makes revision, exact item versions and private baseline one coherent snapshot.
        const sources = await buildQvItemSourcesQuery({
            db: tx,
            conversationId: conversation.id,
        });
        const displayContentByContentId =
            await buildRankingItemDisplayContentByContentId({
                db: tx,
                sources: sources.map((source) => ({
                    ...source,
                    content: requireRankingItemDocument(source.content),
                    conversationSlugId,
                    permitsNewTranslation: true,
                })),
                preferences: displayPreferences,
            });
        return {
            viewerId: userId,
            linkedGathering: config.linkedSourceType === "gathering",
            ...(receipt && { confirmedRevision: receipt.resultRevision }),
            ...(stats?.refreshedAt && { participantCount: stats.count }),
            statementSetRevision: config.statementSetRevision,
            allowOpposition: config.allowOpposition,
            isClosed: conversation.isClosed,
            items: sources.map(({ itemSlugId, contentId }) => {
                const displayContent = displayContentByContentId.get(contentId);
                if (displayContent === undefined)
                    throw httpErrors.internalServerError(
                        "Statement display unavailable",
                    );
                return { slugId: itemSlugId, displayContent };
            }),
            response: await readSavedResponse({
                tx,
                revision: response?.revision ?? 0,
                versionId: response?.versionId ?? null,
            }),
        };
    });
}

async function lockResponse({
    tx,
    userId,
    conversationId,
    action,
}: {
    tx: PostgresTransaction;
    userId: string;
    conversationId: number;
    action: PreparedCommand["action"];
}) {
    const existing = (
        await tx
            .select({ response: qvResponseTable })
            .from(conversationParticipantTable)
            .innerJoin(
                qvResponseTable,
                eq(
                    qvResponseTable.participantId,
                    conversationParticipantTable.id,
                ),
            )
            .where(
                and(
                    eq(conversationParticipantTable.userId, userId),
                    eq(
                        conversationParticipantTable.conversationId,
                        conversationId,
                    ),
                ),
            )
            .for("update", { of: qvResponseTable })
    ).at(0)?.response;
    if (existing !== undefined) {
        if (existing.deletedAt !== null || existing.accountHiddenAt !== null)
            throw httpErrors.conflict("Response unavailable");
        return existing;
    }
    if (action === "withdraw") reject("response_conflict");
    await tx
        .insert(conversationParticipantTable)
        .values({ userId, conversationId })
        .onConflictDoNothing();
    const conversationParticipants = await tx
        .select({ id: conversationParticipantTable.id })
        .from(conversationParticipantTable)
        .where(
            and(
                eq(conversationParticipantTable.userId, userId),
                eq(conversationParticipantTable.conversationId, conversationId),
            ),
        );
    const conversationParticipantId = conversationParticipants.at(0)?.id;
    if (conversationParticipantId === undefined)
        throw httpErrors.conflict("Participant unavailable");
    await tx
        .insert(qvResponseTable)
        .values({ participantId: conversationParticipantId, conversationId })
        .onConflictDoNothing();
    const responses = await tx
        .select()
        .from(qvResponseTable)
        .where(eq(qvResponseTable.participantId, conversationParticipantId))
        .for("update");
    const response = responses.at(0);
    if (response?.deletedAt !== null || response.accountHiddenAt !== null)
        throw httpErrors.conflict("Response unavailable");
    return response;
}

function requestHash(command: Command): string {
    const { request } = command;
    // Canonical ordering makes a retry with the same sparse response equivalent.
    return createHash("sha256")
        .update(
            JSON.stringify({
                action: command.action,
                expectedViewerId: request.expectedViewerId,
                expectedResponseRevision: request.expectedResponseRevision,
                ...(command.action === "save"
                    ? {
                          expectedStatementSetRevision:
                              command.request.expectedStatementSetRevision,
                          allocations: command.request.allocations
                              .map(({ itemId, sourceVersion, votes }) => ({
                                  itemId,
                                  sourceVersion,
                                  votes,
                              }))
                              .sort((a, b) =>
                                  a.itemId < b.itemId
                                      ? -1
                                      : a.itemId > b.itemId
                                        ? 1
                                        : 0,
                              ),
                      }
                    : {}),
            }),
        )
        .digest("hex");
}

async function persistCommand({
    tx,
    userId,
    conversationId,
    command,
    now,
    requireReceipt,
}: {
    tx: PostgresTransaction;
    userId: string;
    conversationId: number;
    command: PreparedCommand;
    now: Date;
    requireReceipt: boolean;
}): Promise<SavedResponse> {
    const response = await lockResponse({
        tx,
        userId,
        conversationId,
        action: command.action,
    });
    const hash = requestHash(command);
    const previousCommands = await buildQvCommandReceiptQuery({
        db: tx,
        responseId: response.id,
        commandId: command.request.commandId,
    });
    const receipt = previousCommands.at(0);
    if (receipt !== undefined) {
        if (receipt.requestHash !== hash) reject("idempotency_conflict");
        return await readSavedResponse({
            tx,
            revision: receipt.resultRevision,
            versionId: receipt.resultVersionId,
        });
    }
    if (requireReceipt) reject("identity_conflict");
    if (command.action === "withdraw" && response.currentVersionId === null)
        reject("response_conflict");
    if (response.revision !== command.request.expectedResponseRevision)
        reject("response_conflict");
    let versionId: string | null = null;
    let saved: SavedResponse["saved"];
    if (command.action === "save") {
        const { request } = command;
        const ballot = parseQvBallot({
            allocations: request.allocations,
            config: { allowOpposition: command.allowOpposition },
        });
        if (!ballot.valid || ballot.allocations.length === 0)
            reject("invalid_allocations");
        const items = await buildQvAllocationItemsQuery({
            db: tx,
            conversationId,
            itemSlugs: request.allocations.map(({ itemId }) => itemId),
        });
        const bySlug = new Map(items.map((item) => [item.slugId, item]));
        const allocations = request.allocations
            .map((allocation) => {
                const item = bySlug.get(allocation.itemId);
                if (item?.sourceVersion !== allocation.sourceVersion)
                    reject("statement_conflict");
                return {
                    conversationId,
                    itemId: item.id,
                    contentId: item.contentId,
                    votes: allocation.votes,
                    slugId: item.slugId,
                    sourceVersion: item.sourceVersion,
                    position: item.position,
                };
            })
            .sort((a, b) => a.position - b.position || a.itemId - b.itemId);
        const versions = await tx
            .insert(qvResponseVersionTable)
            .values({
                responseId: response.id,
                conversationId,
                statementSetRevision: request.expectedStatementSetRevision,
                allowOpposition: command.allowOpposition,
                creditsSpent: ballot.creditsUsed,
                createdAt: now,
            })
            .returning({
                id: qvResponseVersionTable.id,
                createdAt: qvResponseVersionTable.createdAt,
            });
        const version = versions.at(0);
        if (version === undefined)
            throw httpErrors.internalServerError("Failed to save response");
        versionId = version.id;
        await tx.insert(qvAllocationTable).values(
            allocations.map(({ conversationId, itemId, contentId, votes }) => ({
                conversationId,
                itemId,
                contentId,
                votes,
                versionId: version.id,
            })),
        );
        saved = {
            savedAt: version.createdAt,
            creditsSpent: ballot.creditsUsed,
            allocations: allocations.map(
                ({ slugId, sourceVersion, votes }) => ({
                    itemId: slugId,
                    sourceVersion,
                    votes,
                }),
            ),
        };
    }
    const revision = response.revision + 1;
    await setQvResponseVersion({
        tx,
        responseId: response.id,
        revision,
        versionId,
    });
    await tx.insert(qvResponseCommandTable).values({
        responseId: response.id,
        commandId: command.request.commandId,
        requestHash: hash,
        resultRevision: revision,
        resultVersionId: versionId,
        createdAt: now,
    });
    await scheduleQvStatsRefresh({ db: tx, conversationIds: [conversationId] });
    // All values come from server validation and INSERT RETURNING, not a
    // replica-sensitive reread or an optimistic reconstruction in the browser.
    return { revision, saved };
}

async function setQvResponseVersion({
    tx,
    responseId,
    revision,
    versionId,
}: {
    tx: PostgresTransaction;
    responseId: string;
    revision: number;
    versionId: string | null;
}): Promise<void> {
    await tx
        .update(qvResponseTable)
        .set({ revision, currentVersionId: versionId })
        .where(eq(qvResponseTable.id, responseId));
}

/** The caller holds the finalized close lock, so this cannot race an open command. */
export async function clearClosedQvBallot({
    tx,
    userId,
    conversationId,
    request,
    now,
}: {
    tx: PostgresTransaction;
    userId: string;
    conversationId: number;
    request: Exclude<
        z.infer<typeof Dto.closedVoteWithdrawalRequest>,
        { target: unknown }
    >;
    now: Date;
}): Promise<boolean> {
    const responses = await buildQvOwnerResponseQuery({
        db: tx,
        userId,
        conversationId,
    }).for("update", { of: qvResponseTable });
    const response = responses.at(0);
    const command = request.qvCommand;
    if (command) {
        if (!response) throw httpErrors.conflict("Ballot unavailable");
        const hash = createHash("sha256")
            .update(
                JSON.stringify({
                    action: "withdraw_closed",
                    closeEpoch: request.closeEpoch,
                    expectedResponseRevision: command.expectedResponseRevision,
                }),
            )
            .digest("hex");
        const previous = (
            await buildQvCommandReceiptQuery({
                db: tx,
                responseId: response.id,
                commandId: command.commandId,
            })
        ).at(0);
        if (previous?.requestHash === hash) return false;
        if (
            previous ||
            !response.versionId ||
            response.revision !== command.expectedResponseRevision
        )
            throw httpErrors.conflict("Ballot changed");
        await tx.insert(qvResponseCommandTable).values({
            responseId: response.id,
            commandId: command.commandId,
            requestHash: hash,
            resultRevision: response.revision + 1,
            resultVersionId: null,
            createdAt: now,
        });
    }
    if (response?.versionId == null) return false;
    await setQvResponseVersion({
        tx,
        responseId: response.id,
        revision: response.revision + 1,
        versionId: null,
    });
    await scheduleQvStatsRefresh({ db: tx, conversationIds: [conversationId] });
    return true;
}

interface MutationContext {
    db: PostgresJsDatabase;
    didWrite: string;
    userAgent: string;
    now: Date;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
}
async function mutateQvResponse({
    db,
    command,
    didWrite,
    userAgent,
    now,
    currentDisplayLanguage,
}: MutationContext & { command: Command }): Promise<MutationResponse> {
    try {
        return await getPrimaryDatabase(db).transaction(
            async (tx): Promise<MutationResponse> => {
                const admissionContext = {
                    action: command.action === "withdraw" ? "withdraw" : "vote",
                    db: tx,
                    conversationSlugId: command.request.conversationSlugId,
                    didWrite,
                    userAgent,
                    now,
                    currentDisplayLanguage,
                } satisfies Parameters<typeof checkConversationParticipation>[0];
                const observedIdentity = await observeDeviceIdentity({
                    tx,
                    didWrite,
                });
                // Only unknown devices need an initial admission to register a
                // guest. Known viewers run admission once, under lifecycle locks.
                if (!observedIdentity.isKnown && command.action === "withdraw")
                    reject("identity_conflict");
                const initial = observedIdentity.isKnown
                    ? undefined
                    : await checkConversationParticipation(admissionContext);
                if (initial !== undefined && !initial.success)
                    throw new RejectedCommand(initial);
                // The shared admission contract's legacy participantId is a global user ID.
                const initialUserId = initial?.participantId;
                const identity = await lockIdentity({
                    tx,
                    didWrite,
                    now,
                    observedIdentity: observedIdentity.isKnown
                        ? observedIdentity
                        : undefined,
                });
                if (
                    identity === undefined ||
                    (initialUserId !== undefined &&
                        identity.userId !== initialUserId)
                )
                    reject("identity_conflict");
                const userId = identity.userId;
                const expectedViewerId = command.request.expectedViewerId;
                if (
                    expectedViewerId !== undefined &&
                    expectedViewerId !== userId
                )
                    reject("identity_conflict");
                // A command without an expected viewer may create a guest once, or replay its receipt.
                // It must never become a new write after that signing key changes identity.
                const requireReceipt =
                    expectedViewerId === undefined &&
                    (observedIdentity.isKnown || identity.isRegistered);
                const conversation = await lockConversation({
                    tx,
                    conversationSlugId: command.request.conversationSlugId,
                });
                if (
                    command.action === "withdraw" &&
                    identity.isRegistered &&
                    !identity.isLoggedIn
                )
                    reject("identity_conflict");
                if (command.action === "save" || conversation.isClosed) {
                    const allowed =
                        await checkConversationParticipationWithDeviceStatus({
                            ...admissionContext,
                            deviceStatus: identity,
                        });
                    if (!allowed.success) throw new RejectedCommand(allowed);
                    const { participantId: admittedUserId } = allowed;
                    if (admittedUserId !== userId) reject("identity_conflict");
                }
                const persist = (preparedCommand: PreparedCommand) =>
                    persistCommand({
                        tx,
                        userId,
                        conversationId: conversation.id,
                        command: preparedCommand,
                        now,
                        requireReceipt,
                    });
                if (command.action === "withdraw")
                    return {
                        success: true,
                        response: await persist(command),
                        loginStatus: projectKnownDeviceLoginStatus(identity),
                    };
                const result = await withQvItemSetForResponseSave({
                    tx,
                    conversationId: conversation.id,
                    expectedRevision:
                        command.request.expectedStatementSetRevision,
                    persist: (config) =>
                        persist({
                            ...command,
                            allowOpposition: config.allowOpposition,
                        }),
                });
                if (!result.success) reject("statement_conflict");
                return {
                    success: true,
                    response: result.value,
                    loginStatus: projectKnownDeviceLoginStatus(identity),
                };
            },
        );
    } catch (error) {
        if (error instanceof RejectedCommand) return error.result;
        throw error;
    }
}

export async function saveQvResponse({
    request,
    ...context
}: MutationContext & { request: SaveRequest }): Promise<MutationResponse> {
    return await mutateQvResponse({
        ...context,
        command: { action: "save", request: Dto.qvSaveRequest.parse(request) },
    });
}
export async function withdrawQvResponse({
    request,
    ...context
}: MutationContext & { request: WithdrawRequest }): Promise<MutationResponse> {
    return await mutateQvResponse({
        ...context,
        command: {
            action: "withdraw",
            request: Dto.qvWithdrawRequest.parse(request),
        },
    });
}
