import { createReadStream } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import {
    zPostApiV1ConversationManagementComparisonsReportResponse as comparisons,
    zPostApiV1ConversationManagementMappingReportResponse as mapping,
} from "../../../app/src/lib/api/generated/zod.gen.ts";
import type { Post } from "../../src/participation/client.ts";
import type { Project } from "../../src/participation/plan.ts";

// Check the reports people actually read, outside the measured workload.
// Numerical publication can precede activation of the enriched frame.
export async function checkAnalysis({
    project,
    post,
    people,
    votes,
    expectDescriptions,
    signal,
}: {
    project: Project;
    post: Post;
    people: number;
    votes: number;
    expectDescriptions: boolean;
    signal: AbortSignal;
}) {
    let answers = 0;
    for (const { method, conversationSlugId } of project.activities) {
        const resource = { conversationSlugId };
        if (method === "pairwise" || method === "bws") {
            const report = await post(
                "conversation/management/comparisons/report",
                resource,
                comparisons,
            );
            if (
                report.kind !== "report" ||
                report.method !== method ||
                report.frame?.counts.participantCount !== people ||
                report.frame.ranking.length !== report.frame.counts.itemCount ||
                !report.frame.ranking.some((item) => item.score !== null)
            )
                throw new Error(
                    `Missing or stale ${method} ranking for ${conversationSlugId}`,
                );
            answers += report.frame.counts.comparisonCount;
        }
        if (method !== "mapping") continue;
        const deadline = Date.now() + 30000;
        for (;;) {
            const result = await post(
                "conversation/management/mapping/report",
                resource,
                mapping,
            );
            if (result.kind !== "report")
                throw new Error("Restricted facilitator report");
            const { counters, frame, analysisView } = result;
            if (
                frame &&
                counters?.participantCount === people &&
                counters.voteCount === votes
            ) {
                const groups = Object.values(frame.groups);
                const resolved = analysisView.resolvedGroupCount;
                if (!groups.length || groups.length !== resolved)
                    throw new Error(
                        `Mapping ${conversationSlugId} resolved ${String(resolved)} groups but returned ${String(groups.length)}`,
                    );
                if (
                    groups.reduce((sum, group) => sum + group.numUsers, 0) !==
                    people
                )
                    throw new Error(
                        `Incomplete Mapping membership for ${conversationSlugId}`,
                    );
                if (
                    !expectDescriptions ||
                    groups.every(({ key }) => {
                        const label = frame.labels[key];
                        return (
                            Object.hasOwn(frame.labels, key) &&
                            label.aiLabel &&
                            label.aiSummary
                        );
                    })
                )
                    break;
            }
            if (Date.now() >= deadline)
                throw new Error(
                    `Mapping ${conversationSlugId} did not publish the expected frame and descriptions`,
                );
            await wait(500, undefined, { signal });
        }
    }
    return answers;
}

const claim = z.object({
    scenario: z.literal("python-worker-simulation"),
    action: z.literal("ai-generate"),
    outcome: z.string(),
    metadata: z.object({ lineageId: z.int(), mode: z.string() }),
});

export async function checkDescriptionFailure({
    directory,
    mode,
}: {
    directory: string;
    mode: string;
}) {
    const recover = mode === "retryable_error_then_success";
    const failed = new Set<number>();
    for (const name of ["math-updater", "ai-description-retry-worker"]) {
        const lines = createInterface({
            input: createReadStream(join(directory, `${name}.log`)),
        });
        for await (const line of lines) {
            const marker = "AGORA_LOAD_EVENT ";
            const index = line.indexOf(marker);
            if (index < 0) continue;
            const event = claim.safeParse(
                JSON.parse(line.slice(index + marker.length)),
            );
            if (!event.success || event.data.metadata.mode !== mode) continue;
            const { outcome, metadata } = event.data;
            if (outcome === (recover ? "retryable_error" : mode)) {
                if (!recover) return;
                failed.add(metadata.lineageId);
            }
            if (outcome === "success" && failed.has(metadata.lineageId)) return;
        }
    }
    throw new Error(`No matching AI description scenario observed: ${mode}`);
}
