from __future__ import annotations

import csv
import re
from io import StringIO
from itertools import count

from pydantic import BaseModel, ValidationError

from import_worker.import_models import (
    CommentCsvRow,
    ImportPolisResults,
    PolisComment,
    PolisConversationData,
    PolisVoteRecord,
    SummaryCsvRow,
    VoteCsvRow,
)

SUMMARY_FILE = "summaryFile"
COMMENTS_FILE = "commentsFile"
VOTES_FILE = "votesFile"

# In Agora's named-author export format, the CSV writer doubles a leading
# apostrophe or prefixes one to spreadsheet formulas. Legacy and Polis text is raw.
ESCAPED_COMMENT_PREFIX = re.compile(r"^'(?='|[\s\ufeff]*[=+\-@])")


def _parse_summary_csv(content: str) -> SummaryCsvRow:
    data: dict[str, str] = {}
    for row in csv.reader(StringIO(content.removeprefix("\ufeff")), skipinitialspace=True):
        if len(row) >= 2:
            data[row[0].strip()] = row[1].strip()
    try:
        return SummaryCsvRow.model_validate(data)
    except ValidationError:
        # Worker exceptions are logged; Pydantic errors can contain the uploaded row.
        raise ValueError("Summary CSV validation failed") from None


def _parse_table_csv[T: BaseModel](
    *,
    content: str,
    row_model: type[T],
    name: str,
) -> list[T]:
    rows: list[T] = []
    reader = csv.DictReader(StringIO(content.removeprefix("\ufeff")), skipinitialspace=True)
    headers = [header.strip() for header in reader.fieldnames or []]
    if len(set(headers)) != len(headers):
        raise ValueError(f"{name} CSV contains duplicate columns")
    reader.fieldnames = headers
    named_agora_comments = row_model is CommentCsvRow and {"comment_text", "author-name"} <= set(
        headers
    )
    for row_number, row in enumerate(reader, start=2):
        if named_agora_comments and (text := row.get("comment_text")):
            row["comment_text"] = ESCAPED_COMMENT_PREFIX.sub("", text, count=1)
        try:
            rows.append(row_model.model_validate(row))
        except ValidationError:
            raise ValueError(f"{name} CSV validation failed at row {row_number}") from None
    if not rows:
        raise ValueError(f"{name} CSV contains no data rows")
    return rows


def build_import_from_csv(files: dict[str, str]) -> ImportPolisResults:
    summary_content = files.get(SUMMARY_FILE)
    comments_content = files.get(COMMENTS_FILE)
    votes_content = files.get(VOTES_FILE)
    if summary_content is None or comments_content is None or votes_content is None:
        raise ValueError("CSV import requires summary, comments, and votes files")

    summary = _parse_summary_csv(summary_content)
    comments = _parse_table_csv(
        content=comments_content,
        row_model=CommentCsvRow,
        name="Comments",
    )
    votes = _parse_table_csv(
        content=votes_content,
        row_model=VoteCsvRow,
        name="Votes",
    )

    sorted_votes = sorted(votes, key=lambda row: row.timestamp)
    deduplicated_votes: dict[tuple[int, int], VoteCsvRow] = {}
    for vote in sorted_votes:
        deduplicated_votes[(vote.voter_id, vote.comment_id)] = vote

    # Import creates a synthetic user for each participant ID. Give each
    # unattributed statement its own unused ID so it cannot be linked to a voter.
    last_author_id = max((row.author_id for row in comments if row.author_id != ""), default=0)
    unattributed_ids = count(max(last_author_id, max(row.voter_id for row in votes)) + 1)

    return ImportPolisResults(
        report_id=None,
        conversation_id=None,
        conversation_data=PolisConversationData(
            topic=summary.topic,
            description=summary.conversation_description or "",
            ownername=None,
            created=None,
            participant_count=summary.voters,
            link_url=str(summary.url) if summary.url not in (None, "") else None,
            conversation_id=None,
        ),
        comments_data=[
            PolisComment(
                statement_id=comment.comment_id,
                participant_id=(
                    next(unattributed_ids) if comment.author_id == "" else comment.author_id
                ),
                txt=comment.comment_body,
                moderated=comment.moderated,
                active=True,
                agree_count=comment.agrees,
                disagree_count=comment.disagrees,
                pass_count=comment.passes,
                created=comment.datetime,
                datetime=comment.datetime,
                is_seed=None,
            )
            for comment in comments
        ],
        votes_data=[
            PolisVoteRecord(
                statement_id=vote.comment_id,
                participant_id=vote.voter_id,
                vote=vote.vote,
                conversation_id=None,
                datetime=vote.datetime,
                modified=None,
                weight_x_32767=None,
            )
            for vote in deduplicated_votes.values()
        ],
    )
