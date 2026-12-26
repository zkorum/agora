"""Write one selected file from an already closed database capture."""

import hashlib
import json
import zipfile
from collections.abc import Iterable, Iterator, Mapping, Sequence
from datetime import datetime
from itertools import batched, groupby
from pathlib import Path
from uuid import uuid4

import pyarrow as pa
import pyarrow.parquet as pq
from openpyxl import Workbook
from openpyxl.cell import Cell, WriteOnlyCell
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter
from openpyxl.utils.exceptions import IllegalCharacterError
from openpyxl.worksheet._write_only import WriteOnlyWorksheet
from openpyxl.worksheet.filters import AutoFilter
from openpyxl.worksheet.hyperlink import Hyperlink

from .tables import DEFINITIONS, Capture, CapturedRow, CellValue, ExportMetadata

FORMAT_VERSION = 5
GEOGRAPHY_CREDIT = (
    "Geographic reference data adapted from Overture Maps Divisions. © OpenStreetMap contributors. "
    "https://www.openstreetmap.org/copyright · https://docs.overturemaps.org/attribution/ · "
    "ODbL 1.0: https://opendatacommons.org/licenses/odbl/1-0/ · "
    "geoBoundaries, Esri Community Maps contributors and Land Information New Zealand (LINZ): "
    "https://creativecommons.org/licenses/by/4.0/ · Sources and directory downloads: "
    "https://github.com/zkorum/agora-geography"
)
ARROW_TYPES = {
    "string": pa.string(),
    "integer": pa.int64(),
    "boolean": pa.bool_(),
    "number": pa.float64(),
    "datetime": pa.timestamp("us", tz="UTC"),
}
PARENTS = {"participant_id": "participants", "statement_id": "statements", "variant_id": "variants"}
EXCEL_ROWS = 1_048_576
COUNT_DEFINITIONS = {
    "totalParticipantCount": "People with a vote before survey and moderation exclusions.",
    "countedVoters": "Participants with a vote used for analysis. Each has one roster row.",
    "totalVoteCount": "Votes before survey and moderation exclusions, including Unsure.",
    "countedVotes": "Votes used for analysis, including Unsure.",
    "totalStatementCount": "Statements before moderation exclusions at this checkpoint.",
    "moderatedStatementCount": "Statements excluded by moderation, including hidden statements.",
    "statementCount": "Statements used for analysis, including any subsequently redacted.",
}


class SpreadsheetValueError(ValueError):
    """Excel cannot represent this value faithfully; retrying won't help."""


type WorkbookValue = CellValue | datetime


def geography_releases(out: Capture) -> dict[str, str]:
    return {
        edition: f"https://github.com/zkorum/agora-geography/releases/tag/geography-{edition}"
        for edition in sorted(set(out.places.values()))
    }


def parquet_package(out: Capture, *, path: Path, metadata: ExportMetadata) -> None:
    resources = []
    with zipfile.ZipFile(path, "w", allowZip64=True) as archive:
        for name, spec in out.resources.items():
            fields = []
            columns = []
            links = []
            for column, kind in spec.fields:
                desc = DEFINITIONS.get(column)
                required = column in spec.key
                fields.append(
                    pa.field(
                        column,
                        ARROW_TYPES[kind],
                        nullable=not required,
                        metadata={"description": desc} if desc else None,
                    )
                )
                columns.append(
                    {
                        "name": column,
                        "type": kind,
                        "constraints": {"required": required},
                        **({"description": desc} if desc else {}),
                    }
                )
                parent = PARENTS.get(column)
                if parent is not None and parent != name:
                    links.append(
                        {"fields": [column], "reference": {"resource": parent, "fields": [column]}}
                    )
            if name in {"group-memberships", "group-statement-counts", "group-survey-aggregates"}:
                key = ["variant_id", "group_id"]
                links.append({"fields": key, "reference": {"resource": "groups", "fields": key}})
            if (
                "survey-geography" in out.resources
                and name != "survey-geography"
                and "geographic_code" in dict(spec.fields)
            ):
                key = list(out.resources["survey-geography"].key)
                links.append(
                    {"fields": key, "reference": {"resource": "survey-geography", "fields": key}}
                )
            schema = pa.schema(fields, metadata={"description": spec.description})
            temp = path.with_suffix(".parquet")
            count = 0
            with pq.ParquetWriter(temp, schema, compression="zstd") as writer:
                for rows in batched(out.rows(name), 8192, strict=False):
                    arrays = [
                        pa.array(
                            [
                                datetime.fromisoformat(row.text(k))
                                if kind == "datetime" and row[k] is not None
                                else row[k]
                                for row in rows
                            ],
                            type=ARROW_TYPES[kind],
                        )
                        for k, kind in spec.fields
                    ]
                    writer.write_batch(pa.RecordBatch.from_arrays(arrays, schema=schema))
                    count += len(rows)
            target = f"data/{name}.parquet"
            digest = hashlib.sha256()
            entry = zipfile.ZipInfo.from_file(temp, arcname=target)
            with temp.open("rb") as source, archive.open(entry, "w") as destination:
                while chunk := source.read(1024 * 1024):
                    digest.update(chunk)
                    destination.write(chunk)
            resources.append(
                {
                    "name": name,
                    "path": target,
                    "type": "table",
                    "format": "parquet",
                    "description": spec.description,
                    "rows": count,
                    "bytes": entry.file_size,
                    "hash": f"sha256:{digest.hexdigest()}",
                    "schema": {
                        "fields": columns,
                        "primaryKey": list(spec.key),
                        "foreignKeys": links,
                    },
                }
            )
            temp.unlink()
        descriptor = {
            "$schema": "https://datapackage.org/profiles/2.0/datapackage.json",
            "name": "agora-activity",
            "id": str(uuid4()),
            "title": metadata["title"],
            "created": metadata["exportedAt"],
            "resources": resources,
            "agora": {
                **metadata,
                "formatVersion": FORMAT_VERSION,
                **(
                    {
                        "geographyAttribution": GEOGRAPHY_CREDIT,
                        "geographyReleases": geography_releases(out),
                    }
                    if "survey-geography" in out.resources
                    else {}
                ),
                "participantLinkage": DEFINITIONS["participant_id"],
                "countDefinitions": COUNT_DEFINITIONS,
                "voteSemantics": "effective_state",
            },
        }
        archive.writestr(
            "datapackage.json",
            json.dumps(descriptor, ensure_ascii=False, indent=2),
            compress_type=zipfile.ZIP_DEFLATED,
        )


def sheet(
    book: Workbook,
    *,
    title: str,
    headers: Sequence[str],
    rows: Iterable[Iterable[WorkbookValue]],
    notes: Mapping[str, str] | None = None,
    percent: tuple[int, ...] = (),
    wrap_columns: tuple[int, ...] = (),
) -> None:
    """Split at Excel's physical row limit; keep a filter and header on every part."""
    notes = notes or {}
    index = 0
    part = 1
    last_column = get_column_letter(len(headers))
    wrapped_text = Alignment(wrap_text=True, vertical="top")

    def finish_part(ws: WriteOnlyWorksheet, *, data_rows: int) -> None:
        # openpyxl installs the filter dynamically via Worksheet._setup in write-only mode.
        auto_filter = getattr(ws, "auto_filter", None)
        if not isinstance(auto_filter, AutoFilter):
            raise TypeError("Expected a worksheet with an AutoFilter")
        auto_filter.ref = f"A1:{last_column}{data_rows + 1}"

    ws = start_sheet(book, title=title, headers=headers, notes=notes)
    for row in rows:
        if index == EXCEL_ROWS - 1:
            finish_part(ws, data_rows=index)
            part += 1
            ws = start_sheet(book, title=f"{title} {part}", headers=headers, notes=notes)
            index = 0
        cells = [excel_cell(ws, v) for v in row]
        for column in percent:
            cells[column].number_format = "0.##%"
        for column in wrap_columns:
            cells[column].alignment = wrapped_text
        ws.append(cells)
        index += 1
    finish_part(ws, data_rows=index)


def excel_cell(ws: WriteOnlyWorksheet, value: WorkbookValue) -> Cell:
    if isinstance(value, str) and len(value) > 32767:
        raise SpreadsheetValueError("Cell text exceeds Excel's limit")
    if isinstance(value, datetime):
        value = value.replace(tzinfo=None)  # all captured timestamps are UTC
    try:
        cell = WriteOnlyCell(ws, value=value)
    except IllegalCharacterError:
        raise SpreadsheetValueError("Cell contains text not supported by Excel") from None
    if isinstance(value, str):
        # A participant-supplied statement starting with '=' is text, never a formula.
        cell.data_type = "s"
    return cell


def start_sheet(
    book: Workbook, *, title: str, headers: Sequence[str], notes: Mapping[str, str]
) -> WriteOnlyWorksheet:
    ws = book.create_sheet(title)
    ws.freeze_panes = "A2"
    cells = []
    for index, header in enumerate(headers, 1):
        cell = excel_cell(ws, header)
        cell.font = Font(bold=True, color="175A48")
        if header in notes:
            cell.comment = Comment(notes[header], "Agora")
        ws.column_dimensions[get_column_letter(index)].width = (
            38
            if header == "Field"
            else 64
            if header in {"Question", "Statement", "Meaning", "Value", "AI summary"}
            else max(17, len(header) + 2)
        )
        cells.append(cell)
    ws.append(cells)
    return ws


def roster_rows(out: Capture, *, variants: list[CapturedRow]) -> Iterator[tuple[CellValue, ...]]:
    # Keep one narrow column per permitted variant. Answers, vote rows and
    # statement text are never held in this pivot.
    assignments: dict[str, list[int | None]] = {
        v.text("variant_id"): [None] * out.count("participants") for v in variants
    }
    if assignments:
        for r in out.rows("group-memberships"):
            assignments[r.text("variant_id")][r.integer("participant_id")] = r.integer("group_id")
    for r in out.rows("participants"):
        number = r.integer("participant_id")
        groups = (column[number] for column in assignments.values())
        yield (
            number,
            r["username"],
            *(g if g is not None else "Ungrouped" for g in groups),
        )


type GroupSizes = dict[tuple[str, int], int]


STATEMENT_SCORE_COLUMNS = {
    "Approved?": "approved",
    "Agreement rank": "agreement_rank",
    "Agreement score": "agreement_score",
    "Rejected?": "rejected",
    "Disagreement rank": "disagreement_rank",
    "Disagreement score": "disagreement_score",
    "Divisive?": "divisive",
    "Divisiveness rank": "divisiveness_rank",
    "Divisiveness score": "divisiveness_score",
}


def statement_score_rows(out: Capture) -> Iterator[tuple[CellValue, ...]]:
    # Capture orders scores by statement ID within each variant. Merge with the
    # captured statements so both formats use the same redactions.
    for variant, scores in groupby(
        out.rows("variant-statement-scores"), key=lambda row: row.text("variant_id")
    ):
        statements = out.rows("statements")
        for score in scores:
            for statement in statements:
                if statement["statement_id"] == score["statement_id"]:
                    yield (
                        variant,
                        statement["statement_id"],
                        statement["text"],
                        *(score[field] for field in STATEMENT_SCORE_COLUMNS.values()),
                    )
                    break
            else:
                raise ValueError("Statement score has no matching checkpoint statement")


VOTE_HEADERS = ["No vote", "Agree %", "Disagree %", "Unsure %", "No vote %"]


def vote_summary(
    *, participants: int, agrees: int, disagrees: int, passes: int
) -> tuple[CellValue, ...]:
    missing = participants - agrees - disagrees - passes
    if min(agrees, disagrees, passes, missing) < 0:
        raise ValueError("Statement counts exceed the checkpoint population")
    return (
        missing,
        *(n / participants if participants else None for n in (agrees, disagrees, passes, missing)),
    )


def group_rows(
    out: Capture, *, variant_id: str, sizes: GroupSizes, participants: int
) -> Iterator[tuple[CellValue, ...]]:
    groups = {key: size for key, size in sorted(sizes.items()) if key[0] == variant_id}
    ungrouped = participants - sum(groups.values())
    totals: dict[int, tuple[int, int, int, int]] = {}
    for key, size in groups.items():
        counts = {r["statement_id"]: r for r in out.rows("group-statement-counts", group=key)}
        if counts:
            for statement in out.rows("statements"):
                number = statement.integer("statement_id")
                if number in counts:
                    r = counts[number]
                    stance = r["representative_stance"]
                    agrees = r.integer("agrees")
                    disagrees = r.integer("disagrees")
                    passes = r.integer("passes")
                    if ungrouped > 0:
                        n, a, d, p = totals.get(number, (0, 0, 0, 0))
                        totals[number] = n + 1, a + agrees, d + disagrees, p + passes
                    yield (
                        key[1],
                        size,
                        number,
                        statement["text"],
                        r["agrees"],
                        r["disagrees"],
                        r["passes"],
                        r.text("representative_stance").title() if stance is not None else None,
                        r["representative_probability"],
                        *vote_summary(
                            participants=size, agrees=agrees, disagrees=disagrees, passes=passes
                        ),
                    )
    if ungrouped > 0 and totals:
        for statement in out.rows("statements"):
            number = statement.integer("statement_id")
            observed, a, d, p = totals.get(number, (0, 0, 0, 0))
            if observed != len(groups):
                continue
            agrees = statement.integer("agrees") - a
            disagrees = statement.integer("disagrees") - d
            passes = statement.integer("passes") - p
            yield (
                "Ungrouped",
                ungrouped,
                number,
                statement["text"],
                agrees,
                disagrees,
                passes,
                None,
                None,
                *vote_summary(
                    participants=ungrouped, agrees=agrees, disagrees=disagrees, passes=passes
                ),
            )


def survey_aggregate_rows(out: Capture, *, sizes: GroupSizes) -> Iterator[tuple[CellValue, ...]]:
    for name in ("survey-aggregates", "group-survey-aggregates"):
        for row in out.rows(name):
            percentage = row["percentage"]
            variant = row.text("variant_id") if "variant_id" in row else "Overall"
            group = row.integer("group_id") if "group_id" in row else None
            if percentage is not None and not isinstance(percentage, (int, float)):
                raise ValueError("Expected a numeric survey percentage")
            yield (
                variant,
                group,
                sizes[(variant, group)] if group is not None else None,
                row["question"],
                row["answer"],
                row["count"],
                row["respondents"],
                percentage / 100 if percentage is not None else None,
                row["suppressed"],
                row.text("survey_scope").title(),
                row["question_id"],
                row["geographic_code"],
            )


def spreadsheet(out: Capture, *, path: Path, metadata: ExportMetadata) -> None:
    book = Workbook(write_only=True)
    variants = list(out.rows("variants"))
    participants = metadata["countedVoters"]
    grouped = next((v.integer("grouped_participants") for v in variants if v["is_default"]), None)
    overview = start_sheet(book, title="Overview", headers=["Field", "Value"], notes={})
    for label, value in [
        ("Activity", metadata["title"]),
        ("Project", metadata["project"]["title"]),
        ("Activity type", metadata["activityType"]),
        ("Voting presentation", metadata["votingPresentation"]),
        ("Status at export", metadata["status"]),
        ("Activity created (UTC)", datetime.fromisoformat(metadata["createdAt"])),
        ("Activity edited (UTC)", datetime.fromisoformat(metadata["editedAt"])),
        ("Exported (UTC)", datetime.fromisoformat(metadata["exportedAt"])),
        ("Total participants", metadata["totalParticipantCount"]),
        ("Used for analysis", metadata["countedVoters"]),
        ("Excluded", metadata["excludedParticipantCount"]),
        ("Grouped (default variant)", grouped),
        ("Ungrouped (default variant)", participants - grouped if grouped is not None else None),
        ("Total votes", metadata["totalVoteCount"]),
        ("Counted votes", metadata["countedVotes"]),
        ("Excluded votes", metadata["totalVoteCount"] - metadata["countedVotes"]),
        (
            "Votes per counted participant",
            round(metadata["countedVotes"] / participants, 2) if participants else None,
        ),
        ("Total statements", metadata["totalStatementCount"]),
        ("Statements used for analysis", metadata["statementCount"]),
        ("Moderated statements", metadata["moderatedStatementCount"]),
        (
            "Project survey answers",
            {
                "selections": "Choices, skips and permitted write-ins",
                "no_project_survey": "No project survey in this checkpoint",
                "unavailable": "Unavailable",
                "not_authorized": "Restricted",
            }[metadata["projectSurveyAnswers"]],
        ),
        ("Facilitator preference", metadata["facilitatorPreference"] or "Auto"),
        ("Audience", metadata["audience"]),
        ("Individual vote rows", metadata["voteRows"]),
        ("Format version", FORMAT_VERSION),
    ]:
        overview.append([excel_cell(overview, label), excel_cell(overview, value)])
    if (metadata["status"] == "closed") != (metadata["inputMode"] == "Closing inputs"):
        overview.append(["Analysis based on", metadata["inputMode"]])
    if "survey-geography" in out.resources:
        overview.append(["Geographic data", GEOGRAPHY_CREDIT])
        for edition, url in geography_releases(out).items():
            link = excel_cell(overview, edition)
            link.hyperlink = url
            overview.append(["Directory edition", link])
    overview.append(["Project credits", "Role"])
    for credit in metadata["project"]["credits"]:
        overview.append(
            [excel_cell(overview, credit["name"]), excel_cell(overview, credit["role"])]
        )
    link = excel_cell(overview, "Definitions")
    link.hyperlink = Hyperlink(ref="A1", location="'Definitions'!A1", display="Definitions")
    overview.append([link, "Field meanings and scope"])
    scores_link = excel_cell(overview, "Statement scores")
    scores_link.hyperlink = Hyperlink(
        ref="A1", location="'Statement scores'!A1", display="Statement scores"
    )
    overview.append(
        [scores_link, "Filter by Variant and Approved? = TRUE; sort Agreement rank ascending."]
    )
    sheet(
        book,
        title="Definitions",
        headers=["Field", "Meaning"],
        rows=[
            *DEFINITIONS.items(),
            *COUNT_DEFINITIONS.items(),
            (
                "No vote",
                "Counted participants without a vote on this statement. Percentages "
                "use all counted participants overall or in the group, including No vote.",
            ),
            (
                "Ungrouped",
                "Participants outside all groups of this variant. Shown only when "
                "all group counts for the statement are available and the population is nonempty.",
            ),
            (
                "Facilitator preference",
                "The configured group count, or Auto. Distinct from the report default.",
            ),
            (
                "Statement counts",
                "Totals are from the checkpoint. A redacted statement keeps its column and totals.",
            ),
            (
                "Statement scores",
                "Blank metrics were not available. Ranks and flags are independent: "
                "the ranks use participation, while the flags use raw scores. "
                "No report display limit is applied to the exported rows.",
            ),
            (
                "Survey answers",
                "Checkpoint answers from counted participants, subject to current redactions.",
            ),
            (
                "Individual vote rows",
                "Omitting rows does not prevent inferences from the included aggregates.",
            ),
        ],
    )
    headers = ["Participant ID", "Username"]
    membership_variants = variants if "group-memberships" in out.resources else []
    for v in membership_variants:
        headers.append(f"{v['group_count']} groups" + (" (default)" if v["is_default"] else ""))
    sheet(
        book,
        title="Participants",
        headers=headers,
        rows=roster_rows(out, variants=membership_variants),
        notes={"Participant ID": DEFINITIONS["participant_id"]},
    )
    sheet(
        book,
        title="Statements",
        headers=[
            "Statement ID",
            "Statement",
            "Participant ID",
            "Created (UTC)",
            "Agree",
            "Disagree",
            "Unsure",
            *VOTE_HEADERS,
        ],
        rows=(
            (
                r["statement_id"],
                r["text"],
                r["participant_id"],
                datetime.fromisoformat(r.text("created_at")) if r["created_at"] else None,
                r["agrees"],
                r["disagrees"],
                r["passes"],
                *vote_summary(
                    participants=participants,
                    agrees=r.integer("agrees"),
                    disagrees=r.integer("disagrees"),
                    passes=r.integer("passes"),
                ),
            )
            for r in out.rows("statements")
        ),
        notes={"Unsure": DEFINITIONS["passes"]},
        percent=(8, 9, 10, 11),
    )
    sheet(
        book,
        title="Variant scores",
        headers=[
            "Group count",
            "Facilitator preference",
            "Auto selection",
            "Report default",
            "Grouped participants",
            "Overall (0–1)",
            "Clarity (0–1)",
            "Balance (0–1)",
        ],
        rows=(
            (
                v["group_count"],
                v["group_count"] == metadata["facilitatorPreference"],
                bool(v["is_auto"]),
                bool(v["is_default"]),
                v["grouped_participants"],
                v["selection_score"],
                v["clarity_score"],
                v["balance_score"],
            )
            for v in variants
        ),
        notes={"Overall (0–1)": DEFINITIONS["selection_score"]},
    )
    sheet(
        book,
        title="Statement scores",
        headers=["Variant", "Statement ID", "Statement", *STATEMENT_SCORE_COLUMNS],
        rows=statement_score_rows(out),
        notes={header: DEFINITIONS[field] for header, field in STATEMENT_SCORE_COLUMNS.items()},
    )
    groups = sorted(
        out.rows("groups"),
        key=lambda r: (r.text("variant_id"), r.integer("group_id")),
    )
    sheet(
        book,
        title="Opinion groups",
        headers=["Variant", "Group", "Members", "AI label", "AI summary"],
        wrap_columns=(3, 4),
        rows=(
            (
                r["variant_id"],
                r["group_id"],
                r["member_count"],
                r["ai_label"],
                r["ai_summary"],
            )
            for r in groups
        ),
        notes={
            "Variant": "k followed by the number of groups, matching the corresponding group tab.",
            "Group": DEFINITIONS["group_id"],
            "AI label": DEFINITIONS["ai_label"],
            "AI summary": DEFINITIONS["ai_summary"],
        },
    )
    sizes = {
        (r.text("variant_id"), r.integer("group_id")): r.integer("member_count") for r in groups
    }
    for v in variants:
        sheet(
            book,
            title=f"{v['group_count']} groups",
            headers=[
                "Group",
                "Members",
                "Statement ID",
                "Statement",
                "Agree",
                "Disagree",
                "Unsure",
                "Representative stance",
                "Stance probability",
                *VOTE_HEADERS,
            ],
            rows=group_rows(
                out, variant_id=v.text("variant_id"), sizes=sizes, participants=participants
            ),
            percent=(8, 10, 11, 12, 13),
            notes={
                "Representative stance": DEFINITIONS["representative_stance"],
                "Stance probability": DEFINITIONS["representative_probability"],
            },
        )
    if "survey-answers" in out.resources:
        sheet(
            book,
            title="Survey answers",
            headers=[
                "Participant ID",
                "Question ID",
                "Question",
                "Answer",
                "Write-in",
                "Skipped",
                "Survey completion recorded",
                "Survey scope",
                "Geographic code",
            ],
            notes={
                "Write-in": DEFINITIONS["write_in"],
                "Geographic code": DEFINITIONS["geographic_code"],
                "Skipped": DEFINITIONS["skipped"],
                "Survey completion recorded": DEFINITIONS["completion_recorded"],
            },
            rows=(
                (
                    r["participant_id"],
                    r["question_id"],
                    r["question"],
                    r["answer"],
                    r["write_in"],
                    r["skipped"],
                    r["completion_recorded"],
                    r.text("survey_scope").title(),
                    r["geographic_code"],
                )
                for r in out.rows("survey-answers")
            ),
        )
    sheet(
        book,
        title="Survey aggregates",
        headers=[
            "Variant",
            "Group",
            "Group members",
            "Question",
            "Answer",
            "Count",
            "Respondents",
            "% of respondents",
            "Suppressed",
            "Survey scope",
            "Question ID",
            "Geographic code",
        ],
        percent=(7,),
        rows=survey_aggregate_rows(out, sizes=sizes),
        notes={
            "Respondents": DEFINITIONS["respondents"],
            "Geographic code": DEFINITIONS["geographic_code"],
        },
    )
    if "survey-geography" in out.resources:
        sheet(
            book,
            title="Survey geography",
            headers=[
                "Survey scope",
                "Question ID",
                "Geographic code",
                "Place",
                "Directory edition",
                "World region code",
                "Country code",
                "Regional code",
                "Intermediate code",
                "Local code",
            ],
            rows=(
                (
                    row.text("survey_scope").title(),
                    row["question_id"],
                    row["geographic_code"],
                    row["geographic_name"],
                    row["directory_edition"],
                    row["world_region_code"],
                    row["country_code"],
                    row["regional_code"],
                    row["intermediate_code"],
                    row["local_code"],
                )
                for row in out.rows("survey-geography")
            ),
            notes={"Directory edition": DEFINITIONS["directory_edition"]},
        )
    if "effective-votes" in out.resources:
        sheet(
            book,
            title="Votes",
            headers=["Participant ID", "Statement ID", "Choice", "Recorded (UTC)"],
            rows=(
                (
                    r["participant_id"],
                    r["statement_id"],
                    "Unsure" if r["choice"] == "pass" else r.text("choice").title(),
                    datetime.fromisoformat(r.text("recorded_at")) if r["recorded_at"] else None,
                )
                for r in out.rows("effective-votes")
            ),
            notes={"Choice": DEFINITIONS["choice"]},
        )
    book.save(path)
