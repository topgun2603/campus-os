import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import type {
  CourseQuizForAuthor,
  CourseQuizForLearner,
  CourseQuizResult,
  CourseQuizStats,
  SetCourseQuiz,
  SubmitCourseQuizAttempt,
} from './learning.dto';
import { LibraryService } from './library.service';
import type { Answer, QuizQuestion } from './quiz';
import { cleanAnswers, learnerView, markAttempt, QuizProblem, reveal, toInput, validateQuestions } from './quiz';

/** A quiz as it is kept (0199). */
export interface QuizDefinition {
  questions: QuizQuestion[];
  passMarkBp: number;
  maxAttempts: number | null;
  shuffle: boolean;
  version: number;
}

/** Where an attempt is kept and whose it is: a school's own learner, or a network buyer in the open tenant. */
export interface AttemptPlace {
  tenantId: string;
  learnerId: string;
  quizId: string;
  purchase: { id: string; sellerTenantId: string } | null;
  actorLabel?: string;
}

interface AttemptRow {
  id: string;
  answers: Record<string, Answer>;
  marks: Record<string, boolean>;
  score_bp: number;
  passed: boolean;
  quiz_version: number;
}

const pct = (bp: number): number => Math.floor(bp / 100);

/** JSON with every object's keys in order: jsonb hands keys back in its own order, not the one written. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

/**
 * Course quizzes (S4-API-32): written by a course's author, taken by its
 * learners, marked here. The key leaves the server only in a result, for an
 * attempt already handed in; a learner's view never carries it.
 *
 * Attempts are kept where the learner's progress is - the school's own
 * tenant, or the open tenant for a network buyer, whose quiz is read under
 * the seller's tenant id (NetworkPlaybackService calls `definition` and
 * `submitAt` for that). An attempt is never rewritten (0199).
 */
@Injectable()
export class QuizzesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly library: LibraryService,
    private readonly open: OpenTenant,
  ) {}

  // ---------------------------------------------------------------- author

  /** The quiz for whoever may open it: its author sees the key, anybody else the learner's view. */
  async forAuthor(tenantId: string, userId: string, id: string): Promise<CourseQuizForAuthor> {
    const who = await this.library.mayOpen(tenantId, userId, id, 'quiz');
    if (!who.author) throw new ForbiddenException('Only an author or reviewer reads a quiz with its answers.');
    const def = await this.definitionOrNull(tenantId, id);
    return {
      contentItemId: id,
      version: def?.version ?? 0,
      passMarkPct: pct(def?.passMarkBp ?? 6000),
      maxAttempts: def?.maxAttempts ?? null,
      shuffle: def?.shuffle ?? false,
      questions: (def?.questions ?? []).map(toInput) as CourseQuizForAuthor['questions'],
    };
  }

  /**
   * Writes the quiz, checked whole, as a new version. Changing a reviewed
   * quiz sends it back to review: the approval was of the questions that
   * were there. Saving the same quiz again writes nothing.
   */
  async save(tenantId: string, userId: string, id: string, body: SetCourseQuiz): Promise<CourseQuizForAuthor> {
    let questions: QuizQuestion[];
    try {
      questions = validateQuestions(body.questions);
    } catch (error) {
      if (error instanceof QuizProblem) throw new UnprocessableEntityException(error.message);
      throw error;
    }
    const passMarkBp = body.passMarkPct * 100;
    const maxAttempts = body.maxAttempts ?? null;
    const shuffle = body.shuffle ?? false;

    const before = await this.definitionOrNull(tenantId, id);
    const same =
      before &&
      before.passMarkBp === passMarkBp &&
      before.maxAttempts === maxAttempts &&
      before.shuffle === shuffle &&
      canonical(before.questions) === canonical(questions);
    if (!same) {
      await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ kind: string; title: string; branch_id: string | null; school_review_state: string }>(
          'SELECT kind, title, branch_id, school_review_state FROM content_item WHERE id = $1 FOR UPDATE',
          [id],
        );
        const item = rows[0];
        if (!item) throw new NotFoundException('No such library item.');
        if (item.kind !== 'quiz') throw new UnprocessableEntityException('Only a quiz lesson has questions.');
        const { rows: saved } = await client.query<{ version: number }>(
          `INSERT INTO quiz_definition (tenant_id, content_item_id, questions, pass_mark_bp, max_attempts, shuffle, updated_by_user_id)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
           ON CONFLICT (tenant_id, content_item_id) DO UPDATE
              SET questions = excluded.questions, pass_mark_bp = excluded.pass_mark_bp,
                  max_attempts = excluded.max_attempts, shuffle = excluded.shuffle,
                  updated_by_user_id = excluded.updated_by_user_id, version = quiz_definition.version + 1
           RETURNING version`,
          [id, JSON.stringify(questions), passMarkBp, maxAttempts, shuffle, userId],
        );
        const backToReview = item.school_review_state !== 'pending';
        if (backToReview) {
          await client.query(
            `UPDATE content_item
                SET school_review_state = 'pending', school_reviewed_by = NULL, school_reviewed_at = NULL,
                    school_review_note = NULL, network_review_state = 'not_submitted',
                    visibility = CASE WHEN visibility = 'network' THEN 'school' ELSE visibility END
              WHERE id = $1`,
            [id],
          );
        }
        audit({
          action: before ? 'content.quiz_edited' : 'content.quiz_written',
          entityType: 'content_item',
          entityId: id,
          branchId: item.branch_id ?? undefined,
          summary: `"${item.title}", version ${saved[0]?.version ?? 1}: ${questions.length} question${questions.length === 1 ? '' : 's'}`,
          before: before ? { version: before.version, questions: before.questions.length } : undefined,
          after: { version: saved[0]?.version, questions: questions.length, passMarkBp, maxAttempts, shuffle, backToReview },
        });
      });
    }
    return this.forAuthor(tenantId, userId, id);
  }

  /** How each question went, over every attempt: the school's own learners and the network's. */
  async stats(tenantId: string, userId: string, id: string): Promise<CourseQuizStats> {
    const who = await this.library.mayOpen(tenantId, userId, id, 'quiz');
    if (!who.author) throw new ForbiddenException('Only an author or reviewer reads a quiz\'s results.');
    const def = await this.definitionOrNull(tenantId, id);
    const own = await this.db.withTenant(tenantId, (client) =>
      client.query<{ marks: Record<string, boolean>; passed: boolean }>('SELECT marks, passed FROM quiz_attempt WHERE quiz_content_id = $1', [id]),
    );
    const open = await this.open.ids();
    const network = await this.db.withTenant(open.tenantId, (client) =>
      client.query<{ marks: Record<string, boolean>; passed: boolean }>(
        'SELECT marks, passed FROM quiz_attempt WHERE seller_tenant_id = $1 AND quiz_content_id = $2',
        [tenantId, id],
      ),
    );
    const all = [...own.rows, ...network.rows];
    return {
      attempts: all.length,
      passed: all.filter((a) => a.passed).length,
      questions: (def?.questions ?? []).map((q) => {
        const asked = all.filter((a) => q.id in a.marks);
        return { id: q.id, prompt: q.prompt, attempts: asked.length, right: asked.filter((a) => a.marks[q.id]).length };
      }),
    };
  }

  // --------------------------------------------------------------- learner

  /** A school's own learner: the quiz without its key, and their attempts so far. */
  async forLearner(tenantId: string, userId: string, id: string): Promise<CourseQuizForLearner> {
    await this.library.mayOpen(tenantId, userId, id, 'quiz');
    const def = await this.definition(tenantId, id);
    return this.viewAt({ tenantId, learnerId: userId, quizId: id, purchase: null }, def);
  }

  async submit(tenantId: string, userId: string, id: string, body: SubmitCourseQuizAttempt): Promise<CourseQuizResult> {
    await this.library.mayOpen(tenantId, userId, id, 'quiz');
    const def = await this.definition(tenantId, id);
    const { firstPass: _first, ...result } = await this.submitAt({ tenantId, learnerId: userId, quizId: id, purchase: null }, def, body);
    return result;
  }

  // ----------------------------------------------------------------- shared

  /** The quiz as kept, or 404: a quiz nobody has written cannot be taken. */
  async definition(tenantId: string, id: string): Promise<QuizDefinition> {
    const def = await this.definitionOrNull(tenantId, id);
    if (!def) throw new NotFoundException('That quiz has no questions yet.');
    return def;
  }

  /** The learner's view and their attempts, wherever those are kept. */
  async viewAt(place: AttemptPlace, def: QuizDefinition): Promise<CourseQuizForLearner> {
    const attempts = await this.attempts(place);
    const best = attempts.reduce<AttemptRow | null>((b, a) => (!b || a.score_bp > b.score_bp ? a : b), null);
    return {
      contentItemId: place.quizId,
      version: def.version,
      passMarkPct: pct(def.passMarkBp),
      maxAttempts: def.maxAttempts,
      attemptsUsed: attempts.length,
      attemptsLeft: def.maxAttempts === null ? null : Math.max(0, def.maxAttempts - attempts.length),
      best: best ? { scorePct: pct(best.score_bp), passed: attempts.some((a) => a.passed) } : null,
      questions: learnerView(def.questions, def.shuffle),
    };
  }

  /**
   * Marks and keeps one attempt. A replay of the same key is the same
   * attempt, answered as it was and counted once; past the limit, refused.
   */
  async submitAt(place: AttemptPlace, def: QuizDefinition, body: SubmitCourseQuizAttempt): Promise<CourseQuizResult & { firstPass: boolean }> {
    const key = body.idempotencyKey.trim();
    const replay = await this.db.withTenant(place.tenantId, async (client) => {
      const { rows } = await client.query<AttemptRow>(
        `SELECT id, answers, marks, score_bp, passed, quiz_version FROM quiz_attempt
          WHERE learner_user_id = $1 AND idempotency_key = $2 AND quiz_content_id = $3`,
        [place.learnerId, key, place.quizId],
      );
      return rows[0];
    });
    if (replay) return { ...(await this.result(place, def, replay)), firstPass: false };

    const answers = cleanAnswers(def.questions, body.answers);
    const marked = markAttempt(def.questions, answers, def.passMarkBp);
    const { row, firstPass } = await this.db.mutateAsTenant(
      { tenantId: place.tenantId, actorLabel: place.actorLabel, requestId: currentRequestId() },
      async (client, audit) => {
        // One attempt at a time per learner and quiz, so the limit cannot be raced past.
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`quiz:${place.learnerId}:${place.quizId}`]);
        const { rows: earlier } = await client.query<{ passed: boolean }>(
          `SELECT passed FROM quiz_attempt
            WHERE learner_user_id = $1 AND quiz_content_id = $2 AND purchase_id IS NOT DISTINCT FROM $3`,
          [place.learnerId, place.quizId, place.purchase?.id ?? null],
        );
        if (def.maxAttempts !== null && earlier.length >= def.maxAttempts) {
          throw new ConflictException(`You have used all ${def.maxAttempts} attempts at this quiz.`);
        }
        const { rows } = await client.query<AttemptRow>(
          `INSERT INTO quiz_attempt
             (tenant_id, learner_user_id, quiz_content_id, purchase_id, seller_tenant_id, quiz_version, answers,
              marks, score_bp, passed, idempotency_key)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id, answers, marks, score_bp, passed, quiz_version`,
          [
            place.learnerId,
            place.quizId,
            place.purchase?.id ?? null,
            place.purchase?.sellerTenantId ?? null,
            def.version,
            JSON.stringify(answers),
            JSON.stringify(marked.marks),
            marked.scoreBp,
            marked.passed,
            key,
          ],
        );
        const created = rows[0] as AttemptRow;
        audit({
          action: 'quiz_attempt.submitted',
          entityType: 'quiz_attempt',
          entityId: created.id,
          summary: `A quiz attempt: ${pct(marked.scoreBp)}%, ${marked.passed ? 'passed' : 'not passed'}`,
          after: {
            quizContentId: place.quizId,
            purchaseId: place.purchase?.id ?? null,
            quizVersion: def.version,
            scoreBp: marked.scoreBp,
            passed: marked.passed,
            attempt: earlier.length + 1,
          },
        });
        return { row: created, firstPass: marked.passed && !earlier.some((e) => e.passed) };
      },
    );
    return { ...(await this.result(place, def, row)), firstPass };
  }

  private async result(place: AttemptPlace, def: QuizDefinition, row: AttemptRow): Promise<CourseQuizResult> {
    const used = (await this.attempts(place)).length;
    const marked = markAttempt(def.questions, row.answers, def.passMarkBp);
    return {
      attemptId: row.id,
      scorePct: pct(row.score_bp),
      earned: marked.earned,
      total: marked.total,
      passed: row.passed,
      attemptsLeft: def.maxAttempts === null ? null : Math.max(0, def.maxAttempts - used),
      questions: reveal(def.questions, row.answers, row.marks),
    };
  }

  private async attempts(place: AttemptPlace): Promise<AttemptRow[]> {
    return this.db.withTenant(place.tenantId, async (client) => {
      const { rows } = await client.query<AttemptRow>(
        `SELECT id, answers, marks, score_bp, passed, quiz_version FROM quiz_attempt
          WHERE learner_user_id = $1 AND quiz_content_id = $2 AND purchase_id IS NOT DISTINCT FROM $3
          ORDER BY submitted_at`,
        [place.learnerId, place.quizId, place.purchase?.id ?? null],
      );
      return rows;
    });
  }

  private async definitionOrNull(tenantId: string, id: string): Promise<QuizDefinition | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        questions: QuizQuestion[];
        pass_mark_bp: number;
        max_attempts: number | null;
        shuffle: boolean;
        version: number;
      }>('SELECT questions, pass_mark_bp, max_attempts, shuffle, version FROM quiz_definition WHERE content_item_id = $1', [id]);
      const r = rows[0];
      return r ? { questions: r.questions, passMarkBp: r.pass_mark_bp, maxAttempts: r.max_attempts, shuffle: r.shuffle, version: r.version } : null;
    });
  }
}
