"""Reading a marked answer sheet: the add-on, the read, the review, and every refusal.

No test here reaches a real model or needs a key. Claude is the real
AnthropicSheetModel - the SDK call with the page as an image block, its
error mapping, its stop reasons - driven through a fake client that returns
what the API would or raises what the SDK would. The add-on and the store are
in memory; test_sheets_postgres.py files a read against Postgres, where the
consent trigger and row level security are.
"""

from __future__ import annotations

import base64
import json
import uuid
from collections.abc import Callable, Iterator
from types import SimpleNamespace
from typing import Any

import anthropic
import httpx2
import pytest
from fastapi.testclient import TestClient

from ai_gateway.bank import Addon
from ai_gateway.main import create_app
from ai_gateway.models import FakeModel
from ai_gateway.sheets import (
    CONFIDENCE_FLOOR,
    AnthropicSheetModel,
    FakeSheetModel,
    SheetService,
)
from ai_gateway.tiers import PRICES_PER_MTOK, TIERS
from tests.conftest import TOKEN, MemoryStore, make_settings

TENANT = uuid.uuid4()
PAPER = uuid.uuid4()
STUDENT = uuid.uuid4()
SCAN = uuid.uuid4()
AUTH = {"authorization": f"Bearer {TOKEN}"}
#: A tiny JPEG's worth of bytes: the model is fake, so only the encoding matters.
PAGE = base64.b64encode(b"\xff\xd8\xff\xe0" + b"\x00" * 64).decode()
QUESTIONS = [("1", 5.0), ("2", 5.0), ("3", 10.0)]


class MemoryAddons:
    def __init__(self) -> None:
        self.row: Addon | None = Addon(enabled=True, tier="auto")

    async def addon(self, tenant_id: uuid.UUID) -> Addon | None:
        return self.row if tenant_id == TENANT else None


class FakeMessages:
    """client.beta.messages: records each call, answers per model from a script."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.answer: Any = None

    async def create(self, **params: Any) -> Any:
        self.calls.append(params)
        answer = self.answer
        if isinstance(answer, dict):
            answer = answer[params["model"]]
        if isinstance(answer, BaseException):
            raise answer
        if callable(answer):
            return answer(params)
        return answer


class FakeClaude:
    def __init__(self) -> None:
        self.messages = FakeMessages()
        self.beta = SimpleNamespace(messages=self.messages)


def message(
    body: dict[str, Any] | str,
    *,
    model: str,
    stop_reason: str = "end_turn",
    tokens: tuple[int, int] = (2000, 300),
) -> Any:
    text = body if isinstance(body, str) else json.dumps(body)
    return SimpleNamespace(
        content=[SimpleNamespace(type="text", text=text)],
        stop_reason=stop_reason,
        model=model,
        usage=SimpleNamespace(input_tokens=tokens[0], output_tokens=tokens[1]),
    )


def read(
    marks: dict[str, float | None],
    *,
    confidence: dict[str, float] | None = None,
    written_total: float | None = None,
) -> dict[str, Any]:
    confidence = confidence or {}
    return {
        "questions": [
            {
                "number": n,
                "marks": m,
                "confidence": confidence.get(n, 0.97),
                "region": {"page": 1, "x": 0.82, "y": 0.1 * (i + 1), "width": 0.1, "height": 0.05},
            }
            for i, (n, m) in enumerate(marks.items())
        ],
        "writtenTotal": written_total,
        "writtenTotalConfidence": 0.95,
    }


SURE = read({"1": 4, "2": 3.5, "3": 8}, written_total=15.5)


def answers(body: dict[str, Any]) -> Callable[[dict[str, Any]], Any]:
    return lambda params: message(body, model=params["model"])


def sheet_body(**overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "tenantId": str(TENANT),
        "paperId": str(PAPER),
        "studentId": str(STUDENT),
        "scanId": str(SCAN),
        "subjectName": "Mathematics",
        "totalMarks": 20,
        "questions": [{"number": n, "maxMarks": m} for n, m in QUESTIONS],
        "image": {"mediaType": "image/jpeg", "data": PAGE},
        "requestedBy": str(uuid.uuid4()),
    }
    body.update(overrides)
    return body


@pytest.fixture
def addons() -> MemoryAddons:
    return MemoryAddons()


@pytest.fixture
def claude() -> FakeClaude:
    c = FakeClaude()
    c.messages.answer = answers(SURE)
    return c


@pytest.fixture
def client(store: MemoryStore, addons: MemoryAddons, claude: FakeClaude) -> Iterator[TestClient]:
    service = SheetService(addons, store, AnthropicSheetModel(30, client=claude))
    app = create_app(make_settings(), store, FakeModel(), sheets=service)
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


def post(client: TestClient, **overrides: Any) -> Any:
    return client.post("/v1/sheets/read", json=sheet_body(**overrides), headers=AUTH)


# ------------------------------------------------------------ a clean read


def test_a_clear_sheet_is_one_ocr_proposal_with_marks_regions_and_cost(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    r = post(client)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["confirmRequired"] is True
    p = body["proposal"]
    assert p["kind"] == "ocr"
    assert p["entityType"] == "exam_paper" and p["entityId"] == str(PAPER)
    assert p["status"] == "proposed"
    assert p["model"] == "anthropic/claude-haiku-5-5"
    payload = p["payload"]
    assert payload["studentId"] == str(STUDENT) and payload["scanId"] == str(SCAN)
    assert [q["marks"] for q in payload["questions"]] == [4, 3.5, 8]
    assert payload["questions"][0]["region"] == {
        "page": 1,
        "x": 0.82,
        "y": 0.1,
        "width": 0.1,
        "height": 0.05,
    }
    assert payload["readTotal"] == 15.5 and payload["writtenTotal"] == 15.5
    assert payload["totalMismatch"] is False
    assert payload["review"] == {"needed": False, "questions": [], "reasons": []}
    # Needs no review, so the read stands as a mark the applier can enter.
    assert payload["marks"] == 15.5
    # Tokens and list price, so this month's cap counts it.
    haiku_in, haiku_out = PRICES_PER_MTOK[TIERS["haiku"]]
    assert p["inputTokens"] == 2000 and p["outputTokens"] == 300
    assert p["costUsd"] == pytest.approx((2000 * haiku_in + 300 * haiku_out) / 1e6)
    # Evidence: one region per question, pointing at the scan, weighted by confidence.
    regions = [e for e in p["evidence"] if e["signal"] == "ocr_region"]
    assert len(regions) == 3 and all(e["entityId"] == str(SCAN) for e in regions)
    assert p["confidence"] == pytest.approx(0.97)
    assert len(store.rows) == 1


def test_the_page_goes_to_claude_as_an_image_block_with_structured_output(
    client: TestClient, claude: FakeClaude
) -> None:
    assert post(client).status_code == 201
    params = claude.messages.calls[0]
    content = params["messages"][0]["content"]
    assert content[0] == {
        "type": "image",
        "source": {"type": "base64", "media_type": "image/jpeg", "data": PAGE},
    }
    assert content[1]["type"] == "text"
    asked = json.loads(content[1]["text"])
    assert asked["questions"] == [{"number": n, "maxMarks": m} for n, m in QUESTIONS]
    assert params["output_config"]["format"]["type"] == "json_schema"
    assert params["model"] == "claude-haiku-5-5"
    # Haiku has no server-side fallback; Sonnet and Opus do (below).
    assert "fallbacks" not in params


def test_a_pdf_scan_goes_as_a_document_block(client: TestClient, claude: FakeClaude) -> None:
    pdf = base64.b64encode(b"%PDF-1.7 a scanned page").decode()
    assert post(client, image={"mediaType": "application/pdf", "data": pdf}).status_code == 201
    block = claude.messages.calls[0]["messages"][0]["content"][0]
    assert block["type"] == "document"
    assert block["source"]["media_type"] == "application/pdf"


def test_the_same_idempotency_key_answers_with_the_read_on_file(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    first = post(client, idempotencyKey="scan-1")
    again = post(client, idempotencyKey="scan-1")
    assert first.status_code == 201 and again.status_code == 200
    assert again.json()["proposal"]["id"] == first.json()["proposal"]["id"]
    assert len(store.rows) == 1


# ------------------------------------------------------- the add-on refuses


def test_add_on_off_refuses_before_a_token_is_spent(
    client: TestClient, addons: MemoryAddons, store: MemoryStore, claude: FakeClaude
) -> None:
    addons.row = Addon(enabled=False, tier="auto")
    r = post(client)
    assert r.status_code == 403
    assert r.json()["error"] == "addon_disabled"
    assert claude.messages.calls == [] and store.rows == {}


def test_no_add_on_row_is_not_bought(
    client: TestClient, addons: MemoryAddons, claude: FakeClaude
) -> None:
    addons.row = None
    r = post(client)
    assert r.status_code == 403 and r.json()["error"] == "addon_disabled"
    assert claude.messages.calls == []


def test_cap_reached_refuses_before_a_token_is_spent(
    client: TestClient, addons: MemoryAddons, store: MemoryStore, claude: FakeClaude
) -> None:
    addons.row = Addon(enabled=True, tier="auto", cap_usd=5.0, spent_usd=5.0)
    r = post(client)
    assert r.status_code == 403
    assert r.json()["error"] == "addon_cap_reached"
    assert "US$5.00" in r.json()["message"]
    assert claude.messages.calls == [] and store.rows == {}


# ------------------------------------------------- malformed output refused


@pytest.mark.parametrize(
    ("answer", "says"),
    [
        ("this is not json", "expected shape"),
        (json.dumps({"questions": []}), "expected shape"),
        (json.dumps({**SURE, "extra": 1}), "expected shape"),
        (json.dumps(read({"1": 4, "2": 3})), "did not read question(s) 3"),
        (json.dumps(read({"1": 4, "2": 3, "3": 8, "9": 1})), "not on this paper"),
        (json.dumps(read({"1": 6, "2": 3, "3": 8})), "out of 5"),
        (json.dumps(read({"1": 4.3, "2": 3, "3": 8})), "not a mark"),
        (
            json.dumps(
                {
                    **SURE,
                    "questions": [
                        {
                            **SURE["questions"][0],
                            "region": {"page": 1, "x": 1.5, "y": 0, "width": 0.1, "height": 0.1},
                        },
                        *SURE["questions"][1:],
                    ],
                }
            ),
            "expected shape",
        ),
        (
            json.dumps(
                {**SURE, "questions": [{**q, "confidence": 1.4} for q in SURE["questions"]]}
            ),
            "expected shape",
        ),
    ],
)
def test_malformed_model_output_is_refused_and_nothing_is_filed(
    client: TestClient, store: MemoryStore, claude: FakeClaude, answer: str, says: str
) -> None:
    claude.messages.answer = lambda params: message(answer, model=params["model"])
    r = post(client)
    assert r.status_code == 502, r.text
    assert r.json()["error"] == "invalid_model_output"
    assert says in r.json()["message"]
    assert store.rows == {}


def test_a_question_read_twice_is_refused(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    twice = read({"1": 4, "2": 3, "3": 8})
    twice["questions"].append(twice["questions"][0])
    claude.messages.answer = answers(twice)
    r = post(client)
    assert r.status_code == 502 and "twice" in r.json()["message"]
    assert store.rows == {}


@pytest.mark.parametrize(
    ("stop_reason", "code"), [("refusal", "model_refused"), ("max_tokens", "invalid_model_output")]
)
def test_a_refusal_or_a_cut_off_answer_files_nothing(
    client: TestClient, store: MemoryStore, claude: FakeClaude, stop_reason: str, code: str
) -> None:
    claude.messages.answer = lambda params: message(
        SURE, model=params["model"], stop_reason=stop_reason
    )
    r = post(client)
    assert r.status_code == 502 and r.json()["error"] == code
    assert store.rows == {}


def test_sdk_errors_map_to_gateway_statuses(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    request = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    claude.messages.answer = anthropic.APITimeoutError(request=request)
    assert post(client).status_code == 504
    claude.messages.answer = anthropic.APIConnectionError(request=request)
    assert post(client).status_code == 502
    assert store.rows == {}


def test_bytes_that_are_not_base64_or_an_oversized_image_are_refused(
    client: TestClient, claude: FakeClaude
) -> None:
    r = post(client, image={"mediaType": "image/jpeg", "data": "not base64 at all!"})
    assert r.status_code == 422
    big = base64.b64encode(b"\xff" * (5 * 1024 * 1024 + 1)).decode()
    r = post(client, image={"mediaType": "image/png", "data": big})
    assert r.status_code == 413 and r.json()["error"] == "image_too_large"
    r = post(client, image={"mediaType": "image/gif", "data": PAGE})
    assert r.status_code == 422
    assert claude.messages.calls == []


def test_the_service_answers_the_api_only(client: TestClient) -> None:
    r = client.post("/v1/sheets/read", json=sheet_body())
    assert r.status_code == 401


# ------------------------------------------------ the review queue's input


def test_low_confidence_fields_are_routed_to_review_and_escalated_under_auto(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    """Haiku is unsure of Q2; Sonnet reads it again, still unsure; Opus settles nothing more."""
    unsure = read({"1": 4, "2": 3, "3": 8}, confidence={"2": 0.4}, written_total=15)
    claude.messages.answer = {
        TIERS["haiku"]: lambda p: message(unsure, model=p["model"], tokens=(2000, 300)),
        TIERS["sonnet"]: lambda p: message(unsure, model=p["model"], tokens=(2100, 320)),
        TIERS["opus"]: lambda p: message(
            read({"1": 4, "2": 3, "3": 8}, confidence={"2": 0.6}, written_total=15),
            model=p["model"],
            tokens=(2200, 340),
        ),
    }
    r = post(client)
    assert r.status_code == 201, r.text
    assert [c["model"] for c in claude.messages.calls] == [
        TIERS["haiku"],
        TIERS["sonnet"],
        TIERS["opus"],
    ]
    # Sonnet and Opus carry the server-side refusal fallback.
    assert claude.messages.calls[1]["fallbacks"] == "default"
    p = r.json()["proposal"]
    assert p["model"] == "anthropic/claude-opus-5-5"
    payload = p["payload"]
    assert payload["review"]["needed"] is True
    assert payload["review"]["questions"] == ["2"]
    assert "Question 2: read 3 at 60% confidence." in payload["review"]["reasons"]
    assert [q["needsReview"] for q in payload["questions"]] == [False, True, False]
    # A flagged read is not a mark until the teacher answers the flag.
    assert "marks" not in payload
    assert payload["readTotal"] == 15
    assert [r["outcome"] for r in payload["reads"]] == ["unsure", "unsure", "unsure"]
    assert payload["confidenceFloor"] == CONFIDENCE_FLOOR
    # Every read was paid for, so every read is on the bill.
    expected = sum(
        (i * PRICES_PER_MTOK[m][0] + o * PRICES_PER_MTOK[m][1]) / 1e6
        for m, (i, o) in [
            (TIERS["haiku"], (2000, 300)),
            (TIERS["sonnet"], (2100, 320)),
            (TIERS["opus"], (2200, 340)),
        ]
    )
    assert p["inputTokens"] == 6300 and p["outputTokens"] == 960
    assert p["costUsd"] == pytest.approx(expected, abs=1e-6)
    assert any(e["signal"] == "ocr_escalated" for e in p["evidence"])


def test_escalation_stops_once_a_rung_is_sure(client: TestClient, claude: FakeClaude) -> None:
    claude.messages.answer = {
        TIERS["haiku"]: lambda p: message(
            read({"1": None, "2": 3, "3": 8}, confidence={"1": 0.1}), model=p["model"]
        ),
        TIERS["sonnet"]: answers(SURE),
    }
    r = post(client)
    assert r.status_code == 201
    assert [c["model"] for c in claude.messages.calls] == [TIERS["haiku"], TIERS["sonnet"]]
    payload = r.json()["proposal"]["payload"]
    assert payload["review"]["needed"] is False and payload["marks"] == 15.5


@pytest.mark.parametrize("tier", ["haiku", "sonnet", "opus"])
def test_a_fixed_tier_never_escalates(
    client: TestClient, addons: MemoryAddons, claude: FakeClaude, tier: str
) -> None:
    addons.row = Addon(enabled=True, tier=tier)
    claude.messages.answer = answers(read({"1": 4, "2": 3, "3": 8}, confidence={"3": 0.2}))
    r = post(client)
    assert r.status_code == 201
    assert [c["model"] for c in claude.messages.calls] == [TIERS[tier]]
    assert r.json()["proposal"]["payload"]["review"]["questions"] == ["3"]


def test_the_cap_stops_escalation_mid_sheet(
    client: TestClient, addons: MemoryAddons, claude: FakeClaude
) -> None:
    # Under the cap to start; Haiku's read takes the month over it.
    addons.row = Addon(enabled=True, tier="auto", cap_usd=1.0, spent_usd=0.9999)
    claude.messages.answer = answers(read({"1": 4, "2": 3, "3": 8}, confidence={"1": 0.3}))
    r = post(client)
    assert r.status_code == 201
    assert len(claude.messages.calls) == 1
    assert r.json()["proposal"]["payload"]["review"]["needed"] is True


def test_a_failed_escalation_keeps_the_read_below_it(
    client: TestClient, claude: FakeClaude
) -> None:
    unsure = read({"1": 4, "2": 3, "3": 8}, confidence={"1": 0.3}, written_total=15)
    claude.messages.answer = {
        TIERS["haiku"]: answers(unsure),
        TIERS["sonnet"]: lambda p: message("garbage", model=p["model"]),
    }
    r = post(client)
    assert r.status_code == 201
    p = r.json()["proposal"]
    assert p["model"] == "anthropic/claude-haiku-5-5"
    assert [x["outcome"] for x in p["payload"]["reads"]] == ["unsure", "invalid_model_output"]
    # The garbage was paid for too.
    assert p["inputTokens"] == 4000


def test_an_unread_mark_is_flagged_and_there_is_no_total(
    client: TestClient, addons: MemoryAddons, claude: FakeClaude
) -> None:
    addons.row = Addon(enabled=True, tier="haiku")
    claude.messages.answer = answers(
        read({"1": 4, "2": None, "3": 8}, confidence={"2": 0.0}, written_total=15)
    )
    payload = post(client).json()["proposal"]["payload"]
    assert payload["questions"][1]["marks"] is None
    assert payload["readTotal"] is None and "marks" not in payload
    assert "Question 2: no legible mark." in payload["review"]["reasons"]
    # A total cannot disagree with questions that are not all read.
    assert payload["totalMismatch"] is False


def test_a_total_mismatch_is_flagged_for_review(
    client: TestClient, addons: MemoryAddons, claude: FakeClaude
) -> None:
    addons.row = Addon(enabled=True, tier="haiku")
    claude.messages.answer = answers(read({"1": 4, "2": 3, "3": 8}, written_total=16))
    p = post(client).json()["proposal"]
    payload = p["payload"]
    assert payload["totalMismatch"] is True
    assert payload["review"]["needed"] is True
    assert payload["review"]["questions"] == []
    assert payload["review"]["reasons"] == [
        "The total written on the sheet is 16; the questions read come to 15."
    ]
    assert "marks" not in payload
    assert any(e["signal"] == "ocr_total" for e in p["evidence"])


def test_questions_over_the_papers_total_are_flagged(
    client: TestClient, addons: MemoryAddons, claude: FakeClaude
) -> None:
    addons.row = Addon(enabled=True, tier="haiku")
    claude.messages.answer = answers(read({"1": 5, "2": 5, "3": 10}))
    payload = post(client, totalMarks=15).json()["proposal"]["payload"]
    assert payload["totalMismatch"] is True and "marks" not in payload


def test_the_fake_reader_is_labelled_and_costs_nothing() -> None:
    import asyncio

    from ai_gateway.sheets import SheetAsk, validate

    ask = SheetAsk("Maths", 20, tuple(QUESTIONS), "image/jpeg", PAGE)
    raw = asyncio.run(FakeSheetModel().read(ask, "ignored"))
    assert raw.model.startswith("fake/")
    assert [q.marks for q in validate(raw, ask).questions] == [5.0, 5.0, 10.0]
