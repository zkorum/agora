from __future__ import annotations

import re
from typing import Annotated, Literal

from pydantic import (
    AliasChoices,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    HttpUrl,
    field_validator,
)

from import_worker.generated_shared_types import MAX_LENGTH_CONVERSATION_TITLE


class PolisConversationData(BaseModel):
    model_config = ConfigDict(extra="allow")

    topic: str
    description: str
    ownername: str | None = None
    created: int | float | None = None
    participant_count: int | None = None
    link_url: str | None = None
    conversation_id: str | int | None = None


class PolisComment(BaseModel):
    model_config = ConfigDict(extra="allow")

    statement_id: int
    participant_id: int
    txt: str
    moderated: int | None = None
    active: bool | None = None
    agree_count: int | None = None
    disagree_count: int | None = None
    pass_count: int | None = None
    created: str | None = None
    datetime: str | None = None
    is_seed: bool | None = None


class PolisVoteRecord(BaseModel):
    model_config = ConfigDict(extra="allow")

    participant_id: int
    statement_id: int
    vote: int
    conversation_id: str | int | None = None
    datetime: str | None = None
    modified: int | float | None = None
    weight_x_32767: int | None = None

    @field_validator("vote")
    @classmethod
    def validate_vote(cls, value: int) -> int:
        if value not in {-1, 0, 1}:
            msg = "vote must be -1, 0, or 1"
            raise ValueError(msg)
        return value


class ImportPolisResults(BaseModel):
    model_config = ConfigDict(extra="forbid")

    report_id: str | None
    conversation_id: str | int | None
    conversation_data: PolisConversationData
    comments_data: list[PolisComment]
    votes_data: list[PolisVoteRecord]


def _decimal_integer(value: object) -> int:
    if not isinstance(value, str) or not re.fullmatch(r"[+-]?[0-9]+(?:\.0+)?", value.strip()):
        raise ValueError("Expected a decimal integer")
    return int(value.partition(".")[0])


# The API reads these same cells as JavaScript safe integers.
CsvInteger = Annotated[int, Field(ge=-(2**53 - 1), le=2**53 - 1), BeforeValidator(_decimal_integer)]
CsvCount = Annotated[CsvInteger, Field(ge=0)]
CsvVote = Annotated[Literal[-1, 0, 1], BeforeValidator(_decimal_integer)]


class SummaryCsvRow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    topic: str = Field(min_length=1, max_length=MAX_LENGTH_CONVERSATION_TITLE)
    url: HttpUrl | Literal[""] | None = None
    views: CsvCount | None = None
    voters: CsvCount
    voters_in_conv: CsvCount = Field(alias="voters-in-conv")
    commenters: CsvCount
    comments: CsvCount
    groups: CsvCount
    conversation_description: str | Literal[""] | None = Field(
        default=None,
        alias="conversation-description",
    )


class CommentCsvRow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timestamp: CsvInteger
    datetime: str
    comment_id: CsvInteger = Field(alias="comment-id")
    author_id: CsvInteger | Literal[""] = Field(alias="author-id")
    # Display attribution only; imported users are keyed by numeric participant IDs.
    author_name: str | None = Field(default=None, alias="author-name")
    agrees: CsvCount
    disagrees: CsvCount
    passes: CsvCount | None = None
    votes: CsvCount | None = None
    moderated: CsvVote
    importance: CsvCount | None = None
    comment_body: str = Field(validation_alias=AliasChoices("comment-body", "comment_text"))

    @field_validator("author_id", mode="before")
    @classmethod
    def trim_author_id(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class VoteCsvRow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timestamp: CsvInteger
    datetime: str
    comment_id: CsvInteger = Field(alias="comment-id")
    voter_id: CsvInteger = Field(alias="voter-id")
    vote: CsvVote
    important: Annotated[Literal[0, 1], BeforeValidator(_decimal_integer)] | None = None
