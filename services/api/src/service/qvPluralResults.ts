import { isSingleChoice } from "@/shared/surveyChoice.js";
import { zodSurveyQuestionConstraints } from "@/shared/types/zod.js";
import {
    and,
    asc,
    desc,
    eq,
    getColumns,
    inArray,
    isNull,
    isNotNull,
    or,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import {
    conversationContentTable,
    conversationLinkTable,
    conversationTable,
    prioritizationRankingChoiceTable,
    prioritizationRankingConfigTable,
    surveyQuestionOptionContentTable as optionContent,
    surveyQuestionOptionTable as option,
    qvPluralBatchTable,
    qvPluralResultItemTable,
    qvPluralResultTable,
    surveyConfigTable,
    surveyQuestionContentTable,
    surveyQuestionTable,
} from "@/shared-backend/schema.js";
import type { Dto } from "@/shared/types/dto.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";
import { effectiveConversationIndexingWithProjectLookup } from "./conversationDiscovery.js";
import { loadPluralMappings } from "./qvPluralMapping.js";
import { loadPluralQuestions } from "./qvPluralQuestions.js";

const sourceVersion = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("omitted") }),
    z.object({
        kind: z.literal("mapping"),
        conversationId: z.int().positive(),
        viewId: z.int().positive(),
        candidateId: z.int().positive(),
    }),
    z.object({
        kind: z.literal("project_question"),
        questionId: z.uuid(),
        sourceVersion: z.uuid(),
        optionContentIds: z.array(z.int().positive()).min(2),
        revision: z.int().positive(),
        semanticVersion: z.int().positive(),
        protected: z.boolean(),
    }),
    z.object({
        kind: z.literal("activity_question"),
        conversationId: z.int().positive(),
        questionId: z.int().positive(),
        contentId: z.uuid(),
        revision: z.int().positive(),
        semanticVersion: z.int().positive(),
        protected: z.boolean(),
    }),
]);
const coverage = z.object({
    by_source: z.array(
        z.enum([
            "omitted",
            "no_ballots",
            "no_matches",
            "incomplete",
            "complete",
            "undisclosed",
        ]),
    ),
});

type PluralRanking = z.infer<typeof Dto.qvPluralRanking>;
type Source = z.infer<typeof sourceVersion>;
const storedSources = z
    .array(sourceVersion.catch({ kind: "omitted" }))
    .catch([]);

interface DisclosureScope {
    db: PostgresJsDatabase;
    conversationId: number;
    projectId: number;
}

async function loadActivitySources({
    db,
    conversationId,
    projectId,
    activityIds,
    questionIds,
}: DisclosureScope & {
    activityIds: ReadonlySet<number>;
    questionIds: ReadonlySet<number>;
}) {
    if (activityIds.size === 0) return [];

    // Read each activity's current policy, link and requested questions together.
    // A Mapping can supply opinion groups without being the linked survey source.
    const question = surveyQuestionTable;
    const questions = db
        .select({
            id: question.id,
            conversationId: surveyConfigTable.conversationId,
            semanticVersion: question.currentSemanticVersion,
            prompt: surveyQuestionContentTable.questionText,
            protected: question.isPublicAggregateSuppressionEnabled,
        })
        .from(question)
        .innerJoin(
            surveyConfigTable,
            eq(surveyConfigTable.id, question.surveyConfigId),
        )
        .innerJoin(
            surveyQuestionContentTable,
            eq(surveyQuestionContentTable.id, question.currentContentId),
        )
        .where(
            and(
                inArray(question.id, [...questionIds]),
                isNull(surveyConfigTable.deletedAt),
            ),
        )
        .as("plural_questions");
    const activity = conversationTable;
    return await db
        .select({
            id: activity.id,
            title: conversationContentTable.title,
            indexed: effectiveConversationIndexingWithProjectLookup(db),
            visibility: activity.communityResultsVisibility,
            isClosed: activity.isClosed,
            linkedId: conversationLinkTable.sourceConversationId,
            question: getColumns(questions),
        })
        .from(activity)
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, activity.currentContentId),
        )
        .leftJoin(
            conversationLinkTable,
            and(
                eq(conversationLinkTable.targetConversationId, conversationId),
                eq(conversationLinkTable.sourceConversationId, activity.id),
                eq(conversationLinkTable.sourceTypeAtPublish, "polis"),
            ),
        )
        .leftJoin(questions, eq(questions.conversationId, activity.id))
        .where(
            and(
                inArray(activity.id, [...activityIds]),
                eq(activity.projectId, projectId),
                readableAnalysisConversationCondition(db),
                or(
                    eq(activity.id, conversationId),
                    eq(activity.conversationType, "polis"),
                ),
            ),
        );
}

async function loadPluralDisclosure({
    db,
    conversationId,
    projectId,
    sources,
    batchIds,
    inputMode,
    snapshotId,
    publicAudience,
}: DisclosureScope & {
    sources: readonly Source[];
    batchIds: number[];
    inputMode: "closing" | "live";
    snapshotId: string;
    publicAudience: boolean;
}) {
    const activityIds = new Set<number>();
    const questionIds = new Set<number>();
    const projectVersions = new Set<string>();
    const contentIds = new Set<string>();
    for (const source of sources) {
        if (source.kind === "omitted") continue;
        if (source.kind === "project_question") {
            projectVersions.add(source.sourceVersion);
            continue;
        }
        activityIds.add(source.conversationId);
        if (source.kind === "activity_question") {
            questionIds.add(source.questionId);
            contentIds.add(source.contentId);
        }
    }

    const mappingDetails = sources.some(({ kind }) => kind === "mapping")
        ? await loadPluralMappings({ db, batchIds })
        : undefined;
    const activityDetails = contentIds.size
        ? await loadPluralQuestions({
              db,
              conversationId,
              snapshotId,
              inputMode,
              contentIds: [...contentIds],
          })
        : undefined;
    const projectQuestions = projectVersions.size
        ? await db
              .select({
                  questionId: surveyQuestionTable.projectQuestionId,
                  sourceVersion: surveyQuestionContentTable.publicId,
                  prompt: surveyQuestionContentTable.questionText,
                  revision: surveyConfigTable.currentRevision,
                  semanticVersion: surveyQuestionTable.currentSemanticVersion,
                  protected:
                      surveyQuestionTable.isPublicAggregateSuppressionEnabled,
                  constraints: surveyQuestionContentTable.constraints,
              })
              .from(surveyQuestionContentTable)
              .innerJoin(
                  surveyQuestionTable,
                  eq(
                      surveyQuestionTable.id,
                      surveyQuestionContentTable.surveyQuestionId,
                  ),
              )
              .innerJoin(
                  surveyConfigTable,
                  eq(surveyConfigTable.id, surveyQuestionTable.surveyConfigId),
              )
              .where(
                  and(
                      eq(surveyConfigTable.projectId, projectId),
                      isNull(surveyConfigTable.deletedAt),
                      isNotNull(surveyQuestionTable.currentContentId),
                      inArray(surveyQuestionContentTable.publicId, [
                          ...projectVersions,
                      ]),
                  ),
              )
        : [];
    const pinnedQuestions = new Map(
        projectQuestions.map((q) => [q.sourceVersion, q]),
    );
    const labelIds = sources.flatMap((s) =>
        s.kind === "project_question" ? s.optionContentIds : [],
    );
    const labels = labelIds.length
        ? await db
              .select({
                  id: optionContent.id,
                  label: optionContent.optionText,
                  questionId: surveyQuestionTable.projectQuestionId,
              })
              .from(optionContent)
              .innerJoin(
                  option,
                  eq(option.id, optionContent.surveyQuestionOptionId),
              )
              .innerJoin(
                  surveyQuestionTable,
                  eq(surveyQuestionTable.id, option.surveyQuestionId),
              )
              .where(
                  and(
                      eq(surveyQuestionTable.projectId, projectId),
                      inArray(optionContent.id, labelIds),
                  ),
              )
        : [];
    const byOption = new Map(labels.map((o) => [o.id, o]));
    const rows = await loadActivitySources({
        db,
        conversationId,
        projectId,
        activityIds,
        questionIds,
    });
    const activities = new Map(rows.map((row) => [row.id, row]));
    const activityQuestions = new Map(
        rows.flatMap(({ question }) =>
            question ? [[question.id, question] as const] : [],
        ),
    );

    // Only the lookups are shared: protection, version and coverage belong to
    // each recorded source position, including repeated sources across options.
    return function disclose({
        source,
        note,
        batchId,
    }: {
        source: Source;
        batchId: number;
        note: z.infer<typeof coverage>["by_source"][number] | undefined;
    }): PluralRanking["sources"][number] {
        const unavailable = { kind: "unavailable" } as const;
        const visibleCoverage = note !== "omitted" ? note : undefined;
        if (source.kind === "omitted") return unavailable;
        if (source.kind === "project_question") {
            const question = pinnedQuestions.get(source.sourceVersion);
            if (
                question?.questionId !== source.questionId ||
                question.revision < source.revision ||
                question.semanticVersion !== source.semanticVersion ||
                !isSingleChoice(
                    zodSurveyQuestionConstraints.parse(question.constraints),
                ) ||
                (publicAudience && (source.protected || question.protected))
            )
                return unavailable;
            const options = source.optionContentIds.flatMap((id) => {
                const label = byOption.get(id);
                return label?.questionId === source.questionId
                    ? [label.label]
                    : [];
            });
            if (options.length !== source.optionContentIds.length)
                return unavailable;
            return {
                kind: source.kind,
                label: question.prompt,
                resultStatus: "available",
                question: {
                    semanticVersion: source.semanticVersion,
                    revision: source.revision,
                    options,
                },
                coverage: visibleCoverage,
            };
        }
        const owner = activities.get(source.conversationId);
        if (
            !owner ||
            (publicAudience && owner.id !== conversationId && !owner.indexed)
        )
            return unavailable;
        const own = owner.id === conversationId;
        const hidden =
            publicAudience &&
            getCommunityResultsRestriction(owner) !== undefined;
        if (source.kind === "mapping") {
            if (own) return unavailable;
            const pinned = mappingDetails?.({ batchId, ...source });
            return hidden || !pinned
                ? {
                      kind: source.kind,
                      label: owner.title,
                      resultStatus: hidden ? "hidden" : "unavailable",
                  }
                : {
                      kind: source.kind,
                      resultStatus: "available",
                      label: pinned.title ?? owner.title,
                      mapping: pinned.mapping,
                      coverage: visibleCoverage,
                  };
        }
        const current = activityQuestions.get(source.questionId);
        const pinned = activityDetails?.(source);
        if (
            (!own && owner.linkedId === null) ||
            current?.conversationId !== owner.id ||
            current.semanticVersion !== source.semanticVersion ||
            (publicAudience &&
                (source.protected || current.protected || pinned?.protected))
        )
            return unavailable;
        const kind = own ? "activity_question" : "linked_mapping_question";
        if (hidden || !pinned)
            return {
                kind,
                label: current.prompt,
                resultStatus: hidden ? "hidden" : "unavailable",
            };
        return {
            kind,
            resultStatus: "available",
            label: pinned.label,
            question: pinned.question,
            coverage: visibleCoverage,
        };
    };
}

export async function readQvPluralResults({
    db,
    conversationId,
    projectId,
    closeId,
    snapshotId,
    inputMode,
    publicAudience,
    visibleItems,
}: DisclosureScope & {
    closeId: number;
    snapshotId: string;
    inputMode: "closing" | "live";
    publicAudience: boolean;
    visibleItems: ReadonlySet<string>;
}): Promise<{
    pluralRankings?: PluralRanking[];
    defaultPluralOptionId?: string;
}> {
    const config = (
        await db
            .select()
            .from(prioritizationRankingConfigTable)
            .where(
                eq(
                    prioritizationRankingConfigTable.conversationId,
                    conversationId,
                ),
            )
            .orderBy(desc(prioritizationRankingConfigTable.revision))
            .limit(1)
    ).at(0);
    if (!config?.enabled) return {};
    const choice = prioritizationRankingChoiceTable;
    const result = qvPluralResultTable;
    const batch = qvPluralBatchTable;
    const publications = await db
        .selectDistinctOn([choice.optionId, choice.position], {
            optionId: choice.optionId,
            label: choice.label,
            position: choice.position,
            resultId: result.id,
            batchId: batch.id,
            sources: result.sourceVersions,
            coverage: result.coverage,
        })
        .from(choice)
        .innerJoin(
            result,
            and(
                eq(choice.optionId, result.optionId),
                eq(result.snapshotId, snapshotId),
                eq(result.inputMode, inputMode),
            ),
        )
        .innerJoin(
            batch,
            and(
                eq(batch.id, result.batchId),
                eq(batch.closeId, closeId),
                eq(batch.conversationId, conversationId),
                eq(batch.status, "ready"),
                // A frozen ranking may be re-used when only its presentation changes.
                inputMode === "live"
                    ? eq(batch.configRevision, config.revision)
                    : undefined,
            ),
        )
        .where(
            and(
                eq(choice.conversationId, conversationId),
                eq(choice.revision, config.revision),
            ),
        )
        .orderBy(asc(choice.optionId), asc(choice.position), desc(batch.id));
    if (publications.length === 0) return {};

    const item = qvPluralResultItemTable;
    const scores = await db
        .select()
        .from(item)
        .where(
            inArray(
                item.resultId,
                publications.map(({ resultId }) => resultId),
            ),
        )
        .orderBy(desc(item.netHundredths), asc(item.itemSlugId));
    const scoresById = new Map<number, typeof scores>();
    for (const score of scores) {
        if (!visibleItems.has(score.itemSlugId)) continue;
        const group = scoresById.get(score.resultId);
        if (group === undefined) scoresById.set(score.resultId, [score]);
        else group.push(score);
    }
    const rankings = publications
        .sort((a, b) => a.position - b.position)
        .map((publication) => ({
            ...publication,
            sources: storedSources.parse(publication.sources),
        }));
    const disclose = await loadPluralDisclosure({
        db,
        conversationId,
        projectId,
        publicAudience,
        batchIds: rankings.map(({ batchId }) => batchId),
        inputMode,
        snapshotId,
        sources: rankings.flatMap(({ sources }) => sources),
    });
    const pluralRankings: PluralRanking[] = [];
    for (const publication of rankings) {
        const storedCoverage = coverage.safeParse(publication.coverage);
        const notes = storedCoverage.success
            ? storedCoverage.data.by_source
            : [];
        const sources = publication.sources.map((source, index) =>
            disclose({
                source,
                note: notes[index],
                batchId: publication.batchId,
            }),
        );
        // The coverage projection belongs to the whole option. Do not expose
        // parts of it if a source is private, absent or no longer readable.
        if (
            sources.some(
                (source) =>
                    source.kind === "unavailable" ||
                    source.resultStatus !== "available",
            )
        )
            for (const source of sources) {
                if (source.kind !== "unavailable") delete source.coverage;
            }
        let rank = 0;
        let previous: bigint | undefined;
        const items = (scoresById.get(publication.resultId) ?? []).map(
            (score, index) => {
                if (score.netHundredths !== previous) rank = index + 1;
                previous = score.netHundredths;
                return {
                    itemSlugId: score.itemSlugId,
                    rank,
                    supportHundredths: Number(score.supportHundredths),
                    oppositionHundredths: Number(score.oppositionHundredths),
                    netHundredths: Number(score.netHundredths),
                };
            },
        );
        pluralRankings.push({
            optionId: publication.optionId,
            label: publication.label,
            sources,
            items,
        });
    }
    return {
        pluralRankings,
        defaultPluralOptionId: pluralRankings.find(
            ({ optionId }) => optionId === config.defaultOptionId,
        )?.optionId,
    };
}
