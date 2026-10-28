"""What the paper drafter reads: one school's question bank and its add-on.

Read, never written. The AI role holds SELECT on question_bank_item,
ai_addon_setting and ai_addon_switch under policies keyed on the tenant the store names for each
transaction (migration 0119), so a read for one school can return nothing of
another's even if a WHERE clause here were wrong.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol
from uuid import UUID


@dataclass(frozen=True)
class Addon:
    """A school's Claude add-on, as the gateway reads it before spending.

    `enabled` is the platform's switch in force now (ai_addon_switch, 0135);
    the tier and the cap are the school's choice (ai_addon_setting); the spend
    is this calendar month's sum of ai_proposal.cost_usd (Asia/Kolkata).
    """

    enabled: bool
    #: 'haiku' | 'sonnet' | 'opus' | 'auto', or None for the default.
    tier: str | None
    #: At most this many US dollars a month; None is no cap.
    cap_usd: float | None = None
    #: What this month's proposals have cost so far, in US dollars.
    spent_usd: float = 0.0


@dataclass(frozen=True)
class BankItem:
    """An approved bank question that could fill part of the blueprint."""

    id: UUID
    chapter: str
    topic: str | None
    question_type: str
    difficulty: str
    marks: int
    prompt: str
    #: Cosine similarity to the query, 0..1, when the item has an embedding
    #: from the same model as the query; None otherwise.
    similarity: float | None


@dataclass(frozen=True)
class BankQuery:
    tenant_id: UUID
    subject_id: UUID
    question_types: tuple[str, ...]
    #: Bank items already on the paper (locked): never drawn twice.
    exclude: tuple[UUID, ...]
    #: The chapter to fill, or None for the whole subject.
    chapter: str | None
    #: The query's embedding, and the model that made it.
    vector: tuple[float, ...]
    embedding_model: str


class BankReader(Protocol):
    async def addon(self, tenant_id: UUID) -> Addon | None: ...

    async def candidates(self, query: BankQuery) -> list[BankItem]: ...

    async def skipped(self, tenant_id: UUID, subject_id: UUID) -> int:
        """Bank items in this subject left out: retired, or poor discrimination."""
        ...


#: Below this point-biserial discrimination an item sorts nobody (0033), and
#: the wizard's "retired items skipped - poor discrimination" leaves it out.
DISCRIMINATION_FLOOR = 0.1

#: A bank item whose chapter is not named exactly like the blueprint's but
#: whose embedding is at least this close to the chapter's is taken as on it.
NEAR_CHAPTER = 0.8
