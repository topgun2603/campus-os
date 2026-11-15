import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { QuestionEmbeddingService } from './question-embedding.service';
import { ScopeService } from '../authz/scope.service';
import { paperReach, reachesPaper, subjectReach } from './exam-reach';
import { actorLabel, loadPaper, NOT_PERMITTED_EXAM, translated } from './paper-context';
import type { PaperRow } from './paper-context';
import type {
  AddPaperItem,
  BankItemView,
  BankQuery,
  CreateBankItem,
  CreateExam,
  CreatePaper,
  ExamDetail,
  ExamQuery,
  ExamSummary,
  LockPaperItem,
  PaperDetail,
  PaperItemView,
  PaperSummary,
  Reason,
  SignOffPaper,
  SwapPaperItem,
} from './exams.dto';

const NOT_PERMITTED_QUESTION = 'Not permitted for this question.';

/** One question of a confirmed draft, as PaperDraftApplier read it from the proposal. */
/** A question from a confirmed model quiz, already checked by its applier (S4-AI-07). */
export interface ModelQuestion {
  readonly chapter: string;
  readonly questionType: 'mcq' | 'short';
  readonly difficulty: 'easy' | 'medium' | 'hard';
  readonly marks: number;
  readonly prompt: string;
  readonly options: readonly string[];
  readonly answer: string;
  readonly explanation: string;
}

export interface DraftQuestion {
  readonly bankItemId: string | null;
  readonly prompt: string | null;
  readonly options: readonly string[] | null;
  readonly answerKey: string | null;
  readonly marks: number;
}

/**
 * Exams, the papers set for them, and the bank their questions come from.
 *
 * The paper's lifecycle and its seal are 0033's, enforced by trigger; this
 * service decides who may ask for each move and says the trigger's refusal
 * back in words. Two rules are held here as well as there:
 *
 *   Nothing a model wrote arrives through this service. A question is drawn
 *   from the bank or typed by the person adding it - `origin` is decided
 *   here, never sent, and cannot be 'ai_drafted'. Generation is S4-AI-04,
 *   and it proposes into ai_proposal.
 *
 *   The HOD signs off for their department (ExamReach): a grant naming the
 *   paper's subject, or one with no narrowing. Holding exams_grading at A is
 *   necessary and is not enough - an HOD of Science cannot seal Maths.
 */
@Injectable()
export class ExamsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly embedding: QuestionEmbeddingService,
  ) {}

  // --------------------------------------------------------------- exams

  async list(tenantId: string, userId: string, query: ExamQuery): Promise<ExamSummary[]> {
    const reach = await this.scope.branchReach(tenantId, userId);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (!reach.everyone) {
      params.push(reach.branchIds);
      clauses.push(`c.branch_id = ANY($${params.length}::uuid[])`);
    }
    if (query.classId) {
      params.push(query.classId);
      clauses.push(`e.class_id = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<ExamDbRow>(
        `${EXAM_SELECT} ${where} ORDER BY e.starts_on DESC, e.name`,
        params,
      );
      return rows.map(toExam);
    });
  }

  async create(body: CreateExam): Promise<ExamSummary> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const { rows: classes } = await client.query<{ academic_year: string; branch_id: string }>(
          'SELECT academic_year, branch_id FROM class WHERE id = $1',
          [body.classId],
        );
        const cls = classes[0];
        // The guard has asked about the class already; this is the race
        // with somebody deleting it.
        if (!cls) throw new UnprocessableEntityException('No such class at this school.');

        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO exam (tenant_id, class_id, academic_year, term_label, name, starts_on, ends_on)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [body.classId, cls.academic_year, body.termLabel ?? null, body.name, body.startsOn, body.endsOn],
        );
        const exam = await this.examRow(client, rows[0]!.id);
        audit({
          action: 'exam.created',
          entityType: 'exam',
          entityId: exam.id,
          branchId: exam.branchId,
          summary: `${exam.name} for ${exam.className}, ${exam.startsOn} to ${exam.endsOn}`,
          after: exam,
        });
        return exam;
      }),
    );
  }

  async get(tenantId: string, examId: string): Promise<ExamDetail> {
    return this.db.withTenant(tenantId, async (client) => {
      const exam = await this.examRow(client, examId);
      const { rows } = await client.query<PaperDbRow>(
        `${PAPER_SELECT} WHERE p.exam_id = $1 ORDER BY sub.ordinal, sub.name, p.set_label, p.version`,
        [examId],
      );
      return { ...exam, papers: rows.map(toPaper) };
    });
  }

  // -------------------------------------------------------------- papers

  async createPaper(userId: string, examId: string, body: CreatePaper): Promise<PaperSummary> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const exam = await this.examRow(client, examId);
        const { rows: subjects } = await client.query<{ branch_id: string; name: string }>(
          'SELECT branch_id, name FROM subject WHERE id = $1',
          [body.subjectId],
        );
        const subject = subjects[0];
        if (!subject || subject.branch_id !== exam.branchId) {
          throw new UnprocessableEntityException('No such subject at this exam’s campus.');
        }

        const reach = await paperReach(client, userId, {
          branchId: exam.branchId,
          classId: exam.classId,
          subjectId: body.subjectId,
        });
        if (!reachesPaper(reach)) {
          throw new ForbiddenException('Not permitted for this subject in this class.');
        }

        const setLabel = body.setLabel ?? 'A';
        /*
         * A second paper for one subject and set is the next version of the
         * first, never a sibling. And only of a sealed or withdrawn one: a
         * draft is edited, not superseded, and two live drafts of one set is
         * the invigilator photocopying either.
         */
        const { rows: prior } = await client.query<{ id: string; version: number; status: string }>(
          `SELECT id, version, status FROM exam_paper
            WHERE exam_id = $1 AND subject_id = $2 AND set_label = $3
            ORDER BY version DESC LIMIT 1`,
          [examId, body.subjectId, setLabel],
        );
        const latest = prior[0];
        if (latest && !['signed_off', 'withdrawn'].includes(latest.status)) {
          throw new ConflictException(
            `Set ${setLabel} already has a paper being drafted. Edit that one; a new version ` +
              'supersedes a signed-off or withdrawn paper.',
          );
        }

        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO exam_paper
             (tenant_id, exam_id, subject_id, set_label, version, supersedes_id,
              total_marks, duration_minutes, easy_pct, medium_pct, hard_pct,
              chapter_weightage, question_types, drafted_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7,
                   coalesce($8, 30), coalesce($9, 50), coalesce($10, 20),
                   coalesce($11::jsonb, '{}'::jsonb),
                   coalesce($12::text[], ARRAY['mcq', 'short', 'long', 'case']), $13)
           RETURNING id`,
          [
            examId,
            body.subjectId,
            setLabel,
            (latest?.version ?? 0) + 1,
            latest?.id ?? null,
            body.totalMarks,
            body.durationMinutes,
            body.easyPct ?? null,
            body.mediumPct ?? null,
            body.hardPct ?? null,
            body.chapterWeightage ? JSON.stringify(body.chapterWeightage) : null,
            body.questionTypes ?? null,
            actorLabel(),
          ],
        );
        const paper = await this.paperRow(client, rows[0]!.id);
        audit({
          action: 'exam_paper.created',
          entityType: 'exam_paper',
          entityId: paper.id,
          branchId: exam.branchId,
          summary: `${subject.name} set ${paper.setLabel} v${paper.version} for ${exam.name}`,
          after: paper,
        });
        return paper;
      }),
    );
  }

  async getPaper(tenantId: string, userId: string, paperId: string): Promise<PaperDetail> {
    return this.db.withTenant(tenantId, async (client) => {
      const paper = await loadPaper(client, paperId);
      /*
       * A paper's questions and answer keys are the most secret thing in the
       * school until the exam is sat. The campus rule let the caller this far;
       * only somebody who sets or signs this subject's papers reads them.
       */
      const reach = await paperReach(client, userId, paper);
      if (!reachesPaper(reach) && !reach.department) {
        throw new ForbiddenException(NOT_PERMITTED_EXAM);
      }
      return this.paperDetail(client, paper.id);
    });
  }

  async addItem(userId: string, paperId: string, body: AddPaperItem): Promise<PaperDetail> {
    if ((body.bankItemId === undefined) === (body.prompt === undefined)) {
      throw new UnprocessableEntityException('A question is a bank item or a prompt, exactly one.');
    }
    if (body.prompt !== undefined && !body.answerKey) {
      throw new UnprocessableEntityException('A question typed onto a paper carries its answer key.');
    }
    if (body.prompt !== undefined && body.marks === undefined) {
      throw new UnprocessableEntityException('A question typed onto a paper says what it is worth.');
    }
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const paper = await this.authoring(client, userId, paperId);

        let marks = body.marks;
        if (body.bankItemId) {
          const { rows } = await client.query<{
            subject_id: string;
            marks: number;
            review_state: string;
          }>('SELECT subject_id, marks, review_state FROM question_bank_item WHERE id = $1', [
            body.bankItemId,
          ]);
          const item = rows[0];
          if (!item) throw new UnprocessableEntityException('No such question in this school’s bank.');
          if (item.subject_id !== paper.subjectId) {
            throw new UnprocessableEntityException('That bank question is for another subject.');
          }
          if (item.review_state === 'retired') {
            throw new UnprocessableEntityException('That bank question is retired.');
          }
          marks ??= item.marks;
        }

        const { rows } = await client.query<{ id: string; ordinal: number }>(
          `INSERT INTO exam_paper_item
             (tenant_id, paper_id, ordinal, bank_item_id, prompt, options, answer_key, marks, origin)
           SELECT app_current_tenant_id(), $1, coalesce(max(ordinal), 0) + 1, $2, $3, $4::jsonb, $5, $6, $7
             FROM exam_paper_item WHERE paper_id = $1
           RETURNING id, ordinal`,
          [
            paper.id,
            body.bankItemId ?? null,
            body.prompt ?? null,
            body.options ? JSON.stringify(body.options) : null,
            body.prompt !== undefined ? body.answerKey : null,
            marks,
            // Decided here. Nothing a caller sends can make it 'ai_drafted'.
            body.bankItemId ? 'bank' : 'teacher_written',
          ],
        );
        audit({
          action: 'exam_paper_item.added',
          entityType: 'exam_paper',
          entityId: paper.id,
          branchId: paper.branchId,
          summary: `Q${rows[0]!.ordinal} (${marks} marks) added to ${paper.subjectName} set ${paper.setLabel}`,
          after: { itemId: rows[0]!.id, ordinal: rows[0]!.ordinal, bankItemId: body.bankItemId ?? null, marks },
        });
        return this.paperDetail(client, paper.id);
      }),
    );
  }

  /**
   * Take one question off a draft paper.
   *
   * A locked question is refused, as a swap of it is: the lock is the
   * teacher's "keep this one", and the console hiding the remove button is
   * not what keeps it. The row is taken FOR UPDATE first, so a lock landing
   * between the check and the delete waits for this, or this for it. A
   * refusal throws before anything is written, so the transaction rolls back
   * with nothing to audit - the same as every other refusal here.
   */
  async removeItem(userId: string, paperId: string, itemId: string): Promise<PaperDetail> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const paper = await this.authoring(client, userId, paperId);
        const item = await this.itemOnPaper(client, paper.id, itemId);
        if (item.locked) {
          throw new ConflictException(`Q${item.ordinal} is locked. Unlock it to remove it.`);
        }
        const { rows } = await client.query(
          'DELETE FROM exam_paper_item WHERE id = $1 AND paper_id = $2 RETURNING id, ordinal, marks, bank_item_id, prompt',
          [itemId, paper.id],
        );
        if (!rows[0]) throw new NotFoundException('No such question on this paper.');
        audit({
          action: 'exam_paper_item.removed',
          entityType: 'exam_paper',
          entityId: paper.id,
          branchId: paper.branchId,
          summary: `Q${(rows[0] as { ordinal: number }).ordinal} removed from ${paper.subjectName} set ${paper.setLabel}`,
          before: rows[0],
        });
        return this.paperDetail(client, paper.id);
      }),
    );
  }

  /**
   * Lock or unlock one question. "Locked items survive a regenerate."
   *
   * The state wanted, not a toggle, so a replay is harmless: asking for the
   * state it is already in writes nothing to the row and is recorded as such.
   */
  async lockItem(userId: string, paperId: string, itemId: string, body: LockPaperItem): Promise<PaperDetail> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const paper = await this.authoring(client, userId, paperId);
        const item = await this.itemOnPaper(client, paper.id, itemId);

        if (item.locked !== body.locked) {
          await client.query('UPDATE exam_paper_item SET locked = $2 WHERE id = $1', [item.id, body.locked]);
        }
        audit({
          action: body.locked ? 'exam_paper_item.locked' : 'exam_paper_item.unlocked',
          entityType: 'exam_paper',
          entityId: paper.id,
          branchId: paper.branchId,
          summary:
            `Q${item.ordinal} of ${paper.subjectName} set ${paper.setLabel} ` +
            (item.locked === body.locked
              ? `was already ${body.locked ? 'locked' : 'unlocked'}`
              : body.locked
                ? 'locked'
                : 'unlocked'),
          before: { itemId: item.id, ordinal: item.ordinal, locked: item.locked },
          after: { itemId: item.id, ordinal: item.ordinal, locked: body.locked },
        });
        return this.paperDetail(client, paper.id);
      }),
    );
  }

  /**
   * Replace one question with a bank item, in place.
   *
   * Not remove-then-add. That moves the question to the end of the paper,
   * leaves no trace of what it replaced, and a refusal between the two writes
   * leaves the paper a question short. This is one UPDATE of one row in one
   * transaction: the ordinal and the marks stay - the slot is the paper's,
   * and the blueprint's total is checked against the slots at sign-off - and
   * the bank item it replaced goes into swapped_from_bank_item_id.
   *
   * Whatever the row was, it is a bank question afterwards, and it carries
   * nothing of what it replaced but that pointer: a typed question's text and
   * answer key are cleared, and so are a model draft's proposal and its
   * confirmation, because the confirmation was of the draft and not of this.
   * The old text is in the audit event's `before`.
   */
  async swapItem(userId: string, paperId: string, itemId: string, body: SwapPaperItem): Promise<PaperDetail> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        // The paper FOR UPDATE: two swaps onto one paper queue here, so the
        // "already on the paper" check below cannot be raced.
        const paper = await this.authoring(client, userId, paperId);
        const item = await this.itemOnPaper(client, paper.id, itemId);
        if (item.locked) {
          throw new ConflictException(`Q${item.ordinal} is locked. Unlock it to swap it.`);
        }

        const { rows: bank } = await client.query<{
          subject_id: string;
          review_state: string;
          chapter: string;
          difficulty: string;
        }>('SELECT subject_id, review_state, chapter, difficulty FROM question_bank_item WHERE id = $1', [
          body.bankItemId,
        ]);
        const incoming = bank[0];
        // Another school's bank is not there under row level security: the
        // same answer as an id that names nothing.
        if (!incoming) throw new ForbiddenException(NOT_PERMITTED_QUESTION);
        if (incoming.subject_id !== paper.subjectId) {
          throw new UnprocessableEntityException('That bank question is for another subject.');
        }
        if (incoming.review_state === 'retired') {
          throw new UnprocessableEntityException('That bank question is retired.');
        }

        const { rows: already } = await client.query<{ ordinal: number }>(
          'SELECT ordinal FROM exam_paper_item WHERE paper_id = $1 AND bank_item_id = $2 LIMIT 1',
          [paper.id, body.bankItemId],
        );
        if (already[0]) {
          throw new ConflictException(`That bank question is already on this paper, as Q${already[0].ordinal}.`);
        }

        await client.query(
          `UPDATE exam_paper_item
              SET bank_item_id = $2,
                  swapped_from_bank_item_id = bank_item_id,
                  origin = 'bank',
                  prompt = NULL, options = NULL, answer_key = NULL,
                  ai_proposal_id = NULL, confirmed_by_label = NULL, confirmed_at = NULL
            WHERE id = $1`,
          [item.id, body.bankItemId],
        );
        audit({
          action: 'exam_paper_item.swapped',
          entityType: 'exam_paper',
          entityId: paper.id,
          branchId: paper.branchId,
          summary:
            `Q${item.ordinal} of ${paper.subjectName} set ${paper.setLabel} swapped for a ` +
            `${incoming.difficulty} bank question on ${incoming.chapter}`,
          before: {
            itemId: item.id,
            ordinal: item.ordinal,
            origin: item.origin,
            bankItemId: item.bankItemId,
            prompt: item.prompt,
            answerKey: item.answerKey,
            marks: item.marks,
            swappedFromBankItemId: item.swappedFromBankItemId,
          },
          after: {
            itemId: item.id,
            ordinal: item.ordinal,
            origin: 'bank',
            bankItemId: body.bankItemId,
            marks: item.marks,
            swappedFromBankItemId: item.bankItemId,
          },
        });
        return this.paperDetail(client, paper.id);
      }),
    );
  }

  /** draft -> in_review: the teacher hands it to the HOD. */
  async submitPaper(userId: string, paperId: string): Promise<PaperSummary> {
    return this.move(paperId, async (client, paper) => {
      const reach = await paperReach(client, userId, paper);
      if (!reachesPaper(reach)) throw new ForbiddenException(NOT_PERMITTED_EXAM);
      if (paper.status !== 'draft') {
        throw new ConflictException(`This paper is ${paper.status}; only a draft goes to review.`);
      }
      return {
        sql: "UPDATE exam_paper SET status = 'in_review' WHERE id = $1",
        params: [],
        action: 'exam_paper.submitted',
        summary: 'sent for HOD sign-off',
      };
    });
  }

  /** in_review -> draft, with the HOD's reason. */
  async returnPaper(userId: string, paperId: string, body: Reason): Promise<PaperSummary> {
    return this.move(paperId, async (client, paper) => {
      await this.signsFor(client, userId, paper);
      if (paper.status !== 'in_review') {
        throw new ConflictException(`This paper is ${paper.status}; only one in review is returned.`);
      }
      return {
        sql: "UPDATE exam_paper SET status = 'draft' WHERE id = $1",
        params: [],
        action: 'exam_paper.returned',
        summary: 'returned to its author',
        reason: body.reason,
      };
    });
  }

  /**
   * in_review -> signed_off. The HOD's name goes on it and the paper is
   * sealed until the exam. Whether it may be - no unconfirmed model output,
   * no unapproved bank item, the questions adding up to the total - is the
   * seal trigger's to say, and its sentence is passed back as the 422.
   */
  async signOffPaper(userId: string, paperId: string, body: SignOffPaper): Promise<PaperSummary> {
    return this.move(paperId, async (client, paper) => {
      await this.signsFor(client, userId, paper);
      if (paper.status !== 'in_review') {
        throw new ConflictException(
          `This paper is ${paper.status}. A paper is signed off from review, once.`,
        );
      }
      return {
        sql: `UPDATE exam_paper
                 SET status = 'signed_off', signed_off_by_label = $2,
                     signed_off_at = now(), sealed_until = $3
               WHERE id = $1`,
        params: [actorLabel(), body.sealedUntil],
        action: 'exam_paper.signed_off',
        summary: `signed off and sealed until ${body.sealedUntil}`,
      };
    });
  }

  /** Any live status -> withdrawn. A sealed paper keeps its signature. */
  async withdrawPaper(userId: string, paperId: string, body: Reason): Promise<PaperSummary> {
    return this.move(paperId, async (client, paper) => {
      await this.signsFor(client, userId, paper);
      if (paper.status === 'withdrawn') throw new ConflictException('This paper is already withdrawn.');
      return {
        sql: "UPDATE exam_paper SET status = 'withdrawn' WHERE id = $1",
        params: [],
        action: 'exam_paper.withdrawn',
        summary: 'withdrawn',
        reason: body.reason,
      };
    });
  }

  // ------------------------------------------------------ a drafted paper

  /**
   * Place a confirmed draft on its paper: the commit half of S4-AI-04.
   *
   * Called only by the confirm route (PaperDraftApplier), on its client, in
   * the transaction that has just marked the 'paper' proposal accepted - 0120
   * refuses a question naming a proposal that is not. "Locked items survive a
   * regenerate. Everything else can be redrawn": the paper's unlocked
   * questions are removed and the draft's are put in the free numbers, in the
   * draft's order. Each carries the proposal's id and the confirmer's name -
   * confirming the draft is that person accepting these questions, which is
   * what the sign-off gate (0033) asks of a model's question.
   *
   * The same rules as a person adding questions by hand: a draft paper, a
   * bank item of this subject that is not retired, a typed question with its
   * answer. And the total: with the locked questions, the draft must come to
   * the paper's marks, or it is refused rather than left for the HOD to find.
   */
  async placeDraft(
    client: PoolClient,
    audit: AuditRecorder,
    paperId: string,
    proposalId: string,
    draft: readonly DraftQuestion[],
  ): Promise<{ paper: PaperRow; itemIds: string[]; fromBank: number; generated: number }> {
    const paper = await loadPaper(client, paperId, true);
    if (paper.status !== 'draft') {
      throw new ConflictException(
        `This paper is ${paper.status}. A draft is placed on a paper that is still a draft.`,
      );
    }
    const { rows: current } = await client.query<{
      id: string;
      ordinal: number;
      marks: number;
      locked: boolean;
      origin: string;
      bank_item_id: string | null;
      prompt: string | null;
    }>(
      `SELECT id, ordinal, marks, locked, origin, bank_item_id, prompt
         FROM exam_paper_item WHERE paper_id = $1 ORDER BY ordinal FOR UPDATE`,
      [paper.id],
    );
    const locked = current.filter((i) => i.locked);
    const total = locked.reduce((sum, i) => sum + i.marks, 0) + draft.reduce((sum, q) => sum + q.marks, 0);
    if (total !== paper.totalMarks) {
      throw new UnprocessableEntityException(
        `With the locked questions this draft comes to ${total} marks and the paper is worth ` +
          `${paper.totalMarks}. Reject it and ask again.`,
      );
    }

    const bankIds = draft.flatMap((q) => (q.bankItemId ? [q.bankItemId] : []));
    if (new Set(bankIds).size !== bankIds.length || bankIds.some((id) => locked.some((l) => l.bank_item_id === id))) {
      throw new UnprocessableEntityException('This draft uses a bank question twice. Reject it and ask again.');
    }
    if (bankIds.length) {
      const { rows: bank } = await client.query<{ id: string; subject_id: string; review_state: string }>(
        'SELECT id, subject_id, review_state FROM question_bank_item WHERE id = ANY($1::uuid[])',
        [bankIds],
      );
      const byId = new Map(bank.map((b) => [b.id, b]));
      for (const id of bankIds) {
        const item = byId.get(id);
        if (!item) throw new UnprocessableEntityException('A question in this draft is not in this school’s bank.');
        if (item.subject_id !== paper.subjectId) {
          throw new UnprocessableEntityException('A bank question in this draft is for another subject.');
        }
        if (item.review_state === 'retired') {
          throw new UnprocessableEntityException('A bank question in this draft has been retired since.');
        }
      }
    }

    const removed = current.filter((i) => !i.locked);
    if (removed.length) {
      await client.query('DELETE FROM exam_paper_item WHERE paper_id = $1 AND NOT locked', [paper.id]);
    }

    const taken = new Set(locked.map((i) => i.ordinal));
    let next = 1;
    const label = actorLabel();
    const itemIds: string[] = [];
    for (const q of draft) {
      while (taken.has(next)) next += 1;
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO exam_paper_item
           (tenant_id, paper_id, ordinal, bank_item_id, prompt, options, answer_key, marks, origin,
            ai_proposal_id, confirmed_by_label, confirmed_at)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, now())
         RETURNING id`,
        [
          paper.id,
          next,
          q.bankItemId,
          q.bankItemId ? null : q.prompt,
          q.bankItemId || !q.options ? null : JSON.stringify(q.options),
          q.bankItemId ? null : q.answerKey,
          q.marks,
          q.bankItemId ? 'bank' : 'ai_drafted',
          proposalId,
          label,
        ],
      );
      for (const row of rows) itemIds.push(row.id);
      next += 1;
    }

    const fromBank = bankIds.length;
    const generated = draft.length - fromBank;
    audit({
      action: 'exam_paper.draft_placed',
      entityType: 'exam_paper',
      entityId: paper.id,
      branchId: paper.branchId,
      summary:
        `${paper.subjectName} set ${paper.setLabel}: ${draft.length} question(s) placed from a confirmed ` +
        `draft (${fromBank} from the bank, ${generated} newly written); ${locked.length} locked kept`,
      before: {
        removed: removed.map((i) => ({
          itemId: i.id,
          ordinal: i.ordinal,
          origin: i.origin,
          bankItemId: i.bank_item_id,
          prompt: i.prompt,
          marks: i.marks,
        })),
      },
      after: { aiProposalId: proposalId, itemIds, fromBank, generated, keptLocked: locked.map((i) => i.id) },
    });
    return { paper, itemIds, fromBank, generated };
  }

  // ------------------------------------------------------- question bank

  async listBank(tenantId: string, userId: string, query: BankQuery): Promise<BankItemView[]> {
    if (!query.subjectId) {
      throw new UnprocessableEntityException('The bank is browsed one subject at a time: name it.');
    }
    const subjectId = query.subjectId;
    return this.db.withTenant(tenantId, async (client) => {
      const reach = await subjectReach(client, userId, subjectId);
      if (!reach?.reaches) throw new ForbiddenException('Not permitted for this subject.');

      const params: unknown[] = [subjectId];
      const clauses = ['q.subject_id = $1'];
      if (query.chapter) {
        params.push(query.chapter);
        clauses.push(`q.chapter = $${params.length}`);
      }
      if (query.difficulty) {
        params.push(query.difficulty);
        clauses.push(`q.difficulty = $${params.length}`);
      }
      if (query.reviewState) {
        params.push(query.reviewState);
        clauses.push(`q.review_state = $${params.length}`);
      } else {
        clauses.push("q.review_state <> 'retired'");
      }
      const { rows } = await client.query<BankDbRow>(
        `${BANK_SELECT} WHERE ${clauses.join(' AND ')} ORDER BY q.chapter, q.created_at DESC LIMIT 500`,
        params,
      );
      return rows.map(toBankItem);
    });
  }

  async createBankItem(userId: string, body: CreateBankItem): Promise<BankItemView> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const reach = await subjectReach(client, userId, body.subjectId);
        if (!reach?.reaches) throw new ForbiddenException('Not permitted for this subject.');
        const { rows: subject } = await client.query<{ branch_id: string }>(
          'SELECT branch_id FROM subject WHERE id = $1',
          [body.subjectId],
        );
        const branchId = subject[0]!.branch_id;

        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO question_bank_item
             (tenant_id, branch_id, subject_id, chapter, topic, question_type, difficulty,
              bloom_level, marks, medium, prompt, options, answer_key, solution, origin)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, coalesce($9, 'en'),
                   $10, $11::jsonb, $12, $13, $14)
           RETURNING id`,
          [
            body.schoolWide ? null : branchId,
            body.subjectId,
            body.chapter,
            body.topic ?? null,
            body.questionType,
            body.difficulty,
            body.bloomLevel ?? null,
            body.marks,
            body.medium ?? null,
            body.prompt,
            body.options ? JSON.stringify(body.options) : null,
            body.answerKey,
            body.solution ?? null,
            body.origin ?? 'school_authored',
          ],
        );
        const item = await this.bankRow(client, rows[0]!.id);
        audit({
          action: 'question_bank_item.created',
          entityType: 'question_bank_item',
          entityId: item.id,
          branchId,
          summary: `${item.questionType} on ${item.chapter} (${item.marks} marks), in draft`,
          after: item,
        });
        return item;
      }),
    );
  }

  /**
   * A confirmed quiz's questions, filed in the bank as drafts (S4-AI-07).
   *
   * Called by LessonQuizApplier inside the confirm route's transaction, on
   * its client, after the proposal is marked accepted - which is what 0179's
   * trigger requires. Each question is 'ai_drafted', names the proposal, and
   * is a draft: confirming the quiz files the questions, it does not approve
   * them. Each one still goes through approveBankItem - a person who signs
   * off for the subject, by name - before any paper can draw it, and is
   * embedded for retrieval only then (S4-AI-09). One audit event per question,
   * as createBankItem writes.
   */
  async fileModelQuestions(
    client: PoolClient,
    audit: AuditRecorder,
    proposalId: string,
    subjectId: string,
    medium: string,
    questions: readonly ModelQuestion[],
  ): Promise<{ itemIds: string[]; branchId: string }> {
    const { rows: subject } = await client.query<{ branch_id: string }>(
      'SELECT branch_id FROM subject WHERE id = $1',
      [subjectId],
    );
    const branchId = subject[0]?.branch_id;
    if (!branchId) throw new ForbiddenException(NOT_PERMITTED_QUESTION);

    const itemIds: string[] = [];
    for (const q of questions) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO question_bank_item
           (tenant_id, branch_id, subject_id, chapter, question_type, difficulty, marks, medium,
            prompt, options, answer_key, solution, origin, ai_proposal_id)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11,
                 'ai_drafted', $12)
         RETURNING id`,
        [
          branchId,
          subjectId,
          q.chapter,
          q.questionType,
          q.difficulty,
          q.marks,
          medium,
          q.prompt,
          q.options.length ? JSON.stringify(q.options) : null,
          q.answer,
          q.explanation,
          proposalId,
        ],
      );
      const item = await this.bankRow(client, rows[0]!.id);
      audit({
        action: 'question_bank_item.created',
        entityType: 'question_bank_item',
        entityId: item.id,
        branchId,
        summary: `${item.questionType} on ${item.chapter} (${item.marks} marks), in draft, from a confirmed model quiz`,
        after: { ...item, aiProposalId: proposalId },
      });
      itemIds.push(item.id);
    }
    return { itemIds, branchId };
  }

  /** draft -> approved, with a person's name: the bank's half of the rule. */
  async approveBankItem(userId: string, itemId: string): Promise<BankItemView> {
    const approved = await this.reviewBankItem(userId, itemId, async (client, before) => {
      if (before.reviewState !== 'draft') {
        throw new ConflictException(`This question is ${before.reviewState}; only a draft is approved.`);
      }
      await client.query(
        `UPDATE question_bank_item
            SET review_state = 'approved', approved_by_label = $2, approved_at = now()
          WHERE id = $1`,
        [itemId, actorLabel()],
      );
      return { action: 'question_bank_item.approved', summary: 'approved into circulation' };
    });
    // Semantic retrieval (S4-AI-09). After the commit, off the request, and
    // allowed to fail: an un-embedded question is still found by chapter, and
    // the backfill embeds whatever this misses.
    const tenantId = currentContext()?.tenantId;
    if (tenantId) this.embedding.embedSoon(tenantId, [itemId]);
    return approved;
  }

  async retireBankItem(userId: string, itemId: string, body: Reason): Promise<BankItemView> {
    return this.reviewBankItem(userId, itemId, async (client, before) => {
      if (before.reviewState === 'retired') throw new ConflictException('This question is already retired.');
      await client.query(
        `UPDATE question_bank_item
            SET review_state = 'retired', retired_at = now(), retired_reason = $2
          WHERE id = $1`,
        [itemId, body.reason],
      );
      return { action: 'question_bank_item.retired', summary: 'retired', reason: body.reason };
    });
  }

  // ------------------------------------------------------------- helpers

  private async reviewBankItem(
    userId: string,
    itemId: string,
    apply: (
      client: PoolClient,
      before: BankItemView,
    ) => Promise<{ action: string; summary: string; reason?: string }>,
  ): Promise<BankItemView> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<BankDbRow>(`${BANK_SELECT} WHERE q.id = $1 FOR UPDATE OF q`, [
          itemId,
        ]);
        if (!rows[0]) throw new ForbiddenException(NOT_PERMITTED_QUESTION);
        const before = toBankItem(rows[0]);
        const reach = await subjectReach(client, userId, before.subjectId);
        // Out of reach and nonexistent, one answer.
        if (!reach?.department) throw new ForbiddenException(NOT_PERMITTED_QUESTION);

        const outcome = await apply(client, before);
        const after = await this.bankRow(client, itemId);
        audit({
          action: outcome.action,
          entityType: 'question_bank_item',
          entityId: itemId,
          branchId: rows[0].subject_branch_id,
          summary: `${after.questionType} on ${after.chapter}: ${outcome.summary}`,
          reason: outcome.reason,
          before: { reviewState: before.reviewState },
          after: { reviewState: after.reviewState, approvedBy: after.approvedBy },
        });
        return after;
      }),
    );
  }

  /** A paper its author may still change: in reach, and a draft. */
  private async authoring(client: PoolClient, userId: string, paperId: string): Promise<PaperRow> {
    const paper = await loadPaper(client, paperId, true);
    const reach = await paperReach(client, userId, paper);
    if (!reachesPaper(reach)) throw new ForbiddenException(NOT_PERMITTED_EXAM);
    if (paper.status === 'signed_off') {
      throw new ConflictException(
        'This paper is signed off and sealed. No edits after sign-off without a new version.',
      );
    }
    if (paper.status !== 'draft') {
      throw new ConflictException(`This paper is ${paper.status}. Questions change while it is a draft.`);
    }
    return paper;
  }

  /**
   * One question of a paper already in hand, taken FOR UPDATE.
   *
   * An id that is not on this paper - another paper's question, another
   * school's, or nothing - is the same 404 removeItem gives: the paper has
   * been checked already, so this says nothing about anybody else's.
   */
  private async itemOnPaper(client: PoolClient, paperId: string, itemId: string): Promise<ItemInHand> {
    const { rows } = await client.query<{
      id: string;
      ordinal: number;
      origin: string;
      bank_item_id: string | null;
      prompt: string | null;
      answer_key: string | null;
      marks: number;
      locked: boolean;
      swapped_from_bank_item_id: string | null;
    }>(
      `SELECT id, ordinal, origin, bank_item_id, prompt, answer_key, marks, locked, swapped_from_bank_item_id
         FROM exam_paper_item WHERE id = $1 AND paper_id = $2 FOR UPDATE`,
      [itemId, paperId],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException('No such question on this paper.');
    return {
      id: row.id,
      ordinal: row.ordinal,
      origin: row.origin,
      bankItemId: row.bank_item_id,
      prompt: row.prompt,
      answerKey: row.answer_key,
      marks: row.marks,
      locked: row.locked,
      swappedFromBankItemId: row.swapped_from_bank_item_id,
    };
  }

  /** Whether this person signs off this paper's subject. */
  private async signsFor(client: PoolClient, userId: string, paper: PaperRow): Promise<void> {
    const reach = await paperReach(client, userId, paper);
    if (!reach.department) {
      throw new ForbiddenException('Not permitted to sign off this subject.');
    }
  }

  private async move(
    paperId: string,
    decide: (
      client: PoolClient,
      paper: PaperRow,
    ) => Promise<{ sql: string; params: unknown[]; action: string; summary: string; reason?: string }>,
  ): Promise<PaperSummary> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const paper = await loadPaper(client, paperId, true);
        const step = await decide(client, paper);
        await client.query(step.sql, [paper.id, ...step.params]);
        const after = await this.paperRow(client, paper.id);
        audit({
          action: step.action,
          entityType: 'exam_paper',
          entityId: paper.id,
          branchId: paper.branchId,
          summary: `${paper.subjectName} set ${paper.setLabel} v${paper.version} for ${paper.examName}: ${step.summary}`,
          reason: step.reason,
          before: { status: paper.status },
          after: { status: after.status, signedOffBy: after.signedOffBy, sealedUntil: after.sealedUntil },
        });
        return after;
      }),
    );
  }

  private async examRow(client: PoolClient, examId: string): Promise<ExamSummary> {
    const { rows } = await client.query<ExamDbRow>(`${EXAM_SELECT} WHERE e.id = $1`, [examId]);
    if (!rows[0]) throw new ForbiddenException(NOT_PERMITTED_EXAM);
    return toExam(rows[0]);
  }

  private async paperRow(client: PoolClient, paperId: string): Promise<PaperSummary> {
    const { rows } = await client.query<PaperDbRow>(`${PAPER_SELECT} WHERE p.id = $1`, [paperId]);
    return toPaper(rows[0]!);
  }

  private async paperDetail(client: PoolClient, paperId: string): Promise<PaperDetail> {
    const { rows } = await client.query<
      PaperDbRow & {
        easy_pct: number;
        medium_pct: number;
        hard_pct: number;
        chapter_weightage: Record<string, number>;
        question_types: string[];
      }
    >(
      `SELECT ${PAPER_COLUMNS}, p.easy_pct, p.medium_pct, p.hard_pct, p.chapter_weightage, p.question_types
         ${PAPER_FROM} WHERE p.id = $1`,
      [paperId],
    );
    const row = rows[0]!;
    const { rows: items } = await client.query<{
      id: string;
      ordinal: number;
      origin: string;
      bank_item_id: string | null;
      prompt: string;
      answer_key: string | null;
      marks: number;
      locked: boolean;
      swapped_from_bank_item_id: string | null;
      confirmed_by_label: string | null;
    }>(
      `SELECT i.id, i.ordinal, i.origin, i.bank_item_id,
              coalesce(i.prompt, q.prompt) AS prompt,
              coalesce(i.answer_key, q.answer_key) AS answer_key,
              i.marks, i.locked, i.swapped_from_bank_item_id, i.confirmed_by_label
         FROM exam_paper_item i
         LEFT JOIN question_bank_item q ON q.id = i.bank_item_id
        WHERE i.paper_id = $1
        ORDER BY i.ordinal`,
      [paperId],
    );
    const views: PaperItemView[] = items.map((i) => ({
      id: i.id,
      ordinal: i.ordinal,
      origin: i.origin,
      bankItemId: i.bank_item_id,
      prompt: i.prompt,
      answerKey: i.answer_key,
      marks: i.marks,
      locked: i.locked,
      swappedFromBankItemId: i.swapped_from_bank_item_id,
      confirmedBy: i.confirmed_by_label,
    }));
    return {
      ...toPaper(row),
      easyPct: row.easy_pct,
      mediumPct: row.medium_pct,
      hardPct: row.hard_pct,
      chapterWeightage: row.chapter_weightage,
      questionTypes: row.question_types,
      itemMarks: views.reduce((sum, i) => sum + i.marks, 0),
      items: views,
    };
  }

  private async bankRow(client: PoolClient, itemId: string): Promise<BankItemView> {
    const { rows } = await client.query<BankDbRow>(`${BANK_SELECT} WHERE q.id = $1`, [itemId]);
    return toBankItem(rows[0]!);
  }
}

// --------------------------------------------------------------- mapping

interface ItemInHand {
  id: string;
  ordinal: number;
  origin: string;
  bankItemId: string | null;
  prompt: string | null;
  answerKey: string | null;
  marks: number;
  locked: boolean;
  swappedFromBankItemId: string | null;
}

export const EXAM_SELECT = `
  SELECT e.id, e.class_id, c.name AS class_name, c.branch_id, e.academic_year, e.term_label,
         e.name, e.starts_on::text, e.ends_on::text,
         e.marks_posted_at, e.marks_posted_by_label, e.plan_id, e.kind, e.term_id
    FROM exam e JOIN class c ON c.id = e.class_id`;

export interface ExamDbRow {
  id: string;
  class_id: string;
  class_name: string;
  branch_id: string;
  academic_year: string;
  term_label: string | null;
  name: string;
  starts_on: string;
  ends_on: string;
  marks_posted_at: Date | null;
  marks_posted_by_label: string | null;
  plan_id: string | null;
  kind: string | null;
  term_id: string | null;
}

export const toExam = (r: ExamDbRow): ExamSummary => ({
  id: r.id,
  classId: r.class_id,
  className: r.class_name,
  branchId: r.branch_id,
  academicYear: r.academic_year,
  termLabel: r.term_label,
  name: r.name,
  startsOn: r.starts_on,
  endsOn: r.ends_on,
  marksPostedAt: r.marks_posted_at?.toISOString() ?? null,
  marksPostedBy: r.marks_posted_by_label,
  planId: r.plan_id,
  kind: r.kind,
  termId: r.term_id,
});

const PAPER_COLUMNS = `p.id, p.exam_id, p.subject_id, sub.name AS subject_name, p.set_label, p.version,
         p.supersedes_id, p.status, p.total_marks, p.duration_minutes, p.signed_off_by_label,
         p.signed_off_at, p.sealed_until::text, ms.status AS marks_status,
         p.source, p.sits_on::text, to_char(p.starts_at, 'HH24:MI') AS starts_at, p.pass_marks`;
const PAPER_FROM = `FROM exam_paper p
    JOIN subject sub ON sub.id = p.subject_id
    LEFT JOIN exam_mark_sheet ms ON ms.paper_id = p.id`;
export const PAPER_SELECT = `SELECT ${PAPER_COLUMNS} ${PAPER_FROM}`;

export interface PaperDbRow {
  id: string;
  exam_id: string;
  subject_id: string;
  subject_name: string;
  set_label: string;
  version: number;
  supersedes_id: string | null;
  status: string;
  total_marks: number;
  duration_minutes: number;
  signed_off_by_label: string | null;
  signed_off_at: Date | null;
  sealed_until: string | null;
  marks_status: string | null;
  source: string;
  sits_on: string | null;
  starts_at: string | null;
  pass_marks: number | null;
}

export const toPaper = (r: PaperDbRow): PaperSummary => ({
  id: r.id,
  examId: r.exam_id,
  subjectId: r.subject_id,
  subjectName: r.subject_name,
  setLabel: r.set_label,
  version: r.version,
  supersedesId: r.supersedes_id,
  status: r.status,
  totalMarks: r.total_marks,
  durationMinutes: r.duration_minutes,
  signedOffBy: r.signed_off_by_label,
  signedOffAt: r.signed_off_at?.toISOString() ?? null,
  sealedUntil: r.sealed_until,
  marksStatus: r.marks_status,
  source: r.source,
  sitsOn: r.sits_on,
  startsAt: r.starts_at,
  passMarks: r.pass_marks,
});

const BANK_SELECT = `
  SELECT q.id, q.subject_id, q.branch_id, q.chapter, q.topic, q.question_type, q.difficulty,
         q.bloom_level, q.marks, q.medium, q.prompt, q.options, q.answer_key, q.origin,
         q.review_state, q.approved_by_label, q.retired_reason, sub.branch_id AS subject_branch_id
    FROM question_bank_item q JOIN subject sub ON sub.id = q.subject_id`;

interface BankDbRow {
  id: string;
  subject_id: string;
  branch_id: string | null;
  chapter: string;
  topic: string | null;
  question_type: string;
  difficulty: string;
  bloom_level: number | null;
  marks: number;
  medium: string;
  prompt: string;
  options: unknown[] | null;
  answer_key: string;
  origin: string;
  review_state: string;
  approved_by_label: string | null;
  retired_reason: string | null;
  subject_branch_id: string;
}

const toBankItem = (r: BankDbRow): BankItemView => ({
  id: r.id,
  subjectId: r.subject_id,
  branchId: r.branch_id,
  chapter: r.chapter,
  topic: r.topic,
  questionType: r.question_type,
  difficulty: r.difficulty,
  bloomLevel: r.bloom_level,
  marks: r.marks,
  medium: r.medium,
  prompt: r.prompt,
  options: r.options,
  answerKey: r.answer_key,
  origin: r.origin,
  reviewState: r.review_state,
  approvedBy: r.approved_by_label,
  retiredReason: r.retired_reason,
});
