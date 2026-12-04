import os
from uuid import uuid4

import pytest
from sqlalchemy import create_engine
from sqlalchemy.schema import CreateSchema, DropSchema


@pytest.fixture
def postgres_db():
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
