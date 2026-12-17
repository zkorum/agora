from __future__ import annotations

import logging
from io import StringIO
from typing import TYPE_CHECKING

from botocore.exceptions import ClientError
from sqlalchemy.exc import DBAPIError

from agora_analysis_worker_shared.diagnostics import WorkerFormatter
from agora_analysis_worker_shared.logging_utils import database_error_summary, log_worker_error

if TYPE_CHECKING:
    import pytest


class DriverError(Exception):
    sqlstate = "08006"


def test_database_error_summary_omits_messages_and_parameters() -> None:
    secret = "database-password"
    error = DBAPIError(
        "select :password",
        {"password": secret},
        DriverError(secret),
        connection_invalidated=True,
    )

    summary = database_error_summary(error)

    assert "type=DBAPIError category=network dependency=postgresql sqlstate=08006" in summary
    assert "connection_invalidated=true" in summary
    assert secret not in summary


def test_database_error_summary_includes_safe_constraint_location() -> None:
    class Diagnostic:
        schema_name = "public"
        table_name = "survey_aggregate_result"
        column_name = "full_count"
        constraint_name = "unsafe value with spaces"
        message_detail = "private failing row"

    class NotNullError(Exception):
        sqlstate = "23502"
        diag = Diagnostic()

    error = DBAPIError(
        "insert into survey_aggregate_result values (:secret)",
        {"secret": "private"},
        NotNullError("private"),
    )

    summary = database_error_summary(error)
    assert "sqlstate=23502" in summary
    assert "schema_name=public table_name=survey_aggregate_result column_name=full_count" in summary
    assert "private" not in summary and "constraint_name" not in summary


def test_database_error_summary_rejects_log_injection_in_identifiers() -> None:
    class Diagnostic:
        schema_name = "public\nforged log"
        table_name = "x" * 64
        column_name = 'column"withquotes'
        constraint_name = None

    class DriverDiagnosticError(Exception):
        sqlstate = "23502"
        diag = Diagnostic()

    error = DBAPIError("secret SQL", {"private": "row"}, DriverDiagnosticError("secret"))
    summary = database_error_summary(error)
    assert "sqlstate=23502" in summary and "connection_invalidated=false" in summary
    assert "DriverDiagnosticError" not in summary
    assert "_name=" not in summary and "secret" not in summary


def test_worker_error_omits_sql_and_parameters(caplog: pytest.LogCaptureFixture) -> None:
    error = DBAPIError(
        "private SQL", {"password": "private password"}, DriverError("private error")
    )
    log_worker_error(
        logger=logging.getLogger("test-worker"),
        message="Work failed",
        error=error,
        context={"conversation_id": 10},
    )

    assert "Work failed (conversation_id=10)" in caplog.text
    assert "sqlstate=08006" in caplog.text
    assert "private" not in caplog.text
    assert caplog.records[0].exc_info is None


def test_worker_error_preserves_unexpected_exception_diagnostics(
    caplog: pytest.LogCaptureFixture,
) -> None:
    error = RuntimeError("unexpected failure")
    log_worker_error(
        logger=logging.getLogger("test-worker"),
        message="Work failed",
        error=error,
        context={"conversation_id": 10},
    )

    assert "Work failed (conversation_id=10)" in caplog.text
    assert "type=RuntimeError" in caplog.text
    assert "unexpected failure" not in caplog.text
    assert caplog.records[0].exc_info is None


def test_emitted_nested_provider_failure_is_one_safe_line() -> None:
    stream = StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(WorkerFormatter("%(message)s"))
    logger = logging.Logger("export_worker")
    logger.addHandler(handler)
    try:
        try:
            raise ClientError(
                {
                    "Error": {
                        "Code": "AccessDeniedException",
                        "Message": "private role is not authorized to perform: bedrock:InvokeModel "
                        "on resource: arn:aws:bedrock:us-east-1:123456789012:private",
                    },
                    "ResponseMetadata": {
                        "HTTPStatusCode": 403,
                        "HostId": "private-host",
                        "RetryAttempts": 2,
                        "RequestId": "d2ff6059-c2a2-4ab1-8195-52f545fc9998",
                        "HTTPHeaders": {"authorization": "private"},
                    },
                },
                "Converse",
            )
        except ClientError as cause:
            raise RuntimeError("private prompt\nforged log") from cause
    except RuntimeError:
        logger.exception("Generation failed")
    line = stream.getvalue()
    assert len(line.splitlines()) == 1
    assert "category=authorization" in line
    assert "operation=Converse" in line
    assert "deniedAction=bedrock:InvokeModel" in line
    assert "statusCode=403" in line and "sdkAttempts=3" in line
    assert "awsRequestId=d2ff6059-c2a2-4ab1-8195-52f545fc9998" in line
    assert all(value not in line for value in ("private", "forged", "arn:", "123456789012"))
