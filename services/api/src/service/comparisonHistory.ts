import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    comparisonAnswerTable,
    comparisonResponseTable,
} from "@/shared-backend/schema.js";
import {
    zodComparisonAnswer,
    type ComparisonAnswer,
    type ComparisonSessionState,
} from "@/shared/types/zod.js";

type StoredComparison = typeof comparisonAnswerTable.$inferSelect;
// Keep bulk restores/edits below the driver's 65,534-parameter limit.
const COMPARISON_WRITE_BATCH_SIZE = 1_000;

function diffComparisonAnswers({
    stored,
    submitted,
    removedPositions,
}: {
    stored: Pick<
        StoredComparison,
        "id" | "position" | "bestSlugId" | "worstSlugId" | "candidateSet"
    >[];
    submitted: ComparisonAnswer[];
    removedPositions: number[];
}) {
    const remaining = new Map(stored.map((row) => [row.position, row]));
    const removed = new Set(removedPositions);
    const destinations = Array.from(
        { length: stored.length },
        (_, index) => index,
    );
    let originalPosition = 0;
    const inserts: { position: number; comparison: ComparisonAnswer }[] = [];
    for (const [position, comparison] of submitted.entries()) {
        while (removed.has(originalPosition)) originalPosition++;
        const previous = remaining.get(originalPosition++);
        if (
            previous?.bestSlugId === comparison.best &&
            previous.worstSlugId === comparison.worst &&
            previous.candidateSet.length === comparison.set.length &&
            previous.candidateSet.every(
                (item, index) => comparison.set[index] === item,
            )
        ) {
            remaining.delete(previous.position);
            destinations[previous.position] = position;
        } else {
            inserts.push({ position, comparison });
        }
    }
    return {
        deletedIds: [...remaining.values()].map((row) => row.id),
        inserts,
        destinations,
    };
}

interface ComparisonOperation {
    position: number;
    removedPositions: number[];
    operationId: string;
    cancel: boolean;
}

export async function saveComparisonHistory<T>({
    tx,
    conversationId,
    participantId,
    now,
    prepare,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    participantId: string;
    now: Date;
    prepare: (current: {
        responseId: number;
        previous: ComparisonAnswer[];
    }) => Promise<
        ComparisonSessionState & {
            operation?: ComparisonOperation;
            result: T;
        }
    >;
}) {
    // Claim first: concurrent saves must validate and diff against the same predecessor.
    const [response] = await tx
        .insert(comparisonResponseTable)
        .values({
            participantId,
            conversationId,
            ranking: null,
            comparisons: [],
            isComplete: false,
            createdAt: now,
            updatedAt: now,
        })
        .onConflictDoUpdate({
            target: [
                comparisonResponseTable.participantId,
                comparisonResponseTable.conversationId,
            ],
            set: { updatedAt: now },
        })
        .returning({
            id: comparisonResponseTable.id,
            comparisons: comparisonResponseTable.comparisons,
        });
    const { comparisons, ranking, isComplete, operation, result } =
        await prepare({
            responseId: response.id,
            previous: zodComparisonAnswer.array().parse(response.comparisons),
        });
    await tx
        .update(comparisonResponseTable)
        .set({ ranking, comparisons, isComplete, updatedAt: now })
        .where(eq(comparisonResponseTable.id, response.id));
    await syncComparisonAnswers({
        tx,
        responseId: response.id,
        comparisons,
        now,
        operation,
    });
    return { result, answerCount: comparisons.length };
}

async function syncComparisonAnswers({
    tx,
    responseId,
    comparisons,
    now,
    operation,
}: {
    tx: PostgresTransaction;
    responseId: number;
    comparisons: ComparisonAnswer[];
    now: Date;
    operation?: ComparisonOperation;
}): Promise<void> {
    const stored = await tx
        .select({
            id: comparisonAnswerTable.id,
            position: comparisonAnswerTable.position,
            bestSlugId: comparisonAnswerTable.bestSlugId,
            worstSlugId: comparisonAnswerTable.worstSlugId,
            candidateSet: comparisonAnswerTable.candidateSet,
        })
        .from(comparisonAnswerTable)
        .where(
            and(
                eq(comparisonAnswerTable.comparisonResponseId, responseId),
                isNull(comparisonAnswerTable.deletedAt),
            ),
        );
    const { deletedIds, inserts, destinations } = diffComparisonAnswers({
        stored,
        submitted: comparisons,
        removedPositions: operation?.removedPositions ?? [],
    });
    if (operation?.cancel) {
        const target = stored.find(
            (row) => row.position === operation.position,
        );
        if (!target || !deletedIds.includes(target.id))
            throw new Error("Missing cancellation target");
        await tx
            .update(comparisonAnswerTable)
            .set({ cancelledByOperationId: operation.operationId })
            .where(eq(comparisonAnswerTable.id, target.id));
    }
    for (
        let offset = 0;
        offset < deletedIds.length;
        offset += COMPARISON_WRITE_BATCH_SIZE
    ) {
        await tx
            .update(comparisonAnswerTable)
            .set({ deletedAt: now })
            .where(
                inArray(
                    comparisonAnswerTable.id,
                    deletedIds.slice(
                        offset,
                        offset + COMPARISON_WRITE_BATCH_SIZE,
                    ),
                ),
            );
    }
    const firstMove = destinations.findIndex(
        (target, index) => target !== index,
    );
    if (firstMove >= 0) {
        const { position, comparisonResponseId, deletedAt } =
            comparisonAnswerTable;
        const active = and(
            eq(comparisonResponseId, responseId),
            isNull(deletedAt),
        );
        const offset = stored.length;
        await tx
            .update(comparisonAnswerTable)
            .set({ position: sql<number>`${position} + ${offset}` })
            .where(and(active, gte(position, firstMove)));
        await tx
            .update(comparisonAnswerTable)
            .set({
                position: sql<number>`(${sql.param(destinations)}::integer[])[${position} - ${offset} + 1]`,
            })
            .where(and(active, gte(position, offset)));
    }
    for (
        let offset = 0;
        offset < inserts.length;
        offset += COMPARISON_WRITE_BATCH_SIZE
    ) {
        await tx.insert(comparisonAnswerTable).values(
            inserts
                .slice(offset, offset + COMPARISON_WRITE_BATCH_SIZE)
                .map(({ position, comparison }) => ({
                    comparisonResponseId: responseId,
                    position,
                    bestSlugId: comparison.best,
                    worstSlugId: comparison.worst,
                    candidateSet: comparison.set,
                    createdByOperationId:
                        operation?.position === position
                            ? operation.operationId
                            : undefined,
                })),
        );
    }
}
