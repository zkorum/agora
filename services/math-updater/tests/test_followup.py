from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from agora_analysis_worker_shared.db import ClaimedWorkItem
from agora_analysis_worker_shared.generated_models import (
    AnalysisWorkState,
    Base,
    Conversation,
    ConversationAnalysisClose,
    ConversationLanguageSettingsSource,
    ConversationType,
    ParticipationMode,
    PolisAnalysisClose,
    PolisAnalysisCloseGeneration,
    PolisConversationConfig,
    PolisVotingPresentation,
)
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from math_updater.followup import fetch_ready_sibling_conversation_ids


@pytest.mark.parametrize("finished_closing", [False, True])
def test_completion_wakes_only_work_eligible_after_close_or_reopen(finished_closing: bool) -> None:
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    now = datetime.now(UTC)
    epoch = uuid4()
    claim = ClaimedWorkItem(
        id=1,
        conversation_id=10,
        conversation_slug_id="mapping",
        opinion_group_spec_id=5,
        data_generation=3 if finished_closing else 7,
        attempt_count=1,
        lease_token="completed",
        persisted_analysis_snapshot_id=None,
        uses_closing_inputs=finished_closing,
    )
    sibling_generation = 7 if finished_closing else 3

    def followups() -> list[int]:
        return fetch_ready_sibling_conversation_ids(engine, claims=[claim], analysis_engine_epoch=1)

    with Session(engine, expire_on_commit=False) as session:
        conversation = Conversation(
            id=10,
            slug_id="mapping",
            project_id=1,
            current_content_id=20,
            polis_config_id=1,
            language_settings_source=ConversationLanguageSettingsSource.conversation_override,
            participation_mode=ParticipationMode.account_required,
            conversation_type=ConversationType.polis,
            is_closed=True,
            vote_buffer_epoch=epoch,
            closed_finalized_at=now,
            closing_target_revision=2,
            created_at=now,
            updated_at=now,
            last_reacted_at=now,
        )
        sibling = AnalysisWorkState(
            id=2,
            conversation_id=10,
            opinion_group_spec_id=5,
            uses_closing_inputs=not finished_closing,
            last_completed_data_generation=2,
            created_at=now,
            updated_at=now,
        )
        session.add_all(
            [
                conversation,
                sibling,
                PolisConversationConfig(
                    id=1,
                    voting_presentation=PolisVotingPresentation.list,
                    analysis_data_generation=7,
                    created_at=now,
                    updated_at=now,
                ),
                ConversationAnalysisClose(
                    id=4,
                    conversation_id=10,
                    close_epoch=epoch,
                    source_revision=2,
                    minimum_closing_result_revision=3,
                    finalized_at=now,
                ),
                PolisAnalysisClose(
                    close_id=4,
                    conversation_id=10,
                    opinion_group_spec_id=5,
                    original_view_snapshot_id=6,
                ),
                PolisAnalysisCloseGeneration(conversation_id=10, close_id=4, data_generation=3),
            ]
        )
        session.commit()
        if finished_closing:
            assert followups() == []
            conversation.is_closed = False
            conversation.closed_finalized_at = None
            session.commit()
        assert followups() == [10]

        sibling.running_data_generation = sibling_generation
        sibling.lease_expires_at = now + timedelta(minutes=1)
        session.commit()
        assert followups() == []

        sibling.running_data_generation = None
        sibling.lease_expires_at = None
        sibling.non_retryable_generation = sibling_generation
        sibling.non_retryable_analysis_engine_epoch = 1
        session.commit()
        assert followups() == []

        sibling.non_retryable_generation = None
        conversation.is_closed = False
        conversation.closed_finalized_at = None
        session.commit()
        assert followups() == ([10] if finished_closing else [])

        conversation.is_closed = True
        conversation.closed_finalized_at = now
        sibling.last_completed_data_generation = sibling_generation
        session.commit()
        assert followups() == []
