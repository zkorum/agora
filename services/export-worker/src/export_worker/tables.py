"""Worker-private, sequential row files for one consistent export attempt."""

import json
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, TextIO, TypedDict


class Credit(TypedDict):
    name: str
    role: str


class Project(TypedDict):
    title: str
    slug: str
    credits: list[Credit]


class ActivityMetadata(TypedDict):
    title: str
    activityId: str
    project: Project
    activityType: str
    votingPresentation: str
    status: str
    createdAt: str
    editedAt: str
    exportedAt: str
    facilitatorPreference: int | None
    audience: Literal["owner", "public"]


class ResourceAvailability(TypedDict):
    status: Literal["included", "not_requested", "not_authorized"]


type ProjectAnswerCoverage = Literal[
    "selections", "no_project_survey", "unavailable", "not_authorized"
]


class ExportMetadata(ActivityMetadata):
    inputMode: str
    computedAt: str
    countedVoters: int
    totalParticipantCount: int
    excludedParticipantCount: int
    countedVotes: int
    totalVoteCount: int
    totalStatementCount: int
    moderatedStatementCount: int
    projectSurveyAnswers: ProjectAnswerCoverage
    voteRows: str
    participantCount: int
    statementCount: int
    optionalResources: dict[str, ResourceAvailability]


type CellValue = str | bool | int | float | None


class CapturedRow(dict[str, CellValue]):
    def text(self, field: str) -> str:
        value = self[field]
        if not isinstance(value, str):
            raise ValueError(f"Expected text for {field}")
        return value

    def integer(self, field: str) -> int:
        value = self[field]
        if not isinstance(value, int):
            raise ValueError(f"Expected integer for {field}")
        return value


@dataclass(frozen=True)
class Resource:
    description: str
    fields: tuple[tuple[str, str], ...]
    key: tuple[str, ...]


def resource(description: str, *, columns: str, key: str) -> Resource:
    fields = tuple((name, kind) for name, kind in (column.split(":") for column in columns.split()))
    return Resource(description, fields, tuple(key.split()))


TOTALS = "agrees:integer disagrees:integer passes:integer"
# Same score threshold as the report, applied to the full exported variant.
REPORT_MIN_SCORE = 0.6

SURVEY = (
    "question_id:string option_id:string question:string answer:string count:integer "
    "respondents:integer percentage:number suppressed:boolean survey_scope:string "
    "geographic_code:string"
)
RESOURCES = {
    "participants": resource(
        "Counted voters. Unlinked accounts retain only an export-local row number.",
        columns="participant_id:integer username:string",
        key="participant_id",
    ),
    "statements": resource(
        "Checkpoint statements and vote totals. Redacted statements appear as <deleted>.",
        columns="statement_id:integer participant_id:integer revision:string "
        f"text:string created_at:datetime {TOTALS}",
        key="statement_id",
    ),
    "variants": resource(
        "Available ways to group voters in the same report. Do not sum variants.",
        columns="variant_id:string group_count:integer is_default:boolean "
        "is_auto:boolean grouped_participants:integer selection_score:number "
        "silhouette_score:number clarity_score:number balance_score:number",
        key="variant_id",
    ),
    "variant-statement-scores": resource(
        "Cross-group analysis scores for each scored statement in each permitted variant.",
        columns="variant_id:string statement_id:integer "
        "agreement_score:number agreement_rank:integer approved:boolean "
        "disagreement_score:number disagreement_rank:integer rejected:boolean "
        "divisiveness_score:number divisiveness_rank:integer divisive:boolean",
        key="variant_id statement_id",
    ),
    "groups": resource(
        "Group sizes and AI-generated descriptions within each variant.",
        columns="variant_id:string group_id:integer member_count:integer "
        "ai_label:string ai_summary:string",
        key="variant_id group_id",
    ),
    "group-memberships": resource(
        "Assigned participants; group IDs are local to the variant.",
        columns="variant_id:string participant_id:integer group_id:integer",
        key="variant_id participant_id",
    ),
    "group-statement-counts": resource(
        "Votes from group members only, with the analysis's representative stance when selected.",
        columns=f"variant_id:string group_id:integer statement_id:integer {TOTALS} "
        "representative_stance:string representative_probability:number",
        key="variant_id group_id statement_id",
    ),
    "survey-answers": resource(
        "Activity and project responses from counted participants, subject to current redactions.",
        columns="answer_id:integer participant_id:integer question_id:string "
        "option_id:string question:string answer:string write_in:string "
        "skipped:boolean completion_recorded:boolean survey_scope:string geographic_code:string",
        key="answer_id",
    ),
    "survey-aggregates": resource(
        "Overall option totals in the report's survey snapshot.",
        columns=SURVEY,
        key="survey_scope question_id option_id",
    ),
    "survey-geography": resource(
        "Exported places and their hierarchy in each question's directory edition.",
        columns="survey_scope:string question_id:string geographic_code:string "
        "geographic_name:string directory_edition:string world_region_code:string "
        "country_code:string regional_code:string intermediate_code:string local_code:string",
        key="survey_scope question_id geographic_code",
    ),
    "group-survey-aggregates": resource(
        "Survey snapshot option totals by group.",
        columns=f"variant_id:string group_id:integer {SURVEY}",
        key="variant_id group_id survey_scope question_id option_id",
    ),
    "effective-votes": resource(
        "Individual choices from the checkpoint vote matrix.",
        columns="participant_id:integer statement_id:integer choice:string recorded_at:datetime",
        key="participant_id statement_id",
    ),
}
DEFINITIONS = {
    "answer": "Readable label of the selected answer, including geographic choices.",
    "directory_edition": "Identifier of the immutable directory used for this question.",
    "geographic_code": "Directory identifier for a place, or OUTSIDE for an explicit "
    "outside-coverage answer. Blank for skips and ordinary choices.",
    "survey_scope": "Project questions can span activities. Activity questions apply here only.",
    "write_in": "Optional text added to the selected choice. Only the choice counts in totals.",
    "skipped": "A blank answer was recorded for a question that could be skipped.",
    "completion_recorded": "Completion at the checkpoint, repeated for each available answer. "
    "Completion can remain after answers are cleared.",
    "participant_id": "One export-local ID links a person's included records. Not a global ID.",
    "group_id": "Identifies a group in one variant only. Missing assignment means ungrouped.",
    "ai_label": "Original English AI-generated group label. Blank when labeling is disabled "
    "or the variant's descriptions are incomplete.",
    "ai_summary": "Original English AI-generated group summary. Blank when labeling is disabled "
    "or the variant's descriptions are incomplete.",
    "choice": "Counted choice; pass means Unsure. No row in an included table means no vote.",
    "recorded_at": "UTC time of the counted revision, when its source is still linked.",
    "passes": "Explicit Unsure votes. Missing votes do not count as Unsure.",
    "respondents": "People who selected an option for this question, excluding skips. "
    "Blank if unavailable or suppressed.",
    "percentage": "Percent of respondents (0–100 in Parquet). Blank if undefined or suppressed.",
    "silhouette_score": "Raw silhouette (-1 to 1).",
    "clarity_score": "Clarity (0–1) = (silhouette + 1) / 2, bounded to 0–1.",
    "balance_score": "Balance (0–1) measures how evenly participants are split across groups.",
    "selection_score": "Overall score (0–1): 65% clarity and 35% balance when both are available.",
    "is_auto": "Highest selection score, breaking ties toward the larger group count.",
    "is_default": "Available facilitator preference, otherwise Auto. Locked variants use Auto.",
    "agreement_score": "Raw group-aware agreement score (0–1). Not the share of voters who agreed.",
    "disagreement_score": "Raw group-aware disagreement score (0–1). "
    "Not the share of voters who disagreed.",
    "divisiveness_score": "Raw divisiveness (PCA extremity). Not a percentage.",
    "agreement_rank": "Participation-weighted agreement rank per variant. 1 is highest.",
    "disagreement_rank": "Participation-weighted disagreement rank per variant. 1 is highest.",
    "divisiveness_rank": "Participation-weighted divisiveness rank per variant. 1 is highest.",
    "approved": f"Raw agreement score of at least {REPORT_MIN_SCORE}.",
    "rejected": f"Raw disagreement score of at least {REPORT_MIN_SCORE}.",
    "divisive": f"Raw divisiveness at least {REPORT_MIN_SCORE:.0%} of the highest positive raw "
    "score in the exported variant. If no score is positive, no statement qualifies.",
    "representative_stance": "Agree or disagree, when the analysis selected this statement "
    "as representative of this group. Blank otherwise.",
    "representative_probability": "Estimated probability of the representative stance in "
    "this group. Not the observed vote share or a score for representativeness.",
}


class Capture:
    def __init__(self, directory: Path):
        self.directory = directory
        self.resources: dict[str, Resource] = {}
        self._files: dict[str, TextIO] = {}
        self._counts: dict[str, int] = {}
        self._group_parts: dict[tuple[str, int], str] = {}
        self.places: dict[tuple[str, str, str], str] = {}

    def record_place(self, scope: str, question: str, reference: list[str] | None) -> str | None:
        if reference is None:
            return None
        edition, code = reference
        if self.places.setdefault((scope, question, code), edition) != edition:
            raise ValueError("Inconsistent geographic edition in survey snapshot")
        return code

    def include(self, name: str) -> None:
        self.resources[name] = RESOURCES[name]
        self._counts[name] = 0

    def add(self, name: str, *values: CellValue) -> None:
        self._write(name, values, part=name)

    def add_group_counts(
        self,
        *,
        group: tuple[str, int],
        statement_id: int,
        agrees: int,
        disagrees: int,
        passes: int,
        representative_stance: str | None,
        representative_probability: float | None,
    ) -> None:
        # Workbook sheets join one group to the statement file at a time. Never
        # materialize every variant's group and statement counts in memory.
        if group not in self._group_parts:
            self._group_parts[group] = f"group-counts-{len(self._group_parts)}"
        self._write(
            "group-statement-counts",
            (
                *group,
                statement_id,
                agrees,
                disagrees,
                passes,
                representative_stance,
                representative_probability,
            ),
            part=self._group_parts[group],
        )

    def _write(self, name: str, values: tuple[CellValue, ...], *, part: str) -> None:
        self._counts[name] += 1
        if part not in self._files:
            self._files[part] = (self.directory / part).open("x", encoding="utf-8")
        self._files[part].write(
            json.dumps(values, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
        )

    def count(self, name: str) -> int:
        return self._counts[name]

    def close(self) -> None:
        for file in self._files.values():
            file.close()

    def rows(self, name: str, *, group: tuple[str, int] | None = None) -> Iterator[CapturedRow]:
        columns = [field for field, _ in self.resources[name].fields]
        if group is not None:
            parts = [self._group_parts[group]] if group in self._group_parts else []
        elif name == "group-statement-counts":
            parts = list(self._group_parts.values())
        else:
            parts = [name] if name in self._files else []
        for part in parts:
            with (self.directory / part).open(encoding="utf-8") as file:
                for line in file:
                    yield CapturedRow(zip(columns, json.loads(line), strict=True))
