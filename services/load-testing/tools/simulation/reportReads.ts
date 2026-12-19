import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import * as api from "../../../app/src/lib/api/generated/zod.gen.ts";
import type { Post } from "../../src/participation/client.ts";
import type { Activity, Project } from "../../src/participation/plan.ts";
import type { stack } from "./stack.ts";

type Target = Awaited<ReturnType<ReturnType<typeof stack>["start"]>>;

function reportReads({ method, conversationSlugId }: Activity) {
    const body = { conversationSlugId };
    switch (method) {
        case "mapping":
            return {
                participant: (post: Post) =>
                    post(
                        "conversation/participant/mapping/report",
                        body,
                        api.zPostApiV1ConversationParticipantMappingReportResponse,
                        "public",
                    ),
                facilitator: (post: Post) =>
                    post(
                        "conversation/management/mapping/report",
                        body,
                        api.zPostApiV1ConversationManagementMappingReportResponse,
                    ),
            };
        case "gathering":
            return {
                participant: (post: Post) =>
                    post(
                        "gathering/responses/list",
                        { ...body, view: "public", limit: 100 },
                        api.zPostApiV1GatheringResponsesListResponse,
                        "public",
                    ),
                facilitator: (post: Post) =>
                    post(
                        "conversation/management/gathering/responses",
                        { ...body, view: "analysis" },
                        api.zPostApiV1ConversationManagementGatheringResponsesResponse,
                    ),
            };
        case "qv":
            return {
                participant: (post: Post) =>
                    post(
                        "conversation/participant/qv/results",
                        body,
                        api.zPostApiV1ConversationParticipantQvResultsResponse,
                        "public",
                    ),
                facilitator: (post: Post) =>
                    post(
                        "conversation/management/qv/results",
                        body,
                        api.zPostApiV1ConversationManagementQvResultsResponse,
                    ),
            };
        case "pairwise":
        case "bws":
            return {
                participant: (post: Post) =>
                    post(
                        "conversation/participant/comparisons/report",
                        body,
                        api.zPostApiV1ConversationParticipantComparisonsReportResponse,
                        "public",
                    ),
                facilitator: (post: Post) =>
                    post(
                        "conversation/management/comparisons/report",
                        body,
                        api.zPostApiV1ConversationManagementComparisonsReportResponse,
                    ),
            };
    }
}

// Keep the request mix fixed on the first project as dataset size increases.
export function profileReportReads({
    directory,
    project,
    post,
    participant,
    sampleDatabase,
    signal,
    repetitions,
}: {
    directory: string;
    project: Project & { projectSlugId: string };
    post: Post;
    participant: Post;
    sampleDatabase: Target["sampleDatabase"];
    signal: AbortSignal;
    repetitions: number;
}) {
    const reports = project.activities.map((activity) => ({
        ...activity,
        ...reportReads(activity),
    }));
    const samples: Awaited<ReturnType<typeof measure>>[] = [];
    const file = join(directory, "reads.json");
    async function measure<T>({
        phase,
        run,
    }: {
        phase: string;
        run: () => Promise<T>;
    }) {
        const before = await sampleDatabase();
        const result = await run();
        const after = await sampleDatabase();
        if (after.evictions !== before.evictions)
            throw new Error("Statement counters evicted during read profiling");
        return {
            phase,
            result,
            elapsedMs: after.time - before.time,
            cpuMs: after.cpuMs - before.cpuMs,
            calls: after.calls - before.calls,
            plans: after.plans - before.plans,
            appearanceCalls: after.appearanceCalls - before.appearanceCalls,
            selectionCalls: after.selectionCalls - before.selectionCalls,
            selectionPlanMs: after.selectionPlanMs - before.selectionPlanMs,
            planMs: after.planMs - before.planMs,
            execMs: after.execMs - before.execMs,
            rows: after.rows - before.rows,
            hits: after.hits - before.hits,
            reads: after.reads - before.reads,
            walBytes: after.walBytes - before.walBytes,
        };
    }

    async function duringLoad<T>(load: () => Promise<T>) {
        samples.push(
            await measure({
                phase: "idle",
                run: () => wait(5000, undefined, { signal }),
            }),
        );
        const mixed = await measure({
            phase: "mixed",
            async run() {
                const done = new AbortController();
                async function participate() {
                    try {
                        return await load();
                    } finally {
                        done.abort();
                    }
                }
                async function watch() {
                    let reads = 0;
                    const stop = AbortSignal.any([signal, done.signal]);
                    while (!done.signal.aborted) {
                        signal.throwIfAborted();
                        for (const report of reports) {
                            if (stop.aborted) break;
                            await report.facilitator(post);
                            reads++;
                        }
                        try {
                            await wait(15000, undefined, { signal: stop });
                        } catch (error) {
                            if (!stop.aborted) throw error;
                        }
                    }
                    return reads;
                }
                const [loadResult, watched] = await Promise.allSettled([
                    participate(),
                    watch(),
                ]);
                if (loadResult.status === "rejected") throw loadResult.reason;
                if (watched.status === "rejected") throw watched.reason;
                return {
                    load: loadResult.value,
                    facilitatorReads: watched.value,
                };
            },
        });
        samples.push(mixed);
        await writeFile(file, JSON.stringify(samples, null, 2));
        return mixed.result.load;
    }

    async function readEndpoints() {
        async function repeat({
            phase,
            read,
        }: {
            phase: string;
            read: () => Promise<object>;
        }) {
            const sample = await measure({
                phase,
                async run() {
                    const durations = [];
                    const outcomes = new Map<string, number>();
                    let bytes = 0;
                    for (let i = 0; i < repetitions; i++) {
                        signal.throwIfAborted();
                        const start = performance.now();
                        const response = await read();
                        durations.push(performance.now() - start);
                        bytes += Buffer.byteLength(JSON.stringify(response));
                        // A valid restricted report or open QV status can be
                        // much cheaper than a populated result.
                        const outcome =
                            "kind" in response
                                ? response.kind
                                : "status" in response
                                  ? response.status
                                  : undefined;
                        if (typeof outcome === "string")
                            outcomes.set(
                                outcome,
                                (outcomes.get(outcome) ?? 0) + 1,
                            );
                    }
                    return {
                        durations,
                        bytes,
                        outcomes: Object.fromEntries(outcomes),
                    };
                },
            });
            samples.push(sample);
        }
        for (const report of reports) {
            const { method, conversationSlugId } = report;
            for (const audience of ["participant", "facilitator"] as const) {
                await repeat({
                    phase: `${method}/${audience}`,
                    read: () => report[audience](post),
                });
            }
            await repeat({
                phase: `${method}/survey`,
                read: () =>
                    post(
                        "conversation/management/survey/report",
                        { conversationSlugId },
                        api.zPostApiV1ConversationManagementSurveyReportResponse,
                    ),
            });
            await repeat({
                phase: `${method}/moderation`,
                read: () =>
                    post(
                        "conversation/management/moderation/feed",
                        { conversationSlugId, filter: "all" },
                        api.zPostApiV1ConversationManagementModerationFeedResponse,
                    ),
            });
            await repeat({
                phase: `${method}/badge`,
                read: () =>
                    post(
                        "conversation/management/moderation/changes",
                        { conversationSlugId },
                        api.zPostApiV1ConversationManagementModerationChangesResponse,
                    ),
            });
            if (method === "mapping") {
                // A new reader always has statements left, even after players
                // have exhausted the small workshop catalog.
                for (const order of ["new", "discover"]) {
                    await repeat({
                        phase: `mapping/next-${order}`,
                        read: () =>
                            post(
                                "opinion/next-unanswered",
                                { conversationSlugId, order },
                                api.zPostApiV1OpinionNextUnansweredResponse,
                                "public",
                            ),
                    });
                }
                await repeat({
                    phase: "mapping/status",
                    read: () =>
                        participant(
                            "conversation/participant/onboarding/status",
                            { conversationSlugId },
                            api.zPostApiV1ConversationParticipantOnboardingStatusResponse,
                        ),
                });
            }
            if (method === "bws" || method === "pairwise")
                await repeat({
                    phase: `${method}/ballot`,
                    read: () =>
                        participant(
                            "conversation/participant/comparisons/read",
                            { conversationSlugId },
                            api.zPostApiV1ConversationParticipantComparisonsReadResponse,
                        ),
                });
            if (method === "qv")
                await repeat({
                    phase: "qv/plural",
                    read: () =>
                        post(
                            "conversation/management/qv/plural/get",
                            { conversationSlugId },
                            api.zPostApiV1ConversationManagementQvPluralGetResponse,
                        ),
                });
        }
        await repeat({
            phase: "explore/shelves",
            read: () =>
                post(
                    "explore/projects/shelves",
                    { previewSize: 4 },
                    api.zPostApiV1ExploreProjectsShelvesResponse,
                    "public",
                ),
        });
        await repeat({
            phase: "project/list",
            read: () =>
                post(
                    "project/management/list",
                    {},
                    api.zPostApiV1ProjectManagementListResponse,
                ),
        });
        await repeat({
            phase: "project/overview",
            read: () =>
                post(
                    "project/management/overview",
                    { projectSlugId: project.projectSlugId },
                    api.zPostApiV1ProjectManagementOverviewResponse,
                ),
        });
    }
    async function afterLoad() {
        try {
            await readEndpoints();
        } finally {
            // Keep completed phases on failure without rewriting the entire
            // profile between every pair of endpoint measurements.
            await writeFile(file, JSON.stringify(samples, null, 2));
        }
    }
    return { duringLoad, afterLoad };
}
