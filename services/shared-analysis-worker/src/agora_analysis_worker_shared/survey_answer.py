from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, Literal

if TYPE_CHECKING:
    from collections.abc import Sequence

type AnswerState = Literal["needs_update", "skipped", "answered"]


@dataclass(frozen=True)
class SurveyQuestionRules:
    version: int
    required: bool
    option_ids: frozenset[str]
    minimum: int
    maximum: int | None

    def evaluate(self, *, version: int, choices: Sequence[str]) -> AnswerState:
        if version != self.version:
            return "needs_update"
        if not choices and not self.required:
            return "skipped"
        if (
            self.minimum < 1
            or len(choices) < self.minimum
            or (self.maximum is not None and len(choices) > self.maximum)
            or len(set(choices)) != len(choices)
            or not self.option_ids.issuperset(choices)
        ):
            return "needs_update"
        return "answered"
