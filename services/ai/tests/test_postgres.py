"""The service against a real, migrated Postgres, connected as ai_school_ai.

Skipped unless both are set:

  AI_TEST_DATABASE_URL  postgresql://ai_school_ai:...@.../<db>   what the service uses
  AI_TEST_ADMIN_URL     postgresql://postgres:...@.../<db>       fixtures, and checking

and AI_TEST_APP_URL (the API's role) additionally runs the test that the
service refuses to start as it. CI sets all three (.github/workflows/ci.yml,
"AI service"). db/test/ai-proposal.test.mjs proves the same refusals from
the database's side; these prove the service's own path - its transaction,
its tenant setting, its error mapping - lands on them.

Fixture schools are left behind: their audit events are append-only and
hold them in place, which is the audit trail working.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass

import anyio
import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg import errors

from ai_gateway.contract import Kind, ProposalRequest
from ai_gateway.main import create_app
from ai_gateway.models import FakeModel
from ai_gateway.store import PostgresProposalStore, StoreError, UnsafeRole, Written
from tests.conftest import ANYIO_OPTIONS, TOKEN, make_settings

AI_URL = os.environ.get("AI_TEST_DATABASE_URL", "")
ADMIN_URL = os.environ.get("AI_TEST_ADMIN_URL", "")
APP_URL = os.environ.get("AI_TEST_APP_URL", "")

pytestmark = [
    pytest.mark.db,
    pytest.mark.anyio,
    pytest.mark.skipif(
        not (AI_URL and ADMIN_URL),
        reason="AI_TEST_DATABASE_URL and AI_TEST_ADMIN_URL are not set",
    ),
]


@dataclass(frozen=True)
class School:
    id: uuid.UUID
    branch: uuid.UUID
    user: uuid.UUID


async def make_school() -> School:
    slug = f"ai-{uuid.uuid4().hex[:12]}"
    async with await psycopg.AsyncConnection.connect(ADMIN_URL, autocommit=True) as conn:
        tenant = await (
            await conn.execute(
                "INSERT INTO tenant (slug, name) VALUES (%s, %s) RETURNING id", [slug, slug]
            )
        ).fetchone()
        assert tenant is not None
        branch = await (
            await conn.execute(
                "INSERT INTO branch (tenant_id, code, name) VALUES (%s, 'MAIN', 'Main') "
                "RETURNING id",
                [tenant[0]],
            )
        ).fetchone()
        assert branch is not None
        user = await (
            await conn.execute(
                "INSERT INTO app_user (tenant_id, full_name, email) VALUES (%s, 'T', %s) "
                "RETURNING id",
                [tenant[0], f"t@{slug}.example"],
            )
        ).fetchone()
        assert user is not None
    return School(id=tenant[0], branch=branch[0], user=user[0])


@pytest.fixture
async def store() -> AsyncIterator[PostgresProposalStore]:
    s = PostgresProposalStore(AI_URL, max_size=2)
    await s.open()
    try:
        yield s
    finally:
        await s.close()


def ask(school: School, **overrides: object) -> ProposalRequest:
    values: dict[str, object] = {
        "tenant_id": school.id,
        "branch_id": school.branch,
        "kind": Kind.PAPER,
        "entity_type": "exam_paper",
        "entity_id": uuid.uuid4(),
        "inputs": {"subject": "physics"},
        "requested_by": school.user,
    }
    values.update(overrides)
    return ProposalRequest.model_validate(values)


async def write(
    store: PostgresProposalStore, request: ProposalRequest, rid: str = "req-1"
) -> Written:
    return await store.write(request, await FakeModel().propose(request), rid)


async def admin_one(sql: str, params: list[object]) -> tuple[object, ...] | None:
    async with await psycopg.AsyncConnection.connect(ADMIN_URL, autocommit=True) as conn:
        return await (await conn.execute(sql, params)).fetchone()


# ------------------------------------------------------------------ the role


async def test_the_service_starts_as_ai_school_ai(store: PostgresProposalStore) -> None:
    # The fixture opened it, which ran the role check; reaching here passed it.
    assert await store.ready()


async def test_the_service_refuses_to_start_as_the_owner() -> None:
    s = PostgresProposalStore(ADMIN_URL, max_size=1)
    try:
        with pytest.raises(UnsafeRole, match="bypasses row level security"):
            await s.open()
    finally:
        await s.close()


@pytest.mark.skipif(not APP_URL, reason="AI_TEST_APP_URL is not set")
async def test_the_service_refuses_to_start_as_the_apis_role() -> None:
    s = PostgresProposalStore(APP_URL, max_size=1)
    try:
        with pytest.raises(UnsafeRole, match="can also write"):
            await s.open()
    finally:
        await s.close()


# ----------------------------------------------------------------- writing


async def test_a_proposal_is_written_and_audited_in_one_transaction(
    store: PostgresProposalStore,
) -> None:
    school = await make_school()
    written = await write(store, ask(school), rid="trace-py-1")

    assert written.created
    assert written.proposal.status == "proposed"
    assert written.proposal.tenant_id == school.id
    assert written.proposal.request_id == "trace-py-1"
    assert written.proposal.model == "fake/deterministic-1"

    audit = await admin_one(
        "SELECT actor_kind, action, request_id FROM audit_event WHERE entity_id = %s",
        [written.proposal.id],
    )
    assert audit == ("ai", "ai_proposal.proposed", "trace-py-1")


async def test_a_retry_with_the_same_key_returns_the_same_row(
    store: PostgresProposalStore,
) -> None:
    school = await make_school()
    request = ask(school, idempotency_key=f"k-{uuid.uuid4().hex}")
    first = await write(store, request)
    second = await write(store, request)
    assert first.created and not second.created
    assert second.proposal.id == first.proposal.id


async def test_a_key_reused_for_something_else_is_a_conflict(
    store: PostgresProposalStore,
) -> None:
    school = await make_school()
    key = f"k-{uuid.uuid4().hex}"
    await write(store, ask(school, idempotency_key=key))
    with pytest.raises(StoreError) as caught:
        await write(store, ask(school, idempotency_key=key))
    assert caught.value.status == 409
    assert caught.value.code == "idempotency_key_reused"


async def test_a_regenerate_supersedes_the_earlier_proposal(store: PostgresProposalStore) -> None:
    school = await make_school()
    entity = uuid.uuid4()
    first = await write(store, ask(school, entity_id=entity))
    second = await write(
        store,
        ask(
            school, entity_id=entity, inputs={"subject": "chemistry"}, supersedes=first.proposal.id
        ),
    )
    status = await admin_one(
        "SELECT status, superseded_by_id FROM ai_proposal WHERE id = %s", [first.proposal.id]
    )
    assert status == ("superseded", second.proposal.id)


async def test_superseding_something_about_another_entity_is_refused_in_words(
    store: PostgresProposalStore,
) -> None:
    school = await make_school()
    first = await write(store, ask(school))
    with pytest.raises(StoreError) as caught:
        await write(store, ask(school, supersedes=first.proposal.id))
    assert caught.value.status == 422
    assert "cannot be superseded" in caught.value.message


async def test_another_schools_campus_is_an_unknown_reference(
    store: PostgresProposalStore,
) -> None:
    mine, theirs = await make_school(), await make_school()
    with pytest.raises(StoreError) as caught:
        await write(store, ask(mine, branch_id=theirs.branch))
    assert caught.value.status == 422
    assert caught.value.message == "That campus is not one of this school's."


# --------------------------------------------------- what Postgres refuses


async def test_the_services_connection_sees_no_other_school() -> None:
    a, b = await make_school(), await make_school()
    s = PostgresProposalStore(AI_URL, max_size=1)
    await s.open()
    try:
        mine = await write(s, ask(a))
        await write(s, ask(b))
    finally:
        await s.close()

    async with await psycopg.AsyncConnection.connect(AI_URL) as conn:
        await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(a.id)])
        rows = await (await conn.execute("SELECT id, tenant_id FROM ai_proposal")).fetchall()
        assert rows, "the control: this school's own proposal is visible"
        assert {r[1] for r in rows} == {a.id}
        assert mine.proposal.id in {r[0] for r in rows}
        await conn.rollback()

        rows = await (await conn.execute("SELECT id FROM ai_proposal")).fetchall()
        assert rows == [], "no tenant set must mean no rows"
        await conn.rollback()


@pytest.mark.parametrize(
    "sql",
    [
        "UPDATE exam_mark SET marks_awarded = 100",
        "INSERT INTO payment (tenant_id) VALUES (gen_random_uuid())",
        "UPDATE student SET counsellor_notes = 'flagged'",
        "SELECT full_name FROM student",
        "INSERT INTO audit_event (tenant_id, action, entity_type, summary) "
        "VALUES (gen_random_uuid(), 'x.y', 'x', 'forged')",
        "UPDATE ai_proposal SET status = 'accepted'",
        "DELETE FROM ai_proposal",
    ],
)
async def test_the_services_connection_is_refused_everything_but_proposing(sql: str) -> None:
    async with await psycopg.AsyncConnection.connect(AI_URL) as conn:
        with pytest.raises(errors.InsufficientPrivilege):
            await conn.execute(sql)


# ------------------------------------------------------------- end to end


def test_a_request_over_http_lands_as_a_row() -> None:
    school = anyio.run(make_school, backend_options=ANYIO_OPTIONS)
    app = create_app(make_settings(database_url=AI_URL), PostgresProposalStore(AI_URL), FakeModel())
    with TestClient(app, backend_options=ANYIO_OPTIONS) as client:
        response = client.post(
            "/v1/proposals",
            json={
                "tenantId": str(school.id),
                "kind": "risk",
                "entityType": "student",
                "entityId": str(uuid.uuid4()),
                "inputs": {"attendanceRate": 0.61},
            },
            headers={"authorization": f"Bearer {TOKEN}", "x-request-id": "e2e-1"},
        )
    assert response.status_code == 201, response.text
    proposal_id = response.json()["proposal"]["id"]

    row = anyio.run(
        admin_one,
        "SELECT kind, status, request_id FROM ai_proposal WHERE id = %s",
        [proposal_id],
        backend_options=ANYIO_OPTIONS,
    )
    assert row == ("risk", "proposed", "e2e-1")
