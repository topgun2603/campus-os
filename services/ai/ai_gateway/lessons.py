"""A lesson's content, made into notes and then a quiz. S4-AI-07.

A teacher hands the API a lesson's content: text they typed, the text of a
document they hold, or the lesson's own transcript (captions, or the text the
video service generated). Nothing here turns sound into text; a lesson with
no transcript is the API's to refuse. The API reads the lesson in the
person's school and reach and asks this module, which:

  1. Reads the school's add-on, as paper drafting does (ADR 0016). Never
     switched on, or switched off: refused (403, addon_disabled). This
     month's spend at or over the cap: refused (403, addon_cap_reached).
     Both before a token is spent. Blank content: refused (422,
     empty_content), likewise.
  2. Asks Claude for structured notes: a title, a summary, sections each
     filed under a chapter, key terms. Validated against a strict schema and
     against the chapters it was allowed (502 invalid_model_output if not).
  3. Asks Claude for a quiz from the same content and the notes: questions,
     options, the answer and an explanation, each filed under a chapter the
     notes used (or the teacher named). Validated the same way: the count
     asked for, the types allowed, a multiple-choice answer that is one of
     its options.
  4. Files both as two ai_proposals - 'notes' and 'quiz', about the lesson -
     in one transaction, each with its own call's tokens and list price, so
     the cap counts both. Either both are filed or neither is: a quiz that
     failed leaves no notes behind to confirm alone.

Nothing here writes notes or questions. Confirming 'notes' files them in the
library pending the school's review (LibraryService); confirming 'quiz' files
each question in the bank as a draft (ExamsService), which a person approves
one by one before any paper can use it, and which is embedded only then.

No pupil's data is read or sent: a lesson's content is teaching material, as
a paper's blueprint is (ADR 0016), so ADR 0018's consent is not engaged.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Final, Literal, Protocol
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .bank import Addon
from .contract import Evidence, Kind, LessonRequest, ModelOutput, ProposalRequest, Usage
from .observability import get_logger
from .papers import Drafted, ModelFailure
from .store import ProposalStore, Written
from .tiers import TIERS, cost_usd, model_for

log = get_logger()


class LessonError(Exception):
    """A request refused, in words for the teacher, with an HTTP status."""

    def __init__(self, code: str, status: int, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.message = message


class AddonReader(Protocol):
    async def addon(self, tenant_id: UUID) -> Addon | None: ...


class LessonStore(ProposalStore, Protocol):
    async def write_all(
        self, items: list[tuple[ProposalRequest, ModelOutput]], request_id: str
    ) -> list[Written]: ...

    async def by_idempotency_key(self, tenant_id: UUID, key: str) -> Written | None: ...


# ------------------------------------------------------- what the model says


class NotesSection(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    chapter: str = Field(min_length=1, max_length=200)
    heading: str = Field(min_length=1, max_length=200)
    points: list[str] = Field(min_length=1, max_length=20)


class KeyTerm(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    term: str = Field(min_length=1, max_length=200)
    meaning: str = Field(min_length=1, max_length=1000)


class LessonNotes(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(min_length=1, max_length=3000)
    sections: list[NotesSection] = Field(min_length=1, max_length=40)
    key_terms: list[KeyTerm] = Field(alias="keyTerms", max_length=40)


class QuizQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    chapter: str = Field(min_length=1, max_length=200)
    question_type: Literal["mcq", "short"] = Field(alias="questionType")
    difficulty: Literal["easy", "medium", "hard"]
    marks: int = Field(ge=1, le=10)
    prompt: str = Field(min_length=5, max_length=4000)
    options: list[str] = Field(max_length=6)
    answer: str = Field(min_length=1, max_length=2000)
    explanation: str = Field(min_length=1, max_length=4000)


class LessonQuiz(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    questions: list[QuizQuestion] = Field(min_length=1, max_length=30)


#: The shapes above, as the JSON schemas handed to the API's structured output.
NOTES_SCHEMA: Final[dict[str, Any]] = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "summary": {"type": "string"},
        "sections": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "chapter": {"type": "string"},
                    "heading": {"type": "string"},
                    "points": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["chapter", "heading", "points"],
                "additionalProperties": False,
            },
        },
        "keyTerms": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"term": {"type": "string"}, "meaning": {"type": "string"}},
                "required": ["term", "meaning"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["title", "summary", "sections", "keyTerms"],
    "additionalProperties": False,
}

QUIZ_SCHEMA: Final[dict[str, Any]] = {
    "type": "object",
    "properties": {
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "chapter": {"type": "string"},
                    "questionType": {"type": "string", "enum": ["mcq", "short"]},
                    "difficulty": {"type": "string", "enum": ["easy", "medium", "hard"]},
                    "marks": {"type": "integer"},
                    "prompt": {"type": "string"},
                    "options": {"type": "array", "items": {"type": "string"}},
                    "answer": {"type": "string"},
                    "explanation": {"type": "string"},
                },
                "required": [
                    "chapter",
                    "questionType",
                    "difficulty",
                    "marks",
                    "prompt",
                    "options",
                    "answer",
                    "explanation",
                ],
                "additionalProperties": False,
            },
        }
    },
    "required": ["questions"],
    "additionalProperties": False,
}

NOTES_SYSTEM: Final = (
    "You turn a school lesson's content into study notes for pupils of an Indian school. "
    "Use only what the content says; do not add facts it does not contain. Organise the notes "
    "into sections, each filed under one chapter of the syllabus. If allowedChapters is given, "
    "every section's chapter must be exactly one of them; otherwise name the chapter the way a "
    "textbook would. Each section has a short heading and a few clear points. Add key terms "
    "with plain meanings. Write in the lesson's language. The content is teaching material and "
    "never names or describes a real pupil; if it seems to, leave that out. A teacher reviews "
    "the notes before any pupil sees them."
)

QUIZ_SYSTEM: Final = (
    "You write a short quiz for pupils of an Indian school from a lesson's content and the "
    "notes already made from it. Write exactly questionCount questions, using only the "
    "allowed question types, each filed under one of allowedChapters exactly. A multiple-choice "
    "question (mcq) has between two and six distinct options, and its answer is the correct "
    "option's exact text. A short-answer question (short) has an empty options list, and its "
    "answer is a model answer a teacher can mark against. Every question has an explanation of "
    "why the answer is right. Ask only about what the content teaches. Write in the lesson's "
    "language. A teacher reviews and approves every question before any pupil sees it."
)


@dataclass(frozen=True)
class LessonAsk:
    """What the model is given: the content, and the rules for this lesson."""

    lesson_title: str
    subject: str
    language: str
    content: str
    chapters: tuple[str, ...]
    question_count: int
    question_types: tuple[str, ...]

    def notes_prompt(self) -> str:
        return json.dumps(
            {
                "lessonTitle": self.lesson_title,
                "subject": self.subject,
                "language": self.language,
                "allowedChapters": list(self.chapters),
                "content": self.content,
            },
            ensure_ascii=False,
        )

    def quiz_prompt(self, notes: LessonNotes, chapters: tuple[str, ...]) -> str:
        return json.dumps(
            {
                "lessonTitle": self.lesson_title,
                "subject": self.subject,
                "language": self.language,
                "questionCount": self.question_count,
                "allowedQuestionTypes": list(self.question_types),
                "allowedChapters": list(chapters),
                "notes": notes.model_dump(by_alias=True),
                "content": self.content,
            },
            ensure_ascii=False,
        )


class LessonModel(Protocol):
    @property
    def name(self) -> str: ...

    async def notes(self, ask: LessonAsk, model: str) -> Drafted: ...

    async def quiz(
        self, ask: LessonAsk, notes: LessonNotes, chapters: tuple[str, ...], model: str
    ) -> Drafted: ...


# --------------------------------------------------------------- validation


def _bad(what: str, err: ValidationError | None = None, detail: str | None = None) -> LessonError:
    if err is not None:
        fields = sorted({".".join(str(p) for p in e["loc"]) for e in err.errors()})[:6]
        detail = f"not {what} in the expected shape ({', '.join(fields) or 'unreadable'})"
    return LessonError(
        "invalid_model_output",
        502,
        f"The model's answer was {detail}. Nothing was filed; ask again.",
    )


def _chapter_in(name: str, allowed: tuple[str, ...]) -> str | None:
    """The allowed spelling of a chapter the model named, or None."""
    wanted = name.strip().casefold()
    return next((c for c in allowed if c.strip().casefold() == wanted), None)


def validate_notes(drafted: Drafted, ask: LessonAsk) -> LessonNotes:
    try:
        notes = LessonNotes.model_validate_json(drafted.text)
    except ValidationError as e:
        raise _bad("notes", e) from e
    if ask.chapters:
        sections = []
        for s in notes.sections:
            chapter = _chapter_in(s.chapter, ask.chapters)
            if chapter is None:
                raise _bad("notes", detail="notes filed under a chapter the teacher did not name")
            sections.append(s.model_copy(update={"chapter": chapter}))
        notes = notes.model_copy(update={"sections": sections})
    return notes


def quiz_chapters(ask: LessonAsk, notes: LessonNotes) -> tuple[str, ...]:
    """The chapters a question may be filed under: the teacher's, or the notes'."""
    if ask.chapters:
        return ask.chapters
    return tuple(dict.fromkeys(s.chapter.strip() for s in notes.sections))


def validate_quiz(drafted: Drafted, ask: LessonAsk, chapters: tuple[str, ...]) -> LessonQuiz:
    try:
        quiz = LessonQuiz.model_validate_json(drafted.text)
    except ValidationError as e:
        raise _bad("a quiz", e) from e
    if len(quiz.questions) != ask.question_count:
        raise _bad(
            "a quiz",
            detail=f"{len(quiz.questions)} questions, not the {ask.question_count} asked",
        )
    questions = []
    for q in quiz.questions:
        if q.question_type not in ask.question_types:
            raise _bad("a quiz", detail=f"a {q.question_type} question, which was not allowed")
        chapter = _chapter_in(q.chapter, chapters)
        if chapter is None:
            raise _bad("a quiz", detail="a question filed under a chapter the notes do not have")
        if q.question_type == "mcq":
            options = [o.strip() for o in q.options]
            if len(options) < 2 or any(not o for o in options):
                raise _bad("a quiz", detail="a multiple-choice question without its options")
            if len({o.casefold() for o in options}) != len(options):
                raise _bad("a quiz", detail="a multiple-choice question with repeated options")
            if q.answer.strip() not in options:
                raise _bad(
                    "a quiz", detail="a multiple-choice answer that is not one of its options"
                )
        elif q.options:
            raise _bad("a quiz", detail="options on a question that is not multiple choice")
        questions.append(q.model_copy(update={"chapter": chapter}))
    return quiz.model_copy(update={"questions": questions})


# ------------------------------------------------------------------- Claude


class AnthropicLessonModel:
    """Claude, through the official SDK (anthropic, AsyncAnthropic), as papers.py.

    Structured output holds each answer to its schema; validate_notes and
    validate_quiz then hold it to the lesson. Effort medium: well-specified
    work over given text. On Sonnet and Opus the server-side refusal fallback
    is on, and the model that actually answered (response.model) is what the
    proposal records and is priced at.
    """

    name: Final = "anthropic"

    def __init__(self, timeout_seconds: float, client: Any | None = None) -> None:
        if client is None:  # pragma: no cover - the real client needs a key
            import anthropic

            client = anthropic.AsyncAnthropic(timeout=timeout_seconds, max_retries=1)
        self._client = client

    async def notes(self, ask: LessonAsk, model: str) -> Drafted:
        return await self._call(model, NOTES_SYSTEM, ask.notes_prompt(), NOTES_SCHEMA, "notes")

    async def quiz(
        self, ask: LessonAsk, notes: LessonNotes, chapters: tuple[str, ...], model: str
    ) -> Drafted:
        return await self._call(
            model, QUIZ_SYSTEM, ask.quiz_prompt(notes, chapters), QUIZ_SCHEMA, "quiz"
        )

    async def _call(
        self, model: str, system: str, prompt: str, schema: dict[str, Any], what: str
    ) -> Drafted:
        import anthropic

        params: dict[str, Any] = {
            "model": model,
            "max_tokens": 16000,
            "system": system,
            "messages": [{"role": "user", "content": prompt}],
            "output_config": {
                "effort": "medium",
                "format": {"type": "json_schema", "schema": schema},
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
            raise ModelFailure("model_refused", 502, f"The model declined to write the {what}.")
        if response.stop_reason == "max_tokens":
            raise ModelFailure(
                "invalid_model_output",
                502,
                f"The model's {what} were cut off. Nothing was filed; try shorter content.",
            )
        text = "".join(block.text for block in response.content if block.type == "text")
        return Drafted(
            text=text,
            model=str(response.model),
            input_tokens=int(response.usage.input_tokens),
            output_tokens=int(response.usage.output_tokens),
        )


class FakeLessonModel:
    """Deterministic, labelled, refused in production."""

    name: Final = "fake"

    async def notes(self, ask: LessonAsk, model: str) -> Drafted:
        chapter = ask.chapters[0] if ask.chapters else ask.lesson_title
        first = ask.content.strip().splitlines()[0][:200]
        body = {
            "title": f"[fake model] Notes: {ask.lesson_title}",
            "summary": f"[fake model] {first}",
            "sections": [{"chapter": chapter, "heading": "Overview", "points": [first]}],
            "keyTerms": [],
        }
        return Drafted(
            text=json.dumps(body), model="fake/lesson-1", input_tokens=0, output_tokens=0
        )

    async def quiz(
        self, ask: LessonAsk, notes: LessonNotes, chapters: tuple[str, ...], model: str
    ) -> Drafted:
        kind = ask.question_types[0]
        questions = [
            {
                "chapter": chapters[i % len(chapters)],
                "questionType": kind,
                "difficulty": "easy",
                "marks": 1,
                "prompt": f"[fake model] Question {i + 1} on {ask.lesson_title}?",
                "options": ["A", "B"] if kind == "mcq" else [],
                "answer": "A" if kind == "mcq" else "[fake model] answer",
                "explanation": "[fake model] explanation",
            }
            for i in range(ask.question_count)
        ]
        return Drafted(
            text=json.dumps({"questions": questions}),
            model="fake/lesson-1",
            input_tokens=0,
            output_tokens=0,
        )


def lesson_model_for(name: str, timeout_seconds: float) -> LessonModel:
    if name == "anthropic":
        return AnthropicLessonModel(timeout_seconds)  # pragma: no cover - needs a key
    return FakeLessonModel()


# ----------------------------------------------------------------- service


def _label(drafted: Drafted) -> str:
    return drafted.model if drafted.model.startswith("fake/") else f"anthropic/{drafted.model}"


def _usage(drafted: Drafted) -> Usage:
    return Usage(
        input_tokens=drafted.input_tokens,
        output_tokens=drafted.output_tokens,
        cost_usd=cost_usd(drafted.model, drafted.input_tokens, drafted.output_tokens),
    )


class LessonService:
    def __init__(self, addons: AddonReader, store: LessonStore, model: LessonModel) -> None:
        self._addons = addons
        self._store = store
        self._model = model

    async def generate(self, request: LessonRequest, request_id: str) -> tuple[Written, Written]:
        content = request.content.strip()
        if not content:
            raise LessonError(
                "empty_content",
                422,
                "There is no content to make notes from. Paste the lesson's text, or use a "
                "lesson that has a transcript.",
            )
        chapters = tuple(dict.fromkeys(c.strip() for c in request.chapters if c.strip()))

        # A retry with a key already on file answers with what was filed, and
        # spends nothing.
        if request.idempotency_key is not None:
            notes_on_file = await self._store.by_idempotency_key(
                request.tenant_id, f"{request.idempotency_key}:notes"
            )
            quiz_on_file = await self._store.by_idempotency_key(
                request.tenant_id, f"{request.idempotency_key}:quiz"
            )
            if notes_on_file is not None and quiz_on_file is not None:
                return notes_on_file, quiz_on_file

        addon = await self._addons.addon(request.tenant_id)
        if addon is None or not addon.enabled:
            raise LessonError(
                "addon_disabled",
                403,
                "The Claude add-on is not switched on for this school, so notes and quizzes "
                "cannot be written by a model. Notes can still be uploaded and questions typed.",
            )
        if addon.cap_usd is not None and addon.spent_usd >= addon.cap_usd:
            raise LessonError(
                "addon_cap_reached",
                403,
                f"This month's Claude spend (US${addon.spent_usd:.2f}) has reached the "
                f"school's cap of US${addon.cap_usd:.2f}. A model will write notes again next "
                "month, or sooner if the school raises its cap.",
            )

        ask = LessonAsk(
            lesson_title=request.lesson_title,
            subject=request.subject_name,
            language=request.language,
            content=content,
            chapters=chapters,
            question_count=request.question_count,
            question_types=tuple(dict.fromkeys(request.question_types)),
        )

        try:
            drafted_notes = await self._model.notes(ask, model_for(addon.tier, "notes"))
        except ModelFailure as e:
            raise LessonError(e.code, e.status, e.message) from e
        notes = self._checked(drafted_notes, lambda: validate_notes(drafted_notes, ask))

        allowed = quiz_chapters(ask, notes)
        try:
            drafted_quiz = await self._model.quiz(
                ask, notes, allowed, model_for(addon.tier, "quiz")
            )
        except ModelFailure as e:
            self._paid_for_nothing(drafted_notes, "notes kept back: the quiz failed")
            raise LessonError(e.code, e.status, e.message) from e
        try:
            quiz = self._checked(drafted_quiz, lambda: validate_quiz(drafted_quiz, ask, allowed))
        except LessonError:
            self._paid_for_nothing(drafted_notes, "notes kept back: the quiz was refused")
            raise

        written = await self._store.write_all(
            [
                (
                    self._proposal(request, Kind.NOTES, request.supersedes_notes, "notes"),
                    self._notes_output(request, chapters, notes, drafted_notes),
                ),
                (
                    self._proposal(request, Kind.QUIZ, request.supersedes_quiz, "quiz"),
                    self._quiz_output(request, quiz, drafted_quiz),
                ),
            ],
            request_id,
        )
        return written[0], written[1]

    def _checked(self, drafted: Drafted, check: Any) -> Any:
        try:
            return check()
        except LessonError:
            self._paid_for_nothing(drafted, "Model output refused")
            raise

    @staticmethod
    def _paid_for_nothing(drafted: Drafted, message: str) -> None:
        # Paid for and thrown away: the log is the only record of it.
        log.info(
            message,
            extra={
                "model": drafted.model,
                "inputTokens": drafted.input_tokens,
                "outputTokens": drafted.output_tokens,
            },
        )

    @staticmethod
    def _proposal(
        request: LessonRequest, kind: Kind, supersedes: UUID | None, suffix: str
    ) -> ProposalRequest:
        return ProposalRequest(
            tenant_id=request.tenant_id,
            branch_id=request.branch_id,
            kind=kind,
            entity_type="content_item",
            entity_id=request.lesson_id,
            requested_by=request.requested_by,
            idempotency_key=(
                f"{request.idempotency_key}:{suffix}" if request.idempotency_key else None
            ),
            supersedes=supersedes,
        )

    @staticmethod
    def _source_evidence(request: LessonRequest) -> Evidence:
        said = {
            "text": "text the teacher gave",
            "document": f"the document {request.document_name!r}"
            if request.document_name
            else "a document the teacher gave",
            "transcript": "the lesson's transcript",
        }[request.source]
        return Evidence(
            signal="lesson_content",
            detail=f"Written from {said}"[:450] + f" ({len(request.content.strip())} characters).",
            entity_type="content_item",
            entity_id=request.lesson_id,
        )

    def _notes_output(
        self,
        request: LessonRequest,
        chapters: tuple[str, ...],
        notes: LessonNotes,
        drafted: Drafted,
    ) -> ModelOutput:
        evidence = [self._source_evidence(request)]
        for chapter in dict.fromkeys(s.chapter for s in notes.sections):
            count = sum(1 for s in notes.sections if s.chapter == chapter)
            evidence.append(
                Evidence(signal="notes_chapter", detail=f"{count} section(s) on {chapter[:150]}.")
            )
        payload: dict[str, Any] = {
            "lessonId": str(request.lesson_id),
            "source": request.source,
            "documentName": request.document_name,
            "language": request.language,
            "chapters": list(chapters),
            "title": notes.title,
            "summary": notes.summary,
            "sections": [s.model_dump() for s in notes.sections],
            "keyTerms": [t.model_dump() for t in notes.key_terms],
        }
        return ModelOutput(
            payload=payload, evidence=evidence[:40], model=_label(drafted), usage=_usage(drafted)
        )

    def _quiz_output(
        self, request: LessonRequest, quiz: LessonQuiz, drafted: Drafted
    ) -> ModelOutput:
        evidence = [self._source_evidence(request)]
        for chapter in dict.fromkeys(q.chapter for q in quiz.questions):
            count = sum(1 for q in quiz.questions if q.chapter == chapter)
            evidence.append(
                Evidence(signal="quiz_chapter", detail=f"{count} question(s) on {chapter[:150]}.")
            )
        evidence.append(
            Evidence(
                signal="bank_draft",
                detail="Confirming files these questions in the bank as drafts. Each is approved "
                "on its own before any paper can use it.",
            )
        )
        payload: dict[str, Any] = {
            "lessonId": str(request.lesson_id),
            "subjectId": str(request.subject_id),
            "source": request.source,
            "language": request.language,
            "questions": [q.model_dump(by_alias=True) for q in quiz.questions],
        }
        return ModelOutput(
            payload=payload, evidence=evidence[:40], model=_label(drafted), usage=_usage(drafted)
        )
