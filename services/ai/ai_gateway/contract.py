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
    #: 'exam_paper'; payload: studentId, scanId, questions[] {number, maxMarks,
    #: marks|null, confidence, region|null, needsReview}, readTotal,
    #: writtenTotal, totalMismatch, review {needed, questions, reasons}, reads[],
    #: and marks only when the read needs no review (S4-AI-05). Confirmed, with
    #: the teacher's corrections, into exam_mark through the API's MarksService
    #: (S4-AI-02). Filed by POST /v1/sheets/read.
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
    #: Notes written from a lesson's content (S4-AI-07, 0178). entity_type
    #: 'content_item', entity_id the lesson; payload: lessonId, source, title,
    #: summary, sections[{chapter, heading, points}], keyTerms. Confirmed into
    #: the library as notes pending review, through the API's LibraryService.
    NOTES = "notes"
    #: A quiz written from the same content (S4-AI-07, 0179). entity_type
    #: 'content_item', entity_id the lesson; payload: lessonId, subjectId,
    #: questions[{chapter, questionType, difficulty, marks, prompt, options,
    #: answer, explanation}]. Confirmed into the question bank as drafts.
    QUIZ = "quiz"
    #: An AI reading of one pupil (S4-AI-11, 0297). entity_type 'student',
    #: entity_id the pupil; payload: studentId, asOf, mode, summary,
    #: strengths[{point, figures[]}], concerns[{point, figures[]}],
    #: nextSteps[{step}], facts. Never applied to a record: a teacher approves
    #: it for parents to read (S4-WEB-96). Filed by POST /v1/readings/read, or
    #: overnight by POST /v1/readings/batch/collect.
    READING = "reading"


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


# ------------------------------------------------------ answer-sheet reading

#: What a scanned sheet may be. The API sniffed the bytes and re-encoded a
#: photo before storing it (storage/clean-upload.ts); this is the second wall.
SheetMediaType = Literal["image/jpeg", "image/png", "image/webp", "application/pdf"]

#: Base64 of at most 20 MB (the API's PDF limit), and a little over.
SHEET_DATA_MAX = 28_000_000


class SheetQuestion(Wire):
    """One question on the paper, as the sheet's marker numbered it."""

    #: The paper's ordinal for it, as a string: "1", "2" ... - what is written
    #: in the margin beside the mark.
    number: str = Field(min_length=1, max_length=20)
    max_marks: float = Field(gt=0, le=1000, allow_inf_nan=False)


class SheetImage(Wire):
    media_type: SheetMediaType
    #: Base64, standard alphabet, no newlines. Never logged.
    data: str = Field(min_length=4, max_length=SHEET_DATA_MAX)


class SheetReadRequest(Wire):
    """Read one child's marked answer sheet for one paper (S4-AI-05).

    The API has already checked the person may mark this child, that the
    child's guardian consented to AI reading (S4-API-06), and that the scan is
    this school's. It sends the bytes: this service holds no file store, and
    its database role reads no scan.
    """

    tenant_id: UUID
    branch_id: UUID | None = None
    paper_id: UUID
    student_id: UUID
    scan_id: UUID
    #: For the prompt only; never logged.
    subject_name: str = Field(min_length=1, max_length=200)
    total_marks: float = Field(gt=0, le=1000, allow_inf_nan=False)
    questions: list[SheetQuestion] = Field(min_length=1, max_length=200)
    image: SheetImage
    requested_by: UUID | None = None
    idempotency_key: str | None = Field(
        default=None, min_length=1, max_length=200, pattern=KEY_SHAPE
    )
    #: The undecided earlier read of this child's sheet that this one replaces.
    supersedes: UUID | None = None


# ------------------------------------------------- lesson notes and a quiz

#: A lesson's content, at most this many characters (about 50,000 tokens).
LESSON_CONTENT_MAX = 200_000
QUIZ_QUESTIONS_MAX = 30

LessonSource = Literal["text", "document", "transcript"]
QuizQuestionType = Literal["mcq", "short"]


class LessonRequest(Wire):
    """Notes and a quiz from one lesson's content (S4-AI-07). Asked by the API for a person.

    The API has read the lesson in the person's school and reach, and either
    the text they gave it or the lesson's own transcript. This service does
    not read the lesson; it reads the add-on, spends, and files two proposals.
    """

    tenant_id: UUID
    branch_id: UUID | None = None
    lesson_id: UUID
    #: The lesson's subject: the bank files questions by subject.
    subject_id: UUID
    #: For the prompt; never logged.
    subject_name: str = Field(min_length=1, max_length=200)
    lesson_title: str = Field(min_length=1, max_length=300)
    #: BCP 47, as content_item.language.
    language: str = Field(default="en", min_length=2, max_length=20)
    source: LessonSource
    #: The document the text came from, when source is 'document'.
    document_name: str | None = Field(default=None, max_length=300)
    #: What the model reads. Never logged. Blank is refused (422 empty_content).
    content: str = Field(min_length=1, max_length=LESSON_CONTENT_MAX)
    #: The chapters the notes and questions may be filed under. Empty means
    #: the model names them, and the quiz uses the notes' chapters.
    chapters: list[str] = Field(default_factory=list, max_length=30)
    question_count: int = Field(default=10, ge=1, le=QUIZ_QUESTIONS_MAX)
    question_types: list[QuizQuestionType] = Field(default=["mcq"], min_length=1, max_length=2)
    requested_by: UUID | None = None
    #: The notes are filed under '<key>:notes', the quiz under '<key>:quiz'.
    idempotency_key: str | None = Field(
        default=None, min_length=1, max_length=190, pattern=KEY_SHAPE
    )
    #: Undecided earlier notes and quiz about this lesson that these replace.
    supersedes_notes: UUID | None = None
    supersedes_quiz: UUID | None = None


class LessonResponse(Wire):
    notes: Proposal
    quiz: Proposal
    #: Always true, as on ProposalResponse.
    confirm_required: Literal[True] = True


# ------------------------------------------------------ a reading of a pupil

#: A figure's key: what a strength or a concern cites.
FIGURE_KEY = r"^[a-z][a-z0-9_]{0,59}$"
#: The Message Batches API's custom_id and batch id alphabets.
BATCH_ID_SHAPE = r"^[A-Za-z0-9_-]{1,200}$"
#: At most this many pupils in one night's batch for one school.
READING_BATCH_MAX = 10_000

FigureArea = Literal["attendance", "results", "homework", "practice", "learning", "awards"]


class ReadingFigure(Wire):
    """One figure about the pupil, as the API worked it out. The model cites it by key."""

    key: str = Field(pattern=FIGURE_KEY)
    area: FigureArea
    #: "Attendance, last 30 school days". Never the pupil's name.
    label: str = Field(min_length=1, max_length=200)
    #: "86% (26 of 30 days); class 91%". Already worded, so nothing is computed here.
    value: str = Field(min_length=1, max_length=300)


class PupilFacts(Wire):
    """What the model reads about one pupil. No name, no id: figures only."""

    #: "Grade 8", for the model's sense of age. Never the section's roll.
    class_name: str | None = Field(default=None, max_length=100)
    academic_year: str | None = Field(default=None, max_length=20)
    figures: list[ReadingFigure] = Field(min_length=1, max_length=80)


class ReadingInput(Wire):
    """One pupil to read, as the API gathered them (S4-AI-11).

    The API has checked the pupil's ai_performance_analysis consent, the
    school's add-on and, on demand, the person's permission and reach. The
    database asks about the consent again when the reading is filed (0297).
    """

    student_id: UUID
    branch_id: UUID | None = None
    #: When the figures were read. The next night compares changes with this.
    as_of: datetime
    facts: PupilFacts
    idempotency_key: str | None = Field(
        default=None, min_length=1, max_length=200, pattern=KEY_SHAPE
    )
    #: The pupil's undecided earlier reading, which this one replaces.
    supersedes: UUID | None = None


class ReadingRequest(ReadingInput):
    """Read one pupil now: a teacher pressed Read again. Full price, answered at once."""

    tenant_id: UUID
    requested_by: UUID | None = None


class ReadingBatchRequest(Wire):
    """One school's night: every pupil with something new, in one Message Batches request."""

    tenant_id: UUID
    pupils: list[ReadingInput] = Field(min_length=1, max_length=READING_BATCH_MAX)


class ReadingBatchSubmitted(Wire):
    #: The provider's batch id; the API keeps it (pupil_reading_batch).
    batch_id: str = Field(pattern=BATCH_ID_SHAPE)
    #: The model every pupil in it was sent to.
    model: str
    pupils: int


class ReadingCollectRequest(Wire):
    """Ask after a batch, and file what it read. Sent again until it has ended.

    The pupils are sent again because this service keeps nothing between
    requests: the figures go into each filed reading's payload.
    """

    tenant_id: UUID
    batch_id: str = Field(pattern=BATCH_ID_SHAPE)
    pupils: list[ReadingInput] = Field(min_length=1, max_length=READING_BATCH_MAX)


class ReadingOutcome(Wire):
    student_id: UUID
    #: The reading filed, or None when this pupil's was not.
    proposal_id: UUID | None = None
    #: A stable code when it was not: model_failed, invalid_model_output, refused...
    error: str | None = None
    message: str | None = None


class ReadingCollectResponse(Wire):
    #: in_progress: ask again later. ended: every pupil has an outcome.
    #: failed: the batch itself is gone (expired, cancelled, unknown).
    state: Literal["in_progress", "ended", "failed"]
    outcomes: list[ReadingOutcome] = Field(default_factory=list)
    message: str | None = None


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
