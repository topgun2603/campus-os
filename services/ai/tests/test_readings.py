"""An AI reading of a pupil (S4-AI-11): one now, or a night's in one batch.

No test here reaches a real model or needs a key: Claude is the real
AnthropicReadingModel - its Messages call, its Message Batches calls, its
stop reasons - driven through a fake client. The add-on and the store are in
memory; the consent the database asks for, and that only ai_proposal is
written, are proved against Postgres in db/test/ai-proposal.test.mjs and
services/api/test/pupil-readings-api.test.mjs.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from ai_gateway.bank import Addon
from ai_gateway.main import create_app
from ai_gateway.models import FakeModel
from ai_gateway.readings import (
    AnthropicReadingModel,
    FakeReadingModel,
    ReadingService,
)
from ai_gateway.store import StoreError
from ai_gateway.tiers import TIERS, batch_cost_usd, cost_usd
from tests.conftest import TOKEN, MemoryStore, make_settings
from tests.test_papers import FakeClaude, message

TENANT = uuid.uuid4()
AUTH = {"authorization": f"Bearer {TOKEN}"}


class MemoryAddons:
    def __init__(self) -> None:
        self.row: Addon | None = Addon(enabled=True, tier="auto")

    async def addon(self, tenant_id: uuid.UUID) -> Addon | None:
        return self.row if tenant_id == TENANT else None


def reading_json(**over: Any) -> str:
    body: dict[str, Any] = {
        "summary": "Steady attendance and strong mathematics; homework is slipping.",
        "strengths": [{"point": "Mathematics is well above the class.", "cites": ["result_1"]}],
        "concerns": [
            {"point": "Two homework tasks were missed.", "cites": ["homework_60d", "homework_60d"]}
        ],
        "nextSteps": [{"step": "Agree a homework routine at home."}],
    }
    body.update(over)
    return json.dumps(body)


def figures() -> list[dict[str, str]]:
    return [
        {
            "key": "attendance_30d",
            "area": "attendance",
            "label": "Attendance, last 30 days",
            "value": "93% (28 of 30 days); class 90%",
        },
        {
            "key": "result_1",
            "area": "results",
            "label": "Half yearly, Mathematics",
            "value": "88%; class 71%",
        },
        {
            "key": "homework_60d",
            "area": "homework",
            "label": "Homework, last 60 days",
            "value": "8 set, 6 handed in, 2 missed",
        },
    ]


def pupil(**over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "studentId": str(uuid.uuid4()),
        "branchId": None,
        "asOf": "2026-11-14T15:30:00+00:00",
        "facts": {"className": "Grade 8", "academicYear": "2026-27", "figures": figures()},
    }
    body.update(over)
    return body


class FakeBatches:
    """client.messages.batches: create, retrieve, results - from a script."""

    def __init__(self) -> None:
        self.created: list[dict[str, Any]] = []
        self.status = "ended"
        #: custom_id -> a result: ('succeeded', message) | ('errored', None) | ('expired', None)
        self.results_by_id: dict[str, tuple[str, Any]] = {}

    async def create(self, **params: Any) -> Any:
        self.created.append(params)
        return SimpleNamespace(id="msgbatch_01ABC", processing_status="in_progress")

    async def retrieve(self, batch_id: str) -> Any:
        return SimpleNamespace(id=batch_id, processing_status=self.status)

    async def results(self, batch_id: str) -> Any:
        entries = [
            SimpleNamespace(
                custom_id=cid, result=SimpleNamespace(type=kind, message=msg, error=None)
            )
            for cid, (kind, msg) in self.results_by_id.items()
        ]

        async def stream() -> Any:
            for e in entries:
                yield e

        return stream()


@pytest.fixture
def addons() -> MemoryAddons:
    return MemoryAddons()


@pytest.fixture
def claude() -> FakeClaude:
    c = FakeClaude()
    c.messages.answer = lambda params: message(reading_json(), model=params["model"])
    c.messages.batches = FakeBatches()  # type: ignore[attr-defined]
    return c


@pytest.fixture
def client(store: MemoryStore, addons: MemoryAddons, claude: FakeClaude) -> Iterator[TestClient]:
    service = ReadingService(addons, store, AnthropicReadingModel(30, client=claude))
    app = create_app(make_settings(), store, FakeModel(), readings=service)
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


def read(client: TestClient, **over: Any) -> Any:
    body = {"tenantId": str(TENANT), "requestedBy": str(uuid.uuid4()), **pupil(**over)}
    return client.post("/v1/readings/read", json=body, headers=AUTH)


# ------------------------------------------------------------- one, now


def test_a_pupil_is_read_into_one_reading_proposal_citing_its_figures(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    response = read(client)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["confirmRequired"] is True
    p = body["proposal"]
    assert p["kind"] == "reading" and p["entityType"] == "student"
    assert p["payload"]["studentId"] == p["entityId"]
    assert p["status"] == "proposed"
    assert p["payload"]["mode"] == "on_demand"
    assert p["payload"]["asOf"].startswith("2026-11-14T15:30")

    # Each point carries the figures it cites, as label and value, once each.
    strength = p["payload"]["strengths"][0]
    assert strength["figures"] == [
        {
            "key": "result_1",
            "area": "results",
            "label": "Half yearly, Mathematics",
            "value": "88%; class 71%",
        }
    ]
    assert [f["key"] for f in p["payload"]["concerns"][0]["figures"]] == ["homework_60d"]
    assert p["payload"]["nextSteps"] == [{"step": "Agree a homework routine at home."}]
    assert len(p["payload"]["facts"]["figures"]) == 3
    assert {e["signal"] for e in p["evidence"]} == {"pupil_figure"}
    assert len(p["evidence"]) == 2

    # auto: Sonnet, at list price, with the refusal fallback - one call, no escalation.
    (call,) = claude.messages.calls
    assert call["model"] == TIERS["sonnet"] and call["fallbacks"] == "default"
    assert call["output_config"]["format"]["type"] == "json_schema"
    sent = json.loads(call["messages"][0]["content"])
    assert [f["key"] for f in sent["figures"]] == ["attendance_30d", "result_1", "homework_60d"]
    # Figures only: no name and no id reaches the model.
    assert p["entityId"] not in call["messages"][0]["content"]
    assert p["model"] == f"anthropic/{TIERS['sonnet']}"
    assert p["costUsd"] == cost_usd(TIERS["sonnet"], 1200, 800)
    assert len(store.rows) == 1


def test_a_fixed_tier_reads_on_the_schools_model(
    client: TestClient, addons: MemoryAddons, claude: FakeClaude
) -> None:
    addons.row = Addon(enabled=True, tier="haiku")
    assert read(client).status_code == 201
    (call,) = claude.messages.calls
    assert call["model"] == TIERS["haiku"] and "fallbacks" not in call


def test_a_point_citing_a_figure_the_pupil_does_not_have_is_refused(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    claude.messages.answer = lambda params: message(
        reading_json(concerns=[{"point": "Rank 3 of 40.", "cites": ["class_rank"]}])
    )
    response = read(client)
    assert response.status_code == 502
    assert response.json()["error"] == "invalid_model_output"
    assert store.rows == {}


@pytest.mark.parametrize(
    "answer",
    [
        reading_json(strengths=[], concerns=[]),
        reading_json(strengths=[{"point": "Good.", "cites": []}]),
        reading_json(nextSteps=[]),
        "not json",
    ],
)
def test_a_reading_out_of_shape_files_nothing(
    client: TestClient, store: MemoryStore, claude: FakeClaude, answer: str
) -> None:
    claude.messages.answer = lambda params: message(answer)
    assert read(client).status_code == 502
    assert store.rows == {}


def test_a_refusal_files_nothing(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    claude.messages.answer = lambda params: message("", stop_reason="refusal")
    response = read(client)
    assert response.status_code == 502 and response.json()["error"] == "model_refused"
    assert store.rows == {}


def test_without_the_add_on_nothing_is_read(
    client: TestClient, store: MemoryStore, addons: MemoryAddons, claude: FakeClaude
) -> None:
    addons.row = None
    response = read(client)
    assert response.status_code == 403 and response.json()["error"] == "addon_disabled"
    addons.row = Addon(enabled=False, tier="auto")
    assert read(client).status_code == 403
    addons.row = Addon(enabled=True, tier="auto", cap_usd=5.0, spent_usd=5.0)
    response = read(client)
    assert response.status_code == 403 and response.json()["error"] == "addon_cap_reached"
    assert claude.messages.calls == [] and store.rows == {}


def test_consent_refused_by_the_database_reaches_the_api_in_its_words(
    client: TestClient, store: MemoryStore
) -> None:
    store.refuse = StoreError(
        "refused", "Parental consent to an AI reading of their progress has been withdrawn", 422
    )
    response = read(client)
    assert response.status_code == 422
    assert "withdrawn" in response.json()["message"]


def test_a_decided_draft_is_not_superseded_the_new_reading_is_filed_beside_it(
    client: TestClient, store: MemoryStore
) -> None:
    calls: list[Any] = []
    original = store.write

    async def write(request: Any, output: Any, request_id: str) -> Any:
        calls.append(request.supersedes)
        if request.supersedes is not None:
            raise StoreError("refused", "Proposal x cannot be superseded by this one", 422)
        return await original(request, output, request_id)

    store.write = write  # type: ignore[method-assign]
    old = uuid.uuid4()
    response = read(client, supersedes=str(old))
    assert response.status_code == 201, response.text
    assert calls == [old, None]


# ---------------------------------------------------------- a night's batch


def test_the_nights_pupils_go_in_one_batch_and_nothing_is_filed(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    pupils = [pupil(), pupil(), pupil()]
    response = client.post(
        "/v1/readings/batch", json={"tenantId": str(TENANT), "pupils": pupils}, headers=AUTH
    )
    assert response.status_code == 202, response.text
    assert response.json() == {"batchId": "msgbatch_01ABC", "model": TIERS["sonnet"], "pupils": 3}

    batches: FakeBatches = claude.messages.batches  # type: ignore[attr-defined]
    (created,) = batches.created
    requests = created["requests"]
    assert [r["custom_id"] for r in requests] == [p["studentId"] for p in pupils]
    for r in requests:
        assert r["params"]["model"] == TIERS["sonnet"]
        # The batch API takes no refusal fallback.
        assert "fallbacks" not in r["params"] and "betas" not in r["params"]
    assert claude.messages.calls == []
    assert store.rows == {}


def test_a_batch_is_refused_without_the_add_on_and_for_a_pupil_twice(
    client: TestClient, addons: MemoryAddons, claude: FakeClaude
) -> None:
    one = pupil()
    twice = client.post(
        "/v1/readings/batch", json={"tenantId": str(TENANT), "pupils": [one, one]}, headers=AUTH
    )
    assert twice.status_code == 422
    addons.row = Addon(enabled=False, tier="auto")
    off = client.post(
        "/v1/readings/batch", json={"tenantId": str(TENANT), "pupils": [pupil()]}, headers=AUTH
    )
    assert off.status_code == 403 and off.json()["error"] == "addon_disabled"
    assert claude.messages.batches.created == []  # type: ignore[attr-defined]


def collect(client: TestClient, pupils: list[dict[str, Any]]) -> Any:
    return client.post(
        "/v1/readings/batch/collect",
        json={"tenantId": str(TENANT), "batchId": "msgbatch_01ABC", "pupils": pupils},
        headers=AUTH,
    )


def test_a_batch_still_running_files_nothing(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    claude.messages.batches.status = "in_progress"  # type: ignore[attr-defined]
    response = collect(client, [pupil()])
    assert response.status_code == 200
    assert response.json()["state"] == "in_progress" and response.json()["outcomes"] == []
    assert store.rows == {}


def test_an_ended_batch_files_a_reading_per_pupil_at_half_price(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    good, failed, invalid, refused = pupil(), pupil(), pupil(), pupil()
    batches: FakeBatches = claude.messages.batches  # type: ignore[attr-defined]
    batches.results_by_id = {
        good["studentId"]: ("succeeded", message(reading_json(), model=TIERS["sonnet"])),
        failed["studentId"]: ("errored", None),
        invalid["studentId"]: (
            "succeeded",
            message(reading_json(strengths=[{"point": "x", "cites": ["nope"]}])),
        ),
        refused["studentId"]: ("succeeded", message("", stop_reason="refusal")),
    }
    response = collect(client, [good, failed, invalid, refused])
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["state"] == "ended"
    outcome = {o["studentId"]: o for o in body["outcomes"]}
    assert outcome[good["studentId"]]["proposalId"] is not None
    assert outcome[failed["studentId"]]["error"] == "model_failed"
    assert outcome[invalid["studentId"]]["error"] == "invalid_model_output"
    assert outcome[refused["studentId"]]["error"] == "model_refused"

    (row,) = store.rows.values()
    assert str(row.entity_id) == good["studentId"]
    assert row.payload["mode"] == "nightly" and row.requested_by is None
    assert row.cost_usd == batch_cost_usd(TIERS["sonnet"], 1200, 800)
    assert row.cost_usd == pytest.approx(cost_usd(TIERS["sonnet"], 1200, 800) / 2)  # type: ignore[operator]


def test_one_pupils_consent_refusal_does_not_lose_the_others(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    kept, withdrawn = pupil(), pupil()
    batches: FakeBatches = claude.messages.batches  # type: ignore[attr-defined]
    batches.results_by_id = {
        kept["studentId"]: ("succeeded", message(reading_json())),
        withdrawn["studentId"]: ("succeeded", message(reading_json())),
    }
    original = store.write

    async def write(request: Any, output: Any, request_id: str) -> Any:
        if str(request.entity_id) == withdrawn["studentId"]:
            raise StoreError("refused", "Parental consent ... has been withdrawn", 422)
        return await original(request, output, request_id)

    store.write = write  # type: ignore[method-assign]
    body = collect(client, [kept, withdrawn]).json()
    outcome = {o["studentId"]: o for o in body["outcomes"]}
    assert outcome[kept["studentId"]]["proposalId"]
    assert outcome[withdrawn["studentId"]]["error"] == "refused"
    assert len(store.rows) == 1


def test_a_batch_the_service_does_not_know_is_failed(
    client: TestClient, claude: FakeClaude
) -> None:
    import anthropic
    import httpx2

    async def gone(batch_id: str) -> Any:
        request = httpx2.Request("GET", "https://api.anthropic.com/v1/messages/batches/x")
        raise anthropic.NotFoundError(
            "not found", response=httpx2.Response(404, request=request), body=None
        )

    claude.messages.batches.retrieve = gone  # type: ignore[attr-defined]
    body = collect(client, [pupil()]).json()
    assert body["state"] == "failed"


# ----------------------------------------------------------- the fake model


@pytest.mark.anyio
async def test_the_fake_model_is_labelled_and_its_batches_are_already_over() -> None:
    from ai_gateway.contract import PupilFacts
    from ai_gateway.readings import ReadingAsk, validate

    fake = FakeReadingModel()
    ask = ReadingAsk(PupilFacts.model_validate({"figures": figures()}))
    drafted = await fake.read(ask, TIERS["sonnet"])
    assert drafted.model == "fake/reading-1"
    assert validate(drafted, ask).strengths
    batch_id = await fake.submit([("a", ask)], TIERS["sonnet"])
    assert batch_id.startswith("fake_")
    poll = await fake.poll(batch_id, [("a", ask)])
    assert poll.state == "ended" and "a" in poll.results


def test_without_the_service_the_routes_say_so(store: MemoryStore) -> None:
    app = create_app(make_settings(), store, FakeModel())
    with TestClient(app, raise_server_exceptions=False) as c:
        response = c.post(
            "/v1/readings/read",
            json={"tenantId": str(TENANT), **pupil()},
            headers=AUTH,
        )
        assert response.status_code == 503
