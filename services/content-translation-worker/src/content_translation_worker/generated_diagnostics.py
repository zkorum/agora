# Generated from shared-analysis-worker/diagnostics.py. Run make sync-python-logging.
"""Content-free failure diagnostics. Stdlib only: also synced to standalone workers."""

from __future__ import annotations

import logging
import re
from contextlib import contextmanager
from pathlib import Path
from time import monotonic
from typing import TYPE_CHECKING, TypeGuard

if TYPE_CHECKING:
    from collections.abc import Generator

_CATEGORIES = {
    "authentication": {
        "NoCredentialsError",
        "PartialCredentialsError",
        "CredentialRetrievalError",
        "ExpiredToken",
        "InvalidClientTokenId",
        "SignatureDoesNotMatch",
        "Unauthenticated",
        "RefreshError",
        "AuthenticationError",
        "28P01",
        "28000",
    },
    "authorization": {
        "AccessDenied",
        "AccessDeniedException",
        "Forbidden",
        "PermissionDenied",
        "42501",
    },
    "configuration": {
        "NoRegionError",
        "ProfileNotFound",
        "NoSuchBucket",
        "ResourceNotFoundException",
        "NotFound",
        "DefaultCredentialsError",
        "KeyError",
        "42P01",
        "42703",
        "3D000",
    },
    "throttling": {
        "ThrottlingException",
        "SlowDown",
        "TooManyRequests",
        "ResourceExhausted",
        "53300",
    },
    "timeout": {
        "TimeoutError",
        "ReadTimeoutError",
        "ConnectTimeoutError",
        "DeadlineExceeded",
        "ModelTimeoutException",
        "RequestTimeout",
    },
    "network": {
        "ConnectionError",
        "ConnectionResetError",
        "ConnectionRefusedError",
        "EndpointConnectionError",
        "ConnectionClosedError",
        "08006",
    },
    "unavailable": {
        "ServiceUnavailable",
        "ServiceUnavailableException",
        "InternalServerException",
        "ModelNotReadyException",
        "ModelErrorException",
        "57P01",
    },
    "validation": {
        "ValidationError",
        "BadRequest",
        "InvalidArgument",
        "ValidationException",
        "ParamValidationError",
        "DescriptionTranslationOutputError",
        "BedrockLabelSummaryOutputError",
    },
    "database": {
        "OperationalError",
        "IntegrityError",
        "DBAPIError",
        "ProgrammingError",
        "23505",
        "23502",
        "23514",
        "23503",
        "40001",
        "40P01",
    },
    "cancelled": {"57014", "QueryCanceled"},
}
_CATEGORY = {code: group for group, codes in _CATEGORIES.items() for code in codes}
_TYPES = set(_CATEGORY) | {
    "Exception",
    "RuntimeError",
    "OSError",
    "ValueError",
    "TypeError",
    "ClientError",
    "S3UploadFailedError",
    "RetryError",
    "RedDwarfContractError",
    "ContentTranslationProviderError",
    "DescriptionTranslationError",
    "JSONDecodeError",
    "InvalidOutput",
    "SQLAlchemyError",
    "DescriptionInputError",
    "InvalidInputError",
    "NotNullViolation",
    "UniqueViolation",
    "ForeignKeyViolation",
    "SerializationFailure",
    "DeadlockDetected",
    "CheckViolation",
    "InsufficientPrivilege",
    "LockNotAvailable",
}
_AWS_OPERATIONS = {
    "Converse": "bedrock-runtime",
    "InvokeModel": "bedrock-runtime",
    "AssumeRole": "sts",
    "AssumeRoleWithWebIdentity": "sts",
    "GetSecretValue": "secretsmanager",
    "PutObject": "s3",
    "DeleteObject": "s3",
    "CreateMultipartUpload": "s3",
    "UploadPart": "s3",
    "CompleteMultipartUpload": "s3",
    "AbortMultipartUpload": "s3",
}
_REQUEST = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
_DENIED = re.compile(
    r"""is not authorized to perform:?\s+["'`]?(bedrock:InvokeModel|"""
    r"sts:AssumeRole(?:WithWebIdentity)?|"
    r"s3:(?:PutObject|DeleteObject|AbortMultipartUpload)|kms:(?:Decrypt|GenerateDataKey)|"
    r"""secretsmanager:GetSecretValue)["'`]?(?=\s|$)"""
)
_WORKERS = {
    "agora_analysis_worker_shared",
    "ai_description_retry_worker",
    "description_translation_retry_worker",
    "math_updater",
    "credit_voting_worker",
    "content_translation_worker",
    "scoring_worker",
    "import_worker",
    "export_worker",
}


def _dictionary(value: object) -> TypeGuard[dict[str, object]]:
    return type(value) is dict


def _aws(error: BaseException, fields: dict[str, str | int]) -> None:
    operation: object = vars(error).get("operation_name")
    response: object = vars(error).get("response")
    if type(operation) is not str or operation not in _AWS_OPERATIONS or not _dictionary(response):
        return
    fields.update(dependency=_AWS_OPERATIONS[operation], operation=operation)
    metadata = response.get("ResponseMetadata")
    if _dictionary(metadata):
        status = metadata.get("HTTPStatusCode")
        if type(status) is int and 100 <= status <= 599:
            fields["statusCode"] = status
        retries = metadata.get("RetryAttempts")
        if type(retries) is int and 0 <= retries < 100:
            fields["sdkAttempts"] = retries + 1
        request_id = metadata.get("RequestId")
        if type(request_id) is str and (
            _REQUEST.fullmatch(request_id)
            or (fields["dependency"] == "s3" and re.fullmatch("[A-Z0-9]{16}", request_id))
        ):
            fields["awsRequestId"] = request_id
    detail = response.get("Error")
    if not _dictionary(detail):
        return
    code = detail.get("Code")
    if type(code) is str and code in _CATEGORY:
        fields.update(awsCode=code, category=_CATEGORY[code])
        message = detail.get("Message")
        if fields["category"] == "authorization" and type(message) is str:
            match = _DENIED.search(message[:4096])
            if match:
                fields["deniedAction"] = match[1]


def error_type(error: object) -> str:
    name = type(error).__name__
    return name if name in _TYPES else "Exception"


class FailureStreak:
    """Report the first failed poll, one reminder per minute, and recovery."""

    def __init__(self, logger: logging.Logger, operation: str) -> None:
        self._logger = logger
        self._operation = operation
        self.count = 0
        self._next_report = 0.0

    def failed(self, error: BaseException) -> None:
        self.count += 1
        now = monotonic()
        if self.count == 1 or now >= self._next_report:
            self._next_report = now + 60
            self._logger.error(
                "event=poll_failed operation=%s failures=%d %s",
                self._operation,
                self.count,
                error_summary(error),
            )

    def succeeded(self) -> None:
        if self.count:
            self._logger.info(
                "event=poll_recovered operation=%s failures=%d", self._operation, self.count
            )
            self.count = 0


def error_summary(error: BaseException, *, region: str | None = None) -> str:
    """Flatten up to four causes, including boto3's implicit upload exception context."""
    summaries: list[str] = []
    seen: set[int] = set()
    current: BaseException | None = error
    while current is not None and id(current) not in seen and len(summaries) < 5:
        seen.add(id(current))
        name = error_type(current)
        fields: dict[str, str | int] = {"type": name, "category": _CATEGORY.get(name, "internal")}
        module = type(current).__module__.partition(".")[0]
        if module in {"sqlalchemy", "psycopg", "psycopg2"}:
            fields["dependency"] = "postgresql"
            original: object = vars(current).get("orig", current)
            state: object = getattr(original, "sqlstate", None) or getattr(original, "pgcode", None)
            if type(state) is str and state in _CATEGORY and re.fullmatch("[0-9A-Z]{5}", state):
                fields.update(sqlstate=state, category=_CATEGORY[state])
        elif module in {"valkey", "redis", "google"}:
            fields["dependency"] = "google-cloud" if module == "google" else "valkey"
        _aws(current, fields)
        # Code locations only. Do not format exception strings, source lines or locals.
        tb = current.__traceback__
        frames: list[str] = []
        while tb is not None:
            path = Path(tb.tb_frame.f_code.co_filename)
            if path.parent.name in _WORKERS and re.fullmatch(r"[a-z_]+\.py", path.name):
                frames.append(f"{path.name}:{tb.tb_lineno}")
            tb = tb.tb_next
        if frames:
            fields["frames"] = ",".join(frames[-6:])
        summaries.append(" ".join(f"{key}={value}" for key, value in fields.items()))
        current = current.__cause__ or (
            None if current.__suppress_context__ else current.__context__
        )
    if region and re.fullmatch(
        r"(?:us(?:-gov)?|ap|af|ca|eu|il|me|mx|sa|cn)-"
        r"(?:north|south|east|west|central|northeast|northwest|southeast|southwest)-[1-9]",
        region,
    ):
        summaries[0] += f" region={region}"
    return " cause=".join(summaries)


class WorkerFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        # Another handler can cache a fully rendered traceback on the record.
        record = logging.makeLogRecord(vars(record).copy())
        exception = record.exc_info[1] if record.exc_info else None
        record.exc_text = error_summary(exception) if exception is not None else None
        record.exc_info = None
        record.stack_info = None
        if isinstance(record.msg, BaseException):
            record.msg, record.args = error_summary(record.msg), ()
        if isinstance(record.args, tuple):
            record.args = tuple(
                error_summary(value) if isinstance(value, BaseException) else value
                for value in record.args
            )
        return super().format(record).replace("\n", " ").replace("\r", " ")


def configure_logging(level: str = "INFO") -> None:
    handler = logging.StreamHandler()
    # SDK debug logging includes request payloads and authorization headers.
    handler.addFilter(lambda record: record.name.partition(".")[0] in _WORKERS | {"__main__"})
    handler.setFormatter(WorkerFormatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s"))
    logging.basicConfig(level=level, handlers=[handler], force=True)


@contextmanager
def worker_boundary() -> Generator[None]:
    configure_logging()
    try:
        yield
    except Exception as error:
        logging.getLogger("__main__").critical("event=worker_failed %s", error_summary(error))
        raise SystemExit(1) from None
