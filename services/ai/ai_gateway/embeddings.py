"""Embeddings for bank retrieval. ADR 0016.

question_bank_item.embedding is vector(768), and 0033 says why the model has
to be multilingual: an English and a Hindi item embedded by different models
are not comparable. The choice recorded in ADR 0016 is
intfloat/multilingual-e5-base - 768 dimensions, a hundred languages including
the Indian ones, and small enough to run on the gateway's own CPU, so a
school's questions are embedded in ap-south-1 and sent to no second vendor.

e5 is asymmetric: a query is prefixed "query: " and a stored passage
"passage: ". The bank's rows are embedded as passages (S4-AI-09): the API's backfill sends
the text here and writes the vectors itself, because this service writes
ai_proposal and nothing else. This service computes; it stores nothing and
caches nothing, so one school's text never touches another's vector.

The fake is deterministic and labelled as such - a vector from it never
matches a row embedded by e5, because retrieval compares embedding_model
before it compares vectors.
"""

from __future__ import annotations

import asyncio
import hashlib
import math
from collections.abc import Sequence
from typing import Any, Final, Protocol

from .config import ConfigError

DIMENSIONS: Final = 768
E5_MODEL: Final = "intfloat/multilingual-e5-base"


class EmbedderUnavailable(Exception):
    """The model could not be loaded or run. The caller leaves its rows as they are."""


class Embedder(Protocol):
    @property
    def name(self) -> str:
        """Stored beside each vector as question_bank_item.embedding_model."""
        ...

    async def query(self, text: str) -> tuple[float, ...]: ...

    async def passages(self, texts: Sequence[str]) -> list[tuple[float, ...]]:
        """Stored items, embedded as e5 expects ("passage: " is the embedder's to add)."""
        ...


def _hash_vector(text: str) -> tuple[float, ...]:
    values: list[float] = []
    counter = 0
    while len(values) < DIMENSIONS:
        digest = hashlib.sha256(f"{counter}:{text}".encode()).digest()
        values.extend((b - 127.5) / 127.5 for b in digest)
        counter += 1
    values = values[:DIMENSIONS]
    norm = math.sqrt(sum(v * v for v in values)) or 1.0
    return tuple(v / norm for v in values)


class FakeEmbedder:
    """A unit vector from a hash of the text. Same text, same vector."""

    name: Final = "fake/hash-768"

    async def query(self, text: str) -> tuple[float, ...]:
        return _hash_vector(text)

    async def passages(self, texts: Sequence[str]) -> list[tuple[float, ...]]:
        # The same text as a query and as a passage must match, so a test can
        # put a question in the bank and ask for it back.
        return [_hash_vector(t) for t in texts]


class E5Embedder:
    """multilingual-e5-base, in process. Loaded once, at construction."""

    name: Final = E5_MODEL

    def __init__(self) -> None:
        try:
            from sentence_transformers import (  # type: ignore[import-not-found]
                SentenceTransformer,
            )
        except ImportError as e:  # pragma: no cover - depends on the image
            raise ConfigError(
                "AI_EMBEDDER=e5 needs sentence-transformers, which this image does not "
                "install yet (S4-AI-09). Use AI_EMBEDDER=fake outside production."
            ) from e
        self._model: Any = SentenceTransformer(E5_MODEL)  # pragma: no cover

    async def query(self, text: str) -> tuple[float, ...]:  # pragma: no cover
        vector = await asyncio.to_thread(
            self._model.encode, f"query: {text}", normalize_embeddings=True
        )
        return tuple(float(v) for v in vector)

    async def passages(self, texts: Sequence[str]) -> list[tuple[float, ...]]:  # pragma: no cover
        try:
            vectors = await asyncio.to_thread(
                self._model.encode,
                [f"passage: {t}" for t in texts],
                normalize_embeddings=True,
            )
        except Exception as e:
            raise EmbedderUnavailable(str(e)) from e
        return [tuple(float(v) for v in row) for row in vectors]


def embedder_for(name: str) -> Embedder:
    if name == "fake":
        return FakeEmbedder()
    if name == "e5":
        return E5Embedder()  # pragma: no cover - needs the model weights
    raise ConfigError(f"No embedder named {name!r}.")
