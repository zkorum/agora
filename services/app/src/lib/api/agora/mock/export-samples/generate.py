"""Regenerate these synthetic downloads with services/export-worker/.venv/bin/python.

Use the real writers, not a second implementation of XLSX or Parquet in the browser.
No browser workspace data, identities, vote rows or survey answers enter the fixture.
"""

from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from export_worker.tables import Capture, ExportMetadata
from export_worker.writers import parquet_package, spreadsheet

output = Path(__file__).parent
when = "2026-01-02T03:04:05+00:00"
metadata = ExportMetadata(
    title="Example mapping activity",
    activityId="example",
    project={"title": "Example project", "slug": "example", "credits": []},
    activityType="polis",
    votingPresentation="list",
    status="open",
    createdAt=when,
    editedAt=when,
    exportedAt=when,
    facilitatorPreference=None,
    audience="public",
    inputMode="No served analysis",
    computedAt=None,
    countedVoters=None,
    countedVotes=None,
    voteRows="Not requested",
    participantCount=0,
    statementCount=1,
    optionalResources={
        "survey-answers": {"status": "not_authorized"},
        "group-memberships": {"status": "not_authorized"},
        "effective-votes": {"status": "not_requested"},
    },
)
with TemporaryDirectory() as work:
    with closing(Capture(Path(work))) as capture:
        for resource in (
            "participants",
            "statements",
            "variants",
            "variant-statement-scores",
            "groups",
            "group-statement-counts",
            "survey-aggregates",
            "group-survey-aggregates",
        ):
            capture.include(resource)
        capture.add(
            "statements", 0, None, "revision", "Try a summer pilot.", when, None, None, None
        )
    spreadsheet(capture, path=output / "activity.xlsx", metadata=metadata)
    parquet_package(capture, path=output / "activity-data.zip", metadata=metadata)
