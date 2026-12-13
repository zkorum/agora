import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import * as api from "../../../app/src/lib/api/generated/zod.gen.ts";
import type { Post } from "../../src/participation/client.ts";

export const emailScenario = z.enum([
    "success",
    "retryable_rejected",
    "retryable_rejected_then_success",
    "permanent_rejected",
    "unknown",
]);
const path = "project/manage/email-update";

// A rejected test is terminal. Only the explicit recovery scenario asks the
// facilitator for a fresh test; never repeat a send or an ambiguous request.
export async function checkEmailUpdate({
    post,
    projectManagementSlugId,
    conversationSlugId,
    people,
    scenario,
    signal,
}: {
    post: Post;
    projectManagementSlugId: string;
    conversationSlugId: string;
    people: number;
    scenario: z.infer<typeof emailScenario>;
    signal: AbortSignal;
}) {
    // PostgreSQL rounds choiceAt to whole seconds; prepare floors its cutoff.
    // Let the last consent enter the review window before creating the draft.
    await wait(1000 - (Date.now() % 1000), undefined, { signal });
    const prepared = await post(
        `${path}/prepare`,
        {
            projectManagementSlugId,
            conversationSlugIds: [conversationSlugId],
            subject: "River trail workshop update",
            bodyHtml:
                "<p>Thank you for sharing your priorities for the river trail.</p>",
        },
        api.zPostApiV1ProjectManageEmailUpdatePrepareResponse,
    );
    if (!prepared.success)
        throw new Error(`Email review: ${prepared.error.reason}`);
    const {
        updateSlugId,
        estimatedEligibleRecipientCount,
        requiredOwnerCopyCount,
    } = prepared.review;
    if (estimatedEligibleRecipientCount !== people)
        throw new Error(
            `Email audience: expected ${String(people)}, got ${String(estimatedEligibleRecipientCount)}`,
        );
    const review = { projectManagementSlugId, updateSlugId };
    // The worker defaults to five sends per second. Allow for queueing and
    // materialization without letting a large audience delay a stuck test.
    let deadline = Date.now() + 30000;
    async function pause() {
        if (Date.now() > deadline) throw new Error("Email update timed out");
        await wait(400, undefined, { signal });
    }
    async function test() {
        const result = await post(
            `${path}/test`,
            { ...review, requestId: randomUUID() },
            api.zPostApiV1ProjectManageEmailUpdateTestResponse,
        );
        if (!result.success)
            throw new Error(`Email test: ${result.error.reason}`);
        const { testAttemptId } = result;
        for (;;) {
            const read = await post(
                "conversation/email-update/test/status",
                { testAttemptId },
                api.zPostApiV1ConversationEmailUpdateTestStatusResponse,
            );
            if (!read.success)
                throw new Error(`Email test status: ${read.reason}`);
            if (read.status.state === "failed")
                return { testAttemptId, outcome: read.status.reason };
            if (read.status.state === "provider_accepted")
                return { testAttemptId, outcome: read.status.state };
            await pause();
        }
    }
    const retry = scenario === "retryable_rejected_then_success";
    if (retry && (await test()).outcome !== "retryable_rejected")
        throw new Error("Expected initial email throttling");
    const { testAttemptId, outcome } = await test();
    const expected =
        retry || scenario === "success" ? "provider_accepted" : scenario;
    if (outcome !== expected)
        throw new Error(`Unexpected email test outcome: ${outcome}`);
    if (outcome !== "provider_accepted")
        return { outcome, sent: false } as const;
    const sent = await post(
        `${path}/send`,
        {
            ...review,
            testAttemptId,
            displayedParticipantEstimate: people,
            contentPolicyAcknowledged: true,
        },
        api.zPostApiV1ProjectManageEmailUpdateSendResponse,
    );
    if (!sent.success) throw new Error(`Email send: ${sent.reason}`);
    deadline = Date.now() + 60000 + (people + requiredOwnerCopyCount) * 400;
    for (;;) {
        const history = await post(
            `${path}/history/detail`,
            review,
            api.zPostApiV1ProjectManageEmailUpdateHistoryDetailResponse,
        );
        if (!history.success)
            throw new Error(`Email history: ${history.reason}`);
        const { status } = history.record;
        if (status === "completed")
            return {
                outcome,
                sent: true,
                retry,
                people,
                ownerCopies: requiredOwnerCopyCount,
            } as const;
        if (!["preparing", "queued", "sending"].includes(status))
            throw new Error(`Unexpected email delivery status: ${status}`);
        await pause();
    }
}
