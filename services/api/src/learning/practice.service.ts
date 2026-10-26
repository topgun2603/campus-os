import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PermissionService } from '../authz/permission.service';
import { ScopeService, type StudentScope } from '../authz/scope.service';
import { SCHOOL_TIMEZONE } from '../dash/dash.service';
import { practisable } from './practice-marking';
import type {
  AcceptPracticeSuggestion,
  CreatePracticeSet,
  PracticeAttemptRecord,
  PracticeEvidence,
  PracticeReviewItem,
  PracticeSectionReport,
  PracticeSetCreated,
  PracticeSetOffer,
  PracticeSuggestion,
  PracticeSuggestionItem,
  PracticeSuggestionQuery,
  PracticeSummary,
  RecordPracticeAttempt,
  RejectPracticeSuggestion,
  WithdrawPracticeSet,
} from './practice.dto';

const MAX_SETS = 100;
const MAX_ITEMS = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface SetRow {
  id: string;
  branch_id: string;
  section_id: string | null;
  student_id: string | null;
  subject_id: string;
  subject_name: string;
  title: string;
  topic: string | null;
  source: 'teacher' | 'suggested';
  reason: string | null;
  status: 'live' | 'withdrawn';
  created_by_label: string;
  created_at: Date;
}

interface ItemRow {
  set_id: string;
  position: number;
  id: string;
  prompt: string;
  options: unknown;
  answer_key: string;
  solution: string | null;
  review_state: string;
  question_type: string;
}

interface AttemptRow {
  id: string;
  set_id: string;
  student_id: string;
  responses: StoredResponse[];
  correct: number;
  answered: number;
  total: number;
  client_ts: Date;
  recorded_at: Date;
}

interface StoredResponse {
  itemId: string;
  choice: number | null;
  answer: number;
  correct: boolean;
}

/** What a model files as the payload of a 'practice' proposal. See 0074. */
interface SuggestionPayload {
  title: string;
  subjectId: string;
  topic: string | null;
  reason: string | null;
  itemIds: string[];
}

/** Thrown inside a transaction to say "a concurrent replay won"; caught outside it. */
class ReplayRace extends Error {}

/**
 * Practice: the sets a pupil may take, and the attempts kept on the server.
 * S3-API-36.
 *
 * TWO SIDES, TWO CELLS.
 *
 * The learner's side - the sets offered to a child, their attempts, their
 * summary - is learning_progress: R to read, W to record an attempt. It is the
 * same thing a checkpoint is (S3-API-15), an auto-marked go at some questions
 * by a child, and the cell the pupil and parent presets already hold for
 * exactly that. Whose learner is the grant's row scope, checked by the guard
 * on the studentId every learner route names: own_record for a pupil,
 * own_children for a guardian, own_sections for a class teacher. A teacher's
 * section report is that same cell, asked about a section the caller reaches.
 *
 * The staff side - writing a set, accepting or rejecting a model's suggestion
 * - is smart_lms W (authoring content for the class, which a pupil and a
 * parent hold only R on) and exams_grading R as well, checked here, because
 * the questions come out of the bank and the bank holds answer keys: a set's
 * author reads them. Neither is a test of who the caller is.
 *
 * AI PROPOSES, A HUMAN COMMITS.
 *
 * A suggested set starts life as an ai_proposal of kind 'practice' about one
 * pupil, written by the AI service and by nothing else (0055: the API cannot
 * insert one). Nothing a pupil reads comes from a proposal; a pupil reads
 * practice_set, and the only way a suggestion becomes one is `accept` below,
 * which records the decision, writes the set and audits both in one
 * transaction - and 0074's trigger refuses the set if the decision is not
 * there. When S4-AI-02 builds the general confirm route, accepting a practice
 * proposal there should call `accept` rather than writing a second copy.
 *
 * ANSWERS ONLY AFTER AN ATTEMPT.
 *
 * `offered` returns questions and options and nothing else. The right option
 * and the bank's worked solution are in an attempt's review: in the reply to
 * recording one, and in `attempts` afterwards. A phone therefore cannot show
 * the answer the moment a choice is tapped while offline, which the
 * prototype's practice screen does - see apps/mobile/docs/learn.md. The
 * alternative was sending the answer key to every pupil's phone, which is
 * sending them the answers.
 */
@Injectable()
export class PracticeService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly permissions: PermissionService,
  ) {}

  // ============================================================ the learner

  /**
   * The live sets offered to a pupil: their section's, then the suggestions a
   * teacher accepted for them. Reach is the guard's (the route names the
   * student); a student id that names nobody returns nothing.
   */
  async offered(tenantId: string, studentId: string): Promise<PracticeSetOffer[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows: sets } = await client.query<SetRow>(
        `${SET_SELECT}
           JOIN student s ON s.id = $1
          WHERE ps.status = 'live'
            AND (ps.section_id = s.section_id OR ps.student_id = s.id)
          ORDER BY (ps.source = 'suggested'), ps.created_at DESC
          LIMIT ${MAX_SETS}`,
        [studentId],
      );
      if (!sets.length) return [];

      const items = await this.items(client, sets.map((s) => s.id));
      const { rows: bests } = await client.query<{
        set_id: string;
        attempts: number;
        correct: number;
        total: number;
      }>(
        `SELECT DISTINCT ON (set_id) set_id, count(*) OVER (PARTITION BY set_id)::int AS attempts,
                correct, total
           FROM practice_attempt
          WHERE student_id = $1 AND set_id = ANY($2::uuid[])
          ORDER BY set_id, correct::numeric / total DESC, correct DESC, recorded_at`,
        [studentId, sets.map((s) => s.id)],
      );
      const best = new Map(bests.map((b) => [b.set_id, b]));

      return sets.flatMap((set): PracticeSetOffer[] => {
        // Served now: approved, and practisable. A question the bank retired
        // after the set was written is simply not asked any more.
        const questions = (items.get(set.id) ?? []).flatMap((item) => {
          if (item.review_state !== 'approved') return [];
          const form = practisable(item.question_type, item.options, item.answer_key);
          return form ? [{ id: item.id, prompt: item.prompt, options: form.options }] : [];
        });
        // A set with nothing left to ask is not offered.
        if (!questions.length) return [];
        const b = best.get(set.id);
        return [
          {
            id: set.id,
            title: set.title,
            subjectId: set.subject_id,
            subjectName: set.subject_name,
            topic: set.topic,
            source: set.source,
            reason: set.reason,
            setByName: set.created_by_label,
            createdAt: set.created_at.toISOString(),
            questions,
            attempts: b?.attempts ?? 0,
            best: b ? { correct: b.correct, total: b.total } : null,
          },
        ];
      });
    });
  }

  /**
   * One go at a set, marked here, stored once.
   *
   * Idempotent on (student, key): a replay returns the attempt already made,
   * marked as it was, with `replayed` set - whether the set has since been
   * withdrawn or not. The key reused for another set is a client bug, and is
   * refused rather than answered with somebody else's attempt.
   *
   * A set withdrawn after the phone fetched it still takes the attempt: the
   * child did the practice offline, and a queue cannot fix a withdrawal by
   * retrying. A set that was never offered to this child is not there.
   */
  async attempt(
    tenantId: string,
    userId: string,
    setId: string,
    body: RecordPracticeAttempt,
  ): Promise<PracticeAttemptRecord> {
    const prior = await this.findReplay(tenantId, body.studentId, body.idempotencyKey);
    if (prior) return this.replayOf(tenantId, prior, setId);

    const seen = new Set<string>();
    for (const r of body.responses) {
      if (seen.has(r.questionId)) {
        throw new BadRequestException(`Question ${r.questionId} is answered twice in one attempt.`);
      }
      seen.add(r.questionId);
    }

    let row: AttemptRow;
    try {
      row = await this.db.mutate(async (client, audit) => {
        const { rows: found } = await client.query<SetRow>(
          `${SET_SELECT}
             JOIN student s ON s.id = $2
            WHERE ps.id = $1
              AND (ps.section_id = s.section_id OR ps.student_id = s.id)`,
          [setId, body.studentId],
        );
        const set = found[0];
        if (!set) throw new NotFoundException('No such practice set for this pupil.');

        const items = (await this.items(client, [set.id])).get(set.id) ?? [];
        const byId = new Map(items.map((i) => [i.id, i]));
        const chosen = new Map(body.responses.map((r) => [r.questionId, r.choice ?? null]));
        for (const id of chosen.keys()) {
          if (!byId.has(id)) {
            throw new UnprocessableEntityException(`Question ${id} is not in this practice set.`);
          }
        }

        /*
         * What is marked: every question served now, and every question the
         * child answered even if the bank has retired it since they fetched
         * the set - they were asked it.
         */
        const responses: StoredResponse[] = [];
        for (const item of items) {
          const answeredIt = chosen.has(item.id) && chosen.get(item.id) !== null;
          if (item.review_state !== 'approved' && !answeredIt) continue;
          const form = practisable(item.question_type, item.options, item.answer_key);
          if (!form) continue;
          const choice = chosen.get(item.id) ?? null;
          if (choice !== null && choice >= form.options.length) {
            throw new UnprocessableEntityException(
              `Question ${item.id} has ${form.options.length} options; option ${choice} is not one of them.`,
            );
          }
          responses.push({ itemId: item.id, choice, answer: form.answer, correct: choice === form.answer });
        }
        if (!responses.length) {
          throw new UnprocessableEntityException('This practice set has no question left to mark.');
        }

        const correct = responses.filter((r) => r.correct).length;
        const answered = responses.filter((r) => r.choice !== null).length;
        // Opening a set and answering nothing is not practice, and must not
        // become a day practised (S3-API-32) or a 0 on the teacher's report.
        if (!answered) {
          throw new UnprocessableEntityException('An attempt answers at least one question.');
        }

        const { rows } = await client.query<AttemptRow>(
          `INSERT INTO practice_attempt
             (tenant_id, branch_id, student_id, set_id, responses, correct, answered, total,
              client_ts, recorded_by, idempotency_key)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (tenant_id, student_id, idempotency_key) DO NOTHING
           RETURNING ${ATTEMPT_COLUMNS}`,
          [
            set.branch_id,
            body.studentId,
            set.id,
            JSON.stringify(responses),
            correct,
            answered,
            responses.length,
            body.clientTs,
            userId,
            body.idempotencyKey,
          ],
        );
        // Another request with this key committed between our look and our
        // write. Its attempt is the attempt; this transaction writes nothing.
        if (!rows[0]) throw new ReplayRace();

        audit({
          action: 'practice.attempted',
          entityType: 'student',
          entityId: body.studentId,
          branchId: set.branch_id,
          summary: `Practice "${set.title}": ${correct} of ${responses.length} right`,
          after: {
            attemptId: rows[0].id,
            setId: set.id,
            correct,
            answered,
            total: responses.length,
            clientTs: body.clientTs,
          },
        });
        return rows[0];
      });
    } catch (error) {
      if (!(error instanceof ReplayRace)) throw error;
      const raced = await this.findReplay(tenantId, body.studentId, body.idempotencyKey);
      if (!raced) throw error;
      return this.replayOf(tenantId, raced, setId);
    }

    return this.withReview(tenantId, row, false);
  }

  /** A pupil's attempts at one set, newest first, each with its answers. */
  async attempts(tenantId: string, setId: string, studentId: string): Promise<PracticeAttemptRecord[]> {
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const set = await client.query('SELECT 1 FROM practice_set WHERE id = $1', [setId]);
      if (!set.rowCount) throw new NotFoundException('No such practice set.');
      const { rows: found } = await client.query<AttemptRow>(
        `SELECT ${ATTEMPT_COLUMNS} FROM practice_attempt
          WHERE set_id = $1 AND student_id = $2
          ORDER BY recorded_at DESC
          LIMIT 50`,
        [setId, studentId],
      );
      return found;
    });
    return this.reviews(tenantId, rows);
  }

  /**
   * What a guardian reads: how often, how well, which days, which sets. No
   * questions and no answers.
   */
  async summary(tenantId: string, studentId: string): Promise<PracticeSummary> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows: totals } = await client.query<{
        attempts: number;
        sets_attempted: number;
        right_this_week: number;
        right_last_week: number;
        last_at: Date | null;
      }>(
        `WITH local AS (
           SELECT a.*, (a.recorded_at AT TIME ZONE $2) AS at_local,
                  date_trunc('week', now() AT TIME ZONE $2) AS this_week
             FROM practice_attempt a WHERE a.student_id = $1
         )
         SELECT count(*)::int AS attempts,
                count(DISTINCT set_id)::int AS sets_attempted,
                coalesce(sum(correct) FILTER (WHERE at_local >= this_week), 0)::int AS right_this_week,
                coalesce(sum(correct) FILTER (WHERE at_local >= this_week - interval '7 days'
                                                AND at_local < this_week), 0)::int AS right_last_week,
                max(recorded_at) AS last_at
           FROM local`,
        [studentId, SCHOOL_TIMEZONE],
      );
      const { rows: days } = await client.query<{ day: string }>(
        `SELECT DISTINCT to_char((recorded_at AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day
           FROM practice_attempt
          WHERE student_id = $1
            AND (recorded_at AT TIME ZONE $2)::date > (now() AT TIME ZONE $2)::date - 28
          ORDER BY day`,
        [studentId, SCHOOL_TIMEZONE],
      );
      const { rows: sets } = await client.query<{
        set_id: string;
        title: string;
        subject_name: string;
        source: 'teacher' | 'suggested';
        attempts: number;
        correct: number;
        total: number;
        last_at: Date;
      }>(
        `WITH per AS (
           SELECT DISTINCT ON (a.set_id) a.set_id, a.correct, a.total,
                  count(*) OVER (PARTITION BY a.set_id)::int AS attempts,
                  max(a.recorded_at) OVER (PARTITION BY a.set_id) AS last_at
             FROM practice_attempt a
            WHERE a.student_id = $1
            ORDER BY a.set_id, a.correct::numeric / a.total DESC, a.correct DESC, a.recorded_at
         )
         SELECT per.*, ps.title, ps.source, sub.name AS subject_name
           FROM per
           JOIN practice_set ps ON ps.id = per.set_id
           JOIN subject sub ON sub.id = ps.subject_id
          ORDER BY per.last_at DESC
          LIMIT ${MAX_SETS}`,
        [studentId],
      );
      const t = totals[0]!;
      return {
        studentId,
        attempts: t.attempts,
        setsAttempted: t.sets_attempted,
        rightThisWeek: t.right_this_week,
        rightLastWeek: t.right_last_week,
        lastPractisedAt: t.last_at?.toISOString() ?? null,
        days: days.map((d) => d.day),
        sets: sets.map((s) => ({
          setId: s.set_id,
          title: s.title,
          subjectName: s.subject_name,
          source: s.source,
          attempts: s.attempts,
          best: { correct: s.correct, total: s.total },
          lastAttemptAt: s.last_at.toISOString(),
        })),
      };
    });
  }

  /**
   * A teacher's view of one section: its sets, its pupils' accepted
   * suggestions, and each pupil's practice. Reached by the caller's grants as
   * a section - a whole school, its campus, or a section of their own - so a
   * guardian, whose grant reaches their child and not the room, finds nothing.
   */
  async section(tenantId: string, userId: string, sectionId: string): Promise<PracticeSectionReport> {
    const scope = await this.scope.studentScope(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const { rows: found } = await client.query<{ id: string; branch_id: string; name: string }>(
        'SELECT id, branch_id, name FROM section WHERE id = $1',
        [sectionId],
      );
      const section = found[0];
      if (!section || !sectionWithin(scope, section)) throw new NotFoundException('No such section.');

      const { rows: sets } = await client.query<
        SetRow & { student_name: string | null; question_count: number; pupils_attempted: number; attempts: number }
      >(
        `${SET_SELECT_FIELDS}, st.full_name AS student_name,
                (SELECT count(*)::int FROM practice_set_item i WHERE i.set_id = ps.id) AS question_count,
                (SELECT count(DISTINCT a.student_id)::int FROM practice_attempt a
                   JOIN student p ON p.id = a.student_id AND p.section_id = $1
                  WHERE a.set_id = ps.id) AS pupils_attempted,
                (SELECT count(*)::int FROM practice_attempt a
                   JOIN student p ON p.id = a.student_id AND p.section_id = $1
                  WHERE a.set_id = ps.id) AS attempts
           FROM practice_set ps
           JOIN subject sub ON sub.id = ps.subject_id
           LEFT JOIN student st ON st.id = ps.student_id
          WHERE ps.section_id = $1 OR st.section_id = $1
          ORDER BY ps.created_at DESC
          LIMIT ${MAX_SETS}`,
        [sectionId],
      );

      const { rows: pupils } = await client.query<{
        id: string;
        full_name: string;
        attempts: number;
        sets_attempted: number;
        right_this_week: number;
        last_at: Date | null;
      }>(
        `SELECT s.id, s.full_name,
                count(a.id)::int AS attempts,
                count(DISTINCT a.set_id)::int AS sets_attempted,
                coalesce(sum(a.correct) FILTER (
                  WHERE (a.recorded_at AT TIME ZONE $2) >= date_trunc('week', now() AT TIME ZONE $2)
                ), 0)::int AS right_this_week,
                max(a.recorded_at) AS last_at
           FROM student s
           LEFT JOIN practice_attempt a ON a.student_id = s.id
          WHERE s.section_id = $1
          GROUP BY s.id, s.full_name
          ORDER BY s.full_name`,
        [sectionId, SCHOOL_TIMEZONE],
      );

      return {
        sectionId: section.id,
        sectionName: section.name,
        sets: sets.map((s) => ({
          id: s.id,
          title: s.title,
          subjectName: s.subject_name,
          topic: s.topic,
          source: s.source,
          studentId: s.student_id,
          studentName: s.student_name,
          status: s.status,
          questionCount: s.question_count,
          setByName: s.created_by_label,
          createdAt: s.created_at.toISOString(),
          pupilsAttempted: s.pupils_attempted,
          attempts: s.attempts,
        })),
        pupils: pupils.map((p) => ({
          studentId: p.id,
          studentName: p.full_name,
          attempts: p.attempts,
          setsAttempted: p.sets_attempted,
          rightThisWeek: p.right_this_week,
          lastPractisedAt: p.last_at?.toISOString() ?? null,
        })),
      };
    });
  }

  // ============================================================== the staff

  /** A teacher's set for a section they reach, from approved bank questions. */
  async create(tenantId: string, userId: string, body: CreatePracticeSet): Promise<PracticeSetCreated> {
    await this.mayReadTheBank(tenantId, userId);
    const scope = await this.scope.studentScope(tenantId, userId);

    return this.db.mutate(async (client, audit) => {
      const { rows: found } = await client.query<{ id: string; branch_id: string; name: string }>(
        'SELECT id, branch_id, name FROM section WHERE id = $1',
        [body.sectionId],
      );
      const section = found[0];
      if (!section || !sectionWithin(scope, section)) throw new NotFoundException('No such section.');

      await this.subjectOfCampus(client, body.subjectId, section.branch_id);
      await this.checkItems(client, body.itemIds, body.subjectId, section.branch_id);

      const label = actorLabel();
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO practice_set
           (tenant_id, branch_id, section_id, subject_id, title, topic, source, reason,
            created_by, created_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, 'teacher', $6, $7, $8)
         RETURNING id`,
        [
          section.branch_id,
          section.id,
          body.subjectId,
          body.title.trim(),
          body.topic?.trim() || null,
          body.reason?.trim() || null,
          userId,
          label,
        ],
      );
      const setId = rows[0]!.id;
      await this.insertItems(client, setId, section.branch_id, body.itemIds);

      audit({
        action: 'practice_set.created',
        entityType: 'practice_set',
        entityId: setId,
        branchId: section.branch_id,
        summary: `Practice set "${body.title.trim()}" for section ${section.name}, ${body.itemIds.length} questions`,
        after: {
          source: 'teacher',
          sectionId: section.id,
          subjectId: body.subjectId,
          itemIds: body.itemIds,
        },
      });

      return {
        id: setId,
        source: 'teacher',
        title: body.title.trim(),
        questionCount: body.itemIds.length,
        status: 'live',
        aiProposalId: null,
      };
    });
  }

  /**
   * Take a set off the pupils' tab. Its attempts stay, and so does the set:
   * a child's record of having practised is not withdrawn with it.
   */
  async withdraw(
    tenantId: string,
    userId: string,
    setId: string,
    body: WithdrawPracticeSet,
  ): Promise<PracticeSetCreated> {
    const scope = await this.scope.studentScope(tenantId, userId);
    return this.db.mutate(async (client, audit) => {
      const { rows: found } = await client.query<{
        id: string;
        branch_id: string;
        title: string;
        source: 'teacher' | 'suggested';
        status: 'live' | 'withdrawn';
        section_id: string | null;
        student_id: string | null;
        ai_proposal_id: string | null;
        section_branch: string | null;
        student_section: string | null;
        student_branch: string | null;
        questions: number;
      }>(
        `SELECT ps.id, ps.branch_id, ps.title, ps.source, ps.status, ps.section_id, ps.student_id,
                ps.ai_proposal_id, sec.branch_id AS section_branch,
                st.section_id AS student_section, st.branch_id AS student_branch,
                (SELECT count(*)::int FROM practice_set_item i WHERE i.set_id = ps.id) AS questions
           FROM practice_set ps
           LEFT JOIN section sec ON sec.id = ps.section_id
           LEFT JOIN student st ON st.id = ps.student_id
          WHERE ps.id = $1
          FOR UPDATE OF ps`,
        [setId],
      );
      const set = found[0];
      const reached =
        set &&
        (set.section_id
          ? sectionWithin(scope, { id: set.section_id, branch_id: set.section_branch! })
          : await this.scope.canReachStudent(tenantId, userId, set.student_id!));
      if (!set || !reached) throw new NotFoundException('No such practice set.');
      if (set.status === 'withdrawn') throw new ConflictException('That practice set is already withdrawn.');

      await client.query(
        `UPDATE practice_set
            SET status = 'withdrawn', withdrawn_at = now(), withdrawn_by = $2,
                withdrawn_by_label = $3, withdrawn_reason = $4
          WHERE id = $1`,
        [setId, userId, actorLabel(), body.reason.trim()],
      );
      audit({
        action: 'practice_set.withdrawn',
        entityType: 'practice_set',
        entityId: setId,
        branchId: set.branch_id,
        summary: `Practice set "${set.title}" withdrawn`,
        reason: body.reason.trim(),
        before: { status: 'live' },
        after: { status: 'withdrawn' },
      });
      return {
        id: set.id,
        source: set.source,
        title: set.title,
        questionCount: set.questions,
        status: 'withdrawn',
        aiProposalId: set.ai_proposal_id,
      };
    });
  }

  /**
   * A model's practice suggestions about pupils the caller reaches, with each
   * question resolved from the bank - prompt, options and the right answer -
   * because the person deciding has to read what the child would be asked.
   */
  async suggestions(
    tenantId: string,
    userId: string,
    query: PracticeSuggestionQuery,
  ): Promise<PracticeSuggestion[]> {
    await this.mayReadTheBank(tenantId, userId);
    return this.listSuggestions(tenantId, userId, query);
  }

  private async listSuggestions(
    tenantId: string,
    userId: string,
    query: PracticeSuggestionQuery & { id?: string },
  ): Promise<PracticeSuggestion[]> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    return this.db.withTenant(tenantId, async (client) => {
      const params: unknown[] = [...filter.params];
      const p = (value: unknown) => {
        params.push(value);
        return `$${params.length}`;
      };
      const where = query.id
        ? `pr.id = ${p(query.id)}`
        : `pr.status = ${p(query.status ?? 'proposed')}` +
          (query.sectionId ? ` AND s.section_id = ${p(query.sectionId)}` : '');
      const limit = p(query.limit ?? 50);
      const offset = p(query.offset ?? 0);

      const { rows } = await client.query<ProposalRow & { student_branch: string }>(
        `SELECT pr.id, pr.status, pr.payload, pr.evidence, pr.confidence, pr.model, pr.created_at,
                s.id AS student_id, s.full_name AS student_name, s.branch_id AS student_branch,
                sec.name AS section_name, ps.id AS set_id
           FROM ai_proposal pr
           JOIN student s ON s.id = pr.entity_id
           LEFT JOIN section sec ON sec.id = s.section_id
           LEFT JOIN practice_set ps ON ps.ai_proposal_id = pr.id
          WHERE pr.kind = 'practice'
            AND pr.entity_type = 'student'
            AND ${where}
            AND ${filter.sql}
          ORDER BY pr.created_at, pr.id
          LIMIT ${limit} OFFSET ${offset}`,
        params,
      );

      const payloads = rows.map((r) => readPayload(r.payload));
      const allItems = [...new Set(payloads.flatMap((pl) => (pl.ok ? pl.value.itemIds : [])))];
      const subjects = [...new Set(payloads.flatMap((pl) => (pl.ok ? [pl.value.subjectId] : [])))];

      const { rows: bank } = await client.query<BankRow>(
        `SELECT id, subject_id, branch_id, prompt, options, answer_key, solution, review_state, question_type
           FROM question_bank_item WHERE id = ANY($1::uuid[])`,
        [allItems],
      );
      const byId = new Map(bank.map((b) => [b.id, b]));
      const { rows: subjectRows } = await client.query<{ id: string; name: string }>(
        'SELECT id, name FROM subject WHERE id = ANY($1::uuid[])',
        [subjects],
      );
      const subjectName = new Map(subjectRows.map((s) => [s.id, s.name]));

      return rows.map((row, i): PracticeSuggestion => {
        const payload = payloads[i]!;
        const items: PracticeSuggestionItem[] = payload.ok
          ? payload.value.itemIds.map((id) =>
              suggestionItem(id, byId.get(id), payload.value.subjectId, row.student_branch),
            )
          : [];
        const problem = !payload.ok
          ? payload.problem
          : !subjectName.has(payload.value.subjectId)
            ? 'The subject it names is not one of this school’s.'
            : items.some((it) => it.problem)
              ? 'One or more of its questions cannot be practised.'
              : null;
        return {
          id: row.id,
          status: row.status,
          studentId: row.student_id,
          studentName: row.student_name,
          sectionName: row.section_name,
          title: payload.ok ? payload.value.title : null,
          subjectId: payload.ok ? payload.value.subjectId : null,
          subjectName: payload.ok ? (subjectName.get(payload.value.subjectId) ?? null) : null,
          topic: payload.ok ? payload.value.topic : null,
          reason: payload.ok ? payload.value.reason : null,
          items,
          evidence: evidenceOf(row.evidence),
          confidence: row.confidence === null ? null : Number(row.confidence),
          model: row.model,
          createdAt: row.created_at.toISOString(),
          problem,
          setId: row.set_id,
          confirmRequired: true,
        };
      });
    });
  }

  /**
   * A teacher accepts a model's suggestion, and only then does a pupil see it.
   *
   * One transaction: the decision on the proposal (who, when, optionally why),
   * the set it becomes, its questions, and an audit row for each of the two.
   * The proposal is checked against the domain again here - the AI service
   * validated its shape, and this is where the bank says whether the
   * questions are still approved. A suggestion that cannot be practised is
   * refused, not trimmed: what a model proposed is accepted as it stands or
   * not at all (0055), and a teacher who wants different questions writes a
   * set of their own.
   */
  async accept(
    tenantId: string,
    userId: string,
    proposalId: string,
    body: AcceptPracticeSuggestion,
  ): Promise<PracticeSetCreated> {
    await this.mayReadTheBank(tenantId, userId);
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    return this.db.mutate(async (client, audit) => {
      const proposal = await this.lockProposal(client, proposalId, filter);
      const payload = readPayload(proposal.payload);
      if (!payload.ok) throw new UnprocessableEntityException(`${payload.problem} Reject it instead.`);
      const plan = payload.value;

      await this.subjectOfCampus(client, plan.subjectId, proposal.student_branch);
      await this.checkItems(client, plan.itemIds, plan.subjectId, proposal.student_branch);

      const label = actorLabel();
      const note = body.note?.trim() || null;
      await client.query(
        `UPDATE ai_proposal
            SET status = 'accepted', confirmed_by = $2, confirmed_by_label = $3,
                confirmed_at = now(), decision_reason = $4
          WHERE id = $1`,
        [proposalId, userId, label, note],
      );

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO practice_set
           (tenant_id, branch_id, student_id, subject_id, title, topic, source, reason,
            ai_proposal_id, created_by, created_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, 'suggested', $6, $7, $8, $9)
         RETURNING id`,
        [
          proposal.student_branch,
          proposal.student_id,
          plan.subjectId,
          plan.title,
          plan.topic,
          plan.reason,
          proposalId,
          userId,
          label,
        ],
      );
      const setId = rows[0]!.id;
      await this.insertItems(client, setId, proposal.student_branch, plan.itemIds);

      audit({
        action: 'ai_proposal.accepted',
        entityType: 'ai_proposal',
        entityId: proposalId,
        branchId: proposal.branch_id ?? proposal.student_branch,
        summary: `Practice suggestion for ${proposal.student_name} accepted`,
        ...(note ? { reason: note } : {}),
        before: { status: 'proposed' },
        after: { status: 'accepted', setId, model: proposal.model },
      });
      audit({
        action: 'practice_set.created',
        entityType: 'practice_set',
        entityId: setId,
        branchId: proposal.student_branch,
        summary: `Practice set "${plan.title}" for ${proposal.student_name}, from an accepted suggestion`,
        after: {
          source: 'suggested',
          aiProposalId: proposalId,
          studentId: proposal.student_id,
          subjectId: plan.subjectId,
          itemIds: plan.itemIds,
        },
      });

      return {
        id: setId,
        source: 'suggested',
        title: plan.title,
        questionCount: plan.itemIds.length,
        status: 'live',
        aiProposalId: proposalId,
      };
    });
  }

  /** A teacher turns a suggestion down, saying why. Nothing reaches the pupil. */
  async reject(
    tenantId: string,
    userId: string,
    proposalId: string,
    body: RejectPracticeSuggestion,
  ): Promise<PracticeSuggestion> {
    await this.mayReadTheBank(tenantId, userId);
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    await this.db.mutate(async (client, audit) => {
      const proposal = await this.lockProposal(client, proposalId, filter);
      await client.query(
        `UPDATE ai_proposal
            SET status = 'rejected', rejected_by = $2, rejected_by_label = $3,
                rejected_at = now(), decision_reason = $4
          WHERE id = $1`,
        [proposalId, userId, actorLabel(), body.reason.trim()],
      );
      audit({
        action: 'ai_proposal.rejected',
        entityType: 'ai_proposal',
        entityId: proposalId,
        branchId: proposal.branch_id ?? proposal.student_branch,
        summary: `Practice suggestion for ${proposal.student_name} rejected`,
        reason: body.reason.trim(),
        before: { status: 'proposed' },
        after: { status: 'rejected', model: proposal.model },
      });
    });

    const [decided] = await this.listSuggestions(tenantId, userId, { id: proposalId });
    return decided!;
  }

  // ================================================================ helpers

  private async mayReadTheBank(tenantId: string, userId: string): Promise<void> {
    const allowed = await this.permissions.isAllowed({
      tenantId,
      userId,
      module: 'exams_grading',
      level: 'R',
    });
    if (!allowed) {
      throw new ForbiddenException(
        'Practice is written from the question bank, which holds answer keys: it needs read ' +
          'access to exams and grading as well.',
      );
    }
  }

  /**
   * The proposal, locked, if it is a practice suggestion about a pupil the
   * caller reaches and still undecided. Out of reach reads like not there.
   */
  private async lockProposal(
    client: PoolClient,
    proposalId: string,
    filter: { sql: string; params: unknown[] },
  ): Promise<ProposalRow & { student_branch: string; branch_id: string | null }> {
    const params = [...filter.params, proposalId];
    const { rows } = await client.query<ProposalRow & { student_branch: string; branch_id: string | null }>(
      `SELECT pr.id, pr.status, pr.payload, pr.evidence, pr.confidence, pr.model, pr.created_at,
              pr.branch_id, s.id AS student_id, s.full_name AS student_name,
              s.branch_id AS student_branch, NULL::text AS section_name, NULL::uuid AS set_id
         FROM ai_proposal pr
         JOIN student s ON s.id = pr.entity_id
        WHERE pr.id = $${params.length}
          AND pr.kind = 'practice'
          AND pr.entity_type = 'student'
          AND ${filter.sql}
        FOR UPDATE OF pr`,
      params,
    );
    const proposal = rows[0];
    if (!proposal) throw new NotFoundException('No such practice suggestion.');
    if (proposal.status !== 'proposed') {
      throw new ConflictException(
        `That suggestion is already ${proposal.status}. A decision is final; ask the model again ` +
          'for a new one.',
      );
    }
    return proposal;
  }

  private async subjectOfCampus(client: PoolClient, subjectId: string, branchId: string): Promise<void> {
    const { rows } = await client.query<{ branch_id: string }>(
      'SELECT branch_id FROM subject WHERE id = $1',
      [subjectId],
    );
    if (!rows[0]) throw new UnprocessableEntityException('No such subject at this school.');
    if (rows[0].branch_id !== branchId) {
      throw new UnprocessableEntityException('That subject is taught on another campus.');
    }
  }

  /**
   * Every question practisable, for this subject, from a bank this campus may
   * use. Said question by question, because the teacher fixes them one by one.
   */
  private async checkItems(
    client: PoolClient,
    itemIds: readonly string[],
    subjectId: string,
    branchId: string,
  ): Promise<void> {
    if (!itemIds.length || itemIds.length > MAX_ITEMS) {
      throw new UnprocessableEntityException(`A practice set has 1 to ${MAX_ITEMS} questions.`);
    }
    if (new Set(itemIds).size !== itemIds.length) {
      throw new UnprocessableEntityException('A question appears twice in the set.');
    }
    const { rows } = await client.query<BankRow>(
      `SELECT id, subject_id, branch_id, prompt, options, answer_key, solution, review_state, question_type
         FROM question_bank_item WHERE id = ANY($1::uuid[])`,
      [itemIds],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    const problems = itemIds.flatMap((id) => {
      const item = byId.get(id);
      const problem = itemProblem(item, subjectId, branchId);
      return problem ? [`${id}: ${problem}`] : [];
    });
    if (problems.length) {
      throw new UnprocessableEntityException(
        `These questions cannot be practised. ${problems.slice(0, 10).join(' ')}`,
      );
    }
  }

  private async insertItems(
    client: PoolClient,
    setId: string,
    branchId: string,
    itemIds: readonly string[],
  ): Promise<void> {
    await client.query(
      `INSERT INTO practice_set_item (tenant_id, branch_id, set_id, position, bank_item_id)
       SELECT app_current_tenant_id(), $1, $2, t.position, t.item
         FROM unnest($3::uuid[]) WITH ORDINALITY AS t(item, position)`,
      [branchId, setId, itemIds],
    );
  }

  private async items(client: PoolClient, setIds: readonly string[]): Promise<Map<string, ItemRow[]>> {
    const { rows } = await client.query<ItemRow>(
      `SELECT i.set_id, i.position, q.id, q.prompt, q.options, q.answer_key, q.solution,
              q.review_state, q.question_type
         FROM practice_set_item i
         JOIN question_bank_item q ON q.id = i.bank_item_id
        WHERE i.set_id = ANY($1::uuid[])
        ORDER BY i.set_id, i.position`,
      [setIds],
    );
    const bySet = new Map<string, ItemRow[]>();
    for (const row of rows) {
      const list = bySet.get(row.set_id) ?? [];
      list.push(row);
      bySet.set(row.set_id, list);
    }
    return bySet;
  }

  private async findReplay(tenantId: string, studentId: string, key: string): Promise<AttemptRow | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<AttemptRow>(
        `SELECT ${ATTEMPT_COLUMNS} FROM practice_attempt
          WHERE student_id = $1 AND idempotency_key = $2`,
        [studentId, key],
      );
      return rows[0] ?? null;
    });
  }

  private async replayOf(tenantId: string, prior: AttemptRow, setId: string): Promise<PracticeAttemptRecord> {
    if (prior.set_id !== setId) {
      throw new ConflictException(
        'That idempotency key was already used for an attempt at another practice set. A key ' +
          'names one attempt; mint a new one for a new attempt.',
      );
    }
    return this.withReview(tenantId, prior, true);
  }

  private async withReview(tenantId: string, row: AttemptRow, replayed: boolean): Promise<PracticeAttemptRecord> {
    const [record] = await this.reviews(tenantId, [row]);
    return { ...record!, replayed };
  }

  /** Attempts with their questions as the bank has them, and the answers as marked. */
  private async reviews(tenantId: string, rows: readonly AttemptRow[]): Promise<PracticeAttemptRecord[]> {
    if (!rows.length) return [];
    const ids = [...new Set(rows.flatMap((r) => r.responses.map((x) => x.itemId)))];
    const bank = await this.db.withTenant(tenantId, async (client) => {
      const { rows: found } = await client.query<BankRow>(
        `SELECT id, subject_id, branch_id, prompt, options, answer_key, solution, review_state, question_type
           FROM question_bank_item WHERE id = ANY($1::uuid[])`,
        [ids],
      );
      return new Map(found.map((b) => [b.id, b]));
    });

    return rows.map((row) => ({
      id: row.id,
      setId: row.set_id,
      studentId: row.student_id,
      correct: row.correct,
      answered: row.answered,
      total: row.total,
      clientTs: row.client_ts.toISOString(),
      recordedAt: row.recorded_at.toISOString(),
      replayed: false,
      review: row.responses.map((r): PracticeReviewItem => {
        const item = bank.get(r.itemId);
        const form = item ? practisable(item.question_type, item.options, item.answer_key) : null;
        return {
          questionId: r.itemId,
          prompt: item?.prompt ?? '',
          options: form?.options ?? [],
          choice: r.choice,
          answer: r.answer,
          correct: r.correct,
          explanation: item?.solution ?? null,
        };
      }),
    }));
  }
}

// ------------------------------------------------------------------ pieces

const SET_SELECT_FIELDS = `
  SELECT ps.id, ps.branch_id, ps.section_id, ps.student_id, ps.subject_id, sub.name AS subject_name,
         ps.title, ps.topic, ps.source, ps.reason, ps.status, ps.created_by_label, ps.created_at`;

const SET_SELECT = `${SET_SELECT_FIELDS}
    FROM practice_set ps
    JOIN subject sub ON sub.id = ps.subject_id`;

const ATTEMPT_COLUMNS =
  'id, set_id, student_id, responses, correct, answered, total, client_ts, recorded_at';

interface BankRow {
  id: string;
  subject_id: string;
  branch_id: string | null;
  prompt: string;
  options: unknown;
  answer_key: string;
  solution: string | null;
  review_state: string;
  question_type: string;
}

interface ProposalRow {
  id: string;
  status: string;
  payload: unknown;
  evidence: unknown;
  confidence: string | null;
  model: string;
  created_at: Date;
  student_id: string;
  student_name: string;
  section_name: string | null;
  set_id: string | null;
}

/** Whether a section is within somebody's student reach, as a place. */
export function sectionWithin(scope: StudentScope, section: { id: string; branch_id: string }): boolean {
  return (
    scope.everyone || scope.branchIds.includes(section.branch_id) || scope.sectionIds.includes(section.id)
  );
}

function actorLabel(): string {
  const context = currentContext();
  const label = context?.actorLabel ?? context?.userId;
  if (!label) throw new ForbiddenException('Not permitted.');
  return label;
}

function itemProblem(item: BankRow | undefined, subjectId: string, branchId: string): string | null {
  if (!item) return 'not in this school’s bank.';
  if (item.review_state !== 'approved') return `${item.review_state}, not approved.`;
  if (item.question_type !== 'mcq') return 'not multiple choice.';
  if (item.subject_id !== subjectId) return 'for another subject.';
  if (item.branch_id !== null && item.branch_id !== branchId) return 'from another campus’s bank.';
  if (!practisable(item.question_type, item.options, item.answer_key)) {
    return 'its answer key does not name exactly one of its options.';
  }
  return null;
}

function suggestionItem(
  id: string,
  item: BankRow | undefined,
  subjectId: string,
  branchId: string,
): PracticeSuggestionItem {
  const form = item ? practisable(item.question_type, item.options, item.answer_key) : null;
  return {
    bankItemId: id,
    prompt: item?.prompt ?? null,
    options: form?.options ?? null,
    answer: form?.answer ?? null,
    explanation: item?.solution ?? null,
    problem: itemProblem(item, subjectId, branchId),
  };
}

function evidenceOf(raw: unknown): PracticeEvidence[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((e): PracticeEvidence[] => {
    if (!e || typeof e !== 'object') return [];
    const r = e as Record<string, unknown>;
    if (typeof r.signal !== 'string' || typeof r.detail !== 'string') return [];
    return [{ signal: r.signal, detail: r.detail, weight: typeof r.weight === 'number' ? r.weight : null }];
  });
}

type Parsed = { ok: true; value: SuggestionPayload } | { ok: false; problem: string };

/**
 * A 'practice' proposal's payload, as 0074 describes it. The AI service is
 * trusted to file proposals, not to file well-formed ones: anything that does
 * not read as a set of bank questions is shown with its problem and cannot be
 * accepted.
 */
function readPayload(raw: unknown): Parsed {
  if (!raw || typeof raw !== 'object') return { ok: false, problem: 'The suggestion has no content.' };
  const r = raw as Record<string, unknown>;
  const text = (value: unknown, max: number): string | null =>
    typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null;

  const title = text(r.title, 200);
  if (!title) return { ok: false, problem: 'The suggestion has no usable title.' };
  if (typeof r.subjectId !== 'string' || !UUID.test(r.subjectId)) {
    return { ok: false, problem: 'The suggestion names no subject.' };
  }
  const itemIds = r.itemIds;
  if (
    !Array.isArray(itemIds) ||
    !itemIds.length ||
    itemIds.length > MAX_ITEMS ||
    !itemIds.every((id) => typeof id === 'string' && UUID.test(id)) ||
    new Set(itemIds).size !== itemIds.length
  ) {
    return { ok: false, problem: `The suggestion does not list 1 to ${MAX_ITEMS} distinct bank questions.` };
  }
  return {
    ok: true,
    value: {
      title,
      subjectId: r.subjectId,
      topic: text(r.topic, 200),
      reason: text(r.reason, 500),
      itemIds: itemIds as string[],
    },
  };
}
