import { httpErrors } from "@fastify/sensible";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { readKnownActivities } from "@/shared-backend/activityParticipation.js";
import { visitKey } from "@/shared-backend/participantVisits.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import {
    conversationTable as conversation,
    conversationContentTable as content,
    conversationLinkTable as link,
    projectTable,
} from "@/shared-backend/schema.js";
import { publishedConversation } from "./participantConversationAccess.js";
import { resolveProjectLink } from "./projectLinks.js";

interface SequenceMember {
    id: number;
    sourceId: number | null;
}

export function reachableConversations({
    members,
    known,
}: {
    members: readonly SequenceMember[];
    known: ReadonlySet<number>;
}) {
    const adjacent = new Map<number, number[]>();
    for (const { id } of members) adjacent.set(id, []);
    for (const { id, sourceId } of members) {
        if (sourceId === null || !adjacent.has(sourceId)) continue;
        adjacent.get(id)?.push(sourceId);
        adjacent.get(sourceId)?.push(id);
    }
    const reachable = new Set(known);
    for (const id of reachable) {
        for (const neighbor of adjacent.get(id) ?? []) reachable.add(neighbor);
    }
    return reachable;
}

export async function fetchProjectNavigation({
    db,
    readerId,
    valkey,
    request,
}: {
    db: PostgresJsDatabase;
    readerId: string | undefined;
    valkey: Valkey | undefined;
    request: z.infer<typeof Dto.projectNavigationRequest>;
}): Promise<z.infer<typeof Dto.projectNavigationResponse>> {
    const { members, participated } = await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const project = await resolveProjectLink({
                db: tx,
                reference: request.projectAddress,
                expectedIdentity: request.expectedIdentity,
            });
            if (!project) throw httpErrors.notFound("Project not found");
            const { projectId } = project;
            const members = await tx
                .select({
                    id: conversation.id,
                    sourceId: link.sourceConversationId,
                    sourceVersion: content.publicId,
                    conversationSlugId: conversation.slugId,
                })
                .from(conversation)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, conversation.projectId),
                )
                .innerJoin(
                    content,
                    eq(content.id, conversation.currentContentId),
                )
                .leftJoin(link, eq(link.targetConversationId, conversation.id))
                .where(
                    and(
                        publishedConversation,
                        eq(conversation.projectId, projectId),
                    ),
                );
            const participated = readerId
                ? await readKnownActivities({
                      db: tx,
                      userId: readerId,
                      ids: [],
                      projectIds: [projectId],
                  })
                : [];
            return { members, participated };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
    const visits =
        readerId && valkey && members.length
            ? await valkey.mget(
                  members.map(({ conversationSlugId }) =>
                      visitKey({
                          userId: readerId,
                          destination: `activity:${conversationSlugId}`,
                      }),
                  ),
              )
            : [];
    const opened = new Set(request.conversationSlugIds);
    const known = new Set(participated.map(({ id }) => id));
    for (const [index, member] of members.entries()) {
        if (visits[index] || opened.has(member.conversationSlugId))
            known.add(member.id);
    }
    const reachable = reachableConversations({ members, known });
    return {
        matches: members.flatMap(({ id, conversationSlugId, sourceVersion }) =>
            reachable.has(id) ? [{ conversationSlugId, sourceVersion }] : [],
        ),
    };
}
