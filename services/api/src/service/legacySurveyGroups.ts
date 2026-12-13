import { and, count, eq, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    opinionGroupCandidateAssessmentTable as assessment,
    opinionGroupCandidateTable as candidate,
    opinionGroupTable as group,
    opinionGroupUserTable as member,
    opinionGroupVariantTable as variant,
    surveyAggregateResultTable as result,
} from "@/shared-backend/schema.js";
import type { SelectedOpinionGroupCandidate } from "./opinionGroupAnalysis.js";

// Released workers could save survey rows only for a winning candidate that
// produced fewer groups than requested. Never offer that variant in Analysis.
// Reuse its counts only if the selected partition is identical, up to ordering.
export async function matchLegacySurveyGroups({
    db,
    aggregateId,
    selected,
}: {
    db: PostgresJsDatabase;
    aggregateId: number;
    selected: SelectedOpinionGroupCandidate;
}) {
    const savedGroups = await db
        .selectDistinct({
            candidateId: candidate.id,
            groupId: result.groupId,
            requested: variant.groupCount,
        })
        .from(result)
        .innerJoin(candidate, eq(candidate.id, result.candidateId))
        .innerJoin(variant, eq(variant.id, candidate.opinionGroupVariantId))
        .innerJoin(assessment, eq(assessment.candidateId, candidate.id))
        .where(
            and(
                eq(result.surveyAggregateSnapshotId, aggregateId),
                eq(result.scope, "opinion_group"),
                eq(candidate.snapshotResultId, selected.resultId),
                eq(candidate.outcome, "success"),
                isNull(assessment.hiddenReason),
                isNotNull(assessment.selectionScore),
            ),
        )
        .limit(selected.groupCount + 1);
    const saved = savedGroups.at(0);
    if (
        saved === undefined ||
        savedGroups.length !== selected.groupCount ||
        saved.candidateId === selected.candidateId ||
        saved.requested <= selected.groupCount ||
        savedGroups.some((row) => row.candidateId !== saved.candidateId)
    ) {
        return undefined;
    }

    // Compare complete, sorted identity pairs inside PostgreSQL. Neither equal
    // sizes nor equal group keys prove membership; unlinking can leave just a
    // conversation participant ID. Only the matching group IDs leave the DB.
    const memberships = (candidateId: number) =>
        db
            .select({
                id: group.id,
                identities:
                    sql`array_agg(row(${member.participantId}, ${member.userId})
                    order by ${member.participantId}, ${member.userId})`.as(
                        "identities",
                    ),
            })
            .from(group)
            .innerJoin(
                member,
                and(
                    eq(member.groupId, group.id),
                    eq(member.candidateId, group.candidateId),
                ),
            )
            .where(
                and(eq(group.candidateId, candidateId), gt(group.numUsers, 0)),
            )
            .groupBy(group.id)
            .having(eq(count(), group.numUsers));
    const original = memberships(saved.candidateId).as("original");
    const displayed = memberships(selected.candidateId).as("displayed");
    const matches = await db
        .select({ originalId: original.id, displayedId: displayed.id })
        .from(original)
        .innerJoin(displayed, eq(original.identities, displayed.identities))
        .where(
            eq(
                db.$count(group, eq(group.candidateId, saved.candidateId)),
                selected.groupCount,
            ),
        );
    // Candidate-wide uniqueness of each non-null identity makes nonempty
    // groups disjoint. Require every saved group to participate in the match.
    if (
        matches.length !== selected.groupCount ||
        !savedGroups.every(({ groupId }) =>
            matches.some(({ originalId }) => originalId === groupId),
        )
    )
        return undefined;

    return {
        candidateId: saved.candidateId,
        // Use the displayed group's key, lineage and ordering for each saved row.
        join: or(
            ...matches.map(({ originalId, displayedId }) =>
                and(eq(result.groupId, originalId), eq(group.id, displayedId)),
            ),
        ),
    };
}
