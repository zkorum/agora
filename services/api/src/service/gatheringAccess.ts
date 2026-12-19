import { httpErrors } from "@fastify/sensible";
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationTable,
    projectTable,
    userTable,
    deviceTable,
    gatheringConfigTable,
    gatheringFieldTable,
    gatheringResponseTable,
} from "@/shared-backend/schema.js";
import { gatheringResponseFormat } from "@/shared/gathering.js";
import type { Dto } from "@/shared/types/dto.js";
import { resolveConversationParticipationMode } from "@/shared/participationMode.js";
import { getDeviceStatus, getPersonalizationUserId } from "./authUtil.js";
import { projectListedForDiscovery } from "./conversationDiscovery.js";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";
import {
    gatheringOwnResponseCondition,
    gatheringProjectCapabilityCondition,
    gatheringResponseEligibility,
    gatheringResponseEligibleForCopy,
} from "./gatheringEligibility.js";

/** Account -> device -> conversation matches deletion and identity merge. */
export async function lockGatheringIdentity({
    tx,
    didWrite,
    forUpdate = false,
}: {
    tx: PostgresTransaction;
    didWrite: string | undefined;
    forUpdate?: boolean;
}) {
    if (didWrite === undefined) return undefined;
    const observed = (
        await tx
            .select({ userId: deviceTable.userId })
            .from(deviceTable)
            .where(eq(deviceTable.didWrite, didWrite))
    ).at(0);
    if (observed === undefined) return undefined;
    const account = (
        await tx
            .select({ id: userTable.id })
            .from(userTable)
            .where(
                and(
                    eq(userTable.id, observed.userId),
                    eq(userTable.isDeleted, false),
                    isNull(userTable.authRestrictedAt),
                ),
            )
            .for(forUpdate ? "no key update" : "share")
    ).at(0);
    if (account === undefined)
        throw httpErrors.unauthorized("Account unavailable");
    const device = (
        await tx
            .select({ userId: deviceTable.userId })
            .from(deviceTable)
            .where(eq(deviceTable.didWrite, didWrite))
            .for("share")
    ).at(0);
    if (device?.userId !== account.id)
        throw httpErrors.conflict("Identity changed");
    const identity = await getDeviceStatus({
        db: tx,
        didWrite,
        now: new Date(),
    });
    if (!identity.isKnown || (identity.isRegistered && !identity.isLoggedIn))
        return undefined;
    return identity;
}

export async function lockGatheringConversation({
    tx,
    conversationSlugId,
    accessMode,
}: {
    tx: PostgresTransaction;
    conversationSlugId: string;
    accessMode: "read" | "write" | "snapshot";
}) {
    const query = tx
        .select()
        .from(conversationTable)
        .where(eq(conversationTable.slugId, conversationSlugId));
    const conversation = (
        await (accessMode === "snapshot"
            ? query
            : query.for(accessMode === "read" ? "share" : "no key update"))
    ).at(0);
    if (
        conversation?.currentContentId == null ||
        conversation.deletedAt !== null ||
        conversation.isImporting ||
        conversation.conversationType !== "gathering" ||
        conversation.gatheringConfigId === null
    )
        throw httpErrors.notFound("Gathering not found");
    const project = (
        await tx
            .select({
                participationMode: projectTable.participationMode,
                isListedForDiscovery: projectListedForDiscovery(),
            })
            .from(projectTable)
            .where(
                and(
                    eq(projectTable.id, conversation.projectId),
                    isNull(projectTable.deletedAt),
                ),
            )
    ).at(0);
    if (project === undefined) throw httpErrors.notFound("Gathering not found");
    const config = (
        await tx
            .select()
            .from(gatheringConfigTable)
            .where(eq(gatheringConfigTable.id, conversation.gatheringConfigId))
    ).at(0);
    if (config === undefined) throw httpErrors.notFound("Gathering not found");
    return {
        ...conversation,
        currentContentId: conversation.currentContentId,
        isIndexed: conversation.isIndexed && project.isListedForDiscovery,
        participationMode: resolveConversationParticipationMode({
            source: conversation.participationModeSettingsSource,
            participationMode: conversation.participationMode,
            projectParticipationMode: project.participationMode,
        }),
        config,
    };
}

export async function getGatheringPermissions({
    tx,
    userId,
    projectId,
    projectOnly = false,
}: {
    tx: PostgresTransaction;
    userId: string | undefined;
    projectId: number;
    projectOnly?: boolean;
}) {
    const account =
        userId === undefined
            ? undefined
            : (
                  await tx
                      .select({
                          isSiteModerator: userTable.isSiteModerator,
                          canEdit: gatheringProjectCapabilityCondition({
                              db: tx,
                              userId,
                              projectId,
                              capabilities: ["conversation_edit"],
                          }).mapWith(Boolean),
                          canModerate: gatheringProjectCapabilityCondition({
                              db: tx,
                              userId,
                              projectId,
                              capabilities: ["conversation_moderate"],
                          }).mapWith(Boolean),
                      })
                      .from(userTable)
                      .where(
                          and(
                              eq(userTable.id, userId),
                              eq(userTable.isDeleted, false),
                              isNull(userTable.authRestrictedAt),
                          ),
                      )
              ).at(0);
    return {
        canEdit: account?.canEdit === true,
        canModerate:
            account?.canModerate === true ||
            (!projectOnly && account?.isSiteModerator === true),
        isSiteModerator: !projectOnly && account?.isSiteModerator === true,
    };
}

export async function readGatheringFormat({
    tx,
    configId,
}: {
    tx: PostgresTransaction;
    configId: number;
}) {
    const fields = await tx
        .select({
            fieldId: gatheringFieldTable.id,
            label: gatheringFieldTable.label,
            required: gatheringFieldTable.required,
            characterLimit: gatheringFieldTable.characterLimit,
        })
        .from(gatheringFieldTable)
        .where(eq(gatheringFieldTable.configId, configId))
        .orderBy(gatheringFieldTable.position);
    return gatheringResponseFormat.parse(fields);
}

export async function loadGatheringContext({
    tx,
    didWrite,
    conversationSlugId,
    accessMode,
}: {
    tx: PostgresTransaction;
    didWrite: string | undefined;
    conversationSlugId: string;
    accessMode: "read" | "write";
}) {
    const identity = await lockGatheringIdentity({ tx, didWrite });
    const conversation = await lockGatheringConversation({
        tx,
        conversationSlugId,
        accessMode,
    });
    const userId = identity?.userId;
    const access = await getGatheringPermissions({
        tx,
        userId,
        projectId: conversation.projectId,
    });
    return { conversation, userId, access };
}

async function snapshotReaderId({
    tx,
    didWrite,
}: {
    tx: PostgresTransaction;
    didWrite: string | undefined;
}) {
    if (didWrite === undefined) return undefined;
    // Preserve the locked path's distinction between an unknown device and an
    // unavailable account. Both reads see the same device-to-account binding.
    const device = (
        await tx
            .select({ accountId: userTable.id })
            .from(deviceTable)
            .leftJoin(
                userTable,
                and(
                    eq(userTable.id, deviceTable.userId),
                    eq(userTable.isDeleted, false),
                    isNull(userTable.authRestrictedAt),
                ),
            )
            .where(eq(deviceTable.didWrite, didWrite))
    ).at(0);
    if (!device) return undefined;
    if (device.accountId === null)
        throw httpErrors.unauthorized("Account unavailable");
    return getPersonalizationUserId(
        await getDeviceStatus({ db: tx, didWrite, now: new Date() }),
    );
}

/** Authorize each collection read on the primary in the same snapshot as its
 * counts, response versions and translations, without blocking new saves. */
export async function readGatheringCollection<T>({
    db,
    didWrite,
    conversationSlugId,
    read,
}: {
    db: PostgresJsDatabase;
    didWrite: string | undefined;
    conversationSlugId: string;
    read: (context: {
        tx: PostgresTransaction;
        conversation: Awaited<ReturnType<typeof lockGatheringConversation>>;
        userId: string | undefined;
    }) => Promise<T>;
}) {
    const primary = getPrimaryDatabase(db);
    // A savepoint cannot upgrade its caller's isolation. Retain the original
    // lifecycle locks when reading inside an existing transaction.
    const nested = "rollback" in primary;
    return await primary.transaction(
        async (tx) => {
            const userId = nested
                ? (await lockGatheringIdentity({ tx, didWrite }))?.userId
                : await snapshotReaderId({ tx, didWrite });
            const conversation = await lockGatheringConversation({
                tx,
                conversationSlugId,
                accessMode: nested ? "read" : "snapshot",
            });
            return await read({ tx, conversation, userId });
        },
        nested
            ? undefined
            : { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export function gatheringPublicCollectionRestriction(
    conversation: Awaited<ReturnType<typeof lockGatheringConversation>>,
): "while_closed" | "facilitators_only" | undefined {
    const visibility = conversation.communityResultsVisibility;
    return visibility === null
        ? conversation.config.responseVisibility === "facilitators"
            ? "facilitators_only"
            : undefined
        : getCommunityResultsRestriction({
              visibility,
              isClosed: conversation.isClosed,
          });
}

export function gatheringPublicCollectionVisible(
    conversation: Awaited<ReturnType<typeof lockGatheringConversation>>,
): boolean {
    return gatheringPublicCollectionRestriction(conversation) === undefined;
}

export function publicGatheringResponseCondition({
    tx,
    conversation,
}: {
    tx: PostgresTransaction;
    conversation: Awaited<ReturnType<typeof lockGatheringConversation>>;
}) {
    if (!gatheringPublicCollectionVisible(conversation)) return undefined;
    return and(
        eq(gatheringResponseTable.conversationId, conversation.id),
        eq(gatheringResponseTable.configId, conversation.config.id),
        gatheringResponseEligibleForCopy(tx),
    );
}

export async function gatheringListCondition({
    tx,
    conversation,
    userId,
    view,
}: {
    tx: PostgresTransaction;
    conversation: Awaited<ReturnType<typeof lockGatheringConversation>>;
    userId: string | undefined;
    view: z.infer<typeof Dto.gatheringListRequest>["view"];
}) {
    if (view === "public")
        return publicGatheringResponseCondition({ tx, conversation });
    const access = await getGatheringPermissions({
        tx,
        userId,
        projectId: conversation.projectId,
    });
    const visible = gatheringResponseVisibilityCondition({
        tx,
        conversation,
        userId,
        access,
    });
    switch (view) {
        case "own":
            return and(visible, gatheringOwnResponseCondition(userId));
        case "moderation":
            return and(visible, isNotNull(gatheringResponseTable.moderation));
        case "active":
            return and(visible, isNull(gatheringResponseTable.moderation));
    }
}

export function gatheringResponseVisibilityCondition({
    tx,
    conversation,
    userId,
    access,
    moderating = false,
}: Awaited<ReturnType<typeof loadGatheringContext>> & {
    tx: PostgresTransaction;
    moderating?: boolean;
}) {
    return and(
        eq(gatheringResponseTable.conversationId, conversation.id),
        // This equality lets scoped pagination use the existing (config_id, id) index.
        eq(gatheringResponseTable.configId, conversation.config.id),
        gatheringResponseEligibility(tx),
        gatheringPublicCollectionVisible(conversation)
            ? undefined
            : or(
                  gatheringOwnResponseCondition(userId),
                  gatheringProjectCapabilityCondition({
                      db: tx,
                      userId,
                      projectId: conversation.projectId,
                      capabilities: [
                          "conversation_edit",
                          "conversation_moderate",
                      ],
                  }),
              ),
        access.isSiteModerator || (moderating && access.canModerate)
            ? undefined
            : or(
                  isNull(gatheringResponseTable.moderation),
                  eq(gatheringResponseTable.moderation, "move"),
              ),
    );
}
