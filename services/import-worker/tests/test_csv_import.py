import json
from pathlib import Path

import pytest

from import_worker.csv_import import build_import_from_csv

CASES = Path(__file__).parents[2] / "shared/tests/polis-votes.json"


@pytest.mark.parametrize("case", json.loads(CASES.read_text()))
def test_vote_admission_matches_api(case: dict[str, str | bool]) -> None:
    suffix = ",important" if case.get("important") else ""
    files = {
        "summaryFile": "topic,Topic\nvoters,1\nvoters-in-conv,1\n"
        "commenters,1\ncomments,1\ngroups,0",
        "commentsFile": "timestamp,datetime,comment-id,author-id,agrees,disagrees,moderated,"
        "comment-body\n1,today,9,0,1,0,0,'=text",
        "votesFile": f"timestamp,datetime,comment-id,voter-id,vote{suffix}\n{case['row']}\n",
    }
    if case["valid"]:
        assert len(build_import_from_csv(files).votes_data) == 1
    else:
        with pytest.raises(ValueError, match="Votes CSV validation failed at row 2"):
            build_import_from_csv(files)


@pytest.mark.parametrize(
    ("comments_csv", "expected_text", "pass_count"),
    [
        (
            "agrees,disagrees,moderated,comment-body\n1,2024-01-01,10,0,1,0,0,'=Hello\n"
            "2,2024-01-02,11,9,0,0,0,'Second\n",
            "'=Hello",
            None,
        ),
        (
            "agrees,disagrees,passes,votes,moderated,comment_text\n"
            "1,2024-01-01,10,0,1,0,2,3,0,'=Hello\n"
            '2,2024-01-02,11,"  ",0,0,0,0,0,\'Second\n',
            "'=Hello",
            2,
        ),
        (
            "agrees,disagrees,passes,votes,moderated,comment_text,author-name\n"
            "1,2024-01-01,10,0,1,0,2,3,0,'=Hello,river\n"
            "2,2024-01-02,11,,0,0,0,0,0,''Second,\n",
            "=Hello",
            2,
        ),
        (
            "author-name,agrees,disagrees,passes,votes,moderated,comment_text\n"
            "1,2024-01-01,10,0,river,1,0,2,3,0,'=Hello\n"
            "2,2024-01-02,11,,Seed statement,0,0,0,0,0,''Second\n",
            "=Hello",
            2,
        ),
    ],
)
def test_import_polis_and_agora_comments(
    comments_csv: str,
    expected_text: str,
    pass_count: int | None,
) -> None:
    imported = build_import_from_csv(
        {
            "summaryFile": "".join(
                [
                    "topic,Test conversation\n",
                    "voters,2\n",
                    "voters-in-conv,2\n",
                    "commenters,2\n",
                    "comments,2\n",
                    "groups,0\n",
                    "conversation-description,Body\n",
                ],
            ),
            "commentsFile": f"timestamp,datetime,comment-id,author-id,{comments_csv}",
            "votesFile": "".join(
                [
                    "timestamp,datetime,comment-id,voter-id,vote\n",
                    "1,2024-01-01,10,7,1\n",
                    "2,2024-01-02,10,8,-1\n",
                    "3,2024-01-03,10,8,1\n",
                ],
            ),
        },
    )

    assert imported.conversation_data.topic == "Test conversation"
    assert imported.comments_data[0].statement_id == 10
    assert imported.comments_data[0].txt == expected_text
    assert imported.comments_data[0].pass_count == pass_count
    assert imported.comments_data[0].participant_id == 0
    assert imported.comments_data[1].participant_id not in {0, 7, 8}
    assert imported.comments_data[1].txt == "'Second"
    assert len(imported.votes_data) == 2
    assert imported.votes_data[1].participant_id == 8
    assert imported.votes_data[1].vote == 1
