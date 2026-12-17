import logging
import os
import signal
import tempfile
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path
from threading import Event, Thread
from time import monotonic
from typing import Protocol, assert_never, runtime_checkable

import boto3
from botocore.config import Config
from sqlalchemy import create_engine, func, select
from sqlalchemy.engine import Engine, make_url

from .capture import capture
from .filenames import filename_and_disposition
from .generated_diagnostics import error_summary, worker_boundary
from .generated_models import ActivityExportFormat, ExportFailureReasonEnum
from .jobs import (
    LEASE,
    AccessRevoked,
    DisclosureChanged,
    Job,
    SnapshotDeleted,
    SnapshotIncomplete,
    Superseded,
    claim,
    failed,
    publish,
    register_upload,
    renew,
    retry_after_redaction,
)
from .tables import Capture
from .writers import SpreadsheetValueError, parquet_package, spreadsheet

log = logging.getLogger("export_worker")


@runtime_checkable
class ObjectStore(Protocol):
    def upload_file(
        self, filename: str, bucket: str, key: str, /, *, ExtraArgs: dict[str, str]
    ) -> None: ...
    def delete_object(self, *, Bucket: str, Key: str) -> object: ...
    def close(self) -> None: ...


@contextmanager
def attempt_directory() -> Iterator[Path]:
    # openpyxl creates worksheet XML through tempfile and has no per-workbook directory option.
    # This process runs one job at a time; the heartbeat thread only accesses PostgreSQL.
    with tempfile.TemporaryDirectory(prefix="agora-export-") as directory:
        previous = tempfile.tempdir
        tempfile.tempdir = directory
        try:
            yield Path(directory)
        finally:
            tempfile.tempdir = previous


def process(
    engine: Engine, *, replica: Engine | None, job: Job, s3: ObjectStore, bucket: str, region: str
) -> None:
    done, lost = Event(), Event()

    def heartbeat() -> None:
        while not done.wait(LEASE.total_seconds() / 4):
            try:
                if renew(engine, job=job):
                    continue
            except Exception as exc:
                log.warning("Lease renewal failed: %s", error_summary(exc))
            lost.set()
            return

    thread = Thread(target=heartbeat, name="export-lease", daemon=True)
    thread.start()
    try:
        with attempt_directory() as root:
            with closing(Capture(root)) as out:
                metadata = capture(engine, replica=replica, job=job, out=out)
            if lost.is_set():
                raise Superseded
            if job.format is ActivityExportFormat.xlsx:
                path = root / "activity.xlsx"
                format_suffix = path.suffix
                mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                spreadsheet(out, path=path, metadata=metadata)
            elif job.format is ActivityExportFormat.parquet:
                path = root / "activity-data.zip"
                format_suffix = " — Parquet.zip"
                mime = "application/zip"
                parquet_package(out, path=path, metadata=metadata)
            else:
                assert_never(job.format)
            if lost.is_set():
                raise Superseded
            filename, disposition = filename_and_disposition(
                metadata=metadata, format_suffix=format_suffix
            )
            key = f"exports/conversations/v2/{job.slug}/{job.token}/{path.name}"
            register_upload(engine, job=job, key=key, bucket=bucket, region=region)
            s3.upload_file(
                str(path),
                bucket,
                key,
                ExtraArgs={
                    "ContentType": mime,
                    "ContentDisposition": disposition,
                },
            )
            try:
                publish(engine, job=job, key=key, size=path.stat().st_size, filename=filename)
            except (Superseded, AccessRevoked, SnapshotDeleted, DisclosureChanged):
                # This attempt positively lost the publish race. For ambiguous DB/network
                # failures leave the key to bucket lifecycle rather than deleting a winner.
                try:
                    s3.delete_object(Bucket=bucket, Key=key)
                except Exception as exc:
                    log.warning(
                        "Unpublished upload left to lifecycle: %s",
                        error_summary(exc, region=region),
                    )
                raise
    finally:
        done.set()
        thread.join()


def run_job(
    engine: Engine, *, replica: Engine | None, job: Job, s3: ObjectStore, bucket: str, region: str
) -> None:
    try:
        process(engine, replica=replica, job=job, s3=s3, bucket=bucket, region=region)
    except Superseded:
        log.info("Export superseded")
    except DisclosureChanged:
        retry_after_redaction(engine, job=job)
    except (SnapshotDeleted, SnapshotIncomplete) as exc:
        reason = (
            ExportFailureReasonEnum.snapshot_deleted
            if isinstance(exc, SnapshotDeleted)
            else ExportFailureReasonEnum.snapshot_incomplete
        )
        outcome = failed(engine, job=job, retryable=False, reason=reason)
        log.warning("Export failed outcome=%s reason=%s", outcome, reason.value)
    except Exception as exc:
        outcome = failed(
            engine,
            job=job,
            retryable=not isinstance(exc, (AccessRevoked, SpreadsheetValueError)),
        )
        log.warning(
            "Export failed outcome=%s attempt=%d %s",
            outcome,
            job.attempt,
            error_summary(exc, region=region),
        )
    else:
        log.info("Export completed format=%s attempt=%d", job.format, job.attempt)


def database_engine(connection_string: str, *, pool_size: int) -> Engine:
    return create_engine(
        make_url(connection_string).set(drivername="postgresql+psycopg"),
        pool_size=pool_size,
        max_overflow=0,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={
            "connect_timeout": 10,
            "options": "-c timezone=UTC -c statement_timeout=120000",
        },
    )


def main() -> None:
    bucket = os.environ["EXPORT_CONVOS_AWS_S3_BUCKET_NAME"]
    region = os.environ["EXPORT_CONVOS_AWS_S3_REGION"]
    s3 = boto3.client(
        "s3",
        region_name=region,
        config=Config(retries={"mode": "standard", "total_max_attempts": 4}),
    )
    if not isinstance(s3, ObjectStore):
        raise TypeError("S3 client does not provide the required upload and deletion methods")
    engine = database_engine(os.environ["CONNECTION_STRING"], pool_size=2)
    reader_url = os.environ.get("CONNECTION_STRING_READ")
    replica = database_engine(reader_url, pool_size=1) if reader_url else None
    stop = Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stop.set())
    delay = 1
    next_prune = 0.0
    ready = False
    failures = 0
    try:
        while not stop.is_set():
            if monotonic() >= next_prune:
                try:
                    with engine.begin() as conn:
                        pruned = conn.scalar(select(func.prune_one_export_conversation()))
                    next_prune = monotonic() + (1 if pruned else 30)
                except Exception as exc:
                    log.warning("Export cleanup deferred: %s", error_summary(exc))
                    next_prune = monotonic() + 30
            try:
                job = claim(engine)
                if not ready or failures:
                    log.info("event=export_queue_ready previous_failures=%d", failures)
                    ready = True
                    failures = 0
                if job == "retired":
                    delay = 1
                    continue
                if job is not None:
                    delay = 1
                    run_job(engine, replica=replica, job=job, s3=s3, bucket=bucket, region=region)
                    continue
            except Exception as exc:
                failures += 1
                if failures == 1 or failures % 12 == 0:
                    log.warning(
                        "Export iteration failed failures=%d retry_seconds=%d %s",
                        failures,
                        delay,
                        error_summary(exc),
                    )
            stop.wait(delay)
            delay = min(delay * 2, 5)
    finally:
        if replica is not None:
            replica.dispose()
        engine.dispose()
        s3.close()
    log.info("Export worker stopped")


if __name__ == "__main__":
    with worker_boundary():
        main()
