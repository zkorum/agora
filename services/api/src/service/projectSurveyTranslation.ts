import { and, eq, inArray, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import {
    conversationTable,
    projectSurveyQuestionTranslationTable as translation,
    projectSurveyRevisionTable as revision,
    surveyChoiceCaptureSourceTable as source,
    surveyChoiceCaptureTable as capture,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { ProjectSurveyQuestion } from "@/shared/projectSurvey.js";
import {
    MAX_LENGTH_SURVEY_OPTION,
    MAX_LENGTH_SURVEY_QUESTION,
} from "@/shared/shared.js";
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

const label = z.string().trim().min(1);
const translatedOptions = z.record(z.uuid(), label);
type Bundle = Pick<
    typeof translation.$inferSelect,
    "translatedPrompt" | "translatedOptions" | "sourceKind"
>;

/** Call with the authorized definition and its primary reader. */
export async function readProjectSurveyTranslations({
    db,
    projectId,
    revision,
    questions,
    scope,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    revision: number;
    questions: readonly ProjectSurveyQuestion[];
    scope: DisplayScope;
}) {
    const bundles = new Map<string, Bundle>();
    if (!questions.length) return bundles;
    const target = await allowedTarget({ db, projectId, scope });
    if (!target) return bundles;
    const byId = new Map(questions.map((question) => [question.id, question]));
    const rows = await db
        .select({
            questionId: translation.questionId,
            translatedPrompt: translation.translatedPrompt,
            translatedOptions: translation.translatedOptions,
            sourceKind: translation.sourceKind,
        })
        .from(translation)
        .where(
            and(
                eq(translation.projectId, projectId),
                eq(translation.revision, revision),
                inArray(translation.questionId, [...byId.keys()]),
                eq(translation.displayLanguageCode, target),
                isNull(translation.deletedAt),
            ),
        );
    for (const row of rows) {
        const question = byId.get(row.questionId);
        const prompt = row.translatedPrompt.trim();
        const options = translatedOptions.safeParse(row.translatedOptions);
        if (
            !question ||
            !prompt ||
            !options.success ||
            Object.keys(options.data).length !== question.options.length ||
            !question.options.every(({ id }) => Object.hasOwn(options.data, id))
        )
            continue;
        // Manual localizations are authored variants and use original-mode limits.
        if (
            row.sourceKind === "manual" &&
            (prompt.length > MAX_LENGTH_SURVEY_QUESTION ||
                Object.values(options.data).some(
                    (value) => value.length > MAX_LENGTH_SURVEY_OPTION,
                ))
        )
            continue;
        bundles.set(row.questionId, {
            translatedPrompt: prompt,
            translatedOptions: options.data,
            sourceKind: row.sourceKind,
        });
    }
    return bundles;
}

/** Only a retained capture can identify the revision behind a historical row. */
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
    reference: { sourceId: number } | { qvInputSnapshotId: string };
    rows: readonly SurveyAggregateRow[];
}) {
    const sources = await db
        .select({
            projectId: revision.projectId,
            revision: revision.revision,
            sourceVersion: revision.sourceVersion,
            definition: revision.definition,
        })
        .from(capture)
        .innerJoin(source, eq(source.captureId, capture.id))
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, capture.conversationId),
        )
        .innerJoin(
            revision,
            and(
                eq(revision.projectId, source.projectId),
                eq(revision.revision, source.projectSurveyRevision),
                eq(revision.projectId, conversationTable.projectId),
            ),
        )
        .where(
            and(
                eq(capture.conversationId, conversationId),
                "sourceId" in reference
                    ? eq(source.id, reference.sourceId)
                    : eq(
                          capture.qvInputSnapshotId,
                          reference.qvInputSnapshotId,
                      ),
            ),
        );
    const pinned = sources.at(0);
    if (!pinned?.definition) return undefined;
    const captured = new Map(
        pinned.definition.questions.map((question) => [
            question.id,
            {
                question,
                labels: new Map(question.options.map((o) => [o.id, o.label])),
            },
        ]),
    );
    const included = new Set<string>();
    for (const row of rows) {
        if (row.surveyScope !== "project") continue;
        const entry = captured.get(row.questionId);
        if (!entry) continue;
        if (
            entry.question.prompt !== row.question ||
            entry.labels.get(row.optionId) !== row.option
        )
            captured.delete(row.questionId);
        else included.add(row.questionId);
    }
    const bundles = await readProjectSurveyTranslations({
        db,
        projectId: pinned.projectId,
        revision: pinned.revision,
        questions: pinned.definition.questions.filter(
            ({ id }) => included.has(id) && captured.has(id),
        ),
        scope: { kind: "activity", conversationSlugId, displayLanguage },
    });
    return projectSurveyWording({
        bundles,
        sourceVersion: pinned.sourceVersion,
        rows,
    });
}

export function projectSurveyWording({
    bundles,
    sourceVersion,
    rows,
}: {
    bundles: ReadonlyMap<string, Bundle>;
    sourceVersion: string;
    rows: readonly SurveyAggregateRow[];
}) {
    // Project questions have no reader queue. Return the two already authorized
    // variants once per question, using only options present in the report.
    const originals = new Map<
        string,
        SurveyQuestionResultDisplayContent["sourceContent"]
    >();
    for (const row of rows) {
        if (
            row.surveyScope !== "project" ||
            row.scope !== "overall" ||
            bundles.get(row.questionId)?.sourceKind !== "machine"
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
                sourceVersion,
                status: "available",
                mode: "translated",
                translationControl: null,
                content: {
                    questionText: bundle.translatedPrompt,
                    options: sourceContent.options.map(({ optionSlugId }) => ({
                        optionSlugId,
                        optionText: bundle.translatedOptions[optionSlugId],
                    })),
                },
            },
        });
    }
    function localize(row: SurveyAggregateRow): SurveyAggregateRow {
        if (row.surveyScope !== "project") return row;
        const bundle = bundles.get(row.questionId);
        const option = bundle?.translatedOptions[row.optionId];
        return bundle && option
            ? { ...row, question: bundle.translatedPrompt, option }
            : row;
    }
    return { localize, readings };
}
