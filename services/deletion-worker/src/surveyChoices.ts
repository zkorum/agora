import {
  and,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  lte,
  notExists,
  or,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  analysisSurveyChoiceCaptureTable as certificate,
  analysisWorkStateTable as work,
  comparisonAnalysisCloseTable as comparisonClose,
  conversationTable as conversation,
  conversationViewSnapshotCheckpointReasonTable as reason,
  conversationViewSnapshotTable as view,
  polisAnalysisCloseTable as mappingClose,
  qvCalculationTable as calculation,
  qvInputSnapshotTable as ballots,
  qvPluralBatchTable as batch,
  projectTable as project,
  surveyConfigTable as surveyConfig,
  surveyChoiceCaptureSourceTable as source,
  surveyAggregateResultTable as result,
  surveyAggregateOptionTable as option,
  surveyAggregateQuestionTable as question,
  surveyAggregateSnapshotTable as aggregate,
  surveyChoiceCaptureTable as capture,
  surveyChoiceSelectionTable as selection,
} from "@/shared-backend/schema.js";

const pageSize = 1000;

function deletedSourceOwners(db: Pick<PostgresJsDatabase, "select">) {
  const deletedActivities = db
    .select({ id: surveyConfig.id })
    .from(surveyConfig)
    .innerJoin(conversation, eq(conversation.id, surveyConfig.conversationId))
    .innerJoin(project, eq(project.id, conversation.projectId))
    .where(or(isNotNull(conversation.deletedAt), isNotNull(project.deletedAt)));
  const deletedProjects = db
    .select({ id: project.id })
    .from(project)
    .where(isNotNull(project.deletedAt));
  return or(
    inArray(source.surveyConfigId, deletedActivities),
    inArray(source.projectId, deletedProjects)
  );
}

/** Skip ordinary, still-referenced Live catalogues without locking their conversations. */
export function findSurveyChoiceCaptures({
  db,
  afterId,
  throughId,
  limit,
}: {
  db: Pick<PostgresJsDatabase, "select">;
  afterId: number;
  throughId: number;
  limit: number;
}) {
  const aggregateReference = eq(aggregate.surveyChoiceCaptureId, capture.id);
  return db
    .select({ id: capture.id })
    .from(capture)
    .innerJoin(conversation, eq(conversation.id, capture.conversationId))
    .innerJoin(project, eq(project.id, conversation.projectId))
    .where(
      and(
        gt(capture.id, afterId),
        lte(capture.id, throughId),
        or(
          notExists(
            db
              .select({ id: aggregate.id })
              .from(aggregate)
              .where(aggregateReference)
          ),
          exists(
            db
              .select({ id: selection.captureId })
              .from(selection)
              .where(eq(selection.captureId, capture.id))
          ),
          exists(
            db
              .select({ id: aggregate.id })
              .from(aggregate)
              .innerJoin(
                certificate,
                eq(certificate.surveyAggregateSnapshotId, aggregate.id)
              )
              .where(aggregateReference)
          ),
          exists(
            db
              .select({ id: source.id })
              .from(source)
              .where(
                and(
                  eq(source.captureId, capture.id),
                  or(
                    isNotNull(conversation.deletedAt),
                    isNotNull(project.deletedAt),
                    deletedSourceOwners(db)
                  )
                )
              )
          )
        )
      )
    )
    .orderBy(capture.id)
    .limit(limit);
}

/** One bounded phase for the capture; other parent-owned graphs have separate policies. */
export async function pruneSurveyChoices({
  db,
  captureId,
  apply,
}: {
  db: Pick<PostgresJsDatabase, "transaction">;
  captureId: number;
  apply: boolean;
}): Promise<"retained" | "eligible" | "more" | "done"> {
  return await db.transaction(async (tx) => {
    const [owner] = await tx
      .select({
        id: conversation.id,
        closed: conversation.isClosed,
        closingRevision: conversation.closingTargetRevision,
        finalized: conversation.closedFinalizedAt,
        deletedAt: conversation.deletedAt,
        projectDeletedAt: project.deletedAt,
      })
      .from(conversation)
      .innerJoin(project, eq(project.id, conversation.projectId))
      .innerJoin(capture, eq(capture.conversationId, conversation.id))
      .where(eq(capture.id, captureId))
      .for("no key update", { of: conversation });
    if (!owner) return "done";
    const removingParent =
      owner.deletedAt !== null || owner.projectDeletedAt !== null;
    const [input] = await tx
      .select()
      .from(capture)
      .where(eq(capture.id, captureId))
      .for("update");
    if (!input) return "done";
    const aggregates = tx
      .select({ id: aggregate.id })
      .from(aggregate)
      .where(eq(aggregate.surveyChoiceCaptureId, captureId));
    // An explicitly deleted external owner releases only its own catalogue,
    // even while the target close still owns the other sources.
    const [external] = removingParent
      ? []
      : await tx
          .select({ id: source.id })
          .from(source)
          .where(and(eq(source.captureId, captureId), deletedSourceOwners(tx)))
          .orderBy(source.id)
          .limit(1);
    const erasing = removingParent || external !== undefined;
    if (!erasing && input.qvInputSnapshotId !== null) {
      const [job] = await tx
        .select({
          generation: calculation.generation,
          status: calculation.status,
        })
        .from(ballots)
        .innerJoin(calculation, eq(calculation.id, ballots.calculationId))
        .where(eq(ballots.id, input.qvInputSnapshotId));
      if (
        !job ||
        job.status === "running" ||
        job.status === "queued" ||
        (owner.closed &&
          (owner.finalized === null ||
            owner.closingRevision === job.generation))
      ) {
        return "retained";
      }
      const [pending] = await tx
        .select({ id: batch.id })
        .from(batch)
        .where(
          and(
            eq(batch.snapshotId, input.qvInputSnapshotId),
            eq(batch.status, "queued")
          )
        )
        .limit(1);
      if (pending) return "retained";
    } else if (!erasing && input.rankingInputSnapshotId !== null) {
      const [binding] = await tx
        .select({ id: comparisonClose.closeId })
        .from(comparisonClose)
        .innerJoin(aggregate, eq(aggregate.rankingStatsSnapshotId, comparisonClose.originalStatsSnapshotId))
        .where(eq(aggregate.surveyChoiceCaptureId, captureId))
        .limit(1);
      if (binding || (owner.closed && owner.finalized === null)) return "retained";
    } else if (!erasing) {
      const [pending] = await tx
        .select({ id: work.id })
        .from(work)
        .where(
          and(
            eq(work.conversationId, owner.id),
            isNotNull(work.runningDataGeneration)
          )
        )
        .limit(1);
      if (pending || (owner.closed && owner.finalized === null))
        return "retained";
      const [retained] = await tx
        .select({ id: view.id })
        .from(view)
        .where(
          and(
            inArray(view.surveyAggregateSnapshotId, aggregates),
            or(
              exists(
                tx
                  .select({ id: reason.id })
                  .from(reason)
                  .where(eq(reason.conversationViewSnapshotId, view.id))
              ),
              exists(
                tx
                  .select({ id: mappingClose.closeId })
                  .from(mappingClose)
                  .where(eq(mappingClose.originalViewSnapshotId, view.id))
              )
            )
          )
        )
        .limit(1);
      if (retained) return "retained";
    }
    if (!apply) return "eligible";
    // Make a partially reclaimed Mapping unavailable for regrouping, never a zero-response capture.
    if (!external)
      await tx
        .delete(certificate)
        .where(inArray(certificate.surveyAggregateSnapshotId, aggregates));
    const questions = tx
      .select({ id: question.id })
      .from(question)
      .where(
        and(
          eq(question.captureId, captureId),
          external && eq(question.sourceId, external.id)
        )
      );
    const page = tx.$with("selection_page").as(
      tx
        .select()
        .from(selection)
        .where(
          and(
            eq(selection.captureId, captureId),
            external && inArray(selection.questionId, questions)
          )
        )
        .orderBy(
          selection.questionId,
          selection.participantIndex,
          selection.optionId
        )
        .limit(pageSize)
    );
    const removed = await tx
      .with(page)
      .delete(selection)
      .where(
        and(
          eq(selection.captureId, captureId),
          exists(
            tx
              .select({ id: page.questionId })
              .from(page)
              .where(
                and(
                  eq(page.questionId, selection.questionId),
                  eq(page.participantIndex, selection.participantIndex),
                  eq(page.optionId, selection.optionId)
                )
              )
          )
        )
      );
    if (removed.count === pageSize) return "more";
    // Aggregates may outlive private choices. Their question and option labels must stay readable.
    const captureHasAggregateReferences =
      (await aggregates.limit(1)).length > 0;
    if (captureHasAggregateReferences && !erasing) return "done";
    if (captureHasAggregateReferences) {
      const results = tx
        .select({ id: result.id })
        .from(result)
        .where(inArray(result.surveyAggregateQuestionId, questions))
        .orderBy(result.id)
        .limit(pageSize);
      if (
        (await tx.delete(result).where(inArray(result.id, results))).count ===
        pageSize
      )
        return "more";
    }
    const options = tx
      .select({ id: option.id })
      .from(option)
      .where(inArray(option.surveyAggregateQuestionId, questions))
      .orderBy(option.id)
      .limit(pageSize);
    const removedOptions = await tx
      .delete(option)
      .where(inArray(option.id, options));
    if (removedOptions.count === pageSize) return "more";
    const removedQuestions = await tx
      .delete(question)
      .where(
        inArray(question.id, questions.orderBy(question.id).limit(pageSize))
      );
    if (removedQuestions.count === pageSize) return "more";
    if (external) {
      await tx.delete(source).where(eq(source.id, external.id));
      return "more";
    }
    if (captureHasAggregateReferences) {
      // Parent purge must release the aggregate reference before the empty capture can go.
      await tx.delete(source).where(eq(source.captureId, captureId));
    } else {
      await tx.delete(capture).where(eq(capture.id, captureId));
    }
    return "done";
  });
}
