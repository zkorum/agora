import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import {
    conversationTable,
    surveyQuestionTable as question,
    surveyQuestionOptionTable as option,
    surveyConfigTable as config,
    surveyQuestionContentTable as prompt,
    surveyQuestionOptionContentTable as label,
    surveyQuestionContentTranslationTable as translated,
    surveyQuestionOptionContentTranslationTable as translatedLabel,
    surveyAggregateQuestionTable as capturedQuestion,
    surveyAggregateOptionTable as capturedOption,
    surveyChoiceCaptureSourceTable as source,
    surveyChoiceCaptureTable as capture,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type {
    SurveyAggregateRow,
    SurveyQuestionResultDisplayContent,
} from "@/shared/types/zod.js";
import { createContentTranslationAvailabilityService } from "./contentTranslationAvailability.js";
import { getProjectLanguageSettings } from "./projectAccess.js";
import {
    getProjectTranslationTargetLanguagePolicy,
    isTranslationAllowedForTarget,
} from "./translationLanguageSetting.js";

type DisplayScope =
    | { kind: "project"; displayLanguage: SupportedDisplayLanguageCodes }
    | {
          kind: "activity";
          conversationSlugId: string;
          displayLanguage: SupportedDisplayLanguageCodes;
      };

async function allowedTarget({
    db,
    projectId,
    scope,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    scope: DisplayScope;
}) {
    const targetLanguageCode = scope.displayLanguage;
    // The policy is that of this reader's destination, never the union of
    // languages for which the shared project question has been translated.
    if (scope.kind === "activity") {
        const availability = createContentTranslationAvailabilityService(db);
        const { isAllowed } =
            await availability.getContentTranslationAvailabilityForConversation(
                {
                    conversationSlugId: scope.conversationSlugId,
                    expectedProjectId: projectId,
                    targetLanguageCode,
                },
            );
        return isAllowed ? targetLanguageCode : undefined;
    }
    const policy = getProjectTranslationTargetLanguagePolicy({
        languageSettings: await getProjectLanguageSettings({ db, projectId }),
    });
    return isTranslationAllowedForTarget({ policy, targetLanguageCode })
        ? targetLanguageCode
        : undefined;
}

interface Bundle {
    directory: boolean;
    sourceVersion: string;
    translatedPrompt: string;
    translatedOptions: Record<string, string>;
}

interface CapturedWording {
    questionContentIds: number[];
    optionContentIds: number[];
}

export async function readProjectSurveyTranslations({
    db,
    projectId,
    revision,
    questions,
    scope,
    captured,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    revision: number;
    questions: readonly { id: string; options: readonly { id: string }[] }[];
    scope: DisplayScope;
    captured?: CapturedWording;
}) {
    const bundles = new Map<string, Bundle>();
    if (!questions.length) return bundles;
    const target = await allowedTarget({ db, projectId, scope });
    if (!target) return bundles;
    const ids = questions.map((q) => q.id);
    const directory = sql<boolean>`${prompt.constraints}->'geography'->'resolved' is not null`;
    const versions = captured
        ? and(
              inArray(prompt.id, captured.questionContentIds),
              or(directory, inArray(label.id, captured.optionContentIds)),
          )
        : and(
              eq(config.currentRevision, revision),
              isNull(config.deletedAt),
              eq(prompt.id, question.currentContentId),
              or(directory, eq(label.id, option.currentContentId)),
          );
    const readings = await db
        .select({
            questionId: question.projectQuestionId,
            directory,
            optionId: option.projectOptionId,
            sourceVersion: prompt.publicId,
            translatedPrompt: translated.translatedQuestionText,
            translatedOption: translatedLabel.translatedOptionText,
        })
        .from(config)
        .innerJoin(question, eq(question.surveyConfigId, config.id))
        .innerJoin(prompt, eq(prompt.surveyQuestionId, question.id))
        .leftJoin(
            option,
            and(
                eq(option.surveyQuestionId, question.id),
                sql`not (${directory})`,
            ),
        )
        .leftJoin(label, eq(label.surveyQuestionOptionId, option.id))
        .innerJoin(
            translated,
            and(
                eq(translated.surveyQuestionContentId, prompt.id),
                eq(translated.displayLanguageCode, target),
            ),
        )
        .leftJoin(
            translatedLabel,
            and(
                eq(translatedLabel.surveyQuestionOptionContentId, label.id),
                eq(translatedLabel.displayLanguageCode, target),
            ),
        )
        .where(
            and(
                eq(config.projectId, projectId),
                inArray(question.projectQuestionId, ids),
                versions,
            ),
        );
    for (const {
        questionId,
        directory: isDirectory,
        optionId,
        sourceVersion,
        translatedPrompt,
        translatedOption,
    } of readings) {
        if (
            !questionId ||
            !translatedPrompt.trim() ||
            (!isDirectory && (!optionId || !translatedOption?.trim()))
        )
            continue;
        const bundle: Bundle = bundles.get(questionId) ?? {
            directory: isDirectory,
            sourceVersion,
            translatedPrompt,
            translatedOptions: {},
        };
        if (optionId && translatedOption)
            bundle.translatedOptions[optionId] = translatedOption;
        bundles.set(questionId, bundle);
    }
    for (const q of questions) {
        const bundle = bundles.get(q.id);
        if (
            bundle &&
            !bundle.directory &&
            !q.options.every((o) => bundle.translatedOptions[o.id])
        )
            bundles.delete(q.id);
    }
    return bundles;
}

export async function readCapturedProjectSurveyWording({
    db,
    conversationId,
    conversationSlugId,
    displayLanguage,
    reference,
    rows,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    conversationSlugId: string;
    displayLanguage: SupportedDisplayLanguageCodes;
    reference:
        | { sourceId: number }
        | ({ id: number; revision: number } & CapturedWording);
    rows: readonly SurveyAggregateRow[];
}) {
    let pinned;
    if ("sourceId" in reference) {
        const versions = await db
            .select({
                projectId: source.projectId,
                revision: source.projectSurveyRevision,
                questionContentId: prompt.id,
                optionContentId: capturedOption.optionContentId,
            })
            .from(capture)
            .innerJoin(source, eq(source.captureId, capture.id))
            .innerJoin(
                conversationTable,
                and(
                    eq(conversationTable.id, capture.conversationId),
                    eq(conversationTable.projectId, source.projectId),
                ),
            )
            .innerJoin(
                capturedQuestion,
                eq(capturedQuestion.sourceId, source.id),
            )
            .innerJoin(
                capturedOption,
                eq(
                    capturedOption.surveyAggregateQuestionId,
                    capturedQuestion.id,
                ),
            )
            .innerJoin(
                prompt,
                eq(prompt.publicId, capturedQuestion.activityContentPublicId),
            )
            .where(
                and(
                    eq(capture.conversationId, conversationId),
                    eq(source.id, reference.sourceId),
                ),
            );
        const first = versions.at(0);
        if (!first?.projectId || !first.revision) return undefined;
        const optionContentIds: number[] = [];
        for (const version of versions) {
            if (version.optionContentId === null) return undefined;
            optionContentIds.push(version.optionContentId);
        }
        pinned = {
            id: first.projectId,
            revision: first.revision,
            questionContentIds: [
                ...new Set(versions.map((v) => v.questionContentId)),
            ],
            optionContentIds,
        };
    } else pinned = reference;
    const questions = new Map<
        string,
        { id: string; options: { id: string }[] }
    >();
    for (const row of rows) {
        if (row.surveyScope !== "project" || row.scope !== "overall") continue;
        const q = questions.get(row.questionId) ?? {
            id: row.questionId,
            options: [],
        };
        q.options.push({ id: row.optionId });
        questions.set(row.questionId, q);
    }
    const bundles = await readProjectSurveyTranslations({
        db,
        projectId: pinned.id,
        revision: pinned.revision,
        captured: pinned,
        questions: [...questions.values()],
        scope: { kind: "activity", conversationSlugId, displayLanguage },
    });
    return projectSurveyWording({ bundles, rows });
}

export function projectSurveyWording({
    bundles,
    rows,
}: {
    bundles: ReadonlyMap<string, Bundle>;
    rows: readonly SurveyAggregateRow[];
}) {
    const originals = new Map<
        string,
        SurveyQuestionResultDisplayContent["sourceContent"]
    >();
    for (const row of rows) {
        if (
            row.surveyScope !== "project" ||
            row.scope !== "overall" ||
            !bundles.has(row.questionId) ||
            (row.count === 0 && bundles.get(row.questionId)?.directory)
        )
            continue;
        const question = originals.get(row.questionId) ?? {
            questionText: row.question,
            options: [],
        };
        question.options.push({
            optionSlugId: row.optionId,
            optionText: row.option,
        });
        originals.set(row.questionId, question);
    }
    const readings: SurveyQuestionResultDisplayContent[] = [];
    for (const [questionSlugId, sourceContent] of originals) {
        const bundle = bundles.get(questionSlugId);
        if (!bundle) continue;
        readings.push({
            questionSlugId,
            sourceContent,
            displayContent: {
                sourceVersion: bundle.sourceVersion,
                status: "available",
                mode: "translated",
                translationControl: null,
                content: {
                    questionText: bundle.translatedPrompt,
                    options: bundle.directory
                        ? sourceContent.options
                        : sourceContent.options.map(({ optionSlugId }) => ({
                              optionSlugId,
                              optionText:
                                  bundle.translatedOptions[optionSlugId],
                          })),
                },
            },
        });
    }
    function localize(row: SurveyAggregateRow): SurveyAggregateRow {
        if (row.surveyScope !== "project") return row;
        const bundle = bundles.get(row.questionId);
        const option = bundle?.directory
            ? row.option
            : bundle?.translatedOptions[row.optionId];
        return bundle && option
            ? { ...row, question: bundle.translatedPrompt, option }
            : row;
    }
    return { localize, readings };
}
