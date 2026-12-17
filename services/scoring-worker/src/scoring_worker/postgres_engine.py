from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import create_engine, event

if TYPE_CHECKING:
    from psycopg import Connection
    from sqlalchemy import URL, Engine


def _set_session_utc(connection: Connection[tuple[object, ...]], _record: object) -> None:
    with connection.transaction(), connection.cursor() as cursor:
        cursor.execute("SET TIME ZONE 'UTC'")


def create_scoring_engine(url: URL) -> Engine:
    engine = create_engine(
        url.set(drivername="postgresql+psycopg"),
        pool_pre_ping=True,
        pool_size=3,
        max_overflow=0,
        hide_parameters=True,
    )
    event.listen(engine, "connect", _set_session_utc)
    return engine
