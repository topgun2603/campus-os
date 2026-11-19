import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { paperReach, reachesPaper, reachesSection } from './exam-reach';
import { actorLabel, loadPaper, NOT_PERMITTED_EXAM, translated } from './paper-context';
import type { PaperRow } from './paper-context';
import type { AuditRecorder } from '../database/audit';
import type {
  ChildDateSheet,
  EnterMarks,
  ExamResult,
  MarkEntry,
  MarkRow,
  MarkSheet,
  MyMarkingPaper,
  Reason,
  SignOffMarks,
} from './exams.dto';
import { gradeOf, loadScale, NO_GRADE, percentageOf, scaleInForce } from './grading';
import type { Band, ScaleRef } from './grading';

const NOT_PERMITTED_STUDENT = 'Not permitted for this student.';

/** A batch refused because one of its children is not the caller's to mark. */
class OutOfReach extends Error {}

/**
 * Marks, and the gate between entering them and anybody seeing them.
 *
 *   entering -> submitted -> signed_off -> published
 *
 * A teacher enters and submits. The HOD for the subject signs off - or
 * returns the sheet with a reason - and publishes. Nothing short of
 * published is visible to a parent. After sign-off the marks are locked, by
 * trigger (0038) as well as here; changing one is a reopen, which needs the
 * HOD, a reason, and a fresh sign-off, and takes the results off the
 * parents' screens until then.
 *
 * Since ADR-0034 (owner, 2026-11-15: "There is not need of HOD signs off";
 * "Teacher publishes") the console's way is shorter: the teacher who teaches
 * every section sitting the paper releases the sheet to families in one step
 * (`release`), once every child has a mark or is marked absent, and recalls
 * it with a reason for a fix (`recall`). The sheet still passes submitted and
 * signed off inside that transaction, so 0038's guard and every reader of
 * those statuses are unchanged; each stamp names the teacher. The HOD route
 * above stays for the Studio and older clients.
 *
 * Every one of those moves is an audit_event with who and why, in the
 * transaction that makes it. A mark that changed gets its own event against
 * the child, with the number before and after, because that is the row a
 * parent's complaint is about.
 */
@Injectable()
export class MarksService {
  private readonly logger = new Logger(MarksService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /**
   * The mark sheet as the caller may see it.
   *
   * Whoever sets or signs the paper sees the class; a teacher who teaches it
   * to some sections sees those; a class teacher sees their own section's
   * marks in every subject. A parent sees none of this - they read published
   * results, below - even though they hold exams_grading at R.
   */
  async sheet(tenantId: string, userId: string, paperId: string): Promise<MarkSheet> {
    const scope = await this.scope.studentScope(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const paper = await loadPaper(client, paperId);
      const reach = await paperReach(client, userId, paper);
      const whole =
        reach.whole || reach.department || scope.everyone || scope.branchIds.includes(paper.branchId);
      const sections = [...new Set([...reach.sectionIds, ...scope.sectionIds])];
      if (!whole && sections.length === 0) throw new ForbiddenException(NOT_PERMITTED_EXAM);
      return this.readSheet(client, paper, reach, whole ? null : sections);
    });
  }

  /**
   * The papers the caller enters marks on (S4-MOB-40): every signed-off paper
   * of the newest year in a subject the timetable has them teach to a section
   * of the paper's class, with how far their own sections have got. The same
   * reach as paperReach's timetable rule, so a paper listed here is one whose
   * sheet shows them writable rows while it is being entered. Open sheets come
   * first, then the most recent sitting.
   */
  async myMarking(tenantId: string, userId: string): Promise<MyMarkingPaper[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        paper_id: string;
        exam_id: string;
        exam_name: string;
        academic_year: string;
        class_id: string;
        class_name: string;
        subject_id: string;
        subject_name: string;
        total_marks: number;
        sits_on: string | null;
        starts_at: string | null;
        duration_minutes: number;
        sheet_status: string;
        sections: { sectionId: string; name: string }[];
        children: string;
        entered: string;
      }>(
        `WITH mine AS (
           SELECT DISTINCT sec.class_id, t.subject_id, t.section_id, sec.name AS section_name
             FROM timetable_entry t
             JOIN staff st ON st.id = t.teacher_staff_id
             JOIN section sec ON sec.id = t.section_id
            WHERE st.user_id = $1 AND t.subject_id IS NOT NULL
         ),
         papers AS (
           SELECT p.id AS paper_id, e.id AS exam_id, e.name AS exam_name, e.academic_year,
                  c.id AS class_id, c.name AS class_name, c.ordinal AS class_ordinal,
                  sub.id AS subject_id, sub.name AS subject_name, p.total_marks,
                  to_char(p.sits_on, 'YYYY-MM-DD') AS sits_on,
                  to_char(p.starts_at, 'HH24:MI') AS starts_at, p.duration_minutes,
                  coalesce(ms.status, 'entering') AS sheet_status,
                  array_agg(DISTINCT m.section_id) AS section_ids,
                  jsonb_agg(DISTINCT jsonb_build_object('sectionId', m.section_id, 'name', m.section_name)) AS sections
             FROM exam_paper p
             JOIN exam e ON e.id = p.exam_id
             JOIN class c ON c.id = e.class_id
             JOIN subject sub ON sub.id = p.subject_id
             JOIN mine m ON m.class_id = e.class_id AND m.subject_id = p.subject_id
             LEFT JOIN exam_mark_sheet ms ON ms.paper_id = p.id
            WHERE p.status = 'signed_off'
            GROUP BY p.id, e.id, c.id, sub.id, ms.status
         )
         SELECT pa.*,
                (SELECT count(*) FROM student s
                  WHERE s.section_id = ANY(pa.section_ids) AND s.status = 'enrolled'
                    AND ${sitsFor('s', 'pa.subject_id')}) AS children,
                (SELECT count(*) FROM student s JOIN exam_mark mk ON mk.student_id = s.id AND mk.paper_id = pa.paper_id
                  WHERE s.section_id = ANY(pa.section_ids) AND s.status = 'enrolled'
                    AND ${sitsFor('s', 'pa.subject_id')}) AS entered
           FROM papers pa
          WHERE pa.academic_year = (SELECT max(academic_year) FROM papers)
          ORDER BY (pa.sheet_status = 'entering') DESC, pa.sits_on DESC NULLS LAST,
                   pa.class_ordinal, pa.subject_name`,
        [userId],
      );
      return rows.map((r) => ({
        paperId: r.paper_id,
        examId: r.exam_id,
        examName: r.exam_name,
        academicYear: r.academic_year,
        classId: r.class_id,
        className: r.class_name,
        subjectId: r.subject_id,
        subjectName: r.subject_name,
        totalMarks: Number(r.total_marks),
        sitsOn: r.sits_on,
        startsAt: r.starts_at,
        durationMinutes: Number(r.duration_minutes),
        sheetStatus: r.sheet_status,
        open: r.sheet_status === 'entering',
        sections: [...r.sections].sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true })),
        children: Number(r.children),
        entered: Number(r.entered),
      }));
    });
  }

  /**
   * Enter or correct marks, all or nothing.
   *
   * Every child is asked about before anything is written: they must exist
   * here, be one the caller teaches this subject to (or reaches whole), and
   * sit in the exam's class. One that fails refuses the batch - a sheet half
   * saved by a refusal is a sheet the teacher cannot trust - and an attempt to
   * mark somebody else's child is recorded after the rollback.
   */
  async enter(userId: string, paperId: string, body: EnterMarks): Promise<MarkSheet> {
    const ids = body.entries.map((e) => e.studentId);
    let paperForRefusal: PaperRow | undefined;
    try {
      return await translated(() =>
        this.db.mutate((client, audit) =>
          this.enterWithin(client, audit, userId, paperId, body.entries, {
            onPaper: (paper) => {
              paperForRefusal = paper;
            },
          }),
        ),
      );
    } catch (error) {
      if (!(error instanceof OutOfReach)) throw error;
      await this.recordRefusal(paperForRefusal, ids.length);
      throw new ForbiddenException(NOT_PERMITTED_STUDENT);
    }
  }

  /**
   * One child's mark from a confirmed answer-sheet read (S4-AI-02), on the
   * confirm route's transaction.
   *
   * The same path a typed mark takes - the paper sealed, the sheet being
   * entered, the range, the child in reach and in the class, the audit -
   * with the mark pointing back at the proposal it came from, which 0105
   * refuses unless that proposal is already accepted. Returns the mark's id.
   */
  async enterFromProposal(
    client: PoolClient,
    audit: AuditRecorder,
    userId: string,
    paperId: string,
    entry: MarkEntry,
    aiProposalId: string,
  ): Promise<{ markId: string; paper: PaperRow }> {
    let paper: PaperRow | undefined;
    try {
      await translated(() =>
        this.enterWithin(client, audit, userId, paperId, [entry], {
          aiProposalId,
          onPaper: (p) => {
            paper = p;
          },
        }),
      );
    } catch (error) {
      if (error instanceof OutOfReach) throw new ForbiddenException(NOT_PERMITTED_STUDENT);
      throw error;
    }
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM exam_mark WHERE paper_id = $1 AND student_id = $2',
      [paperId, entry.studentId],
    );
    const mark = rows[0];
    if (!mark || !paper) throw new Error('A confirmed mark was not written.');
    return { markId: mark.id, paper };
  }

  /**
   * Whether this child's mark on this paper's exam subject was written or
   * changed after `since` - by anybody, on any set. The confirm route's
   * staleness question for an answer-sheet read.
   */
  async markChangedSince(client: PoolClient, paperId: string, studentId: string, since: Date): Promise<boolean> {
    const { rows } = await client.query<{ changed: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM exam_mark m
           JOIN exam_paper p ON p.exam_id = m.exam_id AND p.subject_id = m.subject_id
          WHERE p.id = $1 AND m.student_id = $2
            AND greatest(m.created_at, m.updated_at) > $3
       ) AS changed`,
      [paperId, studentId, since],
    );
    return rows[0]?.changed ?? false;
  }

  /** The body of `enter`, on a transaction somebody else holds. */
  private async enterWithin(
    client: PoolClient,
    audit: AuditRecorder,
    userId: string,
    paperId: string,
    entries: readonly MarkEntry[],
    options: { aiProposalId?: string; onPaper?: (paper: PaperRow) => void },
  ): Promise<MarkSheet> {
    const ids = entries.map((e) => e.studentId);
    if (new Set(ids).size !== ids.length) {
      throw new UnprocessableEntityException('A child appears twice in one batch of marks.');
    }
    // A manual entry clears any model provenance: the number is the person's now (0105).
    const fromProposal = options.aiProposalId ?? null;

    const paper = await loadPaper(client, paperId);
    options.onPaper?.(paper);
    const reach = await paperReach(client, userId, paper);
    if (!reachesPaper(reach)) throw new ForbiddenException(NOT_PERMITTED_EXAM);

    if (paper.status !== 'signed_off') {
      throw new ConflictException(
        'Marks are entered against a signed-off paper. This one is ' +
          `${paper.status}; a paper that can still change is not one anybody has sat.`,
      );
    }
    const sheet = await this.openSheet(client, paper);
    if (sheet.status !== 'entering') {
      throw new ConflictException(lockedSentence(sheet.status));
    }

    // Range and shape, before reach: a 90 on an 80-mark paper is wrong
    // whoever sent it, and saying so reveals nothing about anybody.
    for (const entry of entries) {
      const absent = entry.absent === true;
      if (absent && entry.marks !== undefined) {
        throw new UnprocessableEntityException('A child marked absent has no mark.');
      }
      if (!absent && entry.marks === undefined) {
        throw new UnprocessableEntityException('Each entry has a mark, or says the child was absent.');
      }
      if (entry.marks !== undefined && (entry.marks < 0 || entry.marks > paper.totalMarks)) {
        throw new UnprocessableEntityException(
          `A mark of ${entry.marks} is out of range: this paper is out of ${paper.totalMarks}.`,
        );
      }
    }

    const { rows: students } = await client.query<{
      id: string;
      section_id: string | null;
      class_id: string | null;
      full_name: string;
    }>(
      `SELECT s.id, s.section_id, sec.class_id, s.full_name
         FROM student s LEFT JOIN section sec ON sec.id = s.section_id
        WHERE s.id = ANY($1::uuid[])`,
      [ids],
    );
    const byId = new Map(students.map((s) => [s.id, s]));
    // Out of reach first, then the class: a child at another school,
    // in another section, and nowhere all read the same.
    for (const id of ids) {
      const student = byId.get(id);
      if (!student || !reachesSection(reach, student.section_id)) throw new OutOfReach();
    }
    for (const id of ids) {
      const student = byId.get(id)!;
      if (student.class_id !== paper.classId) {
        throw new UnprocessableEntityException(`${student.full_name} is not in the class sitting this exam.`);
      }
    }
    const { rows: excused } = await client.query<{ full_name: string }>(
      `SELECT s.full_name FROM student s
        WHERE s.id = ANY($1::uuid[]) AND NOT ${sitsFor('s', '$2')}
        ORDER BY s.full_name LIMIT 1`,
      [ids, paper.subjectId],
    );
    if (excused[0]) {
      throw new UnprocessableEntityException(`${excused[0].full_name}'s section does not take this subject.`);
    }

    const label = actorLabel();
    const counts = { created: 0, changed: 0, unchanged: 0 };
    for (const entry of entries) {
      const marks = entry.absent === true ? null : (entry.marks ?? null);
      const absent = entry.absent === true;
      const remark = entry.remark ?? null;
      const { rows: prior } = await client.query<{
        paper_id: string;
        marks_awarded: string | null;
        absent: boolean;
        remark: string | null;
        ai_proposal_id: string | null;
      }>(
        `SELECT paper_id, marks_awarded, absent, remark, ai_proposal_id FROM exam_mark
          WHERE exam_id = $1 AND subject_id = $2 AND student_id = $3 FOR UPDATE`,
        [paper.examId, paper.subjectId, entry.studentId],
      );
      const before = prior[0];
      if (before && before.paper_id !== paper.id) {
        throw new ConflictException(
          `${byId.get(entry.studentId)!.full_name} already has a mark on another set of this ` +
            'subject’s paper. A child sits one set.',
        );
      }
      const beforeMarks = before?.marks_awarded == null ? null : Number(before.marks_awarded);
      if (
        before &&
        beforeMarks === marks &&
        before.absent === absent &&
        before.remark === remark &&
        before.ai_proposal_id === fromProposal
      ) {
        counts.unchanged += 1;
        continue;
      }

      if (before) {
        await client.query(
          `UPDATE exam_mark SET marks_awarded = $2, absent = $3, remark = $4, entered_by_label = $5,
                  ai_proposal_id = $7
            WHERE paper_id = $1 AND student_id = $6`,
          [paper.id, marks, absent, remark, label, entry.studentId, fromProposal],
        );
        counts.changed += 1;
      } else {
        await client.query(
          `INSERT INTO exam_mark
             (tenant_id, paper_id, exam_id, subject_id, student_id,
              marks_awarded, absent, remark, entered_by_label, ai_proposal_id)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [paper.id, paper.examId, paper.subjectId, entry.studentId, marks, absent, remark, label, fromProposal],
        );
        counts.created += 1;
      }
      audit({
        action: before ? 'exam_mark.corrected' : 'exam_mark.entered',
        entityType: 'student',
        entityId: entry.studentId,
        branchId: paper.branchId,
        summary:
          `${paper.subjectName} (${paper.examName}): ` +
          `${describe(beforeMarks, before?.absent)} -> ${describe(marks, absent)} of ${paper.totalMarks}` +
          (sheet.reopenCount > 0 ? ` after reopen #${sheet.reopenCount}` : '') +
          (fromProposal ? ', from a confirmed answer-sheet read' : ''),
        before: before
          ? { marks: beforeMarks, absent: before.absent, remark: before.remark, aiProposalId: before.ai_proposal_id }
          : undefined,
        after: { paperId: paper.id, marks, absent, remark, aiProposalId: fromProposal },
      });
    }

    // The batch itself, always: a replay that changed nothing still
    // says a device or a screen synced.
    audit({
      action: 'exam_mark_sheet.marks_entered',
      entityType: 'exam_paper',
      entityId: paper.id,
      branchId: paper.branchId,
      summary:
        `${entries.length} marks for ${paper.subjectName} (${paper.examName}): ` +
        `${counts.created} new, ${counts.changed} changed, ${counts.unchanged} unchanged`,
      after: counts,
    });

    return this.readSheet(client, paper, reach, reach.whole ? null : [...reach.sectionIds]);
  }

  /** entering -> submitted: the teacher hands the marks to the HOD. */
  async submit(userId: string, paperId: string): Promise<MarkSheet> {
    return this.move(userId, paperId, 'author', async (client, paper, sheet) => {
      if (sheet.status !== 'entering') {
        throw new ConflictException(`These marks are ${sheet.status}; only marks being entered are submitted.`);
      }
      const { rows } = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM exam_mark WHERE paper_id = $1',
        [paper.id],
      );
      if (!rows[0]?.n) throw new UnprocessableEntityException('There are no marks on this sheet to submit.');
      return {
        sql: `UPDATE exam_mark_sheet SET status = 'submitted', submitted_by_label = $2, submitted_by_user_id = $3,
                    submitted_at = now()
               WHERE id = $1`,
        params: [actorLabel(), userId],
        action: 'exam_mark_sheet.submitted',
        summary: 'submitted for HOD sign-off',
      };
    });
  }

  /** submitted -> entering, with the HOD's reason. */
  async returnSheet(userId: string, paperId: string, body: Reason): Promise<MarkSheet> {
    return this.move(userId, paperId, 'department', (_client, _paper, sheet) => {
      if (sheet.status !== 'submitted') {
        throw new ConflictException(`These marks are ${sheet.status}; only submitted marks are returned.`);
      }
      return Promise.resolve({
        sql: "UPDATE exam_mark_sheet SET status = 'entering' WHERE id = $1",
        params: [],
        action: 'exam_mark_sheet.returned',
        summary: 'returned to the teacher',
        reason: body.reason,
      });
    });
  }

  /** submitted -> signed_off: the HOD's name goes on the marks, and they lock. */
  async signOff(userId: string, paperId: string, body: SignOffMarks): Promise<MarkSheet> {
    return this.move(userId, paperId, 'department', (_client, _paper, sheet) => {
      if (sheet.status !== 'submitted') {
        throw new ConflictException(
          `These marks are ${sheet.status}. Marks are signed off once the teacher has submitted them.`,
        );
      }
      return Promise.resolve({
        sql: `UPDATE exam_mark_sheet
                 SET status = 'signed_off', signed_off_by_label = $2, signed_off_at = now()
               WHERE id = $1`,
        params: [actorLabel()],
        action: 'exam_mark_sheet.signed_off',
        summary: 'signed off; the marks are locked',
        reason: body.note,
      });
    });
  }

  /**
   * signed_off -> published: the parents' screens.
   *
   * Refused for anything not signed off - the whole point of the gate. The
   * exam's own "marks posted" is stamped the first time any of its papers
   * publishes, with the same name.
   */
  async publish(userId: string, paperId: string): Promise<MarkSheet> {
    return this.move(userId, paperId, 'department', async (client, paper, sheet) => {
      if (sheet.status !== 'signed_off') {
        throw new ConflictException(
          sheet.status === 'published'
            ? 'These marks are already published.'
            : 'Marks are published only after an HOD signs them off. These are ' +
                `${sheet.status}.`,
        );
      }
      const label = actorLabel();
      await client.query(
        `UPDATE exam SET marks_posted_at = now(), marks_posted_by_label = $2
          WHERE id = $1 AND marks_posted_at IS NULL`,
        [paper.examId, label],
      );
      return {
        // The scale in force now is pinned, and stays pinned while the sheet
        // is published: revising the scale later does not regrade this (0039).
        sql: `UPDATE exam_mark_sheet
                 SET status = 'published', published_by_label = $2, published_at = now(),
                     grading_scale_id = grading_scale_for_paper(paper_id)
               WHERE id = $1`,
        params: [label],
        action: 'exam_mark_sheet.published',
        summary: 'published to students and parents',
      };
    });
  }

  /**
   * signed_off or published -> entering: a marks fix.
   *
   * The HOD's, with a reason, and it reopens the gate rather than editing
   * behind it: the sheet must be submitted and signed off again, and until it
   * is, nobody outside the school sees these results.
   *
   * It is also the one way a published result is graded on a newer scale:
   * the pin is cleared here, and publishing again pins what is in force then.
   */
  async reopen(userId: string, paperId: string, body: Reason): Promise<MarkSheet> {
    return this.move(userId, paperId, 'department', (_client, _paper, sheet) => {
      if (sheet.status !== 'signed_off' && sheet.status !== 'published') {
        throw new ConflictException(
          `These marks are ${sheet.status} and can still be changed; nothing needs reopening.`,
        );
      }
      return Promise.resolve({
        sql: `UPDATE exam_mark_sheet
                 SET status = 'entering',
                     signed_off_by_label = NULL, signed_off_at = NULL,
                     published_by_label = NULL, published_at = NULL,
                     grading_scale_id = NULL,
                     reopened_by_label = $2, reopened_at = now(), reopen_reason = $3,
                     reopen_count = reopen_count + 1
               WHERE id = $1`,
        params: [actorLabel(), body.reason],
        action: 'exam_mark_sheet.reopened',
        summary:
          sheet.status === 'published'
            ? 'reopened for a marks fix and withdrawn from parents until signed off again'
            : 'reopened for a marks fix',
        reason: body.reason,
      });
    });
  }

  /**
   * entering -> published, by the teacher: ADR-0034 point 2.
   *
   * No second person looks, so the checks are here. Every child sitting the
   * paper has a mark or is marked absent - counted by exam and subject, so a
   * child marked on set B is not missing from set A. And the caller teaches
   * every section sitting it (or reaches the subject whole): a teacher of 9-A
   * cannot release 9-B's marks with their own. A sheet already handed in the
   * old way (submitted, signed off) is released from where it stands.
   */
  async release(userId: string, paperId: string): Promise<MarkSheet> {
    return this.move(userId, paperId, 'publisher', async (client, paper, sheet) => {
      if (sheet.status === 'published') throw new ConflictException('These marks are already published.');

      const { rows: missing } = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n
           FROM student s JOIN section sec ON sec.id = s.section_id
          WHERE sec.class_id = $1 AND s.status = 'enrolled' AND ${sitsFor('s', '$3')}
            AND NOT EXISTS (SELECT 1 FROM exam_mark m
                             WHERE m.exam_id = $2 AND m.subject_id = $3 AND m.student_id = s.id)`,
        [paper.classId, paper.examId, paper.subjectId],
      );
      const gaps = missing[0]?.n ?? 0;
      if (gaps > 0) {
        throw new UnprocessableEntityException(
          `${gaps === 1 ? 'One child has' : `${gaps} children have`} no mark yet. Enter a mark or mark ` +
            'them absent before publishing.',
        );
      }

      const label = actorLabel();
      // Through the statuses 0038 allows, one at a time, in this transaction.
      if (sheet.status === 'entering') {
        await client.query(
          `UPDATE exam_mark_sheet SET status = 'submitted', submitted_by_label = $2, submitted_by_user_id = $3,
                  submitted_at = now()
            WHERE id = $1`,
          [sheet.id, label, userId],
        );
      }
      if (sheet.status !== 'signed_off') {
        await client.query(
          `UPDATE exam_mark_sheet
              SET status = 'signed_off', signed_off_by_label = $2, signed_off_at = now()
            WHERE id = $1`,
          [sheet.id, label],
        );
      }
      await client.query(
        `UPDATE exam SET marks_posted_at = now(), marks_posted_by_label = $2
          WHERE id = $1 AND marks_posted_at IS NULL`,
        [paper.examId, label],
      );
      const { rows: tally } = await client.query<{ marked: number; absent: number }>(
        `SELECT count(*) FILTER (WHERE NOT absent)::int AS marked, count(*) FILTER (WHERE absent)::int AS absent
           FROM exam_mark WHERE paper_id = $1`,
        [paper.id],
      );
      const counts = tally[0] ?? { marked: 0, absent: 0 };
      return {
        // The scale in force now is pinned, as publish() pins it (0039).
        sql: `UPDATE exam_mark_sheet
                 SET status = 'published', published_by_label = $2, published_at = now(),
                     grading_scale_id = grading_scale_for_paper(paper_id)
               WHERE id = $1`,
        params: [label],
        action: 'exam_mark_sheet.published',
        summary: `published to students and parents by the teacher: ${counts.marked} marked, ${counts.absent} absent`,
      };
    });
  }

  /**
   * published -> entering, by the teacher who released it, for a fix. A
   * reason is required and recorded, and families stop seeing these marks
   * until they are released again.
   */
  async recall(userId: string, paperId: string, body: Reason): Promise<MarkSheet> {
    return this.move(userId, paperId, 'publisher', (_client, _paper, sheet) => {
      if (sheet.status !== 'published' && sheet.status !== 'signed_off') {
        throw new ConflictException(
          `These marks are ${sheet.status} and can still be changed; nothing needs recalling.`,
        );
      }
      return Promise.resolve({
        sql: `UPDATE exam_mark_sheet
                 SET status = 'entering',
                     signed_off_by_label = NULL, signed_off_at = NULL,
                     published_by_label = NULL, published_at = NULL,
                     grading_scale_id = NULL,
                     reopened_by_label = $2, reopened_at = now(), reopen_reason = $3,
                     reopen_count = reopen_count + 1
               WHERE id = $1`,
        params: [actorLabel(), body.reason],
        action: 'exam_mark_sheet.reopened',
        summary: 'recalled by the teacher for a marks fix and withdrawn from parents until released again',
        reason: body.reason,
      });
    });
  }

  /**
   * A child's published results, and nothing else.
   *
   * The guard has asked whether the caller reaches this child - a parent their
   * own, a teacher their sections'. What is unpublished is not here for
   * anybody: staff read it on the mark sheet, where it is labelled as what it
   * is, rather than on a screen a parent could be shown.
   */
  /**
   * A child's published date sheets (S4-API-122), for the parent and student
   * apps: every exam of the class they sit in now, newest first, with the
   * papers that are signed off and given a day - a draft or an undated paper
   * is not on the sheet a family is shown - and only the subjects their
   * section takes. Past exams stay: the sheet is what the school published,
   * and a family looking back at July's unit test is reading it, not missing it.
   */
  async childDateSheets(tenantId: string, studentId: string): Promise<ChildDateSheet[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        exam_id: string;
        exam_name: string;
        kind: string | null;
        academic_year: string;
        class_name: string;
        starts_on: string;
        ends_on: string;
        paper_id: string;
        subject_name: string;
        sits_on: string;
        starts_at: string | null;
        duration_minutes: number;
        total_marks: number;
        pass_marks: number | null;
      }>(
        `SELECT e.id AS exam_id, e.name AS exam_name, e.kind, e.academic_year, c.name AS class_name,
                to_char(e.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(e.ends_on, 'YYYY-MM-DD') AS ends_on,
                p.id AS paper_id, sub.name AS subject_name,
                to_char(p.sits_on, 'YYYY-MM-DD') AS sits_on, to_char(p.starts_at, 'HH24:MI') AS starts_at,
                p.duration_minutes, p.total_marks, p.pass_marks
           FROM student s
           JOIN section sec ON sec.id = s.section_id
           JOIN exam e ON e.class_id = sec.class_id
           JOIN class c ON c.id = e.class_id
           JOIN exam_paper p ON p.exam_id = e.id AND p.status = 'signed_off' AND p.sits_on IS NOT NULL
           JOIN subject sub ON sub.id = p.subject_id
          WHERE s.id = $1 AND ${sitsFor('s', 'p.subject_id')}
          ORDER BY e.starts_on DESC, e.name, p.sits_on, p.starts_at NULLS LAST, sub.ordinal, sub.name`,
        [studentId],
      );
      const exams = new Map<string, ChildDateSheet>();
      for (const r of rows) {
        let exam = exams.get(r.exam_id);
        if (!exam) {
          exam = {
            examId: r.exam_id,
            examName: r.exam_name,
            kind: r.kind,
            academicYear: r.academic_year,
            className: r.class_name,
            startsOn: r.starts_on,
            endsOn: r.ends_on,
            papers: [],
          };
          exams.set(r.exam_id, exam);
        }
        exam.papers.push({
          paperId: r.paper_id,
          subjectName: r.subject_name,
          sitsOn: r.sits_on,
          startsAt: r.starts_at,
          durationMinutes: Number(r.duration_minutes),
          totalMarks: Number(r.total_marks),
          passMarks: r.pass_marks === null ? null : Number(r.pass_marks),
        });
      }
      return [...exams.values()];
    });
  }

  async results(tenantId: string, studentId: string): Promise<ExamResult[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        exam_id: string;
        exam_name: string;
        academic_year: string;
        subject_id: string;
        subject_name: string;
        marks_awarded: string | null;
        absent: boolean;
        total_marks: number;
        remark: string | null;
        signed_off_by_label: string;
        published_at: Date;
        scale_id: string | null;
        scale_name: string | null;
        scale_revision: number | null;
        scale_bands: Band[] | null;
      }>(
        `SELECT e.id AS exam_id, e.name AS exam_name, e.academic_year,
                p.subject_id, sub.name AS subject_name,
                m.marks_awarded, m.absent, p.total_marks, m.remark,
                ms.signed_off_by_label, ms.published_at,
                g.id AS scale_id, g.name AS scale_name, g.revision AS scale_revision,
                g.bands AS scale_bands
           FROM exam_mark m
           JOIN exam_paper p ON p.id = m.paper_id
           JOIN exam e ON e.id = p.exam_id
           JOIN subject sub ON sub.id = p.subject_id
           JOIN exam_mark_sheet ms ON ms.paper_id = p.id
           -- The scale pinned at publication, not the one in force today.
           LEFT JOIN grading_scale g ON g.id = ms.grading_scale_id
          WHERE m.student_id = $1
            AND ms.status = 'published'
          ORDER BY e.starts_on DESC, sub.ordinal, sub.name`,
        [studentId],
      );
      return rows.map((r) => {
        const marks = r.marks_awarded === null ? null : Number(r.marks_awarded);
        const percentage = marks === null ? null : percentageOf(marks, r.total_marks);
        const scale: ScaleRef | null =
          r.scale_id === null || r.scale_bands === null
            ? null
            : {
                id: r.scale_id,
                name: r.scale_name ?? '',
                revision: r.scale_revision ?? 1,
                bands: r.scale_bands,
              };
        let gradeNote: string | null = null;
        if (r.absent) gradeNote = 'Absent: there is no mark to grade.';
        else if (!scale) gradeNote = 'No grading scale was in force for this exam when these marks were published.';
        return {
          examId: r.exam_id,
          examName: r.exam_name,
          academicYear: r.academic_year,
          subjectId: r.subject_id,
          subjectName: r.subject_name,
          marks,
          absent: r.absent,
          totalMarks: r.total_marks,
          percentage,
          ...gradeOf(scale, percentage),
          gradingScale: scale && { id: scale.id, name: scale.name, revision: scale.revision },
          gradeNote,
          remark: r.remark,
          signedOffBy: r.signed_off_by_label,
          publishedAt: r.published_at.toISOString(),
        };
      });
    });
  }

  // ------------------------------------------------------------- helpers

  private async move(
    userId: string,
    paperId: string,
    who: 'author' | 'department' | 'publisher',
    decide: (
      client: PoolClient,
      paper: PaperRow,
      sheet: SheetRow,
    ) => Promise<{ sql: string; params: unknown[]; action: string; summary: string; reason?: string | undefined }>,
  ): Promise<MarkSheet> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const paper = await loadPaper(client, paperId);
        const reach = await paperReach(client, userId, paper);
        if (who === 'author' && !reachesPaper(reach)) throw new ForbiddenException(NOT_PERMITTED_EXAM);
        if (who === 'department' && !reach.department) {
          throw new ForbiddenException('Not permitted to sign off this subject.');
        }
        if (who === 'publisher' && !(await teachesWholeClass(client, paper, reach))) {
          throw new ForbiddenException(
            'Only somebody who teaches this subject to every section sitting the paper publishes its marks.',
          );
        }
        if (paper.status !== 'signed_off') {
          throw new ConflictException('This paper has no marks: it was never signed off and sat.');
        }

        const sheet = await this.openSheet(client, paper);
        const step = await decide(client, paper, sheet);
        await client.query(step.sql, [sheet.id, ...step.params]);
        const after = await this.lockSheet(client, paper.id);
        audit({
          action: step.action,
          entityType: 'exam_paper',
          entityId: paper.id,
          branchId: paper.branchId,
          summary: `${paper.subjectName} set ${paper.setLabel} (${paper.examName}) marks: ${step.summary}`,
          reason: step.reason,
          before: { status: sheet.status },
          after: { status: after.status, signedOffBy: after.signedOffBy, gradingScaleId: after.gradingScaleId },
        });
        return this.readSheet(client, paper, reach, null);
      }),
    );
  }

  /** The paper's sheet, made on first use and locked for this transaction. */
  private async openSheet(client: PoolClient, paper: PaperRow): Promise<SheetRow> {
    await client.query(
      `INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES (app_current_tenant_id(), $1)
       ON CONFLICT (tenant_id, paper_id) DO NOTHING`,
      [paper.id],
    );
    return this.lockSheet(client, paper.id);
  }

  private async lockSheet(client: PoolClient, paperId: string): Promise<SheetRow> {
    const { rows } = await client.query<{
      id: string;
      status: string;
      signed_off_by_label: string | null;
      reopen_count: number;
      grading_scale_id: string | null;
    }>(
      `SELECT id, status, signed_off_by_label, reopen_count, grading_scale_id
         FROM exam_mark_sheet WHERE paper_id = $1 FOR UPDATE`,
      [paperId],
    );
    const row = rows[0]!;
    return {
      id: row.id,
      status: row.status,
      signedOffBy: row.signed_off_by_label,
      reopenCount: row.reopen_count,
      gradingScaleId: row.grading_scale_id,
    };
  }

  /**
   * The class sitting the paper, with each child's mark if there is one.
   * `sections` narrows to those sections; null is the whole class. A child
   * who has a mark and has since moved section is still listed - their mark
   * is on this sheet whatever the roster says now.
   */
  private async readSheet(
    client: PoolClient,
    paper: PaperRow,
    reach: { whole: boolean; sectionIds: readonly string[] },
    sections: string[] | null,
  ): Promise<MarkSheet> {
    const { rows: sheets } = await client.query<{
      status: string;
      submitted_by_label: string | null;
      signed_off_by_label: string | null;
      signed_off_at: Date | null;
      published_at: Date | null;
      reopened_by_label: string | null;
      reopen_reason: string | null;
      reopen_count: number;
      grading_scale_id: string | null;
    }>('SELECT * FROM exam_mark_sheet WHERE paper_id = $1', [paper.id]);
    const sheet = sheets[0];

    const params: unknown[] = [paper.id, paper.classId, paper.subjectId];
    let narrowing = '';
    if (sections) {
      params.push(sections);
      narrowing = `AND s.section_id = ANY($${params.length}::uuid[])`;
    }
    const { rows } = await client.query<{
      id: string;
      full_name: string;
      admission_no: string;
      section_id: string | null;
      marks_awarded: string | null;
      absent: boolean | null;
      remark: string | null;
      entered_by_label: string | null;
    }>(
      `SELECT s.id, s.full_name, s.admission_no, s.section_id,
              m.marks_awarded, m.absent, m.remark, m.entered_by_label
         FROM student s
         LEFT JOIN section sec ON sec.id = s.section_id
         LEFT JOIN exam_mark m ON m.student_id = s.id AND m.paper_id = $1
        WHERE ((sec.class_id = $2 AND s.status = 'enrolled' AND ${sitsFor('s', '$3')}) OR m.id IS NOT NULL)
          ${narrowing}
        ORDER BY s.full_name, s.admission_no`,
      params,
    );

    const status = sheet?.status ?? 'entering';
    const open = paper.status === 'signed_off' && status === 'entering';
    // Published: the scale pinned then. Otherwise a preview on the one in force.
    const pinned = status === 'published';
    const scale = pinned
      ? await loadScale(client, sheet?.grading_scale_id ?? null)
      : await scaleInForce(client, paper.id);
    const markRows: MarkRow[] = rows.map((r) => {
      const marks = r.marks_awarded === null ? null : Number(r.marks_awarded);
      const grade = marks === null ? NO_GRADE : gradeOf(scale, percentageOf(marks, paper.totalMarks));
      return {
        studentId: r.id,
        studentName: r.full_name,
        admissionNo: r.admission_no,
        sectionId: r.section_id,
        marks,
        absent: r.absent ?? false,
        entered: r.absent !== null,
        remark: r.remark,
        enteredBy: r.entered_by_label,
        writable: open && reachesSection(reach, r.section_id),
        grade: grade.grade,
        gradePoint: grade.gradePoint,
        passed: grade.passed,
      };
    });
    return {
      paperId: paper.id,
      totalMarks: paper.totalMarks,
      status,
      open,
      submittedBy: sheet?.submitted_by_label ?? null,
      signedOffBy: sheet?.signed_off_by_label ?? null,
      signedOffAt: sheet?.signed_off_at?.toISOString() ?? null,
      publishedAt: sheet?.published_at?.toISOString() ?? null,
      reopenedBy: sheet?.reopened_by_label ?? null,
      reopenReason: sheet?.reopen_reason ?? null,
      reopenCount: sheet?.reopen_count ?? 0,
      gradingScale: scale && { id: scale.id, name: scale.name, revision: scale.revision },
      gradingScalePinned: pinned && scale !== null,
      rows: markRows,
    };
  }

  /**
   * An attempt to mark a child who is not the caller's, recorded after the
   * rollback in a transaction of its own. A failure to record is logged: the
   * refusal is the answer either way.
   */
  private async recordRefusal(paper: PaperRow | undefined, size: number): Promise<void> {
    try {
      await this.db.mutate((_client, audit) => {
        audit({
          action: 'exam_mark.refused',
          entityType: 'exam_paper',
          entityId: paper?.id,
          branchId: paper?.branchId,
          summary: `A batch of ${size} marks was refused: a child in it is not one the caller marks.`,
        });
        return Promise.resolve();
      });
    } catch (error) {
      this.logger.error(`A refused batch of marks could not be recorded: ${(error as Error).message}`);
    }
  }
}

/**
 * Whether a child sits a paper of a subject: their section has not been told
 * it does not take it (section_subject, S4-API-112). A class's paper is set
 * for every section, so a section that dropped the subject - 11-B without
 * Biology - has no marks owed on it, and none can be entered.
 */
const sitsFor = (student: string, subjectParam: string) =>
  `NOT EXISTS (SELECT 1 FROM section_subject ss
                WHERE ss.section_id = ${student}.section_id AND ss.subject_id = ${subjectParam} AND NOT ss.taken)`;

/**
 * Whether the caller teaches this paper to every section sitting it: reaches
 * the class or the subject whole, or has every section with an enrolled child
 * of the class among the sections the timetable gives them. A class with no
 * children is nobody's to publish - there is nothing to publish.
 */
async function teachesWholeClass(
  client: PoolClient,
  paper: PaperRow,
  reach: { whole: boolean; department: boolean; sectionIds: readonly string[] },
): Promise<boolean> {
  if (reach.whole || reach.department) return true;
  const { rows } = await client.query<{ section_id: string }>(
    `SELECT DISTINCT s.section_id
       FROM student s JOIN section sec ON sec.id = s.section_id
      WHERE sec.class_id = $1 AND s.status = 'enrolled' AND ${sitsFor('s', '$2')}`,
    [paper.classId, paper.subjectId],
  );
  return rows.length > 0 && rows.every((r) => reach.sectionIds.includes(r.section_id));
}

interface SheetRow {
  readonly id: string;
  readonly status: string;
  readonly signedOffBy: string | null;
  readonly reopenCount: number;
  readonly gradingScaleId: string | null;
}

function lockedSentence(status: string): string {
  return status === 'submitted'
    ? 'These marks are with the HOD for sign-off. They change once the HOD returns them.'
    : 'These marks are signed off and locked. An HOD reopens them, with a reason, for a marks fix.';
}

function describe(marks: number | null, absent: boolean | undefined): string {
  if (absent === undefined) return 'none';
  return absent ? 'absent' : String(marks);
}
