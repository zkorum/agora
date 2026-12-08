import hashlib
import json
import zipfile
from contextlib import closing

import pyarrow.parquet as pq
from openpyxl import load_workbook

from export_worker.tables import RESOURCES, Capture, ExportMetadata
from export_worker.writers import parquet_package, spreadsheet


def test_files_join_and_keep_literal_text_and_dates(tmp_path):
    with closing(Capture(tmp_path)) as capture:
        for name in RESOURCES:
            capture.include(name)
        when = "2026-01-02T03:04:05+00:00"
        metadata = ExportMetadata(
            title="=Title",
            activityId="test",
            project={"title": "Project", "slug": "project", "credits": []},
            activityType="polis",
            votingPresentation="list",
            status="open",
            inputMode="Activated",
            createdAt=when,
            editedAt=when,
            exportedAt=when,
            countedVoters=1,
            countedVotes=1,
            facilitatorPreference=None,
            audience="owner",
            voteRows="Included",
            formatVersion=1,
            computedAt=when,
            participantCount=1,
            statementCount=1,
            optionalResources={},
        )
        capture.add("participants", 0, "visitor")
        capture.add("statements", 0, 0, "revision", "=A1", when, 0, 0, 1)
        capture.add("variants", "k2", 2, True, True, 1, 0.6, 0.2, 0.6, 0.6)
        capture.add("groups", "k2", 0, 1, "=Group label", "Résumé")
        capture.add("variants", "k3", 3, False, False, 1, 0.5, 0, 0.5, 0.5)
        capture.add("groups", "k3", 0, 1, None, None)
        capture.add("group-memberships", "k2", 0, 0)
        capture.add_group_counts("k2", 0, 0, 0, 0, 1)
        capture.add("effective-votes", 0, 0, "pass", when)
        capture.add("survey-answers", 0, 0, "q", None, "Question", None, None, True, True)
        capture.add("survey-aggregates", "q", "a", "Question", "Answer", 0, 1, 0.0, False)
        capture.add(
            "group-survey-aggregates",
            "k2",
            0,
            "q",
            "a",
            "Question",
            "Answer",
            None,
            None,
            None,
            True,
        )
    spreadsheet(capture, path=tmp_path / "book.xlsx", metadata=metadata)
    with closing(load_workbook(tmp_path / "book.xlsx")) as book:
        assert book["Statements"]["B2"].data_type == "s"
        assert book["Statements"]["B2"].value == "=A1"
        assert book["Votes"]["C2"].value == "Unsure"
        assert book["Votes"]["D2"].is_date
        assert book["Variant scores"]["C2"].data_type == "b"
        assert book["Definitions"].auto_filter.ref
        assert any(c.hyperlink for c in book["Overview"]["A"])
        assert book["Participants"]["C2"].value == 0
        assert list(book["Opinion groups"].values)[1:] == [
            ("k2", 0, 1, "=Group label", "Résumé"),
            ("k3", 0, 1, None, None),
        ]
        assert book["Opinion groups"]["D2"].data_type == "s"
        assert list(book["2 groups"].values)[1] == (0, 1, 0, "=A1", 0, 0, 1)
        assert book["Survey aggregates"]["H2"].value == 0
        assert book["Survey aggregates"]["H3"].value is None
        assert list(book["Survey answers"].values)[1] == (
            0,
            "q",
            "Question",
            None,
            None,
            True,
            True,
        )
    parquet_package(capture, path=tmp_path / "package.zip", metadata=metadata)
    with zipfile.ZipFile(tmp_path / "package.zip") as archive:
        manifest = json.loads(archive.read("datapackage.json"))
        for entry in manifest["resources"]:
            data = archive.read(entry["path"])
            assert entry["hash"] == "sha256:" + hashlib.sha256(data).hexdigest()
            with archive.open(entry["path"]) as stream:
                file = pq.ParquetFile(stream)
                assert file.metadata.num_rows == entry["rows"]
                if entry["name"] == "groups":
                    assert entry["schema"]["primaryKey"] == ["variant_id", "group_id"]
                    assert file.read().to_pylist() == [
                        {
                            "variant_id": "k2",
                            "group_id": 0,
                            "member_count": 1,
                            "ai_label": "=Group label",
                            "ai_summary": "Résumé",
                        },
                        {
                            "variant_id": "k3",
                            "group_id": 0,
                            "member_count": 1,
                            "ai_label": None,
                            "ai_summary": None,
                        },
                    ]
                if entry["name"] == "survey-answers":
                    response = file.read().to_pylist()[0]
                    assert response["answer"] is None
                    assert response["skipped"] is True
                    assert response["completion_recorded"] is True
                if entry["name"] == "effective-votes":
                    assert file.metadata.row_group(0).column(0).compression == "ZSTD"
                    vote = file.read().to_pylist()[0]
                    assert vote["choice"] == "pass"
                    assert vote["recorded_at"].isoformat() == when
