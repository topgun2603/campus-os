"""Drafting an exam paper: the bank first, Claude only for the gaps. S4-AI-04.

The wizard's second step, as the prototype draws it: "Pulls from the bank
first, generates new items only for gaps", with "From question bank: 22
items", "Newly generated: 8 items - flagged for closer review", "Blueprint
match: 96%" and "Retired items skipped: 5". This module is that step, and its
whole output is one ai_proposal of kind 'paper'. Nothing here writes a paper:
a person confirms the proposal through the API (PATCH /ai/proposals/:id/
confirm), which places the questions through ExamsService.

The order of work, and where each refusal happens:

  1. The school's add-on. No row, or switched off: refused (403) before a
     token is spent. The tier it chose names the model (ADR 0016).
  2. The plan. The blueprint's difficulty mix and chapter weightage, applied
     to the marks the locked questions leave, in whole marks.
  3. Retrieval. Per chapter, the school's approved items of the allowed types,
     ranked by pgvector cosine similarity to the chapter, under RLS (store.py).
  4. The fill. Greedy, slot by slot. What the bank cannot cover is a gap. If
     the gaps are more than half the marks to fill, the bank is too small for
     this blueprint and the request is refused (422) - before the model runs.
  5. The gaps, and only the gaps, go to the model. Its answer is parsed and
     validated against a strict schema and against the gaps it was asked to
     fill; anything else is refused (502) and nothing is filed.
  6. One proposal, with the bank items and the gaps as its evidence, and the
     tokens and list price of the call.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Final, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .bank import BankItem, BankQuery, BankReader
from .contract import (
    Evidence,
    Kind,
    ModelOutput,
    PaperRequest,
    ProposalRequest,
    Usage,
)
from .embeddings import Embedder
from .observability import get_logger
from .store import ProposalStore, Written

# ------------------------------------------------------------------ models

#: The add-on's tiers (ADR 0016). The school chooses; Sonnet is the default.
TIERS: Final[dict[str, str]] = {
    "haiku": "claude-haiku-5-5",
    "sonnet": "claude-sonnet-5-5",
    "opus": "claude-opus-5-5",
}
DEFAULT_TIER: Final = "sonnet"
#: What 'auto' means for a paper: Sonnet. Writing a handful of questions to a
#: blueprint is everyday work, and the review queue catches what it misses.
AUTO_TIER_FOR_PAPERS: Final = "sonnet"

#: List price, US dollars per million tokens (input, output). Haiku's is the
#: under-100K-prompt rate; a gap request is a few thousand tokens.
PRICES_PER_MTOK: Final[dict[str, tuple[float, float]]] = {
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-opus-5-5": (4.00, 20.00),
}

#: At most this share of the marks to fill may be newly written. Beyond it the
#: bank is too small for the blueprint, and a paper that is mostly a model's is
#: not "the bank first".
MAX_GENERATED_SHARE: Final = 0.5
MAX_GENERATED_QUESTIONS: Final = 40

log = get_logger()


def model_for(tier: str | None) -> str:
    if tier == "auto":
        tier = AUTO_TIER_FOR_PAPERS
    return TIERS.get(tier or DEFAULT_TIER, TIERS[DEFAULT_TIER])


def cost_usd(model: str, input_tokens: int, output_tokens: int) -> float | None:
    price = PRICES_PER_MTOK.get(model)
    if price is None:
        return None
    return round((input_tokens * price[0] + output_tokens * price[1]) / 1_000_000, 6)


class PaperError(Exception):
    """A draft refused, in words for the teacher, with an HTTP status."""

    def __init__(self, code: str, status: int, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.message = message


# -------------------------------------------------------------------- plan

DIFFICULTIES: Final = ("easy", "medium", "hard")


@dataclass(frozen=True)
class Slot:
    """Marks the blueprint wants in one chapter at one difficulty."""

    chapter: str | None
    difficulty: str
    marks: int


def plan(request: PaperRequest) -> list[Slot]:
    """The blueprint, applied to the marks the locked questions leave.

    Whole marks, by largest remainder, so the slots add up exactly.
    """
    bp = request.blueprint
    remaining = bp.total_marks - sum(i.marks for i in request.locked)
    if remaining < 0:
        raise PaperError(
            "locked_exceed_total",
            422,
            "The locked questions are worth more than the paper's total. Unlock one or "
            "raise the total.",
        )
    if remaining == 0:
        raise PaperError(
            "nothing_to_fill",
            422,
            "Every mark on this paper is already in a locked question. Unlock some to redraw them.",
        )

    chapters: list[tuple[str | None, float]] = [
        (name, float(weight)) for name, weight in bp.chapter_weightage.items() if weight > 0
    ] or [(None, 100.0)]
    chapter_total = sum(w for _, w in chapters)
    mix = list(zip(DIFFICULTIES, (bp.easy_pct, bp.medium_pct, bp.hard_pct), strict=True))
    mix_total = sum(p for _, p in mix) or 1

    exact = [
        (chapter, difficulty, remaining * (w / chapter_total) * (p / mix_total))
        for chapter, w in chapters
        for difficulty, p in mix
        if p > 0
    ]
    floors = [int(x) for _, _, x in exact]
    short = remaining - sum(floors)
    by_remainder = sorted(range(len(exact)), key=lambda i: exact[i][2] - floors[i], reverse=True)
    for i in by_remainder[:short]:
        floors[i] += 1
    return [
        Slot(chapter=c, difficulty=d, marks=m)
        for (c, d, _), m in zip(exact, floors, strict=True)
        if m > 0
    ]


@dataclass(frozen=True)
class Pick:
    slot: Slot
    item: BankItem


def fill(
    slots: list[Slot], pool: dict[str | None, list[BankItem]]
) -> tuple[list[Pick], list[Slot]]:
    """Greedy, slot by slot, in rank order. Returns the picks and the gaps."""
    used: set[Any] = set()
    picks: list[Pick] = []
    gaps: list[Slot] = []
    for slot in slots:
        need = slot.marks
        for item in pool.get(slot.chapter, []):
            if need == 0:
                break
            if item.id in used or item.difficulty != slot.difficulty or item.marks > need:
                continue
            used.add(item.id)
            picks.append(Pick(slot=slot, item=item))
            need -= item.marks
        if need > 0:
            gaps.append(Slot(chapter=slot.chapter, difficulty=slot.difficulty, marks=need))
    return picks, gaps


# ------------------------------------------------------- what the model says

QuestionType = Literal["mcq", "short", "long", "case"]


class DraftedQuestion(BaseModel):
    """One question as the model must return it. Anything else is refused."""

    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    gap: int = Field(ge=0)
    question_type: QuestionType = Field(alias="questionType")
    marks: int = Field(ge=1, le=100)
    prompt: str = Field(min_length=5, max_length=4000)
    options: list[str] = Field(max_length=6)
    answer_key: str = Field(alias="answerKey", min_length=1, max_length=2000)


class DraftedPaper(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    questions: list[DraftedQuestion] = Field(min_length=1, max_length=MAX_GENERATED_QUESTIONS)


#: The same shape, as the JSON schema handed to the API's structured output.
OUTPUT_SCHEMA: Final[dict[str, Any]] = {
    "type": "object",
    "properties": {
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "gap": {"type": "integer"},
                    "questionType": {"type": "string", "enum": ["mcq", "short", "long", "case"]},
                    "marks": {"type": "integer"},
                    "prompt": {"type": "string"},
                    "options": {"type": "array", "items": {"type": "string"}},
                    "answerKey": {"type": "string"},
                },
                "required": ["gap", "questionType", "marks", "prompt", "options", "answerKey"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["questions"],
    "additionalProperties": False,
}


@dataclass(frozen=True)
class GapRequest:
    """What the model is asked: these gaps, in this subject, these types."""

    subject: str
    gaps: tuple[Slot, ...]
    question_types: tuple[str, ...]
    #: A few of the school's own approved questions, for register and level.
    examples: tuple[str, ...]

    def prompt(self) -> str:
        return json.dumps(
            {
                "subject": self.subject,
                "allowedQuestionTypes": list(self.question_types),
                "gaps": [
                    {
                        "gap": i,
                        "chapter": g.chapter or f"any part of {self.subject}",
                        "difficulty": g.difficulty,
                        "marks": g.marks,
                    }
                    for i, g in enumerate(self.gaps)
                ],
                "examplesFromTheSchoolsBank": list(self.examples),
            },
            ensure_ascii=False,
        )


SYSTEM_PROMPT: Final = (
    "You write school examination questions for an Indian school's exam paper. The school's "
    "question bank has already supplied most of the paper; you fill only the gaps listed. "
    "For each gap, write one or more questions on that chapter at that difficulty whose marks "
    "add up to exactly the gap's marks. Use only the allowed question types. A multiple-choice "
    "question (mcq) has between two and six options and its answerKey is the correct option's "
    "text; any other type has an empty options list and its answerKey is a model answer a "
    "teacher can mark against. Match the level and register of the examples. Questions are "
    "about the subject only and never name or describe a real pupil. A teacher reviews every "
    "question before any pupil sees it."
)


@dataclass(frozen=True)
class Drafted:
    """The model's raw answer and what it cost."""

    text: str
    model: str
    input_tokens: int
    output_tokens: int


class ModelFailure(Exception):
    """The model did not answer usefully: an error, a timeout, a refusal."""

    def __init__(self, code: str, status: int, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.message = message


class PaperModel(Protocol):
    @property
    def name(self) -> str: ...

    async def draft(self, ask: GapRequest, model: str) -> Drafted: ...


def _bad(message: str) -> PaperError:
    return PaperError("invalid_model_output", 502, message)


def validate(drafted: Drafted, ask: GapRequest) -> list[DraftedQuestion]:
    """The model's answer, checked against the schema and against the gaps.

    The structured-output constraint makes a well-formed answer likely; it
    does not make it a fill of these gaps. Every rule here is one a teacher
    would otherwise discover on the paper.
    """
    try:
        paper = DraftedPaper.model_validate_json(drafted.text)
    except ValidationError as e:
        fields = sorted({".".join(str(p) for p in err["loc"]) for err in e.errors()})[:6]
        raise PaperError(
            "invalid_model_output",
            502,
            f"The model's answer was not a set of questions in the expected shape "
            f"({', '.join(fields) or 'unreadable'}). Nothing was filed; ask again.",
        ) from e

    per_gap = [0] * len(ask.gaps)
    for q in paper.questions:
        if q.gap >= len(ask.gaps):
            raise _bad("The model answered a gap it was not asked to fill.")
        if q.question_type not in ask.question_types:
            raise _bad(f"The model wrote a {q.question_type} question; the blueprint forbids it.")
        if q.question_type == "mcq" and len(q.options) < 2:
            raise _bad("The model wrote a multiple-choice question without its options.")
        if q.question_type != "mcq" and q.options:
            raise _bad("The model gave options to a question that is not multiple choice.")
        per_gap[q.gap] += q.marks
    for i, (got, gap) in enumerate(zip(per_gap, ask.gaps, strict=True)):
        if got != gap.marks:
            raise _bad(
                f"The model's questions for gap {i} come to {got} marks, not the "
                f"{gap.marks} asked. Nothing was filed; ask again."
            )
    return list(paper.questions)


# ------------------------------------------------------------------- Claude


class AnthropicPaperModel:
    """Claude, through the official SDK (anthropic, AsyncAnthropic).

    Structured output (output_config.format) holds the answer to the schema;
    validate() then holds it to the gaps. Effort medium: these are short,
    well-specified questions. On Opus and Sonnet the server-side refusal
    fallback is on, so a false-positive decline is retried on a fallback
    model inside the same call; the model that actually answered is what
    response.model says, and that is what the proposal records.
    """

    name: Final = "anthropic"

    def __init__(self, timeout_seconds: float, client: Any | None = None) -> None:
        if client is None:  # pragma: no cover - the real client needs a key
            import anthropic

            client = anthropic.AsyncAnthropic(timeout=timeout_seconds, max_retries=1)
        self._client = client

    async def draft(self, ask: GapRequest, model: str) -> Drafted:
        import anthropic

        params: dict[str, Any] = {
            "model": model,
            "max_tokens": 16000,
            "system": SYSTEM_PROMPT,
            "messages": [{"role": "user", "content": ask.prompt()}],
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
            raise ModelFailure("model_refused", 502, "The model declined to write these questions.")
        if response.stop_reason == "max_tokens":
            raise ModelFailure(
                "invalid_model_output", 502, "The model's answer was cut off. Nothing was filed."
            )
        text = "".join(block.text for block in response.content if block.type == "text")
        return Drafted(
            text=text,
            model=str(response.model),
            input_tokens=int(response.usage.input_tokens),
            output_tokens=int(response.usage.output_tokens),
        )


class FakePaperModel:
    """Deterministic, labelled, refused in production: one question per gap."""

    name: Final = "fake"

    async def draft(self, ask: GapRequest, model: str) -> Drafted:
        kind = "short" if "short" in ask.question_types else ask.question_types[0]
        questions = [
            {
                "gap": i,
                "questionType": kind,
                "marks": gap.marks,
                "prompt": f"[fake model] {gap.difficulty} question: {gap.chapter or ask.subject}.",
                "options": ["A", "B"] if kind == "mcq" else [],
                "answerKey": "A" if kind == "mcq" else "[fake model] answer",
            }
            for i, gap in enumerate(ask.gaps)
        ]
        return Drafted(
            text=json.dumps({"questions": questions}),
            model="fake/paper-1",
            input_tokens=0,
            output_tokens=0,
        )


def paper_model_for(name: str, timeout_seconds: float) -> PaperModel:
    if name == "anthropic":
        return AnthropicPaperModel(timeout_seconds)  # pragma: no cover - needs a key
    return FakePaperModel()


# ----------------------------------------------------------------- service


class PaperService:
    def __init__(
        self, bank: BankReader, store: ProposalStore, embedder: Embedder, model: PaperModel
    ) -> None:
        self._bank = bank
        self._store = store
        self._embedder = embedder
        self._model = model

    async def generate(self, request: PaperRequest, request_id: str) -> Written:
        addon = await self._bank.addon(request.tenant_id)
        if addon is None or not addon.enabled:
            raise PaperError(
                "addon_disabled",
                403,
                "The Claude add-on is not switched on for this school, so papers cannot be drafted "
                "by a model. The paper can still be filled from the bank or typed.",
            )
        model = model_for(addon.tier)

        slots = plan(request)
        remaining = sum(s.marks for s in slots)
        exclude = tuple(i.bank_item_id for i in request.locked if i.bank_item_id is not None)

        pool: dict[str | None, list[BankItem]] = {}
        for chapter in dict.fromkeys(s.chapter for s in slots):
            text = f"{request.subject_name}: {chapter}" if chapter else request.subject_name
            pool[chapter] = await self._bank.candidates(
                BankQuery(
                    tenant_id=request.tenant_id,
                    subject_id=request.subject_id,
                    question_types=tuple(request.blueprint.question_types),
                    exclude=exclude,
                    chapter=chapter,
                    vector=await self._embedder.query(text),
                    embedding_model=self._embedder.name,
                )
            )

        picks, gaps = fill(slots, pool)
        gap_marks = sum(g.marks for g in gaps)
        if gap_marks > MAX_GENERATED_SHARE * remaining:
            short = sorted({f"{g.chapter or 'the subject'} ({g.difficulty})" for g in gaps})
            raise PaperError(
                "bank_too_small",
                422,
                f"The bank covers {remaining - gap_marks} of the {remaining} marks to fill; "
                "at most half may be newly written. Add approved questions for "
                f"{', '.join(short[:6])}, or change the blueprint.",
            )

        generated: list[tuple[Slot, DraftedQuestion]] = []
        usage: Usage | None = None
        model_label = f"bank/{self._embedder.name}"
        if gaps:
            ask = GapRequest(
                subject=request.subject_name,
                gaps=tuple(gaps),
                question_types=tuple(request.blueprint.question_types),
                examples=tuple(p.item.prompt[:400] for p in picks[:5]),
            )
            try:
                drafted = await self._model.draft(ask, model)
            except ModelFailure as e:
                raise PaperError(e.code, e.status, e.message) from e
            usage = Usage(
                input_tokens=drafted.input_tokens,
                output_tokens=drafted.output_tokens,
                cost_usd=cost_usd(drafted.model, drafted.input_tokens, drafted.output_tokens),
            )
            try:
                questions = validate(drafted, ask)
            except PaperError:
                # Paid for and thrown away: the log is the only record of it.
                log.info(
                    "Model output refused",
                    extra={
                        "model": drafted.model,
                        "inputTokens": drafted.input_tokens,
                        "outputTokens": drafted.output_tokens,
                    },
                )
                raise
            generated = [(gaps[q.gap], q) for q in questions]
            model_label = (
                drafted.model if drafted.model.startswith("fake/") else f"anthropic/{drafted.model}"
            )

        skipped = await self._bank.skipped(request.tenant_id, request.subject_id)
        output = self._output(request, slots, picks, gaps, generated, skipped, model_label, usage)
        return await self._store.write(
            ProposalRequest(
                tenant_id=request.tenant_id,
                branch_id=request.branch_id,
                kind=Kind.PAPER,
                entity_type="exam_paper",
                entity_id=request.paper_id,
                requested_by=request.requested_by,
                idempotency_key=request.idempotency_key,
                supersedes=request.supersedes,
            ),
            output,
            request_id,
        )

    def _output(
        self,
        request: PaperRequest,
        slots: list[Slot],
        picks: list[Pick],
        gaps: list[Slot],
        generated: list[tuple[Slot, DraftedQuestion]],
        skipped: int,
        model_label: str,
        usage: Usage | None,
    ) -> ModelOutput:
        items: list[dict[str, Any]] = []
        evidence: list[Evidence] = []
        for slot in slots:
            for pick in (p for p in picks if p.slot is slot):
                it = pick.item
                items.append(
                    {
                        "source": "bank",
                        "bankItemId": str(it.id),
                        # The blueprint's chapter it fills; bankChapter is the bank's
                        # own name for it, which can differ when the match was by meaning.
                        "chapter": slot.chapter or it.chapter,
                        "bankChapter": it.chapter,
                        "difficulty": it.difficulty,
                        "questionType": it.question_type,
                        "marks": it.marks,
                        "similarity": None if it.similarity is None else round(it.similarity, 4),
                    }
                )
                evidence.append(
                    Evidence(
                        signal="bank_item",
                        detail=f"From the bank: {it.difficulty} {it.question_type} on "
                        f"{it.chapter[:150]}, {it.marks} marks.",
                        entity_type="question_bank_item",
                        entity_id=it.id,
                        weight=None if it.similarity is None else round(it.similarity, 4),
                    )
                )
            for gap_slot, q in generated:
                if (gap_slot.chapter, gap_slot.difficulty) != (slot.chapter, slot.difficulty):
                    continue
                items.append(
                    {
                        "source": "generated",
                        "chapter": slot.chapter,
                        "difficulty": slot.difficulty,
                        "questionType": q.question_type,
                        "marks": q.marks,
                        "prompt": q.prompt,
                        "options": list(q.options) or None,
                        "answerKey": q.answer_key,
                    }
                )
        for gap in gaps:
            evidence.append(
                Evidence(
                    signal="bank_gap",
                    detail=f"The bank had no approved {gap.difficulty} question left for "
                    f"{(gap.chapter or request.subject_name)[:150]}: {gap.marks} marks newly "
                    "written. Review them closely.",
                )
            )

        match = blueprint_match(request, items)
        evidence.append(
            Evidence(
                signal="blueprint_match",
                detail=f"Blueprint match {match['overallPct']}%: difficulty and chapter mix "
                "measured against the blueprint, with the locked questions counted.",
                weight=round(match["overallPct"] / 100, 4),
            )
        )
        if skipped:
            evidence.append(
                Evidence(
                    signal="bank_skipped",
                    detail=f"{skipped} bank question(s) in this subject left out: retired, or poor "
                    "discrimination in past use.",
                )
            )

        payload: dict[str, Any] = {
            "paperId": str(request.paper_id),
            "basis": {
                "itemIds": sorted(str(i) for i in request.item_ids),
                "lockedItemIds": sorted(str(i.item_id) for i in request.locked),
            },
            "items": items,
            "blueprintMatch": match,
            "fromBank": len(picks),
            "generated": len(generated),
            "retiredSkipped": skipped,
        }
        return ModelOutput(payload=payload, evidence=evidence, model=model_label, usage=usage)


def blueprint_match(request: PaperRequest, items: list[dict[str, Any]]) -> dict[str, Any]:
    """How close the drafted paper, with its locked questions, is to the blueprint.

    Per dimension, 100 minus half the L1 distance between the blueprint's
    percentages and the paper's - 100 is exact, 0 is disjoint. Questions whose
    difficulty or chapter is unknown (a locked typed question) are left out of
    that dimension rather than guessed.
    """
    bp = request.blueprint
    rows = [(i.get("chapter"), i.get("difficulty"), int(i["marks"])) for i in items] + [
        (lk.chapter, lk.difficulty, lk.marks) for lk in request.locked
    ]

    def score(target: dict[str, float], actual_by: dict[str, int]) -> tuple[float, float]:
        total_target = sum(target.values()) or 1.0
        total_actual = sum(actual_by.values())
        if not total_actual:
            return 100.0, 0.0
        distance = 0.0
        worst = 0.0
        for key in set(target) | set(actual_by):
            t = 100 * target.get(key, 0.0) / total_target
            a = 100 * actual_by.get(key, 0) / total_actual
            distance += abs(t - a)
            worst = max(worst, abs(t - a))
        return round(100 - distance / 2, 1), round(worst, 1)

    by_difficulty: dict[str, int] = {}
    for _, d, m in rows:
        if d:
            by_difficulty[d] = by_difficulty.get(d, 0) + m
    difficulty_pct, difficulty_worst = score(
        {"easy": bp.easy_pct, "medium": bp.medium_pct, "hard": bp.hard_pct}, by_difficulty
    )
    result: dict[str, Any] = {
        "totalMarks": bp.total_marks,
        "itemMarks": sum(m for _, _, m in rows),
        "difficultyPct": difficulty_pct,
        "difficultyWorstGapPct": difficulty_worst,
        "difficultyMarks": by_difficulty,
    }
    scores = [difficulty_pct]
    if bp.chapter_weightage:
        by_chapter: dict[str, int] = {}
        known = {c.lower(): c for c in bp.chapter_weightage}
        for c, _, m in rows:
            if c:
                name = known.get(c.lower(), c)
                by_chapter[name] = by_chapter.get(name, 0) + m
        chapter_pct, chapter_worst = score(dict(bp.chapter_weightage), by_chapter)
        result.update(
            chapterPct=chapter_pct, chapterWorstGapPct=chapter_worst, chapterMarks=by_chapter
        )
        scores.append(chapter_pct)
    result["overallPct"] = round(sum(scores) / len(scores), 1)
    return result
