# WARNING: GENERATED FROM services/shared-backend/src/schema.ts
# DO NOT MODIFY -- Re-generate with: make sync
# Service: credit-voting-worker

from __future__ import annotations

import uuid as uuid_pkg
from datetime import datetime
from enum import StrEnum
from secrets import token_urlsafe
from typing import Any

from sqlalchemy import (
    ARRAY,
    JSON,
    BigInteger,
    Boolean,
    DateTime,
    Float,
    Integer,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy import Enum as SaEnum
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


def _enum_values(enum_cls: type[StrEnum]) -> list[str]:
    return [member.value for member in enum_cls]


class AnalysisInputMode(StrEnum):
    closing = "closing"
    live = "live"


class SpokenLanguageCode(StrEnum):
    af = "af"
    ak = "ak"
    am = "am"
    ar = "ar"
    as_ = "as"
    ay = "ay"
    az = "az"
    be = "be"
    bg = "bg"
    bho = "bho"
    bm = "bm"
    bn = "bn"
    bs = "bs"
    ca = "ca"
    ceb = "ceb"
    ckb = "ckb"
    co = "co"
    cs = "cs"
    cy = "cy"
    da = "da"
    de = "de"
    doi = "doi"
    dv = "dv"
    ee = "ee"
    el = "el"
    en = "en"
    eo = "eo"
    es = "es"
    et = "et"
    eu = "eu"
    fa = "fa"
    fi = "fi"
    fil = "fil"
    fr = "fr"
    fy = "fy"
    ga = "ga"
    gd = "gd"
    gl = "gl"
    gn = "gn"
    gom = "gom"
    gu = "gu"
    ha = "ha"
    haw = "haw"
    he = "he"
    hi = "hi"
    hmn = "hmn"
    hr = "hr"
    ht = "ht"
    hu = "hu"
    hy = "hy"
    id = "id"
    ig = "ig"
    ilo = "ilo"
    is_ = "is"
    it = "it"
    ja = "ja"
    jv = "jv"
    ka = "ka"
    kk = "kk"
    km = "km"
    kn = "kn"
    ko = "ko"
    kri = "kri"
    ku = "ku"
    ky = "ky"
    la = "la"
    lb = "lb"
    lg = "lg"
    ln = "ln"
    lo = "lo"
    lt = "lt"
    lus = "lus"
    lv = "lv"
    mai = "mai"
    mg = "mg"
    mi = "mi"
    mk = "mk"
    ml = "ml"
    mn = "mn"
    mni_mtei = "mni-Mtei"
    mr = "mr"
    ms = "ms"
    mt = "mt"
    my = "my"
    nb = "nb"
    ne = "ne"
    nl = "nl"
    nn = "nn"
    no = "no"
    nso = "nso"
    ny = "ny"
    om = "om"
    or_ = "or"
    pa = "pa"
    pl = "pl"
    ps = "ps"
    pt = "pt"
    qu = "qu"
    ro = "ro"
    ru = "ru"
    rw = "rw"
    sa = "sa"
    sd = "sd"
    si = "si"
    sk = "sk"
    sl = "sl"
    sm = "sm"
    sn = "sn"
    so = "so"
    sq = "sq"
    sr = "sr"
    st = "st"
    su = "su"
    sv = "sv"
    sw = "sw"
    ta = "ta"
    te = "te"
    tg = "tg"
    th = "th"
    ti = "ti"
    tk = "tk"
    tn = "tn"
    tr = "tr"
    ts = "ts"
    tt = "tt"
    ug = "ug"
    uk = "uk"
    ur = "ur"
    uz = "uz"
    vi = "vi"
    xh = "xh"
    yi = "yi"
    yo = "yo"
    zh_hans = "zh-Hans"
    zh_hant = "zh-Hant"
    zu = "zu"


class LanguageDetectionProvider(StrEnum):
    lingua = "lingua"
    google_translate = "google_translate"


class ConversationType(StrEnum):
    gathering = "gathering"
    polis = "polis"
    prioritizing = "prioritizing"


class ConversationLanguageSettingsSource(StrEnum):
    conversation_override = "conversation_override"
    project_inherited = "project_inherited"


class ParticipationMode(StrEnum):
    account_required = "account_required"
    strong_verification = "strong_verification"
    email_verification = "email_verification"
    guest = "guest"


class EventSlug(StrEnum):
    devconnect_2025 = "devconnect-2025"


class DirectoryVisibility(StrEnum):
    listed = "listed"
    unlisted = "unlisted"


class RankingItemLifecycleStatus(StrEnum):
    active = "active"
    completed = "completed"
    in_progress = "in_progress"
    canceled = "canceled"


class SurveyQuestionType(StrEnum):
    choice = "choice"


class SurveyChoiceDisplay(StrEnum):
    auto = "auto"
    list = "list"
    dropdown = "dropdown"


class ConversationAnalysisClose(Base):
    __tablename__ = "conversation_analysis_close"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    conversation_id: Mapped[int] = mapped_column(Integer)
    close_epoch: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    source_revision: Mapped[int] = mapped_column(BigInteger)
    selected_input_mode: Mapped[AnalysisInputMode] = mapped_column(
        SaEnum(
            AnalysisInputMode,
            name="analysis_input_mode",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    requested_result_revision: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    served_input_mode: Mapped[AnalysisInputMode] = mapped_column(
        SaEnum(
            AnalysisInputMode,
            name="analysis_input_mode",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    served_result_revision: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    selection_revision: Mapped[int] = mapped_column(BigInteger, server_default="0")
    minimum_closing_result_revision: Mapped[int] = mapped_column(BigInteger, server_default="0")
    finalized_at: Mapped[datetime] = mapped_column(DateTime)


class ConversationContent(Base):
    __tablename__ = "conversation_content"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, default=uuid_pkg.uuid4)
    conversation_id: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(150))
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    body_plain_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_language_code: Mapped[SpokenLanguageCode | None] = mapped_column(
        SaEnum(
            SpokenLanguageCode,
            name="spoken_language_code",
            values_callable=_enum_values,
            native_enum=True,
        ),
        nullable=True,
    )
    source_raw_language_code: Mapped[str | None] = mapped_column(String(35), nullable=True)
    source_language_provider: Mapped[LanguageDetectionProvider | None] = mapped_column(
        SaEnum(
            LanguageDetectionProvider,
            name="language_detection_provider",
            values_callable=_enum_values,
            native_enum=True,
        ),
        nullable=True,
    )
    source_language_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class ConversationLink(Base):
    __tablename__ = "conversation_link"

    target_conversation_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    source_conversation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_type_at_publish: Mapped[ConversationType] = mapped_column(
        SaEnum(
            ConversationType,
            name="conversation_type",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    source_title_at_publish: Mapped[str] = mapped_column(Text)


class ConversationParticipant(Base):
    __tablename__ = "conversation_participant"

    id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True, default=uuid_pkg.uuid4)
    conversation_id: Mapped[int] = mapped_column(Integer)
    user_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class Conversation(Base):
    __tablename__ = "conversation"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug_id: Mapped[str] = mapped_column(String(8))
    project_id: Mapped[int] = mapped_column(Integer)
    survey_revision_offset: Mapped[int] = mapped_column(Integer, server_default="0")
    current_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    polis_config_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ranking_config_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    credit_voting_config_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    gathering_config_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    prioritization_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    dynamic_translation_enabled: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    pre_moderation_enabled_override: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    conversation_email_update_enabled_override: Mapped[bool | None] = mapped_column(
        Boolean,
        nullable=True,
    )
    conversation_email_update_override_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        nullable=True,
    )
    conversation_email_update_override_updated_by_user_id: Mapped[
        uuid_pkg.UUID | None
    ] = mapped_column(
        Uuid,
        nullable=True,
    )
    language_settings_source: Mapped[ConversationLanguageSettingsSource] = mapped_column(
        SaEnum(
            ConversationLanguageSettingsSource,
            name="conversation_language_settings_source",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    is_indexed: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    community_results_visibility: Mapped[str | None] = mapped_column(Text, nullable=True)
    participation_mode: Mapped[ParticipationMode] = mapped_column(
        SaEnum(
            ParticipationMode,
            name="participation_mode",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    participation_mode_settings_source: Mapped[str] = mapped_column(
        Text,
        server_default="conversation_override",
    )
    conversation_type: Mapped[ConversationType] = mapped_column(
        SaEnum(
            ConversationType,
            name="conversation_type",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    is_importing: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    is_closed: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    vote_buffer_epoch: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, default=uuid_pkg.uuid4)
    vote_buffer_drained: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    closing_target_revision: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    default_closed_analysis_uses_live_inputs: Mapped[bool] = mapped_column(
        Boolean,
        server_default=text("false"),
    )
    closing_analysis_uses_live_inputs: Mapped[bool] = mapped_column(
        Boolean,
        server_default=text("false"),
    )
    closed_finalized_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    is_edited: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    requires_event_ticket: Mapped[EventSlug | None] = mapped_column(
        SaEnum(EventSlug, name="event_slug", values_callable=_enum_values, native_enum=True),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
    last_reacted_at: Mapped[datetime] = mapped_column(DateTime)


class PrioritizationRankingChoice(Base):
    __tablename__ = "prioritization_ranking_choice"

    conversation_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, primary_key=True)
    option_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    label: Mapped[str] = mapped_column(String(120))
    source_set_key: Mapped[str] = mapped_column(String(64), server_default="")
    position: Mapped[int] = mapped_column(Integer)


class PrioritizationRankingConfig(Base):
    __tablename__ = "prioritization_ranking_config"

    conversation_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    default_option_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)


class PrioritizationRankingOption(Base):
    __tablename__ = "prioritization_ranking_option"

    id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True, default=uuid_pkg.uuid4)
    conversation_id: Mapped[int] = mapped_column(Integer)
    ranking_rule: Mapped[str] = mapped_column(Text)


class PrioritizationRankingSource(Base):
    __tablename__ = "prioritization_ranking_source"

    conversation_id: Mapped[int] = mapped_column(Integer)
    option_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    position: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    project_question_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    activity_question_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    semantic_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    mapping_conversation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)


class ProjectSurveyAnswer(Base):
    __tablename__ = "project_survey_answer"

    project_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    question_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    semantic_version: Mapped[int] = mapped_column(Integer)
    selected_option_ids: Mapped[list[str]] = mapped_column(
        ARRAY(Uuid(as_uuid=False)).with_variant(JSON(), "sqlite"),
    )
    option_text_values: Mapped[Any | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    write_in_version: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ProjectSurveyRevision(Base):
    __tablename__ = "project_survey_revision"

    project_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, primary_key=True)
    definition: Mapped[Any | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    source_version: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, default=uuid_pkg.uuid4)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class Project(Base):
    __tablename__ = "project"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug_id: Mapped[str] = mapped_column(String(7), default=lambda: token_urlsafe(5))
    slug: Mapped[str] = mapped_column(String(65))
    title: Mapped[str] = mapped_column(String(150))
    directory_visibility: Mapped[DirectoryVisibility] = mapped_column(
        SaEnum(
            DirectoryVisibility,
            name="directory_visibility",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    auto_provisioned_for_organization_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    current_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    dynamic_translation_enabled: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    pre_moderation_enabled: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    conversation_email_update_default_enabled: Mapped[bool] = mapped_column(
        Boolean,
        server_default=text("false"),
    )
    participation_mode: Mapped[ParticipationMode] = mapped_column(
        SaEnum(
            ParticipationMode,
            name="participation_mode",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    conversation_email_update_default_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        nullable=True,
    )
    conversation_email_update_default_updated_by_user_id: Mapped[
        uuid_pkg.UUID | None
    ] = mapped_column(
        Uuid,
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class QvAllocation(Base):
    __tablename__ = "qv_allocation"

    version_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    conversation_id: Mapped[int] = mapped_column(Integer)
    item_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    content_id: Mapped[int] = mapped_column(Integer)
    votes: Mapped[int] = mapped_column(Integer)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class QvCalculationState(Base):
    __tablename__ = "qv_calculation_state"

    conversation_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    generation: Mapped[int] = mapped_column(Integer, server_default="0")
    current_calculation_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)


class QvCalculation(Base):
    __tablename__ = "qv_calculation"

    id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True, default=uuid_pkg.uuid4)
    conversation_id: Mapped[int] = mapped_column(Integer)
    generation: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(Text, server_default="queued")
    input_snapshot_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    lease_token: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    lease_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, server_default="0")
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime)
    error_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    ready_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class CreditVotingConfig(Base):
    __tablename__ = "credit_voting_config"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    credit_budget: Mapped[int] = mapped_column(Integer, server_default="100")
    allow_opposition: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    item_count: Mapped[int] = mapped_column(Integer, server_default="0")
    statement_set_revision: Mapped[int] = mapped_column(Integer, server_default="0")
    statements_locked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class QvInputAllocation(Base):
    __tablename__ = "qv_input_allocation"

    snapshot_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    ballot_index: Mapped[int] = mapped_column(Integer, primary_key=True)
    item_slug_id: Mapped[str] = mapped_column(String(8), primary_key=True)
    votes: Mapped[int] = mapped_column(Integer)


class QvInputBallotEligibility(Base):
    __tablename__ = "qv_input_ballot_eligibility"

    snapshot_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    ballot_index: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    is_account_hidden: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))


class QvInputBallot(Base):
    __tablename__ = "qv_input_ballot"

    snapshot_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    ballot_index: Mapped[int] = mapped_column(Integer, primary_key=True)


class QvInputItem(Base):
    __tablename__ = "qv_input_item"

    snapshot_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    item_slug_id: Mapped[str] = mapped_column(String(8), primary_key=True)
    source_version: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    position: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    content: Mapped[str | None] = mapped_column(Text, nullable=True)


class QvInputSnapshot(Base):
    __tablename__ = "qv_input_snapshot"

    id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True, default=uuid_pkg.uuid4)
    calculation_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    credit_budget: Mapped[int] = mapped_column(Integer)
    credit_pricing: Mapped[str] = mapped_column(Text)
    allow_opposition: Mapped[bool] = mapped_column(Boolean)
    statement_set_revision: Mapped[int] = mapped_column(Integer)
    rule_version: Mapped[int] = mapped_column(Integer)
    algorithm_version: Mapped[int] = mapped_column(Integer)
    participant_count: Mapped[int] = mapped_column(Integer)
    survey_report: Mapped[Any | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    captured_at: Mapped[datetime] = mapped_column(DateTime)


class QvLiveStats(Base):
    __tablename__ = "qv_live_stats"

    conversation_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    participant_count: Mapped[int] = mapped_column(Integer, server_default="0")
    revision: Mapped[int] = mapped_column(BigInteger, server_default="0")
    refreshed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    retry_after: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class QvPluralBatch(Base):
    __tablename__ = "qv_plural_batch"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    conversation_id: Mapped[int] = mapped_column(Integer)
    config_revision: Mapped[int] = mapped_column(Integer)
    close_id: Mapped[int] = mapped_column(Integer)
    snapshot_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    input_mode: Mapped[AnalysisInputMode] = mapped_column(
        SaEnum(
            AnalysisInputMode,
            name="analysis_input_mode",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    status: Mapped[str] = mapped_column(Text, server_default="queued")
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime)
    attempt_count: Mapped[int] = mapped_column(Integer, server_default="0")


class QvPluralMappingInput(Base):
    __tablename__ = "qv_plural_mapping_input"

    batch_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    mapping_conversation_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    view_snapshot_id: Mapped[int] = mapped_column(Integer)
    candidate_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    checked_preference_revision: Mapped[int] = mapped_column(Integer, server_default="0")


class QvPluralResultItem(Base):
    __tablename__ = "qv_plural_result_item"

    result_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    snapshot_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    item_slug_id: Mapped[str] = mapped_column(String(8), primary_key=True)
    support_hundredths: Mapped[int] = mapped_column(BigInteger)
    opposition_hundredths: Mapped[int] = mapped_column(BigInteger)
    net_hundredths: Mapped[int] = mapped_column(BigInteger)


class QvPluralResult(Base):
    __tablename__ = "qv_plural_result"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[int] = mapped_column(Integer)
    option_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    snapshot_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    input_mode: Mapped[AnalysisInputMode] = mapped_column(
        SaEnum(
            AnalysisInputMode,
            name="analysis_input_mode",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    source_versions: Mapped[Any] = mapped_column(JSON(none_as_null=True))
    coverage: Mapped[Any] = mapped_column(JSON(none_as_null=True))


class QvResponse(Base):
    __tablename__ = "qv_response"

    id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True, default=uuid_pkg.uuid4)
    participant_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    conversation_id: Mapped[int] = mapped_column(Integer)
    revision: Mapped[int] = mapped_column(Integer, server_default="0")
    current_version_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    account_hidden_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class QvResponseVersion(Base):
    __tablename__ = "qv_response_version"

    id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True, default=uuid_pkg.uuid4)
    response_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    conversation_id: Mapped[int] = mapped_column(Integer)
    statement_set_revision: Mapped[int] = mapped_column(Integer)
    credit_budget: Mapped[int] = mapped_column(Integer, server_default="100")
    credit_pricing: Mapped[str] = mapped_column(String(16), server_default="quadratic")
    allow_opposition: Mapped[bool] = mapped_column(Boolean)
    rule_version: Mapped[int] = mapped_column(Integer, server_default="1")
    credits_spent: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class QvResultItem(Base):
    __tablename__ = "qv_result_item"

    snapshot_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    item_slug_id: Mapped[str] = mapped_column(String(8), primary_key=True)
    support_units: Mapped[int] = mapped_column(BigInteger)
    opposition_units: Mapped[int] = mapped_column(BigInteger)
    net_units: Mapped[int] = mapped_column(BigInteger)
    supporting_participant_count: Mapped[int] = mapped_column(Integer)
    opposing_participant_count: Mapped[int] = mapped_column(Integer)
    rank: Mapped[int] = mapped_column(Integer)


class QvStatsRefresh(Base):
    __tablename__ = "qv_stats_refresh"

    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True)
    conversation_id: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class RankingItemContent(Base):
    __tablename__ = "ranking_item_content"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, default=uuid_pkg.uuid4)
    ranking_item_id: Mapped[int] = mapped_column(Integer)
    conversation_content_id: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    body_plain_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    content: Mapped[str | None] = mapped_column(Text, nullable=True)
    content_plain_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    origin_kind: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_language_code: Mapped[SpokenLanguageCode | None] = mapped_column(
        SaEnum(
            SpokenLanguageCode,
            name="spoken_language_code",
            values_callable=_enum_values,
            native_enum=True,
        ),
        nullable=True,
    )
    source_raw_language_code: Mapped[str | None] = mapped_column(String(35), nullable=True)
    source_language_provider: Mapped[LanguageDetectionProvider | None] = mapped_column(
        SaEnum(
            LanguageDetectionProvider,
            name="language_detection_provider",
            values_callable=_enum_values,
            native_enum=True,
        ),
        nullable=True,
    )
    source_language_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class RankingItem(Base):
    __tablename__ = "ranking_item"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug_id: Mapped[str] = mapped_column(String(8))
    author_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    conversation_id: Mapped[int] = mapped_column(Integer)
    current_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    account_hidden_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    account_hidden_content_retained: Mapped[bool] = mapped_column(
        Boolean,
        server_default=text("false"),
    )
    is_seed: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    lifecycle_status: Mapped[RankingItemLifecycleStatus] = mapped_column(
        SaEnum(
            RankingItemLifecycleStatus,
            name="ranking_item_lifecycle_status",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    moderation: Mapped[str | None] = mapped_column(Text, nullable=True)
    position: Mapped[int] = mapped_column(Integer, server_default="0")
    snapshot_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    snapshot_ranking_score_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    snapshot_rank: Mapped[int | None] = mapped_column(Integer, nullable=True)
    snapshot_participant_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)


class RealtimeEventOutbox(Base):
    __tablename__ = "realtime_event_outbox"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_type: Mapped[str] = mapped_column(String(100))
    payload: Mapped[Any] = mapped_column(JSON(none_as_null=True))
    delivery_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class RealtimeEventOutboxTopic(Base):
    __tablename__ = "realtime_event_outbox_topic"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[int] = mapped_column(Integer)
    topic: Mapped[str] = mapped_column(String(255))


class SurveyAggregateOption(Base):
    __tablename__ = "survey_aggregate_option"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    survey_aggregate_question_id: Mapped[int] = mapped_column(Integer)
    survey_question_option_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    option_slug_id: Mapped[str | None] = mapped_column(String(8), nullable=True)
    project_option_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    option_order: Mapped[int] = mapped_column(Integer)
    option_text: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime)


class SurveyAggregateQuestion(Base):
    __tablename__ = "survey_aggregate_question"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    survey_aggregate_snapshot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    capture_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    source_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    project_question_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    activity_content_public_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    min_selections: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_selections: Mapped[int | None] = mapped_column(Integer, nullable=True)
    survey_question_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    question_slug_id: Mapped[str | None] = mapped_column(String(8), nullable=True)
    question_order: Mapped[int] = mapped_column(Integer)
    question_type: Mapped[SurveyQuestionType] = mapped_column(
        SaEnum(
            SurveyQuestionType,
            name="survey_question_type",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    question_text: Mapped[str] = mapped_column(String(500))
    is_required: Mapped[bool] = mapped_column(Boolean)
    is_public_aggregate_suppression_enabled: Mapped[bool] = mapped_column(
        Boolean,
        server_default=text("false"),
    )
    question_semantic_version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class SurveyAnswerOption(Base):
    __tablename__ = "survey_answer_option"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    survey_answer_id: Mapped[int] = mapped_column(Integer)
    survey_question_id: Mapped[int] = mapped_column(Integer)
    survey_question_option_id: Mapped[int] = mapped_column(Integer)
    write_in: Mapped[str | None] = mapped_column(String(500), nullable=True)
    write_in_version: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class SurveyAnswer(Base):
    __tablename__ = "survey_answer"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    survey_response_id: Mapped[int] = mapped_column(Integer)
    conversation_id: Mapped[int] = mapped_column(Integer)
    survey_question_id: Mapped[int] = mapped_column(Integer)
    answered_question_semantic_version: Mapped[int] = mapped_column(Integer)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)


class SurveyChoiceCaptureSource(Base):
    __tablename__ = "survey_choice_capture_source"

    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True)
    capture_id: Mapped[int] = mapped_column(BigInteger)
    project_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    project_survey_revision: Mapped[int | None] = mapped_column(Integer, nullable=True)
    survey_config_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    survey_config_revision: Mapped[int | None] = mapped_column(Integer, nullable=True)


class SurveyChoiceCapture(Base):
    __tablename__ = "survey_choice_capture"

    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True)
    conversation_id: Mapped[int] = mapped_column(Integer)
    mapping_input_snapshot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    qv_input_snapshot_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)


class SurveyChoiceSelection(Base):
    __tablename__ = "survey_choice_selection"

    capture_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    question_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    participant_index: Mapped[int] = mapped_column(Integer, primary_key=True)
    option_id: Mapped[int] = mapped_column(Integer, primary_key=True)


class SurveyConfig(Base):
    __tablename__ = "survey_config"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    conversation_id: Mapped[int] = mapped_column(Integer)
    current_revision: Mapped[int] = mapped_column(Integer, server_default="1")
    is_optional: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class SurveyQuestionContent(Base):
    __tablename__ = "survey_question_content"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, default=uuid_pkg.uuid4)
    survey_question_id: Mapped[int] = mapped_column(Integer)
    question_text: Mapped[str] = mapped_column(String(500))
    constraints: Mapped[Any] = mapped_column(JSON(none_as_null=True))
    source_language_code: Mapped[SpokenLanguageCode | None] = mapped_column(
        SaEnum(
            SpokenLanguageCode,
            name="spoken_language_code",
            values_callable=_enum_values,
            native_enum=True,
        ),
        nullable=True,
    )
    source_raw_language_code: Mapped[str | None] = mapped_column(String(35), nullable=True)
    source_language_provider: Mapped[LanguageDetectionProvider | None] = mapped_column(
        SaEnum(
            LanguageDetectionProvider,
            name="language_detection_provider",
            values_callable=_enum_values,
            native_enum=True,
        ),
        nullable=True,
    )
    source_language_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class SurveyQuestionOption(Base):
    __tablename__ = "survey_question_option"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug_id: Mapped[str] = mapped_column(String(8))
    survey_question_id: Mapped[int] = mapped_column(Integer)
    current_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    allows_text: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    display_order: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)


class SurveyQuestion(Base):
    __tablename__ = "survey_question"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug_id: Mapped[str] = mapped_column(String(8))
    survey_config_id: Mapped[int] = mapped_column(Integer)
    conversation_id: Mapped[int] = mapped_column(Integer)
    question_type: Mapped[SurveyQuestionType] = mapped_column(
        SaEnum(
            SurveyQuestionType,
            name="survey_question_type",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    choice_display: Mapped[SurveyChoiceDisplay] = mapped_column(
        SaEnum(
            SurveyChoiceDisplay,
            name="survey_choice_display",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    current_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    current_semantic_version: Mapped[int] = mapped_column(Integer, server_default="1")
    display_order: Mapped[int] = mapped_column(Integer)
    is_required: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    is_public_aggregate_suppression_enabled: Mapped[bool] = mapped_column(
        Boolean,
        server_default=text("false"),
    )
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)


class SurveyResponse(Base):
    __tablename__ = "survey_response"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    participant_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    conversation_id: Mapped[int] = mapped_column(Integer)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)


class User(Base):
    __tablename__ = "user"

    id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)
    polis_participant_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    username: Mapped[str] = mapped_column(String(20))
    is_site_moderator: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    is_site_org_admin: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    is_imported: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    is_deleted: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    contribution_revision: Mapped[int] = mapped_column(Integer, server_default="0")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    deletion_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    deletion_requested_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    purge_started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    auth_restricted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    auth_restriction_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    active_conversation_count: Mapped[int] = mapped_column(Integer, server_default="0")
    total_conversation_count: Mapped[int] = mapped_column(Integer, server_default="0")
    total_opinion_count: Mapped[int] = mapped_column(Integer, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
