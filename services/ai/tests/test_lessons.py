"""A lesson's content made into notes and a quiz (S4-AI-07), and every refusal.

No test here reaches a real model or needs a key: Claude is the real
AnthropicLessonModel - the SDK call, its errors, its stop reasons - driven
through a fake client. The add-on and the store are in memory; the write
under row level security is test_lessons_postgres.py's.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from typing import Any

import anthropic
import httpx2
import pytest
from fastapi.testclient import TestClient

from ai_gateway.bank import Addon
from ai_gateway.lessons import AnthropicLessonModel, LessonService
from ai_gateway.main import create_app
from ai_gateway.models import FakeModel
from ai_gateway.tiers import TIERS, cost_usd
from tests.conftest import TOKEN, MemoryStore, make_settings
from tests.test_papers import FakeClaude, message

TENANT = uuid.uuid4()
LESSON = uuid.uuid4()
SUBJECT = uuid.uuid4()
AUTH = {"authorization": f"Bearer {TOKEN}"}


class MemoryAddons:
    """The add-on as the gateway reads it: one school's row, nobody else's."""

    def __init__(self) -> None:
        self.row: Addon | None = Addon(enabled=True, tier="auto")
        self.reads: list[uuid.UUID] = []

    async def addon(self, tenant_id: uuid.UUID) -> Addon | None:
        self.reads.append(tenant_id)
        return self.row if tenant_id == TENANT else None


def notes_json(**over: Any) -> str:
    body: dict[str, Any] = {
        "title": "Quadratic equations",
        "summary": "Solving ax^2 + bx + c = 0 by factorising and by the formula.",
        "sections": [
            {
                "chapter": "Quadratic Equations",
                "heading": "The discriminant",
                "points": ["b^2 - 4ac decides how many real roots there are."],
            }
        ],
        "keyTerms": [{"term": "Discriminant", "meaning": "b^2 - 4ac."}],
    }
    body.update(over)
    return json.dumps(body)


def question(**over: Any) -> dict[str, Any]:
    q: dict[str, Any] = {
        "chapter": "Quadratic Equations",
        "questionType": "mcq",
        "difficulty": "easy",
        "marks": 1,
        "prompt": "How many real roots when the discriminant is negative?",
        "options": ["None", "One", "Two"],
        "answer": "None",
        "explanation": "A negative discriminant has no real square root.",
    }
    q.update(over)
    return q


def quiz_json(*questions: dict[str, Any], count: int = 2) -> str:
    return json.dumps({"questions": list(questions) or [question() for _ in range(count)]})


class Script:
    """Answers the notes call and then the quiz call, by which schema was asked for."""

    def __init__(self) -> None:
        self.notes: Any = notes_json()
        self.quiz: Any = quiz_json()

    def __call__(self, params: dict[str, Any]) -> Any:
        schema = params["output_config"]["format"]["schema"]
        answer = self.notes if "sections" in schema["properties"] else self.quiz
        if isinstance(answer, BaseException):
            raise answer
        return answer if not isinstance(answer, str) else message(answer, model=params["model"])


@pytest.fixture
def addons() -> MemoryAddons:
    return MemoryAddons()


@pytest.fixture
def script() -> Script:
    return Script()


@pytest.fixture
def claude(script: Script) -> FakeClaude:
    c = FakeClaude()
    c.messages.answer = script
    return c


@pytest.fixture
def client(store: MemoryStore, addons: MemoryAddons, claude: FakeClaude) -> Iterator[TestClient]:
    service = LessonService(addons, store, AnthropicLessonModel(30, client=claude))
    app = create_app(make_settings(), store, FakeModel(), lessons=service)
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


def lesson_body(**over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "tenantId": str(TENANT),
        "lessonId": str(LESSON),
        "subjectId": str(SUBJECT),
        "subjectName": "Mathematics",
        "lessonTitle": "Quadratics, part 2",
        "source": "transcript",
        "content": "Today we look at the discriminant, b squared minus four a c.",
        "questionCount": 2,
        "questionTypes": ["mcq", "short"],
        "requestedBy": str(uuid.uuid4()),
    }
    body.update(over)
    return body


def ask(client: TestClient, **over: Any) -> Any:
    return client.post("/v1/lessons/notes-quiz", json=lesson_body(**over), headers=AUTH)


# --------------------------------------------------------------- the work


def test_content_becomes_two_proposals_with_their_own_cost(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    response = ask(client)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["confirmRequired"] is True
    notes, quiz = body["notes"], body["quiz"]

    assert notes["kind"] == "notes" and quiz["kind"] == "quiz"
    for p in (notes, quiz):
        assert p["entityType"] == "content_item" and p["entityId"] == str(LESSON)
        assert p["status"] == "proposed"
        assert p["evidence"][0]["signal"] == "lesson_content"
        assert "transcript" in p["evidence"][0]["detail"]

    assert notes["payload"]["sections"][0]["chapter"] == "Quadratic Equations"
    assert quiz["payload"]["subjectId"] == str(SUBJECT)
    assert [q["chapter"] for q in quiz["payload"]["questions"]] == ["Quadratic Equations"] * 2
    assert quiz["payload"]["questions"][0]["explanation"]

    # auto: notes on Haiku, the quiz on Sonnet (tiers.py), each priced as itself.
    first, second = claude.messages.calls
    assert first["model"] == TIERS["haiku"] and "fallbacks" not in first
    assert second["model"] == TIERS["sonnet"] and second["fallbacks"] == "default"
    assert notes["model"] == f"anthropic/{TIERS['haiku']}"
    assert notes["costUsd"] == cost_usd(TIERS["haiku"], 1200, 800)
    assert quiz["costUsd"] == cost_usd(TIERS["sonnet"], 1200, 800)
    assert notes["inputTokens"] == 1200 and quiz["outputTokens"] == 800

    # The quiz call is given the notes, and the chapters they used.
    asked = json.loads(second["messages"][0]["content"])
    assert asked["allowedChapters"] == ["Quadratic Equations"]
    assert asked["notes"]["title"] == "Quadratic equations"
    assert second["output_config"]["format"]["type"] == "json_schema"
    assert len(store.rows) == 2


def test_a_fixed_tier_runs_both_on_the_schools_model(
    client: TestClient, addons: MemoryAddons, claude: FakeClaude
) -> None:
    addons.row = Addon(enabled=True, tier="opus")
    assert ask(client).status_code == 201
    assert [c["model"] for c in claude.messages.calls] == [TIERS["opus"]] * 2


def test_the_teachers_chapters_bind_both_and_are_spelled_their_way(
    client: TestClient, script: Script, claude: FakeClaude
) -> None:
    script.notes = notes_json(
        sections=[{"chapter": "quadratic equations", "heading": "Roots", "points": ["Two."]}]
    )
    script.quiz = quiz_json(question(chapter="QUADRATIC EQUATIONS"), question())
    response = ask(client, chapters=["Quadratic Equations", "Polynomials"])
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["notes"]["payload"]["sections"][0]["chapter"] == "Quadratic Equations"
    assert {q["chapter"] for q in body["quiz"]["payload"]["questions"]} == {"Quadratic Equations"}
    asked = json.loads(claude.messages.calls[1]["messages"][0]["content"])
    assert asked["allowedChapters"] == ["Quadratic Equations", "Polynomials"]


def test_a_document_is_named_in_the_evidence(client: TestClient) -> None:
    response = ask(client, source="document", documentName="Chapter 4 handout.pdf")
    assert response.status_code == 201
    assert "Chapter 4 handout.pdf" in response.json()["notes"]["evidence"][0]["detail"]


def test_a_retry_with_the_same_key_spends_nothing_and_returns_the_first(
    client: TestClient, store: MemoryStore, claude: FakeClaude
) -> None:
    first = ask(client, idempotencyKey="lesson-retry-1")
    calls = len(claude.messages.calls)
    second = ask(client, idempotencyKey="lesson-retry-1")
    assert first.status_code == 201 and second.status_code == 200
    assert first.json()["notes"]["id"] == second.json()["notes"]["id"]
    assert first.json()["quiz"]["id"] == second.json()["quiz"]["id"]
    assert len(claude.messages.calls) == calls
    assert len(store.rows) == 2
    assert {p.idempotency_key for p in store.rows.values()} == {
        "lesson-retry-1:notes",
        "lesson-retry-1:quiz",
    }


# ---------------------------------------------------------------- refusals


@pytest.mark.parametrize("row", [None, Addon(enabled=False, tier="opus")])
def test_the_add_on_off_is_refused_before_anything_is_spent(
    client: TestClient, store: MemoryStore, addons: MemoryAddons, claude: FakeClaude, row: Any
) -> None:
    addons.row = row
    response = ask(client)
    assert response.status_code == 403
    assert response.json()["error"] == "addon_disabled"
    assert claude.messages.calls == [] and store.rows == {}


def test_a_reached_cap_is_refused_before_anything_is_spent(
    client: TestClient, store: MemoryStore, addons: MemoryAddons, claude: FakeClaude
) -> None:
    addons.row = Addon(enabled=True, tier="sonnet", cap_usd=5.0, spent_usd=5.0)
    response = ask(client)
    assert response.status_code == 403
    assert response.json()["error"] == "addon_cap_reached"
    assert "US$5.00" in response.json()["message"]
    assert claude.messages.calls == [] and store.rows == {}


def test_another_schools_add_on_is_not_this_ones(
    client: TestClient, store: MemoryStore, addons: MemoryAddons, claude: FakeClaude
) -> None:
    other = uuid.uuid4()
    response = ask(client, tenantId=str(other))
    assert response.status_code == 403
    assert addons.reads == [other]
    assert claude.messages.calls == [] and store.rows == {}


@pytest.mark.parametrize("content", ["   \n\t  ", ""])
def test_empty_content_is_refused_before_anything_is_spent(
    client: TestClient, store: MemoryStore, addons: MemoryAddons, claude: FakeClaude, content: str
) -> None:
    response = ask(client, content=content)
    assert response.status_code == 422
    assert response.json()["error"] in {"empty_content", "invalid_request"}
    assert claude.messages.calls == [] and store.rows == {} and addons.reads == []


@pytest.mark.parametrize(
    ("notes", "quiz", "why"),
    [
        ("Here are your notes!", quiz_json(), "notes that are not JSON"),
        (notes_json(sections=[]), quiz_json(), "notes with no sections"),
        (notes_json(extra="x"), quiz_json(), "a field the notes schema does not have"),
        (notes_json(), "Here is a quiz", "a quiz that is not JSON"),
        (notes_json(), quiz_json(count=3), "more questions than asked"),
        (notes_json(), quiz_json(question(answer="Seven"), question()), "an answer not an option"),
        (notes_json(), quiz_json(question(options=["A"], answer="A"), question()), "one option"),
        (
            notes_json(),
            quiz_json(question(options=["A", "a"], answer="A"), question()),
            "repeated options",
        ),
        (notes_json(), quiz_json(question(chapter="Trigonometry"), question()), "a new chapter"),
        (
            notes_json(),
            quiz_json(question(questionType="short", options=["x", "y"]), question()),
            "options on a short answer",
        ),
        (notes_json(), quiz_json(question(questionType="long"), question()), "a type not allowed"),
        (notes_json(), quiz_json(question(marks=0), question()), "no marks"),
        (notes_json(), quiz_json(question(explanation=""), question()), "no explanation"),
    ],
)
def test_malformed_output_is_refused_and_neither_proposal_is_filed(
    client: TestClient, store: MemoryStore, script: Script, notes: str, quiz: str, why: str
) -> None:
    script.notes, script.quiz = notes, quiz
    response = ask(client)
    assert response.status_code == 502, f"{why}: {response.text}"
    assert response.json()["error"] == "invalid_model_output", why
    assert store.rows == {}, why


def test_a_question_type_the_teacher_did_not_allow_is_refused(
    client: TestClient, store: MemoryStore, script: Script
) -> None:
    script.quiz = quiz_json(question(questionType="short", options=[], answer="None"), question())
    response = ask(client, questionTypes=["mcq"])
    assert response.status_code == 502
    assert store.rows == {}


def _request() -> httpx2.Request:
    return httpx2.Request("POST", "https://api.anthropic.com/v1/messages")


@pytest.mark.parametrize("which", ["notes", "quiz"])
@pytest.mark.parametrize(
    ("raised", "status", "code"),
    [
        (lambda: anthropic.APITimeoutError(request=_request()), 504, "model_timeout"),
        (
            lambda: anthropic.InternalServerError(
                "overloaded", response=httpx2.Response(529, request=_request()), body=None
            ),
            502,
            "model_unavailable",
        ),
        (lambda: anthropic.APIConnectionError(request=_request()), 502, "model_unavailable"),
    ],
)
def test_a_model_error_on_either_call_files_nothing(
    client: TestClient,
    store: MemoryStore,
    script: Script,
    which: str,
    raised: Any,
    status: int,
    code: str,
) -> None:
    setattr(script, which, raised())
    response = ask(client)
    assert response.status_code == status, response.text
    assert response.json()["error"] == code
    assert store.rows == {}


@pytest.mark.parametrize("stop", ["refusal", "max_tokens"])
def test_a_refusal_or_a_truncated_answer_files_nothing(
    client: TestClient, store: MemoryStore, script: Script, stop: str
) -> None:
    script.quiz = message(quiz_json(), stop_reason=stop)
    response = ask(client)
    assert response.status_code == 502
    assert store.rows == {}


def test_only_the_api_may_ask(client: TestClient) -> None:
    assert client.post("/v1/lessons/notes-quiz", json=lesson_body()).status_code == 401


def test_too_many_questions_is_an_invalid_request(client: TestClient) -> None:
    response = ask(client, questionCount=31)
    assert response.status_code == 422
    assert "questionCount" in response.json()["message"]
