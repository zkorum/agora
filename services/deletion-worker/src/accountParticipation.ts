import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { retireComparisonAccountInputs } from "@/shared-backend/comparisonAccountLifecycle.js";
import { retireQvAccountInputs } from "@/shared-backend/qvAccountLifecycle.js";
import { unlinkAccountRetainedContributions } from "@/shared-backend/deletionIdentity.js";
import {
  analysisExportVoteSourceTable as source,
  comparisonAnswerTable as comparisonAnswer,
  comparisonResponseTable as comparison,
  comparisonUserEntityScoreTable as personalScore,
  contentTranslationWorkTable as translation,
  conversationExportDisclosureTable as disclosure,
  conversationParticipantTable as participant,
  conversationTable as conversation,
  gatheringAnswerTable as answer,
  gatheringAnswerTranslationTable as translated,
  gatheringResponseContentTable as content,
  gatheringResponseSubmissionAnswerTable as proposedAnswer,
  gatheringResponseSubmissionTable as submission,
  gatheringResponseTable as response,
  opinionSubmissionTable,
  prioritizationItemSubmissionTable,
  opinionTable as opinion,
  projectSurveyAnswerTable as projectAnswer,
  qvAllocationTable as allocation,
  qvResponseCommandTable as command,
  qvResponseTable as ballot,
  qvResponseVersionTable as version,
  surveyAnswerOptionTable as option,
  surveyAnswerTable as surveyAnswer,
  surveyExportAnswerTable as exported,
  surveyResponseTable as survey,
  voteContentTable as voteContent,
  voteTable as vote,
} from "@/shared-backend/schema.js";
import type { Page } from "./accountPurge.js";
import { eraseNotifications } from "./accountPrivateData.js";

async function lockSources({ db, ids }: Pick<Page, "db"> & { ids: number[] }) {
  await db
    .select({ id: conversation.id })
    .from(conversation)
    .where(inArray(conversation.id, ids))
    .orderBy(conversation.id)
    .for("no key update");
  await db
    .select({ id: disclosure.conversationId })
    .from(disclosure)
    .where(inArray(disclosure.conversationId, ids))
    .orderBy(disclosure.conversationId)
    .for("update");
}

async function eraseVotes({ db, userId, limit }: Page) {
  const rows = await db
    .select({ id: vote.id, scope: opinion.conversationId })
    .from(vote)
    .innerJoin(opinion, eq(opinion.id, vote.opinionId))
    .where(eq(vote.authorId, userId))
    .orderBy(vote.id)
    .limit(limit);
  if (!rows.length) return false;
  await lockSources({ db, ids: rows.map((r) => r.scope) });
  const ids = rows.map((r) => r.id);
  const revisions = db
    .select({ id: voteContent.id })
    .from(voteContent)
    .where(inArray(voteContent.voteId, ids));
  // Remove export timestamps before the withdrawal/removal triggers fire.
  // Never clear a revocation already recorded by an explicit withdrawal.
  const detached = await db
    .update(source)
    .set({ revisionId: null })
    .where(
      inArray(
        source.id,
        db
          .select({ id: source.id })
          .from(source)
          .where(inArray(source.revisionId, revisions))
          .limit(limit)
      )
    );
  if (detached.count) return true;
  await db
    .update(vote)
    .set({ currentContentId: null })
    .where(and(inArray(vote.id, ids), isNotNull(vote.currentContentId)));
  const removed = await db
    .delete(voteContent)
    .where(inArray(voteContent.id, revisions.limit(limit)));
  if (!removed.count) await db.delete(vote).where(inArray(vote.id, ids));
  return true;
}

async function eraseSurveys({ db, userId, limit }: Page) {
  const rows = await db
    .select({ id: survey.id, scope: survey.conversationId })
    .from(survey)
    .where(eq(survey.participantId, userId))
    .orderBy(survey.id)
    .limit(limit);
  if (!rows.length) {
    const [row] = await db
      .select({ id: projectAnswer.projectId })
      .from(projectAnswer)
      .where(eq(projectAnswer.userId, userId))
      .limit(1);
    if (!row) return false;
    await db
      .delete(projectAnswer)
      .where(and(eq(projectAnswer.userId, userId), eq(projectAnswer.projectId, row.id)));
    return true;
  }
  await lockSources({ db, ids: rows.map((r) => r.scope) });
  const ids = rows.map((r) => r.id);
  // The aggregate and choice capture own saved numbers. Never cascade from
  // a private response into the export-only rows for those reports.
  const detached = await db
    .update(exported)
    .set({ responseId: null, answerId: null, optionSelectionId: null })
    .where(
      inArray(
        exported.id,
        db
          .select({ id: exported.id })
          .from(exported)
          .where(inArray(exported.responseId, ids))
          .limit(limit)
      )
    );
  if (detached.count) return true;
  const answers = db
    .select({ id: surveyAnswer.id })
    .from(surveyAnswer)
    .where(inArray(surveyAnswer.surveyResponseId, ids))
    .orderBy(surveyAnswer.id)
    .limit(limit);
  await db.delete(option).where(inArray(option.surveyAnswerId, answers));
  const removed = await db.delete(surveyAnswer).where(inArray(surveyAnswer.id, answers));
  if (!removed.count) await db.delete(survey).where(inArray(survey.id, ids));
  return true;
}

async function eraseGathering({ db, userId, limit }: Page) {
  const ids = db
    .select({ id: submission.id })
    .from(submission)
    .where(eq(submission.authorId, userId))
    .orderBy(submission.id)
    .limit(limit);
  await db.delete(proposedAnswer).where(inArray(proposedAnswer.submissionId, ids));
  if ((await db.delete(submission).where(inArray(submission.id, ids))).count) return true;
  const rows = await db
    .select({ id: response.id, scope: response.conversationId })
    .from(response)
    .where(and(eq(response.authorId, userId), eq(response.isSeed, false)))
    .orderBy(response.id)
    .limit(limit);
  if (!rows.length) return false;
  await lockSources({ db, ids: rows.map((r) => r.scope) });
  const responses = rows.map((r) => r.id);
  const versions = db
    .select({ id: content.id })
    .from(content)
    .where(inArray(content.responseId, responses))
    .orderBy(content.id)
    .limit(limit);
  // Keep the response shell for moderation FKs, never its text or translations.
  await db
    .update(response)
    .set({
      currentContentId: null,
      baselineContentId: null,
      sourceResponseContentId: null,
      sourceConversationId: null,
      sourceConversationSlugId: null,
      sourceConversationType: null,
      deletedAt: sql`coalesce(${response.deletedAt}, ${response.accountHiddenAt})`,
    })
    .where(inArray(response.id, responses));
  await db.delete(translation).where(inArray(translation.gatheringResponseContentId, versions));
  await db.delete(translated).where(inArray(translated.contentId, versions));
  await db.delete(answer).where(inArray(answer.contentId, versions));
  if (!(await db.delete(content).where(inArray(content.id, versions))).count) {
    await db.update(response).set({ authorId: null }).where(inArray(response.id, responses));
  }
  return true;
}

async function eraseBallots(page: Page) {
  const { db, userId, limit } = page;
  if (await retireQvAccountInputs(page)) return true;
  const ids = db
    .select({ id: ballot.id })
    .from(ballot)
    .innerJoin(participant, eq(participant.id, ballot.participantId))
    .where(and(eq(participant.userId, userId), isNotNull(ballot.deletedAt)))
    .orderBy(ballot.id)
    .limit(limit);
  const versions = db
    .select({ id: version.id })
    .from(version)
    .where(inArray(version.responseId, ids))
    .orderBy(version.id)
    .limit(limit);
  await db.delete(command).where(inArray(command.responseId, ids));
  await db.delete(allocation).where(inArray(allocation.versionId, versions));
  if ((await db.delete(version).where(inArray(version.id, versions))).count) return true;
  return (await db.delete(ballot).where(inArray(ballot.id, ids))).count > 0;
}

async function eraseComparisons(page: Page) {
  const { db, userId, limit } = page;
  const rows = await db
    .select({ id: comparison.id })
    .from(comparison)
    .where(eq(comparison.participantId, userId))
    .orderBy(comparison.id)
    .limit(limit);
  const progress = await retireComparisonAccountInputs(page);
  if (progress.status === "blocked") throw new Error(progress.reason);
  if (!rows.length) return false;
  // Only release working copies after the retention helper and DB trigger
  // have verified sealed evidence and detached this account's response.
  const detached = db
    .select({ id: comparison.id })
    .from(comparison)
    .where(
      and(
        inArray(
          comparison.id,
          rows.map((r) => r.id)
        ),
        isNull(comparison.participantId)
      )
    );
  await db.delete(comparisonAnswer).where(inArray(comparisonAnswer.comparisonResponseId, detached));
  await db.delete(personalScore).where(inArray(personalScore.comparisonResponseId, detached));
  await db.delete(comparison).where(inArray(comparison.id, detached));
  return true;
}

export async function retireParticipation(page: Page) {
  if (
    (await eraseComparisons(page)) ||
    (await eraseBallots(page)) ||
    (await eraseVotes(page)) ||
    (await eraseSurveys(page)) ||
    (await eraseNotifications(page)) ||
    (await eraseGathering(page))
  )
    return true;
  const { db, userId, limit } = page;
  for (const table of [opinionSubmissionTable, prioritizationItemSubmissionTable]) {
    // The published version, not a private submission, owns historical text.
    const ids = db
      .select({ id: table.id })
      .from(table)
      .where(eq(table.authorId, userId))
      .limit(limit);
    if ((await db.delete(table).where(inArray(table.id, ids))).count) return true;
  }
  const progress = await unlinkAccountRetainedContributions(page);
  if (progress.status === "blocked") throw new Error(progress.reason);
  return progress.participants + progress.memberships + progress.sources > 0;
}
