"""Signed COCM over one QV input snapshot. Memberships are private, run-local inputs."""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from decimal import ROUND_HALF_EVEN, Context, Decimal, localcontext
from enum import StrEnum
from itertools import groupby
from typing import TYPE_CHECKING

from agora_analysis_worker_shared.survey_aggregates import PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD
from sqlalchemy import select

from credit_voting_worker.generated_models import QvInputAllocation, QvInputItem, QvInputSnapshot
from credit_voting_worker.generated_rules import QV_ALGORITHM_VERSION, QV_RULE_VERSION
from credit_voting_worker.work import InvalidInputError

if TYPE_CHECKING:
    from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
    from uuid import UUID

    from sqlalchemy.orm import Session


# Group numbers from different surveys or Mapping results are not interchangeable.
type Group = tuple[int, int]  # (source index, group index within the source)
type Memberships = frozenset[Group]
type Contributions = dict[Memberships, _Contribution]

_SCORE_PRECISION = Decimal("0.01")


@dataclass(frozen=True)
class SnapshotMemberships:
    """Source matches carry the capture that owns their local ballot indices."""

    snapshot_id: UUID
    source_count: int  # Selected sources are indexed from 0, including those with no matches.
    by_ballot: Mapping[int, Memberships] = field(repr=False)
    omitted: frozenset[int] = frozenset()


@dataclass(frozen=True)
class PluralScore:
    support: Decimal
    opposition: Decimal
    net: Decimal


class CoverageNote(StrEnum):
    omitted = "omitted"
    no_ballots = "no_ballots"
    no_matches = "no_matches"
    incomplete = "incomplete"
    complete = "complete"
    undisclosed = "undisclosed"


@dataclass(frozen=True)
class CoverageCounts:
    eligible_ballots: int
    matched_by_source: tuple[int | None, ...]  # Omitted sources have no measured coverage.
    matched_any: int
    matched_all_usable: int


@dataclass(frozen=True)
class PluralCoverage:
    # A caller may further withhold these summaries under the source disclosure policy.
    by_source: tuple[CoverageNote, ...]
    combined: CoverageNote
    counts: CoverageCounts | None = None


@dataclass(frozen=True)
class PluralTally:
    scores: dict[str, PluralScore]
    coverage: PluralCoverage


@dataclass
class _Contribution:
    units: int = 0
    credits: int = 0


class PluralVotingGroups:
    """Prepare a ranking option's group connections once for all captured statements."""

    def __init__(
        self,
        *,
        memberships_by_ballot: Mapping[int, Memberships],
        source_count: int,
        omitted: frozenset[int] = frozenset(),
    ) -> None:
        if source_count < 1:
            raise InvalidInputError("Plural Voting needs at least one selected source")
        if any(not 0 <= source < source_count for source in omitted):
            raise InvalidInputError("Unknown omitted Plural Voting source")
        self._omitted = omitted
        self._by_ballot = dict(memberships_by_ballot)
        self._overlaps: dict[Group, set[Group]] = defaultdict(set)
        self._match_counts = [0] * source_count
        self._any_matches = 0
        self._all_matches = 0
        presence_counts: Counter[frozenset[int]] = Counter()
        # A member who cast no votes on this item can still connect two groups.
        for memberships, count in Counter(self._by_ballot.values()).items():
            presence = frozenset(source for source, _ in memberships)
            if len(presence) != len(memberships):
                raise InvalidInputError("Multiple groups from one Plural Voting source")
            for group in memberships:
                source, _ = group
                if not 0 <= source < source_count or source in omitted:
                    raise InvalidInputError("Group membership is outside the selected sources")
                self._match_counts[source] += count
                self._overlaps[group].update(memberships)
            if memberships:
                presence_counts[presence] += count
                self._any_matches += count
            if memberships and len(memberships) == source_count - len(omitted):
                self._all_matches += count
        self._small_overlap = any(
            n < PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD for n in presence_counts.values()
        )

    def coverage(self, *, participant_count: int) -> PluralCoverage:
        if any(not 0 <= index < participant_count for index in self._by_ballot):
            raise InvalidInputError("Group membership is outside the QV input snapshot")

        # Every displayed marginal or joint count is a sum of these disjoint
        # source-presence populations. Protect even intersections recoverable
        # by subtraction. This does not depend on which *group* anyone joined.
        if (
            self._small_overlap
            or 0 < participant_count - self._any_matches < PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD
        ):
            return PluralCoverage(
                (CoverageNote.undisclosed,) * len(self._match_counts), CoverageNote.undisclosed
            )

        def summarize(*, any_match: int, all_match: int) -> CoverageNote:
            if participant_count == 0:
                return CoverageNote.no_ballots
            if not any_match:
                return CoverageNote.no_matches
            if all_match == participant_count:
                return CoverageNote.complete
            return CoverageNote.incomplete

        per_source = tuple(
            CoverageNote.omitted if i in self._omitted else summarize(any_match=n, all_match=n)
            for i, n in enumerate(self._match_counts)
        )
        combined = summarize(any_match=self._any_matches, all_match=self._all_matches)
        if not participant_count:
            return PluralCoverage(per_source, combined)
        if len(self._omitted) == len(per_source):
            return PluralCoverage(per_source, CoverageNote.omitted)
        if self._omitted and combined == CoverageNote.complete:
            # Complete means every configured source, not just every usable one.
            combined = CoverageNote.incomplete
        return PluralCoverage(
            by_source=per_source,
            combined=combined,
            counts=CoverageCounts(
                eligible_ballots=participant_count,
                matched_by_source=tuple(
                    None if i in self._omitted else n for i, n in enumerate(self._match_counts)
                ),
                matched_any=self._any_matches,
                matched_all_usable=self._all_matches,
            ),
        )

    def score_item(self, allocations: Iterable[tuple[int, int]]) -> PluralScore:
        """Score sparse (snapshot-local ballot index, signed vote units) pairs."""
        item = self.start_item()
        for index, votes in allocations:
            item.add(index, votes)
        return item.score()

    def start_item(self) -> _ItemContributions:
        return _ItemContributions(self._by_ballot, self._overlaps)


class _ItemContributions:
    def __init__(
        self, by_ballot: Mapping[int, Memberships], overlaps: dict[Group, set[Group]]
    ) -> None:
        self._by_ballot = by_ballot
        self._overlaps = overlaps
        self._support: Contributions = defaultdict(_Contribution)
        self._opposition: Contributions = defaultdict(_Contribution)

    def add(self, index: int, votes: int) -> None:
        side = self._support if votes > 0 else self._opposition
        amount = side[self._by_ballot.get(index, frozenset())]
        amount.units += abs(votes)
        amount.credits += votes * votes

    def score(self) -> PluralScore:
        with localcontext(Context(prec=40, rounding=ROUND_HALF_EVEN)):
            positive = _adjusted_side(self._support, self._overlaps)
            negative = _adjusted_side(self._opposition, self._overlaps)
            return PluralScore(
                support=positive.quantize(_SCORE_PRECISION),
                opposition=negative.quantize(_SCORE_PRECISION),
                net=(positive - negative).quantize(_SCORE_PRECISION) or Decimal(0),
            )


def _adjusted_side(contributions: Contributions, overlaps: dict[Group, set[Group]]) -> Decimal:
    group_credits: dict[Group, Decimal] = defaultdict(Decimal)
    reductions: dict[Group, dict[Memberships, Decimal]] = defaultdict(dict)
    unmatched = 0
    for memberships, amount in contributions.items():
        if not memberships:
            unmatched += amount.credits
            continue
        share = Decimal(amount.credits) / len(memberships)
        # When this profile connects to another group, replace v² by |v|.
        discount = Decimal(amount.credits - amount.units) / len(memberships)
        for group in memberships:
            group_credits[group] += share
            if discount:
                reductions[group][memberships] = discount

    # With no connections, taking the square of this sum gives direct matched
    # credits plus every cross-group match. Unmatched credits have no match term.
    roots = {group: total.sqrt() for group, total in group_credits.items()}
    funding = Decimal(unmatched) + sum(roots.values(), Decimal(0)) ** 2

    # A pair can differ from the baseline only if its groups overlap directly
    # or through a third group. Visit one neighbourhood at a time: a single
    # shared group can connect every pair even when the memberships are sparse.
    full_reduction = {
        group: sum(values.values(), Decimal(0)) for group, values in reductions.items()
    }

    def credits_towards(group: Group, other: Group) -> Decimal:
        if group not in reductions:
            return group_credits[group]
        if group in overlaps[other]:
            return group_credits[group] - full_reduction[group]
        discount = sum(
            (
                value
                for profile, value in reductions[group].items()
                if not profile.isdisjoint(overlaps[other])
            ),
            Decimal(0),
        )
        return group_credits[group] - discount

    for group in sorted(reductions):
        reachable: set[Group] = set()
        for neighbour in overlaps[group]:
            reachable.update(overlaps[neighbour])
        for other in sorted(reachable):
            if other not in roots or other == group or (other in reductions and other < group):
                continue
            adjusted = credits_towards(group, other) * credits_towards(other, group)
            funding -= 2 * (roots[group] * roots[other] - adjusted.sqrt())
    return funding.sqrt()


def calculate_plural_tallies(
    *,
    session: Session,
    snapshot_id: UUID,
    options: Sequence[SnapshotMemberships],
    should_stop: Callable[[], bool],
) -> list[PluralTally]:
    """Scan the capture once for all options; return tallies in input order.

    Keys supplied by the source resolver are ballot indices from this snapshot,
    not user IDs. An omitted index is a ballot with no known group. The caller
    owns the read transaction; this calculation never persists individual matches.
    """
    if not options:
        return []
    if any(option.snapshot_id != snapshot_id for option in options):
        raise InvalidInputError("Group memberships belong to a different QV input snapshot")
    snapshot = session.get_one(QvInputSnapshot, snapshot_id)
    if (
        snapshot.credit_pricing != "quadratic"
        or snapshot.rule_version != QV_RULE_VERSION
        or snapshot.algorithm_version != QV_ALGORITHM_VERSION
    ):
        raise InvalidInputError("Unsupported QV input provenance for Plural Voting")
    groups = [
        PluralVotingGroups(
            memberships_by_ballot=option.by_ballot,
            source_count=option.source_count,
            omitted=option.omitted,
        )
        for option in options
    ]
    items = session.scalars(
        select(QvInputItem.item_slug_id).where(QvInputItem.snapshot_id == snapshot_id)
    ).all()
    empty = PluralScore(Decimal(0), Decimal(0), Decimal(0))
    tallies = [
        PluralTally(
            dict.fromkeys(items, empty),
            group.coverage(participant_count=snapshot.participant_count),
        )
        for group in groups
    ]
    rows = session.execute(
        select(
            QvInputAllocation.item_slug_id, QvInputAllocation.ballot_index, QvInputAllocation.votes
        )
        .where(QvInputAllocation.snapshot_id == snapshot_id)
        .order_by(QvInputAllocation.item_slug_id, QvInputAllocation.ballot_index)
        .execution_options(yield_per=1000)
    ).tuples()

    def allocation_rows() -> Iterator[tuple[str, int, int]]:
        for batch in rows.partitions(1000):
            if should_stop():
                raise InterruptedError("Plural Voting calculation stopped")
            yield from batch

    for slug, allocations in groupby(allocation_rows(), key=lambda row: row[0]):
        accumulators = [group.start_item() for group in groups]
        for _, index, votes in allocations:
            for accumulator in accumulators:
                accumulator.add(index, votes)
        for tally, accumulator in zip(tallies, accumulators, strict=True):
            tally.scores[slug] = accumulator.score()
    return tallies
