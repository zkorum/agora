import { Script } from "@valkey/valkey-glide";
import { z } from "zod";
import type { Valkey } from "@/shared-backend/valkey.js";
import { zodProjectSlug, zodSlugId } from "@/shared/types/zod.js";

const retentionSeconds = 30 * 24 * 60 * 60;
const visitLimit = 50;
const destinationSchema = z.strictObject({
    projectSlug: zodProjectSlug,
    conversationSlugId: zodSlugId.min(1).optional(),
});
const visitedAtSchema = z.number().int().nonnegative();
const storedVisitSchema = destinationSchema.extend({
    visitedAt: visitedAtSchema,
    // Older entries used the wall-clock timestamp for both display and ordering.
    order: z.number().int().nonnegative().optional(),
});

// Each slot expires independently, including while the account is inactive.
// The bounded MGET avoids scanning other users' keys or retaining a second
// index of expired destinations. Braces co-locate one user's slots in Valkey.
function visitKeys(userId: string) {
    return Array.from(
        { length: visitLimit },
        (_, slot) => `participant-history:{${userId}}:${String(slot)}`,
    );
}

const recordVisit = new Script(`
local visits = redis.call('MGET', unpack(KEYS))
local available, oldest, oldestOrder
local newestOrder = 0
for slot, value in ipairs(visits) do
    if value then
        local visit = cjson.decode(value)
        local order = visit.order or visit.visitedAt
        newestOrder = math.max(newestOrder, order)
        if visit.projectSlug == ARGV[1] and (visit.conversationSlugId or '') == ARGV[2] then
            available = slot
        end
        if not oldestOrder or order < oldestOrder then
            oldest, oldestOrder = slot, order
        end
    elseif not available then
        available = slot
    end
end
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
-- Wall time is for display; ties and clock adjustments cannot reverse a write.
local visit = {projectSlug = ARGV[1], visitedAt = now, order = math.max(now, newestOrder + 1)}
if ARGV[2] ~= '' then visit.conversationSlugId = ARGV[2] end
redis.call('SET', KEYS[available or oldest], cjson.encode(visit), 'EX', ARGV[3])
return now
`);

interface ParticipantHistoryParams {
    valkey: Valkey;
    userId: string;
}

export async function recordParticipantVisit({
    valkey,
    userId,
    destination,
}: ParticipantHistoryParams & {
    destination: z.infer<typeof destinationSchema>;
}) {
    const visit = destinationSchema.parse(destination);
    const visitedAt = await valkey.invokeScript(recordVisit, {
        keys: visitKeys(userId),
        args: [
            visit.projectSlug,
            visit.conversationSlugId ?? "",
            String(retentionSeconds),
        ],
    });
    return visitedAtSchema.parse(visitedAt);
}

export async function listParticipantVisits({
    valkey,
    userId,
}: ParticipantHistoryParams) {
    const values = await valkey.mget(visitKeys(userId));
    const stored = values.flatMap((value) =>
        value === null
            ? []
            : [storedVisitSchema.parse(JSON.parse(value.toString()))],
    );
    stored.sort((a, b) => (b.order ?? b.visitedAt) - (a.order ?? a.visitedAt));
    return {
        visits: stored.map(({ order: _order, ...visit }) => visit),
    };
}
