import { httpErrors } from "@fastify/sensible";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationAnalysisCloseTable,
    conversationTable,
    qvCalculationStateTable,
    qvCalculationTable,
    qvInputSnapshotTable,
    qvInputItemTable,
    qvResultItemTable,
    rankingItemTable,
    rankingItemContentTable,
    userTable,
    projectTable,
} from "@/shared-backend/schema.js";
import { Dto } from "@/shared/types/dto.js";
import type { z } from "zod";
import { currentRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import { buildRankingItemDisplayContentByContentId } from "./rankingItemDisplay.js";
import {
    originalContentDisplayRequest,
    type ContentDisplayRequest,
} from "./displayContent.js";
import { resolveConversationTranslationDisplayPreferences } from "./conversationTranslationDisplay.js";
import { describeClosedAnalysisSelection } from "./closedAnalysisSelectionState.js";
import {
    currentAnalysisCloseCondition,
    readableAnalysisConversationCondition,
} from "./closedAnalysisQueries.js";
import {
    qvInputItemMatchesSourceVersion,
    currentQvCalculationCondition,
    servedQvCalculation as acceptedCalculation,
    servedQvCalculationCondition,
} from "./qvQueries.js";
import { mergePrioritizationItemContent } from "@/shared/prioritizationItemContent.js";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";
import { readQvPluralResults } from "./qvPluralResults.js";
import { hasConfiguredSurvey } from "./participantProjectSurvey.js";

type QvResults = z.infer<typeof Dto.qvResultsResponse>;
type ParticipantQvResults = z.infer<typeof Dto.participantQvResultsResponse>;

interface QvReportScope {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    displayPreferences?: ContentDisplayRequest;
}

type QvReportAudience =
    | { kind: "participant" }
    | { kind: "management"; userId: string }
    | { kind: "legacy" };

export async function fetchQvResults(scope: QvReportScope): Promise<QvResults> {
    const result = await readQvReport({
        ...scope,
        audience: { kind: "legacy" },
    });
    if (result.status === "restricted") {
        throw httpErrors.forbidden(
            "Community results are not available to this viewer",
        );
    }
    return result;
}

export async function fetchParticipantQvResults(
    scope: QvReportScope,
): Promise<ParticipantQvResults> {
    return await readQvReport({ ...scope, audience: { kind: "participant" } });
}

export async function fetchManagedQvResults({
    userId,
    ...scope
}: QvReportScope & { userId: string }): Promise<ParticipantQvResults> {
    return await readQvReport({
        ...scope,
        audience: { kind: "management", userId },
    });
}

/** Writer-side lifecycle authorization and result body share one short read boundary. */
async function readQvReport({
    db,
    conversationSlugId,
    displayPreferences = originalContentDisplayRequest,
    audience,
}: QvReportScope & {
    audience: QvReportAudience;
}): Promise<ParticipantQvResults> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const conversations = await tx
            .select({
                id: conversationTable.id,
                isClosed: conversationTable.isClosed,
                closedFinalizedAt: conversationTable.closedFinalizedAt,
                visibility: conversationTable.communityResultsVisibility,
            })
            .from(conversationTable)
            .where(
                and(
                    eq(conversationTable.slugId, conversationSlugId),
                    eq(conversationTable.prioritizationType, "qv"),
                    readableAnalysisConversationCondition(tx),
                ),
            )
            .for("share");
        const conversation = conversations.at(0);
        if (conversation === undefined)
            throw httpErrors.notFound("Conversation not found");
        const survey =
            audience.kind !== "legacy" &&
            (await hasConfiguredSurvey({
                db: tx,
                conversationId: conversation.id,
            }))
                ? { hasSurvey: true }
                : {};
        if (audience.kind === "management") {
            await requireConversationCapabilityBySlug({
                db: tx,
                userId: audience.userId,
                conversationSlugId,
                capability: "conversation_view_restricted_survey",
            });
        } else {
            const reason = getCommunityResultsRestriction(conversation);
            if (reason !== undefined)
                return { status: "restricted", reason, ...survey };
        }
        // This statement starts after any lifecycle-lock wait. Joining these
        // references into the locking SELECT could combine its older MVCC snapshot
        // with an updated conversation row after PostgreSQL's lock recheck.
        const close = conversationAnalysisCloseTable;
        const references = await tx
            .select({
                close,
                projectId: projectTable.id,
                state: {
                    generation: qvCalculationStateTable.generation,
                },
                calculation: {
                    status: qvCalculationTable.status,
                },
                accepted: {
                    id: acceptedCalculation.id,
                },
                snapshot: {
                    id: qvInputSnapshotTable.id,
                    capturedAt: qvInputSnapshotTable.capturedAt,
                    participantCount: qvInputSnapshotTable.participantCount,
                    // A served close may retain questions retired from the current form.
                    hasQuestions:
                        sql<boolean>`${qvInputSnapshotTable.surveyReport} -> 'questions' -> 0 is not null`.mapWith(
                            Boolean,
                        ),
                },
            })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .leftJoin(close, currentAnalysisCloseCondition())
            .leftJoin(
                qvCalculationStateTable,
                eq(qvCalculationStateTable.conversationId, conversation.id),
            )
            .leftJoin(qvCalculationTable, currentQvCalculationCondition())
            .leftJoin(acceptedCalculation, servedQvCalculationCondition())
            .leftJoin(
                qvInputSnapshotTable,
                and(
                    eq(
                        qvInputSnapshotTable.id,
                        acceptedCalculation.inputSnapshotId,
                    ),
                    eq(
                        qvInputSnapshotTable.calculationId,
                        acceptedCalculation.id,
                    ),
                ),
            )
            .where(
                and(
                    eq(conversationTable.id, conversation.id),
                    isNull(projectTable.deletedAt),
                ),
            );
        const current = references.at(0);
        if (current === undefined)
            throw httpErrors.notFound("Conversation not found");
        if (!conversation.isClosed)
            return {
                status: "open",
                ...survey,
                generation: current.state?.generation ?? 0,
            };
        const {
            state,
            calculation,
            accepted,
            snapshot,
            close: boundClose,
        } = current;
        if (state === null || calculation === null)
            throw httpErrors.serviceUnavailable(
                "Calculation state unavailable",
            );
        const refreshStatus =
            calculation.status === "ready"
                ? undefined
                : calculation.status === "failed"
                  ? "failed"
                  : "calculating";
        if (
            refreshStatus !== undefined &&
            conversation.closedFinalizedAt === null
        )
            return {
                status: refreshStatus,
                generation: state.generation,
                ...survey,
            };
        if (accepted === null)
            throw httpErrors.serviceUnavailable(
                "Calculation publication unavailable",
            );
        if (snapshot === null)
            throw httpErrors.serviceUnavailable(
                "Calculation input unavailable",
            );
        const closedAnalysisSelection =
            boundClose === null
                ? undefined
                : describeClosedAnalysisSelection({
                      ...boundClose,
                      closeId: boundClose.id,
                      isSwitchable: true,
                      failed: refreshStatus === "failed",
                  });
        const capturedRows = await tx
            .select({
                item: {
                    itemSlugId: qvInputItemTable.itemSlugId,
                    sourceVersion: qvInputItemTable.sourceVersion,
                    title: qvInputItemTable.title,
                    body: qvInputItemTable.body,
                    content: qvInputItemTable.content,
                },
                result: {
                    supportUnits: qvResultItemTable.supportUnits,
                    oppositionUnits: qvResultItemTable.oppositionUnits,
                    netUnits: qvResultItemTable.netUnits,
                    supportingParticipantCount:
                        qvResultItemTable.supportingParticipantCount,
                    opposingParticipantCount:
                        qvResultItemTable.opposingParticipantCount,
                },
                sourceDeletedAt: rankingItemTable.deletedAt,
                source: {
                    id: rankingItemContentTable.id,
                    publicId: rankingItemContentTable.publicId,
                    sourceLanguageCode:
                        rankingItemContentTable.sourceLanguageCode,
                    sourceRawLanguageCode:
                        rankingItemContentTable.sourceRawLanguageCode,
                    sourceLanguageProvider:
                        rankingItemContentTable.sourceLanguageProvider,
                    sourceLanguageConfidence:
                        rankingItemContentTable.sourceLanguageConfidence,
                },
            })
            .from(qvInputItemTable)
            .leftJoin(
                rankingItemTable,
                and(
                    eq(rankingItemTable.conversationId, conversation.id),
                    eq(rankingItemTable.slugId, qvInputItemTable.itemSlugId),
                ),
            )
            .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
            .leftJoin(
                rankingItemContentTable,
                and(
                    eq(
                        rankingItemContentTable.rankingItemId,
                        rankingItemTable.id,
                    ),
                    qvInputItemMatchesSourceVersion(),
                    currentRankingItemSourceCondition(),
                ),
            )
            .leftJoin(
                qvResultItemTable,
                and(
                    eq(
                        qvResultItemTable.snapshotId,
                        qvInputItemTable.snapshotId,
                    ),
                    eq(
                        qvResultItemTable.itemSlugId,
                        qvInputItemTable.itemSlugId,
                    ),
                ),
            )
            .where(
                and(
                    eq(qvInputItemTable.snapshotId, snapshot.id),
                    isNull(rankingItemTable.moderation),
                ),
            )
            .orderBy(
                desc(qvResultItemTable.netUnits),
                asc(qvInputItemTable.position),
                asc(qvInputItemTable.itemSlugId),
            );
        const rows = capturedRows.map(({ item, sourceDeletedAt, ...rest }) => ({
            ...rest,
            item: {
                itemSlugId: item.itemSlugId,
                sourceVersion: item.sourceVersion,
                content:
                    sourceDeletedAt !== null
                        ? ""
                        : (item.content ??
                          mergePrioritizationItemContent({
                              title: item.title,
                              bodyHtml: item.body,
                          }).content),
            },
        }));
        const displaySources = rows.flatMap(({ item, source }) =>
            source === null
                ? []
                : [
                      {
                          ...source,
                          conversationSlugId,
                          itemSlugId: item.itemSlugId,
                          contentId: source.id,
                          // Numerical evidence owns its text; never replace it with a live edit.
                          content: item.content,
                          permitsNewTranslation: true,
                      },
                  ],
        );
        const displayContentByContentId =
            await buildRankingItemDisplayContentByContentId({
                db: tx,
                sources: displaySources,
                preferences:
                    await resolveConversationTranslationDisplayPreferences({
                        tx,
                        conversationSlugId,
                        request:
                            displaySources.length > 0
                                ? displayPreferences
                                : originalContentDisplayRequest,
                    }),
            });
        const plural =
            audience.kind === "legacy" || boundClose === null
                ? {}
                : await readQvPluralResults({
                      db: tx,
                      conversationId: conversation.id,
                      projectId: current.projectId,
                      closeId: boundClose.id,
                      snapshotId: snapshot.id,
                      inputMode: boundClose.servedInputMode,
                      publicAudience: audience.kind === "participant",
                      visibleItems: new Set(
                          rows.map(({ item }) => item.itemSlugId),
                      ),
                  });
        let rank = 0;
        let previousNetUnits: number | undefined;
        return {
            status: "ready",
            ...(audience.kind !== "legacy" && snapshot.hasQuestions
                ? { hasSurvey: true }
                : survey),
            generation: state.generation,
            calculationId: accepted.id,
            ...(refreshStatus === undefined ? {} : { refreshStatus }),
            closedAnalysisSelection,
            capturedAt: snapshot.capturedAt,
            participantCount: snapshot.participantCount,
            ...plural,
            items: rows.map(({ item, result, source }, index) => {
                if (result === null)
                    throw httpErrors.serviceUnavailable(
                        "Calculation publication unavailable",
                    );
                const displayContent =
                    source === null
                        ? {
                              sourceVersion: item.sourceVersion,
                              status: "available" as const,
                              mode: "original" as const,
                              content: { content: item.content },
                              translationControl: null,
                          }
                        : displayContentByContentId.get(source.id);
                if (displayContent === undefined)
                    throw httpErrors.serviceUnavailable(
                        "Calculation display unavailable",
                    );
                // Competition ranks use the visible position of the first row in each tie.
                if (result.netUnits !== previousNetUnits) rank = index + 1;
                previousNetUnits = result.netUnits;
                return {
                    itemSlugId: item.itemSlugId,
                    sourceVersion: item.sourceVersion,
                    // Retained evidence is display permission, not permission to send erased sources to a provider.
                    displayContent,
                    supportUnits: result.supportUnits,
                    oppositionUnits: result.oppositionUnits,
                    netUnits: result.netUnits,
                    supportingParticipantCount:
                        result.supportingParticipantCount,
                    opposingParticipantCount: result.opposingParticipantCount,
                    rank,
                };
            }),
        };
    });
}
