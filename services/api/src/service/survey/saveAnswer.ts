import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, eq, isNull, notInArray, sql } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    surveyAnswerOptionTable as selection,
    surveyAnswerTable as answer,
    surveyResponseTable as response,
} from "@/shared-backend/schema.js";
import type { SurveyAnswerSubmission } from "@/shared/types/zod.js";
import { surveyWriteIns } from "../surveyWriteIns.js";
import type { StoredSurveyAnswer } from "../surveyParticipation.js";
import type { SurveyOwner } from "./definition.js";
import { returnedRow } from "./returnedRow.js";

interface Question {
    id: number;
    currentSemanticVersion: number;
    isRequired: boolean;
    options: { id: number; slugId: string; allowsText: boolean }[];
}

interface Selection {
    id: number;
    slugId: string;
    text: string | undefined;
}

export type AnswerChange =
    | { kind: "confirm"; answer: StoredSurveyAnswer }
    | { kind: "clear"; retire: number }
    | { kind: "skip"; retire?: number }
    | { kind: "select"; retire?: number; selections: Selection[] }
    | {
          kind: "edit_choices" | "edit_text";
          answerId: number;
          selections: Selection[];
          changed: Selection[];
          removed: boolean;
      };

export function planSurveyAnswer({
    question,
    previous,
    submission,
}: {
    question: Question;
    previous: StoredSurveyAnswer | undefined;
    submission: SurveyAnswerSubmission | null;
}): AnswerChange | { kind: "unchanged" } {
    const current =
        previous?.answeredQuestionSemanticVersion ===
        question.currentSemanticVersion
            ? previous
            : undefined;
    if (!submission) {
        if (question.isRequired)
            return previous
                ? { kind: "clear", retire: previous.answerId }
                : { kind: "unchanged" };
        if (current?.optionSlugIds.length === 0)
            return current.requiresConfirmation
                ? { kind: "confirm", answer: current }
                : { kind: "unchanged" };
        return { kind: "skip", retire: previous?.answerId };
    }

    const selected = new Set(submission.optionSlugIds);
    const options = question.options.filter((option) =>
        selected.has(option.slugId),
    );
    const texts = surveyWriteIns({
        answer: submission,
        enabled: options
            .filter((option) => option.allowsText)
            .map((option) => option.slugId),
        previous: current?.optionTextValues,
    });
    const selections = options.map(({ id, slugId }) => ({
        id,
        slugId,
        text: texts?.[slugId],
    }));
    if (!current?.optionSlugIds.length)
        return { kind: "select", retire: previous?.answerId, selections };

    const saved = new Set(current.optionSlugIds);
    const removed = current.optionSlugIds.some((id) => !selected.has(id));
    const choicesChanged =
        removed || selections.some((option) => !saved.has(option.slugId));
    if (!choicesChanged && isDeepStrictEqual(texts, current.optionTextValues))
        return current.requiresConfirmation
            ? { kind: "confirm", answer: current }
            : { kind: "unchanged" };
    return {
        kind: choicesChanged ? "edit_choices" : "edit_text",
        answerId: current.answerId,
        selections,
        removed,
        changed: selections.filter(
            ({ slugId, text }) =>
                !saved.has(slugId) ||
                current.optionTextValues?.[slugId] !== text,
        ),
    };
}

async function retireSelections({
    db,
    answerId,
    now,
    keep = [],
}: {
    db: PostgresTransaction;
    answerId: number;
    now: Date;
    keep?: number[];
}) {
    await db
        .update(selection)
        .set({ deletedAt: now, writeIn: null, writeInVersion: null })
        .where(
            and(
                eq(selection.surveyAnswerId, answerId),
                isNull(selection.deletedAt),
                keep.length
                    ? notInArray(selection.surveyQuestionOptionId, keep)
                    : undefined,
            ),
        );
}

export async function saveChangedAnswer({
    db,
    owner,
    userId,
    question,
    change,
    now,
}: {
    db: PostgresTransaction;
    owner: SurveyOwner;
    userId: string;
    question: Question;
    change: AnswerChange;
    now: Date;
}) {
    const responses = await db
        .insert(response)
        .values({
            ...owner,
            participantId: userId,
            createdAt: now,
            updatedAt: now,
        })
        .onConflictDoUpdate({
            target: [
                owner.projectId === undefined
                    ? response.conversationId
                    : response.projectId,
                response.participantId,
            ],
            set: { updatedAt: now },
        })
        .returning({
            id: response.id,
            createdAt: response.createdAt,
            updatedAt: response.updatedAt,
            completedAt: response.completedAt,
            withdrawnAt: response.withdrawnAt,
        });
    const savedResponse = returnedRow(responses);
    const savedAnswer = await persistSurveyAnswer({
        db,
        owner,
        surveyResponseId: savedResponse.id,
        question,
        change,
        now,
    });
    return { savedAnswer, savedResponse };
}

async function persistSurveyAnswer({
    db,
    owner,
    surveyResponseId,
    question,
    change,
    now,
}: {
    db: PostgresTransaction;
    owner: SurveyOwner;
    surveyResponseId: number;
    question: Question;
    change: AnswerChange;
    now: Date;
}): Promise<StoredSurveyAnswer | undefined> {
    if (change.kind === "confirm")
        return { ...change.answer, requiresConfirmation: undefined };
    if ("retire" in change && change.retire !== undefined) {
        await retireSelections({ db, answerId: change.retire, now });
        await db
            .update(answer)
            .set({ deletedAt: now, updatedAt: now })
            .where(eq(answer.id, change.retire));
    }
    if (change.kind === "clear") return undefined;

    const selections = change.kind === "skip" ? [] : change.selections;
    let answerId: number;
    if ("answerId" in change) {
        answerId = change.answerId;
        if (change.removed)
            await retireSelections({
                db,
                answerId,
                now,
                keep: selections.map((option) => option.id),
            });
        await db
            .update(answer)
            .set({ updatedAt: now })
            .where(eq(answer.id, answerId));
    } else {
        const saved = await db
            .insert(answer)
            .values({
                ...owner,
                surveyResponseId,
                surveyQuestionId: question.id,
                answeredQuestionSemanticVersion:
                    question.currentSemanticVersion,
                createdAt: now,
                updatedAt: now,
            })
            .returning({ id: answer.id });
        answerId = returnedRow(saved).id;
    }
    const changed = "changed" in change ? change.changed : selections;
    if (changed.length) {
        await db
            .insert(selection)
            .values(
                changed.map(({ id, text }) => ({
                    surveyAnswerId: answerId,
                    surveyQuestionId: question.id,
                    surveyQuestionOptionId: id,
                    writeIn: text ?? null,
                    writeInVersion: text ? randomUUID() : null,
                })),
            )
            .onConflictDoUpdate({
                target: [
                    selection.surveyAnswerId,
                    selection.surveyQuestionOptionId,
                ],
                targetWhere: isNull(selection.deletedAt),
                set: {
                    writeIn: sql`excluded.write_in`,
                    writeInVersion: sql`excluded.write_in_version`,
                },
            });
    }
    const texts = selections.flatMap<[string, string]>(({ slugId, text }) =>
        text ? [[slugId, text]] : [],
    );
    return {
        answerId,
        answeredQuestionSemanticVersion: question.currentSemanticVersion,
        optionSlugIds: selections.map((option) => option.slugId),
        optionTextValues: texts.length ? Object.fromEntries(texts) : undefined,
    };
}
