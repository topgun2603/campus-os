"""Writing a proposal - the one write this service makes.

Every call is one transaction that names its tenant first, exactly as the
API's DatabaseService.withCurrentTenant does: set_config('app.tenant_id', ...,
true) is SET LOCAL, so the setting dies with the transaction and a pooled
connection never carries one school into the next request. With no tenant
set, ai_proposal's policies admit nothing.

The audit event is not written here. It cannot be - this role has no
privilege on audit_event - and it does not need to be: 0055's AFTER INSERT
trigger writes it in the same transaction, so a proposal that is not audited
does not exist.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol
from uuid import UUID

import psycopg
from psycopg import errors
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool

from .bank import DISCRIMINATION_FLOOR, NEAR_CHAPTER, Addon, BankItem, BankQuery
from .contract import ModelOutput, Proposal, ProposalRequest

#: The role 0055 grants, and the only table it may write.
EXPECTED_WRITABLE: frozenset[str] = frozenset({"ai_proposal"})


class StoreError(Exception):
    """A proposal the database refused, said in terms a caller can act on."""

    def __init__(self, code: str, message: str, status: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


class UnsafeRole(Exception):
    """The service is connected as something that can do more than propose."""


@dataclass(frozen=True)
class Written:
    proposal: Proposal
    #: False when an idempotency key matched a proposal already on file.
    created: bool


class ProposalStore(Protocol):
    async def open(self) -> None: ...

    async def close(self) -> None: ...

    async def ready(self) -> bool: ...

    async def write(
        self, request: ProposalRequest, output: ModelOutput, request_id: str
    ) -> Written: ...


_COLUMNS = """
  id, tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence,
  confidence, model, status, requested_by, request_id, idempotency_key,
  supersedes_id, created_at, input_tokens, output_tokens, cost_usd
"""

_INSERT = f"""
INSERT INTO ai_proposal (
  tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence,
  confidence, model, requested_by, request_id, idempotency_key, supersedes_id,
  input_tokens, output_tokens, cost_usd
)
VALUES (
  %(tenant_id)s, %(branch_id)s, %(kind)s, %(entity_type)s, %(entity_id)s,
  %(payload)s, %(evidence)s, %(confidence)s, %(model)s, %(requested_by)s,
  %(request_id)s, %(idempotency_key)s, %(supersedes_id)s,
  %(input_tokens)s, %(output_tokens)s, %(cost_usd)s
)
ON CONFLICT (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
RETURNING {_COLUMNS}
"""  # noqa: S608 - _COLUMNS is a constant, every value is a bind parameter

_BY_IDEMPOTENCY_KEY = f"""
SELECT {_COLUMNS} FROM ai_proposal
 WHERE tenant_id = %(tenant_id)s AND idempotency_key = %(idempotency_key)s
"""  # noqa: S608 - as above

#: Is this connection something more than the AI service should be?
#:
#: Superuser and BYPASSRLS ignore every policy. Write privilege on any table
#: but ai_proposal means the grants are not the ones 0055 wrote - most likely
#: AI_DATABASE_URL names the API's role, or the owner. Either way the service
#: would run with a door the design says does not exist, so it refuses to.
_ROLE_CHECK = """
SELECT r.rolname,
       r.rolsuper,
       r.rolbypassrls,
       coalesce(array_agg(c.relname ORDER BY c.relname)
                FILTER (WHERE c.relname IS NOT NULL), '{}') AS writable
  FROM pg_roles r
  LEFT JOIN pg_class c
    ON c.relnamespace = 'public'::regnamespace
   AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
   AND (has_table_privilege(c.oid, 'INSERT')
        OR has_table_privilege(c.oid, 'UPDATE')
        OR has_table_privilege(c.oid, 'DELETE')
        OR has_table_privilege(c.oid, 'TRUNCATE'))
 WHERE r.rolname = current_user
 GROUP BY r.rolname, r.rolsuper, r.rolbypassrls
"""


def check_role(row: dict[str, Any]) -> None:
    """Raise UnsafeRole unless the connection can write ai_proposal and nothing else."""
    who = row["rolname"]
    if row["rolsuper"] or row["rolbypassrls"]:
        raise UnsafeRole(
            f"Connected as {who}, which bypasses row level security. "
            "AI_DATABASE_URL must name ai_school_ai."
        )
    writable = set(row["writable"])
    if writable != EXPECTED_WRITABLE:
        extra = sorted(writable - EXPECTED_WRITABLE)
        missing = sorted(EXPECTED_WRITABLE - writable)
        detail = []
        if extra:
            named = ", ".join(extra[:8])
            more = f" and {len(extra) - 8} more" if len(extra) > 8 else ""
            detail.append(f"can also write {named}{more}")
        if missing:
            detail.append(f"cannot write {', '.join(missing)}")
        raise UnsafeRole(
            f"Connected as {who}, which {' and '.join(detail)}. "
            "The AI service writes ai_proposal and nothing else (migration 0055)."
        )


class PostgresProposalStore:
    def __init__(self, database_url: str, *, max_size: int = 5) -> None:
        self._pool = AsyncConnectionPool(
            database_url,
            min_size=1,
            max_size=max_size,
            open=False,
            kwargs={"application_name": "ai-school-ai", "autocommit": False},
        )

    async def open(self) -> None:
        await self._pool.open(wait=True, timeout=10)
        async with self._pool.connection() as conn:
            cursor = conn.cursor(row_factory=dict_row)
            await cursor.execute(_ROLE_CHECK)
            row = await cursor.fetchone()
            await conn.rollback()
        if row is None:
            raise UnsafeRole("The connected role is not in pg_roles.")
        check_role(row)

    async def close(self) -> None:
        await self._pool.close()

    async def ready(self) -> bool:
        try:
            async with self._pool.connection(timeout=2) as conn:
                await conn.execute("SELECT 1")
                await conn.rollback()
            return True
        except (psycopg.Error, TimeoutError):
            return False

    async def write(
        self, request: ProposalRequest, output: ModelOutput, request_id: str
    ) -> Written:
        return (await self.write_all([(request, output)], request_id))[0]

    async def write_all(
        self, items: list[tuple[ProposalRequest, ModelOutput]], request_id: str
    ) -> list[Written]:
        """Several proposals of one school, in one transaction: all filed, or none.

        S4-AI-07 files a lesson's notes and its quiz together, so a quiz the
        database refused never leaves the notes behind to be confirmed alone.
        """
        tenants = {request.tenant_id for request, _ in items}
        if len(tenants) != 1:
            raise ValueError("One transaction names one school.")
        try:
            async with self._pool.connection() as conn, conn.transaction():
                cursor = conn.cursor(row_factory=dict_row)
                await cursor.execute(
                    "SELECT set_config('app.tenant_id', %s, true)", [str(tenants.pop())]
                )
                return [
                    await self._insert(cursor, request, output, request_id)
                    for request, output in items
                ]
        except errors.ForeignKeyViolation as e:
            raise StoreError(
                "unknown_reference",
                _foreign_key_message(e.diag.constraint_name),
                422,
            ) from e
        except errors.CheckViolation as e:
            # Raised by 0055's constraints and its supersede trigger; the
            # trigger's message is written for the caller.
            raise StoreError("refused", e.diag.message_primary or "Refused.", 422) from e

    async def by_idempotency_key(self, tenant_id: UUID, key: str) -> Written | None:
        """A proposal already filed under this key, or None. Read before spending."""
        async with self._pool.connection() as conn, conn.transaction():
            cursor = conn.cursor(row_factory=dict_row)
            await _name_tenant(cursor, tenant_id)
            await cursor.execute(
                _BY_IDEMPOTENCY_KEY, {"tenant_id": tenant_id, "idempotency_key": key}
            )
            row = await cursor.fetchone()
        return (
            None if row is None else Written(proposal=Proposal.model_validate(row), created=False)
        )

    @staticmethod
    async def _insert(
        cursor: Any, request: ProposalRequest, output: ModelOutput, request_id: str
    ) -> Written:
        params = {
            "tenant_id": request.tenant_id,
            "branch_id": request.branch_id,
            "kind": request.kind.value,
            "entity_type": request.entity_type,
            "entity_id": request.entity_id,
            "payload": Jsonb(output.payload),
            "evidence": Jsonb([e.model_dump(mode="json", by_alias=True) for e in output.evidence]),
            "confidence": output.confidence,
            "model": output.model,
            "requested_by": request.requested_by,
            "request_id": request_id,
            "idempotency_key": request.idempotency_key,
            "supersedes_id": request.supersedes,
            "input_tokens": output.usage.input_tokens if output.usage else None,
            "output_tokens": output.usage.output_tokens if output.usage else None,
            "cost_usd": output.usage.cost_usd if output.usage else None,
        }
        await cursor.execute(_INSERT, params)
        row = await cursor.fetchone()
        created = row is not None
        if row is None:
            # The key is on file: answer with what was written then.
            await cursor.execute(_BY_IDEMPOTENCY_KEY, params)
            row = await cursor.fetchone()
        if row is None:  # pragma: no cover - a conflict implies the row
            raise StoreError("conflict", "The proposal could not be written.", 409)

        proposal = Proposal.model_validate(row)
        if not created and (
            proposal.kind != request.kind
            or proposal.entity_type != request.entity_type
            or proposal.entity_id != request.entity_id
        ):
            raise StoreError(
                "idempotency_key_reused",
                "That idempotency key was already used for a different proposal.",
                409,
            )
        return Written(proposal=proposal, created=created)

    # ------------------------------------------------------- reading the bank

    async def addon(self, tenant_id: UUID) -> Addon | None:
        async with self._pool.connection() as conn, conn.transaction():
            cursor = conn.cursor(row_factory=dict_row)
            await _name_tenant(cursor, tenant_id)
            await cursor.execute(_ADDON, {"tenant_id": tenant_id})
            row = await cursor.fetchone()
        # Never switched and never chosen: not bought, and nothing to say.
        if row is None or (not row["switched"] and not row["chosen"]):
            return None
        return Addon(
            enabled=bool(row["claude_enabled"]),
            tier=row["claude_tier"],
            cap_usd=None if row["monthly_cap_usd"] is None else float(row["monthly_cap_usd"]),
            spent_usd=float(row["spent_usd"]),
        )

    async def candidates(self, query: BankQuery) -> list[BankItem]:
        params = {
            "tenant_id": query.tenant_id,
            "subject_id": query.subject_id,
            "types": list(query.question_types),
            "exclude": list(query.exclude),
            "chapter": query.chapter,
            "vector": _vector_literal(query.vector),
            "embedding_model": query.embedding_model,
            "floor": DISCRIMINATION_FLOOR,
            "near": NEAR_CHAPTER,
        }
        async with self._pool.connection() as conn, conn.transaction():
            cursor = conn.cursor(row_factory=dict_row)
            await _name_tenant(cursor, query.tenant_id)
            # 0033: the HNSW index is filtered by RLS after the graph search,
            # so a wider beam keeps a small school's items in the result.
            await cursor.execute("SET LOCAL hnsw.ef_search = 200")
            await cursor.execute(_CANDIDATES, params)
            rows = await cursor.fetchall()
        return [
            BankItem(
                id=r["id"],
                chapter=r["chapter"],
                topic=r["topic"],
                question_type=r["question_type"],
                difficulty=r["difficulty"],
                marks=r["marks"],
                prompt=r["prompt"],
                similarity=None if r["similarity"] is None else float(r["similarity"]),
            )
            for r in rows
        ]

    async def skipped(self, tenant_id: UUID, subject_id: UUID) -> int:
        async with self._pool.connection() as conn, conn.transaction():
            cursor = conn.cursor(row_factory=dict_row)
            await _name_tenant(cursor, tenant_id)
            await cursor.execute(
                _SKIPPED,
                {"tenant_id": tenant_id, "subject_id": subject_id, "floor": DISCRIMINATION_FLOOR},
            )
            row = await cursor.fetchone()
        return int(row["n"]) if row else 0


async def _name_tenant(cursor: Any, tenant_id: UUID) -> None:
    """SET LOCAL app.tenant_id: with none, every policy admits nothing."""
    await cursor.execute("SELECT set_config('app.tenant_id', %s, true)", [str(tenant_id)])


def _vector_literal(values: tuple[float, ...]) -> str:
    """pgvector's text form, so no client-side vector type is needed."""
    return "[" + ",".join(repr(float(v)) for v in values) + "]"


#: The add-on as the gateway needs it before spending (0135): the platform's
#: switch in force now (no switch is off), the school's tier and cap, and this
#: calendar month's spend. tenant_id is in every WHERE as well as the policies.
_ADDON = """
SELECT coalesce(
         (SELECT w.enabled FROM ai_addon_switch w
           WHERE w.tenant_id = %(tenant_id)s AND w.effective_from <= now()
           ORDER BY w.effective_from DESC LIMIT 1),
         false) AS claude_enabled,
       EXISTS (SELECT 1 FROM ai_addon_switch w WHERE w.tenant_id = %(tenant_id)s) AS switched,
       s.tenant_id IS NOT NULL AS chosen,
       s.claude_tier,
       s.monthly_cap_usd,
       (SELECT coalesce(sum(p.cost_usd), 0) FROM ai_proposal p
         WHERE p.tenant_id = %(tenant_id)s
           AND p.cost_usd IS NOT NULL
           AND p.created_at >= app_billing_month_start()) AS spent_usd
  FROM (SELECT 1) AS one
  LEFT JOIN ai_addon_setting s ON s.tenant_id = %(tenant_id)s
"""

#: Approved items of one subject, of the blueprint's types, not already on the
#: paper and not sorting nobody. With a chapter: those named for it, then
#: those whose embedding (from the same model as the query) is near it.
#: Ordered exact-chapter first, then by cosine distance, then least used.
#: tenant_id is in the WHERE as well as in the policy.
_CANDIDATES = """
SELECT id, chapter, topic, question_type, difficulty, marks, prompt,
       CASE WHEN embedding IS NOT NULL AND embedding_model = %(embedding_model)s
            THEN 1 - (embedding <=> %(vector)s::vector) END AS similarity
  FROM question_bank_item
 WHERE tenant_id = %(tenant_id)s
   AND subject_id = %(subject_id)s
   AND review_state = 'approved'
   AND question_type = ANY(%(types)s::text[])
   AND (discrimination IS NULL OR discrimination >= %(floor)s)
   AND NOT (id = ANY(%(exclude)s::uuid[]))
   AND (%(chapter)s::text IS NULL
        OR lower(chapter) = lower(%(chapter)s::text)
        OR (embedding IS NOT NULL AND embedding_model = %(embedding_model)s
            AND 1 - (embedding <=> %(vector)s::vector) >= %(near)s))
 ORDER BY (%(chapter)s::text IS NOT NULL AND lower(chapter) = lower(%(chapter)s::text)) DESC,
          CASE WHEN embedding_model = %(embedding_model)s
               THEN embedding <=> %(vector)s::vector END NULLS LAST,
          times_used, id
 LIMIT 300
"""

_SKIPPED = """
SELECT count(*) AS n FROM question_bank_item
 WHERE tenant_id = %(tenant_id)s AND subject_id = %(subject_id)s
   AND (review_state = 'retired' OR discrimination < %(floor)s)
"""


def _foreign_key_message(constraint: str | None) -> str:
    return {
        "ai_proposal_tenant_fk": "There is no such school.",
        "ai_proposal_branch_same_tenant": "That campus is not one of this school's.",
        "ai_proposal_requested_by_same_tenant": "The requester is not a user of this school.",
        "ai_proposal_supersedes_same_tenant": "The proposal to supersede is not this school's.",
    }.get(constraint or "", "A referenced row does not exist in this school.")
