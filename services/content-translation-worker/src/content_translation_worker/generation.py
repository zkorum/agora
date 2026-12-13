from __future__ import annotations

from typing import TYPE_CHECKING

from content_translation_worker.models import (
    ConversationSource,
    ConversationTranslationBundle,
    GatheringAnswerTranslation,
    GatheringFieldSource,
    GatheringFieldTranslationBundle,
    GatheringResponseSource,
    GatheringResponseTranslation,
    GatheringResponseTranslationBundle,
    OpinionSource,
    OpinionTranslationBundle,
    ProjectSource,
    ProjectSurveyOption,
    ProjectSurveyQuestionSource,
    ProjectSurveyTranslation,
    ProjectSurveyTranslationBundle,
    ProjectTranslation,
    ProjectTranslationBundle,
    RankingItemSource,
    RankingItemTranslationBundle,
    SurveyOptionTranslation,
    SurveyTranslation,
    SurveyTranslationBundle,
    TitleBodyTranslation,
)
from content_translation_worker.source_language import choose_user_content_translation_source
from content_translation_worker.translation import (
    LocalizedTranslationResult,
    translate_plain_fields_for_claim_target,
    translate_text_for_claim_target,
)
from content_translation_worker.work_policy import translation_target_languages

if TYPE_CHECKING:
    from collections.abc import Callable

    from content_translation_worker.generated_models import DisplayLanguageCode
    from content_translation_worker.models import PreparedContentTranslation, TranslationBundle
    from content_translation_worker.translation import (
        ContentTranslationResult,
        ContentTranslationService,
    )


def generate_translation_bundle(
    *,
    prepared: PreparedContentTranslation,
    translation_service: ContentTranslationService,
    check_active: Callable[[], None],
) -> TranslationBundle:
    """Generate a complete revision-bound bundle without a database session or connection."""
    source = prepared.source
    target = prepared.claim.display_language_code
    languages = translation_target_languages(target)

    def plain_fields(
        fields: list[tuple[str, str | None]],
    ) -> list[dict[DisplayLanguageCode, ContentTranslationResult]]:
        return translate_plain_fields_for_claim_target(
            translation_service=translation_service,
            fields=fields,
            target_language_code=target,
            check_active=check_active,
        )

    def translate_body(
        source: ConversationSource | ProjectSource,
    ) -> dict[DisplayLanguageCode, ContentTranslationResult | None]:
        if source.body is None:
            return dict.fromkeys(languages)
        check_active()
        results = translate_text_for_claim_target(
            translation_service=translation_service,
            text_value=source.body,
            source_language_code=source.source_language_code,
            target_language_code=target,
            mime_type="text/html",
            check_active=check_active,
        )
        check_active()
        return {result.display_language_code: result.result for result in results}

    if isinstance(source, GatheringFieldSource):
        (labels,) = plain_fields([(source.text, None)])
        return GatheringFieldTranslationBundle(
            source=source,
            translations=tuple(
                LocalizedTranslationResult(display_language_code=language, result=labels[language])
                for language in languages
            ),
        )

    if isinstance(source, GatheringResponseSource):
        # Each answer may use a different language. Preserve blank optional fields exactly.
        translated_answers = plain_fields([(answer.value, None) for answer in source.answers])
        return GatheringResponseTranslationBundle(
            source=source,
            translations=tuple(
                GatheringResponseTranslation(
                    language=language,
                    answers=tuple(
                        GatheringAnswerTranslation(
                            field_id=answer.field_id, result=results[language]
                        )
                        for answer, results in zip(source.answers, translated_answers, strict=True)
                    ),
                )
                for language in languages
            ),
        )

    if isinstance(source, (OpinionSource, RankingItemSource)):
        decision = choose_user_content_translation_source(
            source_language_code=source.source_language_code,
            source_language_provider=source.source_language_provider,
            source_language_confidence=source.source_language_confidence,
        )
        check_active()
        results = translate_text_for_claim_target(
            translation_service=translation_service,
            text_value=source.content,
            source_language_code=decision.source_language_code_for_translation,
            target_language_code=target,
            mime_type="text/html",
            check_active=check_active,
        )
        check_active()
        if isinstance(source, OpinionSource):
            return OpinionTranslationBundle(
                source=source, translations=tuple(results), source_decision=decision
            )
        return RankingItemTranslationBundle(
            source=source, translations=tuple(results), source_decision=decision
        )

    if isinstance(source, ConversationSource):
        (titles,) = plain_fields([(source.title, source.source_language_code)])
        bodies = translate_body(source)
        return ConversationTranslationBundle(
            source=source,
            translations=tuple(
                TitleBodyTranslation(
                    language=language, title=titles[language], body=bodies[language]
                )
                for language in languages
            ),
        )

    if isinstance(source, ProjectSource):
        fields = [(source.title, source.source_language_code)]
        if source.subtitle is not None:
            fields.append((source.subtitle, source.source_language_code))
        titles, *subtitles = plain_fields(fields)
        bodies = translate_body(source)
        return ProjectTranslationBundle(
            source=source,
            translations=tuple(
                ProjectTranslation(
                    language=language,
                    title=titles[language],
                    subtitle=subtitles[0][language] if subtitles else None,
                    body=bodies[language],
                )
                for language in languages
            ),
        )

    if isinstance(source, ProjectSurveyQuestionSource):
        prompts, *labels = plain_fields(
            [(source.prompt, None), *((option.label, None) for option in source.options)]
        )
        return ProjectSurveyTranslationBundle(
            source=source,
            translations=tuple(
                ProjectSurveyTranslation(
                    language=language,
                    prompt=prompts[language].translated_text,
                    options=tuple(
                        ProjectSurveyOption(id=option.id, label=results[language].translated_text)
                        for option, results in zip(source.options, labels, strict=True)
                    ),
                )
                for language in languages
            ),
        )

    questions, *options = plain_fields(
        [
            (source.question_text, source.source_language_code),
            *((option.option_text, option.source_language_code) for option in source.options),
        ]
    )
    return SurveyTranslationBundle(
        source=source,
        translations=tuple(
            SurveyTranslation(
                language=language,
                question=questions[language],
                options=tuple(
                    SurveyOptionTranslation(source=option, result=results[language])
                    for option, results in zip(source.options, options, strict=True)
                ),
            )
            for language in languages
        ),
    )
