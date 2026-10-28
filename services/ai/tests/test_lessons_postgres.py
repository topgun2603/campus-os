"""A lesson's notes and quiz against a real, migrated Postgres, as ai_school_ai.

Skipped unless AI_TEST_DATABASE_URL and AI_TEST_ADMIN_URL are set, as
test_paper_postgres.py is. These prove what memory cannot: that the add-on is
read under the school's policy, that both proposals land in one school with
their cost and their audit events, that another school sees neither, and that
the spend they record is what the cap counts next time.
"""

from __future__ import annotations

import uuid

import psycopg
import pytest

from ai_gateway.contract import LessonRequest
from ai_gateway.lessons import AnthropicLessonModel, LessonError, LessonService
from ai_gateway.store import PostgresProposalStore
from tests.test_lessons import Script
from tests.test_paper_postgres import make_school
from tests.test_papers import FakeClaude
from tests.test_postgres import ADMIN_URL, AI_URL

pytestmark = [
    pytest.mark.db,
    pytest.mark.anyio,
    pytest.mark.skipif(
        not (AI_URL and ADMIN_URL),
        reason="AI_TEST_DATABASE_URL and AI_TEST_ADMIN_URL are not set",
    ),
]


def request(school_id: uuid.UUID, subject: uuid.UUID, **over: object) -> LessonRequest:
    body: dict[str, object] = {
        "tenant_id": school_id,
        "lesson_id": uuid.uuid4(),
        "subject_id": subject,
        "subject_name": "Mathematics",
        "lesson_title": "Quadratics",
        "source": "text",
        "content": "The discriminant decides how many real roots there are.",
        "question_count": 2,
    }
    body.update(over)
    return LessonRequest.model_validate(body)


async def test_both_proposals_land_in_one_school_audited_and_counted_against_the_cap() -> None:
    school = await make_school(addon="on", tier="auto", cap=1.0)
    other = await make_school(addon="on", tier="auto")
    store = PostgresProposalStore(AI_URL)
    await store.open()
    try:
        claude = FakeClaude()
        claude.messages.answer = Script()
        service = LessonService(store, store, AnthropicLessonModel(30, client=claude))
        notes, quiz = await service.generate(request(school.id, school.subject), "req-ai07-1")
        assert notes.created and quiz.created
        spent = (notes.proposal.cost_usd or 0) + (quiz.proposal.cost_usd or 0)
        assert spent > 0

        addon = await store.addon(school.id)
        assert addon is not None and abs(addon.spent_usd - spent) < 1e-9
        assert (await store.addon(other.id)).spent_usd == 0  # type: ignore[union-attr]

        async with await psycopg.AsyncConnection.connect(ADMIN_URL) as conn:
            await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(school.id)])
            rows = await (
                await conn.execute(
                    "SELECT kind, cost_usd FROM ai_proposal WHERE id = ANY(%s) ORDER BY kind",
                    [[notes.proposal.id, quiz.proposal.id]],
                )
            ).fetchall()
            assert [r[0] for r in rows] == ["notes", "quiz"]
            audited = await (
                await conn.execute(
                    "SELECT count(*) FROM audit_event WHERE action = 'ai_proposal.proposed' "
                    "AND entity_id = ANY(%s)",
                    [[notes.proposal.id, quiz.proposal.id]],
                )
            ).fetchone()
            assert audited is not None and audited[0] == 2
            await conn.rollback()

        # Another school's transaction, as the service's own role, reads neither row.
        async with await psycopg.AsyncConnection.connect(AI_URL) as conn:
            await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(other.id)])
            seen = await (
                await conn.execute(
                    "SELECT count(*) FROM ai_proposal WHERE id = ANY(%s)",
                    [[notes.proposal.id, quiz.proposal.id]],
                )
            ).fetchone()
            await conn.rollback()
        assert seen is not None and seen[0] == 0

        # A cap the school's own spend has reached: refused, nothing more spent.
        async with await psycopg.AsyncConnection.connect(ADMIN_URL, autocommit=True) as conn:
            async with conn.transaction():
                await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(school.id)])
                await conn.execute(
                    "UPDATE ai_addon_setting SET monthly_cap_usd = %s WHERE tenant_id = %s",
                    [spent, school.id],
                )
        calls = len(claude.messages.calls)
        with pytest.raises(LessonError) as refused:
            await service.generate(request(school.id, school.subject), "req-ai07-2")
        assert refused.value.code == "addon_cap_reached"
        assert len(claude.messages.calls) == calls
    finally:
        await store.close()
