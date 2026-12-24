import { randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, eq, isNotNull, isNull, max } from "drizzle-orm";
import { generateRandomSlugId } from "@/crypto.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    geographicAreaTable as area,
    geographicDatasetTable as dataset,
    surveyGeographicChoiceTable as choice,
    surveyQuestionOptionContentTable as label,
    surveyQuestionOptionTable as option,
    surveyQuestionTable as prompt,
} from "@/shared-backend/schema.js";
import {
    geographicOptionId,
    outsideGeographicId,
} from "@/shared/surveyGeography.js";
import type { SurveyAnswerSubmission } from "@/shared/types/zod.js";
import type { ActiveSurveyQuestionRecord } from "../surveyParticipation.js";
import { answerScope, areaInDataset, choiceEdition } from "./geography.js";
import { returnedRow } from "./returnedRow.js";

export async function resolveGeographicAnswer({
    db,
    question,
    answer,
    project,
    now,
}: {
    db: PostgresTransaction;
    question: ActiveSurveyQuestionRecord;
    answer: SurveyAnswerSubmission;
    project: boolean;
    now: Date;
}): Promise<SurveyAnswerSubmission> {
    const spec = question.constraints.geography;
    const [geographicId] = answer.optionSlugIds;
    if (
        !spec?.resolved ||
        answer.optionSlugIds.length !== 1 ||
        !geographicOptionId.safeParse(geographicId).success ||
        Object.keys(answer.optionTextValues ?? {}).length
    )
        throw httpErrors.badRequest("Invalid geographic answer");
    const outside = geographicId === outsideGeographicId;
    const code = geographicId.slice(4);
    const selected = outside
        ? undefined
        : (
              await db
                  .select({ name: area.name, edition: area.edition })
                  .from(dataset)
                  .innerJoin(area, areaInDataset)
                  .where(
                      and(
                          eq(dataset.edition, spec.edition),
                          isNotNull(dataset.publishedAt),
                          eq(area.code, code),
                          answerScope(spec),
                      ),
                  )
          ).at(0);
    const optionText = outside
        ? spec.outside && spec.outsideLabel
        : selected?.name;
    if (!optionText)
        throw httpErrors.badRequest(
            "Geographic answer outside survey coverage",
        );
    const locked = (
        await db
            .select({ contentId: prompt.currentContentId })
            .from(prompt)
            .where(
                and(
                    eq(prompt.id, question.id),
                    eq(
                        prompt.currentSemanticVersion,
                        question.currentSemanticVersion,
                    ),
                ),
            )
            .for("update")
    ).at(0);
    if (!locked?.contentId) throw httpErrors.conflict("Survey changed");
    const active = and(
        eq(option.surveyQuestionId, question.id),
        isNotNull(option.currentContentId),
    );
    const existing = (
        await db
            .select({
                id: option.id,
                slugId: option.slugId,
                projectOptionId: option.projectOptionId,
                displayOrder: option.displayOrder,
            })
            .from(option)
            .innerJoin(choice, eq(choice.optionId, option.id))
            .where(
                and(
                    active,
                    eq(choiceEdition, spec.edition),
                    outside ? isNull(choice.code) : eq(choice.code, code),
                ),
            )
            .limit(1)
    ).at(0);
    let stored = existing;
    if (!stored) {
        const last = returnedRow(
            await db
                .select({ position: max(option.displayOrder) })
                .from(option)
                .where(active),
        );
        const displayOrder = (last.position ?? -1) + 1;
        stored = returnedRow(
            await db
                .insert(option)
                .values({
                    surveyQuestionId: question.id,
                    slugId: generateRandomSlugId(),
                    projectOptionId: project ? randomUUID() : undefined,
                    displayOrder,
                    createdAt: now,
                    updatedAt: now,
                })
                .returning({
                    id: option.id,
                    slugId: option.slugId,
                    projectOptionId: option.projectOptionId,
                    displayOrder: option.displayOrder,
                }),
        );
        const content = returnedRow(
            await db
                .insert(label)
                .values({
                    surveyQuestionOptionId: stored.id,
                    optionText,
                    createdAt: now,
                })
                .returning({ id: label.id }),
        );
        await db
            .update(option)
            .set({ currentContentId: content.id })
            .where(eq(option.id, stored.id));
        await db.insert(choice).values({
            optionId: stored.id,
            questionContentId: locked.contentId,
            displayOrder,
            edition: selected?.edition ?? spec.edition,
            surveyEdition: spec.edition,
            code: outside ? undefined : code,
            outside,
        });
    }
    const slugId = stored.projectOptionId ?? stored.slugId;
    if (!question.options.some((item) => item.slugId === slugId))
        question.options.push({
            id: stored.id,
            slugId,
            geographicId,
            displayOrder: stored.displayOrder,
            optionText,
            allowsText: false,
        });
    return { questionType: "choice", optionSlugIds: [slugId] };
}
