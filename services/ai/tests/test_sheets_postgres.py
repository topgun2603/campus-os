"""Answer-sheet reads against a real, migrated Postgres, connected as ai_school_ai.

Skipped unless AI_TEST_DATABASE_URL and AI_TEST_ADMIN_URL are set, as
test_postgres.py is. These prove what an in-memory store cannot: that a read
of a pupil without guardian consent is refused by the database itself (0133's
trigger), that a read lands as one proposal with its cost and its audit event,
and that another school reads zero rows of it.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

import psycopg
import pytest

from ai_gateway.contract import SheetReadRequest
from ai_gateway.sheets import AnthropicSheetModel, SheetService
from ai_gateway.store import PostgresProposalStore, StoreError
from tests.test_paper_postgres import admin, make_school
from tests.test_postgres import ADMIN_URL, AI_URL
from tests.test_sheets import PAGE, SURE, FakeClaude, answers

pytestmark = [
    pytest.mark.db,
    pytest.mark.anyio,
    pytest.mark.skipif(
        not (AI_URL and ADMIN_URL),
        reason="AI_TEST_DATABASE_URL and AI_TEST_ADMIN_URL are not set",
    ),
]


@dataclass(frozen=True)
class Pupil:
    tenant: uuid.UUID
    branch: uuid.UUID
    user: uuid.UUID
    student: uuid.UUID


async def pupil(consent: str | None) -> Pupil:
    """A school with the add-on on (auto), and one pupil whose consent is `consent`."""
    school = await make_school("on", tier="auto")
    async with await psycopg.AsyncConnection.connect(ADMIN_URL, autocommit=True) as conn:
        async with conn.transaction():
            await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(school.id)])
            student = await admin(
                conn,
                "INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status) "
                "VALUES (%s, %s, 'ADM-1', 'A pupil', 'enrolled') RETURNING id",
                [school.id, school.branch],
            )
            history = {None: [], "granted": ["granted"], "withdrawn": ["granted", "withdrawn"]}
            decisions = history[consent]
            for i, decision in enumerate(decisions):
                age = len(decisions) - i
                await conn.execute(
                    """
                    INSERT INTO pupil_consent
                      (tenant_id, branch_id, student_id, purpose, decision, given_by_name,
                       given_by_relationship, method, evidence_ref, notice_version, decided_at,
                       recorded_by_user_id, recorded_by_label, idempotency_key)
                    VALUES (%s, %s, %s, 'ai_answer_sheet_reading', %s, 'A guardian', 'Mother',
                            'signed_form', 'Admission form', '2026-04',
                            now() - make_interval(days => %s),
                            %s, 'T', %s)
                    """,
                    [
                        school.id,
                        school.branch,
                        student,
                        decision,
                        age,
                        school.user,
                        str(uuid.uuid4()),
                    ],
                )
    assert isinstance(student, uuid.UUID)
    return Pupil(tenant=school.id, branch=school.branch, user=school.user, student=student)


def request(p: Pupil) -> SheetReadRequest:
    return SheetReadRequest.model_validate(
        {
            "tenantId": str(p.tenant),
            "branchId": str(p.branch),
            "paperId": str(uuid.uuid4()),
            "studentId": str(p.student),
            "scanId": str(uuid.uuid4()),
            "subjectName": "Mathematics",
            "totalMarks": 20,
            "questions": [
                {"number": "1", "maxMarks": 5},
                {"number": "2", "maxMarks": 5},
                {"number": "3", "maxMarks": 10},
            ],
            "image": {"mediaType": "image/jpeg", "data": PAGE},
            "requestedBy": str(p.user),
        }
    )


async def service() -> tuple[SheetService, PostgresProposalStore]:
    store = PostgresProposalStore(AI_URL)
    await store.open()
    claude = FakeClaude()
    claude.messages.answer = answers(SURE)
    return SheetService(store, store, AnthropicSheetModel(30, client=claude)), store


async def test_a_read_lands_as_one_proposal_with_its_cost_and_audit() -> None:
    p = await pupil("granted")
    sheets, store = await service()
    try:
        written = await sheets.read(request(p), "req-ai05-1")
    finally:
        await store.close()
    assert written.created and written.proposal.kind.value == "ocr"
    assert written.proposal.cost_usd is not None and written.proposal.cost_usd > 0
    async with await psycopg.AsyncConnection.connect(ADMIN_URL) as conn:
        await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(p.tenant)])
        n = await admin(
            conn,
            "SELECT count(*) FROM audit_event "
            "WHERE entity_id = %s AND action = 'ai_proposal.proposed'",
            [written.proposal.id],
        )
    assert n == 1


@pytest.mark.parametrize("consent", [None, "withdrawn"])
async def test_the_database_refuses_a_read_of_a_pupil_without_consent(consent: str | None) -> None:
    p = await pupil(consent)
    sheets, store = await service()
    try:
        with pytest.raises(StoreError) as refused:
            await sheets.read(request(p), "req-ai05-2")
    finally:
        await store.close()
    assert refused.value.status == 422
    assert "consent" in refused.value.message


async def test_another_school_reads_zero_rows_of_a_read() -> None:
    mine = await pupil("granted")
    theirs = await make_school("on")
    sheets, store = await service()
    try:
        written = await sheets.read(request(mine), "req-ai05-3")
    finally:
        await store.close()
    async with await psycopg.AsyncConnection.connect(AI_URL) as conn:
        await conn.execute("SELECT set_config('app.tenant_id', %s, true)", [str(theirs.id)])
        n = await admin(
            conn, "SELECT count(*) FROM ai_proposal WHERE id = %s", [written.proposal.id]
        )
        await conn.rollback()
    assert n == 0
