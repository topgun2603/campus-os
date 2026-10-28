"""Drafting a paper: the bank first, Claude for the gaps, and every refusal.

No test here reaches a real model or needs a key. Claude is the real
AnthropicPaperModel - the SDK call, its error mapping, its stop reasons -
driven through a fake client that returns what the API would or raises what
the SDK would. The bank and the store are in memory; test_paper_postgres.py
runs retrieval and the write against Postgres under row level security.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from types import SimpleNamespace
from typing import Any

import anthropic
import httpx2
import pytest
from fastapi.testclient import TestClient

from ai_gateway.bank import Addon, BankItem, BankQuery
from ai_gateway.contract import PaperRequest
from ai_gateway.embeddings import FakeEmbedder
from ai_gateway.main import create_app
from ai_gateway.models import FakeModel
from ai_gateway.papers import (
    AnthropicPaperModel,
    PaperService,
    cost_usd,
    model_for,
    plan,
)
from ai_gateway.tiers import LADDER, PRICES_PER_MTOK, TIERS, tier_for
from ai_gateway.tiers import model_for as tier_model_for
from tests.conftest import TOKEN, MemoryStore, make_settings

TENANT = uuid.uuid4()
SUBJECT = uuid.uuid4()
PAPER = uuid.uuid4()
AUTH = {"authorization": f"Bearer {TOKEN}"}


class MemoryBank:
    """The bank as the gateway sees it: approved items, an add-on row."""

    def __init__(self) -> None:
        self.addon_row: Addon | None = Addon(enabled=True, tier=None)
        self.items: list[BankItem] = []
        self.queries: list[BankQuery] = []

    async def addon(self, tenant_id: uuid.UUID) -> Addon | None:
        return self.addon_row if tenant_id == TENANT else None

    async def candidates(self, query: BankQuery) -> list[BankItem]:
        self.queries.append(query)
        if query.tenant_id != TENANT or query.subject_id != SUBJECT:
            return []
        return [
            i
            for i in self.items
            if i.id not in query.exclude
            and i.question_type in query.question_types
            and (query.chapter is None or i.chapter.lower() == query.chapter.lower())
        ]

    async def skipped(self, tenant_id: uuid.UUID, subject_id: uuid.UUID) -> int:
        return 3


def bank_item(chapter: str, difficulty: str, marks: int, kind: str = "short") -> BankItem:
    return BankItem(
        id=uuid.uuid4(),
        chapter=chapter,
        topic=None,
        question_type=kind,
        difficulty=difficulty,
        marks=marks,
        prompt=f"A {difficulty} bank question on {chapter}.",
        similarity=0.9,
    )


class FakeMessages:
    """client.beta.messages: records each call, answers from a script."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.answer: Any = None

    async def create(self, **params: Any) -> Any:
        self.calls.append(params)
        if isinstance(self.answer, BaseException):
            raise self.answer
        if callable(self.answer):
            return self.answer(params)
        return self.answer


class FakeClaude:
    def __init__(self) -> None:
        self.messages = FakeMessages()
        self.beta = SimpleNamespace(messages=self.messages)


def message(text: str, stop_reason: str = "end_turn", model: str = "claude-sonnet-5-5") -> Any:
    return SimpleNamespace(
        content=[SimpleNamespace(type="text", text=text)],
        stop_reason=stop_reason,
        model=model,
        usage=SimpleNamespace(input_tokens=1200, output_tokens=800),
    )


def fills_every_gap(params: dict[str, Any]) -> Any:
    """What a well-behaved model answers: one short question per gap, exact marks."""
    asked = json.loads(params["messages"][0]["content"])
    return message(
        json.dumps(
            {
                "questions": [
                    {
                        "gap": g["gap"],
                        "questionType": "short",
                        "marks": g["marks"],
                        "prompt": f"Explain a {g['difficulty']} idea in {g['chapter']}.",
                        "options": [],
                        "answerKey": "A model answer.",
                    }
                    for g in asked["gaps"]
                ]
            }
        ),
        model=params["model"],
    )


def paper_body(**overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "tenantId": str(TENANT),
        "paperId": str(PAPER),
        "subjectId": str(SUBJECT),
        "subjectName": "Mathematics",
        "blueprint": {
            "totalMarks": 20,
            "easyPct": 30,
            "mediumPct": 50,
            "hardPct": 20,
            "chapterWeightage": {"Algebra": 50, "Geometry": 50},
            "questionTypes": ["mcq", "short"],
        },
        "locked": [],
        "itemIds": [],
        "requestedBy": str(uuid.uuid4()),
    }
    body.update(overrides)
    return body


def a_full_bank() -> list[BankItem]:
    """Covers most of a 20-mark paper: everything but Geometry's hard marks."""
    return [
        bank_item("Algebra", "easy", 3),
        bank_item("Algebra", "medium", 5),
        bank_item("Algebra", "hard", 2),
        bank_item("Geometry", "easy", 3),
        bank_item("Geometry", "medium", 5),
    ]


@pytest.fixture
def bank() -> MemoryBank:
    b = MemoryBank()
    b.items = a_full_bank()
    return b


@pytest.fixture
def claude() -> FakeClaude:
    c = FakeClaude()
    c.messages.answer = fills_every_gap
    return c


@pytest.fixture
def client(store: MemoryStore, bank: MemoryBank, claude: FakeClaude) -> Iterator[TestClient]:
    service = PaperService(bank, store, FakeEmbedder(), AnthropicPaperModel(30, client=claude))
    app = create_app(make_settings(), store, FakeModel(), service)
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


def generate(client: TestClient, **overrides: Any) -> Any:
    return client.post("/v1/papers/generate", json=paper_body(**overrides), headers=AUTH)


# --------------------------------------------------------------- the plan


def test_the_plan_spends_exactly_the_marks_the_locked_questions_leave() -> None:
    request = PaperRequest.model_validate(
        paper_body(locked=[{"itemId": str(uuid.uuid4()), "marks": 3}])
    )
    slots = plan(request)
    assert sum(s.marks for s in slots) == 17
    assert {s.chapter for s in slots} == {"Algebra", "Geometry"}
    assert all(s.marks > 0 for s in slots)


def test_auto_starts_at_the_floor_for_the_work_and_escalates_one_rung_at_a_time() -> None:
    """The rule written in tiers.py (S4-API-03), case by case."""
    # Papers: Sonnet, and drafting never escalates past what it is asked.
    assert tier_for("auto", "paper") == "sonnet"
    assert tier_for("auto", "paper", 1) == "opus"
    # Answer sheets: Haiku first; unsure goes to Sonnet; still unclear to Opus.
    assert tier_for("auto", "answer_sheet") == "haiku"
    assert tier_for("auto", "answer_sheet", 1) == "sonnet"
    assert tier_for("auto", "answer_sheet", 2) == "opus"
    # Never past Opus.
    assert tier_for("auto", "answer_sheet", 9) == "opus"
    # A kind of work nobody has placed runs at the default.
    assert tier_for("auto", "something_new") == "sonnet"
    # A fixed tier is the school's choice and is never escalated.
    for fixed in ("haiku", "sonnet", "opus"):
        assert tier_for(fixed, "answer_sheet", 2) == fixed
    assert tier_for(None, "answer_sheet", 2) == "sonnet"
    assert tier_model_for("auto", "answer_sheet", 1) == "claude-sonnet-5-5"
    with pytest.raises(ValueError):
        tier_for("auto", "paper", -1)
    # The ladder is cheapest first, by list price.
    prices = [PRICES_PER_MTOK[TIERS[t]] for t in LADDER]
    assert prices == sorted(prices)


def test_tiers_name_models_and_sonnet_is_the_default() -> None:
    assert model_for(None) == "claude-sonnet-5-5"
    assert model_for("auto") == "claude-sonnet-5-5"
    assert model_for("haiku") == "claude-haiku-5-5"
    assert model_for("opus") == "claude-opus-5-5"
    assert cost_usd("claude-sonnet-5-5", 1_000_000, 100_000) == 3.0
    assert cost_usd("somebody-else", 10, 10) is None


# ------------------------------------------------------------ the happy path


def test_a_draft_is_the_bank_first_and_claude_for_the_gap(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    response = generate(client)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["confirmRequired"] is True
    proposal = body["proposal"]
    assert proposal["kind"] == "paper"
    assert proposal["entityType"] == "exam_paper"
    assert proposal["entityId"] == str(PAPER)
    assert proposal["status"] == "proposed"

    payload = proposal["payload"]
    assert payload["fromBank"] == 5
    assert payload["generated"] >= 1
    assert sum(i["marks"] for i in payload["items"]) == 20
    generated = [i for i in payload["items"] if i["source"] == "generated"]
    assert {(i["chapter"], i["difficulty"]) for i in generated} == {("Geometry", "hard")}
    assert payload["blueprintMatch"]["overallPct"] == 100.0
    assert payload["retiredSkipped"] == 3

    # Only the gap went to the model, which the school's default tier names.
    (call,) = claude.messages.calls
    assert call["model"] == "claude-sonnet-5-5"
    assert call["output_config"]["format"]["type"] == "json_schema"
    assert call["fallbacks"] == "default"
    asked = json.loads(call["messages"][0]["content"])
    assert [(g["chapter"], g["difficulty"]) for g in asked["gaps"]] == [("Geometry", "hard")]

    # Tokens and list price on the proposal.
    assert proposal["model"] == "anthropic/claude-sonnet-5-5"
    assert proposal["inputTokens"] == 1200
    assert proposal["outputTokens"] == 800
    assert proposal["costUsd"] == pytest.approx(0.0104)

    signals = [e["signal"] for e in proposal["evidence"]]
    assert signals.count("bank_item") == 5
    assert "bank_gap" in signals and "blueprint_match" in signals


@pytest.mark.parametrize(
    ("tier", "model", "fallback"),
    [("opus", "claude-opus-5-5", True), ("haiku", "claude-haiku-5-5", False)],
)
def test_the_school_chooses_the_model(
    client: TestClient, bank: MemoryBank, claude: FakeClaude, tier: str, model: str, fallback: bool
) -> None:
    bank.addon_row = Addon(enabled=True, tier=tier)
    response = generate(client)
    assert response.status_code == 201, response.text
    (call,) = claude.messages.calls
    assert call["model"] == model
    assert ("fallbacks" in call) is fallback
    assert response.json()["proposal"]["model"] == f"anthropic/{model}"


def test_a_bank_that_covers_the_blueprint_needs_no_model(
    client: TestClient, bank: MemoryBank, claude: FakeClaude
) -> None:
    bank.items = [*a_full_bank(), bank_item("Geometry", "hard", 2)]
    response = generate(client)
    assert response.status_code == 201, response.text
    proposal = response.json()["proposal"]
    assert claude.messages.calls == []
    assert proposal["payload"]["generated"] == 0
    assert proposal["model"] == "bank/fake/hash-768"
    assert proposal["inputTokens"] is None and proposal["costUsd"] is None


def test_locked_bank_questions_are_not_drawn_again(client: TestClient, bank: MemoryBank) -> None:
    kept = bank.items[0]
    blueprint = paper_body()["blueprint"]
    response = generate(
        client,
        # The locked question's 3 marks on top, so 20 are left to draw.
        blueprint={**blueprint, "totalMarks": 23},
        locked=[
            {
                "itemId": str(uuid.uuid4()),
                "marks": kept.marks,
                "bankItemId": str(kept.id),
                "chapter": kept.chapter,
                "difficulty": kept.difficulty,
            }
        ],
    )
    assert response.status_code == 201, response.text
    drawn = {i.get("bankItemId") for i in response.json()["proposal"]["payload"]["items"]}
    assert str(kept.id) not in drawn
    assert all(kept.id in q.exclude for q in bank.queries)


# ---------------------------------------------------------------- refusals


@pytest.mark.parametrize("addon", [None, Addon(enabled=False, tier="opus")])
def test_the_add_on_off_is_refused_before_anything_is_spent(
    client: TestClient, store: MemoryStore, bank: MemoryBank, claude: FakeClaude, addon: Any
) -> None:
    bank.addon_row = addon
    response = generate(client)
    assert response.status_code == 403
    assert response.json()["error"] == "addon_disabled"
    assert "add-on" in response.json()["message"]
    assert claude.messages.calls == [] and bank.queries == []
    assert store.rows == {}


@pytest.mark.parametrize("spent", [5.0, 7.25])
def test_a_reached_cap_is_refused_before_anything_is_spent(
    client: TestClient,
    store: MemoryStore,
    bank: MemoryBank,
    claude: FakeClaude,
    spent: float,
) -> None:
    # S4-API-03: at the cap or past it (a call that overshot), the next is refused.
    bank.addon_row = Addon(enabled=True, tier="opus", cap_usd=5.0, spent_usd=spent)
    response = generate(client)
    assert response.status_code == 403
    body = response.json()
    assert body["error"] == "addon_cap_reached"
    assert "US$5.00" in body["message"] and "cap" in body["message"]
    assert claude.messages.calls == [] and bank.queries == []
    assert store.rows == {}


def test_under_the_cap_drafts(
    client: TestClient, store: MemoryStore, bank: MemoryBank, claude: FakeClaude
) -> None:
    bank.addon_row = Addon(enabled=True, tier=None, cap_usd=5.0, spent_usd=4.99)
    claude.messages.answer = fills_every_gap
    assert generate(client).status_code == 201


def test_another_schools_bank_is_empty_so_its_draft_is_refused(
    client: TestClient, store: MemoryStore, bank: MemoryBank
) -> None:
    # The bank answers for TENANT's subject only; another subject id (another
    # school's, say) reads nothing, and nothing is drafted from nothing.
    bank.addon_row = Addon(enabled=True, tier=None)
    response = generate(client, subjectId=str(uuid.uuid4()))
    assert response.status_code == 422
    assert response.json()["error"] == "bank_too_small"
    assert store.rows == {}


def test_a_bank_too_small_for_the_blueprint_is_refused_before_the_model_runs(
    client: TestClient, store: MemoryStore, bank: MemoryBank, claude: FakeClaude
) -> None:
    bank.items = [bank_item("Algebra", "easy", 3)]
    response = generate(client)
    assert response.status_code == 422
    body = response.json()
    assert body["error"] == "bank_too_small"
    assert "3 of the 20 marks" in body["message"]
    assert claude.messages.calls == []
    assert store.rows == {}


@pytest.mark.parametrize(
    ("locked_marks", "code"), [(21, "locked_exceed_total"), (20, "nothing_to_fill")]
)
def test_locked_questions_that_leave_nothing_or_less_are_refused(
    client: TestClient, locked_marks: int, code: str
) -> None:
    response = generate(client, locked=[{"itemId": str(uuid.uuid4()), "marks": locked_marks}])
    assert response.status_code == 422
    assert response.json()["error"] == code


def _request() -> httpx2.Request:
    return httpx2.Request("POST", "https://api.anthropic.com/v1/messages")


@pytest.mark.parametrize(
    ("raised", "status", "code"),
    [
        (lambda: anthropic.APITimeoutError(request=_request()), 504, "model_timeout"),
        (
            lambda: anthropic.InternalServerError(
                "overloaded",
                response=httpx2.Response(529, request=_request()),
                body=None,
            ),
            502,
            "model_unavailable",
        ),
        (lambda: anthropic.APIConnectionError(request=_request()), 502, "model_unavailable"),
    ],
)
def test_a_model_error_or_timeout_files_nothing(
    client: TestClient, store: MemoryStore, claude: FakeClaude, raised: Any, status: int, code: str
) -> None:
    claude.messages.answer = raised()
    response = generate(client)
    assert response.status_code == status, response.text
    assert response.json()["error"] == code
    assert store.rows == {}


def _one(**question: Any) -> str:
    q = {
        "gap": 0,
        "questionType": "short",
        "marks": 2,
        "prompt": "Prove the angles of a triangle sum to 180 degrees.",
        "options": [],
        "answerKey": "By parallel lines.",
    }
    q.update(question)
    return json.dumps({"questions": [q]})


@pytest.mark.parametrize(
    ("text", "why"),
    [
        ("Here are your questions!", "not json"),
        (json.dumps({"questions": []}), "no questions"),
        (json.dumps({"items": []}), "wrong top-level shape"),
        (_one(difficulty="hard"), "a field the schema does not have"),
        (_one(marks=1), "marks that do not fill the gap"),
        (_one(gap=4), "a gap nobody asked for"),
        (_one(questionType="long"), "a type the blueprint forbids"),
        (_one(questionType="mcq"), "a multiple-choice question without options"),
        (_one(options=["a", "b"]), "options on a short answer"),
        (_one(prompt=""), "an empty question"),
    ],
)
def test_malformed_model_output_is_rejected_and_nothing_is_filed(
    client: TestClient, store: MemoryStore, claude: FakeClaude, text: str, why: str
) -> None:
    claude.messages.answer = message(text)
    response = generate(client)
    assert response.status_code == 502, f"{why}: {response.text}"
    assert response.json()["error"] == "invalid_model_output", why
    assert store.rows == {}, why


@pytest.mark.parametrize("stop", ["refusal", "max_tokens"])
def test_a_refusal_or_a_truncated_answer_files_nothing(
    client: TestClient, store: MemoryStore, claude: FakeClaude, stop: str
) -> None:
    claude.messages.answer = message(_one(), stop_reason=stop)
    response = generate(client)
    assert response.status_code == 502
    assert store.rows == {}


def test_only_the_api_may_ask(client: TestClient) -> None:
    response = client.post("/v1/papers/generate", json=paper_body())
    assert response.status_code == 401


def test_a_retry_with_the_same_key_returns_the_first_draft(
    client: TestClient, store: MemoryStore
) -> None:
    first = generate(client, idempotencyKey="paper-retry-1")
    second = generate(client, idempotencyKey="paper-retry-1")
    assert first.status_code == 201 and second.status_code == 200
    assert first.json()["proposal"]["id"] == second.json()["proposal"]["id"]
    assert len(store.rows) == 1
