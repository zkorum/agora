import { createHash, randomBytes } from "node:crypto";
import { recordEmailReceipt } from "./emailPreferenceReceipt.js";
import { and, eq, exists, gt } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationEmailUpdateActionTokenTable,
    conversationEmailUpdateConversationTable,
    conversationEmailUpdateDeliveryAttemptConversationTable,
    conversationEmailUpdateDeliveryAttemptTable,
    conversationEmailUpdateDeliveryTable,
    conversationEmailUpdateRecipientConversationTable,
    conversationEmailUpdateRecipientTable,
    conversationEmailUpdateReportTable,
    conversationEmailUpdateTable,
    conversationEmailUpdateUserConversationPreferenceTable,
    conversationEmailUpdateUserProjectPreferenceTable,
    conversationTable,
    projectTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    type ConversationEmailUpdateActionManageOptOutRequest,
    type ConversationEmailUpdateActionManageOptOutResponse,
    type ConversationEmailUpdateActionReportRequest,
    type ConversationEmailUpdateActionReportResponse,
    type ConversationEmailUpdateActionResolveRequest,
    type ConversationEmailUpdateActionResolveResponse,
    type ConversationEmailUpdateActionUnsubscribeRequest,
    type ConversationEmailUpdateActionUnsubscribeResponse,
} from "@/shared/types/dto.js";

const REPORT_UNSUBSCRIBE_TOKEN_TTL_MS = 15 * 60 * 1000;

const unavailable = { success: false, reason: "unavailable" } as const;

export interface ConversationEmailUpdateActionConcurrencyGuard {
    run: <T>(operation: () => Promise<T>) => Promise<T | undefined>;
}

export function createConversationEmailUpdateActionConcurrencyGuard({
    maximumConcurrent,
}: {
    maximumConcurrent: number;
}): ConversationEmailUpdateActionConcurrencyGuard {
    let active = 0;
    return {
        run: async (operation) => {
            if (active >= maximumConcurrent) return undefined;
            active += 1;
            try {
                return await operation();
            } finally {
                active -= 1;
            }
        },
    };
}

interface ConversationEmailUpdateActionConversation {
    conversationId: number;
    conversationSlugId: string;
    title: string;
}

interface ConversationEmailUpdateActionScopeProject {
    kind: "project";
    projectSlug: string;
    title: string;
    conversations: ConversationEmailUpdateActionConversation[];
}

interface ConversationEmailUpdateActionScopeNoProject {
    kind: "no_project";
    conversations: ConversationEmailUpdateActionConversation[];
}

type ConversationEmailUpdateActionScope =
    | ConversationEmailUpdateActionScopeProject
    | ConversationEmailUpdateActionScopeNoProject;

function toPublicScope(scope: ConversationEmailUpdateActionScope) {
    const conversations = scope.conversations.map((conversation) => ({
        conversationSlugId: conversation.conversationSlugId,
        title: conversation.title,
    }));
    return scope.kind === "project"
        ? {
              kind: "project" as const,
              projectSlug: scope.projectSlug,
              title: scope.title,
              conversations,
          }
        : { kind: "no_project" as const, conversations };
}

export interface ConversationEmailUpdateActionService {
    resolve: (
        request: ConversationEmailUpdateActionResolveRequest,
    ) => Promise<ConversationEmailUpdateActionResolveResponse>;
    unsubscribe: (
        request: ConversationEmailUpdateActionUnsubscribeRequest,
    ) => Promise<ConversationEmailUpdateActionUnsubscribeResponse>;
    manageOptOut: (
        request: ConversationEmailUpdateActionManageOptOutRequest,
    ) => Promise<ConversationEmailUpdateActionManageOptOutResponse>;
    submitReport: (
        request: ConversationEmailUpdateActionReportRequest,
    ) => Promise<ConversationEmailUpdateActionReportResponse>;
}

export function hashConversationEmailUpdateActionToken(token: string): string {
    return createHash("sha256").update(token, "utf8").digest("hex");
}

async function loadAction({
    db,
    tokenHash,
    now,
    lock,
}: {
    db: PostgresJsDatabase;
    tokenHash: string;
    now: Date;
    lock: boolean;
}) {
    const query = db
        .select({
            token_id: conversationEmailUpdateActionTokenTable.id,
            attempt_public_id:
                conversationEmailUpdateActionTokenTable.attemptPublicId,
            action: conversationEmailUpdateActionTokenTable.action,
            expires_at: conversationEmailUpdateActionTokenTable.expiresAt,
            recipient_id: conversationEmailUpdateRecipientTable.id,
            recipient_user_id: userTable.id,
            recipient_kind: conversationEmailUpdateRecipientTable.kind,
            update_id: conversationEmailUpdateTable.id,
            update_scope_kind: conversationEmailUpdateTable.scopeKind,
            participant_preference_scope:
                conversationEmailUpdateDeliveryTable.participantPreferenceScope,
            update_project_id: conversationEmailUpdateTable.projectId,
            project_slug: projectTable.slug,
            template: conversationEmailUpdateTable.templateVersion,
            project_title_snapshot:
                conversationEmailUpdateTable.projectTitleSnapshot,
            subject: conversationEmailUpdateTable.subject,
        })
        .from(conversationEmailUpdateActionTokenTable)
        .innerJoin(
            conversationEmailUpdateDeliveryAttemptTable,
            eq(
                conversationEmailUpdateDeliveryAttemptTable.publicId,
                conversationEmailUpdateActionTokenTable.attemptPublicId,
            ),
        )
        .innerJoin(
            conversationEmailUpdateRecipientTable,
            eq(
                conversationEmailUpdateRecipientTable.id,
                conversationEmailUpdateDeliveryAttemptTable.recipientId,
            ),
        )
        .innerJoin(
            userTable,
            and(
                eq(userTable.id, conversationEmailUpdateRecipientTable.userId),
                eq(userTable.isDeleted, false),
            ),
        )
        .innerJoin(
            conversationEmailUpdateDeliveryTable,
            eq(
                conversationEmailUpdateDeliveryTable.id,
                conversationEmailUpdateRecipientTable.deliveryId,
            ),
        )
        .innerJoin(
            conversationEmailUpdateTable,
            eq(
                conversationEmailUpdateTable.id,
                conversationEmailUpdateDeliveryTable.updateId,
            ),
        )
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationEmailUpdateTable.projectId),
        )
        .where(
            and(
                eq(
                    conversationEmailUpdateActionTokenTable.tokenHash,
                    tokenHash,
                ),
                gt(conversationEmailUpdateActionTokenTable.expiresAt, now),
            ),
        )
        .limit(1)
        .$dynamic();
    const rows = lock
        ? await query.for("update", {
              of: conversationEmailUpdateActionTokenTable,
          })
        : await query;
    const row = rows.at(0);
    return row?.template === "subscription-email-v2"
        ? { ...row, project_slug: "project" }
        : row;
}

type ActionRow = NonNullable<Awaited<ReturnType<typeof loadAction>>>;

function hasValidActionBinding(action: ActionRow): boolean {
    switch (action.action) {
        case "report":
            return true;
        case "manage_preferences":
        case "unsubscribe_conversation":
            return action.recipient_kind === "participant";
        case "unsubscribe_project":
            return (
                action.recipient_kind === "participant" &&
                action.participant_preference_scope === "project" &&
                action.update_scope_kind === "listed_project"
            );
    }
}

async function loadRecipientConversations({
    db,
    action,
}: {
    db: PostgresJsDatabase;
    action: ActionRow;
}): Promise<ConversationEmailUpdateActionConversation[]> {
    const rows = await db
        .select({
            conversationId:
                conversationEmailUpdateRecipientConversationTable.conversationId,
            conversationSlugId: conversationTable.slugId,
            title: conversationEmailUpdateConversationTable.conversationTitleSnapshot,
        })
        .from(conversationEmailUpdateRecipientConversationTable)
        .innerJoin(
            conversationEmailUpdateDeliveryAttemptConversationTable,
            and(
                eq(
                    conversationEmailUpdateDeliveryAttemptConversationTable.linkIncluded,
                    true,
                ),
                eq(
                    conversationEmailUpdateDeliveryAttemptConversationTable.attemptPublicId,
                    action.attempt_public_id,
                ),
                eq(
                    conversationEmailUpdateDeliveryAttemptConversationTable.recipientId,
                    conversationEmailUpdateRecipientConversationTable.recipientId,
                ),
                eq(
                    conversationEmailUpdateDeliveryAttemptConversationTable.conversationId,
                    conversationEmailUpdateRecipientConversationTable.conversationId,
                ),
            ),
        )
        .innerJoin(
            conversationEmailUpdateConversationTable,
            and(
                eq(
                    conversationEmailUpdateConversationTable.updateId,
                    conversationEmailUpdateRecipientConversationTable.updateId,
                ),
                eq(
                    conversationEmailUpdateConversationTable.conversationId,
                    conversationEmailUpdateRecipientConversationTable.conversationId,
                ),
            ),
        )
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationEmailUpdateRecipientConversationTable.conversationId,
            ),
        )
        .where(
            and(
                eq(
                    conversationEmailUpdateRecipientConversationTable.recipientId,
                    action.recipient_id,
                ),
                eq(
                    conversationEmailUpdateRecipientConversationTable.updateId,
                    action.update_id,
                ),
            ),
        )
        .orderBy(conversationTable.slugId);
    // A management target must not double as an invitation. Keep legacy
    // links bound to their original slugs; new attempts use local handles.
    return action.template === "subscription-email-v2"
        ? rows.map((row, index) => ({
              ...row,
              conversationSlugId: `~${String(index)}`,
          }))
        : rows;
}

async function loadBoundScope({
    db,
    action,
}: {
    db: PostgresJsDatabase;
    action: ActionRow;
}): Promise<ConversationEmailUpdateActionScope | undefined> {
    const conversations = await loadRecipientConversations({ db, action });
    if (
        conversations.length === 0 &&
        !(
            action.template === "subscription-email-v2" &&
            action.participant_preference_scope === "project"
        )
    )
        return undefined;
    if (action.update_scope_kind === "no_project") {
        const selectedConversations = await db
            .select({
                conversationId:
                    conversationEmailUpdateConversationTable.conversationId,
            })
            .from(conversationEmailUpdateConversationTable)
            .where(
                eq(
                    conversationEmailUpdateConversationTable.updateId,
                    action.update_id,
                ),
            )
            .limit(2);
        if (selectedConversations.length !== 1 || conversations.length !== 1) {
            return undefined;
        }
    }
    const participantPreferenceScope = action.participant_preference_scope;
    return participantPreferenceScope === "project"
        ? {
              kind: "project",
              projectSlug: action.project_slug,
              title: action.project_title_snapshot,
              conversations,
          }
        : { kind: "no_project", conversations };
}

async function lockRecipientUser({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}): Promise<boolean> {
    const rows = await db
        .select({ id: userTable.id })
        .from(userTable)
        .where(and(eq(userTable.id, userId), eq(userTable.isDeleted, false)))
        .for("update");
    return rows.length === 1;
}

async function markTokenUsed({
    db,
    tokenId,
    now,
}: {
    db: PostgresJsDatabase;
    tokenId: bigint;
    now: Date;
}): Promise<void> {
    await db
        .update(conversationEmailUpdateActionTokenTable)
        .set({ lastUsedAt: now })
        .where(eq(conversationEmailUpdateActionTokenTable.id, tokenId));
}

export async function disableProject({
    db,
    userId,
    projectId,
    now,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectId: number;
    now: Date;
}): Promise<void> {
    await db
        .insert(conversationEmailUpdateUserProjectPreferenceTable)
        .values({
            userId,
            projectId,
            enabled: false,
            choiceAt: now,
            choiceSource: "unsubscribe",
        })
        .onConflictDoUpdate({
            target: [
                conversationEmailUpdateUserProjectPreferenceTable.userId,
                conversationEmailUpdateUserProjectPreferenceTable.projectId,
            ],
            set: {
                enabled: false,
                choiceAt: now,
                choiceSource: "unsubscribe",
            },
        });
    await db
        .update(conversationEmailUpdateUserConversationPreferenceTable)
        .set({
            enabled: false,
            choiceAt: now,
            choiceSource: "unsubscribe",
        })
        .where(
            and(
                eq(
                    conversationEmailUpdateUserConversationPreferenceTable.userId,
                    userId,
                ),
                eq(
                    conversationEmailUpdateUserConversationPreferenceTable.enabled,
                    true,
                ),
                exists(
                    db
                        .select({ id: conversationTable.id })
                        .from(conversationTable)
                        .where(
                            and(
                                eq(
                                    conversationTable.id,
                                    conversationEmailUpdateUserConversationPreferenceTable.conversationId,
                                ),
                                eq(conversationTable.projectId, projectId),
                            ),
                        ),
                ),
            ),
        );
}

async function disableConversation({
    db,
    userId,
    conversationId,
    now,
}: {
    db: PostgresJsDatabase;
    userId: string;
    conversationId: number;
    now: Date;
}): Promise<void> {
    await db
        .insert(conversationEmailUpdateUserConversationPreferenceTable)
        .values({
            userId,
            conversationId,
            enabled: false,
            choiceAt: now,
            choiceSource: "unsubscribe",
        })
        .onConflictDoUpdate({
            target: [
                conversationEmailUpdateUserConversationPreferenceTable.userId,
                conversationEmailUpdateUserConversationPreferenceTable.conversationId,
            ],
            set: {
                enabled: false,
                choiceAt: now,
                choiceSource: "unsubscribe",
            },
        });
}

async function disableConversations({
    db,
    userId,
    conversationIds,
    now,
}: {
    db: PostgresJsDatabase;
    userId: string;
    conversationIds: readonly number[];
    now: Date;
}): Promise<void> {
    if (conversationIds.length === 0) return;
    await db
        .insert(conversationEmailUpdateUserConversationPreferenceTable)
        .values(
            conversationIds.map(
                (
                    conversationId,
                ): typeof conversationEmailUpdateUserConversationPreferenceTable.$inferInsert => ({
                    userId,
                    conversationId,
                    enabled: false,
                    choiceAt: now,
                    choiceSource: "unsubscribe",
                }),
            ),
        )
        .onConflictDoUpdate({
            target: [
                conversationEmailUpdateUserConversationPreferenceTable.userId,
                conversationEmailUpdateUserConversationPreferenceTable.conversationId,
            ],
            set: {
                enabled: false,
                choiceAt: now,
                choiceSource: "unsubscribe",
            },
        });
}

export function createConversationEmailUpdateActionService({
    db,
}: {
    db: PostgresJsDatabase;
}): ConversationEmailUpdateActionService {
    return {
        resolve: async (request) => {
            const action = await loadAction({
                db: getPrimaryDatabase(db),
                tokenHash: hashConversationEmailUpdateActionToken(
                    request.token,
                ),
                now: new Date(),
                lock: false,
            });
            if (action === undefined || !hasValidActionBinding(action)) {
                return unavailable;
            }
            if (action.action === "unsubscribe_project") {
                return {
                    success: true,
                    action: "unsubscribe_project",
                    scope: {
                        kind: "project",
                        projectSlug: action.project_slug,
                        title: action.project_title_snapshot,
                    },
                };
            }
            const scope = await loadBoundScope({
                db: getPrimaryDatabase(db),
                action,
            });
            if (scope === undefined) return unavailable;
            if (action.action === "unsubscribe_conversation") {
                return {
                    success: true,
                    action: "unsubscribe_conversation",
                    scope: {
                        kind: "no_project",
                        conversations: scope.conversations.map(
                            (conversation) => ({
                                conversationSlugId:
                                    conversation.conversationSlugId,
                                title: conversation.title,
                            }),
                        ),
                    },
                };
            }
            if (action.action === "manage_preferences") {
                return {
                    success: true,
                    action: "manage_preferences",
                    scope: toPublicScope(scope),
                };
            }
            return {
                success: true,
                action: "report",
                subject: action.subject,
                scope: toPublicScope(scope),
            };
        },

        unsubscribe: async (request) => {
            return await getPrimaryDatabase(db).transaction(async (tx) => {
                const now = new Date();
                const action = await loadAction({
                    db: tx,
                    tokenHash: hashConversationEmailUpdateActionToken(
                        request.token,
                    ),
                    now,
                    lock: true,
                });
                if (
                    action === undefined ||
                    !hasValidActionBinding(action) ||
                    (action.action !== "unsubscribe_project" &&
                        action.action !== "unsubscribe_conversation") ||
                    !(await lockRecipientUser({
                        db: tx,
                        userId: action.recipient_user_id,
                    }))
                ) {
                    return unavailable;
                }
                if (action.action === "unsubscribe_project") {
                    await disableProject({
                        db: tx,
                        userId: action.recipient_user_id,
                        projectId: action.update_project_id,
                        now,
                    });
                } else {
                    const scope = await loadBoundScope({
                        db: tx,
                        action,
                    });
                    if (scope === undefined) return unavailable;
                    await disableConversations({
                        db: tx,
                        userId: action.recipient_user_id,
                        conversationIds: scope.conversations.map(
                            (conversation) => conversation.conversationId,
                        ),
                        now,
                    });
                }
                if (request.reference)
                    await recordEmailReceipt({
                        db: tx,
                        token: request.token,
                        reference: request.reference,
                    });
                await markTokenUsed({ db: tx, tokenId: action.token_id, now });
                return { success: true } as const;
            });
        },

        manageOptOut: async (request) => {
            return await getPrimaryDatabase(db).transaction(async (tx) => {
                const now = new Date();
                const action = await loadAction({
                    db: tx,
                    tokenHash: hashConversationEmailUpdateActionToken(
                        request.token,
                    ),
                    now,
                    lock: true,
                });
                if (
                    action?.action !== "manage_preferences" ||
                    !hasValidActionBinding(action) ||
                    !(await lockRecipientUser({
                        db: tx,
                        userId: action.recipient_user_id,
                    }))
                ) {
                    return unavailable;
                }
                const scope = await loadBoundScope({ db: tx, action });
                if (scope === undefined) return unavailable;
                if (request.target.kind === "project") {
                    if (
                        scope.kind !== "project" ||
                        scope.projectSlug !== request.target.projectSlug
                    ) {
                        return unavailable;
                    }
                    await disableProject({
                        db: tx,
                        userId: action.recipient_user_id,
                        projectId: action.update_project_id,
                        now,
                    });
                } else {
                    const conversationSlugId =
                        request.target.conversationSlugId;
                    const conversation = scope.conversations.find(
                        (item) =>
                            item.conversationSlugId === conversationSlugId,
                    );
                    if (conversation === undefined) return unavailable;
                    await disableConversation({
                        db: tx,
                        userId: action.recipient_user_id,
                        conversationId: conversation.conversationId,
                        now,
                    });
                }
                if (request.reference)
                    await recordEmailReceipt({
                        db: tx,
                        token: request.token,
                        reference: request.reference,
                    });
                await markTokenUsed({ db: tx, tokenId: action.token_id, now });
                return { success: true } as const;
            });
        },

        submitReport: async (request) => {
            return await getPrimaryDatabase(db).transaction(async (tx) => {
                const now = new Date();
                const action = await loadAction({
                    db: tx,
                    tokenHash: hashConversationEmailUpdateActionToken(
                        request.token,
                    ),
                    now,
                    lock: true,
                });
                if (
                    action?.action !== "report" ||
                    !hasValidActionBinding(action) ||
                    !(await lockRecipientUser({
                        db: tx,
                        userId: action.recipient_user_id,
                    }))
                ) {
                    return unavailable;
                }
                const scope = await loadBoundScope({ db: tx, action });
                if (scope === undefined) {
                    return unavailable;
                }
                await tx
                    .insert(conversationEmailUpdateReportTable)
                    .values({
                        recipientId: action.recipient_id,
                        reason: request.reason,
                        details: request.details,
                    })
                    .onConflictDoNothing({
                        target: conversationEmailUpdateReportTable.recipientId,
                    });
                if (request.reference)
                    await recordEmailReceipt({
                        db: tx,
                        token: request.token,
                        reference: request.reference,
                    });
                await markTokenUsed({ db: tx, tokenId: action.token_id, now });
                if (action.recipient_kind === "participant") {
                    // Raw sibling tokens are not stored. Issue only the same
                    // delivery's unsubscribe capability, never preferences access.
                    const token = randomBytes(32).toString("base64url");
                    await tx
                        .insert(conversationEmailUpdateActionTokenTable)
                        .values({
                            tokenHash:
                                hashConversationEmailUpdateActionToken(token),
                            attemptPublicId: action.attempt_public_id,
                            action:
                                scope.kind === "project"
                                    ? "unsubscribe_project"
                                    : "unsubscribe_conversation",
                            createdAt: new Date(
                                Math.floor(now.getTime() / 1000) * 1000,
                            ),
                            expiresAt: new Date(
                                Math.floor(
                                    Math.min(
                                        now.getTime() +
                                            REPORT_UNSUBSCRIBE_TOKEN_TTL_MS,
                                        action.expires_at.getTime(),
                                    ) / 1000,
                                ) * 1000,
                            ),
                        });
                    return {
                        success: true,
                        availableAction: {
                            action: "unsubscribe",
                            token,
                            scope: toPublicScope(scope),
                        },
                    } as const;
                }
                return { success: true } as const;
            });
        },
    };
}
