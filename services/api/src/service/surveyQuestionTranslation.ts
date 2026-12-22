import { and, eq, inArray, or } from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import {
    contentTranslationWorkTable as work,
    surveyQuestionContentTranslationTable as questionTranslation,
    surveyQuestionOptionContentTranslationTable as optionTranslation,
} from "@/shared-backend/schema.js";
import { translationSourceMatchesCurrentSource } from "@/shared-backend/translate.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type {
    SurveyAggregateRow,
    SurveyQuestionContentVariant,
    SurveyQuestionResultDisplayContent,
} from "@/shared/types/zod.js";
import { toSurveyQuestionDisplayContent } from "./conversationContent.js";
import type { ContentDisplayPreferences } from "./displayContent.js";
import {
    buildLocalizedSurveyQuestionContent,
    type ContentTranslationRequestMode,
    type MissingContentTranslationStatus,
    type SurveyQuestionLocalizedContentSource,
    toMissingContentTranslationStatus,
} from "./contentTranslationContent.js";

export function capturedActivityQuestions(rows: readonly SurveyAggregateRow[]) {
    const questions = new Map<string, SurveyQuestionContentVariant>();
    for (const row of rows) {
        if (row.surveyScope === "project" || row.scope !== "overall") continue;
        const question: SurveyQuestionContentVariant = questions.get(
            row.questionId,
        ) ?? {
            questionText: row.question,
            options: [],
        };
        if (!("geographicPath" in row))
            question.options.push({
                optionSlugId: row.optionId,
                optionText: row.option,
            });
        questions.set(row.questionId, question);
    }
    return questions;
}

export function matchesCapturedQuestion({
    source,
    question,
}: {
    source: SurveyQuestionContentVariant;
    question: SurveyQuestionContentVariant | undefined;
}): boolean {
    return (
        source.questionText === question?.questionText &&
        source.options.length === question.options.length &&
        source.options.every(
            (option, index) =>
                option.optionSlugId === question.options[index]?.optionSlugId &&
                option.optionText === question.options[index]?.optionText,
        )
    );
}

interface SurveyTranslationRead {
    db: ReplicaDatabase;
    sources: readonly SurveyQuestionLocalizedContentSource[];
    targetLanguageCode: SupportedDisplayLanguageCodes;
}

export async function surveyQuestionReadings({
    db,
    sources,
    preferences,
}: Omit<SurveyTranslationRead, "targetLanguageCode"> & {
    preferences: ContentDisplayPreferences;
}): Promise<SurveyQuestionResultDisplayContent[]> {
    const targetLanguageCode = preferences.targetLanguage;
    const localized = preferences.translationAllowed
        ? await buildSurveyQuestionResponses({
              db,
              sources,
              targetLanguageCode,
              requestMode: "read_existing",
          })
        : sources.map((source) =>
              buildLocalizedSurveyQuestionContent({
                  source,
                  targetLanguageCode,
                  translation: undefined,
                  missingTranslationStatus: "not_requested",
              }),
          );
    return localized.flatMap(({ subject, content }) => {
        const sourceContent = content.variants.original;
        if (!sourceContent) return [];
        return [
            {
                questionSlugId: subject.questionSlugId,
                sourceContent,
                displayContent: toSurveyQuestionDisplayContent({
                    content,
                    ...preferences,
                }),
            },
        ];
    });
}

interface VersionedText {
    contentId: number;
    sourceLanguageCode: string | null;
}

function freshTranslations<T extends VersionedText>({
    sources,
    rows,
}: {
    sources: readonly VersionedText[];
    rows: readonly T[];
}) {
    const languages = new Map(
        sources.map((source) => [source.contentId, source.sourceLanguageCode]),
    );
    return rows.filter((row) => {
        const currentSourceLanguageCode = languages.get(row.contentId);
        return (
            currentSourceLanguageCode !== undefined &&
            translationSourceMatchesCurrentSource({
                currentSourceLanguageCode,
                translationSourceLanguageCode: row.sourceLanguageCode,
            })
        );
    });
}

// Work identifies the set of option revisions, independently of display order.
export function getSurveyQuestionOptionContentIds(
    source: SurveyQuestionLocalizedContentSource,
): number[] {
    return source.options
        .map((option) => option.contentId)
        .sort((a, b) => a - b);
}

async function readMissingStatuses({
    db,
    sources,
    targetLanguageCode,
}: SurveyTranslationRead) {
    const statuses = new Map<number, MissingContentTranslationStatus>();
    // Match the exact work key in PostgreSQL, including for option-only edits
    // that leave the prompt's content ID unchanged.
    const batchSize = 500;
    for (let start = 0; start < sources.length; start += batchSize) {
        const batch = sources.slice(start, start + batchSize);
        const rows = await db
            .select({
                contentId: work.surveyQuestionContentId,
                status: work.status,
            })
            .from(work)
            .where(
                and(
                    eq(work.sourceKind, "survey_question"),
                    eq(work.displayLanguageCode, targetLanguageCode),
                    or(
                        ...batch.map((source) =>
                            and(
                                eq(
                                    work.surveyQuestionContentId,
                                    source.contentId,
                                ),
                                eq(
                                    work.surveyQuestionOptionContentIds,
                                    getSurveyQuestionOptionContentIds(source),
                                ),
                            ),
                        ),
                    ),
                ),
            );
        for (const { contentId, status } of rows) {
            if (contentId !== null) {
                statuses.set(
                    contentId,
                    toMissingContentTranslationStatus(status),
                );
            }
        }
    }
    return statuses;
}

async function readTranslatedOptions({
    db,
    sources,
    targetLanguageCode,
}: SurveyTranslationRead) {
    const options = sources.flatMap((source) => source.options);
    const translated = new Map<number, string>();
    // Bound the option list separately: a question can have many choices.
    const batchSize = 1000;
    for (let start = 0; start < options.length; start += batchSize) {
        const batch = options.slice(start, start + batchSize);
        const rows = await db
            .select({
                contentId: optionTranslation.surveyQuestionOptionContentId,
                translatedOptionText: optionTranslation.translatedOptionText,
                sourceLanguageCode: optionTranslation.sourceLanguageCode,
            })
            .from(optionTranslation)
            .where(
                and(
                    eq(
                        optionTranslation.displayLanguageCode,
                        targetLanguageCode,
                    ),
                    inArray(
                        optionTranslation.surveyQuestionOptionContentId,
                        batch.map((option) => option.contentId),
                    ),
                ),
            );
        for (const row of freshTranslations({ sources: batch, rows })) {
            translated.set(row.contentId, row.translatedOptionText);
        }
    }
    return translated;
}

export async function buildSurveyQuestionResponses({
    db,
    sources,
    targetLanguageCode,
    requestMode,
}: SurveyTranslationRead & { requestMode: ContentTranslationRequestMode }) {
    if (sources.length === 0) return [];
    const rows = await db
        .select({
            contentId: questionTranslation.surveyQuestionContentId,
            translatedQuestionText: questionTranslation.translatedQuestionText,
            sourceLanguageCode: questionTranslation.sourceLanguageCode,
            sourceRawLanguageCode: questionTranslation.sourceRawLanguageCode,
            sourceLanguageProvider: questionTranslation.sourceLanguageProvider,
            sourceLanguageConfidence:
                questionTranslation.sourceLanguageConfidence,
        })
        .from(questionTranslation)
        .where(
            and(
                eq(questionTranslation.displayLanguageCode, targetLanguageCode),
                inArray(
                    questionTranslation.surveyQuestionContentId,
                    sources.map((source) => source.contentId),
                ),
            ),
        );
    const translations = new Map(
        freshTranslations({ sources, rows }).map((row) => [row.contentId, row]),
    );
    const translatedOptionsByContentId = await readTranslatedOptions({
        db,
        sources: sources.filter((source) => translations.has(source.contentId)),
        targetLanguageCode,
    });
    const statuses =
        requestMode === "read_existing"
            ? await readMissingStatuses({
                  db,
                  sources: sources.filter(
                      (source) =>
                          !translations.has(source.contentId) ||
                          source.options.some(
                              (option) =>
                                  !translatedOptionsByContentId.has(
                                      option.contentId,
                                  ),
                          ),
                  ),
                  targetLanguageCode,
              })
            : undefined;
    return sources.map((source) => {
        const translation = translations.get(source.contentId);
        return buildLocalizedSurveyQuestionContent({
            source,
            targetLanguageCode,
            translation: translation && {
                ...translation,
                translatedOptionsByContentId,
            },
            missingTranslationStatus:
                requestMode === "queue_if_missing"
                    ? "pending"
                    : (statuses?.get(source.contentId) ?? "not_requested"),
        });
    });
}
