"""An AI reading of one pupil: strengths, concerns and next steps. S4-AI-11.

The API gathers one pupil's figures - attendance beside the class, published
results beside the class, homework, practice, learning days, awards - words
each one ("86% (26 of 30 days); class 91%") and gives it a key. Claude reads
the figures and writes:

  * a short summary;
  * strengths and concerns, each citing the keys of the figures it rests on;
  * suggested next steps.

Citing by key is the evidence rule made checkable: validate() refuses a
point that cites nothing, or cites a figure the API did not send, so a
concern can never rest on a number the model made up. The filed payload
carries each cited figure's label and value beside the point, as the teacher
and later the family read it.

The whole output is one ai_proposal of kind 'reading' about the student.
Nothing here writes a mark, an attendance row or a student record - the
service's role cannot - and nothing applies a reading to anything: a teacher
approves it for the family to read (S4-WEB-96), and until then it is a draft
staff see.

Two ways in, one model call each:

  POST /v1/readings/read            one pupil now (Read again). The Messages
                                    API, at list price; a teacher is waiting.
  POST /v1/readings/batch           the night's pupils of one school, in ONE
                                    Message Batches request, at half the price.
                                    Files nothing; answers the batch id.
  POST /v1/readings/batch/collect   asks after that batch and, once it has
                                    ended, files a reading per pupil. The API
                                    keeps the batch id (pupil_reading_batch)
                                    and asks again until it has.

Both read the school's add-on first: never switched on, or switched off, is
403 addon_disabled; this month's spend at or over the cap is 403
addon_cap_reached - before a token is spent. Consent (ADR-0018, purpose
ai_performance_analysis) is the API's to check before it sends a pupil, and
the database's again: 0297's trigger refuses a 'reading' naming a pupil
without consent in force, which reaches the caller as refused.

The model is the school's tier, for work 'pupil_reading' (tiers.py: Sonnet
under auto). A reading never escalates: it is validated, not graded.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from typing import Any, Final, Literal, Protocol
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .bank import Addon
from .contract import (
    Evidence,
    Kind,
    ModelOutput,
    ProposalRequest,
    PupilFacts,
    ReadingBatchRequest,
    ReadingBatchSubmitted,
    ReadingCollectRequest,
    ReadingCollectResponse,
    ReadingInput,
    ReadingOutcome,
    ReadingRequest,
    Usage,
)
from .observability import get_logger
from .papers import Drafted, ModelFailure
from .store import ProposalStore, StoreError, Written
from .tiers import TIERS, batch_cost_usd, cost_usd, tier_for

log = get_logger()

WORK: Final = "pupil_reading"
#: At most this many of each list.
MAX_POINTS: Final = 5
MAX_STEPS: Final = 5


class ReadingError(Exception):
    """A reading refused, in words for the teacher, with an HTTP status."""

    def __init__(self, code: str, status: int, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.message = message


class AddonReader(Protocol):
    async def addon(self, tenant_id: UUID) -> Addon | None: ...


# ------------------------------------------------------- what the model says


class Point(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    point: str = Field(min_length=1, max_length=400)
    cites: list[str] = Field(min_length=1, max_length=6)


class Step(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    step: str = Field(min_length=1, max_length=300)


class Reading(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    summary: str = Field(min_length=1, max_length=600)
    strengths: list[Point] = Field(max_length=MAX_POINTS)
    concerns: list[Point] = Field(max_length=MAX_POINTS)
    next_steps: list[Step] = Field(alias="nextSteps", min_length=1, max_length=MAX_STEPS)


_POINTS: Final[dict[str, Any]] = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "point": {"type": "string"},
            "cites": {"type": "array", "items": {"type": "string"}},
        },
        "required": ["point", "cites"],
        "additionalProperties": False,
    },
}

#: The same shape, as the JSON schema handed to the API's structured output.
OUTPUT_SCHEMA: Final[dict[str, Any]] = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "strengths": _POINTS,
        "concerns": _POINTS,
        "nextSteps": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"step": {"type": "string"}},
                "required": ["step"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["summary", "strengths", "concerns", "nextSteps"],
    "additionalProperties": False,
}

SYSTEM_PROMPT: Final = (
    "You write a short reading of one pupil's progress at an Indian school, for their class "
    "teacher, who checks it before the family sees it. You are given figures about the pupil, "
    "each with a key: attendance beside their class, published exam results beside their class, "
    "homework, practice, learning days and awards. Write a summary of two or three sentences; up "
    f"to {MAX_POINTS} strengths and up to {MAX_POINTS} concerns, each one sentence that cites the "
    "keys of the figures it rests on; and one to five practical next steps a teacher or a parent "
    "could take. Use only the figures given: never state a number that is not in them, and never "
    "cite a key that is not listed. A class figure is the whole class's, not any classmate's. "
    "Where the figures are few, say less rather than guess. Do not diagnose, label the child, or "
    "speculate about health, family or behaviour; describe what the figures show. Write plainly "
    "and kindly, in English, about 'the pupil', never by name."
)


@dataclass(frozen=True)
class ReadingAsk:
    """What the model is asked about one pupil."""

    facts: PupilFacts

    def prompt(self) -> str:
        return json.dumps(
            {
                "class": self.facts.class_name,
                "academicYear": self.facts.academic_year,
                "figures": [
                    {"key": f.key, "area": f.area, "label": f.label, "value": f.value}
                    for f in self.facts.figures
                ],
            },
            ensure_ascii=False,
        )

    def params(self, model: str) -> dict[str, Any]:
        """The Messages API request, the same in a batch as alone."""
        return {
            "model": model,
            "max_tokens": 8000,
            "system": SYSTEM_PROMPT,
            "messages": [{"role": "user", "content": self.prompt()}],
            "output_config": {
                "effort": "medium",
                "format": {"type": "json_schema", "schema": OUTPUT_SCHEMA},
            },
        }


@dataclass(frozen=True)
class BatchPoll:
    """Where a batch stands. `results` is keyed by student id, once it has ended."""

    state: Literal["in_progress", "ended", "failed"]
    results: dict[str, Drafted | ModelFailure]
    message: str | None = None


class ReadingModel(Protocol):
    @property
    def name(self) -> str: ...

    async def read(self, ask: ReadingAsk, model: str) -> Drafted: ...

    async def submit(self, asks: list[tuple[str, ReadingAsk]], model: str) -> str:
        """Send every pupil in one batch; answer the batch id. custom_id is the student id."""
        ...

    async def poll(self, batch_id: str, asks: list[tuple[str, ReadingAsk]]) -> BatchPoll: ...


def _bad(message: str) -> ReadingError:
    return ReadingError("invalid_model_output", 502, f"{message} Nothing was filed.")


def validate(drafted: Drafted, ask: ReadingAsk) -> Reading:
    """The model's answer, held to the schema and to the figures it was given."""
    try:
        reading = Reading.model_validate_json(drafted.text)
    except ValidationError as e:
        fields = sorted({".".join(str(p) for p in err["loc"]) for err in e.errors()})[:6]
        raise _bad(
            f"The model's answer was not a reading in the expected shape "
            f"({', '.join(fields) or 'unreadable'})."
        ) from e
    keys = {f.key for f in ask.facts.figures}
    for kind, points in (("strength", reading.strengths), ("concern", reading.concerns)):
        for p in points:
            unknown = [c for c in p.cites if c not in keys]
            if unknown:
                raise _bad(f"A {kind} cites a figure the pupil does not have ({unknown[0]!r}).")
    if not reading.strengths and not reading.concerns:
        raise _bad("The model named neither a strength nor a concern.")
    return reading


# ------------------------------------------------------------------- Claude


def _drafted_from(message: Any) -> Drafted | ModelFailure:
    """One Messages API answer, alone or from a batch, as Drafted or as why not."""
    if message.stop_reason == "refusal":
        return ModelFailure("model_refused", 502, "The model declined to read this pupil.")
    if message.stop_reason == "max_tokens":
        return ModelFailure("invalid_model_output", 502, "The model's reading was cut off.")
    text = "".join(block.text for block in message.content if block.type == "text")
    return Drafted(
        text=text,
        model=str(message.model),
        input_tokens=int(message.usage.input_tokens),
        output_tokens=int(message.usage.output_tokens),
    )


class AnthropicReadingModel:
    """Claude, through the official SDK (anthropic, AsyncAnthropic).

    Alone: the Messages API, with the server-side refusal fallback on Sonnet
    and Opus, as papers.py. In a batch: the Message Batches API, one request
    per pupil with the student id as custom_id - the fallback parameter is
    not accepted there, so a refused pupil is reported and read again another
    night or on demand. Structured output holds each answer to OUTPUT_SCHEMA;
    validate() holds it to the pupil's figures.
    """

    name: Final = "anthropic"

    def __init__(self, timeout_seconds: float, client: Any | None = None) -> None:
        if client is None:  # pragma: no cover - the real client needs a key
            import anthropic

            client = anthropic.AsyncAnthropic(timeout=timeout_seconds, max_retries=1)
        # Any: the SDK's TypedDicts would type each batch request, and a test hands a fake.
        self._client: Any = client

    async def read(self, ask: ReadingAsk, model: str) -> Drafted:
        import anthropic

        params = ask.params(model)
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
        answer = _drafted_from(response)
        if isinstance(answer, ModelFailure):
            raise answer
        return answer

    async def submit(self, asks: list[tuple[str, ReadingAsk]], model: str) -> str:
        import anthropic

        try:
            batch = await self._client.messages.batches.create(
                requests=[{"custom_id": cid, "params": ask.params(model)} for cid, ask in asks]
            )
        except anthropic.APIStatusError as e:
            raise ModelFailure(
                "model_unavailable",
                502,
                f"The model service refused the batch ({e.status_code}). Nothing was sent.",
            ) from e
        except anthropic.APIConnectionError as e:
            raise ModelFailure(
                "model_unavailable", 502, "The model service could not be reached."
            ) from e
        return str(batch.id)

    async def poll(self, batch_id: str, asks: list[tuple[str, ReadingAsk]]) -> BatchPoll:
        import anthropic

        try:
            batch = await self._client.messages.batches.retrieve(batch_id)
            if batch.processing_status != "ended":
                return BatchPoll(state="in_progress", results={})
            results: dict[str, Drafted | ModelFailure] = {}
            async for entry in await self._client.messages.batches.results(batch_id):
                outcome = entry.result
                if outcome.type == "succeeded":
                    results[entry.custom_id] = _drafted_from(outcome.message)
                elif outcome.type == "errored":
                    results[entry.custom_id] = ModelFailure(
                        "model_failed", 502, "The model could not read this pupil tonight."
                    )
                else:  # canceled, expired
                    results[entry.custom_id] = ModelFailure(
                        f"batch_{outcome.type}",
                        502,
                        "This pupil was not read before the batch ended.",
                    )
            return BatchPoll(state="ended", results=results)
        except anthropic.NotFoundError:
            return BatchPoll(
                state="failed", results={}, message="The batch is not known to the model service."
            )
        except (anthropic.APIStatusError, anthropic.APIConnectionError) as e:
            raise ModelFailure(
                "model_unavailable", 502, "The model service could not be asked about the batch."
            ) from e


def _fake_reading(ask: ReadingAsk) -> str:
    figures = ask.facts.figures
    first = figures[0]
    concerns = (
        [{"point": f"[fake model] Worth watching: {figures[1].label}.", "cites": [figures[1].key]}]
        if len(figures) > 1
        else []
    )
    return json.dumps(
        {
            "summary": f"[fake model] A reading from {len(figures)} figures.",
            "strengths": [
                {"point": f"[fake model] {first.label}: {first.value}.", "cites": [first.key]}
            ],
            "concerns": concerns,
            "nextSteps": [{"step": "[fake model] Talk with the pupil about the figures."}],
        }
    )


class FakeReadingModel:
    """Deterministic, labelled, refused in production. Its batches are already over."""

    name: Final = "fake"

    async def read(self, ask: ReadingAsk, model: str) -> Drafted:
        return Drafted(
            text=_fake_reading(ask), model="fake/reading-1", input_tokens=0, output_tokens=0
        )

    async def submit(self, asks: list[tuple[str, ReadingAsk]], model: str) -> str:
        digest = hashlib.sha256("|".join(cid for cid, _ in asks).encode()).hexdigest()[:24]
        return f"fake_{digest}"

    async def poll(self, batch_id: str, asks: list[tuple[str, ReadingAsk]]) -> BatchPoll:
        return BatchPoll(
            state="ended",
            results={
                cid: Drafted(
                    text=_fake_reading(ask), model="fake/reading-1", input_tokens=0, output_tokens=0
                )
                for cid, ask in asks
            },
        )


def reading_model_for(name: str, timeout_seconds: float) -> ReadingModel:
    if name == "anthropic":
        return AnthropicReadingModel(timeout_seconds)  # pragma: no cover - needs a key
    return FakeReadingModel()


# ----------------------------------------------------------------- service


Mode = Literal["nightly", "on_demand"]


class ReadingService:
    def __init__(self, addons: AddonReader, store: ProposalStore, model: ReadingModel) -> None:
        self._addons = addons
        self._store = store
        self._model = model

    async def _addon(self, tenant_id: UUID) -> Addon:
        addon = await self._addons.addon(tenant_id)
        if addon is None or not addon.enabled:
            raise ReadingError(
                "addon_disabled",
                403,
                "The Claude add-on is not switched on for this school, so pupils are not read "
                "by a model.",
            )
        if addon.cap_usd is not None and addon.spent_usd >= addon.cap_usd:
            raise ReadingError(
                "addon_cap_reached",
                403,
                f"This month's Claude spend (US${addon.spent_usd:.2f}) has reached the school's "
                f"cap of US${addon.cap_usd:.2f}. Pupils will be read again next month, or sooner "
                "if the school raises its cap.",
            )
        return addon

    async def read(self, request: ReadingRequest, request_id: str) -> Written:
        """One pupil, now, at list price."""
        addon = await self._addon(request.tenant_id)
        model = TIERS[tier_for(addon.tier, WORK)]
        ask = ReadingAsk(request.facts)
        drafted = await self._model.read(ask, model)
        try:
            reading = validate(drafted, ask)
        except ReadingError:
            _log_refused(drafted)
            raise
        output = _output(request, reading, drafted, "on_demand", batch=False)
        return await self._file(
            request.tenant_id, request, output, request.requested_by, request_id
        )

    async def submit(self, request: ReadingBatchRequest) -> ReadingBatchSubmitted:
        """The night's pupils, in one batch. Files nothing."""
        ids = [str(p.student_id) for p in request.pupils]
        if len(set(ids)) != len(ids):
            raise ReadingError("invalid_request", 422, "Invalid fields: pupils (a pupil twice).")
        addon = await self._addon(request.tenant_id)
        model = TIERS[tier_for(addon.tier, WORK)]
        asks = [(str(p.student_id), ReadingAsk(p.facts)) for p in request.pupils]
        try:
            batch_id = await self._model.submit(asks, model)
        except ModelFailure as e:
            raise ReadingError(e.code, e.status, e.message) from e
        return ReadingBatchSubmitted(batch_id=batch_id, model=model, pupils=len(asks))

    async def collect(
        self, request: ReadingCollectRequest, request_id: str
    ) -> ReadingCollectResponse:
        """Where the batch stands; once it has ended, a reading filed per pupil that was read."""
        asks = [(str(p.student_id), ReadingAsk(p.facts)) for p in request.pupils]
        try:
            poll = await self._model.poll(request.batch_id, asks)
        except ModelFailure as e:
            raise ReadingError(e.code, e.status, e.message) from e
        if poll.state != "ended":
            return ReadingCollectResponse(state=poll.state, message=poll.message)

        outcomes: list[ReadingOutcome] = []
        for pupil, (cid, ask) in zip(request.pupils, asks, strict=True):
            answer = poll.results.get(cid)
            if answer is None:
                outcomes.append(
                    ReadingOutcome(
                        student_id=pupil.student_id,
                        error="model_failed",
                        message="The batch has no answer for this pupil.",
                    )
                )
                continue
            if isinstance(answer, ModelFailure):
                outcomes.append(
                    ReadingOutcome(
                        student_id=pupil.student_id, error=answer.code, message=answer.message
                    )
                )
                continue
            try:
                reading = validate(answer, ask)
                output = _output(pupil, reading, answer, "nightly", batch=True)
                written = await self._file(request.tenant_id, pupil, output, None, request_id)
            except (ReadingError, StoreError) as e:
                if isinstance(e, ReadingError):
                    _log_refused(answer)
                outcomes.append(
                    ReadingOutcome(student_id=pupil.student_id, error=e.code, message=e.message)
                )
                continue
            outcomes.append(
                ReadingOutcome(student_id=pupil.student_id, proposal_id=written.proposal.id)
            )
        return ReadingCollectResponse(state="ended", outcomes=outcomes)

    async def _file(
        self,
        tenant_id: UUID,
        pupil: ReadingInput,
        output: ModelOutput,
        requested_by: UUID | None,
        request_id: str,
    ) -> Written:
        def ask(supersedes: UUID | None) -> ProposalRequest:
            return ProposalRequest(
                tenant_id=tenant_id,
                branch_id=pupil.branch_id,
                kind=Kind.READING,
                entity_type="student",
                entity_id=pupil.student_id,
                requested_by=requested_by,
                idempotency_key=pupil.idempotency_key,
                supersedes=supersedes,
            )

        try:
            return await self._store.write(ask(pupil.supersedes), output, request_id)
        except StoreError as e:
            # The earlier draft was decided (or replaced) while this one was being
            # read: file this one beside it rather than lose it.
            if pupil.supersedes is None or "cannot be superseded" not in e.message:
                raise
            return await self._store.write(ask(None), output, request_id)


def _log_refused(drafted: Drafted) -> None:
    log.info(
        "Model output refused",
        extra={
            "model": drafted.model,
            "inputTokens": drafted.input_tokens,
            "outputTokens": drafted.output_tokens,
        },
    )


def _output(
    pupil: ReadingInput, reading: Reading, drafted: Drafted, mode: Mode, *, batch: bool
) -> ModelOutput:
    figures = {f.key: f for f in pupil.facts.figures}

    def resolved(cites: list[str]) -> list[dict[str, str]]:
        seen: list[str] = []
        for c in cites:
            if c not in seen:
                seen.append(c)
        return [
            {
                "key": c,
                "area": figures[c].area,
                "label": figures[c].label,
                "value": figures[c].value,
            }
            for c in seen
        ]

    payload: dict[str, Any] = {
        "studentId": str(pupil.student_id),
        "asOf": pupil.as_of.isoformat(),
        "mode": mode,
        "language": "en",
        "summary": reading.summary,
        "strengths": [{"point": p.point, "figures": resolved(p.cites)} for p in reading.strengths],
        "concerns": [{"point": p.point, "figures": resolved(p.cites)} for p in reading.concerns],
        "nextSteps": [{"step": s.step} for s in reading.next_steps],
        "facts": pupil.facts.model_dump(mode="json", by_alias=True),
    }

    cited: list[str] = []
    for p in (*reading.strengths, *reading.concerns):
        for c in p.cites:
            if c not in cited:
                cited.append(c)
    evidence = [
        Evidence(
            signal="pupil_figure",
            detail=f"{figures[c].label}: {figures[c].value}"[:500],
            entity_type="student",
            entity_id=pupil.student_id,
        )
        for c in cited
    ]

    fake = drafted.model.startswith("fake/")
    price = batch_cost_usd if batch else cost_usd
    usage = (
        None
        if fake
        else Usage(
            input_tokens=drafted.input_tokens,
            output_tokens=drafted.output_tokens,
            cost_usd=price(drafted.model, drafted.input_tokens, drafted.output_tokens),
        )
    )
    return ModelOutput(
        payload=payload,
        evidence=evidence,
        confidence=None,
        model=drafted.model if fake else f"anthropic/{drafted.model}",
        usage=usage,
    )
