import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationTable as conversation,
    participantModerationTable as decision,
} from "@/shared-backend/schema.js";

export type ParticipationAction =
    | "contribution"
    | "vote"
    | "survey"
    | "withdraw";
type Restriction = NonNullable<typeof decision.$inferSelect.restriction>;

export class ParticipantRestricted extends Error {
    readonly statusCode = 403;
    constructor(readonly restriction: Restriction) {
        super("Participant restricted");
    }
}

export function restrictedParticipation({
    db,
    userId,
    action,
}: {
    db: PostgresJsDatabase;
    userId: string;
    action: ParticipationAction;
}) {
    const strongest = db
        .select({ restriction: decision.restriction })
        .from(decision)
        .where(
            and(
                eq(decision.userId, userId),
                isNull(decision.liftedAt),
                isNotNull(decision.restriction),
                action === "contribution"
                    ? undefined
                    : eq(decision.restriction, "all"),
                or(
                    and(
                        eq(decision.projectWide, true),
                        eq(decision.projectId, conversation.projectId),
                    ),
                    and(
                        eq(decision.projectWide, false),
                        eq(decision.conversationId, conversation.id),
                    ),
                ),
            ),
        )
        .orderBy(decision.restriction)
        .limit(1);
    return sql<Restriction | null>`${strongest}`;
}

export async function participationRestriction({
    db,
    conversationId,
    userId,
    action,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    userId: string;
    action: "contribution" | "survey";
}) {
    const primary = getPrimaryDatabase(db);
    const rows = await primary
        .select({
            restriction: restrictedParticipation({
                db: primary,
                userId,
                action,
            }),
        })
        .from(conversation)
        .where(eq(conversation.id, conversationId));
    return rows.at(0)?.restriction ?? undefined;
}

export async function requireParticipationAllowed(
    input: Parameters<typeof participationRestriction>[0],
) {
    const restriction = await participationRestriction(input);
    if (restriction) throw new ParticipantRestricted(restriction);
}
