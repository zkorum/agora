from import_worker.generated_models import DisplayLanguageCode
from import_worker.importer import import_translation_target_language_codes


def test_import_translation_targets_include_project_language() -> None:
    language_codes = import_translation_target_language_codes(
        project_source_language_code="en",
        manual_language_codes=[DisplayLanguageCode.ky, DisplayLanguageCode.ru],
    )

    assert language_codes == [
        DisplayLanguageCode.en,
        DisplayLanguageCode.ky,
        DisplayLanguageCode.ru,
    ]


def test_import_translation_targets_fall_back_for_unsupported_project_language() -> None:
    language_codes = import_translation_target_language_codes(
        project_source_language_code="und",
        manual_language_codes=[DisplayLanguageCode.fr, DisplayLanguageCode.es],
    )

    assert language_codes == [
        DisplayLanguageCode.en,
        DisplayLanguageCode.fr,
        DisplayLanguageCode.es,
    ]


def test_import_translation_targets_deduplicate_and_cap_effective_targets() -> None:
    language_codes = import_translation_target_language_codes(
        project_source_language_code="en",
        manual_language_codes=[
            DisplayLanguageCode.en,
            DisplayLanguageCode.fr,
            DisplayLanguageCode.ky,
        ],
    )

    assert language_codes == [
        DisplayLanguageCode.en,
        DisplayLanguageCode.fr,
    ]
