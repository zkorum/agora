from pathlib import Path
from unittest.mock import Mock

import pytest
from agora_analysis_worker_shared.description_retry_processor import GenerateDescriptions

from ai_description_retry_worker import worker


def test_simulated_startup_selects_lineage_work(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    scenario = Path(__file__).parents[1] / "scenarios/env.simulated-success"
    monkeypatch.chdir(tmp_path)
    (tmp_path / ".env").write_text(scenario.read_text())
    monkeypatch.setenv("AI_DESCRIPTION_RETRY_WORKER_CONNECTION_STRING", "postgresql://test/db")
    monkeypatch.setattr(worker.logging, "basicConfig", Mock())
    monkeypatch.setattr(worker.signal, "signal", Mock())
    run = Mock()
    monkeypatch.setattr(worker, "run_description_retry_worker", run)

    worker.main()

    assert isinstance(run.call_args.kwargs["work"], GenerateDescriptions)
    assert run.call_args.kwargs["simulation_runtime"].ai_description_mode == "success"
