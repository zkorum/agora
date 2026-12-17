import { AsyncLocalStorage } from "node:async_hooks";
import { httpErrors } from "@fastify/sensible";
import { z } from "zod";

// Scope the signed expectation to this request, including device lookups
// repeated inside a write transaction after waiting for a lifecycle lock.
const context = new AsyncLocalStorage<{ didWrite?: string; userId?: string }>();
const actor = z.object({ expectedUserId: z.uuid() });

export function withActorContext(next: () => void) {
    context.run({}, next);
}

export function bindExpectedActor({
    didWrite,
    facts,
}: {
    didWrite: string;
    facts: readonly unknown[];
}) {
    const request = context.getStore();
    if (!request) return;
    for (const fact of facts) {
        const parsed = actor.safeParse(fact);
        if (parsed.success) {
            request.didWrite = didWrite;
            request.userId = parsed.data.expectedUserId;
        }
    }
}

export function checkExpectedActor({
    didWrite,
    userId,
}: {
    didWrite: string;
    userId: string | undefined;
}) {
    const request = context.getStore();
    if (request?.didWrite === didWrite && request.userId !== userId)
        throw httpErrors.unauthorized("Session changed");
}
