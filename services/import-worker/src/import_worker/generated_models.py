# WARNING: GENERATED FROM services/shared-backend/src/schema.ts
# DO NOT MODIFY -- Re-generate with: make sync
# Service: import-worker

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


class AnalysisWorkErrorKindEnum(StrEnum):
    red_dwarf_exception = "red_dwarf_exception"
    red_dwarf_contract_violation = "red_dwarf_contract_violation"
    database_error = "database_error"
    valkey_error = "valkey_error"
    transaction_error = "transaction_error"
    unknown_error = "unknown_error"


class ContentTranslationSourceKind(StrEnum):
    conversation = "conversation"
    opinion = "opinion"
    survey_question = "survey_question"
    project = "project"
    ranking_item = "ranking_item"
    gathering_field = "gathering_field"
    gathering_response = "gathering_response"


class DisplayLanguageCode(StrEnum):
    en = "en"
    es = "es"
    fr = "fr"
    zh_hant = "zh-Hant"
    zh_hans = "zh-Hans"
    ja = "ja"
    ar = "ar"
    fa = "fa"
    he = "he"
    ky = "ky"
    ru = "ru"
    de = "de"
    hi = "hi"


class ContentTranslationWorkStatus(StrEnum):
    pending = "pending"
    running = "running"
    completed = "completed"
    failed = "failed"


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


class ImportMethod(StrEnum):
    url = "url"
    csv = "csv"


class ImportStatusEnum(StrEnum):
    processing = "processing"
    completed = "completed"
    failed = "failed"


class ImportFailureReasonEnum(StrEnum):
    processing_error = "processing_error"
    timeout = "timeout"
    server_restart = "server_restart"
    invalid_data_format = "invalid_data_format"


class ConversationLanguageSettingsSource(StrEnum):
    conversation_override = "conversation_override"
    project_inherited = "project_inherited"


class ParticipationMode(StrEnum):
    account_required = "account_required"
    strong_verification = "strong_verification"
    email_verification = "email_verification"
    guest = "guest"


class ConversationType(StrEnum):
    gathering = "gathering"
    polis = "polis"
    prioritizing = "prioritizing"


class EventSlug(StrEnum):
    devconnect_2025 = "devconnect-2025"


class ConversationViewSnapshotReasonEnum(StrEnum):
    analysis_completed = "analysis_completed"
    survey_refreshed = "survey_refreshed"
    conversation_content_updated = "conversation_content_updated"
    conversation_lifecycle_updated = "conversation_lifecycle_updated"


class NotificationTypeEnum(StrEnum):
    opinion_vote = "opinion_vote"
    new_opinion = "new_opinion"
    export_started = "export_started"
    export_completed = "export_completed"
    export_failed = "export_failed"
    export_cancelled = "export_cancelled"
    import_started = "import_started"
    import_completed = "import_completed"
    import_failed = "import_failed"
    security_add_email = "security_add_email"
    contribution_decision = "contribution_decision"
    participant_moderation = "participant_moderation"
    follow_up_published = "follow_up_published"


class OpinionGroupReducerEnum(StrEnum):
    pca = "pca"


class OpinionGroupClustererEnum(StrEnum):
    kmeans = "kmeans"


class OpinionGroupSelectionPolicyEnum(StrEnum):
    silhouette_size_balance = "silhouette_size_balance"


class OpinionModerationAction(StrEnum):
    move = "move"
    hide = "hide"


class ModerationReasonEnum(StrEnum):
    misleading = "misleading"
    antisocial = "antisocial"
    illegal = "illegal"
    doxing = "doxing"
    sexual = "sexual"
    spam = "spam"
    off_topic = "off_topic"
    other = "other"


class OrganizationMembershipAllProjectCapabilityEnum(StrEnum):
    project_update = "project_update"
    project_delete = "project_delete"
    project_manage_owner_organizations = "project_manage_owner_organizations"
    conversation_create = "conversation_create"
    conversation_edit = "conversation_edit"
    conversation_delete = "conversation_delete"
    conversation_view_private_results = "conversation_view_private_results"
    conversation_export_owner_data = "conversation_export_owner_data"
    conversation_moderate = "conversation_moderate"
    conversation_manage_integrations = "conversation_manage_integrations"
    conversation_email_update = "conversation_email_update"


class OrganizationRole(StrEnum):
    admin = "admin"
    manager = "manager"
    moderator = "moderator"


class DirectoryVisibility(StrEnum):
    listed = "listed"
    unlisted = "unlisted"


class PolisVotingPresentation(StrEnum):
    list = "list"
    one_at_a_time = "one_at_a_time"


class ProjectBannerGradient(StrEnum):
    sky = "sky"
    mint = "mint"
    lilac = "lilac"
    peach = "peach"
    rose = "rose"
    sunshine = "sunshine"


class VoteEnumAll(StrEnum):
    agree = "agree"
    disagree = "disagree"
    pass_ = "pass"


class AnalysisWorkState(Base):
    __tablename__ = "analysis_work_state"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    conversation_id: Mapped[int] = mapped_column(Integer)
    opinion_group_spec_id: Mapped[int] = mapped_column(Integer)
    uses_closing_inputs: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    last_completed_data_generation: Mapped[int] = mapped_column(Integer, server_default="0")
    running_data_generation: Mapped[int | None] = mapped_column(Integer, nullable=True)
    persisted_analysis_snapshot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    dirty_since: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    attempt_generation: Mapped[int | None] = mapped_column(Integer, nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, server_default="0")
    non_retryable_generation: Mapped[int | None] = mapped_column(Integer, nullable=True)
    non_retryable_analysis_engine_epoch: Mapped[int | None] = mapped_column(Integer, nullable=True)
    lease_owner: Mapped[str | None] = mapped_column(String(100), nullable=True)
    lease_token: Mapped[str | None] = mapped_column(String(100), nullable=True)
    lease_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_error_kind: Mapped[AnalysisWorkErrorKindEnum | None] = mapped_column(
        SaEnum(
            AnalysisWorkErrorKindEnum,
            name="analysis_work_error_kind_enum",
            values_callable=_enum_values,
            native_enum=True,
        ),
        nullable=True,
    )
    last_error_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    last_error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_error_stack_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)


class ContentTranslationWork(Base):
    __tablename__ = "content_translation_work"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    conversation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_kind: Mapped[ContentTranslationSourceKind] = mapped_column(
        SaEnum(
            ContentTranslationSourceKind,
            name="content_translation_source_kind",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    project_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    conversation_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    opinion_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    survey_question_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    survey_question_option_content_ids: Mapped[list[int] | None] = mapped_column(
        ARRAY(Integer).with_variant(JSON(), "sqlite"),
        nullable=True,
    )
    ranking_item_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    gathering_field_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    gathering_response_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    display_language_code: Mapped[DisplayLanguageCode] = mapped_column(
        SaEnum(
            DisplayLanguageCode,
            name="display_language_code",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    status: Mapped[ContentTranslationWorkStatus] = mapped_column(
        SaEnum(
            ContentTranslationWorkStatus,
            name="content_translation_work_status",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    priority_rank: Mapped[int] = mapped_column(Integer, server_default="2")
    attempt_count: Mapped[int] = mapped_column(Integer, server_default="0")
    lease_owner: Mapped[str | None] = mapped_column(String(100), nullable=True)
    lease_token: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    lease_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_error_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    last_error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    requested_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    failed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)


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


class ConversationImportSource(Base):
    __tablename__ = "conversation_import_source"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    conversation_id: Mapped[int] = mapped_column(Integer)
    import_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    import_conversation_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    import_export_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    import_created_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    import_author: Mapped[str | None] = mapped_column(Text, nullable=True)
    import_method: Mapped[ImportMethod | None] = mapped_column(
        SaEnum(ImportMethod, name="import_method", values_callable=_enum_values, native_enum=True),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)


class ConversationImport(Base):
    __tablename__ = "conversation_import"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug_id: Mapped[str] = mapped_column(String(8))
    conversation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    user_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    requester_purged_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    status: Mapped[ImportStatusEnum] = mapped_column(
        SaEnum(
            ImportStatusEnum,
            name="import_status_enum",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    failure_reason: Mapped[ImportFailureReasonEnum | None] = mapped_column(
        SaEnum(
            ImportFailureReasonEnum,
            name="import_failure_reason_enum",
            values_callable=_enum_values,
            native_enum=True,
        ),
        nullable=True,
    )
    csv_file_metadata: Mapped[Any | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)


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
    share_when_closed: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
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


class ConversationTranslationTargetLanguage(Base):
    __tablename__ = "conversation_translation_target_language"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    conversation_id: Mapped[int] = mapped_column(Integer)
    language_code: Mapped[DisplayLanguageCode] = mapped_column(
        SaEnum(
            DisplayLanguageCode,
            name="display_language_code",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    created_at: Mapped[datetime] = mapped_column(DateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ConversationViewSnapshot(Base):
    __tablename__ = "conversation_view_snapshot"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    conversation_id: Mapped[int] = mapped_column(Integer)
    opinion_group_spec_id: Mapped[int] = mapped_column(Integer)
    analysis_snapshot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    close_replacement_generation: Mapped[int | None] = mapped_column(Integer, nullable=True)
    export_revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    export_activity_metadata: Mapped[Any | None] = mapped_column(
        JSON(none_as_null=True),
        nullable=True,
    )
    survey_aggregate_snapshot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    conversation_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    view_reason: Mapped[ConversationViewSnapshotReasonEnum] = mapped_column(
        SaEnum(
            ConversationViewSnapshotReasonEnum,
            name="conversation_view_snapshot_reason_enum",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    preferred_opinion_group_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_closed: Mapped[bool] = mapped_column(Boolean)
    opinion_count: Mapped[int] = mapped_column(Integer)
    vote_count: Mapped[int] = mapped_column(Integer)
    participant_count: Mapped[int] = mapped_column(Integer)
    total_opinion_count: Mapped[int] = mapped_column(Integer)
    total_vote_count: Mapped[int] = mapped_column(Integer)
    total_participant_count: Mapped[int] = mapped_column(Integer)
    moderated_opinion_count: Mapped[int] = mapped_column(Integer)
    hidden_opinion_count: Mapped[int] = mapped_column(Integer)
    activated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class NotificationImport(Base):
    __tablename__ = "notification_import"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    notification_id: Mapped[int] = mapped_column(Integer)
    import_id: Mapped[int] = mapped_column(Integer)
    conversation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class Notification(Base):
    __tablename__ = "notification"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug_id: Mapped[str] = mapped_column(String(8))
    user_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    is_read: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    notification_type: Mapped[NotificationTypeEnum] = mapped_column(
        SaEnum(
            NotificationTypeEnum,
            name="notification_type_enum",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    follow_up_conversation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    security_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class OpinionContent(Base):
    __tablename__ = "opinion_content"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, default=uuid_pkg.uuid4)
    opinion_id: Mapped[int] = mapped_column(Integer)
    conversation_content_id: Mapped[int] = mapped_column(Integer)
    content: Mapped[str] = mapped_column(Text)
    is_edited: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    edited_by_user_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    content_plain_text: Mapped[str | None] = mapped_column(Text, nullable=True)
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


class OpinionGroupSpec(Base):
    __tablename__ = "opinion_group_spec"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    analysis_spec_id: Mapped[int] = mapped_column(Integer)
    key: Mapped[str] = mapped_column(String(100))
    version: Mapped[int] = mapped_column(Integer)
    reducer: Mapped[OpinionGroupReducerEnum] = mapped_column(
        SaEnum(
            OpinionGroupReducerEnum,
            name="opinion_group_reducer_enum",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    clusterer: Mapped[OpinionGroupClustererEnum] = mapped_column(
        SaEnum(
            OpinionGroupClustererEnum,
            name="opinion_group_clusterer_enum",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    selection_policy: Mapped[OpinionGroupSelectionPolicyEnum] = mapped_column(
        SaEnum(
            OpinionGroupSelectionPolicyEnum,
            name="opinion_group_selection_policy_enum",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    min_clusterable_participants: Mapped[int] = mapped_column(Integer)
    min_votes_per_participant: Mapped[int] = mapped_column(Integer)
    max_group_count: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class OpinionModeration(Base):
    __tablename__ = "opinion_moderation"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    opinion_id: Mapped[int] = mapped_column(Integer)
    author_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    site_decision: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    moderation_action: Mapped[OpinionModerationAction] = mapped_column(
        SaEnum(
            OpinionModerationAction,
            name="opinion_moderation_action",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    moderation_reason: Mapped[ModerationReasonEnum] = mapped_column(
        SaEnum(
            ModerationReasonEnum,
            name="moderation_reason_enum",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    moderation_explanation: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Opinion(Base):
    __tablename__ = "opinion"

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
    num_agrees: Mapped[int] = mapped_column(Integer, server_default="0")
    num_disagrees: Mapped[int] = mapped_column(Integer, server_default="0")
    num_passes: Mapped[int] = mapped_column(Integer, server_default="0")
    vote_notification_voter_high_water_mark: Mapped[int] = mapped_column(
        Integer,
        server_default="0",
    )
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
    last_reacted_at: Mapped[datetime] = mapped_column(DateTime)


class OrganizationMembershipAllProjectCapability(Base):
    __tablename__ = "organization_membership_all_project_capability"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    organization_membership_id: Mapped[int] = mapped_column(Integer)
    capability: Mapped[OrganizationMembershipAllProjectCapabilityEnum] = mapped_column(
        SaEnum(
            OrganizationMembershipAllProjectCapabilityEnum,
            name="organization_membership_all_project_capability_enum",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    granted_by_user_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    revoked_by_user_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class OrganizationMembership(Base):
    __tablename__ = "organization_membership"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug_id: Mapped[str] = mapped_column(String(22), default=lambda: token_urlsafe(16))
    user_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    organization_id: Mapped[int] = mapped_column(Integer)
    role: Mapped[OrganizationRole] = mapped_column(
        SaEnum(
            OrganizationRole,
            name="organization_role",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Organization(Base):
    __tablename__ = "organization"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug_id: Mapped[str] = mapped_column(String(22), default=lambda: token_urlsafe(16))
    slug: Mapped[str] = mapped_column(String(65))
    display_name: Mapped[str] = mapped_column(String(65))
    default_language_code: Mapped[DisplayLanguageCode] = mapped_column(
        SaEnum(
            DisplayLanguageCode,
            name="display_language_code",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    directory_visibility: Mapped[DirectoryVisibility] = mapped_column(
        SaEnum(
            DirectoryVisibility,
            name="directory_visibility",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    auto_provisioned_for_user_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    auto_provisioned_user_purged: Mapped[bool] = mapped_column(
        Boolean,
        server_default=text("false"),
    )
    image_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_full_image_path: Mapped[bool] = mapped_column(Boolean)
    logo_media_asset_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cover_media_asset_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    website_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    description: Mapped[str | None] = mapped_column(String(280), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class PolisConversationConfig(Base):
    __tablename__ = "polis_conversation_config"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    voting_presentation: Mapped[PolisVotingPresentation] = mapped_column(
        SaEnum(
            PolisVotingPresentation,
            name="polis_voting_presentation",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    ai_labeling_enabled: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    allow_participant_statements: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    analysis_data_generation: Mapped[int] = mapped_column(Integer, server_default="0")
    analysis_invalidation_generation: Mapped[int | None] = mapped_column(Integer, nullable=True)
    preferred_opinion_group_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    facilitator_preference_revision: Mapped[int] = mapped_column(Integer, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)


class ProjectContent(Base):
    __tablename__ = "project_content"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, default=uuid_pkg.uuid4)
    project_id: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(150))
    subtitle: Mapped[str | None] = mapped_column(String(150), nullable=True)
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    body_plain_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    banner_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    banner_gradient: Mapped[ProjectBannerGradient | None] = mapped_column(
        SaEnum(
            ProjectBannerGradient,
            name="project_banner_gradient",
            values_callable=_enum_values,
            native_enum=True,
        ),
        nullable=True,
    )
    banner_media_asset_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    banner_is_full_path: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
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
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ProjectOrganizationOwnership(Base):
    __tablename__ = "project_organization_ownership"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(Integer)
    organization_id: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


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
    legacy_vue_default_for_organization_id: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
    )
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


class ProjectTranslationTargetLanguage(Base):
    __tablename__ = "project_translation_target_language"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(Integer)
    language_code: Mapped[DisplayLanguageCode] = mapped_column(
        SaEnum(
            DisplayLanguageCode,
            name="display_language_code",
            values_callable=_enum_values,
            native_enum=True,
        ),
    )
    created_at: Mapped[datetime] = mapped_column(DateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class CreditVotingConfig(Base):
    __tablename__ = "credit_voting_config"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    credit_budget: Mapped[int] = mapped_column(Integer, server_default="100")
    allow_opposition: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    item_count: Mapped[int] = mapped_column(Integer, server_default="0")
    statement_set_revision: Mapped[int] = mapped_column(Integer, server_default="0")
    statements_locked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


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


class VoteContent(Base):
    __tablename__ = "vote_content"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    vote_id: Mapped[int] = mapped_column(Integer)
    opinion_content_id: Mapped[int] = mapped_column(Integer)
    vote: Mapped[VoteEnumAll] = mapped_column(
        SaEnum(VoteEnumAll, name="vote_enum_all", values_callable=_enum_values, native_enum=True),
    )
    created_at: Mapped[datetime] = mapped_column(DateTime)


class Vote(Base):
    __tablename__ = "vote"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    author_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid)
    participant_id: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    opinion_id: Mapped[int] = mapped_column(Integer)
    polis_vote_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    buffer_epoch: Mapped[uuid_pkg.UUID | None] = mapped_column(Uuid, nullable=True)
    buffer_sequence: Mapped[int] = mapped_column(BigInteger, server_default="0")
    current_content_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    retired_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
