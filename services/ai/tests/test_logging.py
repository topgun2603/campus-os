"""What the logs carry, and what they must never carry."""

from __future__ import annotations

import io
import json
import logging

from fastapi.testclient import TestClient

from ai_gateway.contract import ModelOutput, ProposalRequest
from ai_gateway.main import create_app
from ai_gateway.models import FakeModel
from ai_gateway.observability import JsonFormatter, configure_logging, request_id_var
from ai_gateway.store import Written
from tests.conftest import MemoryStore, make_settings, proposal_body


def capture() -> io.StringIO:
    """Points the service's JSON log at a buffer and returns it."""
    stream = io.StringIO()
    handler = configure_logging("json", "info").handlers[0]
    assert isinstance(handler, logging.StreamHandler)
    handler.setStream(stream)
    return stream


def test_an_access_line_carries_the_request_id_and_the_tenant(
    client: TestClient, auth: dict[str, str]
) -> None:
    stream = capture()

    body = proposal_body()
    client.post("/v1/proposals", json=body, headers={**auth, "x-request-id": "corr-77"})

    records = [json.loads(line) for line in stream.getvalue().splitlines()]
    filed = next(r for r in records if r["msg"] == "Proposal filed")
    assert filed["requestId"] == "corr-77"
    assert filed["tenantId"] == body["tenantId"]
    assert filed["level"] == "info"
    assert filed["service"] == "ai"

    access = next(r for r in records if r["msg"] == "POST /v1/proposals 201")
    assert access["requestId"] == "corr-77"
    http = access["http"]
    assert isinstance(http["durationMs"], int)
    assert {k: v for k, v in http.items() if k != "durationMs"} == {
        "method": "POST",
        "path": "/v1/proposals",
        "status": 201,
    }


def test_no_line_carries_the_models_inputs_or_its_payload(
    client: TestClient, auth: dict[str, str]
) -> None:
    # A risk model's inputs are a child's attendance and marks. A log line is
    # a plaintext copy with no RLS and no retention policy.
    stream = capture()

    secret = "Aarav Sharma, 61% attendance"
    response = client.post(
        "/v1/proposals",
        json=proposal_body(inputs={"note": secret}),
        headers={**auth, "x-request-id": "pii-check"},
    )
    assert response.status_code == 201
    text = stream.getvalue()
    assert "pii-check" in text, "the control: lines were captured"
    assert secret not in text
    assert "deterministic stand-in" not in text, "payloads stay out of the log too"


def test_probes_do_not_write_access_lines(client: TestClient) -> None:
    stream = capture()
    client.get("/healthz")
    client.get("/readyz")
    assert stream.getvalue() == ""


def test_the_query_string_is_never_logged(client: TestClient) -> None:
    stream = capture()
    client.get("/nowhere?q=a+childs+name")
    assert "childs" not in stream.getvalue()
    assert "/nowhere" in stream.getvalue()


def test_a_caller_cannot_overwrite_the_correlation_keys() -> None:
    token = request_id_var.set("the-real-one")
    try:
        record = logging.makeLogRecord(
            {"msg": "x", "levelno": logging.INFO, "levelname": "INFO", "requestId": "forged"}
        )
        line = json.loads(JsonFormatter().format(record))
    finally:
        request_id_var.reset(token)
    assert line["requestId"] == "the-real-one"


def test_an_unhandled_error_is_logged_with_its_stack_and_the_request_id(
    auth: dict[str, str],
) -> None:
    class Broken(MemoryStore):
        async def write(
            self, request: ProposalRequest, output: ModelOutput, request_id: str
        ) -> Written:
            raise RuntimeError("the disk is on fire")

    stream = capture()
    with TestClient(create_app(make_settings(), Broken(), FakeModel())) as c:
        c.post("/v1/proposals", json=proposal_body(), headers={**auth, "x-request-id": "err-1"})

    records = [json.loads(line) for line in stream.getvalue().splitlines()]
    error = next(r for r in records if r["msg"] == "Unhandled error")
    assert error["level"] == "error"
    assert error["requestId"] == "err-1"
    assert "the disk is on fire" in str(error["stack"])


def test_uvicorns_coloured_duplicate_of_the_message_is_dropped() -> None:
    record = logging.makeLogRecord(
        {
            "msg": "Started",
            "levelno": logging.INFO,
            "levelname": "INFO",
            "color_message": "\x1b[36m",
        }
    )
    line = json.loads(JsonFormatter().format(record))
    assert "color_message" not in line
    assert line["msg"] == "Started"
