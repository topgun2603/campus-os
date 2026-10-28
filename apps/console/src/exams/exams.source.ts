import type { ApiClient, components } from '@ai-school/api-client';

/**
 * Where the Exam Studio comes from: S3-API-02's exams, papers and bank.
 *
 * Every call here is a person's. There is no route in this file from a model
 * to a paper, and there must not be one: the handoff's generate endpoint
 * (`POST /exams/papers/:id/generate`) is S4-AI-04 and proposes into
 * ai_proposal, and the only path that commits what it proposes is the confirm
 * route of S4-AI-02. When those exist they get their own methods, and the
 * screen draws what they return as a proposal on the ink surface.
 */
export type ExamSummary = components['schemas']['ExamSummary'];
export type ExamDetail = components['schemas']['ExamDetail'];
export type PaperSummary = components['schemas']['PaperSummary'];
export type PaperDetail = components['schemas']['PaperDetail'];
export type PaperItem = components['schemas']['PaperItemView'];
export type BankItem = components['schemas']['BankItemView'];
export type MarkSheet = components['schemas']['MarkSheet'];
export type AcademicYearView = components['schemas']['AcademicYearView'];
export type PaperDraft = components['schemas']['PaperDraft'];
export type PaperDraftItem = components['schemas']['PaperDraftItem'];

export type QuestionType = 'mcq' | 'short' | 'long' | 'case';
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface NewExam {
  classId: string;
  name: string;
  termLabel?: string | undefined;
  startsOn: string;
  endsOn: string;
}

/** The blueprint: "teacher fixes the frame; the model only fills inside it." */
export interface Blueprint {
  subjectId: string;
  setLabel?: string | undefined;
  totalMarks: number;
  durationMinutes: number;
  easyPct: number;
  mediumPct: number;
  hardPct: number;
  chapterWeightage?: Record<string, number> | undefined;
  questionTypes: QuestionType[];
}

/** A question a person puts on a paper: drawn from the bank, or typed. Never a model's. */
export type NewItem =
  | { bankItemId: string; marks?: number | undefined }
  | { prompt: string; answerKey: string; marks: number };

export interface ExamsSource {
  /** Exams at the campuses this person works at, newest first. */
  exams(): Promise<ExamSummary[]>;
  /** One exam and its papers - their status, not their questions. */
  exam(id: string): Promise<ExamDetail>;
  scheduleExam(exam: NewExam): Promise<ExamSummary>;
  /** Classes and subjects, for scheduling an exam and choosing a paper's subject. */
  academic(): Promise<AcademicYearView>;

  createPaper(examId: string, blueprint: Blueprint): Promise<PaperSummary>;
  /** A paper with its questions and answer keys. Refused unless this person sets or signs it. */
  paper(id: string): Promise<PaperDetail>;
  addItem(paperId: string, item: NewItem): Promise<PaperDetail>;
  removeItem(paperId: string, itemId: string): Promise<PaperDetail>;

  /** One subject's bank, retired items left out. Where a paper's tags come from. */
  bank(subjectId: string): Promise<BankItem[]>;
  approveBankItem(itemId: string): Promise<BankItem>;

  submit(paperId: string): Promise<PaperSummary>;
  returnPaper(paperId: string, reason: string): Promise<PaperSummary>;
  signOff(paperId: string, sealedUntil: string): Promise<PaperSummary>;

  markSheet(paperId: string): Promise<MarkSheet>;

  /**
   * Lock a question so a regenerate keeps it, or unlock it.
   *
   * Written to exam_paper_item.locked (S3-API-14) rather than kept in the
   * browser - the column exists precisely because "the set of items the
   * teacher decided to keep has to outlive the browser tab they decided it
   * in". The state wanted, not a toggle, so a replay is harmless.
   *
   * Optional on the interface so a source without it still draws the screen:
   * the control is shown disabled, naming the item that connects it.
   */
  lock?: ((paperId: string, itemId: string, locked: boolean) => Promise<PaperDetail>) | undefined;
  /**
   * Replace one question with a bank item, in place: same number and marks on
   * the paper, the old bank item kept in swapped_from_bank_item_id.
   *
   * Removing and adding cannot stand in for it - the question would move to
   * the end of the paper, the swap would leave no trace, and a refusal
   * between the two writes would leave the paper one question short. A
   * locked question is refused (409), as is a retired or other-subject bank
   * item (422) and one already on the paper (409).
   */
  swap?: ((paperId: string, itemId: string, bankItemId: string) => Promise<PaperDetail>) | undefined;

  /**
   * Ask Claude to draft the paper's unlocked questions (S4-AI-04). Files an
   * ai_proposal and returns it unconfirmed: nothing is on the paper.
   */
  generate?: ((paperId: string) => Promise<PaperDraft>) | undefined;
  /** A person commits the draft (S4-AI-02): the only path from the model to the paper. */
  confirmDraft?: ((proposalId: string) => Promise<void>) | undefined;
  /** A person turns the draft down, saying why. */
  rejectDraft?: ((proposalId: string, reason: string) => Promise<void>) | undefined;
}

/** The item that connected lock and swap, named wherever a source lacks them. */
export const LOCK_AND_SWAP_ITEM = 'S3-API-14';

export function apiExamsSource(client: ApiClient): ExamsSource {
  return {
    async exams() {
      const { data, response } = await reach(() => client.GET('/v1/exams'));
      if (!response.ok || !data) throw new ExamsError(response.status);
      return data;
    },

    async exam(id) {
      const { data, response } = await reach(() =>
        client.GET('/v1/exams/{examId}', { params: { path: { examId: id } } }),
      );
      if (!response.ok || !data) throw new ExamsError(response.status);
      return data;
    },

    async scheduleExam({ classId, name, termLabel, startsOn, endsOn }) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams', {
          body: { classId, name, startsOn, endsOn, ...(termLabel ? { termLabel } : {}) },
        }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error));
      return data;
    },

    async academic() {
      const { data, response } = await reach(() => client.GET('/v1/academic'));
      if (!response.ok || !data) throw new ExamsError(response.status);
      return data;
    },

    async createPaper(examId, blueprint) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/{examId}/papers', {
          params: { path: { examId } },
          body: {
            subjectId: blueprint.subjectId,
            totalMarks: blueprint.totalMarks,
            durationMinutes: blueprint.durationMinutes,
            easyPct: blueprint.easyPct,
            mediumPct: blueprint.mediumPct,
            hardPct: blueprint.hardPct,
            questionTypes: blueprint.questionTypes,
            ...(blueprint.setLabel ? { setLabel: blueprint.setLabel } : {}),
            ...(blueprint.chapterWeightage && Object.keys(blueprint.chapterWeightage).length
              ? { chapterWeightage: blueprint.chapterWeightage }
              : {}),
          },
        }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error));
      return data;
    },

    async paper(id) {
      const { data, response } = await reach(() =>
        client.GET('/v1/exams/papers/{paperId}', { params: { path: { paperId: id } } }),
      );
      if (!response.ok || !data) throw new ExamsError(response.status);
      return data;
    },

    async addItem(paperId, item) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/papers/{paperId}/items', {
          params: { path: { paperId } },
          body:
            'bankItemId' in item
              ? { bankItemId: item.bankItemId, ...(item.marks ? { marks: item.marks } : {}) }
              : { prompt: item.prompt, answerKey: item.answerKey, marks: item.marks },
        }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error));
      return data;
    },

    async removeItem(paperId, itemId) {
      const { data, error, response } = await reach(() =>
        client.DELETE('/v1/exams/papers/{paperId}/items/{itemId}', {
          params: { path: { paperId, itemId } },
        }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error));
      return data;
    },

    async bank(subjectId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/exams/bank', { params: { query: { subjectId } } }),
      );
      if (!response.ok || !data) throw new ExamsError(response.status);
      return data;
    },

    async approveBankItem(itemId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/bank/{itemId}/approve', { params: { path: { itemId } } }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error));
      return data;
    },

    async submit(paperId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/papers/{paperId}/submit', { params: { path: { paperId } } }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error));
      return data;
    },

    async returnPaper(paperId, reason) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/papers/{paperId}/return', {
          params: { path: { paperId } },
          body: { reason },
        }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error));
      return data;
    },

    async signOff(paperId, sealedUntil) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/papers/{paperId}/sign-off', {
          params: { path: { paperId } },
          body: { sealedUntil },
        }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error));
      return data;
    },

    async lock(paperId, itemId, locked) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/exams/papers/{paperId}/items/{itemId}', {
          params: { path: { paperId, itemId } },
          body: { locked },
        }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error));
      return data;
    },

    async swap(paperId, itemId, bankItemId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/papers/{paperId}/items/{itemId}/swap', {
          params: { path: { paperId, itemId } },
          body: { bankItemId },
        }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error));
      return data;
    },

    async generate(paperId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/papers/{paperId}/generate', { params: { path: { paperId } }, body: {} }),
      );
      if (!response.ok || !data) throw new ExamsWriteError(response.status, said(error), codeOf(error));
      return data;
    },

    async confirmDraft(proposalId) {
      const { error, response } = await reach(() =>
        client.PATCH('/v1/ai/proposals/{id}/confirm', { params: { path: { id: proposalId } }, body: {} }),
      );
      if (!response.ok) throw new ExamsWriteError(response.status, said(error), codeOf(error));
    },

    async rejectDraft(proposalId, reason) {
      const { error, response } = await reach(() =>
        client.PATCH('/v1/ai/proposals/{id}/reject', { params: { path: { id: proposalId } }, body: { reason } }),
      );
      if (!response.ok) throw new ExamsWriteError(response.status, said(error), codeOf(error));
    },

    async markSheet(paperId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/exams/papers/{paperId}/marks', { params: { path: { paperId } } }),
      );
      if (!response.ok || !data) throw new ExamsError(response.status);
      return data;
    },
  };
}

/**
 * A request that never reached the server is status 0, the same shape as a
 * refusal, so the screen can tell "offline" from "refused" with one test.
 */
async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new ExamsError(0);
  }
}

/** The server's own sentence, or '' when it said nothing a person can act on. */
function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

/** The machine code a refusal carries (`addon_disabled`, `addon_cap_reached`), or ''. */
function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' ? code : '';
}

/**
 * The status, carried through. 0 never reached the server; 403 is a role
 * without exams_grading, or a paper this person neither sets nor signs.
 */
export class ExamsError extends Error {
  constructor(readonly status: number) {
    super(`The exams API returned ${status}`);
    this.name = 'ExamsError';
  }
}

/**
 * A write that was refused, with what the server said about it.
 *
 * The sign-off gate's 422 is the database's own sentence - "cannot be signed
 * off with 2 question(s) a model wrote and nobody confirmed" - and the screen
 * shows it as written rather than paraphrasing a rule it does not own.
 */
export class ExamsWriteError extends ExamsError {
  readonly said: string;
  /** The API's machine code, where it gave one. */
  readonly code: string;

  constructor(status: number, said: string, code = '') {
    super(status);
    this.name = 'ExamsWriteError';
    this.said = said;
    this.code = code;
    if (said) this.message = said;
  }
}
