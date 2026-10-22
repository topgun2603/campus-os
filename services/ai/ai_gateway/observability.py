"""Request ids and JSON logs, on the API's conventions.

The API (services/api/src/observability) gives every request an id before
anything else runs, echoes it as x-request-id, and writes it on every log line
and into audit_event.request_id. This service does the same with the same
header, the same acceptance rule and the same field names, so a call from the
API carries one id through both services' logs and into the audit row the
proposal's trigger writes. Searching CloudWatch for one requestId finds both.

What a line never carries is a person: no names, no request bodies, no model
inputs, no payloads. tenantId is an id - it says which school to go and look
at, and nothing about who is in it. The inputs to a risk model are a child's
attendance and marks, and a log line is a plaintext copy in a system with no
row level security and no retention policy.
"""

from __future__ import annotations

import json
import logging
import re
import sys
import uuid
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any, Final

REQUEST_ID_HEADER: Final = "x-request-id"

#: The API's rule, character for character (request-id.middleware.ts). The
#: value is caller-controlled and lands in a response header, log lines and
#: the audit trail: a newline in it forges a second log line.
ACCEPTABLE_REQUEST_ID: Final = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")

#: Probes are not events; they would be almost every line in the access log.
UNLOGGED_PATHS: Final = frozenset({"/healthz", "/readyz"})

request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)
tenant_id_var: ContextVar[str | None] = ContextVar("tenant_id", default=None)

LOGGER_NAME: Final = "ai_gateway"


def accept_request_id(supplied: str | None) -> str:
    """The caller's id when it is safe to repeat, otherwise one of ours.

    Not rejected when malformed - a bad correlation header is not worth
    failing a request over - just replaced. Ours is 32 hex characters, the
    shape of a trace id, like the API's.
    """
    if supplied is not None and ACCEPTABLE_REQUEST_ID.fullmatch(supplied):
        return supplied
    return uuid.uuid4().hex


_LEVEL_NAMES: Final = {
    logging.DEBUG: "debug",
    logging.INFO: "info",
    logging.WARNING: "warn",
    logging.ERROR: "error",
    logging.CRITICAL: "fatal",
}

#: LogRecord attributes that are logging's own, not fields a caller passed.
#: color_message is uvicorn's ANSI-coloured duplicate of msg.
_RESERVED: Final = frozenset(vars(logging.makeLogRecord({}))) | {
    "message",
    "asctime",
    "color_message",
}


class JsonFormatter(logging.Formatter):
    """One JSON object per line, with the correlation keys written last.

    Last, so that a caller's `extra` cannot overwrite the requestId that makes
    the line findable - the same ordering the API's JsonLogger uses.
    """

    def format(self, record: logging.LogRecord) -> str:
        fields = {k: v for k, v in vars(record).items() if k not in _RESERVED}
        line: dict[str, Any] = {
            **fields,
            "time": datetime.fromtimestamp(record.created, tz=UTC)
            .isoformat(timespec="milliseconds")
            .replace("+00:00", "Z"),
            "level": _LEVEL_NAMES.get(record.levelno, record.levelname.lower()),
            "msg": record.getMessage(),
            "service": "ai",
        }
        request_id = request_id_var.get()
        if request_id is not None:
            line["requestId"] = request_id
        tenant_id = tenant_id_var.get()
        if tenant_id is not None:
            line["tenantId"] = tenant_id
        if record.exc_info:
            line["stack"] = self.formatException(record.exc_info)
        return json.dumps(line, default=str, ensure_ascii=False)


class PrettyFormatter(logging.Formatter):
    """For a person at a terminal. LOG_FORMAT=json reproduces production."""

    def format(self, record: logging.LogRecord) -> str:
        request_id = request_id_var.get()
        prefix = f"[{request_id[:8]}] " if request_id else ""
        text = f"{record.levelname:<7} {prefix}{record.getMessage()}"
        if record.exc_info:
            text += "\n" + self.formatException(record.exc_info)
        return text


def configure_logging(log_format: str, level: str) -> logging.Logger:
    """Everything on stdout, one stream, so ordering survives to the far end."""
    logger = logging.getLogger(LOGGER_NAME)
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter() if log_format == "json" else PrettyFormatter())
    logger.handlers[:] = [handler]
    logger.setLevel(level.upper())
    logger.propagate = False

    # Uvicorn's startup and error lines, in the same format on the same
    # stream. Its access logger stays off - main.py writes the access line.
    server = logging.getLogger("uvicorn.error")
    server.handlers[:] = [handler]
    server.setLevel(level.upper())
    server.propagate = False
    return logger


def get_logger() -> logging.Logger:
    return logging.getLogger(LOGGER_NAME)
