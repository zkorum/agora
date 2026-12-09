import { GlideClient } from "@valkey/valkey-glide";
import { GenericContainer } from "testcontainers";
import { expect, test } from "vitest";
import {
    listParticipantVisits,
    recordParticipantVisit,
} from "../src/service/participantHistory.js";

const it = test.extend<{ valkey: GlideClient }>({
    valkey: async ({}, use) => {
        const container = await new GenericContainer("valkey/valkey:8-alpine")
            .withExposedPorts(6379)
            .start();
        let client: GlideClient | undefined;
        try {
            client = await GlideClient.createClient({
                addresses: [
                    {
                        host: container.getHost(),
                        port: container.getMappedPort(6379),
                    },
                ],
            });
            await use(client);
        } finally {
            client?.close();
            await container.stop();
        }
    },
});

it("expires each private visit independently, even when other visits are refreshed", async ({
    valkey,
}) => {
    const owner = { valkey, userId: "visitor" };
    const project = { projectSlug: "riverside" };
    const activity = { ...project, conversationSlugId: "sample" };
    await recordParticipantVisit({ ...owner, destination: project });
    // Inspect this isolated database before adding the second destination.
    // Shortening the first TTL makes the 30-day boundary testable today.
    const projectKey = await valkey.randomKey();
    if (!projectKey) throw new Error("Missing stored visit");
    const ttl = await valkey.ttl(projectKey);
    expect(ttl).toBeGreaterThan(2_591_990);
    expect(ttl).toBeLessThanOrEqual(2_592_000);
    await valkey.expire(projectKey, 60);
    await Promise.all([
        recordParticipantVisit({ ...owner, destination: activity }),
        recordParticipantVisit({ ...owner, destination: activity }),
    ]);
    expect(await valkey.ttl(projectKey)).toBeLessThanOrEqual(60);
    expect((await listParticipantVisits(owner)).visits).toHaveLength(2);
    expect(
        (await listParticipantVisits({ valkey, userId: "another" })).visits,
    ).toEqual([]);
    await recordParticipantVisit({ ...owner, destination: project });
    expect(await valkey.ttl(projectKey)).toBeGreaterThan(2_591_990);
    await valkey.expire(projectKey, 0);
    expect((await listParticipantVisits(owner)).visits).toEqual([
        { ...activity, visitedAt: expect.any(Number) },
    ]);
}, 60_000);

it("orders and evicts by visit order when the clock ties or goes backwards", async ({
    valkey,
}) => {
    const owner = { valkey, userId: "visitor" };
    // Two entries from the timestamp-only format share the same millisecond.
    // Moving the clock backwards makes relying on wall time fail deterministically.
    const previousTime = Date.now() + 60_000;
    await valkey.mset({
        "participant-history:{visitor}:0": JSON.stringify({
            projectSlug: "first",
            visitedAt: previousTime,
        }),
        "participant-history:{visitor}:1": JSON.stringify({
            projectSlug: "second",
            visitedAt: previousTime,
        }),
    });
    const names = Array.from({ length: 49 }, (_, i) => `item-${String(i)}`);
    for (const projectSlug of ["first", ...names]) {
        await recordParticipantVisit({
            ...owner,
            destination: { projectSlug },
        });
    }
    const { visits } = await listParticipantVisits(owner);
    expect(visits.map(({ projectSlug }) => projectSlug)).toEqual([
        ...names.toReversed(),
        "first",
    ]);
    expect(visits.every(({ visitedAt }) => visitedAt < previousTime)).toBe(
        true,
    );
}, 60_000);
