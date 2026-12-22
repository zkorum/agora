import { httpErrors } from "@fastify/sensible";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { generateRandomSlugId } from "@/crypto.js";
import {
    conversationExportDisclosureTable,
    surveyConfigTable,
    surveyExportAnswerTable,
    surveyGeographicChoiceTable,
    surveyResponseTable,
    surveyQuestionTable,
    surveyQuestionContentTable,
    surveyQuestionOptionTable,
    surveyQuestionOptionContentTable,
} from "@/shared-backend/schema.js";
import type { SurveyQuestionConfig } from "@/shared/types/zod.js";
import type {
    ActiveSurveyConfigRecord,
    ActiveSurveyOptionRecord,
} from "../surveyParticipation.js";
import {
    contentLanguageMetadataUpdateValues,
    UNKNOWN_CONTENT_LANGUAGE_METADATA,
    type ContentLanguageMetadata,
} from "../contentLanguageMetadata.js";
import type { SurveyQuestionContentSource } from "../contentTranslation.js";
import {
    surveyChoiceConfig,
    type ProjectSurvey,
} from "@/shared/projectSurvey.js";
import { surveyQuestionEdit } from "@/shared/surveyChoice.js";
import { surveyQuestionToConfig } from "./form.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { loadSurveyQuestions } from "./questions.js";
import { returnedRow } from "./returnedRow.js";
import { validateGeographicQuestion } from "./geography.js";

export type SurveyOwner =
    | { conversationId: number; projectId?: never }
    | { projectId: number; conversationId?: never };

interface DefinitionWrite {
    db: PostgresJsDatabase;
    owner: SurveyOwner;
    now: Date;
    sourceLanguageMetadata: ContentLanguageMetadata;
}

export async function retireSurvey({
    db,
    owner,
    surveyConfigId,
    now,
}: {
    db: PostgresJsDatabase;
    owner: SurveyOwner;
    surveyConfigId: number;
    now: Date;
}) {
    await db
        .update(surveyConfigTable)
        .set({
            deletedAt: now,
            updatedAt: now,
            currentRevision:
                owner.conversationId !== undefined
                    ? sql`${surveyConfigTable.currentRevision} + 1`
                    : undefined,
        })
        .where(eq(surveyConfigTable.id, surveyConfigId));
    if (owner.conversationId !== undefined) {
        await db
            .update(conversationExportDisclosureTable)
            .set({
                revision: sql`${conversationExportDisclosureTable.revision} + 1`,
            })
            .where(
                eq(
                    conversationExportDisclosureTable.conversationId,
                    owner.conversationId,
                ),
            );
    }
    const scope =
        owner.projectId !== undefined
            ? eq(surveyResponseTable.projectId, owner.projectId)
            : eq(surveyResponseTable.conversationId, owner.conversationId);
    await db
        .update(surveyResponseTable)
        .set({ completedAt: null })
        .where(and(scope, isNotNull(surveyResponseTable.completedAt)));
    const responses = db
        .select({ id: surveyResponseTable.id })
        .from(surveyResponseTable)
        .where(scope);
    await db
        .update(surveyExportAnswerTable)
        .set({
            responseId: null,
            answerId: null,
            optionSelectionId: null,
            writeInVersion: null,
        })
        .where(inArray(surveyExportAnswerTable.responseId, responses));
}

async function insertPrompt({
    db,
    surveyQuestionId,
    question,
    now,
    sourceLanguageMetadata,
}: Omit<DefinitionWrite, "owner"> & {
    surveyQuestionId: number;
    question: SurveyQuestionConfig;
}) {
    const rows = await db
        .insert(surveyQuestionContentTable)
        .values({
            surveyQuestionId,
            questionText: question.questionText,
            constraints: question.constraints,
            ...contentLanguageMetadataUpdateValues(sourceLanguageMetadata),
            createdAt: now,
        })
        .returning({
            id: surveyQuestionContentTable.id,
            publicId: surveyQuestionContentTable.publicId,
        });
    return returnedRow(rows);
}

export async function insertSurveyQuestion({
    db,
    surveyConfigId,
    owner,
    question,
    now,
    sourceLanguageMetadata,
}: DefinitionWrite & {
    surveyConfigId: number;
    question: SurveyQuestionConfig;
}): Promise<
    Omit<SurveyQuestionContentSource, "conversationId" | "conversationSlugId">
> {
    const project = owner.projectId !== undefined;
    const questionSlugId = project
        ? generateRandomSlugId(6)
        : (question.questionSlugId ?? generateRandomSlugId());
    const insertedQuestions = await db
        .insert(surveyQuestionTable)
        .values({
            slugId: questionSlugId,
            surveyConfigId,
            ...owner,
            projectQuestionId: project ? question.questionSlugId : undefined,
            questionType: question.questionType,
            choiceDisplay: question.choiceDisplay,
            currentContentId: null,
            currentSemanticVersion: 1,
            displayOrder: question.displayOrder,
            isRequired: question.isRequired,
            isPublicAggregateSuppressionEnabled:
                question.isPublicAggregateSuppressionEnabled,
            createdAt: now,
            updatedAt: now,
        })
        .onConflictDoNothing({
            target: [
                surveyQuestionTable.projectId,
                surveyQuestionTable.projectQuestionId,
            ],
        })
        .returning({ id: surveyQuestionTable.id });
    if (!insertedQuestions.length)
        throw httpErrors.badRequest(
            "Removed survey question IDs cannot be reused",
        );
    const surveyQuestionId = returnedRow(insertedQuestions).id;

    const write = { db, owner, surveyQuestionId, now, sourceLanguageMetadata };
    const content = await insertPrompt({ ...write, question });
    await db
        .update(surveyQuestionTable)
        .set({ currentContentId: content.id })
        .where(eq(surveyQuestionTable.id, surveyQuestionId));

    await validateGeographicQuestion({ db, question });
    const options = await insertOptions({ ...write, added: question.options });
    return {
        questionSlugId,
        questionId: surveyQuestionId,
        contentId: content.id,
        publicId: content.publicId,
        questionText: question.questionText,
        ...contentLanguageMetadataUpdateValues(sourceLanguageMetadata),
        options,
    };
}

async function insertOptions({
    db,
    owner,
    surveyQuestionId,
    added,
    now,
    sourceLanguageMetadata,
}: DefinitionWrite & {
    surveyQuestionId: number;
    added: SurveyQuestionConfig["options"];
}) {
    const project = owner.projectId !== undefined;
    const options = added.map((option) => ({
        ...option,
        slugId: project
            ? generateRandomSlugId()
            : (option.optionSlugId ?? generateRandomSlugId()),
    }));
    const optionSources: SurveyQuestionContentSource["options"] = [];
    if (options.length > 0) {
        const insertedOptions = await db
            .insert(surveyQuestionOptionTable)
            .values(
                options.map(
                    ({ slugId, optionSlugId, displayOrder, allowsText }) => ({
                        slugId,
                        projectOptionId: project ? optionSlugId : undefined,
                        allowsText,
                        surveyQuestionId,
                        displayOrder,
                        createdAt: now,
                        updatedAt: now,
                    }),
                ),
            )
            .onConflictDoNothing({
                target: [
                    surveyQuestionOptionTable.surveyQuestionId,
                    surveyQuestionOptionTable.projectOptionId,
                ],
                where: isNotNull(surveyQuestionOptionTable.projectOptionId),
            })
            .returning({
                id: surveyQuestionOptionTable.id,
                slugId: surveyQuestionOptionTable.slugId,
            });
        if (insertedOptions.length !== options.length)
            throw httpErrors.badRequest(
                "Removed survey option IDs cannot be reused",
            );
        const ids = new Map(insertedOptions.map((row) => [row.slugId, row.id]));
        const inserted = options.map(({ slugId, optionText }) => {
            const surveyQuestionOptionId = ids.get(slugId);
            if (surveyQuestionOptionId === undefined)
                throw new Error("Missing inserted survey option");
            return { slugId, surveyQuestionOptionId, optionText };
        });
        const metadata = contentLanguageMetadataUpdateValues(
            sourceLanguageMetadata,
        );
        const contents = await db
            .insert(surveyQuestionOptionContentTable)
            .values(
                inserted.map(({ surveyQuestionOptionId, optionText }) => ({
                    surveyQuestionOptionId,
                    optionText,
                    ...metadata,
                    createdAt: now,
                })),
            )
            .returning({
                optionId:
                    surveyQuestionOptionContentTable.surveyQuestionOptionId,
                id: surveyQuestionOptionContentTable.id,
                publicId: surveyQuestionOptionContentTable.publicId,
            });
        await db
            .update(surveyQuestionOptionTable)
            .set({ currentContentId: surveyQuestionOptionContentTable.id })
            .from(surveyQuestionOptionContentTable)
            .where(
                and(
                    eq(
                        surveyQuestionOptionTable.id,
                        surveyQuestionOptionContentTable.surveyQuestionOptionId,
                    ),
                    inArray(
                        surveyQuestionOptionContentTable.id,
                        contents.map((row) => row.id),
                    ),
                ),
            );
        const byOption = new Map(contents.map((row) => [row.optionId, row]));
        for (const { slugId, surveyQuestionOptionId, optionText } of inserted) {
            const content = byOption.get(surveyQuestionOptionId);
            if (!content)
                throw new Error("Missing inserted survey option content");
            optionSources.push({
                optionSlugId: slugId,
                contentId: content.id,
                publicId: content.publicId,
                optionText,
                ...metadata,
            });
        }
    }

    return optionSources;
}

async function insertLabel({
    db,
    surveyQuestionOptionId,
    optionText,
    sourceLanguageMetadata,
    now,
}: Omit<DefinitionWrite, "owner"> & {
    surveyQuestionOptionId: number;
    optionText: string;
}) {
    const rows = await db
        .insert(surveyQuestionOptionContentTable)
        .values({
            surveyQuestionOptionId,
            optionText,
            ...contentLanguageMetadataUpdateValues(sourceLanguageMetadata),
            createdAt: now,
        })
        .returning({ currentContentId: surveyQuestionOptionContentTable.id });
    return returnedRow(rows);
}

async function replaceOptions({
    db,
    owner,
    surveyQuestionId,
    previous,
    options,
    now,
    sourceLanguageMetadata,
}: DefinitionWrite & {
    surveyQuestionId: number;
    previous: ActiveSurveyOptionRecord[];
    options: SurveyQuestionConfig["options"];
}) {
    const remaining = new Map(previous.map((o) => [o.slugId, o]));
    const unchanged: number[] = [];
    const added: SurveyQuestionConfig["options"] = [];
    for (const option of options) {
        const existing = option.optionSlugId
            ? remaining.get(option.optionSlugId)
            : undefined;
        if (!existing) {
            added.push(option);
            continue;
        }
        remaining.delete(existing.slugId);
        const changed = option.optionText !== existing.optionText;
        const contentChange = changed
            ? await insertLabel({
                  db,
                  surveyQuestionOptionId: existing.id,
                  optionText: option.optionText,
                  sourceLanguageMetadata,
                  now,
              })
            : {};
        const edited =
            changed ||
            existing.displayOrder !== option.displayOrder ||
            (option.allowsText !== undefined &&
                option.allowsText !== existing.allowsText);
        if (!edited) {
            unchanged.push(existing.id);
            continue;
        }
        await db
            .update(surveyQuestionOptionTable)
            .set({
                ...contentChange,
                allowsText: option.allowsText,
                displayOrder: option.displayOrder,
                updatedAt: now,
            })
            .where(eq(surveyQuestionOptionTable.id, existing.id));
    }
    if (unchanged.length)
        await db
            .update(surveyQuestionOptionTable)
            .set({
                displayOrder: sql`-1 - ${surveyQuestionOptionTable.displayOrder}`,
            })
            .where(inArray(surveyQuestionOptionTable.id, unchanged));
    if (remaining.size)
        await db
            .update(surveyQuestionOptionTable)
            .set({
                currentContentId: null,
                allowsText: false,
                displayOrder: sql`-1 - ${surveyQuestionOptionTable.displayOrder}`,
                updatedAt: now,
            })
            .where(
                inArray(
                    surveyQuestionOptionTable.id,
                    [...remaining.values()].map((o) => o.id),
                ),
            );
    if (added.length)
        await insertOptions({
            db,
            owner,
            surveyQuestionId,
            added,
            now,
            sourceLanguageMetadata,
        });
}

export async function replaceSurveyQuestions({
    db,
    owner,
    existingSurveyConfig,
    surveyConfig,
    now,
    sourceLanguageMetadata,
}: DefinitionWrite & {
    existingSurveyConfig: ActiveSurveyConfigRecord;
    surveyConfig: { questions: SurveyQuestionConfig[] };
}): Promise<{ didQuestionEligibilityChange: boolean }> {
    const existingQuestionsBySlugId = new Map(
        existingSurveyConfig.questions.map((question) => [
            question.slugId,
            question,
        ]),
    );
    let didQuestionEligibilityChange = false;

    await db
        .update(surveyQuestionTable)
        .set({ displayOrder: sql`-1 - ${surveyQuestionTable.displayOrder}` })
        .where(
            and(
                eq(surveyQuestionTable.surveyConfigId, existingSurveyConfig.id),
                isNotNull(surveyQuestionTable.currentContentId),
            ),
        );
    const nextQuestionSlugIds = new Set(
        surveyConfig.questions.map((question) => question.questionSlugId),
    );
    const retainedQuestionIds = existingSurveyConfig.questions
        .filter(
            (question) =>
                nextQuestionSlugIds.has(question.slugId) &&
                !question.constraints.geography?.resolved,
        )
        .map((question) => question.id);
    if (retainedQuestionIds.length > 0)
        await db
            .update(surveyQuestionOptionTable)
            .set({
                displayOrder: sql`-1 - ${surveyQuestionOptionTable.displayOrder}`,
            })
            .where(
                and(
                    inArray(
                        surveyQuestionOptionTable.surveyQuestionId,
                        retainedQuestionIds,
                    ),
                    isNotNull(surveyQuestionOptionTable.currentContentId),
                ),
            );

    const renamedOutside = surveyConfig.questions.flatMap((question) => {
        const existing =
            question.questionSlugId &&
            existingQuestionsBySlugId.get(question.questionSlugId);
        const next = question.constraints.geography;
        return existing &&
            next?.resolved &&
            next.outsideLabel &&
            next.outsideLabel !== existing.constraints.geography?.outsideLabel
            ? [existing.id]
            : [];
    });
    const outsideOptions = renamedOutside.length
        ? await db
              .select({
                  id: surveyQuestionOptionTable.id,
                  questionId: surveyQuestionOptionTable.surveyQuestionId,
              })
              .from(surveyQuestionOptionTable)
              .innerJoin(
                  surveyGeographicChoiceTable,
                  eq(
                      surveyGeographicChoiceTable.optionId,
                      surveyQuestionOptionTable.id,
                  ),
              )
              .where(
                  and(
                      inArray(
                          surveyQuestionOptionTable.surveyQuestionId,
                          renamedOutside,
                      ),
                      isNotNull(surveyQuestionOptionTable.currentContentId),
                      eq(surveyGeographicChoiceTable.outside, true),
                  ),
              )
        : [];
    for (const question of surveyConfig.questions) {
        const existingQuestion =
            question.questionSlugId === undefined
                ? undefined
                : existingQuestionsBySlugId.get(question.questionSlugId);
        if (existingQuestion === undefined) {
            didQuestionEligibilityChange = true;
            await insertSurveyQuestion({
                db,
                surveyConfigId: existingSurveyConfig.id,
                owner,
                question,
                now,
                sourceLanguageMetadata,
            });
            continue;
        }

        if (
            existingQuestion.isPublicAggregateSuppressionEnabled &&
            !question.isPublicAggregateSuppressionEnabled
        ) {
            throw httpErrors.badRequest(
                "Public aggregate suppression cannot be disabled after it was enabled",
            );
        }

        const { constraintsChanged, meaningChanged } = surveyQuestionEdit({
            previous: surveyQuestionToConfig({ question: existingQuestion }),
            next: question,
        });
        const questionTextChanged =
            existingQuestion.questionText !== question.questionText;
        const write = {
            db,
            owner,
            surveyQuestionId: existingQuestion.id,
            now,
            sourceLanguageMetadata,
        };
        const contentChange =
            questionTextChanged ||
            constraintsChanged ||
            (question.constraints.geography && meaningChanged)
                ? {
                      currentContentId: (
                          await insertPrompt({ ...write, question })
                      ).id,
                  }
                : {};
        const before = existingQuestion.constraints.geography;
        const after = question.constraints.geography;
        await validateGeographicQuestion({ db, question });
        const activeOptions = and(
            eq(surveyQuestionOptionTable.surveyQuestionId, existingQuestion.id),
            isNotNull(surveyQuestionOptionTable.currentContentId),
        );
        if (before?.resolved && after?.resolved && !meaningChanged) {
            const outside = outsideOptions.find(
                (o) => o.questionId === existingQuestion.id,
            );
            if (outside && after.outsideLabel) {
                const label = await insertLabel({
                    ...write,
                    surveyQuestionOptionId: outside.id,
                    optionText: after.outsideLabel,
                });
                await db
                    .update(surveyQuestionOptionTable)
                    .set({ ...label, updatedAt: now })
                    .where(eq(surveyQuestionOptionTable.id, outside.id));
            }
        } else {
            if (before?.resolved) {
                await db
                    .update(surveyQuestionOptionTable)
                    .set({ currentContentId: null, updatedAt: now })
                    .where(activeOptions);
            }
            await replaceOptions({
                ...write,
                previous: before?.resolved ? [] : existingQuestion.options,
                options: question.options,
            });
        }

        const nextSemanticVersion =
            existingQuestion.currentSemanticVersion + Number(meaningChanged);
        if (
            nextSemanticVersion !== existingQuestion.currentSemanticVersion ||
            existingQuestion.isRequired !== question.isRequired
        ) {
            didQuestionEligibilityChange = true;
        }
        await db
            .update(surveyQuestionTable)
            .set({
                ...contentChange,
                questionType: question.questionType,
                choiceDisplay: question.choiceDisplay,
                currentSemanticVersion: nextSemanticVersion,
                displayOrder: question.displayOrder,
                isRequired: question.isRequired,
                isPublicAggregateSuppressionEnabled:
                    question.isPublicAggregateSuppressionEnabled,
                updatedAt: now,
            })
            .where(eq(surveyQuestionTable.id, existingQuestion.id));
    }

    for (const existingQuestion of existingSurveyConfig.questions) {
        if (!nextQuestionSlugIds.has(existingQuestion.slugId)) {
            didQuestionEligibilityChange = true;
            await db
                .update(surveyQuestionOptionTable)
                .set({ allowsText: false })
                .where(
                    and(
                        eq(
                            surveyQuestionOptionTable.surveyQuestionId,
                            existingQuestion.id,
                        ),
                        eq(surveyQuestionOptionTable.allowsText, true),
                    ),
                );
            await db
                .update(surveyQuestionTable)
                .set({
                    currentContentId: null,
                    displayOrder: existingQuestion.displayOrder,
                    updatedAt: now,
                })
                .where(eq(surveyQuestionTable.id, existingQuestion.id));
        }
    }

    await db
        .update(surveyConfigTable)
        .set({
            currentRevision: existingSurveyConfig.currentRevision + 1,
            updatedAt: now,
        })
        .where(eq(surveyConfigTable.id, existingSurveyConfig.id));

    return { didQuestionEligibilityChange };
}

export async function publishProjectQuestions({
    db,
    projectId,
    revision,
    survey,
    now,
}: {
    db: PostgresTransaction;
    projectId: number;
    revision: number;
    survey: ProjectSurvey | undefined;
    now: Date;
}) {
    const configs = await db
        .select({
            id: surveyConfigTable.id,
            currentRevision: surveyConfigTable.currentRevision,
        })
        .from(surveyConfigTable)
        .where(
            and(
                eq(surveyConfigTable.projectId, projectId),
                isNull(surveyConfigTable.deletedAt),
            ),
        );
    const questions: SurveyQuestionConfig[] =
        survey?.questions.map((q, displayOrder) => {
            const config = surveyChoiceConfig(q);
            return {
                ...config,
                questionSlugId: q.id,
                questionType: "choice",
                choiceDisplay: q.geography ? "dropdown" : "auto",
                displayOrder,
                isPublicAggregateSuppressionEnabled:
                    q.isPublicAggregateSuppressionEnabled,
                constraints: {
                    type: "choice",
                    ...config.constraints,
                },
                options: config.options.map((option, displayOrder) => ({
                    ...option,
                    displayOrder,
                })),
            };
        }) ?? [];
    const context = {
        db,
        owner: { projectId },
        now,
        sourceLanguageMetadata: UNKNOWN_CONTENT_LANGUAGE_METADATA,
    };
    const active = configs.at(0);
    if (!active) {
        if (!survey) return;
        const inserted = await db
            .insert(surveyConfigTable)
            .values({ projectId, currentRevision: revision })
            .onConflictDoNothing()
            .returning({ id: surveyConfigTable.id });
        const config = inserted.at(0);
        if (!config) throw httpErrors.conflict("Project survey changed");
        for (const question of questions)
            await insertSurveyQuestion({
                ...context,
                surveyConfigId: config.id,
                question,
            });
        return;
    }
    if (active.currentRevision !== revision - 1)
        throw httpErrors.conflict("Project survey changed");
    const existingSurveyConfig = await loadSurveyQuestions({
        db,
        surveyConfig: active,
    });
    await replaceSurveyQuestions({
        ...context,
        existingSurveyConfig,
        surveyConfig: { questions },
    });
    if (!survey)
        await retireSurvey({
            db,
            owner: { projectId },
            surveyConfigId: active.id,
            now,
        });
}
