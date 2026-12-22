import {
    and,
    asc,
    eq,
    inArray,
    isNotNull,
    isNull,
    lt,
    ne,
    or,
    sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    conversationParticipantTable,
    conversationTable,
    conversationAnalysisCloseTable,
    qvCalculationTable,
    qvCalculationStateTable,
    qvAllocationTable,
    qvInputItemTable,
    qvInputSnapshotTable,
    qvResponseTable,
    qvResponseCommandTable,
    qvResponseVersionTable,
    rankingItemContentTable,
    rankingItemTable,
    userTable,
} from "@/shared-backend/schema.js";
import { currentRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import { currentAnalysisCloseCondition } from "./closedAnalysisQueries.js";

export const servedQvCalculation = alias(
    qvCalculationTable,
    "served_qv_calculation",
);

export function currentQvCalculationCondition() {
    return and(
        eq(
            qvCalculationTable.conversationId,
            qvCalculationStateTable.conversationId,
        ),
        eq(qvCalculationTable.generation, qvCalculationStateTable.generation),
    );
}

/** Bound closes serve the selected publication; only legacy closes use the current pointer. */
export function servedQvCalculationCondition() {
    const close = conversationAnalysisCloseTable;
    return and(
        eq(
            servedQvCalculation.conversationId,
            qvCalculationTable.conversationId,
        ),
        eq(servedQvCalculation.status, "ready"),
        or(
            eq(servedQvCalculation.generation, close.servedResultRevision),
            and(
                isNull(close.servedResultRevision),
                eq(servedQvCalculation.generation, close.sourceRevision),
            ),
            and(
                isNull(close.id),
                eq(
                    servedQvCalculation.id,
                    qvCalculationStateTable.currentCalculationId,
                ),
                or(
                    eq(servedQvCalculation.id, qvCalculationTable.id),
                    and(
                        ne(qvCalculationTable.status, "ready"),
                        lt(
                            servedQvCalculation.generation,
                            qvCalculationTable.generation,
                        ),
                        eq(
                            servedQvCalculation.generation,
                            conversationTable.closingTargetRevision,
                        ),
                    ),
                ),
            ),
        ),
    );
}

function capturedProjectMatches() {
    const report = qvInputSnapshotTable.surveyReport;
    return sql<boolean>`coalesce(
        (${report} #>> '{project,id}')::integer = ${conversationTable.projectId},
        ${conversationTable.surveyRevisionOffset} = 0
    )`.mapWith(Boolean);
}

export function hasVisibleQvSurveyQuestions() {
    const questions = sql`${qvInputSnapshotTable.surveyReport} -> 'questions'`;
    return sql<boolean>`(${questions} -> 0 is not null and (
        ${capturedProjectMatches()} or ${questions} @> '[{"scope":"activity"}]'::jsonb
    ))`.mapWith(Boolean);
}

export function servedQvCaptureQuery({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}) {
    return db
        .select({
            closeId: conversationAnalysisCloseTable.id,
            mode: conversationAnalysisCloseTable.servedInputMode,
            requestedMode: conversationAnalysisCloseTable.selectedInputMode,
            servedRevision: conversationAnalysisCloseTable.servedResultRevision,
            requestedRevision:
                conversationAnalysisCloseTable.requestedResultRevision,
            snapshotId: qvInputSnapshotTable.id,
            surveyReport: qvInputSnapshotTable.surveyReport,
            projectMatches: capturedProjectMatches(),
            projectId: conversationTable.projectId,
        })
        .from(conversationTable)
        .innerJoin(
            qvCalculationStateTable,
            eq(qvCalculationStateTable.conversationId, conversationTable.id),
        )
        .innerJoin(qvCalculationTable, currentQvCalculationCondition())
        .leftJoin(
            conversationAnalysisCloseTable,
            currentAnalysisCloseCondition(),
        )
        .innerJoin(servedQvCalculation, servedQvCalculationCondition())
        .innerJoin(
            qvInputSnapshotTable,
            and(
                eq(
                    qvInputSnapshotTable.id,
                    servedQvCalculation.inputSnapshotId,
                ),
                eq(qvInputSnapshotTable.calculationId, servedQvCalculation.id),
            ),
        )
        .where(
            and(
                eq(conversationTable.id, conversationId),
                eq(conversationTable.isClosed, true),
            ),
        );
}

/** A retained result can use a translation only for the exact text it captured. */
export function qvInputItemMatchesSourceVersion() {
    return and(
        eq(qvInputItemTable.sourceVersion, rankingItemContentTable.publicId),
        eq(qvInputItemTable.title, rankingItemContentTable.title),
        or(
            eq(qvInputItemTable.body, rankingItemContentTable.body),
            and(
                isNull(qvInputItemTable.body),
                isNull(rankingItemContentTable.body),
            ),
        ),
        or(
            isNull(qvInputItemTable.content), // Legacy snapshot with only title/body.
            eq(qvInputItemTable.content, rankingItemContentTable.content),
        ),
    );
}

export function buildQvCommandReceiptQuery({
    db,
    responseId,
    commandId,
}: {
    db: PostgresJsDatabase;
    responseId: string;
    commandId: string;
}) {
    return db
        .select({
            requestHash: qvResponseCommandTable.requestHash,
            resultRevision: qvResponseCommandTable.resultRevision,
            resultVersionId: qvResponseCommandTable.resultVersionId,
        })
        .from(qvResponseCommandTable)
        .where(
            and(
                eq(qvResponseCommandTable.responseId, responseId),
                eq(qvResponseCommandTable.commandId, commandId),
                isNull(qvResponseCommandTable.deletedAt),
            ),
        );
}

export function buildQvAllocationItemsQuery({
    db,
    conversationId,
    itemSlugs,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    itemSlugs: readonly string[];
}) {
    return db
        .select({
            id: rankingItemTable.id,
            slugId: rankingItemTable.slugId,
            contentId: rankingItemContentTable.id,
            sourceVersion: rankingItemContentTable.publicId,
            position: rankingItemTable.position,
        })
        .from(rankingItemTable)
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .innerJoin(
            rankingItemContentTable,
            eq(rankingItemContentTable.id, rankingItemTable.currentContentId),
        )
        .where(
            and(
                eq(rankingItemTable.conversationId, conversationId),
                inArray(rankingItemTable.slugId, [...itemSlugs]),
                currentRankingItemSourceCondition(),
            ),
        );
}

export function buildQvOwnerResponseQuery({
    db,
    userId,
    conversationId,
    savedOnly = false,
}: {
    db: PostgresJsDatabase;
    userId: string;
    conversationId: number | typeof conversationTable.id;
    savedOnly?: boolean;
}) {
    return db
        .select({
            id: qvResponseTable.id,
            revision: qvResponseTable.revision,
            versionId: qvResponseTable.currentVersionId,
        })
        .from(conversationParticipantTable)
        .innerJoin(
            qvResponseTable,
            eq(qvResponseTable.participantId, conversationParticipantTable.id),
        )
        .where(
            and(
                eq(conversationParticipantTable.userId, userId),
                eq(conversationParticipantTable.conversationId, conversationId),
                isNull(qvResponseTable.deletedAt),
                isNull(qvResponseTable.accountHiddenAt),
                savedOnly
                    ? isNotNull(qvResponseTable.currentVersionId)
                    : undefined,
            ),
        );
}

export function buildQvSavedAllocationsQuery({
    db,
    versionId,
}: {
    db: PostgresJsDatabase;
    versionId: string;
}) {
    return db
        .select({
            savedAt: qvResponseVersionTable.createdAt,
            creditsSpent: qvResponseVersionTable.creditsSpent,
            itemId: rankingItemTable.slugId,
            sourceVersion: rankingItemContentTable.publicId,
            votes: qvAllocationTable.votes,
        })
        .from(qvResponseVersionTable)
        .innerJoin(
            qvAllocationTable,
            eq(qvAllocationTable.versionId, qvResponseVersionTable.id),
        )
        .innerJoin(
            rankingItemTable,
            eq(rankingItemTable.id, qvAllocationTable.itemId),
        )
        .innerJoin(
            rankingItemContentTable,
            eq(rankingItemContentTable.id, qvAllocationTable.contentId),
        )
        .where(
            and(
                eq(qvResponseVersionTable.id, versionId),
                isNull(qvResponseVersionTable.deletedAt),
                isNull(qvAllocationTable.deletedAt),
            ),
        )
        .orderBy(asc(rankingItemTable.position), asc(rankingItemTable.id));
}

/** QV has no comparison lifecycle, external source or scoring joins. */
export function buildQvItemSourcesQuery({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}) {
    return db
        .select({
            itemSlugId: rankingItemTable.slugId,
            contentId: rankingItemContentTable.id,
            publicId: rankingItemContentTable.publicId,
            content: rankingItemContentTable.content,
            sourceLanguageCode: rankingItemContentTable.sourceLanguageCode,
            sourceRawLanguageCode:
                rankingItemContentTable.sourceRawLanguageCode,
            sourceLanguageProvider:
                rankingItemContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                rankingItemContentTable.sourceLanguageConfidence,
        })
        .from(rankingItemTable)
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .innerJoin(
            rankingItemContentTable,
            eq(rankingItemContentTable.id, rankingItemTable.currentContentId),
        )
        .where(
            and(
                eq(rankingItemTable.conversationId, conversationId),
                currentRankingItemSourceCondition(),
            ),
        )
        .orderBy(asc(rankingItemTable.position), asc(rankingItemTable.id));
}
