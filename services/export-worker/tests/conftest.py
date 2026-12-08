import os
from collections.abc import Iterator
from uuid import uuid4

import pytest
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.schema import CreateSchema, DropSchema


def isolated_database() -> Iterator[Engine]:
    url = os.environ.get("EXPORT_TEST_DATABASE_URL")
    if not url:
        pytest.skip("set EXPORT_TEST_DATABASE_URL to run real PostgreSQL export tests")
    root = create_engine(url)
    schema = "export_test_" + uuid4().hex
    with root.begin() as conn:
        conn.execute(CreateSchema(schema))
    db = create_engine(
        url, connect_args={"options": f"-c search_path={schema} -c lock_timeout=1500"}
    )
    try:
        yield db
    finally:
        db.dispose()
        with root.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))
        root.dispose()


@pytest.fixture
def postgres_db() -> Iterator[Engine]:
    yield from isolated_database()


@pytest.fixture
def replica_db() -> Iterator[Engine]:
    yield from isolated_database()
