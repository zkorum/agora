import hashlib
import json
import zipfile
from contextlib import closing

import pyarrow.parquet as pq
from openpyxl import load_workbook

from export_worker.tables import RESOURCES, Capture, ExportMetadata
from export_worker.writers import group_rows, parquet_package, spreadsheet, vote_summary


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
            inputMode="Live inputs",
            createdAt=when,
            editedAt=when,
            exportedAt=when,
            countedVoters=1,
            totalParticipantCount=3,
            excludedParticipantCount=2,
            countedVotes=2,
            totalVoteCount=5,
            totalStatementCount=3,
            moderatedStatementCount=1,
            projectSurveyAnswers="selections",
            facilitatorPreference=None,
            audience="owner",
            voteRows="Included",
            computedAt=when,
            participantCount=1,
            statementCount=2,
            optionalResources={},
        )
        capture.add("participants", 0, "visitor")
        capture.add("statements", 0, 0, "revision", "=A1", when, 0, 0, 1)
        capture.add("statements", 1, None, None, "<deleted>", None, 1, 0, 0)
        capture.add("variants", "k2", 2, False, True, 1, 0.6, 0.2, 0.6, 0.6)
        capture.add("groups", "k2", 0, 1, "=Group label", "Résumé")
        capture.add("variants", "k3", 3, True, False, 1, 0.5, 0, 0.5, 0.5)
        capture.add("groups", "k3", 0, 1, None, None)
        capture.add("group-memberships", "k2", 0, 0)
        capture.add_group_counts(
            group=("k2", 0),
            statement_id=0,
            agrees=0,
            disagrees=0,
            passes=1,
            representative_stance="disagree",
            representative_probability=0.8,
        )
        capture.add_group_counts(
            group=("k2", 0),
            statement_id=1,
            agrees=1,
            disagrees=0,
            passes=0,
            representative_stance=None,
            representative_probability=None,
        )
        capture.add(
            "variant-statement-scores", "k3", 1, 0.6, 1, True, None, None, None, 0, 1, False
        )
        capture.add("variant-statement-scores", "k2", 0, 0.2, 1, False, 0.8, 1, True, 1.2, 1, True)
        capture.add("effective-votes", 0, 0, "pass", when)
        edition = "a" * 64
        release = f"https://github.com/zkorum/agora-geography/releases/tag/geography-{edition}"
        capture.record_place("project", "q", [edition, "CH"])
        capture.add(
            "survey-geography",
            "project",
            "q",
            "CH",
            "Switzerland",
            edition,
            "150",
            "CH",
            None,
            None,
            None,
        )
        capture.add(
            "survey-answers",
            0,
            0,
            "q",
            "a",
            "Question",
            "Other",
            "=1+2",
            False,
            True,
            "project",
            None,
        )
        capture.add(
            "survey-aggregates",
            "q",
            "a",
            "Country",
            "Switzerland",
            0,
            1,
            0.0,
            False,
            "project",
            "CH",
        )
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
            "activity",
            None,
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
        overview = dict(book["Overview"].values)
        assert "Analysis based on" not in overview
        assert overview["Directory edition"] == edition
        assert (
            next(c for c in book["Overview"]["B"] if c.value == edition).hyperlink.target == release
        )
        assert overview["Total participants"] == 3
        assert overview["Used for analysis"] == book["Participants"].max_row - 1 == 1
        assert overview["Excluded"] == 2
        assert overview["Excluded votes"] == 3
        assert overview["Votes per counted participant"] == 2
        assert overview["Ungrouped (default variant)"] == 0
        assert overview["Total statements"] == 3
        assert overview["Moderated statements"] == 1
        assert list(book["Statements"].values)[1][-5:] == (0, 0, 0, 1, 0)
        assert book["Statements"]["K2"].number_format.endswith("%")
        assert list(book["Opinion groups"].values)[1:] == [
            ("k2", 0, 1, "=Group label", "Résumé"),
            ("k3", 0, 1, None, None),
        ]
        assert book["Opinion groups"]["D2"].data_type == "s"
        scores = book["Statement scores"]
        assert scores.freeze_panes == "A2"
        assert scores.auto_filter.ref == "A1:L3"
        assert list(scores.values)[1:] == [
            ("k3", 1, "<deleted>", True, 1, 0.6, None, None, None, False, 1, 0),
            ("k2", 0, "=A1", False, 1, 0.2, True, 1, 0.8, True, 1, 1.2),
        ]
        assert scores["C3"].data_type == "s"
        assert scores["D2"].data_type == "b"
        assert list(book["2 groups"].values)[1:] == [
            (0, 1, 0, "=A1", 0, 0, 1, "Disagree", 0.8, 0, 0, 0, 1, 0),
            (0, 1, 1, "<deleted>", 1, 0, 0, None, None, 0, 1, 0, 0, 0),
        ]
        assert book["Survey aggregates"]["H2"].value == 0
        assert book["Survey aggregates"]["H3"].value is None
        assert book["Survey aggregates"]["J2"].value == "Project"
        assert book["Survey aggregates"]["E2"].value == "Switzerland"
        assert book["Survey geography"]["F2"].value == "150"
        assert book["Survey aggregates"]["K2"].value == "q"
        assert book["Survey aggregates"]["L2"].value == "CH"
        assert book["Survey aggregates"]["J3"].value == "Activity"
        assert list(book["Survey answers"].values)[1] == (
            0,
            "q",
            "Question",
            "Other",
            "=1+2",
            False,
            True,
            "Project",
            None,
        )
        assert book["Survey answers"]["E2"].data_type == "s"
    spreadsheet(capture, path=tmp_path / "legacy.xlsx", metadata={**metadata, "status": "closed"})
    with closing(load_workbook(tmp_path / "legacy.xlsx")) as legacy:
        assert dict(legacy["Overview"].values)["Analysis based on"] == "Live inputs"
    parquet_package(capture, path=tmp_path / "package.zip", metadata=metadata)
    with zipfile.ZipFile(tmp_path / "package.zip") as archive:
        manifest = json.loads(archive.read("datapackage.json"))
        assert manifest["agora"]["formatVersion"] == 5
        assert manifest["agora"]["geographyReleases"] == {edition: release}
        assert "data/survey-geography.parquet" in archive.namelist()
        assert manifest["agora"]["projectSurveyAnswers"] == "selections"
        assert manifest["agora"]["totalVoteCount"] == 5
        assert manifest["agora"]["totalStatementCount"] == 3
        assert manifest["agora"]["moderatedStatementCount"] == 1
        assert manifest["agora"]["totalParticipantCount"] == 3
        assert manifest["agora"]["countedVoters"] == 1
        assert manifest["agora"]["excludedParticipantCount"] == 2
        for entry in manifest["resources"]:
            data = archive.read(entry["path"])
            assert entry["hash"] == "sha256:" + hashlib.sha256(data).hexdigest()
            with archive.open(entry["path"]) as stream:
                file = pq.ParquetFile(stream)
                assert file.metadata.num_rows == entry["rows"]
                if entry["name"] == "survey-geography":
                    assert file.read().to_pylist() == [
                        {
                            "survey_scope": "project",
                            "question_id": "q",
                            "geographic_code": "CH",
                            "geographic_name": "Switzerland",
                            "directory_edition": "a" * 64,
                            "world_region_code": "150",
                            "country_code": "CH",
                            "regional_code": None,
                            "intermediate_code": None,
                            "local_code": None,
                        }
                    ]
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
                    assert file.read().to_pylist() == [
                        {
                            "answer_id": 0,
                            "participant_id": 0,
                            "question_id": "q",
                            "option_id": "a",
                            "question": "Question",
                            "answer": "Other",
                            "write_in": "=1+2",
                            "skipped": False,
                            "completion_recorded": True,
                            "survey_scope": "project",
                            "geographic_code": None,
                        }
                    ]
                if entry["name"] in {"survey-aggregates", "group-survey-aggregates"}:
                    [aggregate] = file.read().to_pylist()
                    if entry["name"] == "survey-aggregates":
                        assert aggregate["geographic_code"] == "CH"
                        assert aggregate["answer"] == "Switzerland"
                    assert aggregate["survey_scope"] == (
                        "project" if entry["name"] == "survey-aggregates" else "activity"
                    )
                if entry["name"] == "variant-statement-scores":
                    assert entry["schema"]["primaryKey"] == ["variant_id", "statement_id"]
                    assert entry["schema"]["foreignKeys"] == [
                        {
                            "fields": ["variant_id"],
                            "reference": {"resource": "variants", "fields": ["variant_id"]},
                        },
                        {
                            "fields": ["statement_id"],
                            "reference": {"resource": "statements", "fields": ["statement_id"]},
                        },
                    ]
                    first, second = file.read().to_pylist()
                    assert first["variant_id"] == "k3"
                    assert first["approved"] is True
                    assert first["rejected"] is None
                    assert second["divisiveness_score"] == 1.2
                if entry["name"] == "group-statement-counts":
                    assert "no_vote" not in file.schema.names
                    first, second = file.read().to_pylist()
                    assert first["representative_stance"] == "disagree"
                    assert first["representative_probability"] == 0.8
                    assert second["representative_stance"] is None
                    assert second["representative_probability"] is None
                if entry["name"] == "effective-votes":
                    assert file.metadata.row_group(0).column(0).compression == "ZSTD"
                    vote = file.read().to_pylist()[0]
                    assert vote["choice"] == "pass"
                    assert vote["recorded_at"].isoformat() == when


def test_ungrouped_requires_all_observations_and_counts_missing_votes(tmp_path):
    with closing(Capture(tmp_path)) as out:
        out.include("statements")
        out.include("group-statement-counts")
        out.add("statements", 0, None, None, "A", None, 1, 1, 1)
        out.add("statements", 1, None, None, "B", None, 1, 0, 0)
        for group, statement in [(0, 0), (1, 0), (0, 1)]:
            out.add_group_counts(
                group=("k2", group),
                statement_id=statement,
                agrees=int(group == 0),
                disagrees=int(group == 1),
                passes=0,
                representative_stance=None,
                representative_probability=None,
            )
    rows = group_rows(out, variant_id="k2", sizes={("k2", 0): 1, ("k2", 1): 1}, participants=4)
    assert [r for r in rows if r[0] == "Ungrouped"] == [
        ("Ungrouped", 2, 0, "A", 0, 0, 1, None, None, 1, 0, 0, 0.5, 0.5)
    ]
    assert vote_summary(participants=0, agrees=0, disagrees=0, passes=0) == (
        0,
        None,
        None,
        None,
        None,
    )
