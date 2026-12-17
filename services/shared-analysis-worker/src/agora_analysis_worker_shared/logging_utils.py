from __future__ import annotations

import re
from typing import TYPE_CHECKING

from sqlalchemy.exc import DBAPIError, SQLAlchemyError

from agora_analysis_worker_shared.diagnostics import configure_logging, error_summary, error_type

if TYPE_CHECKING:
    import logging
    from collections.abc import Mapping

    from agora_analysis_worker_shared.config import LogLevel


LOG_FORMAT = "%(asctime)s [%(levelname)s] %(name)s: %(message)s"


def configure_worker_logging(*, log_level: LogLevel) -> None:
    configure_logging(log_level)


_SAFE_DATABASE_IDENTIFIER = re.compile(r"[a-zA-Z_][a-zA-Z_0-9]{0,62}")


def _safe_database_identifier(*, diagnostic: object, name: str) -> str | None:
    value = getattr(diagnostic, name, None)
    return value if isinstance(value, str) and _SAFE_DATABASE_IDENTIFIER.fullmatch(value) else None


def database_error_summary(error: BaseException) -> str:
    parts = [error_summary(error)]

    if isinstance(error, DBAPIError):
        original = error.orig
        parts.append(f"dbapi_type={error_type(original)}")
        parts.append(f"connection_invalidated={str(error.connection_invalidated).lower()}")

        diagnostic = getattr(original, "diag", None)
        if diagnostic is not None:
            for name in ("schema_name", "table_name", "column_name", "constraint_name"):
                identifier = _safe_database_identifier(diagnostic=diagnostic, name=name)
                if identifier is not None:
                    parts.append(f"{name}={identifier}")

    elif isinstance(error, SQLAlchemyError):
        # SQLAlchemy's string form includes generated SQL and parameters for many
        # exceptions. Keep logs actionable without dumping user data or huge rows.
        parts.append("message=SQLAlchemy error; details omitted")
    else:
        parts.append("message=database error; details omitted")

    return " ".join(parts)


def worker_error_summary(error: BaseException) -> str:
    if isinstance(error, SQLAlchemyError):
        return database_error_summary(error)
    return error_summary(error)


def _context_suffix(context: Mapping[str, object] | None) -> str:
    if not context:
        return ""
    fields = [
        f"{key}={value}"
        for key, value in context.items()
        if key
        in {
            "conversation_id",
            "claim_count",
            "failed_cycles",
            "retry_delay_seconds",
            "retry_interval_seconds",
            "analysis_snapshot_id",
            "description_id",
            "lineageId",
            "descriptionId",
            "attempt",
            "batch_size",
            "work_id",
            "conversationId",
            "snapshot_id",
            "consecutive_failures",
            "cycle_seconds",
            "retry_seconds",
        }
        and type(value) in (int, float)
    ]
    phase = context.get("phase")
    if isinstance(phase, str) and phase in {
        "connecting-primary",
        "connecting-read",
        "recovering-primary",
        "materializing-primary",
        "scanning-primary",
        "scanning-read",
        "processing-descriptions",
        "processing-translations",
    }:
        fields.append(f"phase={phase}")
    return f" ({' '.join(fields)})" if fields else ""


def log_database_error(
    *,
    logger: logging.Logger,
    message: str,
    error: BaseException,
    context: Mapping[str, object] | None = None,
) -> None:
    logger.error(
        "%s%s: %s",
        message,
        _context_suffix(context),
        database_error_summary(error),
    )


def log_worker_error_summary(
    *,
    logger: logging.Logger,
    message: str,
    error: BaseException,
    context: Mapping[str, object] | None = None,
) -> None:
    logger.error("%s%s: %s", message, _context_suffix(context), worker_error_summary(error))


def log_worker_error(
    *,
    logger: logging.Logger,
    message: str,
    error: Exception,
    context: Mapping[str, object] | None = None,
) -> None:
    log_worker_error_summary(logger=logger, message=message, error=error, context=context)
