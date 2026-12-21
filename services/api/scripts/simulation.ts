import { setTimeout as wait } from "node:timers/promises";
import { and, count, countDistinct, eq, isNotNull, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import {
    CONVERSATION_EMAIL_UPDATE_SIMULATOR_TOPIC_ARN,
    createConversationEmailUpdateSnsSimulator,
} from "../src/service/conversationEmailUpdateSnsSimulator.js";
import {
    analysisSnapshotResultTable,
    analysisSnapshotTable,
    analysisWorkStateTable,
    comparisonAnswerTable,
    comparisonResponseTable,
    contentTranslationWorkTable,
    conversationEmailUpdateDeliveryAttemptTable as attempt,
    conversationEmailUpdateRecipientTable as recipient,
    conversationParticipantTable,
    conversationTable,
    gatheringResponseTable,
    opinionTable,
    polisConversationConfigTable,
    surveyAnswerTable,
    qvResponseTable,
    rankingConversationConfigTable,
    voteTable,
} from "../src/shared-backend/schema.js";

// Bootstrap only the paid capabilities. Authoring the survey and all
// participation still go through the public HTTP boundary.
const env = z
    .object({
        SIMULATION_ID: z.uuid(),
        SIMULATION_PORT: z.coerce.number().int().min(1024).max(65535),
        SIMULATION_PASSWORD: z.string().regex(/^[0-9a-f]{48}$/),
        SIMULATION_AWAIT_RETRY: z.stringbool().default(false),
        SIMULATION_EMAIL_RECEIPT: z.stringbool().default(false),
    })
    .parse(process.env);
const client = postgres({
    host: "127.0.0.1",
    port: env.SIMULATION_PORT,
    username: "postgres",
    database: `agora_sim_${env.SIMULATION_ID.replaceAll("-", "")}`,
    password: env.SIMULATION_PASSWORD,
    max: 1,
});
const db = drizzle({ client });

// All counts are scoped to this disposable database. Read once after load;
// only recheck asynchronous work when a generation is still outstanding.
async function observe() {
    const [votes] = await db
        .select({ total: count(), people: countDistinct(voteTable.authorId) })
        .from(voteTable)
        .innerJoin(opinionTable, eq(voteTable.opinionId, opinionTable.id))
        .where(
            and(
                eq(opinionTable.isSeed, true),
                isNotNull(voteTable.currentContentId),
            ),
        );
    const [responses] = await db
        .select({
            total: count(),
            people: countDistinct(gatheringResponseTable.authorId),
        })
        .from(gatheringResponseTable)
        .where(
            and(
                eq(gatheringResponseTable.isSeed, false),
                isNull(gatheringResponseTable.deletedAt),
            ),
        );
    const [comparisons] = await db
        .select({
            total: count(),
            people: countDistinct(comparisonResponseTable.participantId),
        })
        .from(comparisonResponseTable);
    const [comparisonAnswers] = await db
        .select({ total: count() })
        .from(comparisonAnswerTable)
        .where(isNull(comparisonAnswerTable.deletedAt));
    const [ballots] = await db
        .select({
            total: count(),
            people: countDistinct(conversationParticipantTable.userId),
        })
        .from(qvResponseTable)
        .innerJoin(
            conversationParticipantTable,
            eq(qvResponseTable.participantId, conversationParticipantTable.id),
        )
        .where(isNotNull(qvResponseTable.currentVersionId));
    const [answers] = await db
        .select({ total: count() })
        .from(surveyAnswerTable)
        .where(and(isNotNull(surveyAnswerTable.projectId),isNull(surveyAnswerTable.deletedAt)));
    const start = Date.now();
    for (;;) {
        const scoring = await db
            .select({
                input: rankingConversationConfigTable.scoringInputRevision,
                scoreId: rankingConversationConfigTable.currentRankingScoreId,
                processed:
                    rankingConversationConfigTable.processedScoringInputRevision,
            })
            .from(rankingConversationConfigTable);
        const analysis = await db
            .select({
                input: polisConversationConfigTable.analysisDataGeneration,
                processed: analysisWorkStateTable.lastCompletedDataGeneration,
                outcome: analysisSnapshotResultTable.outcome,
                reason: analysisSnapshotResultTable.outcomeReason,
            })
            .from(conversationTable)
            .innerJoin(
                polisConversationConfigTable,
                eq(
                    conversationTable.polisConfigId,
                    polisConversationConfigTable.id,
                ),
            )
            .leftJoin(
                analysisWorkStateTable,
                and(
                    eq(
                        conversationTable.id,
                        analysisWorkStateTable.conversationId,
                    ),
                    eq(analysisWorkStateTable.usesClosingInputs, false),
                ),
            )
            .leftJoin(
                analysisSnapshotTable,
                and(
                    eq(
                        analysisSnapshotTable.conversationId,
                        conversationTable.id,
                    ),
                    eq(
                        analysisSnapshotTable.dataGeneration,
                        polisConversationConfigTable.analysisDataGeneration,
                    ),
                ),
            )
            .leftJoin(
                analysisSnapshotResultTable,
                and(
                    eq(
                        analysisSnapshotResultTable.analysisSnapshotId,
                        analysisSnapshotTable.id,
                    ),
                    eq(
                        analysisSnapshotResultTable.opinionGroupSpecId,
                        analysisWorkStateTable.opinionGroupSpecId,
                    ),
                ),
            );
        const translation = await db
            .select({
                status: contentTranslationWorkTable.status,
                attempts: contentTranslationWorkTable.attemptCount,
                total: count(),
            })
            .from(contentTranslationWorkTable)
            .groupBy(
                contentTranslationWorkTable.status,
                contentTranslationWorkTable.attemptCount,
            );
        const pending =
            translation.some(
                (row) =>
                    row.status === "pending" ||
                    row.status === "running" ||
                    (env.SIMULATION_AWAIT_RETRY &&
                        row.status === "failed" &&
                        row.attempts === 1),
            ) ||
            [...scoring, ...analysis].some(
                (row) => row.input > 0 && row.input !== row.processed,
            );
        if (!pending || Date.now() - start > 45000) {
            return {
                votes,
                responses,
                comparisons,
                comparisonAnswers,
                translation,
                drainMs: Date.now() - start,
                ballots,
                answers,
                scoring,
                analysis,
                pending,
            };
        }
        await wait(500);
    }
}

// One campaign per disposable run. Exercise the same ingress and inbox worker
// as the admin simulator without elevating the synthetic project owner.
async function checkReceipt() {
    const accepted = await db
        .select({
            kind: recipient.kind,
            id: attempt.publicId,
            userId: recipient.userId,
        })
        .from(attempt)
        .innerJoin(recipient, eq(attempt.recipientId, recipient.id))
        .where(eq(attempt.outcome, "provider_accepted"));
    const participants = accepted.filter((row) => row.kind === "participant");
    const sample = participants.at(0);
    if (
        !sample ||
        new Set(participants.map((row) => row.userId)).size !==
            participants.length
    )
        throw new Error("Missing or duplicate participant deliveries");
    const sns = createConversationEmailUpdateSnsSimulator({
        db,
        topicArn: CONVERSATION_EMAIL_UPDATE_SIMULATOR_TOPIC_ARN,
    });
    for (const expected of ["stored", "duplicate"]) {
        const result = await sns.simulate({
            target: { kind: "delivery", deliveryAttemptId: sample.id },
            event: { type: "delivery" },
            idempotencyKey: "workshop",
        });
        if (!result.success || result.result !== expected)
            throw new Error("Unexpected SNS ingestion result");
    }
    for (let i = 0; i < 60; i++) {
        const [row] = await db
            .select({ deliveredAt: attempt.deliveredAt })
            .from(attempt)
            .where(eq(attempt.publicId, sample.id));
        if (row.deliveredAt)
            return {
                participants: participants.length,
                ownerCopies: accepted.length - participants.length,
                receipt: "delivered",
            };
        await wait(250);
    }
    throw new Error("Email delivery receipt was not applied");
}

try {
    if (env.SIMULATION_EMAIL_RECEIPT)
        process.stdout.write(JSON.stringify(await checkReceipt()));
    else process.stdout.write(JSON.stringify(await observe()));
} finally {
    await client.end();
}
