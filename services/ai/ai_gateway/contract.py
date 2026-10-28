"""The ai_proposal contract, as the wire sees it.

The table is migration 0055; this is the same shape in Python, which is the
"schema defined twice" ADR 0001 accepted on the condition that the AI
service's write surface stays one table. JSON is camelCase like the API's.

The handoff: "All AI endpoints return a proposal plus its evidence and a
confirm_required: true flag. The client must not present AI output as
committed until a named user confirms." That flag is `confirmRequired`, and
it is a Literal - there is no value of it this service can send that says
otherwise.
"""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

#: The shape of entity_type, and of an evidence signal's name.
SNAKE_NAME = r"^[a-z][a-z0-9_]*$"
#: The API's request-id rule, reused for idempotency keys (0055 checks both).
KEY_SHAPE = r"^[A-Za-z0-9._:-]+$"


class Kind(StrEnum):
    """ai_proposal_kind_known. The handoff's five, and the sixth 0074 added."""

    RISK = "risk"
    #: A drafted paper (S4-AI-04). entity_type 'exam_paper'; payload: paperId,
    #: basis, items[], blueprintMatch, counts. Confirmed onto the paper through
    #: the API's ExamsService. Filed by POST /v1/papers/generate.
    PAPER = "paper"
    #: A read of one child's answer sheet for one paper. entity_type
    #: 'exam_paper'; payload: studentId, marks? | absent?, remark?. Confirmed
    #: into exam_mark through the API's MarksService (S4-AI-02).
    OCR = "ocr"
    ROUTE = "route"
    #: A fee reminder for one overdue bill (S4-AI-06). entity_type 'invoice';
    #: payload: invoiceId, risk {score, band}, nudge {sendAfter, recipients
    #: [{userId, channel|null, why}], reachable}, asOf, features. Confirmed
    #: into the notification outbox through the API's FeeNudgeApplier.
    NUDGE = "nudge"
    #: A practice set suggested for one pupil, chosen from approved bank items
    #: (S3-API-36). Payload: title, subjectId, topic?, reason, itemIds[].
    PRACTICE = "practice"


class Status(StrEnum):
    """ai_proposal_status_known. This service only ever writes PROPOSED."""

    PROPOSED = "proposed"
    ACCEPTED = "accepted"
    REJECTED = "rejected"
    SUPERSEDED = "superseded"


class Wire(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
        frozen=True,
    )


class Evidence(Wire):
    """One reason. A proposal carries at least one, by CHECK and by this type."""

    #: What was read: 'attendance_rate', 'bank_item', 'ocr_region'.
    signal: str = Field(min_length=1, max_length=100, pattern=SNAKE_NAME)
    #: Said plainly, for the person deciding. Not a log line - it is stored.
    detail: str = Field(min_length=1, max_length=500)
    #: The row it came from, where there is one.
    entity_type: str | None = Field(default=None, max_length=100, pattern=SNAKE_NAME)
    entity_id: UUID | None = None
    #: How much it counted - a SHAP contribution, a region's confidence.
    weight: float | None = Field(default=None, allow_inf_nan=False)


class ProposalRequest(Wire):
    """What the API asks for, on behalf of a person or a schedule.

    The tenant is named by the caller because the caller is the API, which has
    already authenticated the person and checked their permission to ask. This
    service does not re-decide that; what it guarantees is that the row lands
    in that tenant and nowhere else (RLS on the insert), and that it is a
    proposal and nothing more (the role's grants).
    """

    tenant_id: UUID
    branch_id: UUID | None = None
    kind: Kind
    entity_type: str = Field(min_length=1, max_length=100, pattern=SNAKE_NAME)
    entity_id: UUID
    #: What the model reads. Never logged.
    inputs: dict[str, Any] = Field(default_factory=dict)
    requested_by: UUID | None = None
    idempotency_key: str | None = Field(
        default=None, min_length=1, max_length=200, pattern=KEY_SHAPE
    )
    #: An undecided earlier proposal about the same thing that this one replaces.
    supersedes: UUID | None = None


class Proposal(Wire):
    """A row of ai_proposal, as written."""

    id: UUID
    tenant_id: UUID
    branch_id: UUID | None
    kind: Kind
    entity_type: str
    entity_id: UUID
    payload: dict[str, Any]
    evidence: list[Evidence] = Field(min_length=1)
    confidence: float | None
    model: str
    status: Status
    requested_by: UUID | None
    request_id: str | None
    idempotency_key: str | None
    supersedes_id: UUID | None
    created_at: datetime
    #: What the model call cost (0119). None when no paid model ran.
    input_tokens: int | None = None
    output_tokens: int | None = None
    cost_usd: float | None = None


class ProposalResponse(Wire):
    proposal: Proposal
    #: Always true. See the module docstring.
    confirm_required: Literal[True] = True


class Usage(Wire):
    """Tokens a paid model call used, and its list price in US dollars."""

    input_tokens: int = Field(ge=0)
    output_tokens: int = Field(ge=0)
    cost_usd: float | None = Field(default=None, ge=0, allow_inf_nan=False)


class ModelOutput(Wire):
    """What a model returns, before it is a row."""

    payload: dict[str, Any]
    evidence: list[Evidence] = Field(min_length=1)
    confidence: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
    #: Provider and version, stored on the row: 'fake/deterministic-1'.
    model: str = Field(min_length=1, max_length=200)
    usage: Usage | None = None


# ------------------------------------------------------------ paper drafting

Difficulty = Literal["easy", "medium", "hard"]
QuestionType = Literal["mcq", "short", "long", "case"]


class Blueprint(Wire):
    """exam_paper's blueprint columns (0033), as the API read them."""

    total_marks: int = Field(gt=0, le=1000)
    easy_pct: int = Field(ge=0, le=100)
    medium_pct: int = Field(ge=0, le=100)
    hard_pct: int = Field(ge=0, le=100)
    #: {"Quadratics": 30, ...}; empty means chapters are not constrained.
    chapter_weightage: dict[str, float] = Field(default_factory=dict, max_length=60)
    question_types: list[QuestionType] = Field(min_length=1, max_length=4)


class LockedItem(Wire):
    """A question the teacher locked: it stays, and its marks are spent."""

    item_id: UUID
    marks: int = Field(gt=0)
    bank_item_id: UUID | None = None
    chapter: str | None = Field(default=None, max_length=200)
    difficulty: Difficulty | None = None


class PaperRequest(Wire):
    """Draft one paper's unlocked questions. Asked by the API for a person."""

    tenant_id: UUID
    branch_id: UUID | None = None
    paper_id: UUID
    subject_id: UUID
    #: For the prompt and the query text; never logged.
    subject_name: str = Field(min_length=1, max_length=200)
    blueprint: Blueprint
    locked: list[LockedItem] = Field(default_factory=list, max_length=200)
    #: Every question on the paper when the API asked, for the confirm route's
    #: staleness check: it is echoed in the payload.
    item_ids: list[UUID] = Field(default_factory=list, max_length=500)
    requested_by: UUID | None = None
    idempotency_key: str | None = Field(
        default=None, min_length=1, max_length=200, pattern=KEY_SHAPE
    )
    supersedes: UUID | None = None


class Problem(Wire):
    """An error body. `error` is a stable code; `message` is for a person."""

    error: str
    message: str


#: One call embeds at most this many texts, and each at most this many characters.
EMBED_BATCH_MAX = 64
EMBED_TEXT_MAX = 8000


class EmbedPassagesRequest(Wire):
    """Texts to embed as stored passages (S4-AI-09). Computed, never stored here."""

    #: Named so the call is attributable in logs; the vectors are not tenant data
    #: and nothing is cached by it.
    tenant_id: UUID
    texts: list[str] = Field(min_length=1, max_length=EMBED_BATCH_MAX)


class EmbedPassagesResponse(Wire):
    #: The model that made them: stored beside each vector as embedding_model.
    model: str
    dimensions: int
    vectors: list[list[float]]
