import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    surveyAggregateOptionTable as capturedOption,
    surveyAggregateQuestionTable as capturedQuestion,
    surveyChoiceCaptureSourceTable as source,
    surveyChoiceCaptureTable as capture,
    surveyConfigTable as config,
    surveyQuestionContentTable as content,
    surveyQuestionOptionContentTable as optionContent,
    surveyQuestionOptionTable as option,
    surveyQuestionTable as question,
} from "@/shared-backend/schema.js";

interface ActivityPin {
    questionId: number;
    contentId: string;
    revision: number;
    semanticVersion: number;
}

function pinKey({
    questionId,
    contentId,
    revision,
    semanticVersion,
}: ActivityPin) {
    return [questionId, contentId, revision, semanticVersion].join(":");
}

/** Option wording can change independently of the prompt. Only a matching
 * capture or the exact still-active revision can supply option labels. */
export async function loadPluralQuestions({
    db,
    conversationId,
    snapshotId,
    inputMode,
    contentIds,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    snapshotId: string;
    inputMode: "closing" | "live";
    contentIds: string[];
}) {
    const prompts = await db
        .select({
            questionId: content.surveyQuestionId,
            contentId: content.publicId,
            label: content.questionText,
            semanticVersion: question.currentSemanticVersion,
            revision: config.currentRevision,
            active: question.currentContentId,
            id: content.id,
        })
        .from(content)
        .innerJoin(question, eq(question.id, content.surveyQuestionId))
        .innerJoin(config, eq(config.id, question.surveyConfigId))
        .where(
            and(
                inArray(content.publicId, contentIds),
                isNull(config.deletedAt),
            ),
        );
    const byContent = new Map(
        prompts.map((prompt) => [prompt.contentId, prompt]),
    );
    const rows =
        inputMode === "closing"
            ? await db
                  .select({
                      questionId: capturedQuestion.surveyQuestionId,
                      contentId: capturedQuestion.activityContentPublicId,
                      semanticVersion: capturedQuestion.questionSemanticVersion,
                      revision: source.surveyConfigRevision,
                      protected:
                          capturedQuestion.isPublicAggregateSuppressionEnabled,
                      label: capturedOption.optionText,
                  })
                  .from(capture)
                  .innerJoin(source, eq(source.captureId, capture.id))
                  .innerJoin(
                      capturedQuestion,
                      eq(capturedQuestion.sourceId, source.id),
                  )
                  .innerJoin(
                      question,
                      and(
                          eq(question.id, capturedQuestion.surveyQuestionId),
                          eq(question.surveyConfigId, source.surveyConfigId),
                      ),
                  )
                  .innerJoin(
                      capturedOption,
                      eq(
                          capturedOption.surveyAggregateQuestionId,
                          capturedQuestion.id,
                      ),
                  )
                  .where(
                      and(
                          eq(capture.conversationId, conversationId),
                          eq(capture.qvInputSnapshotId, snapshotId),
                          inArray(
                              capturedQuestion.activityContentPublicId,
                              contentIds,
                          ),
                      ),
                  )
                  .orderBy(asc(capturedOption.optionOrder))
            : await db
                  .select({
                      questionId: question.id,
                      contentId: content.publicId,
                      semanticVersion: question.currentSemanticVersion,
                      revision: config.currentRevision,
                      protected: question.isPublicAggregateSuppressionEnabled,
                      label: optionContent.optionText,
                  })
                  .from(question)
                  .innerJoin(config, eq(config.id, question.surveyConfigId))
                  .innerJoin(content, eq(content.id, question.currentContentId))
                  .innerJoin(option, eq(option.surveyQuestionId, question.id))
                  .innerJoin(
                      optionContent,
                      eq(optionContent.id, option.currentContentId),
                  )
                  .where(
                      and(
                          inArray(content.publicId, contentIds),
                          isNull(config.deletedAt),
                      ),
                  )
                  .orderBy(asc(option.displayOrder));
    const options = new Map<string, { labels: string[]; protected: boolean }>();
    for (const row of rows) {
        const { questionId, contentId, revision, semanticVersion } = row;
        if (questionId === null || contentId === null || revision === null)
            continue;
        const key = pinKey({
            questionId,
            contentId,
            revision,
            semanticVersion,
        });
        const entry = options.get(key) ?? {
            labels: [],
            protected: row.protected,
        };
        entry.labels.push(row.label);
        options.set(key, entry);
    }
    return (pin: ActivityPin) => {
        const prompt = byContent.get(pin.contentId);
        if (
            prompt?.questionId !== pin.questionId ||
            prompt.semanticVersion !== pin.semanticVersion ||
            pin.revision > prompt.revision ||
            (pin.revision === prompt.revision && prompt.id !== prompt.active)
        )
            return undefined;
        const captured = options.get(pinKey(pin));
        return {
            label: prompt.label,
            protected: captured?.protected,
            question: {
                semanticVersion: pin.semanticVersion,
                revision: pin.revision,
                options: captured?.labels,
            },
        };
    };
}
