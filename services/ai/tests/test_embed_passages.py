"""POST /v1/embeddings/passages (S4-AI-09): vectors out, nothing stored, model never downloaded."""

from __future__ import annotations

import uuid
from collections.abc import Iterator, Sequence

import pytest
from fastapi.testclient import TestClient

from ai_gateway.embeddings import DIMENSIONS, Embedder, EmbedderUnavailable, FakeEmbedder
from ai_gateway.main import create_app
from ai_gateway.models import FakeModel
from tests.conftest import TOKEN, MemoryStore, make_settings

AUTH = {"authorization": f"Bearer {TOKEN}"}
TENANT = str(uuid.uuid4())


class DownEmbedder:
    name = "down/none"

    async def query(self, text: str) -> tuple[float, ...]:
        raise EmbedderUnavailable("no weights")

    async def passages(self, texts: Sequence[str]) -> list[tuple[float, ...]]:
        raise EmbedderUnavailable("no weights")


class ShortEmbedder(DownEmbedder):
    async def passages(self, texts: Sequence[str]) -> list[tuple[float, ...]]:
        return [(0.1, 0.2)]


def client_with(embedder: Embedder) -> Iterator[TestClient]:
    app = create_app(make_settings(), MemoryStore(), FakeModel(), None, embedder)
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


@pytest.fixture
def fake_client() -> Iterator[TestClient]:
    yield from client_with(FakeEmbedder())


def test_embeds_texts_deterministically(fake_client: TestClient) -> None:
    body = {"tenantId": TENANT, "texts": ["What is 2+2?", "What is 2+2?", "Define a surd."]}
    r = fake_client.post("/v1/embeddings/passages", json=body, headers=AUTH)
    assert r.status_code == 200
    out = r.json()
    assert out["model"] == FakeEmbedder.name
    assert out["dimensions"] == DIMENSIONS
    assert len(out["vectors"]) == 3
    assert out["vectors"][0] == out["vectors"][1] != out["vectors"][2]
    assert all(len(v) == DIMENSIONS for v in out["vectors"])


def test_requires_the_service_token(fake_client: TestClient) -> None:
    r = fake_client.post("/v1/embeddings/passages", json={"tenantId": TENANT, "texts": ["x"]})
    assert r.status_code == 401


def test_refuses_empty_and_oversized_input(fake_client: TestClient) -> None:
    empty = fake_client.post(
        "/v1/embeddings/passages", json={"tenantId": TENANT, "texts": []}, headers=AUTH
    )
    assert empty.status_code == 422
    huge = fake_client.post(
        "/v1/embeddings/passages", json={"tenantId": TENANT, "texts": ["x" * 9000]}, headers=AUTH
    )
    assert huge.status_code == 422


def test_model_unavailable_is_a_503_the_caller_can_act_on() -> None:
    for embedder in (DownEmbedder(), ShortEmbedder()):
        for c in client_with(embedder):
            r = c.post(
                "/v1/embeddings/passages",
                json={"tenantId": TENANT, "texts": ["x"]},
                headers=AUTH,
            )
            assert r.status_code == 503
            assert r.json()["error"] == "embedder_unavailable"


def test_not_configured_is_a_503() -> None:
    app = create_app(make_settings(), MemoryStore(), FakeModel())
    with TestClient(app, raise_server_exceptions=False) as c:
        r = c.post(
            "/v1/embeddings/passages", json={"tenantId": TENANT, "texts": ["x"]}, headers=AUTH
        )
    assert r.status_code == 503
