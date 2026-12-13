from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING

import pytest

from content_translation_worker.generated_models import DisplayLanguageCode
from content_translation_worker.translation import (
    ContentTranslationProviderError,
    ContentTranslationResult,
    GoogleTranslationConfig,
    GoogleTranslationService,
    translate_plain_fields_for_claim_target,
    translate_text_for_claim_target,
    translate_texts,
)
from content_translation_worker.translation_model import GoogleTranslationModel

if TYPE_CHECKING:
    from collections.abc import Sequence


@dataclass(frozen=True)
class FakeTranslation:
    translated_text: str
    detected_language_code: str = "en"


@dataclass(frozen=True)
class FakeResponse:
    translations: Sequence[FakeTranslation]


@dataclass(frozen=True)
class CapturedCall:
    contents: list[str]
    source_language_code: str | None
    target_language_code: str
    model: str


@dataclass
class FakeTranslationClient:
    calls: list[CapturedCall] = field(default_factory=list)
    truncate_response: bool = False

    def translate_text(
        self,
        *,
        parent: str,
        contents: Sequence[str],
        mime_type: str,
        source_language_code: str | None,
        target_language_code: str,
        model: str,
        retry: object | None,
        timeout: float,
    ) -> FakeResponse:
        self.calls.append(
            CapturedCall(
                contents=list(contents),
                source_language_code=source_language_code,
                target_language_code=target_language_code,
                model=model,
            )
        )
        translations = [FakeTranslation(translated_text=f"translated:{text}") for text in contents]
        if self.truncate_response:
            translations = translations[:-1]
        return FakeResponse(translations=translations)


def test_translate_texts_skips_same_language() -> None:
    client = FakeTranslationClient()
    service = _service(client)

    result = translate_texts(
        service=service,
        texts=["Hello"],
        source_language_code="en-US",
        target_language_code="en",
        mime_type="text/plain",
    )

    assert result == [
        ContentTranslationResult(
            translated_text="Hello",
            source_raw_language_code="en-US",
            source_language_provider=None,
        )
    ]
    assert client.calls == []


def test_translate_texts_preserves_empty_texts_and_normalizes_target_language() -> None:
    client = FakeTranslationClient()
    service = _service(client)

    result = translate_texts(
        service=service,
        texts=["Hello", "", "World"],
        source_language_code=None,
        target_language_code="zh-Hans",
        mime_type="text/plain",
    )

    assert result == [
        ContentTranslationResult(
            translated_text="translated:Hello",
            source_raw_language_code="en",
            source_language_provider="google_translate",
        ),
        ContentTranslationResult(
            translated_text="",
            source_raw_language_code=None,
            source_language_provider=None,
        ),
        ContentTranslationResult(
            translated_text="translated:World",
            source_raw_language_code="en",
            source_language_provider="google_translate",
        ),
    ]
    assert client.calls == [
        CapturedCall(
            contents=["Hello", "World"],
            source_language_code=None,
            target_language_code="zh-CN",
            model=("projects/test-project/locations/global/models/general/translation-llm"),
        )
    ]


def test_translate_texts_passes_known_source_language_to_google() -> None:
    client = FakeTranslationClient()
    service = _service(client)

    result = translate_texts(
        service=service,
        texts=["Guten Tag"],
        source_language_code="de",
        target_language_code="fr",
        mime_type="text/plain",
    )

    assert result == [
        ContentTranslationResult(
            translated_text="translated:Guten Tag",
            source_raw_language_code="en",
            source_language_provider="google_translate",
        )
    ]
    assert client.calls == [
        CapturedCall(
            contents=["Guten Tag"],
            source_language_code="de",
            target_language_code="fr",
            model=("projects/test-project/locations/global/models/general/translation-llm"),
        )
    ]


def test_translate_texts_uses_opencc_for_chinese_script_conversion() -> None:
    client = FakeTranslationClient()
    service = _service(client)

    result = translate_texts(
        service=service,
        texts=["汉字"],
        source_language_code="zh-Hans",
        target_language_code="zh-Hant",
        mime_type="text/plain",
    )

    assert result == [
        ContentTranslationResult(
            translated_text="漢字",
            source_raw_language_code="zh-Hans",
            source_language_provider=None,
        )
    ]
    assert client.calls == []


def test_translate_text_for_claim_target_stores_both_chinese_scripts() -> None:
    client = FakeTranslationClient()
    service = _service(client)

    result = translate_text_for_claim_target(
        translation_service=service,
        text_value="Hello",
        source_language_code="en",
        target_language_code=DisplayLanguageCode.zh_hans,
        mime_type="text/plain",
    )

    assert [item.display_language_code.value for item in result] == [
        "zh-Hant",
        "zh-Hans",
    ]
    assert [item.result.translated_text for item in result] == [
        "translated:Hello",
        "translated:Hello",
    ]
    assert client.calls == [
        CapturedCall(
            contents=["Hello"],
            source_language_code="en",
            target_language_code="zh-TW",
            model=("projects/test-project/locations/global/models/general/translation-llm"),
        )
    ]


def test_plain_fields_batch_by_hint_and_restore_both_scripts_in_source_order() -> None:
    client = FakeTranslationClient()
    fields = translate_plain_fields_for_claim_target(
        translation_service=_service(client),
        fields=[("Question", "en"), ("汉字", "zh-CN"), ("Oui", None), ("No", "en")],
        target_language_code=DisplayLanguageCode.zh_hans,
        check_active=lambda: None,
    )

    assert [(call.contents, call.source_language_code) for call in client.calls] == [
        (["Question", "No"], "en"),
        (["Oui"], None),
    ]
    assert all(call.target_language_code == "zh-TW" for call in client.calls)
    assert [field[DisplayLanguageCode.zh_hant].translated_text for field in fields] == [
        "translated:Question",
        "漢字",
        "translated:Oui",
        "translated:No",
    ]
    assert fields[1][DisplayLanguageCode.zh_hans] == ContentTranslationResult("汉字", "zh-CN", None)


def test_plain_fields_stop_on_lease_loss_between_provider_chunks() -> None:
    client = FakeTranslationClient()

    def check_active() -> None:
        if client.calls:
            raise RuntimeError("lease lost")

    with pytest.raises(RuntimeError, match="lease lost"):
        translate_plain_fields_for_claim_target(
            translation_service=_service(client),
            fields=[("a" * 15_000, None), ("b" * 15_000, None)],
            target_language_code=DisplayLanguageCode.fr,
            check_active=check_active,
        )
    assert [call.contents for call in client.calls] == [["a" * 15_000]]


def test_large_document_preserves_all_text_blocks_spaces_and_literal_markup() -> None:
    client = FakeTranslationClient()
    # Keep both an indivisible long token and an escaped tag at a formatting boundary.
    document = f"<div><strong>{'市' * 31000}</strong> &amp; &lt;proposal&gt; </div><p>End</p>"
    results = translate_text_for_claim_target(
        translation_service=_service(client),
        text_value=document,
        source_language_code=None,
        target_language_code=DisplayLanguageCode.fr,
        mime_type="text/html",
    )
    assert len(client.calls) > 1
    assert all(sum(map(len, call.contents)) <= 25_000 for call in client.calls)
    assert results[0].result.translated_text.replace("translated:", "") == document
    assert results[0].result.source_raw_language_code == "en"


def test_large_document_stops_between_requests_if_lease_check_fails() -> None:
    client = FakeTranslationClient()

    def check_active() -> None:
        if client.calls:
            raise RuntimeError("lease lost")

    with pytest.raises(RuntimeError, match="lease lost"):
        translate_text_for_claim_target(
            translation_service=_service(client),
            text_value=f"<p>{'a' * 50_000}</p>",
            source_language_code=None,
            target_language_code=DisplayLanguageCode.fr,
            mime_type="text/html",
            check_active=check_active,
        )
    assert len(client.calls) == 1


def test_translate_texts_uses_configured_google_model() -> None:
    client = FakeTranslationClient()
    service = _service(client, model=GoogleTranslationModel.NMT)

    translate_texts(
        service=service,
        texts=["Hello"],
        source_language_code=None,
        target_language_code="fr",
        mime_type="text/plain",
    )

    assert client.calls[0].model == "projects/test-project/locations/global/models/general/nmt"


def test_translate_texts_rejects_response_length_mismatch() -> None:
    client = FakeTranslationClient(truncate_response=True)
    service = _service(client)

    with pytest.raises(ContentTranslationProviderError):
        translate_texts(
            service=service,
            texts=["Hello"],
            source_language_code=None,
            target_language_code="fr",
            mime_type="text/plain",
        )


def _service(
    client: FakeTranslationClient,
    model: GoogleTranslationModel = GoogleTranslationModel.TRANSLATION_LLM,
) -> GoogleTranslationService:
    return GoogleTranslationService(
        client=client,
        config=GoogleTranslationConfig(
            project_id="test-project",
            location="global",
            endpoint="translate.example.test",
            model=model,
            request_timeout_seconds=1.0,
        ),
    )
