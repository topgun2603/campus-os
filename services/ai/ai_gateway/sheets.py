"""Reading a marked answer sheet: Claude reads, a teacher decides. S4-AI-05.

ADR 0017: Claude reads the scanned sheet - there is no separate OCR vendor -
as a paid add-on whose model the school chooses. The sheet has already been
marked by hand; what is read is the mark written beside each question, and
the total written on the cover, with how sure the model is of each.

The whole output is one ai_proposal of kind 'ocr' per sheet. Nothing here
writes a mark: a teacher reviews the read and confirms it through the API
(PATCH /ai/proposals/:id/confirm), correcting any question first, and the
mark is entered through MarksService (OcrMarksApplier).

The order of work, and where each refusal happens:

  1. The school's add-on. Never switched on, or switched off: 403
     addon_disabled. This month's spend at or over the cap: 403
     addon_cap_reached. Both before a token is spent.
  2. The read, on the rung tiers.py names for 'answer_sheet'. Under ``auto``
     that is Haiku; a read with any field under CONFIDENCE_FLOOR, or any mark
     the model could not read, is *unsure*, and is read again one rung up -
     Sonnet, then Opus - while the cap allows. A fixed tier never escalates.
  3. Validation, twice: structured output holds the answer to the schema, and
     validate() holds it to this paper - every question once, nothing else, no
     mark above its question's maximum, regions on the page. Anything else is
     502 invalid_model_output and nothing is filed.
  4. The review. Every question under the floor or unread, and a total
     written on the sheet that is not what the questions add up to, is
     flagged. Flagged reads lead the teacher's queue; the confirm route will
     not take one until each flag is answered.
  5. One proposal: per question the mark, the confidence and the region of
     the page it was read from (the "crop" the review screen highlights), the
     reads that were paid for, and the tokens and list price of all of them -
     so the monthly cap counts the escalations too.

Consent (ADR 0018) is checked by the API before the bytes are sent, and again
by the database: 0133's trigger refuses an 'ocr' proposal naming a pupil
without consent in force, which reaches the caller as 422 refused.

**Latency.** A teacher waits on the screen for the read of the sheets they
just scanned, so this calls the Messages API directly. The Message Batches
API (half the price, up to a day's wait) suits an overnight run of a whole
exam; that mode is S4-AI-10, not this.
"""

from __future__ import annotations

import base64
import binascii
import json
from dataclasses import dataclass, field
from typing import Any, Final, Protocol
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .bank import Addon
from .contract import Evidence, Kind, ModelOutput, ProposalRequest, SheetReadRequest, Usage
from .observability import get_logger
from .papers import ModelFailure
from .store import ProposalStore, Written
from .tiers import LADDER, TIERS, cost_usd, tier_for

log = get_logger()

#: Below this a field goes to the teacher's review queue, and under ``auto``
#: the sheet is read again one rung up. Provisional: ADR 0017's bake-off on
#: real sheets sets it. Written once, here.
CONFIDENCE_FLOOR: Final = 0.85

#: The most rungs ``auto`` climbs for one sheet: Haiku, then Sonnet, then Opus.
MAX_ESCALATIONS: Final = len(LADDER) - 1

#: Claude's limit on one image; a PDF goes as a document, which allows more.
MAX_IMAGE_BYTES: Final = 5 * 1024 * 1024

#: Marks are numeric(6, 2) and a board's moderation produces quarters (0038).
QUARTER: Final = 0.25

WORK: Final = "answer_sheet"


class SheetError(Exception):
    """A read refused, in words for the teacher, with an HTTP status."""

    def __init__(self, code: str, status: int, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.message = message


class AddonReader(Protocol):
    async def addon(self, tenant_id: UUID) -> Addon | None: ...


# ------------------------------------------------------- what the model says


class Region(BaseModel):
    """Where on the page the mark was read, as fractions of the page."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    page: int = Field(ge=1, le=50)
    x: float = Field(ge=0, le=1, allow_inf_nan=False)
    y: float = Field(ge=0, le=1, allow_inf_nan=False)
    width: float = Field(gt=0, le=1, allow_inf_nan=False)
    height: float = Field(gt=0, le=1, allow_inf_nan=False)


class ReadQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    number: str = Field(min_length=1, max_length=20)
    #: None: the model found no legible mark for this question.
    marks: float | None = Field(ge=0, le=1000, allow_inf_nan=False)
    confidence: float = Field(ge=0, le=1, allow_inf_nan=False)
    region: Region | None


class ReadSheet(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    questions: list[ReadQuestion] = Field(min_length=1, max_length=200)
    #: The total written on the sheet by its marker, if there is one.
    written_total: float | None = Field(alias="writtenTotal", ge=0, le=1000, allow_inf_nan=False)
    written_total_confidence: float = Field(
        alias="writtenTotalConfidence", ge=0, le=1, allow_inf_nan=False
    )


_NUMBER_OR_NULL: Final = {"anyOf": [{"type": "number"}, {"type": "null"}]}

#: The same shape, as the JSON schema handed to the API's structured output.
OUTPUT_SCHEMA: Final[dict[str, Any]] = {
    "type": "object",
    "properties": {
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "number": {"type": "string"},
                    "marks": _NUMBER_OR_NULL,
                    "confidence": {"type": "number"},
                    "region": {
                        "anyOf": [
                            {
                                "type": "object",
                                "properties": {
                                    "page": {"type": "integer"},
                                    "x": {"type": "number"},
                                    "y": {"type": "number"},
                                    "width": {"type": "number"},
                                    "height": {"type": "number"},
                                },
                                "required": ["page", "x", "y", "width", "height"],
                                "additionalProperties": False,
                            },
                            {"type": "null"},
                        ]
                    },
                },
                "required": ["number", "marks", "confidence", "region"],
                "additionalProperties": False,
            },
        },
        "writtenTotal": _NUMBER_OR_NULL,
        "writtenTotalConfidence": {"type": "number"},
    },
    "required": ["questions", "writtenTotal", "writtenTotalConfidence"],
    "additionalProperties": False,
}

SYSTEM_PROMPT: Final = (
    "You read marks from a scanned answer sheet from an Indian school. A teacher has already "
    "marked the sheet by hand. For each question listed, report the mark the teacher wrote for "
    "it - not your own judgement of the answer - with your confidence from 0 to 1 that you read "
    "it correctly, and the region of the page where that mark is written, as fractions of the "
    "page's width and height from its top-left corner (page counts from 1). If no mark is "
    "legible for a question, give marks null and a low confidence; never guess a number. Also "
    "report the total the teacher wrote on the sheet, or null if there is none. Report each "
    "listed question exactly once and no others. Half and quarter marks are ordinary. Never "
    "transcribe the pupil's name or anything else about them: only the marks. A teacher checks "
    "every mark before it counts."
)


@dataclass(frozen=True)
class SheetAsk:
    """What the model is asked: this page, these questions."""

    subject: str
    total_marks: float
    questions: tuple[tuple[str, float], ...]
    media_type: str
    data: str

    def prompt(self) -> str:
        return json.dumps(
            {
                "subject": self.subject,
                "paperTotalMarks": self.total_marks,
                "questions": [{"number": n, "maxMarks": m} for n, m in self.questions],
            },
            ensure_ascii=False,
        )


@dataclass(frozen=True)
class Raw:
    """The model's answer and what it cost."""

    text: str
    model: str
    input_tokens: int
    output_tokens: int


class SheetModel(Protocol):
    @property
    def name(self) -> str: ...

    async def read(self, ask: SheetAsk, model: str) -> Raw: ...


def _bad(message: str) -> SheetError:
    return SheetError("invalid_model_output", 502, f"{message} Nothing was filed; read it again.")


def _is_quarter(value: float) -> bool:
    return abs(value / QUARTER - round(value / QUARTER)) < 1e-9


def validate(raw: Raw, ask: SheetAsk) -> ReadSheet:
    """The model's answer, held to the schema and to this paper's questions."""
    try:
        sheet = ReadSheet.model_validate_json(raw.text)
    except ValidationError as e:
        fields = sorted({".".join(str(p) for p in err["loc"]) for err in e.errors()})[:6]
        raise _bad(
            f"The model's answer was not a read of the sheet in the expected shape "
            f"({', '.join(fields) or 'unreadable'})."
        ) from e

    asked = dict(ask.questions)
    seen: set[str] = set()
    for q in sheet.questions:
        if q.number not in asked:
            raise _bad(f"The model read a question {q.number!r} that is not on this paper.")
        if q.number in seen:
            raise _bad(f"The model read question {q.number} twice.")
        seen.add(q.number)
        if q.marks is not None:
            if q.marks > asked[q.number]:
                raise _bad(
                    f"The model read {q.marks:g} for question {q.number}, which is out of "
                    f"{asked[q.number]:g}."
                )
            if not _is_quarter(q.marks):
                raise _bad(f"The model read {q.marks:g} for question {q.number}: not a mark.")
    missing = [n for n in asked if n not in seen]
    if missing:
        raise _bad(f"The model did not read question(s) {', '.join(missing[:6])}.")
    if sheet.written_total is not None and not _is_quarter(sheet.written_total):
        raise _bad("The model read a total that is not a mark.")
    return sheet


def unsure(sheet: ReadSheet) -> bool:
    """A read worth paying the next rung for: a field under the floor, or unread."""
    return any(q.marks is None or q.confidence < CONFIDENCE_FLOOR for q in sheet.questions)


# ------------------------------------------------------------------- Claude


class AnthropicSheetModel:
    """Claude, through the official SDK (anthropic, AsyncAnthropic), with vision.

    The page goes as a base64 image block - or a document block for a PDF -
    before the text, as the API recommends. Structured output
    (output_config.format) holds the answer to OUTPUT_SCHEMA; validate()
    holds it to the paper. On Sonnet and Opus the server-side refusal
    fallback is on, as for papers (ADR 0016), and the proposal records the
    model that actually answered (response.model).
    """

    name: Final = "anthropic"

    def __init__(self, timeout_seconds: float, client: Any | None = None) -> None:
        if client is None:  # pragma: no cover - the real client needs a key
            import anthropic

            client = anthropic.AsyncAnthropic(timeout=timeout_seconds, max_retries=1)
        self._client = client

    async def read(self, ask: SheetAsk, model: str) -> Raw:
        import anthropic

        source = {"type": "base64", "media_type": ask.media_type, "data": ask.data}
        page: dict[str, Any] = (
            {"type": "document", "source": source}
            if ask.media_type == "application/pdf"
            else {"type": "image", "source": source}
        )
        params: dict[str, Any] = {
            "model": model,
            "max_tokens": 16000,
            "system": SYSTEM_PROMPT,
            "messages": [
                {"role": "user", "content": [page, {"type": "text", "text": ask.prompt()}]}
            ],
            "output_config": {
                "effort": "medium",
                "format": {"type": "json_schema", "schema": OUTPUT_SCHEMA},
            },
        }
        if model != TIERS["haiku"]:
            params["betas"] = ["server-side-fallback-2026-07-01"]
            params["fallbacks"] = "default"
        try:
            response = await self._client.beta.messages.create(**params)
        except anthropic.APITimeoutError as e:
            raise ModelFailure(
                "model_timeout", 504, "The model did not answer in time. Nothing was filed."
            ) from e
        except anthropic.APIStatusError as e:
            raise ModelFailure(
                "model_unavailable",
                502,
                f"The model service refused the request ({e.status_code}). Nothing was filed.",
            ) from e
        except anthropic.APIConnectionError as e:
            raise ModelFailure(
                "model_unavailable", 502, "The model service could not be reached."
            ) from e

        if response.stop_reason == "refusal":
            raise ModelFailure("model_refused", 502, "The model declined to read this sheet.")
        if response.stop_reason == "max_tokens":
            raise ModelFailure(
                "invalid_model_output", 502, "The model's answer was cut off. Nothing was filed."
            )
        text = "".join(block.text for block in response.content if block.type == "text")
        return Raw(
            text=text,
            model=str(response.model),
            input_tokens=int(response.usage.input_tokens),
            output_tokens=int(response.usage.output_tokens),
        )


class FakeSheetModel:
    """Deterministic, labelled, refused in production: full marks, fully sure."""

    name: Final = "fake"

    async def read(self, ask: SheetAsk, model: str) -> Raw:
        questions = [
            {
                "number": n,
                "marks": m,
                "confidence": 1.0,
                "region": {"page": 1, "x": 0.8, "y": 0.1 + 0.05 * i, "width": 0.1, "height": 0.04},
            }
            for i, (n, m) in enumerate(ask.questions)
        ]
        return Raw(
            text=json.dumps(
                {
                    "questions": questions,
                    "writtenTotal": sum(m for _, m in ask.questions),
                    "writtenTotalConfidence": 1.0,
                }
            ),
            model="fake/sheet-1",
            input_tokens=0,
            output_tokens=0,
        )


def sheet_model_for(name: str, timeout_seconds: float) -> SheetModel:
    if name == "anthropic":
        return AnthropicSheetModel(timeout_seconds)  # pragma: no cover - needs a key
    return FakeSheetModel()


# ----------------------------------------------------------------- service


@dataclass
class _Attempt:
    escalation: int
    model: str
    raw: Raw | None = None
    sheet: ReadSheet | None = None
    #: Why this read was not used: an error code, or None for a good read.
    failed: str | None = None
    error: SheetError | ModelFailure | None = None
    cost: float | None = None

    def record(self) -> dict[str, Any]:
        return {
            "escalation": self.escalation,
            "model": self.raw.model if self.raw else self.model,
            "inputTokens": self.raw.input_tokens if self.raw else 0,
            "outputTokens": self.raw.output_tokens if self.raw else 0,
            "costUsd": self.cost,
            "outcome": self.failed or ("unsure" if self.sheet and unsure(self.sheet) else "sure"),
        }


@dataclass
class _Reads:
    attempts: list[_Attempt] = field(default_factory=list)

    @property
    def input_tokens(self) -> int:
        return sum(a.raw.input_tokens for a in self.attempts if a.raw)

    @property
    def output_tokens(self) -> int:
        return sum(a.raw.output_tokens for a in self.attempts if a.raw)

    @property
    def cost(self) -> float | None:
        costs = [a.cost for a in self.attempts if a.raw]
        if not costs or any(c is None for c in costs):
            return None
        return round(sum(c for c in costs if c is not None), 6)

    @property
    def best(self) -> _Attempt | None:
        """The read from the highest rung that answered well."""
        good = [a for a in self.attempts if a.sheet is not None]
        return good[-1] if good else None


def _decode(request: SheetReadRequest) -> None:
    """Refuse bytes that are not base64, or an image over Claude's limit."""
    try:
        size = len(base64.b64decode(request.image.data, validate=True))
    except (binascii.Error, ValueError) as e:
        raise SheetError("invalid_request", 422, "Invalid fields: image.data.") from e
    if request.image.media_type != "application/pdf" and size > MAX_IMAGE_BYTES:
        raise SheetError(
            "image_too_large",
            413,
            "This scan is over 5 MB as an image. Scan it again at a lower resolution.",
        )


class SheetService:
    def __init__(self, addons: AddonReader, store: ProposalStore, model: SheetModel) -> None:
        self._addons = addons
        self._store = store
        self._model = model

    async def read(self, request: SheetReadRequest, request_id: str) -> Written:
        _decode(request)
        addon = await self._addons.addon(request.tenant_id)
        if addon is None or not addon.enabled:
            raise SheetError(
                "addon_disabled",
                403,
                "The Claude add-on is not switched on for this school, so answer sheets cannot be "
                "read by a model. Enter the marks on the mark sheet.",
            )
        if addon.cap_usd is not None and addon.spent_usd >= addon.cap_usd:
            raise SheetError(
                "addon_cap_reached",
                403,
                f"This month's Claude spend (US${addon.spent_usd:.2f}) has reached the school's "
                f"cap of US${addon.cap_usd:.2f}. Sheets will be read again next month, or sooner "
                "if the school raises its cap. Enter the marks on the mark sheet.",
            )

        ask = SheetAsk(
            subject=request.subject_name,
            total_marks=request.total_marks,
            questions=tuple((q.number, q.max_marks) for q in request.questions),
            media_type=request.image.media_type,
            data=request.image.data,
        )
        if len({n for n, _ in ask.questions}) != len(ask.questions):
            raise SheetError("invalid_request", 422, "Invalid fields: questions.")

        reads = await self._read_with_escalation(ask, addon)
        best = reads.best
        if best is None or best.sheet is None:
            # Every read failed; the first failure is the one to report.
            first = reads.attempts[0]
            raise _failure_of(first)

        output = self._output(request, best, reads)
        return await self._store.write(
            ProposalRequest(
                tenant_id=request.tenant_id,
                branch_id=request.branch_id,
                kind=Kind.OCR,
                entity_type="exam_paper",
                entity_id=request.paper_id,
                requested_by=request.requested_by,
                idempotency_key=request.idempotency_key,
                supersedes=request.supersedes,
            ),
            output,
            request_id,
        )

    async def _read_with_escalation(self, ask: SheetAsk, addon: Addon) -> _Reads:
        reads = _Reads()
        escalation = 0
        while True:
            model = TIERS[tier_for(addon.tier, WORK, escalation)]
            attempt = _Attempt(escalation=escalation, model=model)
            reads.attempts.append(attempt)
            try:
                attempt.raw = await self._model.read(ask, model)
                attempt.cost = cost_usd(
                    attempt.raw.model, attempt.raw.input_tokens, attempt.raw.output_tokens
                )
                attempt.sheet = validate(attempt.raw, ask)
            except ModelFailure as e:
                attempt.failed = e.code
                attempt.error = e
            except SheetError as e:
                attempt.failed = e.code
                attempt.error = e
                log.info(
                    "Model output refused",
                    extra={
                        "model": attempt.raw.model if attempt.raw else model,
                        "inputTokens": attempt.raw.input_tokens if attempt.raw else 0,
                        "outputTokens": attempt.raw.output_tokens if attempt.raw else 0,
                    },
                )

            if attempt.failed is not None or attempt.sheet is None:
                # A failed first read is the answer. A failed escalation keeps
                # the read below it, which was paid for and is still a read.
                return reads
            if not unsure(attempt.sheet):
                return reads
            if addon.tier != "auto" or escalation >= MAX_ESCALATIONS:
                return reads
            if tier_for(addon.tier, WORK, escalation + 1) == tier_for(addon.tier, WORK, escalation):
                return reads
            spent = addon.spent_usd + (reads.cost or 0.0)
            if addon.cap_usd is not None and spent >= addon.cap_usd:
                # The cap holds mid-sheet too: the teacher reviews what was read.
                return reads
            escalation += 1

    def _output(self, request: SheetReadRequest, best: _Attempt, reads: _Reads) -> ModelOutput:
        sheet = best.sheet
        assert sheet is not None
        raw = best.raw
        assert raw is not None
        maxima = {q.number: q.max_marks for q in request.questions}
        by_number = {q.number: q for q in sheet.questions}
        ordered = [by_number[q.number] for q in request.questions]

        flagged = [q.number for q in ordered if q.marks is None or q.confidence < CONFIDENCE_FLOOR]
        read_total = sum(q.marks for q in ordered if q.marks is not None)
        complete = all(q.marks is not None for q in ordered)
        mismatch = (
            sheet.written_total is not None
            and complete
            and abs(sheet.written_total - read_total) > 1e-9
        )
        over_total = complete and read_total > request.total_marks + 1e-9

        reasons: list[str] = []
        for q in ordered:
            if q.marks is None:
                reasons.append(f"Question {q.number}: no legible mark.")
            elif q.confidence < CONFIDENCE_FLOOR:
                reasons.append(
                    f"Question {q.number}: read {q.marks:g} at {round(q.confidence * 100)}% "
                    "confidence."
                )
        if mismatch:
            reasons.append(
                f"The total written on the sheet is {sheet.written_total:g}; the questions read "
                f"come to {read_total:g}."
            )
        if over_total:
            reasons.append(
                f"The questions read come to {read_total:g}, over the paper's "
                f"{request.total_marks:g}."
            )

        questions = [
            {
                "number": q.number,
                "maxMarks": maxima[q.number],
                "marks": q.marks,
                "confidence": round(q.confidence, 4),
                "region": q.region.model_dump() if q.region else None,
                "needsReview": q.number in flagged,
            }
            for q in ordered
        ]
        payload: dict[str, Any] = {
            "studentId": str(request.student_id),
            "scanId": str(request.scan_id),
            "questions": questions,
            "readTotal": read_total if complete else None,
            "writtenTotal": sheet.written_total,
            "writtenTotalConfidence": round(sheet.written_total_confidence, 4),
            "totalMismatch": mismatch or over_total,
            "review": {
                "needed": bool(flagged) or mismatch or over_total,
                "questions": flagged,
                "reasons": reasons,
            },
            "confidenceFloor": CONFIDENCE_FLOOR,
            "reads": [a.record() for a in reads.attempts],
        }
        # The mark the applier enters when nothing is corrected: only a read
        # that is complete and needs no review is a mark as it stands.
        if complete and not payload["review"]["needed"]:
            payload["marks"] = read_total

        evidence = [
            Evidence(
                signal="ocr_region",
                detail=(
                    f"Question {q.number}: "
                    + (
                        f"read {q.marks:g} of {maxima[q.number]:g}"
                        if q.marks is not None
                        else "no legible mark"
                    )
                    + f", {round(q.confidence * 100)}% sure"
                    + (" - check it against the scan." if q.number in flagged else ".")
                ),
                entity_type="answer_sheet_scan",
                entity_id=request.scan_id,
                weight=round(q.confidence, 4),
            )
            for q in ordered
        ]
        if sheet.written_total is not None:
            evidence.append(
                Evidence(
                    signal="ocr_total",
                    detail=(
                        f"Total written on the sheet: {sheet.written_total:g}; the questions "
                        + (f"read come to {read_total:g}." if complete else "are not all read.")
                    ),
                    entity_type="answer_sheet_scan",
                    entity_id=request.scan_id,
                    weight=round(sheet.written_total_confidence, 4),
                )
            )
        if len(reads.attempts) > 1:
            evidence.append(
                Evidence(
                    signal="ocr_escalated",
                    detail=f"Read {len(reads.attempts)} times, escalating while unsure; the "
                    f"read used is {raw.model}'s.",
                )
            )

        model_label = raw.model if raw.model.startswith("fake/") else f"anthropic/{raw.model}"
        paid = any(a.raw and not a.raw.model.startswith("fake/") for a in reads.attempts)
        usage = (
            Usage(
                input_tokens=reads.input_tokens,
                output_tokens=reads.output_tokens,
                cost_usd=reads.cost,
            )
            if paid
            else None
        )
        return ModelOutput(
            payload=payload,
            evidence=evidence,
            confidence=round(min(q.confidence for q in ordered), 4),
            model=model_label,
            usage=usage,
        )


def _failure_of(attempt: _Attempt) -> SheetError:
    error = attempt.error
    if isinstance(error, SheetError):
        return error
    if isinstance(error, ModelFailure):
        return SheetError(error.code, error.status, error.message)
    return SheetError("model_unavailable", 502, "The model did not read the sheet.")
