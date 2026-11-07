"""Paper drafting against a real, migrated Postgres, connected as campus_os_ai.

Skipped unless AI_TEST_DATABASE_URL and AI_TEST_ADMIN_URL are set, as
test_postgres.py is. These prove what an in-memory bank cannot: that the AI
role's read of the question bank is one school's and no other's (0119's
policy), that pgvector ranks it, that the add-on is read under the same rule,
and that a draft lands as a proposal with its cost and its audit event.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass

import psycopg
import pytest
from psycopg import errors

from ai_gateway.bank import BankQuery
from ai_gateway.contract import PaperRequest
from ai_gateway.embeddings import FakeEmbedder
from ai_gateway.papers import AnthropicPaperModel, PaperError, PaperService
from ai_gateway.store import PostgresProposalStore, _vector_literal
from tests.test_papers import FakeClaude, fills_every_gap
from tests.test_postgres import ADMIN_URL, AI_URL

pytestmark = [
    pytest.mark.db,
    pytest.mark.anyio,
    pytest.mark.skipif(
        not (AI_URL and ADMIN_URL),
        reason="AI_TEST_DATABASE_URL and AI_TEST_ADMIN_URL are not set",
    ),
]

EMBEDDER = FakeEmbedder()


@dataclass(frozen=True)
class School:
    id: uuid.UUID
    branch: uuid.UUID
    user: uuid.UUID
    subject: uuid.UUID


async def admin(conn: psycopg.AsyncConnection, sql: str, params: list[object]) -> object:
    row = await (await conn.execute(sql, params)).fetchone()
    return None if row is None else row[0]


async def make_school(
    addon: str | None = "on", tier: str | None = None, cap: float | None = None
) -> School:
    """A school with a Mathematics subject and, unless addon is None, an add-on.

    "on" and "off" are a platform switch from an hour ago (ai_addon_switch,
    S4-API-03) plus the school's own setting; None is neither.
    """
    slug = f"ai04-{uuid.uuid4().hex[:12]}"
    async with await psycopg.AsyncConnection.connect(ADMIN_URL, autocommit=True) as conn:
        tenant = await admin(
            conn, "INSERT INTO tenant (slug, name) VALUES (%s, %s) RETURNING id", [slug, slug]
        )
        branch = await admin(
            conn,
            "INSERT INTO branch (tenant_id, code, name) VALUES (%s, 'MAIN', 'Main') RETURNING id",
            [tenant],
        )
        user = await admin(
            conn,
            "INSERT INTO app_user (tenant_id, full_name, email) VALUES (%s, 'T', %s) RETURNING id",
            [tenant, f"t@{slug}.example"],
        )
        subject = await admin(
            conn,
            "INSERT INTO subject (tenant_id, branch_id, academic_year, code, name) "
            "VALUES (%s, %s, '2026-27', 'MATH', 'Mathematics') RETURNING id",
            [tenant, branch],
        )
        if addon is not None:
            # The owner is held to row level security (0072): name the school.
            async with conn.transaction():
                await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(tenant)])
                await conn.execute(
                    "INSERT INTO ai_addon_switch "
                    "(tenant_id, enabled, effective_from, reason, switched_by_label) "
                    "VALUES (%s, %s, now() - interval '1 hour', 'test', 'test')",
                    [tenant, addon == "on"],
                )
                await conn.execute(
                    "INSERT INTO ai_addon_setting (tenant_id, claude_tier, monthly_cap_usd) "
                    "VALUES (%s, %s, %s)",
                    [tenant, tier, cap],
                )
    assert isinstance(tenant, uuid.UUID) and isinstance(branch, uuid.UUID)
    assert isinstance(user, uuid.UUID) and isinstance(subject, uuid.UUID)
    return School(id=tenant, branch=branch, user=user, subject=subject)


async def add_item(
    school: School,
    chapter: str,
    difficulty: str,
    marks: int,
    *,
    state: str = "approved",
    embed_as: str | None = None,
    discrimination: float | None = None,
) -> uuid.UUID:
    """A bank item, approved unless told otherwise, optionally embedded."""
    vector = None if embed_as is None else _vector_literal(await EMBEDDER.query(embed_as))
    async with await psycopg.AsyncConnection.connect(ADMIN_URL) as conn:
        await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(school.id)])
        row = await (
            await conn.execute(
                """
                INSERT INTO question_bank_item
                  (tenant_id, subject_id, chapter, question_type, difficulty, marks, prompt,
                   answer_key, origin, review_state, approved_by_label, approved_at,
                   retired_at, discrimination, embedding, embedding_model, embedded_at)
                VALUES (%s, %s, %s, 'short', %s, %s, %s, 'key', 'school_authored', %s,
                        CASE WHEN %s = 'approved' THEN 'HOD' END,
                        CASE WHEN %s = 'approved' THEN now() END,
                        CASE WHEN %s = 'retired' THEN now() END,
                        %s, %s::vector,
                        CASE WHEN %s::text IS NOT NULL THEN %s END,
                        CASE WHEN %s::text IS NOT NULL THEN now() END)
                RETURNING id
                """,
                [
                    school.id,
                    school.subject,
                    chapter,
                    difficulty,
                    marks,
                    f"{difficulty} on {chapter}",
                    state,
                    state,
                    state,
                    state,
                    discrimination,
                    vector,
                    vector,
                    EMBEDDER.name,
                    vector,
                ],
            )
        ).fetchone()
        await conn.commit()
    assert row is not None
    return uuid.UUID(str(row[0]))


@pytest.fixture
async def store() -> AsyncIterator[PostgresProposalStore]:
    s = PostgresProposalStore(AI_URL, max_size=2)
    await s.open()
    try:
        yield s
    finally:
        await s.close()


def query(
    school: School, vector: tuple[float, ...], chapter: str | None = None, **kw: object
) -> BankQuery:
    values: dict[str, object] = {
        "tenant_id": school.id,
        "subject_id": school.subject,
        "question_types": ("short",),
        "exclude": (),
        "chapter": chapter,
        "vector": vector,
        "embedding_model": EMBEDDER.name,
    }
    values.update(kw)
    return BankQuery(**values)  # type: ignore[arg-type]


# ------------------------------------------------------------- retrieval


async def test_retrieval_reads_only_approved_items_ranked_by_similarity(
    store: PostgresProposalStore,
) -> None:
    school = await make_school()
    target = await add_item(school, "Algebra", "easy", 2, embed_as="Mathematics: Algebra")
    other = await add_item(school, "Algebra", "easy", 2, embed_as="something unrelated")
    plain = await add_item(school, "Algebra", "easy", 2)
    await add_item(school, "Algebra", "easy", 2, state="draft")
    await add_item(school, "Algebra", "easy", 2, state="retired")
    await add_item(school, "Algebra", "easy", 2, discrimination=-0.2)

    found = await store.candidates(
        query(school, await EMBEDDER.query("Mathematics: Algebra"), "Algebra")
    )
    assert [i.id for i in found] == [target, other, plain]
    assert found[0].similarity == pytest.approx(1.0)
    assert found[2].similarity is None, "an item with no vector ranks last, unscored"
    assert await store.skipped(school.id, school.subject) == 2


async def test_an_edited_question_falls_back_to_its_chapter_until_it_is_embedded_again(
    store: PostgresProposalStore,
) -> None:
    """S4-AI-09, migration 0132: an edit clears the vector, so retrieval never scores new
    words by the old ones - it ranks the row by chapter and use, like an un-embedded one."""
    school = await make_school()
    edited = await add_item(school, "Algebra", "easy", 2, embed_as="Mathematics: Algebra")
    kept = await add_item(school, "Algebra", "easy", 2, embed_as="something unrelated")
    unembedded = await add_item(school, "Algebra", "easy", 2)
    vector = await EMBEDDER.query("Mathematics: Algebra")

    before = await store.candidates(query(school, vector, "Algebra"))
    assert before[0].id == edited
    assert before[0].similarity == pytest.approx(1.0)

    async with await psycopg.AsyncConnection.connect(ADMIN_URL) as conn:
        await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(school.id)])
        await conn.execute(
            "UPDATE question_bank_item SET prompt = 'Reworded entirely.' WHERE id = %s", [edited]
        )
        await conn.commit()

    after = await store.candidates(query(school, vector, "Algebra"))
    by_id = {i.id: i for i in after}
    assert set(by_id) == {edited, kept, unembedded}, "still found, by chapter"
    assert by_id[edited].similarity is None
    assert by_id[kept].similarity is not None
    assert after[0].id == kept, "embedded rows rank ahead of rows with no vector"


async def test_a_vector_from_another_model_is_not_compared(store: PostgresProposalStore) -> None:
    school = await make_school()
    await add_item(school, "Algebra", "easy", 2, embed_as="Mathematics: Algebra")
    found = await store.candidates(
        query(school, await EMBEDDER.query("Mathematics: Algebra"), embedding_model="other/model")
    )
    assert [i.similarity for i in found] == [None]


async def test_retrieval_never_crosses_schools(store: PostgresProposalStore) -> None:
    mine, theirs = await make_school(), await make_school()
    await add_item(theirs, "Algebra", "easy", 2, embed_as="Mathematics: Algebra")
    vector = await EMBEDDER.query("Mathematics: Algebra")

    # Their tenant named in the WHERE while this transaction is mine: zero rows.
    cross = await store.candidates(
        BankQuery(
            tenant_id=mine.id,
            subject_id=theirs.subject,
            question_types=("short",),
            exclude=(),
            chapter=None,
            vector=vector,
            embedding_model=EMBEDDER.name,
        )
    )
    assert cross == []

    # And the policy alone, with no WHERE to help: the AI role, as my school,
    # selecting their rows by id reads nothing - and with no school, nothing.
    async with await psycopg.AsyncConnection.connect(AI_URL) as conn:
        await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(mine.id)])
        rows = await (
            await conn.execute(
                "SELECT id FROM question_bank_item WHERE tenant_id = %s", [theirs.id]
            )
        ).fetchall()
        assert rows == []
        addon = await (
            await conn.execute("SELECT 1 FROM ai_addon_setting WHERE tenant_id = %s", [theirs.id])
        ).fetchall()
        assert addon == []
        switches = await (
            await conn.execute("SELECT 1 FROM ai_addon_switch WHERE tenant_id = %s", [theirs.id])
        ).fetchall()
        assert switches == []
        await conn.rollback()
        assert await (await conn.execute("SELECT id FROM question_bank_item")).fetchall() == []
        await conn.rollback()


@pytest.mark.parametrize(
    "sql",
    [
        "UPDATE question_bank_item SET review_state = 'approved'",
        "INSERT INTO question_bank_item (tenant_id) VALUES (gen_random_uuid())",
        # Embeddings are computed here and stored by the API (S4-AI-09).
        "UPDATE question_bank_item SET embedding = NULL, embedded_at = NULL",
        "UPDATE ai_addon_setting SET claude_tier = 'opus'",
        # S4-API-03: switching the add-on on is the platform's, never the gateway's.
        "INSERT INTO ai_addon_switch (tenant_id, enabled, effective_from, reason, "
        "switched_by_label) VALUES (gen_random_uuid(), true, now(), 'x', 'x')",
        "UPDATE ai_addon_switch SET enabled = true",
        "INSERT INTO exam_paper_item (tenant_id) VALUES (gen_random_uuid())",
    ],
)
async def test_reading_the_bank_gives_the_ai_role_no_write(sql: str) -> None:
    async with await psycopg.AsyncConnection.connect(AI_URL) as conn:
        with pytest.raises(errors.InsufficientPrivilege):
            await conn.execute(sql)


async def test_the_add_on_is_read_per_school(store: PostgresProposalStore) -> None:
    on = await make_school(tier="opus")
    off = await make_school(addon="off")
    none = await make_school(addon=None)
    assert (await store.addon(on.id)) is not None
    assert (await store.addon(on.id)).tier == "opus"  # type: ignore[union-attr]
    assert (await store.addon(off.id)).enabled is False  # type: ignore[union-attr]
    assert await store.addon(none.id) is None


# ----------------------------------------------------------- end to end


def request_for(school: School) -> PaperRequest:
    return PaperRequest.model_validate(
        {
            "tenantId": str(school.id),
            "branchId": str(school.branch),
            "paperId": str(uuid.uuid4()),
            "subjectId": str(school.subject),
            "subjectName": "Mathematics",
            "blueprint": {
                "totalMarks": 10,
                "easyPct": 50,
                "mediumPct": 50,
                "hardPct": 0,
                "chapterWeightage": {},
                "questionTypes": ["short"],
            },
            "requestedBy": str(school.user),
        }
    )


async def test_a_draft_lands_as_a_proposal_with_its_cost_and_audit(
    store: PostgresProposalStore,
) -> None:
    school = await make_school()
    for _ in range(2):
        await add_item(school, "Algebra", "easy", 2)
    await add_item(school, "Algebra", "medium", 5)
    claude = FakeClaude()
    claude.messages.answer = fills_every_gap
    service = PaperService(store, store, EMBEDDER, AnthropicPaperModel(30, client=claude))

    written = await service.generate(request_for(school), "ai04-e2e")
    assert written.created
    p = written.proposal
    assert p.kind == "paper" and p.status == "proposed"
    assert p.payload["fromBank"] == 3 and p.payload["generated"] == 1
    assert sum(i["marks"] for i in p.payload["items"]) == 10

    async with await psycopg.AsyncConnection.connect(ADMIN_URL) as conn:
        await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(school.id)])
        row = await (
            await conn.execute(
                "SELECT input_tokens, output_tokens, cost_usd, model FROM ai_proposal "
                "WHERE id = %s",
                [p.id],
            )
        ).fetchone()
        assert row is not None
        assert (row[0], row[1], float(row[2]), row[3]) == (
            1200,
            800,
            0.0104,
            "anthropic/claude-sonnet-5-5",
        )
        audit = await (
            await conn.execute(
                "SELECT action, request_id FROM audit_event WHERE entity_id = %s", [p.id]
            )
        ).fetchone()
        assert audit == ("ai_proposal.proposed", "ai04-e2e")

        # What it cost is fixed once written, even for the owner.
        with pytest.raises(errors.CheckViolation):
            await conn.execute("UPDATE ai_proposal SET cost_usd = 0 WHERE id = %s", [p.id])
        await conn.rollback()
    assert json.dumps(p.payload)  # serialisable as stored


async def test_a_school_whose_add_on_is_off_is_refused(store: PostgresProposalStore) -> None:
    school = await make_school(addon="off")
    await add_item(school, "Algebra", "easy", 5)
    claude = FakeClaude()
    service = PaperService(store, store, EMBEDDER, AnthropicPaperModel(30, client=claude))
    with pytest.raises(PaperError) as caught:
        await service.generate(request_for(school), "ai04-off")
    assert caught.value.code == "addon_disabled"
    assert claude.messages.calls == []


# ------------------------------------------------- the add-on's switch and cap (S4-API-03)


async def switch(school: School, enabled: bool, at: str) -> None:
    """A platform switch for this school, at an SQL moment (e.g. "now()")."""
    async with await psycopg.AsyncConnection.connect(ADMIN_URL) as conn:
        await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(school.id)])
        await conn.execute(
            "INSERT INTO ai_addon_switch "
            "(tenant_id, enabled, effective_from, reason, switched_by_label) "
            f"VALUES (%s, %s, {at}, 'test', 'test')",
            [school.id, enabled],
        )
        await conn.commit()


async def cost(school: School, usd: float, at: str = "now()") -> None:
    """A proposal that cost something, filed at an SQL moment."""
    async with await psycopg.AsyncConnection.connect(ADMIN_URL) as conn:
        await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(school.id)])
        await conn.execute(
            "INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, "
            "payload, evidence, confidence, model, input_tokens, output_tokens, cost_usd, "
            "created_at) VALUES (%s, %s, 'paper', 'exam_paper', gen_random_uuid(), "
            """'{"items":[]}', '[{"signal":"gap","detail":"x"}]', 0.8, """
            f"'anthropic/claude-sonnet-5-5', 10, 10, %s, {at})",
            [school.id, school.branch, usd],
        )
        await conn.commit()


async def test_the_switch_in_force_is_the_latest_whose_moment_has_passed(
    store: PostgresProposalStore,
) -> None:
    school = await make_school()  # on from an hour ago
    await switch(school, False, "now() + interval '2 days'")
    addon = await store.addon(school.id)
    assert addon is not None and addon.enabled, "a scheduled switch-off waits for its moment"

    await switch(school, False, "now() - interval '1 minute'")  # off mid-month
    addon = await store.addon(school.id)
    assert addon is not None and not addon.enabled

    await add_item(school, "Algebra", "easy", 5)
    claude = FakeClaude()
    service = PaperService(store, store, EMBEDDER, AnthropicPaperModel(30, client=claude))
    with pytest.raises(PaperError) as caught:
        await service.generate(request_for(school), "api03-off-mid-month")
    assert caught.value.code == "addon_disabled"
    assert claude.messages.calls == []


async def test_a_switch_with_no_setting_is_sonnet_and_no_switch_is_not_bought(
    store: PostgresProposalStore,
) -> None:
    none = await make_school(addon=None)
    assert await store.addon(none.id) is None
    await switch(none, True, "now()")
    addon = await store.addon(none.id)
    assert addon is not None
    assert (addon.enabled, addon.tier, addon.cap_usd) == (True, None, None)


async def test_the_cap_sums_this_month_and_refuses_before_a_token_is_spent(
    store: PostgresProposalStore,
) -> None:
    school = await make_school(cap=1.0)
    other = await make_school(cap=1.0)
    await cost(school, 5.0, "app_billing_month_start() - interval '1 day'")  # last month
    await cost(school, 0.6)
    await cost(other, 50.0)  # another school's spend is not this one's
    addon = await store.addon(school.id)
    assert addon is not None
    assert addon.spent_usd == pytest.approx(0.6)

    for _ in range(2):
        await add_item(school, "Algebra", "easy", 2)
    await add_item(school, "Algebra", "medium", 5)
    claude = FakeClaude()
    claude.messages.answer = fills_every_gap
    service = PaperService(store, store, EMBEDDER, AnthropicPaperModel(30, client=claude))
    # Under the cap: drafts.
    await service.generate(request_for(school), "api03-under-cap")

    await cost(school, 0.4)  # now exactly at the cap
    calls = len(claude.messages.calls)
    with pytest.raises(PaperError) as caught:
        await service.generate(request_for(school), "api03-at-cap")
    assert caught.value.code == "addon_cap_reached"
    assert caught.value.status == 403
    assert "cap" in caught.value.message
    assert len(claude.messages.calls) == calls, "refused before the model ran"
