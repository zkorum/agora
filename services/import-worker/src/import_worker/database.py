from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING

from sqlalchemy import String, create_engine, event, func, select
from sqlalchemy.orm import Session, sessionmaker

if TYPE_CHECKING:
    from psycopg import Connection as PgConnection
    from sqlalchemy.engine import Connection, Engine


def database_timestamp_to_utc(value: datetime) -> datetime:
    # PostgreSQL timestamp-without-time-zone columns store UTC in this schema.
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def use_psycopg_driver(connection_string: str) -> str:
    if connection_string.startswith("postgresql://"):
        return connection_string.replace("postgresql://", "postgresql+psycopg://", 1)
    if connection_string.startswith("postgres://"):
        return connection_string.replace("postgres://", "postgresql+psycopg://", 1)
    return connection_string


def _set_session_utc(connection: PgConnection[tuple[object, ...]], _record: object) -> None:
    with connection.transaction(), connection.cursor() as cursor:
        cursor.execute("SET TIME ZONE 'UTC'")


def _is_transaction_read_only(connection: Connection) -> bool:
    # This is PostgreSQL connection metadata, not an application-table read.
    result = connection.execute(
        select(func.current_setting("transaction_read_only", type_=String())),
    ).scalar_one()
    return result == "on"


def create_primary_engine(connection_string: str) -> Engine:
    if not connection_string:
        raise ValueError("IMPORT_WORKER_CONNECTION_STRING is required")
    engine = create_engine(
        use_psycopg_driver(connection_string),
        pool_pre_ping=True,
        pool_size=3,
        max_overflow=0,
        pool_timeout=10,
    )
    try:
        event.listen(engine, "connect", _set_session_utc)
        with engine.connect() as connection:
            if _is_transaction_read_only(connection):
                msg = (
                    "IMPORT_WORKER_CONNECTION_STRING points to a read-only database; "
                    "use the primary writer DSN for IMPORT_WORKER_CONNECTION_STRING "
                    "and the replica DSN for IMPORT_WORKER_CONNECTION_STRING_READ"
                )
                raise ValueError(msg)
    except Exception:
        engine.dispose()
        raise
    return engine


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, expire_on_commit=False)
