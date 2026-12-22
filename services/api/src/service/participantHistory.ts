import { resolveHistory } from "./historyPresentation.js";
import { randomUUID } from "node:crypto";
import { Script, TimeUnit } from "@valkey/valkey-glide";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { httpErrors } from "@fastify/sensible";
import { Dto } from "@/shared/types/dto.js";
import { projectAddressSchema } from "@/shared/types/project-links.js";
import { projectContentTable, userTable } from "@/shared-backend/schema.js";
import { resolveProjectLink } from "./projectLinks.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { conversationTable, projectTable } from "@/shared-backend/schema.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { zodSlugId } from "@/shared/types/zod.js";

import {
    visitKey,
    visitIndex,
    visitWriteToken,
    visitRetentionSeconds as retentionSeconds,
} from "@/shared-backend/participantVisits.js";
const visitedAtSchema = z.number().int().nonnegative();
const projectVisit = z.strictObject({
    kind: z.literal("project"),
    projectId: z.number().int().positive(),
    projectAddress: projectAddressSchema,
});
const activityVisit = z.strictObject({
    kind: z.literal("activity"),
    conversationSlugId: zodSlugId.min(1),
});
const storedVisitSchema = z.discriminatedUnion("kind", [
    projectVisit.extend({ visitedAt: visitedAtSchema }),
    activityVisit.extend({ visitedAt: visitedAtSchema }),
]);

const recordVisit = new Script(`
if redis.call('GET',KEYS[3]) ~= ARGV[3] then return -1 end
local time = redis.call('TIME')
local now = tonumber(time[1])*1000000+tonumber(time[2])
local ttl = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-ttl*1000000)
local newest = redis.call('ZREVRANGE',KEYS[1],0,0,'WITHSCORES')
local order = math.max(now,(tonumber(newest[2]) or 0)+1)
local visit = cjson.decode(ARGV[1])
visit.visitedAt = math.floor(now/1000)
redis.call('SET',KEYS[2],cjson.encode(visit),'EX',ttl)
redis.call('ZADD',KEYS[1],order,KEYS[2])
redis.call('EXPIRE',KEYS[1],ttl)
return visit.visitedAt
`);
const removeUnchangedVisits = new Script(`
for i=2,#KEYS do
    if redis.call('GET',KEYS[i]) == ARGV[i-1] then
        redis.call('DEL',KEYS[i])
        redis.call('ZREM',KEYS[1],KEYS[i])
    end
end
return 0
`);
interface ParticipantHistoryParams {
    valkey: Valkey;
    userId: string;
}

export async function recordParticipantVisit({
    db,
    valkey,
    userId,
    destination: visit,
}: ParticipantHistoryParams & {
    db: PostgresJsDatabase;
    destination: z.infer<typeof projectVisit> | z.infer<typeof activityVisit>;
}) {
    const tokenKey = visitWriteToken(userId);
    const proposedToken = randomUUID();
    const token = await valkey.set(tokenKey, proposedToken, {
        conditionalSet: "onlyIfDoesNotExist",
        returnOldValue: true,
        expiry: { type: TimeUnit.Seconds, count: 30 },
    });
    const activeUsers = await getPrimaryDatabase(db)
        .select({ id: userTable.id })
        .from(userTable)
        .where(
            and(
                eq(userTable.id, userId),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
            ),
        );
    if (activeUsers.length === 0) return undefined;
    const key = visitKey({
        userId,
        destination:
            visit.kind === "activity"
                ? `activity:${visit.conversationSlugId}`
                : `project:${String(visit.projectId)}`,
    });
    const keys = [visitIndex(userId), key, tokenKey];
    const visitedAt = await valkey.invokeScript(recordVisit, {
        keys,
        args: [
            JSON.stringify(visit),
            String(retentionSeconds),
            token ?? proposedToken,
        ],
    });
    if (visitedAt === -1) return undefined;
    return visitedAtSchema.parse(visitedAt);
}

interface VisitContext {
    db: PostgresJsDatabase;
    userId: string;
    valkey: Valkey | undefined;
}
export async function saveAccountVisit({
    db,
    userId,
    valkey,
    target,
}: VisitContext & { target: z.infer<typeof Dto.participantVisit> }) {
    if (!valkey) return { confirmed: false };
    const primary = getPrimaryDatabase(db);
    let destination: z.infer<typeof activityVisit> | z.infer<typeof projectVisit>;
    if (target.kind === "activity") {
        const rows = await primary
            .select({ id: conversationTable.id })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .innerJoin(projectContentTable, activeProjectContent)
            .where(
                and(
                    publishedConversation,
                    eq(conversationTable.slugId, target.conversationSlugId),
                ),
            );
        if (!rows.length) return { confirmed: false };
        destination = target;
    } else {
        const project = await resolveProjectLink({
            db: primary,
            reference: target.projectAddress,
            expectedIdentity: target.projectIdentity,
        });
        if (!project) return { confirmed: false };
        destination = {
            kind: "project",
            projectAddress: target.projectAddress,
            projectId: project.projectId,
        };
    }
    const visitedAt = await recordParticipantVisit({
        db: primary,
        userId,
        valkey,
        destination,
    });
    return { confirmed: visitedAt !== undefined };
}

export async function accountVisits({
    db,
    userId,
    valkey,
    request,
}: VisitContext & { request: z.infer<typeof Dto.participantHistoryRequest> }) {
    if (!valkey) throw httpErrors.serviceUnavailable();
    const history = await listParticipantVisits({
        db,
        valkey,
        userId,
        before: request.before,
    });
    const visits = await resolveHistory({
        db,
        userId,
        language: request.language ?? "en",
        destinations: history.visits,
    });
    return { visits, next: history.next };
}

export async function listParticipantVisits({
    db,
    valkey,
    userId,
    before,
}: ParticipantHistoryParams & { db: PostgresJsDatabase; before?: number }) {
    const pageSize = 40;
    const index = visitIndex(userId);
    const members = await valkey.zrangeWithScores(
        index,
        {
            type: "byScore",
            start: {
                value: before ?? Number.MAX_SAFE_INTEGER,
                isInclusive: false,
            },
            end: {
                value: (Date.now() - retentionSeconds * 1000) * 1000,
                isInclusive: false,
            },
            limit: { offset: 0, count: pageSize + 1 },
        },
        { reverse: true },
    );
    const next =
        members.length > pageSize ? members.at(pageSize - 1)?.score : undefined;
    const keys = members
        .slice(0, pageSize)
        .map((entry) => entry.element.toString());
    const values = keys.length ? await valkey.mget(keys) : [];
    const entries = keys.flatMap((key, index) => {
        const value = values[index]?.toString();
        if (!value) return [];
        try {
            const visit = storedVisitSchema.parse(JSON.parse(value));
            return [{ key, value, visit }];
        } catch {
            return [];
        }
    });
    if (!entries.length) return { visits: [], next };
    const projectIds = new Set<number>();
    const conversationSlugIds = new Set<string>();
    for (const { visit } of entries) {
        if (visit.kind === "project") projectIds.add(visit.projectId);
        else conversationSlugIds.add(visit.conversationSlugId);
    }

    const primary = getPrimaryDatabase(db);
    const deleted = await primary
        .select({
            projectId: projectTable.id,
            conversationSlugId: sql<string | null>`null`.as(
                "conversation_slug_id",
            ),
        })
        .from(projectTable)
        .where(
            and(
                inArray(projectTable.id, [...projectIds]),
                isNotNull(projectTable.deletedAt),
            ),
        )
        .unionAll(
            primary
                .select({
                    projectId: projectTable.id,
                    conversationSlugId: conversationTable.slugId,
                })
                .from(conversationTable)
                .innerJoin(
                    projectTable,
                    eq(conversationTable.projectId, projectTable.id),
                )
                .where(
                    and(
                        inArray(conversationTable.slugId, [
                            ...conversationSlugIds,
                        ]),
                        or(
                            isNotNull(projectTable.deletedAt),
                            isNotNull(conversationTable.deletedAt),
                            // Older conversation deletions cleared the content pointer.
                            and(
                                eq(conversationTable.isImporting, false),
                                isNull(conversationTable.currentContentId),
                            ),
                        ),
                    ),
                ),
        );
    const deletedProjects = new Set<number>();
    const deletedConversations = new Set<string>();
    for (const { projectId, conversationSlugId } of deleted) {
        if (conversationSlugId === null) deletedProjects.add(projectId);
        else deletedConversations.add(conversationSlugId);
    }

    const removed = [];
    const visits = [];
    for (const entry of entries) {
        const { visit } = entry;
        const isDeleted =
            visit.kind === "project"
                ? deletedProjects.has(visit.projectId)
                : deletedConversations.has(visit.conversationSlugId);
        if (isDeleted) removed.push(entry);
        else visits.push(visit);
    }
    if (removed.length > 0) {
        try {
            await valkey.invokeScript(removeUnchangedVisits, {
                keys: [index, ...removed.map(({ key }) => key)],
                args: removed.map(({ value }) => value),
            });
        } catch {
            // A cleanup failure cannot make a deleted visit visible. A later
            // read retries cleanup if the visits have not expired.
        }
    }
    return { visits, next };
}
