"""The HTTP surface: what the API can ask, and what it gets back."""

from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from ai_gateway.contract import ModelOutput, ProposalRequest
from ai_gateway.main import create_app
from ai_gateway.models import FakeModel
from ai_gateway.store import StoreError, Written
from tests.conftest import TOKEN, MemoryStore, make_settings, proposal_body

# ------------------------------------------------------------------- probes


def test_liveness_has_the_apis_shape(client: TestClient) -> None:
    response = client.get("/healthz")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["version"] == "9.9.9-test"
    assert isinstance(body["uptimeSeconds"], int)


def test_probes_need_no_token(client: TestClient) -> None:
    assert client.get("/healthz").status_code == 200
    assert client.get("/readyz").status_code == 200


def test_readiness_fails_when_the_database_is_unreachable(
    client: TestClient, store: MemoryStore
) -> None:
    store.is_ready = False
    response = client.get("/readyz")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}


def test_the_store_is_opened_at_startup_and_closed_at_shutdown() -> None:
    # Opening is where the role check runs, so a service that skipped it
    # would start connected as whatever AI_DATABASE_URL happened to say.
    store = MemoryStore()
    app = create_app(make_settings(), store, FakeModel())
    with TestClient(app):
        assert store.opened
        assert not store.closed
    assert store.closed


# ------------------------------------------------------------- request ids


def test_every_response_carries_a_request_id(client: TestClient) -> None:
    rid = client.get("/healthz").headers["x-request-id"]
    assert len(rid) == 32
    int(rid, 16)


def test_a_well_formed_inbound_request_id_is_kept(client: TestClient) -> None:
    # The API sends its own trace id; keeping it is what puts one id on both
    # services' log lines and on the audit row.
    rid = "087dcb44ab5cffaaed89ca9dc99c8f1e"
    assert client.get("/healthz", headers={"x-request-id": rid}).headers["x-request-id"] == rid


@pytest.mark.parametrize(
    "hostile",
    ["has space", "a" * 129, "semi;colon", "quote'd", "slash/ed"],
)
def test_a_malformed_request_id_is_replaced_not_trusted(client: TestClient, hostile: str) -> None:
    rid = client.get("/healthz", headers={"x-request-id": hostile}).headers["x-request-id"]
    assert rid != hostile
    assert len(rid) == 32


def test_the_request_id_is_stored_on_the_proposal(
    client: TestClient, auth: dict[str, str], store: MemoryStore
) -> None:
    response = client.post(
        "/v1/proposals",
        json=proposal_body(),
        headers={**auth, "x-request-id": "trace-123"},
    )
    assert response.status_code == 201
    assert response.json()["proposal"]["requestId"] == "trace-123"


# ---------------------------------------------------------------- the token


def test_no_token_is_refused(client: TestClient) -> None:
    response = client.post("/v1/proposals", json=proposal_body())
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json()["error"] == "unauthorised"


@pytest.mark.parametrize(
    "header",
    ["Bearer wrong", f"Bearer {TOKEN}x", TOKEN[:-1], "Bearer ", "Basic Zm9vOmJhcg=="],
)
def test_a_wrong_token_is_refused(client: TestClient, store: MemoryStore, header: str) -> None:
    response = client.post("/v1/proposals", json=proposal_body(), headers={"authorization": header})
    assert response.status_code == 401
    assert store.rows == {}, "a refused caller must not cause a write"


# ---------------------------------------------------------------- proposing


def test_a_proposal_comes_back_unconfirmed_with_its_evidence(
    client: TestClient, auth: dict[str, str], store: MemoryStore
) -> None:
    body = proposal_body()
    response = client.post("/v1/proposals", json=body, headers=auth)

    assert response.status_code == 201
    data = response.json()
    # The handoff: every AI response carries confirm_required: true.
    assert data["confirmRequired"] is True
    proposal = data["proposal"]
    assert proposal["status"] == "proposed"
    assert proposal["tenantId"] == body["tenantId"]
    assert proposal["entityId"] == body["entityId"]
    assert proposal["kind"] == "paper"
    assert proposal["model"] == "fake/deterministic-1"
    assert len(proposal["evidence"]) >= 1
    assert 0 <= proposal["confidence"] <= 1
    assert len(store.rows) == 1


def test_a_retry_with_the_same_key_returns_the_first_proposal(
    client: TestClient, auth: dict[str, str], store: MemoryStore
) -> None:
    body = proposal_body(idempotencyKey="paper-42:generate:1")
    first = client.post("/v1/proposals", json=body, headers=auth)
    second = client.post("/v1/proposals", json=body, headers=auth)

    assert first.status_code == 201
    assert second.status_code == 200
    assert second.json()["proposal"]["id"] == first.json()["proposal"]["id"]
    assert len(store.rows) == 1


@pytest.mark.parametrize(
    ("change", "field"),
    [
        ({"kind": "verdict"}, "kind"),
        ({"entityType": "Student Record"}, "entityType"),
        ({"entityId": "not-a-uuid"}, "entityId"),
        ({"tenantId": None}, "tenantId"),
        ({"idempotencyKey": "has spaces"}, "idempotencyKey"),
        ({"surprise": True}, "surprise"),
    ],
)
def test_an_invalid_request_names_the_field_and_never_echoes_the_value(
    client: TestClient,
    auth: dict[str, str],
    store: MemoryStore,
    change: dict[str, object],
    field: str,
) -> None:
    response = client.post("/v1/proposals", json=proposal_body(**change), headers=auth)
    assert response.status_code == 422
    body = response.json()
    assert body["error"] == "invalid_request"
    assert field in body["message"]
    assert "physics" not in response.text, "model inputs must not come back in an error"
    assert store.rows == {}


def test_a_refusal_from_the_database_is_passed_on_as_the_callers_problem(
    client: TestClient, auth: dict[str, str], store: MemoryStore
) -> None:
    store.refuse = StoreError("refused", "Proposal x cannot be superseded by this one", 422)
    response = client.post(
        "/v1/proposals", json=proposal_body(supersedes=str(uuid.uuid4())), headers=auth
    )
    assert response.status_code == 422
    assert response.json() == {
        "error": "refused",
        "message": "Proposal x cannot be superseded by this one",
    }


def test_an_unexpected_failure_is_a_500_that_still_carries_the_request_id(
    auth: dict[str, str],
) -> None:
    class Broken(MemoryStore):
        async def write(
            self, request: ProposalRequest, output: ModelOutput, request_id: str
        ) -> Written:
            raise RuntimeError("the disk is on fire")

    app = create_app(make_settings(), Broken(), FakeModel())
    with TestClient(app, raise_server_exceptions=False) as c:
        response = c.post(
            "/v1/proposals", json=proposal_body(), headers={**auth, "x-request-id": "boom-1"}
        )
    assert response.status_code == 500
    assert response.headers["x-request-id"] == "boom-1"
    assert "fire" not in response.text, "internals stay in the log"


def test_the_model_reads_the_request_and_nothing_is_written_when_it_fails(
    auth: dict[str, str],
) -> None:
    class Failing:
        name = "failing/1"

        async def propose(self, request: ProposalRequest) -> ModelOutput:
            raise RuntimeError("model unavailable")

    store = MemoryStore()
    app = create_app(make_settings(), store, Failing())
    with TestClient(app, raise_server_exceptions=False) as c:
        response = c.post("/v1/proposals", json=proposal_body(), headers=auth)
    assert response.status_code == 500
    assert store.rows == {}


# ------------------------------------------------------- what is not here


def test_no_route_decides_a_proposal(client: TestClient) -> None:
    """CLAUDE.md: AI proposes, a human commits. Committing is the API's.

    If this fails, somebody has added a route to this service that confirms,
    rejects, edits or deletes. That route belongs in the API, under a
    person's permissions (S4-AI-02) - and the database would refuse it
    anyway, because campus_os_ai has no UPDATE or DELETE on anything.
    """
    routes = {
        (method, route.path)
        for route in client.app.routes  # type: ignore[attr-defined]
        for method in getattr(route, "methods", set())
    }
    assert routes == {
        ("GET", "/healthz"),
        ("GET", "/readyz"),
        ("POST", "/v1/proposals"),
        # Computes vectors for the API to store; stores nothing itself (S4-AI-09).
        ("POST", "/v1/embeddings/passages"),
        # Drafts a paper and files it as a proposal - another way to propose,
        # not to decide (S4-AI-04).
        ("POST", "/v1/papers/generate"),
        # Writes a lesson's notes and quiz as two proposals (S4-AI-07).
        ("POST", "/v1/lessons/notes-quiz"),
        # Reads a marked answer sheet and files the read as a proposal; the
        # teacher confirms it through the API (S4-AI-05).
        ("POST", "/v1/sheets/read"),
        # A reading of a pupil filed as a proposal; the night's pupils sent in
        # one batch (files nothing) and collected into proposals (S4-AI-11).
        ("POST", "/v1/readings/read"),
        ("POST", "/v1/readings/batch"),
        ("POST", "/v1/readings/batch/collect"),
    }


def test_there_is_no_interactive_documentation_on_an_internal_port(client: TestClient) -> None:
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404
