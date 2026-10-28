"""Shared fixtures: a service wired to an in-memory store and the fake model.

The in-memory store keeps the HTTP tests independent of Postgres. What the
database itself refuses - other tables, other schools, a decided proposal - is
proved against the real thing in test_postgres.py and in
db/test/ai-proposal.test.mjs, because a fake store would only prove that the
fake refuses what it was written to refuse.
"""

from __future__ import annotations

import asyncio
import sys
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient

from ai_gateway.config import Settings
from ai_gateway.contract import ModelOutput, Proposal, ProposalRequest, Status
from ai_gateway.main import create_app
from ai_gateway.models import FakeModel
from ai_gateway.store import StoreError, Written

TOKEN = "test-service-token-that-is-long-enough"

#: psycopg's async mode cannot run on Windows' default Proactor loop. Linux -
#: CI and the image - needs nothing; a Windows laptop needs the selector loop.
ANYIO_OPTIONS: dict[str, Any] = (
    {"loop_factory": asyncio.SelectorEventLoop} if sys.platform == "win32" else {}
)


def make_settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "database_url": "postgresql://ai_school_ai@127.0.0.1/none",
        "service_token": TOKEN,
        "model_provider": "fake",
        "environment": "test",
        "log_format": "json",
        "log_level": "info",
        "version": "9.9.9-test",
    }
    values.update(overrides)
    return Settings(**values)


class MemoryStore:
    """Behaves like the table where the HTTP layer can tell: ids, idempotency."""

    def __init__(self) -> None:
        self.rows: dict[uuid.UUID, Proposal] = {}
        self.opened = False
        self.closed = False
        self.is_ready = True
        self.refuse: StoreError | None = None

    async def open(self) -> None:
        self.opened = True

    async def close(self) -> None:
        self.closed = True

    async def ready(self) -> bool:
        return self.is_ready

    async def write(
        self, request: ProposalRequest, output: ModelOutput, request_id: str
    ) -> Written:
        if self.refuse is not None:
            raise self.refuse
        if request.idempotency_key is not None:
            for row in self.rows.values():
                if (
                    row.tenant_id == request.tenant_id
                    and row.idempotency_key == request.idempotency_key
                ):
                    return Written(proposal=row, created=False)
        proposal = Proposal(
            id=uuid.uuid4(),
            tenant_id=request.tenant_id,
            branch_id=request.branch_id,
            kind=request.kind,
            entity_type=request.entity_type,
            entity_id=request.entity_id,
            payload=output.payload,
            evidence=output.evidence,
            confidence=output.confidence,
            model=output.model,
            status=Status.PROPOSED,
            requested_by=request.requested_by,
            request_id=request_id,
            idempotency_key=request.idempotency_key,
            supersedes_id=request.supersedes,
            created_at=datetime.now(UTC),
            input_tokens=output.usage.input_tokens if output.usage else None,
            output_tokens=output.usage.output_tokens if output.usage else None,
            cost_usd=output.usage.cost_usd if output.usage else None,
        )
        self.rows[proposal.id] = proposal
        return Written(proposal=proposal, created=True)

    async def write_all(
        self, items: list[tuple[ProposalRequest, ModelOutput]], request_id: str
    ) -> list[Written]:
        """All or nothing, as the Postgres store's one transaction is."""
        if self.refuse is not None:
            raise self.refuse
        before = dict(self.rows)
        try:
            return [await self.write(request, output, request_id) for request, output in items]
        except StoreError:
            self.rows = before
            raise

    async def by_idempotency_key(self, tenant_id: uuid.UUID, key: str) -> Written | None:
        for row in self.rows.values():
            if row.tenant_id == tenant_id and row.idempotency_key == key:
                return Written(proposal=row, created=False)
        return None


@pytest.fixture
def anyio_backend() -> tuple[str, dict[str, Any]]:
    """Async tests run on asyncio, which is what uvicorn runs the service on."""
    return ("asyncio", ANYIO_OPTIONS)


@pytest.fixture
def store() -> MemoryStore:
    return MemoryStore()


@pytest.fixture
def client(store: MemoryStore) -> Iterator[TestClient]:
    app = create_app(make_settings(), store, FakeModel())
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


@pytest.fixture
def auth() -> dict[str, str]:
    return {"authorization": f"Bearer {TOKEN}"}


def proposal_body(**overrides: object) -> dict[str, object]:
    body: dict[str, object] = {
        "tenantId": str(uuid.uuid4()),
        "kind": "paper",
        "entityType": "exam_paper",
        "entityId": str(uuid.uuid4()),
        "inputs": {"blueprint": {"easy": 4, "medium": 4, "hard": 2}, "subject": "physics"},
    }
    body.update(overrides)
    return body
