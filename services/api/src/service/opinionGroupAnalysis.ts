import {
    analysisSnapshotResultTable,
    analysisSnapshotTable,
    conversationViewSnapshotTable,
    conversationViewSnapshotCheckpointReasonTable,
    analysisSpecTable,
    conversationAnalysisCloseTable,
    conversationTable,
    polisAnalysisCloseGenerationTable,
    polisAnalysisCloseTable,
    polisConversationConfigTable,
    opinionGroupCandidateAssessmentTable,
    opinionGroupCandidateTable,
    opinionGroupDescriptionTable,
    opinionGroupDescriptionTranslationTable,
    opinionGroupLineageTable,
    opinionGroupSpecTable,
    opinionGroupTable,
    opinionGroupUserTable,
    opinionGroupVariantTable,
} from "@/shared-backend/schema.js";
import {
    and,
    asc,
    desc,
    eq,
    exists,
    getColumns,
    inArray,
    isNotNull,
    isNull,
    notExists,
    sql,
    type SQL,
    type SQLWrapper,
} from "drizzle-orm";
import { hasSwitchablePolisCloseEvidence } from "@/shared-backend/analysisScheduler.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { alias } from "drizzle-orm/pg-core";
import type {
    AnalysisViewOption as LegacyAnalysisViewOption,
    AnalysisViewOptionCandidate,
    AnalysisViewState as LegacyAnalysisViewState,
    ClosedAnalysisSelection,
} from "@/shared/types/dto.js";
import type { AnalysisView } from "@/shared/types/zod.js";
import {
    type SupportedDisplayLanguageCodes,
    ZodSupportedDisplayLanguageCodes,
} from "@/shared/languages.js";
import {
    type AnalysisDescriptionReadiness,
    buildAnalysisDescriptionReadiness,
    shouldUseSystemDescriptions,
} from "./analysisDescriptionReadiness.js";
import {
    currentAnalysisCloseCondition,
    hasFailedPolisWork,
    readableAnalysisConversationCondition,
} from "./closedAnalysisQueries.js";
import { describeClosedAnalysisSelection } from "./closedAnalysisSelectionState.js";

// Only the Vue wire schema still describes commercially locked selections.
export type AnalysisViewOption = Exclude<
    LegacyAnalysisViewOption,
    { status: "locked" }
>;
type AnalysisViewState = Omit<
    LegacyAnalysisViewState,
    "variantsEnabled" | "options" | "resolvedBy"
> & {
    options: AnalysisViewOption[];
    resolvedBy: Exclude<
        LegacyAnalysisViewState["resolvedBy"],
        "locked_fallback"
    >;
};

function activatedPolisLiveViewCondition() {
    return and(
        isNull(conversationViewSnapshotTable.closeReplacementGeneration),
        isNotNull(conversationViewSnapshotTable.activatedAt),
    );
}

export function publishedPolisLiveView({
    db,
    conversationId,
    revision,
}: {
    db: PostgresJsDatabase;
    conversationId: number | SQLWrapper;
    revision: number | SQLWrapper | undefined;
}) {
    const snapshot = analysisSnapshotTable;
    const view = conversationViewSnapshotTable;
    return db
        .select({
            id: view.id,
            snapshotId: view.analysisSnapshotId,
            resultId: sql<number>`${analysisSnapshotResultTable.id}`.as(
                "result_id",
            ),
            outcome: analysisSnapshotResultTable.outcome,
        })
        .from(snapshot)
        .innerJoin(
            view,
            and(
                eq(view.analysisSnapshotId, snapshot.id),
                eq(view.conversationId, snapshot.conversationId),
            ),
        )
        .innerJoin(
            analysisSnapshotResultTable,
            and(
                eq(analysisSnapshotResultTable.analysisSnapshotId, snapshot.id),
                eq(
                    analysisSnapshotResultTable.opinionGroupSpecId,
                    view.opinionGroupSpecId,
                ),
            ),
        )
        .innerJoin(
            opinionGroupSpecTable,
            eq(opinionGroupSpecTable.id, view.opinionGroupSpecId),
        )
        .innerJoin(
            analysisSpecTable,
            eq(analysisSpecTable.id, opinionGroupSpecTable.analysisSpecId),
        )
        .where(
            and(
                eq(snapshot.conversationId, conversationId),
                revision === undefined
                    ? undefined
                    : eq(snapshot.dataGeneration, revision),
                eq(analysisSpecTable.analysisFamily, "opinion_groups"),
                activatedPolisLiveViewCondition(),
            ),
        )
        .orderBy(desc(view.createdAt), desc(view.id))
        .limit(1);
}

export async function getDiscoverRoutingSnapshotId({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}) {
    const live = publishedPolisLiveView({
        db,
        conversationId,
        revision: undefined,
    }).as("live_result");
    const rows = await db
        .select({
            isClosed: conversationTable.isClosed,
            snapshotId: live.snapshotId,
            resultId: live.resultId,
            outcome: live.outcome,
        })
        .from(conversationTable)
        .leftJoin(live, eq(conversationTable.isClosed, false))
        .where(
            and(
                eq(conversationTable.id, conversationId),
                readableAnalysisConversationCondition(db),
            ),
        );

    const current = rows.at(0);
    if (current?.isClosed) {
        const selected = await getSelectedOpinionGroupCandidate({
            db,
            conversationId,
        });
        return selected?.snapshotId;
    }
    if (current?.outcome !== "success") return undefined;
    // All group counts in a result share one routing order.
    const candidates = await fetchSnapshotCandidateOptions({
        db,
        resultIds: [current.resultId],
    });
    return candidates.some(isSelectableCandidate)
        ? (current.snapshotId ?? undefined)
        : undefined;
}

type AiDescriptionLocaleStatus = "pending" | "ready" | "fallback";

export interface SelectedOpinionGroupCandidate {
    conversationId: number;
    viewSnapshotId: number;
    participantCount: number;
    snapshotId: number;
    resultId: number;
    candidateId: number;
    groupCount: number;
    aiLabelingEnabled: boolean;
    useSystemDescriptions: boolean;
}

export interface AnalysisConversationViewSnapshot {
    conversationViewSnapshotId: number;
    analysisSnapshotId: number;
    opinionCount: number;
    voteCount: number;
    participantCount: number;
    totalOpinionCount: number;
    totalVoteCount: number;
    totalParticipantCount: number;
    moderatedOpinionCount: number;
    hiddenOpinionCount: number;
    isClosed: boolean;
}

export interface SnapshotCandidateOption {
    candidateId: number;
    groupCount: number;
    selectionScore: number | null;
    silhouetteScore: number | null;
    balanceScore: number | null;
}

interface SelectableSnapshotCandidateOption extends SnapshotCandidateOption {
    selectionScore: number;
}

export interface OpinionGroupAnalysisSelection {
    candidate: SelectedOpinionGroupCandidate | undefined;
    viewState: AnalysisViewState;
    displayableGroupCounts: number[];
    conversationViewSnapshot?: AnalysisConversationViewSnapshot;
    closedAnalysisSelection?: ClosedAnalysisSelection;
    surveySource?: PolisSurveySource;
    emptyReason?: string;
}

export type PolisSurveySource =
    | {
          kind: "frame";
          viewSnapshotId: number;
          aggregateSnapshotId: number;
          canUseRetiredSurvey: boolean;
      }
    | {
          kind: "closing_replacement";
          viewSnapshotId: number;
          canUseRetiredSurvey: true;
      };

export interface DescriptionText {
    label?: string;
    summary?: string;
}

export interface GroupDescriptionRefs {
    groupId: number;
    systemDescriptionId: number | null;
    adminDescriptionId: number | null;
}

export interface SelectedOpinionGroupMembership {
    groupId: number;
    groupKey: string;
    groupLabel: string;
}

type ConversationSelector =
    | { conversationId: number; conversationSlugId?: never }
    | { conversationId?: never; conversationSlugId: string };

export type PolisResultTarget =
    | { kind: "current"; isClosed?: boolean }
    | { kind: "checkpoint"; viewSnapshotId: number };

export function polisResultTarget({
    isClosed,
    checkpointViewSnapshotId,
}: {
    isClosed?: boolean;
    checkpointViewSnapshotId?: number;
}): PolisResultTarget {
    return checkpointViewSnapshotId === undefined
        ? { kind: "current", isClosed }
        : { kind: "checkpoint", viewSnapshotId: checkpointViewSnapshotId };
}

type OpinionGroupSelectionParams = {
    db: PostgresJsDatabase;
    displayLanguage?: string;
    analysisView?: AnalysisView;
    target?: PolisResultTarget;
} & ConversationSelector;

type FixedAnalysisView = Exclude<
    AnalysisView,
    "auto" | "facilitator_preference"
>;
const FIXED_ANALYSIS_VIEWS: FixedAnalysisView[] = ["2", "3", "4", "5", "6"];

export function getRequestedAnalysisView({
    analysisView,
}: {
    analysisView: AnalysisView | undefined;
}): AnalysisView {
    return analysisView ?? "facilitator_preference";
}

interface PolisResultScope {
    db: PostgresJsDatabase;
    selector: ConversationSelector | { conversationId: SQLWrapper };
}

function readablePolisConversation({ db, selector }: PolisResultScope) {
    return and(
        readableAnalysisConversationCondition(db),
        selector.conversationId !== undefined
            ? eq(conversationTable.id, selector.conversationId)
            : eq(conversationTable.slugId, selector.conversationSlugId),
    );
}

async function getEmptyAnalysisSelectionContext({
    db,
    selector,
    target,
}: PolisResultScope & {
    target: PolisResultTarget;
}) {
    const conversationFilter = readablePolisConversation({ db, selector });
    const rows =
        target.kind === "current"
            ? await db
                  .select({
                      preferredGroupCount:
                          polisConversationConfigTable.preferredOpinionGroupCount,
                  })
                  .from(conversationTable)
                  .leftJoin(
                      polisConversationConfigTable,
                      eq(
                          polisConversationConfigTable.id,
                          conversationTable.polisConfigId,
                      ),
                  )
                  .where(conversationFilter)
                  .limit(1)
            : await db
                  .select({
                      preferredGroupCount:
                          conversationViewSnapshotTable.preferredOpinionGroupCount,
                  })
                  .from(conversationTable)
                  .innerJoin(
                      conversationViewSnapshotTable,
                      and(
                          eq(
                              conversationViewSnapshotTable.conversationId,
                              conversationTable.id,
                          ),
                          eq(
                              conversationViewSnapshotTable.id,
                              target.viewSnapshotId,
                          ),
                          isNotNull(conversationViewSnapshotTable.activatedAt),
                      ),
                  )
                  .where(conversationFilter)
                  .limit(1);

    return rows.at(0);
}

function createAnalysisConversationViewSnapshot(
    row: PolisResultRow,
): AnalysisConversationViewSnapshot {
    return {
        conversationViewSnapshotId: row.viewSnapshotId,
        analysisSnapshotId: row.snapshotId,
        opinionCount: row.opinionCount,
        voteCount: row.voteCount,
        participantCount: row.participantCount,
        totalOpinionCount: row.totalOpinionCount,
        totalVoteCount: row.totalVoteCount,
        totalParticipantCount: row.totalParticipantCount,
        moderatedOpinionCount: row.moderatedOpinionCount,
        hiddenOpinionCount: row.hiddenOpinionCount,
        isClosed: row.isClosed,
    };
}

function isSelectableCandidate(
    candidate: SnapshotCandidateOption,
): candidate is SelectableSnapshotCandidateOption {
    return candidate.selectionScore !== null;
}

function createAnalysisViewOptionCandidate(
    candidate: SelectableSnapshotCandidateOption,
): AnalysisViewOptionCandidate {
    return {
        candidateId: candidate.candidateId,
        groupCount: candidate.groupCount,
        assessment: {
            selectionScore: candidate.selectionScore,
            silhouetteScore: candidate.silhouetteScore,
            balanceScore: candidate.balanceScore,
        },
    };
}

function createCandidateBackedAnalysisViewOption({
    view,
    status,
    candidate,
    resolvesToView,
}: {
    view: AnalysisView;
    status: "recommended" | "available" | "discouraged";
    candidate: SelectableSnapshotCandidateOption;
    resolvesToView?: AnalysisView;
}): AnalysisViewOption {
    return {
        view,
        status,
        candidate: createAnalysisViewOptionCandidate(candidate),
        ...(resolvesToView === undefined ? {} : { resolvesToView }),
    };
}

function getCandidateBackedStatus({
    candidate,
    systemCandidate,
}: {
    candidate: SelectableSnapshotCandidateOption;
    systemCandidate: SelectableSnapshotCandidateOption | undefined;
}): "recommended" | "available" | "discouraged" {
    if (isDiscouragedCandidate(candidate)) {
        return "discouraged";
    }

    return candidate.candidateId === systemCandidate?.candidateId
        ? "recommended"
        : "available";
}

export function normalizedClarity(silhouetteScore: number | null) {
    return silhouetteScore === null
        ? null
        : Math.max(0, Math.min(1, (silhouetteScore + 1) / 2));
}

function isDiscouragedCandidate(
    candidate: SelectableSnapshotCandidateOption,
): boolean {
    const clarity = normalizedClarity(candidate.silhouetteScore);

    return (
        candidate.selectionScore < 0.5 ||
        (clarity !== null && clarity < 0.45) ||
        (candidate.balanceScore !== null && candidate.balanceScore < 0.45)
    );
}

function resolveCandidates({
    candidates,
    preferredGroupCount,
}: {
    candidates: SnapshotCandidateOption[];
    preferredGroupCount: number | null;
}) {
    const selectable = candidates.filter(isSelectableCandidate);
    const candidatesByGroupCount = new Map(
        selectable.map((candidate) => [candidate.groupCount, candidate]),
    );
    const facilitatorCandidate =
        preferredGroupCount === null
            ? undefined
            : candidatesByGroupCount.get(preferredGroupCount);
    const systemCandidate = selectable
        .sort(
            (a, b) =>
                b.selectionScore - a.selectionScore ||
                b.groupCount - a.groupCount,
        )
        .at(0);
    return {
        preferredGroupCount,
        candidatesByGroupCount,
        systemCandidate,
        facilitatorCandidate,
        defaultCandidate: facilitatorCandidate ?? systemCandidate,
    };
}

export function resolveAnalysisView({
    candidates,
    preferredGroupCount,
    requestedView,
}: {
    candidates: SnapshotCandidateOption[];
    preferredGroupCount: number | null;
    requestedView: AnalysisView;
}) {
    const options = resolveCandidates({ candidates, preferredGroupCount });
    const { systemCandidate, facilitatorCandidate, candidatesByGroupCount } =
        options;
    let candidate: SelectableSnapshotCandidateOption | undefined;
    let resolvedBy: AnalysisViewState["resolvedBy"];
    if (requestedView === "auto") {
        candidate = systemCandidate;
        resolvedBy = "auto";
    } else if (requestedView === "facilitator_preference") {
        candidate = options.defaultCandidate;
        resolvedBy = facilitatorCandidate
            ? "facilitator_preference"
            : "facilitator_fallback";
    } else {
        candidate = candidatesByGroupCount.get(Number(requestedView));
        resolvedBy = candidate ? "fixed_count" : "unavailable_fixed_count";
    }
    return {
        candidate,
        displayableGroupCounts: Array.from(candidatesByGroupCount.keys()),
        viewState: {
            requestedView,
            canonicalView: requestedView,
            resolvedGroupCount: candidate?.groupCount ?? null,
            resolvedCandidateId: candidate?.candidateId ?? null,
            resolvedBy,
            options: buildAnalysisViewOptions(options),
        } satisfies AnalysisViewState,
    };
}

async function buildDerivedAnalysisDescriptionReadiness({
    db,
    aiLabelingEnabled,
    requestedLocale,
    candidateId,
}: {
    db: PostgresJsDatabase;
    aiLabelingEnabled: boolean;
    requestedLocale: SupportedDisplayLanguageCodes;
    candidateId: number;
}): Promise<AnalysisDescriptionReadiness> {
    if (!aiLabelingEnabled) {
        return buildAnalysisDescriptionReadiness({
            aiLabelingEnabled,
            requestedLocale,
            englishStatus: null,
            englishExpected: false,
            requestedStatus: null,
            requestedExpected: false,
        });
    }

    const rows = await db
        .select({
            lineageId: opinionGroupLineageTable.id,
            systemDescriptionId: opinionGroupLineageTable.systemDescriptionId,
            translationId: opinionGroupDescriptionTranslationTable.id,
        })
        .from(opinionGroupTable)
        .innerJoin(
            opinionGroupLineageTable,
            eq(opinionGroupLineageTable.id, opinionGroupTable.lineageId),
        )
        .leftJoin(
            opinionGroupDescriptionTranslationTable,
            and(
                eq(
                    opinionGroupDescriptionTranslationTable.descriptionId,
                    opinionGroupLineageTable.systemDescriptionId,
                ),
                eq(
                    opinionGroupDescriptionTranslationTable.locale,
                    requestedLocale,
                ),
            ),
        )
        .where(eq(opinionGroupTable.candidateId, candidateId));

    const uniqueLineageRows = Array.from(
        new Map(rows.map((row) => [row.lineageId, row])).values(),
    );
    const englishExpected = uniqueLineageRows.length > 0;
    const englishReady =
        englishExpected &&
        uniqueLineageRows.every((row) => row.systemDescriptionId !== null);
    const englishStatus: AiDescriptionLocaleStatus | null = englishExpected
        ? englishReady
            ? "ready"
            : "fallback"
        : null;

    const requestedExpected =
        requestedLocale !== "en" &&
        englishReady &&
        uniqueLineageRows.length > 0;
    const requestedReady =
        requestedExpected &&
        uniqueLineageRows.every((row) => row.translationId !== null);
    const requestedStatus: AiDescriptionLocaleStatus | null = requestedExpected
        ? requestedReady
            ? "ready"
            : "fallback"
        : null;

    return buildAnalysisDescriptionReadiness({
        aiLabelingEnabled,
        requestedLocale,
        englishStatus,
        englishExpected,
        requestedStatus,
        requestedExpected,
    });
}

function getDefinedIds(ids: (number | null)[]): number[] {
    return Array.from(new Set(ids.filter((id): id is number => id !== null)));
}

function getSupportedDisplayLanguage(
    displayLanguage: string,
): SupportedDisplayLanguageCodes {
    const parsed = ZodSupportedDisplayLanguageCodes.safeParse(displayLanguage);
    return parsed.success ? parsed.data : "en";
}

async function fetchSnapshotCandidateOptions({
    db,
    resultIds,
}: {
    db: PostgresJsDatabase;
    resultIds: number[];
}) {
    if (!resultIds.length) return [];
    return db
        .select({
            resultId: opinionGroupCandidateTable.snapshotResultId,
            candidateId: opinionGroupCandidateTable.id,
            groupCount: opinionGroupVariantTable.groupCount,
            selectionScore: opinionGroupCandidateAssessmentTable.selectionScore,
            silhouetteScore:
                opinionGroupCandidateAssessmentTable.silhouetteScore,
            balanceScore: opinionGroupCandidateAssessmentTable.balanceScore,
        })
        .from(opinionGroupCandidateTable)
        .innerJoin(
            opinionGroupVariantTable,
            eq(
                opinionGroupVariantTable.id,
                opinionGroupCandidateTable.opinionGroupVariantId,
            ),
        )
        .leftJoin(
            opinionGroupCandidateAssessmentTable,
            eq(
                opinionGroupCandidateAssessmentTable.candidateId,
                opinionGroupCandidateTable.id,
            ),
        )
        .where(
            and(
                inArray(opinionGroupCandidateTable.snapshotResultId, resultIds),
                eq(opinionGroupCandidateTable.outcome, "success"),
                isNull(opinionGroupCandidateAssessmentTable.hiddenReason),
                // Older runs could score k-means results with empty clusters.
                // Exclude them before resolving Auto, preferences or fixed views.
                eq(
                    opinionGroupVariantTable.groupCount,
                    db.$count(
                        opinionGroupTable,
                        eq(
                            opinionGroupTable.candidateId,
                            opinionGroupCandidateTable.id,
                        ),
                    ),
                ),
            ),
        )
        .orderBy(asc(opinionGroupVariantTable.groupCount));
}

function resolveDescriptionText({
    adminDescriptionId,
    systemDescriptionId,
    descriptionsById,
}: {
    adminDescriptionId: number | null;
    systemDescriptionId: number | null;
    descriptionsById: Map<number, { label: string; summary: string }>;
}): DescriptionText {
    const getDescription = (
        descriptionId: number | null,
    ): { label: string; summary: string } | undefined => {
        if (descriptionId === null) {
            return undefined;
        }

        return descriptionsById.get(descriptionId);
    };

    const description =
        getDescription(adminDescriptionId) ??
        getDescription(systemDescriptionId);
    return {
        label: description?.label,
        summary: description?.summary,
    };
}

export async function getDescriptionTextsByGroupId({
    db,
    groups,
    displayLanguage,
    includeSystemDescriptions = true,
}: {
    db: PostgresJsDatabase;
    groups: GroupDescriptionRefs[];
    displayLanguage: SupportedDisplayLanguageCodes;
    includeSystemDescriptions?: boolean;
}): Promise<Map<number, DescriptionText>> {
    const descriptionIds = getDefinedIds(
        groups.flatMap((group) => [
            includeSystemDescriptions ? group.systemDescriptionId : null,
            group.adminDescriptionId,
        ]),
    );
    const descriptionRows =
        descriptionIds.length === 0
            ? []
            : await db
                  .select({
                      id: opinionGroupDescriptionTable.id,
                      label: opinionGroupDescriptionTable.label,
                      summary: opinionGroupDescriptionTable.summary,
                      translatedLabel:
                          opinionGroupDescriptionTranslationTable.label,
                      translatedSummary:
                          opinionGroupDescriptionTranslationTable.summary,
                  })
                  .from(opinionGroupDescriptionTable)
                  .leftJoin(
                      opinionGroupDescriptionTranslationTable,
                      and(
                          eq(
                              opinionGroupDescriptionTranslationTable.descriptionId,
                              opinionGroupDescriptionTable.id,
                          ),
                          eq(
                              opinionGroupDescriptionTranslationTable.locale,
                              displayLanguage,
                          ),
                      ),
                  )
                  .where(
                      inArray(opinionGroupDescriptionTable.id, descriptionIds),
                  );
    const descriptionsById = new Map(
        descriptionRows.map((row) => [
            row.id,
            {
                label: row.translatedLabel ?? row.label,
                summary: row.translatedSummary ?? row.summary,
            },
        ]),
    );

    return new Map(
        groups.map((group) => [
            group.groupId,
            resolveDescriptionText({
                adminDescriptionId: group.adminDescriptionId,
                systemDescriptionId: group.systemDescriptionId,
                descriptionsById,
            }),
        ]),
    );
}

export async function getSelectedOpinionGroupCandidate(
    params: OpinionGroupSelectionParams,
): Promise<SelectedOpinionGroupCandidate | undefined> {
    const selection = await getOpinionGroupAnalysisSelection(params);
    return selection.candidate;
}

async function resolvePolisCheckpoint({
    db,
    selector,
    viewSnapshotId,
}: PolisResultScope & { viewSnapshotId: number }) {
    const nativeClose = polisAnalysisCloseTable;
    const generation = polisAnalysisCloseGenerationTable;
    const view = conversationViewSnapshotTable;
    const reason = conversationViewSnapshotCheckpointReasonTable;
    // A close's anchored link follows only completely published Closing
    // generations. Reopening fences publication, so no freeze write is needed.
    const latestClosingView = db
        .select({ viewId: view.id })
        .from(generation)
        .innerJoin(
            view,
            and(
                eq(view.conversationId, generation.conversationId),
                eq(view.opinionGroupSpecId, nativeClose.opinionGroupSpecId),
                eq(view.closeReplacementGeneration, generation.dataGeneration),
            ),
        )
        .where(
            and(
                eq(generation.closeId, nativeClose.closeId),
                isNotNull(generation.publishedAt),
            ),
        )
        .orderBy(desc(generation.dataGeneration))
        .limit(1)
        .as("latest_checkpoint_closing_view");
    const checkpointRows = await db
        .select({ replacementViewId: latestClosingView.viewId })
        .from(reason)
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, reason.conversationId),
        )
        .leftJoin(
            nativeClose,
            and(
                eq(
                    nativeClose.originalViewSnapshotId,
                    reason.conversationViewSnapshotId,
                ),
                eq(nativeClose.conversationId, reason.conversationId),
                eq(reason.reason, "conversation_closed"),
            ),
        )
        .leftJoinLateral(latestClosingView, sql`true`)
        .where(
            and(
                readablePolisConversation({ db, selector }),
                eq(reason.conversationViewSnapshotId, viewSnapshotId),
            ),
        )
        .orderBy(isNull(nativeClose.closeId))
        .limit(1);

    return checkpointRows.at(0);
}

function polisResultQuery({
    db,
    selector,
    target,
    filter,
}: PolisResultScope & {
    target: PolisResultTarget;
    filter: SQL | undefined;
}) {
    const view = conversationViewSnapshotTable;
    return db
        .select({
            conversationId: view.conversationId,
            preferredOpinionGroupCount:
                target.kind === "current"
                    ? polisConversationConfigTable.preferredOpinionGroupCount
                    : view.preferredOpinionGroupCount,
            facilitatorPreferenceRevision:
                polisConversationConfigTable.facilitatorPreferenceRevision,
            aiLabelingEnabled: polisConversationConfigTable.aiLabelingEnabled,
            viewSnapshotId: sql<number>`${view.id}`.as("view_snapshot_id"),
            surveyAggregateSnapshotId: view.surveyAggregateSnapshotId,
            closeReplacementGeneration: view.closeReplacementGeneration,
            participantCount: view.participantCount,
            opinionCount: view.opinionCount,
            voteCount: view.voteCount,
            totalOpinionCount: view.totalOpinionCount,
            totalVoteCount: view.totalVoteCount,
            totalParticipantCount: view.totalParticipantCount,
            moderatedOpinionCount: view.moderatedOpinionCount,
            hiddenOpinionCount: view.hiddenOpinionCount,
            isClosed: view.isClosed,
            snapshotId: analysisSnapshotResultTable.analysisSnapshotId,
            resultId: sql<number>`${analysisSnapshotResultTable.id}`.as(
                "result_id",
            ),
            outcome: analysisSnapshotResultTable.outcome,
        })
        .from(conversationTable)
        .innerJoin(view, eq(view.conversationId, conversationTable.id))
        .innerJoin(
            polisConversationConfigTable,
            eq(
                polisConversationConfigTable.id,
                conversationTable.polisConfigId,
            ),
        )
        .innerJoin(
            analysisSnapshotResultTable,
            and(
                eq(
                    analysisSnapshotResultTable.analysisSnapshotId,
                    view.analysisSnapshotId,
                ),
                eq(
                    analysisSnapshotResultTable.opinionGroupSpecId,
                    view.opinionGroupSpecId,
                ),
            ),
        )
        .innerJoin(
            opinionGroupSpecTable,
            eq(
                opinionGroupSpecTable.id,
                analysisSnapshotResultTable.opinionGroupSpecId,
            ),
        )
        .innerJoin(
            analysisSpecTable,
            eq(analysisSpecTable.id, opinionGroupSpecTable.analysisSpecId),
        )
        .where(
            and(
                readablePolisConversation({ db, selector }),
                eq(analysisSpecTable.analysisFamily, "opinion_groups"),
                filter,
            ),
        )
        .orderBy(desc(view.createdAt), desc(view.id))
        .limit(1);
}

type PolisResultRow = Awaited<ReturnType<typeof polisResultQuery>>[number];

function servedPolisQueries(scope: PolisResultScope) {
    const { db } = scope;
    const close = conversationAnalysisCloseTable;
    const nativeClose = polisAnalysisCloseTable;
    const generation = polisAnalysisCloseGenerationTable;
    const view = conversationViewSnapshotTable;
    const currentCloseQuery = db
        .select({
            id: close.id,
            conversationId: close.conversationId,
            servedInputMode: close.servedInputMode,
            servedResultRevision: close.servedResultRevision,
            selectedInputMode: close.selectedInputMode,
            requestedResultRevision: close.requestedResultRevision,
            selectionRevision: close.selectionRevision,
        })
        .from(conversationTable)
        .innerJoin(close, currentAnalysisCloseCondition())
        .where(
            and(
                readablePolisConversation(scope),
                exists(
                    db
                        .select({ closeId: nativeClose.closeId })
                        .from(nativeClose)
                        .where(eq(nativeClose.closeId, close.id)),
                ),
            ),
        );
    const currentClose = currentCloseQuery.as("current_polis_close");
    // The two branches are mutually exclusive. Keep the ordinary active
    // index usable and resolve a close by its bound specs, not view history.
    const ordinary = polisResultQuery({
        ...scope,
        target: { kind: "current" },
        filter: and(
            notExists(currentCloseQuery),
            activatedPolisLiveViewCondition(),
        ),
    });
    const replacement = alias(view, "published_close_view");
    // A point lookup per bound spec prevents PostgreSQL from walking the
    // conversation's view history and testing the chosen id on every row.
    const boundView = db
        .select({ id: view.id, createdAt: view.createdAt })
        .from(view)
        .where(
            eq(
                view.id,
                sql<number>`case when ${currentClose.servedResultRevision} is null
                then ${nativeClose.originalViewSnapshotId} else ${replacement.id} end`,
            ),
        )
        .limit(1)
        .as("bound_polis_view");
    const finalizedViewId = db
        .select({ id: boundView.id })
        .from(currentClose)
        .innerJoin(nativeClose, eq(nativeClose.closeId, currentClose.id))
        .innerJoin(
            opinionGroupSpecTable,
            eq(opinionGroupSpecTable.id, nativeClose.opinionGroupSpecId),
        )
        .innerJoin(
            analysisSpecTable,
            eq(analysisSpecTable.id, opinionGroupSpecTable.analysisSpecId),
        )
        .leftJoin(
            generation,
            and(
                eq(generation.conversationId, currentClose.conversationId),
                eq(
                    generation.dataGeneration,
                    currentClose.servedResultRevision,
                ),
                eq(generation.closeId, currentClose.id),
                isNotNull(generation.publishedAt),
            ),
        )
        .leftJoin(
            replacement,
            and(
                eq(replacement.conversationId, nativeClose.conversationId),
                eq(
                    replacement.opinionGroupSpecId,
                    nativeClose.opinionGroupSpecId,
                ),
                eq(
                    replacement.closeReplacementGeneration,
                    generation.dataGeneration,
                ),
            ),
        )
        .innerJoinLateral(boundView, sql`true`)
        .where(
            and(
                eq(analysisSpecTable.analysisFamily, "opinion_groups"),
                eq(currentClose.servedInputMode, "closing"),
            ),
        )
        .orderBy(desc(boundView.createdAt), desc(boundView.id))
        .limit(1);
    const liveView = publishedPolisLiveView({
        db,
        conversationId: currentClose.conversationId,
        revision: currentClose.servedResultRevision,
    }).as("served_polis_live_view");
    const liveViewId = db
        .select({ id: liveView.id })
        .from(currentClose)
        .innerJoinLateral(liveView, sql`true`)
        .where(eq(currentClose.servedInputMode, "live"));
    const closed = polisResultQuery({
        ...scope,
        target: { kind: "current" },
        filter: eq(view.id, finalizedViewId.unionAll(liveViewId)),
    });
    const served = ordinary.unionAll(closed).as("served_polis_result");
    return { served, currentClose };
}

export async function getPolisRankingInputs({
    db,
    conversationIds,
}: {
    db: PostgresJsDatabase;
    conversationIds: number[];
}) {
    const inputs = new Map<
        number,
        {
            viewSnapshotId: number;
            candidateId: number | undefined;
            checkedPreferenceRevision: number;
        }
    >();
    if (!conversationIds.length) return inputs;
    const polis = alias(conversationTable, "source_polis");
    const { served } = servedPolisQueries({
        db,
        selector: { conversationId: polis.id },
    });
    const results = await db
        .select({
            conversationId: polis.id,
            viewSnapshotId: served.viewSnapshotId,
            resultId: served.resultId,
            outcome: served.outcome,
            preferredGroupCount: served.preferredOpinionGroupCount,
            checkedPreferenceRevision: served.facilitatorPreferenceRevision,
        })
        .from(polis)
        .innerJoinLateral(served, sql`true`)
        .where(inArray(polis.id, conversationIds));
    const candidates = await fetchSnapshotCandidateOptions({
        db,
        resultIds: results.flatMap((row) =>
            row.outcome === "success" ? [row.resultId] : [],
        ),
    });
    const byResult = new Map<number, SnapshotCandidateOption[]>();
    for (const candidate of candidates) {
        const group = byResult.get(candidate.resultId);
        if (group) group.push(candidate);
        else byResult.set(candidate.resultId, [candidate]);
    }
    for (const row of results) {
        const { defaultCandidate } = resolveCandidates({
            candidates: byResult.get(row.resultId) ?? [],
            preferredGroupCount: row.preferredGroupCount,
        });
        inputs.set(row.conversationId, {
            viewSnapshotId: row.viewSnapshotId,
            checkedPreferenceRevision: row.checkedPreferenceRevision,
            candidateId: defaultCandidate?.candidateId,
        });
    }
    return inputs;
}

async function readServedPolisResult(scope: PolisResultScope) {
    const { db } = scope;
    const { served, currentClose } = servedPolisQueries(scope);
    const rows = await db
        .select({
            result: getColumns(served),
            close: {
                closeId: currentClose.id,
                selectionRevision: currentClose.selectionRevision,
                selectedInputMode: currentClose.selectedInputMode,
                servedInputMode: currentClose.servedInputMode,
                requestedResultRevision: currentClose.requestedResultRevision,
                servedResultRevision: currentClose.servedResultRevision,
            },
            failed: sql<boolean>`${hasFailedPolisWork({
                db,
                conversationId: currentClose.conversationId,
                revision: currentClose.requestedResultRevision,
                usesClosingInputs: sql`(${eq(currentClose.selectedInputMode, "closing")})`,
            })}`,
            isSwitchable: sql<boolean>`${hasSwitchablePolisCloseEvidence({
                db,
                closeId: currentClose.id,
            })}`,
        })
        .from(served)
        .leftJoin(
            currentClose,
            eq(currentClose.conversationId, served.conversationId),
        );
    const row = rows.at(0);
    return {
        result: row?.result,
        closedAnalysisSelection: row?.close
            ? describeClosedAnalysisSelection({
                  ...row.close,
                  failed: row.failed,
                  isSwitchable: row.isSwitchable,
              })
            : undefined,
    };
}

export async function getOpinionGroupAnalysisSelection({
    db,
    displayLanguage = "en",
    analysisView,
    target = { kind: "current" },
    ...selector
}: OpinionGroupSelectionParams): Promise<OpinionGroupAnalysisSelection> {
    const scope = { db, selector };
    const requestedView = getRequestedAnalysisView({ analysisView });
    let result: PolisResultRow | undefined;
    let closedAnalysisSelection: ClosedAnalysisSelection | undefined;
    if (target.kind === "checkpoint") {
        const checkpoint = await resolvePolisCheckpoint({
            ...scope,
            viewSnapshotId: target.viewSnapshotId,
        });
        if (!checkpoint)
            return createEmptyAnalysisViewSelection({
                requestedView,
                emptyReason: "Checkpoint is not available.",
            });
        const view = conversationViewSnapshotTable;
        [result] = await polisResultQuery({
            ...scope,
            target,
            filter:
                checkpoint.replacementViewId === null
                    ? and(
                          eq(view.id, target.viewSnapshotId),
                          activatedPolisLiveViewCondition(),
                      )
                    : eq(view.id, checkpoint.replacementViewId),
        });
    } else if (target.isClosed === false) {
        [result] = await polisResultQuery({
            ...scope,
            target,
            filter: and(
                eq(conversationTable.isClosed, false),
                activatedPolisLiveViewCondition(),
            ),
        });
    } else {
        ({ result, closedAnalysisSelection } =
            await readServedPolisResult(scope));
    }
    if (!result) {
        const emptyContext = await getEmptyAnalysisSelectionContext({
            ...scope,
            target,
        });
        return createEmptyAnalysisViewSelection({
            requestedView,
            emptyReason: "No analysis is available yet.",
            options: emptyContext
                ? buildAnalysisViewOptions(
                      resolveCandidates({
                          preferredGroupCount: emptyContext.preferredGroupCount,
                          candidates: [],
                      }),
                  )
                : [],
        });
    }

    const requestedLocale = getSupportedDisplayLanguage(displayLanguage);
    const surveySource: PolisSurveySource | undefined =
        result.surveyAggregateSnapshotId !== null
            ? {
                  kind: "frame",
                  viewSnapshotId: result.viewSnapshotId,
                  aggregateSnapshotId: result.surveyAggregateSnapshotId,
                  canUseRetiredSurvey:
                      target.kind === "checkpoint" ||
                      closedAnalysisSelection?.servedInputMode === "closing",
              }
            : result.closeReplacementGeneration !== null
              ? {
                    kind: "closing_replacement",
                    viewSnapshotId: result.viewSnapshotId,
                    canUseRetiredSurvey: true,
                }
              : undefined;
    const conversationViewSnapshot =
        createAnalysisConversationViewSnapshot(result);
    if (result.outcome !== "success") {
        return createEmptyAnalysisViewSelection({
            requestedView,
            conversationViewSnapshot,
            closedAnalysisSelection,
            surveySource,
            emptyReason: "No displayable analysis is available yet.",
        });
    }

    const candidateRows = await fetchSnapshotCandidateOptions({
        db,
        resultIds: [result.resultId],
    });

    const { candidate, displayableGroupCounts, viewState } =
        resolveAnalysisView({
            candidates: candidateRows,
            preferredGroupCount: result.preferredOpinionGroupCount,
            requestedView,
        });
    if (candidate === undefined) {
        const groupCount =
            requestedView === "auto" ||
            requestedView === "facilitator_preference"
                ? "selected"
                : requestedView;
        return {
            candidate: undefined,
            viewState,
            displayableGroupCounts,
            conversationViewSnapshot,
            closedAnalysisSelection,
            surveySource,
            emptyReason: `Agora could not form ${groupCount} meaningful groups for this checkpoint.`,
        };
    }
    const descriptionReadiness = await buildDerivedAnalysisDescriptionReadiness(
        {
            db,
            aiLabelingEnabled: result.aiLabelingEnabled,
            requestedLocale,
            candidateId: candidate.candidateId,
        },
    );
    const useSystemDescriptions = shouldUseSystemDescriptions({
        aiLabelingEnabled: result.aiLabelingEnabled,
        requestedLocale,
        englishStatus: descriptionReadiness.english.status,
        englishExpected: descriptionReadiness.english.expected,
        requestedStatus: descriptionReadiness.requested.status,
        requestedExpected: descriptionReadiness.requested.expected,
    });

    return {
        candidate: {
            conversationId: result.conversationId,
            viewSnapshotId: result.viewSnapshotId,
            participantCount: result.participantCount,
            snapshotId: result.snapshotId,
            resultId: result.resultId,
            candidateId: candidate.candidateId,
            groupCount: candidate.groupCount,
            aiLabelingEnabled: result.aiLabelingEnabled,
            useSystemDescriptions,
        },
        conversationViewSnapshot,
        closedAnalysisSelection,
        surveySource,
        viewState,
        displayableGroupCounts,
    };
}

function createEmptyAnalysisViewSelection({
    requestedView,
    conversationViewSnapshot,
    closedAnalysisSelection,
    surveySource,
    emptyReason,
    options = [],
}: {
    requestedView: AnalysisView;
    conversationViewSnapshot?: AnalysisConversationViewSnapshot;
    closedAnalysisSelection?: ClosedAnalysisSelection;
    surveySource?: PolisSurveySource;
    emptyReason: string;
    options?: AnalysisViewOption[];
}): OpinionGroupAnalysisSelection {
    return {
        candidate: undefined,
        conversationViewSnapshot,
        closedAnalysisSelection,
        surveySource,
        emptyReason,
        displayableGroupCounts: [],
        viewState: {
            requestedView,
            canonicalView: requestedView,
            resolvedGroupCount: null,
            resolvedCandidateId: null,
            resolvedBy: "no_analysis",
            options,
        },
    };
}

function buildAnalysisViewOptions({
    preferredGroupCount,
    candidatesByGroupCount,
    facilitatorCandidate,
    defaultCandidate,
    systemCandidate,
}: ReturnType<typeof resolveCandidates>): AnalysisViewOption[] {
    const resolvedFacilitatorView =
        FIXED_ANALYSIS_VIEWS.find(
            (view) => Number(view) === preferredGroupCount,
        ) ?? "auto";

    const facilitatorOption: AnalysisViewOption = (() => {
        if (
            preferredGroupCount !== null &&
            facilitatorCandidate === undefined
        ) {
            return {
                view: "facilitator_preference",
                status: "unavailable",
                reason: "fixed_group_count_unavailable",
                groupCount: preferredGroupCount,
                resolvesToView: resolvedFacilitatorView,
            };
        }

        if (defaultCandidate === undefined) {
            return {
                view: "facilitator_preference",
                status: "unavailable",
                reason: "recommended_default_unavailable",
                resolvesToView: "auto",
            };
        }

        return createCandidateBackedAnalysisViewOption({
            view: "facilitator_preference",
            status:
                facilitatorCandidate === undefined
                    ? "available"
                    : getCandidateBackedStatus({
                          candidate: defaultCandidate,
                          systemCandidate,
                      }),
            candidate: defaultCandidate,
            resolvesToView: resolvedFacilitatorView,
        });
    })();

    const recommendedDefaultOption: AnalysisViewOption =
        systemCandidate === undefined
            ? {
                  view: "auto",
                  status: "unavailable",
                  reason: "recommended_default_unavailable",
              }
            : createCandidateBackedAnalysisViewOption({
                  view: "auto",
                  status: "recommended",
                  candidate: systemCandidate,
              });

    const fixedOptions = FIXED_ANALYSIS_VIEWS.map(
        (view): AnalysisViewOption => {
            const groupCount = Number(view);
            const candidate = candidatesByGroupCount.get(groupCount);
            if (candidate === undefined) {
                return {
                    view,
                    status: "unavailable",
                    reason: "fixed_group_count_unavailable",
                    groupCount,
                };
            }

            return createCandidateBackedAnalysisViewOption({
                view,
                status: getCandidateBackedStatus({
                    candidate,
                    systemCandidate,
                }),
                candidate,
            });
        },
    );

    return [facilitatorOption, recommendedDefaultOption, ...fixedOptions];
}

export async function getSelectedOpinionGroupMembershipsByParticipantId({
    db,
    conversationId,
    participantIds,
    displayLanguage = "en",
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    participantIds: string[];
    displayLanguage?: string;
}): Promise<Map<string, SelectedOpinionGroupMembership>> {
    if (participantIds.length === 0) {
        return new Map();
    }
    const requestedLocale = getSupportedDisplayLanguage(displayLanguage);

    const selectedCandidate = await getSelectedOpinionGroupCandidate({
        db,
        conversationId,
        displayLanguage,
    });
    if (selectedCandidate === undefined) {
        return new Map();
    }

    const membershipRows = await db
        .select({
            participantId: opinionGroupUserTable.userId,
            groupId: opinionGroupTable.id,
            groupKey: opinionGroupTable.key,
            systemDescriptionId: opinionGroupLineageTable.systemDescriptionId,
            adminDescriptionId: opinionGroupLineageTable.adminDescriptionId,
        })
        .from(opinionGroupUserTable)
        .innerJoin(
            opinionGroupTable,
            eq(opinionGroupTable.id, opinionGroupUserTable.groupId),
        )
        .leftJoin(
            opinionGroupLineageTable,
            eq(opinionGroupLineageTable.id, opinionGroupTable.lineageId),
        )
        .where(
            and(
                eq(
                    opinionGroupUserTable.candidateId,
                    selectedCandidate.candidateId,
                ),
                inArray(opinionGroupUserTable.userId, participantIds),
            ),
        );

    const descriptionsByGroupId = await getDescriptionTextsByGroupId({
        db,
        groups: membershipRows.map((row) => ({
            groupId: row.groupId,
            systemDescriptionId: row.systemDescriptionId,
            adminDescriptionId: row.adminDescriptionId,
        })),
        displayLanguage: requestedLocale,
        includeSystemDescriptions: selectedCandidate.useSystemDescriptions,
    });

    const memberships = new Map<string, SelectedOpinionGroupMembership>();
    for (const row of membershipRows) {
        if (row.participantId === null) continue;
        const description = descriptionsByGroupId.get(row.groupId);
        memberships.set(row.participantId, {
            groupId: row.groupId,
            groupKey: row.groupKey,
            groupLabel: description?.label ?? `Group ${row.groupKey}`,
        });
    }
    return memberships;
}

export async function isUserInSelectedOpinionGroup({
    db,
    userId,
    conversationId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    conversationId: number;
}): Promise<boolean> {
    const memberships = await getSelectedOpinionGroupMembershipsByParticipantId(
        {
            db,
            conversationId,
            participantIds: [userId],
        },
    );
    return memberships.has(userId);
}
