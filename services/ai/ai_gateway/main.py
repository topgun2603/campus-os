"""The application: four routes, and none of them decides anything.

  GET  /healthz             liveness, the API's shape
  GET  /readyz              can it reach Postgres
  POST /v1/proposals        ask a model; the answer is filed as a proposal
  POST /v1/papers/generate  draft a paper from the bank and Claude (S4-AI-04);
                            the draft is filed as a proposal of kind paper
  POST /v1/sheets/read      read one marked answer sheet with Claude (S4-AI-05);
                            the read is filed as a proposal of kind ocr
  POST /v1/lessons/notes-quiz
                            notes and a quiz from a lesson's content (S4-AI-07);
                            filed as two proposals, kinds notes and quiz
  POST /v1/readings/read    an AI reading of one pupil now (S4-AI-11); filed
                            as a proposal of kind reading
  POST /v1/readings/batch   one school's night of pupils, sent in one Message
                            Batches request; files nothing, answers its id
  POST /v1/readings/batch/collect
                            asks after that batch; once ended, files a
                            reading per pupil read

Run it with:

  uvicorn ai_gateway.main:build --factory --host 127.0.0.1 --port 8000

There is no route to confirm, reject or apply a proposal, and a test holds
that true. Those are the API's (S4-AI-02), done by a person under their own
permissions - not by this service, and not by its database role, which
cannot UPDATE the table at all.
"""

from __future__ import annotations

import hmac
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, Header, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .config import Settings
from .contract import (
    EMBED_TEXT_MAX,
    EmbedPassagesRequest,
    EmbedPassagesResponse,
    LessonRequest,
    LessonResponse,
    PaperRequest,
    Problem,
    ProposalRequest,
    ProposalResponse,
    ReadingBatchRequest,
    ReadingBatchSubmitted,
    ReadingCollectRequest,
    ReadingCollectResponse,
    ReadingRequest,
    SheetReadRequest,
)
from .embeddings import DIMENSIONS, Embedder, EmbedderUnavailable, embedder_for
from .fee_default import ModelInputError
from .lessons import LessonError, LessonService, lesson_model_for
from .models import ModelProvider, provider_for
from .observability import (
    REQUEST_ID_HEADER,
    UNLOGGED_PATHS,
    accept_request_id,
    configure_logging,
    get_logger,
    request_id_var,
    tenant_id_var,
)
from .papers import ModelFailure, PaperError, PaperService, paper_model_for
from .readings import ReadingError, ReadingService, reading_model_for
from .sheets import SheetError, SheetService, sheet_model_for
from .store import PostgresProposalStore, ProposalStore, StoreError


def problem(
    status: int, error: str, message: str, headers: dict[str, str] | None = None
) -> JSONResponse:
    body = Problem(error=error, message=message).model_dump(by_alias=True)
    return JSONResponse(status_code=status, content=body, headers=headers)


def create_app(
    settings: Settings,
    store: ProposalStore,
    provider: ModelProvider,
    papers: PaperService | None = None,
    embedder: Embedder | None = None,
    sheets: SheetService | None = None,
    lessons: LessonService | None = None,
    readings: ReadingService | None = None,
) -> FastAPI:
    """Everything injected, so a test can hand it a store that is not Postgres."""
    log = get_logger()
    started = time.monotonic()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        # Opening the store checks the role: a service connected as anything
        # that can write more than ai_proposal refuses to start.
        await store.open()
        log.info(
            "AI gateway started",
            extra={"provider": provider.name, "environment": settings.environment},
        )
        try:
            yield
        finally:
            await store.close()

    app = FastAPI(
        title="Campus OS AI gateway",
        version=settings.version,
        lifespan=lifespan,
        # Internal service: the API is its only client, and its contract is
        # contract.py. No interactive docs on a port nobody should browse.
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )

    @app.middleware("http")
    async def request_id(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        rid = accept_request_id(request.headers.get(REQUEST_ID_HEADER))
        rid_token = request_id_var.set(rid)
        tenant_token = tenant_id_var.set(None)
        began = time.monotonic()
        try:
            try:
                response = await call_next(request)
            except Exception:
                log.exception("Unhandled error")
                response = problem(500, "internal", "Something went wrong.")
            response.headers[REQUEST_ID_HEADER] = rid
            # request.url.path, never the query string - the API's rule.
            path = request.url.path
            if path not in UNLOGGED_PATHS:
                status = response.status_code
                log.log(
                    40 if status >= 500 else 20,
                    f"{request.method} {path} {status}",
                    extra={
                        "http": {
                            "method": request.method,
                            "path": path,
                            "status": status,
                            "durationMs": round((time.monotonic() - began) * 1000),
                        }
                    },
                )
            return response
        finally:
            tenant_id_var.reset(tenant_token)
            request_id_var.reset(rid_token)

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Which fields, not what was in them: inputs are a child's data.
        fields = sorted({".".join(str(p) for p in e["loc"][1:]) for e in exc.errors()})
        return problem(422, "invalid_request", f"Invalid fields: {', '.join(fields)}.")

    async def authorised(authorization: Annotated[str | None, Header()] = None) -> None:
        scheme, _, presented = (authorization or "").partition(" ")
        presented = presented.strip()
        if (
            scheme.lower() != "bearer"
            or not presented
            or not hmac.compare_digest(presented.encode(), settings.service_token.encode())
        ):
            raise _Unauthorised

    @app.exception_handler(_Unauthorised)
    async def unauthorised(_: Request, __: _Unauthorised) -> JSONResponse:
        return problem(
            401,
            "unauthorised",
            "This service answers the API only.",
            headers={"www-authenticate": "Bearer"},
        )

    @app.get("/healthz")
    async def healthz() -> dict[str, object]:
        return {
            "status": "ok",
            "version": settings.version,
            "uptimeSeconds": int(time.monotonic() - started),
        }

    @app.get("/readyz")
    async def readyz() -> JSONResponse:
        if await store.ready():
            return JSONResponse({"status": "ok"})
        return JSONResponse({"status": "unavailable"}, status_code=503)

    @app.post(
        "/v1/proposals",
        status_code=201,
        dependencies=[Depends(authorised)],
        response_model=ProposalResponse,
        response_model_by_alias=True,
    )
    async def propose(body: ProposalRequest, response: Response) -> ProposalResponse | JSONResponse:
        tenant_id_var.set(str(body.tenant_id))
        rid = request_id_var.get() or accept_request_id(None)

        try:
            output = await provider.propose(body)
        except ModelInputError as e:
            # Which inputs, never what they held: they are a family's data.
            log.info("Proposal inputs refused", extra={"kind": body.kind.value})
            return problem(422, "invalid_inputs", str(e))
        try:
            written = await store.write(body, output, rid)
        except StoreError as e:
            log.info("Proposal refused", extra={"error": e.code, "kind": body.kind.value})
            return problem(e.status, e.code, e.message)

        if not written.created:
            # An idempotent retry: the proposal already on file, unchanged.
            response.status_code = 200
        log.info(
            "Proposal filed" if written.created else "Proposal replayed",
            extra={
                "proposalId": str(written.proposal.id),
                "kind": written.proposal.kind.value,
                "model": written.proposal.model,
            },
        )
        return ProposalResponse(proposal=written.proposal)

    @app.post(
        "/v1/papers/generate",
        status_code=201,
        dependencies=[Depends(authorised)],
        response_model=ProposalResponse,
        response_model_by_alias=True,
    )
    async def generate_paper(
        body: PaperRequest, response: Response
    ) -> ProposalResponse | JSONResponse:
        tenant_id_var.set(str(body.tenant_id))
        rid = request_id_var.get() or accept_request_id(None)
        if papers is None:
            return problem(503, "not_configured", "Paper drafting is not configured here.")
        try:
            written = await papers.generate(body, rid)
        except PaperError as e:
            log.info("Paper draft refused", extra={"error": e.code})
            return problem(e.status, e.code, e.message)
        except StoreError as e:
            log.info("Proposal refused", extra={"error": e.code, "kind": "paper"})
            return problem(e.status, e.code, e.message)

        if not written.created:
            response.status_code = 200
        log.info(
            "Paper drafted" if written.created else "Paper draft replayed",
            extra={
                "proposalId": str(written.proposal.id),
                "model": written.proposal.model,
                "inputTokens": written.proposal.input_tokens,
                "outputTokens": written.proposal.output_tokens,
            },
        )
        return ProposalResponse(proposal=written.proposal)

    @app.post(
        "/v1/sheets/read",
        status_code=201,
        dependencies=[Depends(authorised)],
        response_model=ProposalResponse,
        response_model_by_alias=True,
    )
    async def read_sheet(
        body: SheetReadRequest, response: Response
    ) -> ProposalResponse | JSONResponse:
        """One child's marked answer sheet, read into a proposal of kind ocr (S4-AI-05)."""
        tenant_id_var.set(str(body.tenant_id))
        rid = request_id_var.get() or accept_request_id(None)
        if sheets is None:
            return problem(503, "not_configured", "Answer-sheet reading is not configured here.")
        try:
            written = await sheets.read(body, rid)
        except SheetError as e:
            log.info("Sheet read refused", extra={"error": e.code})
            return problem(e.status, e.code, e.message)
        except StoreError as e:
            log.info("Proposal refused", extra={"error": e.code, "kind": "ocr"})
            return problem(e.status, e.code, e.message)

        if not written.created:
            response.status_code = 200
        log.info(
            "Sheet read" if written.created else "Sheet read replayed",
            extra={
                "proposalId": str(written.proposal.id),
                "model": written.proposal.model,
                "inputTokens": written.proposal.input_tokens,
                "outputTokens": written.proposal.output_tokens,
            },
        )
        return ProposalResponse(proposal=written.proposal)

    @app.post(
        "/v1/lessons/notes-quiz",
        status_code=201,
        dependencies=[Depends(authorised)],
        response_model=LessonResponse,
        response_model_by_alias=True,
    )
    async def lesson_notes_quiz(
        body: LessonRequest, response: Response
    ) -> LessonResponse | JSONResponse:
        """Notes and a quiz from a lesson's content (S4-AI-07): two proposals, or none."""
        tenant_id_var.set(str(body.tenant_id))
        rid = request_id_var.get() or accept_request_id(None)
        if lessons is None:
            return problem(503, "not_configured", "Lesson notes are not configured here.")
        try:
            notes, quiz = await lessons.generate(body, rid)
        except LessonError as e:
            log.info("Lesson notes refused", extra={"error": e.code})
            return problem(e.status, e.code, e.message)
        except StoreError as e:
            log.info("Proposal refused", extra={"error": e.code, "kind": "notes"})
            return problem(e.status, e.code, e.message)

        if not (notes.created or quiz.created):
            response.status_code = 200
        log.info(
            "Lesson notes and quiz filed" if notes.created else "Lesson notes and quiz replayed",
            extra={
                "notesProposalId": str(notes.proposal.id),
                "quizProposalId": str(quiz.proposal.id),
                "model": quiz.proposal.model,
            },
        )
        return LessonResponse(notes=notes.proposal, quiz=quiz.proposal)

    @app.post(
        "/v1/readings/read",
        status_code=201,
        dependencies=[Depends(authorised)],
        response_model=ProposalResponse,
        response_model_by_alias=True,
    )
    async def read_pupil(
        body: ReadingRequest, response: Response
    ) -> ProposalResponse | JSONResponse:
        """An AI reading of one pupil, now (S4-AI-11): one proposal of kind reading."""
        tenant_id_var.set(str(body.tenant_id))
        rid = request_id_var.get() or accept_request_id(None)
        if readings is None:
            return problem(503, "not_configured", "Pupil readings are not configured here.")
        try:
            written = await readings.read(body, rid)
        except (ReadingError, ModelFailure) as e:
            log.info("Pupil reading refused", extra={"error": e.code})
            return problem(e.status, e.code, e.message)
        except StoreError as e:
            log.info("Proposal refused", extra={"error": e.code, "kind": "reading"})
            return problem(e.status, e.code, e.message)

        if not written.created:
            response.status_code = 200
        log.info(
            "Pupil read" if written.created else "Pupil reading replayed",
            extra={
                "proposalId": str(written.proposal.id),
                "model": written.proposal.model,
                "inputTokens": written.proposal.input_tokens,
                "outputTokens": written.proposal.output_tokens,
            },
        )
        return ProposalResponse(proposal=written.proposal)

    @app.post(
        "/v1/readings/batch",
        status_code=202,
        dependencies=[Depends(authorised)],
        response_model=ReadingBatchSubmitted,
        response_model_by_alias=True,
    )
    async def submit_readings(body: ReadingBatchRequest) -> ReadingBatchSubmitted | JSONResponse:
        """One school's night of pupils, in one Message Batches request. Files nothing."""
        tenant_id_var.set(str(body.tenant_id))
        if readings is None:
            return problem(503, "not_configured", "Pupil readings are not configured here.")
        try:
            submitted = await readings.submit(body)
        except ReadingError as e:
            log.info("Reading batch refused", extra={"error": e.code})
            return problem(e.status, e.code, e.message)
        log.info(
            "Reading batch sent",
            extra={
                "batchId": submitted.batch_id,
                "model": submitted.model,
                "pupils": submitted.pupils,
            },
        )
        return submitted

    @app.post(
        "/v1/readings/batch/collect",
        dependencies=[Depends(authorised)],
        response_model=ReadingCollectResponse,
        response_model_by_alias=True,
    )
    async def collect_readings(
        body: ReadingCollectRequest,
    ) -> ReadingCollectResponse | JSONResponse:
        """Where a batch stands; once ended, a reading filed per pupil that was read."""
        tenant_id_var.set(str(body.tenant_id))
        rid = request_id_var.get() or accept_request_id(None)
        if readings is None:
            return problem(503, "not_configured", "Pupil readings are not configured here.")
        try:
            collected = await readings.collect(body, rid)
        except ReadingError as e:
            log.info("Reading batch not collected", extra={"error": e.code})
            return problem(e.status, e.code, e.message)
        filed = sum(1 for o in collected.outcomes if o.proposal_id is not None)
        log.info(
            "Reading batch asked after",
            extra={
                "batchId": body.batch_id,
                "state": collected.state,
                "filed": filed,
                "failed": len(collected.outcomes) - filed,
            },
        )
        return collected

    @app.post(
        "/v1/embeddings/passages",
        dependencies=[Depends(authorised)],
        response_model=EmbedPassagesResponse,
        response_model_by_alias=True,
    )
    async def embed_passages(body: EmbedPassagesRequest) -> EmbedPassagesResponse | JSONResponse:
        """Vectors for question text (S4-AI-09). Pure compute: no database, no cache.

        The API stores them, because this service writes ai_proposal and nothing else.
        """
        tenant_id_var.set(str(body.tenant_id))
        if embedder is None:
            return problem(503, "embedder_unavailable", "Embedding is not configured here.")
        if any(len(t) > EMBED_TEXT_MAX for t in body.texts):
            return problem(422, "invalid_request", "Invalid fields: texts.")
        try:
            vectors = await embedder.passages(body.texts)
        except EmbedderUnavailable:
            log.error("Embedding model unavailable")
            return problem(503, "embedder_unavailable", "The embedding model is not available.")
        if len(vectors) != len(body.texts) or any(len(v) != DIMENSIONS for v in vectors):
            log.error("Embedding model returned the wrong shape")
            return problem(503, "embedder_unavailable", "The embedding model gave a bad answer.")
        return EmbedPassagesResponse(
            model=embedder.name, dimensions=DIMENSIONS, vectors=[list(v) for v in vectors]
        )

    return app


class _Unauthorised(Exception):
    pass


def build() -> FastAPI:
    """The uvicorn factory: settings from the environment, the real store."""
    settings = Settings.from_env()
    configure_logging(settings.log_format, settings.log_level)
    store = PostgresProposalStore(settings.database_url)
    embedder = embedder_for(settings.embedder)
    return create_app(
        settings,
        store,
        provider_for(settings.model_provider),
        PaperService(
            store,
            store,
            embedder,
            paper_model_for(settings.paper_model, settings.model_timeout_seconds),
        ),
        embedder,
        SheetService(
            store, store, sheet_model_for(settings.sheet_model, settings.model_timeout_seconds)
        ),
        LessonService(
            store,
            store,
            lesson_model_for(settings.lesson_model, settings.model_timeout_seconds),
        ),
        ReadingService(
            store,
            store,
            reading_model_for(settings.reading_model, settings.model_timeout_seconds),
        ),
    )
