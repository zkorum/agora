from decimal import Decimal

import pytest

from credit_voting_worker.plural_tally import (
    CoverageCounts,
    CoverageNote,
    PluralCoverage,
    PluralScore,
    PluralVotingGroups,
)
from credit_voting_worker.work import InvalidInputError


def test_bridge_across_groups_and_keep_unmatched_credits_on_their_own_side() -> None:
    groups = PluralVotingGroups(
        source_count=1,
        memberships_by_ballot={
            0: frozenset({(0, 0)}),
            1: frozenset({(0, 0)}),
            2: frozenset({(0, 1)}),
        },
    )
    assert groups.score_item([(0, 1), (1, 1)]).net == Decimal("1.41")
    assert groups.score_item([(0, 1), (2, 1)]).net == 2
    # Round sqrt(2) - sqrt(5) once; subtracting the displayed sides would give -0.83.
    assert groups.score_item([(0, 1), (1, 1), (3, -1), (4, -2)]) == PluralScore(
        support=Decimal("1.41"), opposition=Decimal("2.24"), net=Decimal("-0.82")
    )
    assert groups.score_item([]).net == 0


def test_nonvoting_group_member_can_connect_selected_sources() -> None:
    # Ballot 3 has no allocation here but connects the second source's group
    # to group 1 of the first source. The upstream COCM result is 4.10224659…
    groups = PluralVotingGroups(
        source_count=2,
        memberships_by_ballot={
            0: frozenset({(0, 0), (1, 0)}),
            1: frozenset({(0, 1)}),
            2: frozenset({(0, 0)}),
            3: frozenset({(0, 1), (1, 0)}),
        },
    )
    assert groups.score_item([(0, 2), (1, 2)]).net == Decimal("4.10")
    assert groups.score_item([(1, -2), (0, -2)]).net == Decimal("-4.10")


def test_scores_indistinguishable_at_public_precision_share_a_net() -> None:
    groups = PluralVotingGroups(memberships_by_ballot={}, source_count=1)
    votes = [(index, 10) for index in range(100)]
    assert groups.score_item(votes).net == groups.score_item([*votes, (100, 1)]).net == 100


def test_single_choice_source_cannot_put_one_voter_in_two_groups() -> None:
    with pytest.raises(InvalidInputError, match="Multiple groups"):
        PluralVotingGroups(memberships_by_ballot={0: frozenset({(0, 1), (0, 2)})}, source_count=1)


def test_coverage_does_not_confuse_any_source_with_all_selected_sources() -> None:
    by_ballot = {i: frozenset({(int(i >= 5), 0)}) for i in range(10)}
    groups = PluralVotingGroups(memberships_by_ballot=by_ballot, source_count=3)
    assert groups.coverage(participant_count=10) == PluralCoverage(
        by_source=(CoverageNote.incomplete, CoverageNote.incomplete, CoverageNote.no_matches),
        combined=CoverageNote.incomplete,
        counts=CoverageCounts(10, (5, 5, 0), 10, 0),
    )


def test_one_missing_match_hides_the_entire_coverage_block_but_not_the_score() -> None:
    groups = PluralVotingGroups(
        source_count=2,
        memberships_by_ballot={
            i: frozenset({(0, 0), (1, 0)}) if i < 9 else frozenset({(0, 0)}) for i in range(10)
        },
    )
    assert groups.coverage(participant_count=10) == PluralCoverage(
        by_source=(CoverageNote.undisclosed, CoverageNote.undisclosed),
        combined=CoverageNote.undisclosed,
    )
    assert groups.score_item([(9, 1)]).net == 1


def test_coverage_counts_belong_to_ballots_not_mapping_population() -> None:
    groups = PluralVotingGroups(
        source_count=3,
        omitted=frozenset({1}),
        memberships_by_ballot={
            i: frozenset({(0, 7), (2, 8)}) if i < 6 else frozenset({(0, 7)}) for i in range(12)
        },
    )
    assert groups.coverage(participant_count=20) == PluralCoverage(
        by_source=(CoverageNote.incomplete, CoverageNote.omitted, CoverageNote.incomplete),
        combined=CoverageNote.incomplete,
        counts=CoverageCounts(
            eligible_ballots=20,
            matched_by_source=(12, None, 6),
            matched_any=12,
            matched_all_usable=6,
        ),
    )


def test_absent_matches_and_absent_ballots_are_distinct() -> None:
    groups = PluralVotingGroups(memberships_by_ballot={}, source_count=1)
    assert groups.coverage(participant_count=0).combined == CoverageNote.no_ballots
    assert groups.coverage(participant_count=10).combined == CoverageNote.no_matches


def test_small_source_overlap_cannot_be_recovered_from_two_reported_counts() -> None:
    # Six in A, ten in B, one in both: each marginal and 'some but not all'
    # has at least five voters. Reporting A+B-any would identify the overlap.
    by_ballot = {i: frozenset({(0, 0)}) for i in range(5)}
    by_ballot.update({i: frozenset({(1, 0)}) for i in range(5, 14)})
    by_ballot[14] = frozenset({(0, 0), (1, 0)})
    groups = PluralVotingGroups(memberships_by_ballot=by_ballot, source_count=3)
    assert groups.coverage(participant_count=20) == PluralCoverage(
        (CoverageNote.undisclosed,) * 3, CoverageNote.undisclosed
    )


@pytest.mark.parametrize("omitted", [frozenset(), frozenset({2})])
def test_joint_small_cell_suppresses_individually_reportable_sources(
    omitted: frozenset[int],
) -> None:
    # Each source matches six of eleven, but only one ballot matches both.
    by_ballot = {i: frozenset({(int(i >= 5), 0)}) for i in range(10)}
    by_ballot[10] = frozenset({(0, 0), (1, 0)})
    source_count = 2 + len(omitted)
    groups = PluralVotingGroups(
        memberships_by_ballot=by_ballot, source_count=source_count, omitted=omitted
    )
    assert groups.coverage(participant_count=11) == PluralCoverage(
        by_source=(CoverageNote.undisclosed,) * source_count,
        combined=CoverageNote.undisclosed,
    )
