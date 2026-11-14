import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { currentRequestId } from '../observability/request-context';

/**
 * The AI gateway (services/ai), as the API calls it.
 *
 * The gateway files proposals and nothing else; this client asks it to, on
 * behalf of a person the API has already authenticated and checked. It never
 * decides anything - deciding is AiProposalsService - and it never sees a
 * model key: the gateway holds that, and this holds only the bearer token the
 * gateway accepts from the API (AI_SERVICE_TOKEN).
 *
 * The gateway's refusals are said for a person already ("the Claude add-on is
 * not switched on for this school", "the bank covers 6 of the 40 marks"), so
 * they are passed through in its words, under the status that means the same
 * thing here. Anything the gateway could not say - it is down, it timed out,
 * it rejected our token - is a 503 that says the paper is unchanged.
 */

export interface GatewayEvidence {
  signal: string;
  detail: string;
  entityType?: string | null;
  entityId?: string | null;
  weight?: number | null;
}

/** A row of ai_proposal, as the gateway returns it (services/ai contract.py). */
export interface GatewayProposal {
  id: string;
  tenantId: string;
  branchId: string | null;
  kind: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
  evidence: GatewayEvidence[];
  confidence: number | null;
  model: string;
  status: string;
  requestedBy: string | null;
  requestId: string | null;
  idempotencyKey: string | null;
  supersedesId: string | null;
  createdAt: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  costUsd?: number | null;
}

/** POST /v1/papers/generate's body (PaperRequest in contract.py). */
export interface PaperDraftRequest {
  tenantId: string;
  branchId: string | null;
  paperId: string;
  subjectId: string;
  subjectName: string;
  blueprint: {
    totalMarks: number;
    easyPct: number;
    mediumPct: number;
    hardPct: number;
    chapterWeightage: Record<string, number>;
    questionTypes: string[];
  };
  locked: {
    itemId: string;
    marks: number;
    bankItemId: string | null;
    chapter: string | null;
    difficulty: string | null;
  }[];
  itemIds: string[];
  requestedBy: string;
  idempotencyKey?: string;
  supersedes?: string;
}

/** POST /v1/lessons/notes-quiz's body (LessonRequest in contract.py). S4-AI-07. */
export interface LessonNotesRequest {
  tenantId: string;
  branchId: string | null;
  lessonId: string;
  subjectId: string;
  subjectName: string;
  lessonTitle: string;
  language: string;
  source: 'text' | 'document' | 'transcript';
  documentName?: string;
  content: string;
  chapters: string[];
  questionCount: number;
  questionTypes: ('mcq' | 'short')[];
  requestedBy: string;
  idempotencyKey?: string;
  supersedesNotes?: string;
  supersedesQuiz?: string;
}

/** A lesson's notes and quiz take two model calls, each with the SDK's one retry. */
const LESSON_TIMEOUT_MS = 300_000;

/** POST /v1/sheets/read's body (SheetReadRequest in contract.py). S4-AI-05. */
export interface SheetReadRequest {
  tenantId: string;
  branchId: string | null;
  paperId: string;
  studentId: string;
  scanId: string;
  subjectName: string;
  totalMarks: number;
  questions: { number: string; maxMarks: number }[];
  /** The scan's bytes, base64. Never logged. */
  image: { mediaType: string; data: string };
  requestedBy: string;
  idempotencyKey?: string;
  supersedes?: string;
}

/**
 * The gateway said no to one sheet, in its own words. `code` is its stable
 * error (addon_disabled, addon_cap_reached, refused, invalid_model_output ...)
 * so the batch can tell "stop: the add-on is off" from "skip this pupil".
 */
export class SheetReadRefused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'SheetReadRefused';
  }
}

/** One sheet, read by the model at most three times (auto escalates), and slack. */
const SHEET_TIMEOUT_MS = 400_000;

/** The gateway could not embed: down, no model, or an answer that is not a vector. */
export class EmbeddingUnavailableError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'EmbeddingUnavailableError';
  }
}

/** POST /v1/embeddings/passages's answer (EmbedPassagesResponse in contract.py). */
export interface EmbeddedPassages {
  model: string;
  vectors: number[][];
}

/** The dimension of question_bank_item.embedding (0033). */
export const EMBEDDING_DIMENSIONS = 768;

/** How long to wait for a draft: the gateway's model timeout, its one retry, and slack. */
const DRAFT_TIMEOUT_MS = 150_000;
/** A batch of up to 64 short passages on a CPU, with the model cold. */
const EMBED_TIMEOUT_MS = 120_000;

/** POST /v1/proposals's body (ProposalRequest in contract.py): ask a model about one thing. */
export interface ProposalRequest {
  readonly tenantId: string;
  readonly branchId?: string | null;
  readonly kind: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly inputs: Record<string, unknown>;
  readonly requestedBy?: string | null;
  readonly idempotencyKey?: string | null;
  readonly supersedes?: string | null;
}

/** How long to wait for a proposal from a model that needs no network call (the fee-default baseline). */
const PROPOSE_TIMEOUT_MS = 15_000;

/** One pupil to read (ReadingInput in contract.py). S4-AI-11. */
export interface ReadingPupil {
  studentId: string;
  branchId: string | null;
  asOf: string;
  facts: {
    className: string | null;
    academicYear: string | null;
    figures: { key: string; area: string; label: string; value: string }[];
  };
  idempotencyKey?: string;
  supersedes?: string;
}

/** POST /v1/readings/batch/collect's answer (ReadingCollectResponse in contract.py). */
export interface ReadingsCollected {
  state: 'in_progress' | 'ended' | 'failed';
  outcomes: { studentId: string; proposalId: string | null; error: string | null; message: string | null }[];
  message: string | null;
}

/**
 * The gateway refused a reading, in its words. `code` is its stable error -
 * addon_disabled, addon_cap_reached, refused (the database: consent),
 * invalid_model_output, unavailable - so the nightly run can tell "skip this
 * school tonight" from "the gateway is down, try again".
 */
export class ReadingRefused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ReadingRefused';
  }
}

/** One pupil, read at once by the model with the SDK's one retry. */
const READING_TIMEOUT_MS = 150_000;
/** Handing a night's batch over: the request is large, the answer is an id. */
const BATCH_TIMEOUT_MS = 120_000;

@Injectable()
export class AiGatewayClient {
  private readonly logger = new Logger(AiGatewayClient.name);

  /** Read per call, so a test can point the API at a gateway it started. */
  private base(): string {
    return (process.env['AI_SERVICE_URL'] ?? 'http://127.0.0.1:8000').replace(/\/+$/, '');
  }

  /**
   * POST /v1/proposals: one proposal about one thing, filed by the gateway
   * (S4-AI-06's fee nudges). `created` is false when an idempotent retry was
   * answered with the proposal already on file. A refusal of the inputs is a
   * 422 in the gateway's words, which name a field and never its value;
   * anything else the gateway could not say is a 503.
   */
  async propose(request: ProposalRequest): Promise<{ id: string; created: boolean }> {
    const token = process.env['AI_SERVICE_TOKEN'];
    if (!token) {
      this.logger.error('AI_SERVICE_TOKEN is not set; the AI gateway cannot be called.');
      throw new ServiceUnavailableException('The AI service is not configured for this deployment.');
    }
    const requestId = currentRequestId();
    let response: Response;
    try {
      response = await fetch(`${this.base()}/v1/proposals`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          ...(requestId ? { 'x-request-id': requestId } : {}),
        },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(PROPOSE_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(`AI gateway unreachable at ${this.base()}: ${(error as Error).message}`);
      throw new ServiceUnavailableException('The AI service could not be reached. Nothing was asked; try again shortly.');
    }
    const text = await response.text().catch(() => '');
    if (response.status === 200 || response.status === 201) {
      const id = (JSON.parse(text) as { proposal?: { id?: unknown } }).proposal?.id;
      if (typeof id === 'string') return { id, created: response.status === 201 };
    }
    if (response.status === 422) {
      let message = '';
      try {
        const said = (JSON.parse(text) as { message?: unknown }).message;
        message = typeof said === 'string' ? said.slice(0, 300) : '';
      } catch {
        message = '';
      }
      throw new UnprocessableEntityException(message || 'The AI service refused these inputs.');
    }
    this.logger.error(`AI gateway answered ${response.status} to a proposal`);
    throw new ServiceUnavailableException('The AI service could not file a proposal. Try again shortly.');
  }

  /**
   * Vectors for question text (S4-AI-09). The gateway computes and stores
   * nothing; the caller writes them, in its own tenant's transaction.
   */
  async embedPassages(tenantId: string, texts: string[]): Promise<EmbeddedPassages> {
    const token = process.env['AI_SERVICE_TOKEN'];
    if (!token) throw new EmbeddingUnavailableError('AI_SERVICE_TOKEN is not set.');
    let response: Response;
    try {
      response = await fetch(`${this.base()}/v1/embeddings/passages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ tenantId, texts }),
        signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
      });
    } catch (error) {
      throw new EmbeddingUnavailableError(`AI gateway unreachable: ${(error as Error).message}`);
    }
    if (response.status !== 200) {
      throw new EmbeddingUnavailableError(`AI gateway answered ${response.status}.`);
    }
    const parsed = (await response.json().catch(() => null)) as Partial<EmbeddedPassages> | null;
    const vectors = parsed?.vectors;
    if (
      typeof parsed?.model !== 'string' ||
      !parsed.model ||
      !Array.isArray(vectors) ||
      vectors.length !== texts.length ||
      !vectors.every(
        (v) =>
          Array.isArray(v) &&
          v.length === EMBEDDING_DIMENSIONS &&
          v.every((n) => typeof n === 'number' && Number.isFinite(n)),
      )
    ) {
      throw new EmbeddingUnavailableError('AI gateway answered with something that is not a vector.');
    }
    return { model: parsed.model, vectors };
  }

  /**
   * POST /v1/sheets/read: one child's marked answer sheet, read by Claude and
   * filed as a proposal of kind 'ocr' (S4-AI-05). Every refusal is a
   * SheetReadRefused with the gateway's status, code and words; the batch
   * decides whether it ends the batch or skips one pupil.
   */
  async readSheet(body: SheetReadRequest): Promise<{ proposal: GatewayProposal; replayed: boolean }> {
    const token = process.env['AI_SERVICE_TOKEN'];
    if (!token) {
      this.logger.error('AI_SERVICE_TOKEN is not set; the AI gateway cannot be called.');
      throw new SheetReadRefused(503, 'not_configured', 'The AI service is not configured for this deployment.');
    }
    const requestId = currentRequestId();
    let response: Response;
    try {
      response = await fetch(`${this.base()}/v1/sheets/read`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          ...(requestId ? { 'x-request-id': requestId } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SHEET_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(`AI gateway unreachable at ${this.base()}: ${(error as Error).message}`);
      throw new SheetReadRefused(503, 'unavailable', 'The AI service could not be reached. Nothing was read.');
    }
    const text = await response.text().catch(() => '');
    if (response.status === 200 || response.status === 201) {
      const parsed = JSON.parse(text) as { proposal: GatewayProposal };
      return { proposal: parsed.proposal, replayed: response.status === 200 };
    }
    let message = '';
    let code = '';
    try {
      const said = JSON.parse(text) as { message?: unknown; error?: unknown };
      message = typeof said.message === 'string' ? said.message.slice(0, 500) : '';
      code = typeof said.error === 'string' ? said.error : '';
    } catch {
      message = '';
    }
    // 502 and 504 are the model's failures, said by the gateway; any other 5xx, or
    // our own token refused, is the gateway itself not working.
    if (response.status === 401 || (response.status >= 500 && response.status !== 502 && response.status !== 504)) {
      this.logger.error(`AI gateway answered ${response.status} to a sheet read`);
      throw new SheetReadRefused(503, 'unavailable', 'The AI service is not answering. Nothing was read.');
    }
    throw new SheetReadRefused(response.status, code || 'refused', message || 'The AI service refused this sheet.');
  }

  /**
   * POST /v1/lessons/notes-quiz (S4-AI-07): notes and a quiz from a lesson's
   * content, filed by the gateway as two proposals - or neither. `replayed`
   * is true when an idempotent retry was answered with what is on file.
   */
  async lessonNotes(
    body: LessonNotesRequest,
  ): Promise<{ notes: GatewayProposal; quiz: GatewayProposal; replayed: boolean }> {
    const token = process.env['AI_SERVICE_TOKEN'];
    if (!token) {
      this.logger.error('AI_SERVICE_TOKEN is not set; the AI gateway cannot be called.');
      throw lessonRefusal(503, '');
    }
    const requestId = currentRequestId();
    let response: Response;
    try {
      response = await fetch(`${this.base()}/v1/lessons/notes-quiz`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          ...(requestId ? { 'x-request-id': requestId } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(LESSON_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(`AI gateway unreachable at ${this.base()}: ${(error as Error).message}`);
      throw lessonRefusal(503, '');
    }
    const text = await response.text().catch(() => '');
    if (response.status === 200 || response.status === 201) {
      const parsed = JSON.parse(text) as { notes: GatewayProposal; quiz: GatewayProposal };
      return { notes: parsed.notes, quiz: parsed.quiz, replayed: response.status === 200 };
    }
    if (![403, 409, 422, 502, 504].includes(response.status)) {
      this.logger.error(`AI gateway answered ${response.status}: ${text.slice(0, 300)}`);
    }
    throw lessonRefusal(response.status, text);
  }

  /**
   * The three reading routes (S4-AI-11), through one door. Every refusal is a
   * ReadingRefused with the gateway's status, code and words; the gateway
   * down, or our token refused, is 503 'unavailable'.
   */
  private async readings<T>(path: string, body: unknown, timeoutMs: number): Promise<{ status: number; body: T }> {
    const token = process.env['AI_SERVICE_TOKEN'];
    if (!token) {
      this.logger.error('AI_SERVICE_TOKEN is not set; the AI gateway cannot be called.');
      throw new ReadingRefused(503, 'not_configured', 'The AI service is not configured for this deployment.');
    }
    const requestId = currentRequestId();
    let response: Response;
    try {
      response = await fetch(`${this.base()}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          ...(requestId ? { 'x-request-id': requestId } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      this.logger.error(`AI gateway unreachable at ${this.base()}: ${(error as Error).message}`);
      throw new ReadingRefused(503, 'unavailable', 'The AI service could not be reached. Nothing was read.');
    }
    const text = await response.text().catch(() => '');
    if (response.status >= 200 && response.status < 300) {
      return { status: response.status, body: JSON.parse(text) as T };
    }
    let message = '';
    let code = '';
    try {
      const said = JSON.parse(text) as { message?: unknown; error?: unknown };
      message = typeof said.message === 'string' ? said.message.slice(0, 500) : '';
      code = typeof said.error === 'string' ? said.error : '';
    } catch {
      message = '';
    }
    if (response.status === 401 || (response.status >= 500 && response.status !== 502 && response.status !== 504)) {
      this.logger.error(`AI gateway answered ${response.status} to ${path}`);
      throw new ReadingRefused(503, 'unavailable', 'The AI service is not answering. Nothing was read.');
    }
    throw new ReadingRefused(response.status, code || 'refused', message || 'The AI service refused this reading.');
  }

  /** POST /v1/readings/read: one pupil now, filed as a proposal of kind 'reading'. */
  async readPupil(
    body: ReadingPupil & { tenantId: string; requestedBy: string },
  ): Promise<{ proposal: GatewayProposal; replayed: boolean }> {
    const answer = await this.readings<{ proposal: GatewayProposal }>('/v1/readings/read', body, READING_TIMEOUT_MS);
    return { proposal: answer.body.proposal, replayed: answer.status === 200 };
  }

  /** POST /v1/readings/batch: a school's night in one Message Batches request. Files nothing. */
  async submitReadings(
    tenantId: string,
    pupils: ReadingPupil[],
  ): Promise<{ batchId: string; model: string; pupils: number }> {
    return (
      await this.readings<{ batchId: string; model: string; pupils: number }>(
        '/v1/readings/batch',
        { tenantId, pupils },
        BATCH_TIMEOUT_MS,
      )
    ).body;
  }

  /** POST /v1/readings/batch/collect: where the batch stands, and the readings filed once it has ended. */
  async collectReadings(tenantId: string, batchId: string, pupils: ReadingPupil[]): Promise<ReadingsCollected> {
    return (
      await this.readings<ReadingsCollected>(
        '/v1/readings/batch/collect',
        { tenantId, batchId, pupils },
        BATCH_TIMEOUT_MS,
      )
    ).body;
  }

  async draftPaper(body: PaperDraftRequest): Promise<{ proposal: GatewayProposal; replayed: boolean }> {
    const token = process.env['AI_SERVICE_TOKEN'];
    if (!token) {
      this.logger.error('AI_SERVICE_TOKEN is not set; the AI gateway cannot be called.');
      throw unavailable();
    }
    const requestId = currentRequestId();

    let response: Response;
    try {
      response = await fetch(`${this.base()}/v1/papers/generate`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          ...(requestId ? { 'x-request-id': requestId } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(DRAFT_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(`AI gateway unreachable at ${this.base()}: ${(error as Error).message}`);
      throw unavailable();
    }

    const text = await response.text().catch(() => '');
    if (response.status === 200 || response.status === 201) {
      const parsed = JSON.parse(text) as { proposal: GatewayProposal };
      return { proposal: parsed.proposal, replayed: response.status === 200 };
    }

    let message = '';
    let code = '';
    try {
      const said = JSON.parse(text) as { message?: unknown; error?: unknown };
      message = typeof said.message === 'string' ? said.message : '';
      code = typeof said.error === 'string' ? said.error : '';
    } catch {
      message = '';
    }
    switch (response.status) {
      case 403:
        // addon_disabled or addon_cap_reached (S4-API-03): the code goes on, so
        // a screen can say "not bought" and "this month's cap" differently.
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: code || 'addon_disabled',
          message: message || 'The Claude add-on is not switched on for this school.',
        });
      case 409:
        throw new ConflictException(message || 'That draft conflicts with one already on file.');
      case 422:
        throw new UnprocessableEntityException(message || 'This paper cannot be drafted as it stands.');
      case 502:
        throw new BadGatewayException(message || 'The model did not give a usable answer. Nothing was filed.');
      case 504:
        throw new GatewayTimeoutException(message || 'The model did not answer in time. Nothing was filed.');
      default:
        this.logger.error(`AI gateway answered ${response.status}: ${text.slice(0, 300)}`);
        throw unavailable();
    }
  }
}

/**
 * The gateway's refusal of a lesson's notes, in its words, under the status
 * that means the same here. Nothing was filed in any of these cases.
 */
function lessonRefusal(status: number, text: string): Error {
  let message = '';
  let code = '';
  try {
    const said = JSON.parse(text) as { message?: unknown; error?: unknown };
    message = typeof said.message === 'string' ? said.message.slice(0, 500) : '';
    code = typeof said.error === 'string' ? said.error : '';
  } catch {
    message = '';
  }
  switch (status) {
    case 403:
      return new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: code || 'addon_disabled',
        message: message || 'The Claude add-on is not switched on for this school.',
      });
    case 409:
      return new ConflictException(message || 'That request conflicts with notes already on file.');
    case 422:
      return new UnprocessableEntityException(message || 'Notes cannot be made from this content.');
    case 502:
      return new BadGatewayException(message || 'The model did not give a usable answer. Nothing was filed.');
    case 504:
      return new GatewayTimeoutException(message || 'The model did not answer in time. Nothing was filed.');
    default:
      return new ServiceUnavailableException(
        'The AI service is not answering. Nothing was filed; try again shortly.',
      );
  }
}

function unavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException(
    'The AI service is not answering. The paper is unchanged; try again shortly.',
  );
}
