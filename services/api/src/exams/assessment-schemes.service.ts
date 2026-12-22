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
import { ScopeService } from '../authz/scope.service';
import { actorLabel } from './paper-context';
import type {
  AssessmentComponentInput,
  AssessmentComponentView,
  AssessmentPreset,
  AssessmentSchemeQuery,
  AssessmentSchemeView,
  AttendanceBand,
  CopyAssessmentScheme,
  SaveAssessmentScheme,
} from './assessment-schemes.dto';

/**
 * The presets a school starts from. Offered, never applied behind anyone's
 * back: the screen loads one into the form and the school saves it. The term
 * exam is the half-yearly; a school changes it to the annual for its last term.
 *
 * One for each stage (S4-API-125). CBSE fixes 80 + 20 for classes 9-10, and
 * per subject for 11-12 (70 + 30 where there are practicals); pre-primary to
 * class 8 is the school's own call. Naming only 9-10 read as if the other
 * classes were not provided for. Every preset adds up to 100, and any of them
 * can be loaded for any class and changed before saving. Keys never change:
 * a scheme saved from one keeps nothing of the key, but tests and links do.
 */
export const PRESETS: readonly AssessmentPreset[] = [
  {
    key: 'pre_primary',
    name: 'Pre-primary (LKG, UKG): activities, no written exam',
    description:
      'Observed through the term rather than examined: listening and speaking (20), early reading and ' +
      'writing (20), numbers (20), play and activities (20), art and craft (10), and attendance (10) by bands.',
    components: [
      { label: 'Listening and speaking', kind: 'manual', maxMarks: 20 },
      { label: 'Early reading and writing', kind: 'manual', maxMarks: 20 },
      { label: 'Numbers', kind: 'manual', maxMarks: 20 },
      { label: 'Play and activities', kind: 'manual', maxMarks: 20 },
      { label: 'Art and craft', kind: 'manual', maxMarks: 10 },
      {
        label: 'Attendance',
        kind: 'attendance',
        maxMarks: 10,
        attendanceRule: 'bands',
        attendanceBands: [
          { minPct: 95, marks: 10 },
          { minPct: 90, marks: 8 },
          { minPct: 85, marks: 6 },
          { minPct: 75, marks: 4 },
          { minPct: 60, marks: 2 },
        ],
      },
    ],
  },
  {
    key: 'primary_1_5',
    name: 'Classes 1-5: term exam 60 + 40 through the term',
    description:
      'The term exam out of 60, the best two periodic tests (10), homework handed in (10), activities (15) ' +
      'typed by the teacher, and attendance (5) by bands.',
    components: [
      { label: 'Term exam', kind: 'exam', maxMarks: 60, examKind: 'half_yearly', combine: 'average' },
      { label: 'Periodic tests', kind: 'exam', maxMarks: 10, examKind: 'periodic_test', combine: 'best', bestCount: 2 },
      { label: 'Homework', kind: 'homework', maxMarks: 10, homeworkRule: 'completion' },
      { label: 'Activities', kind: 'manual', maxMarks: 15 },
      {
        label: 'Attendance',
        kind: 'attendance',
        maxMarks: 5,
        attendanceRule: 'bands',
        attendanceBands: [
          { minPct: 95, marks: 5 },
          { minPct: 90, marks: 4 },
          { minPct: 85, marks: 3 },
          { minPct: 75, marks: 2 },
          { minPct: 60, marks: 1 },
        ],
      },
    ],
  },
  {
    key: 'cbse_9_10',
    name: 'CBSE 80 + 20 (classes 9-10, also used for 6-8)',
    description:
      'The term exam out of 80, and 20 internal: the best two periodic tests (5), notebook (5), ' +
      'subject enrichment (5) and multiple assessment (5).',
    components: [
      { label: 'Term exam', kind: 'exam', maxMarks: 80, examKind: 'half_yearly', combine: 'average' },
      { label: 'Periodic tests', kind: 'exam', maxMarks: 5, examKind: 'periodic_test', combine: 'best', bestCount: 2 },
      { label: 'Notebook', kind: 'manual', maxMarks: 5 },
      { label: 'Subject enrichment', kind: 'manual', maxMarks: 5 },
      { label: 'Multiple assessment', kind: 'manual', maxMarks: 5 },
    ],
  },
  {
    key: 'attendance_homework',
    name: 'Term exam with attendance, homework and activities',
    description:
      'The term exam out of 80, attendance (5) by bands, homework handed in (5), and activities (10) ' +
      'typed by the teacher.',
    components: [
      { label: 'Term exam', kind: 'exam', maxMarks: 80, examKind: 'half_yearly', combine: 'average' },
      {
        label: 'Attendance',
        kind: 'attendance',
        maxMarks: 5,
        attendanceRule: 'bands',
        attendanceBands: [
          { minPct: 95, marks: 5 },
          { minPct: 90, marks: 4 },
          { minPct: 85, marks: 3 },
          { minPct: 75, marks: 2 },
          { minPct: 60, marks: 1 },
        ],
      },
      { label: 'Homework', kind: 'homework', maxMarks: 5, homeworkRule: 'completion' },
      { label: 'Activities', kind: 'manual', maxMarks: 10 },
    ],
  },
  {
    key: 'senior_practical',
    name: 'Classes 11-12 with practicals: 70 + 30',
    description:
      'For Physics, Chemistry, Biology, Computer Science and other practical subjects: the theory exam out ' +
      'of 70, and 30 practical - experiments (15), practical record (5), project (5) and viva (5). Subjects ' +
      'without practicals take CBSE 80 + 20.',
    components: [
      { label: 'Theory exam', kind: 'exam', maxMarks: 70, examKind: 'half_yearly', combine: 'average' },
      { label: 'Experiments', kind: 'manual', maxMarks: 15 },
      { label: 'Practical record', kind: 'manual', maxMarks: 5 },
      { label: 'Project', kind: 'manual', maxMarks: 5 },
      { label: 'Viva', kind: 'manual', maxMarks: 5 },
    ],
  },
];

interface SchemeRow {
  id: string;
  class_id: string;
  class_name: string;
  branch_id: string;
  term_id: string;
  term_name: string;
  subject_id: string | null;
  subject_name: string | null;
  updated_by_label: string;
  updated_at: Date;
}

interface ComponentRow {
  id: string;
  scheme_id: string;
  position: number;
  label: string;
  kind: string;
  max_marks: string;
  exam_kind: string | null;
  exam_plan_id: string | null;
  combine: string | null;
  best_count: number | null;
  attendance_rule: string | null;
  attendance_bands: AttendanceBand[] | null;
  homework_rule: string | null;
}

const SCHEME_SELECT = `
  SELECT s.id, s.class_id, c.name AS class_name, s.branch_id, s.term_id, t.name AS term_name,
         s.subject_id, sub.name AS subject_name, s.updated_by_label, s.updated_at
    FROM assessment_scheme s
    JOIN class c ON c.id = s.class_id
    JOIN academic_term t ON t.id = s.term_id
    LEFT JOIN subject sub ON sub.id = s.subject_id`;

/** A component as the database keeps it: one kind's settings, nothing else's. */
interface Component {
  label: string;
  kind: string;
  maxMarks: number;
  examKind: string | null;
  examPlanId: string | null;
  combine: string | null;
  bestCount: number | null;
  attendanceRule: string | null;
  attendanceBands: AttendanceBand[] | null;
  homeworkRule: string | null;
}

/**
 * Assessment schemes (S4-API-107, ADR-0034 point 3): what a subject's total
 * is made of, per class and term.
 *
 * Writing is exams_grading A through a grant that reaches the campus whole,
 * as planning is: a scheme decides every child's total in a class. Reading is
 * R at the campuses the caller works at. The marks computed from a scheme are
 * S4-API-108's, and so is refusing an edit once those marks are published.
 */
@Injectable()
export class AssessmentSchemesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  presets(): readonly AssessmentPreset[] {
    return PRESETS;
  }

  async list(tenantId: string, userId: string, query: AssessmentSchemeQuery): Promise<AssessmentSchemeView[]> {
    const reach = await this.scope.branchReach(tenantId, userId);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (!reach.everyone) {
      params.push(reach.branchIds);
      clauses.push(`s.branch_id = ANY($${params.length}::uuid[])`);
    }
    if (query.classId) {
      params.push(query.classId);
      clauses.push(`s.class_id = $${params.length}`);
    }
    if (query.termId) {
      params.push(query.termId);
      clauses.push(`s.term_id = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<SchemeRow>(
        `${SCHEME_SELECT} ${where} ORDER BY c.ordinal, c.name, t.ordinal, sub.name NULLS FIRST`,
        params,
      );
      return this.views(client, rows);
    });
  }

  /**
   * A class's scheme for a term - or one subject's - saved whole: made if it
   * is new, its components replaced if it is not.
   */
  async save(tenantId: string, userId: string, body: SaveAssessmentScheme): Promise<AssessmentSchemeView> {
    const reach = await this.scope.branchReach(tenantId, userId);
    const components = body.components.map(normalise);
    checkComponents(components);

    return this.db.mutate(async (client, audit) => {
      const place = await this.place(client, body.classId, body.termId, body.subjectId ?? null);
      if (!reach.everyone && !reach.branchIds.includes(place.branchId)) {
        throw new ForbiddenException('Not permitted to set schemes at this campus.');
      }
      await this.plansBelong(client, components, place);
      const id = await this.write(client, audit, place, components);
      return this.one(client, id);
    });
  }

  /** One scheme copied onto other classes of its campus and year, replacing theirs. */
  async copy(tenantId: string, userId: string, schemeId: string, body: CopyAssessmentScheme): Promise<AssessmentSchemeView[]> {
    const reach = await this.scope.branchReach(tenantId, userId);
    return this.db.mutate(async (client, audit) => {
      const source = await this.one(client, schemeId);
      if (!reach.everyone && !reach.branchIds.includes(source.branchId)) {
        throw new ForbiddenException('Not permitted to set schemes at this campus.');
      }
      const components: Component[] = source.components.map(({ id: _id, position: _position, ...c }) => c);
      const targets = [...new Set(body.classIds)].filter((id) => id !== source.classId);
      if (!targets.length) throw new UnprocessableEntityException('Name at least one other class to copy to.');

      const ids: string[] = [];
      for (const classId of targets) {
        const place = await this.place(client, classId, source.termId, source.subjectId);
        ids.push(await this.write(client, audit, place, components, source.id));
      }
      const { rows } = await client.query<SchemeRow>(
        `${SCHEME_SELECT} WHERE s.id = ANY($1::uuid[]) ORDER BY c.ordinal, c.name`,
        [ids],
      );
      return this.views(client, rows);
    });
  }

  async remove(tenantId: string, userId: string, schemeId: string): Promise<void> {
    const reach = await this.scope.branchReach(tenantId, userId);
    await this.db.mutate(async (client, audit) => {
      const before = await this.one(client, schemeId);
      if (!reach.everyone && !reach.branchIds.includes(before.branchId)) {
        throw new ForbiddenException('Not permitted to set schemes at this campus.');
      }
      const { rows: sheets } = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM internal_sheet WHERE scheme_id = $1',
        [schemeId],
      );
      if (sheets[0]?.n) {
        throw new ConflictException(
          `Internal marks have been entered under this scheme (${sheets[0].n} ` +
            `${sheets[0].n === 1 ? 'sheet' : 'sheets'}). Change it instead of removing it.`,
        );
      }
      await client.query('DELETE FROM assessment_scheme WHERE id = $1', [schemeId]);
      audit({
        action: 'assessment_scheme.deleted',
        entityType: 'assessment_scheme',
        entityId: schemeId,
        branchId: before.branchId,
        summary: `${before.className}, ${before.termName}${before.subjectName ? `, ${before.subjectName}` : ''}`,
        before: { components: before.components },
      });
    });
  }

  // -------------------------------------------------------------- helpers

  /** The class, term and subject, checked to belong together. */
  private async place(
    client: PoolClient,
    classId: string,
    termId: string,
    subjectId: string | null,
  ): Promise<{ classId: string; className: string; branchId: string; academicYear: string; termId: string; termName: string; subjectId: string | null }> {
    const { rows: classes } = await client.query<{
      name: string;
      branch_id: string;
      academic_year: string;
      active: boolean;
    }>('SELECT name, branch_id, academic_year, active FROM class WHERE id = $1', [classId]);
    const cls = classes[0];
    if (!cls || !cls.active) throw new UnprocessableEntityException('No such current class at this school.');

    const { rows: terms } = await client.query<{ name: string; branch_id: string; academic_year: string }>(
      'SELECT name, branch_id, academic_year FROM academic_term WHERE id = $1',
      [termId],
    );
    const term = terms[0];
    if (!term || term.branch_id !== cls.branch_id || term.academic_year !== cls.academic_year) {
      throw new UnprocessableEntityException(`No such term for ${cls.name} in ${cls.academic_year}.`);
    }

    if (subjectId) {
      const { rows } = await client.query(
        'SELECT 1 FROM class_subject WHERE class_id = $1 AND subject_id = $2',
        [classId, subjectId],
      );
      if (!rows.length) throw new UnprocessableEntityException(`${cls.name} does not take that subject.`);
    }

    return {
      classId,
      className: cls.name,
      branchId: cls.branch_id,
      academicYear: cls.academic_year,
      termId,
      termName: term.name,
      subjectId,
    };
  }

  /** A component naming one plan names a plan of the class's campus and year. */
  private async plansBelong(
    client: PoolClient,
    components: Component[],
    place: { branchId: string; academicYear: string },
  ): Promise<void> {
    const planIds = components.map((c) => c.examPlanId).filter((id): id is string => id !== null);
    if (!planIds.length) return;
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM exam_plan WHERE id = ANY($1::uuid[]) AND branch_id = $2 AND academic_year = $3',
      [planIds, place.branchId, place.academicYear],
    );
    if (rows.length !== new Set(planIds).size) {
      throw new UnprocessableEntityException(`An exam named in the scheme is not one of this campus in ${place.academicYear}.`);
    }
  }

  private async write(
    client: PoolClient,
    audit: AuditRecorder,
    place: { classId: string; className: string; branchId: string; termId: string; termName: string; subjectId: string | null },
    components: Component[],
    copiedFrom?: string,
  ): Promise<string> {
    const label = actorLabel();
    const { rows: existing } = await client.query<{ id: string }>(
      `SELECT id FROM assessment_scheme
        WHERE class_id = $1 AND term_id = $2 AND subject_id IS NOT DISTINCT FROM $3::uuid
        FOR UPDATE`,
      [place.classId, place.termId, place.subjectId],
    );
    let id = existing[0]?.id;
    let before: AssessmentComponentView[] | null = null;
    if (id) {
      await refuseIfPublished(client, id);
      before = (await this.components(client, [id])).get(id) ?? [];
      await client.query('UPDATE assessment_scheme SET updated_by_label = $2 WHERE id = $1', [id, label]);
      // Out of the way of the positions about to be written: (scheme, position) is unique.
      await client.query('UPDATE assessment_component SET position = -position - 1 WHERE scheme_id = $1', [id]);
    } else {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO assessment_scheme (tenant_id, branch_id, class_id, term_id, subject_id, updated_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
         RETURNING id`,
        [place.branchId, place.classId, place.termId, place.subjectId, label],
      );
      id = rows[0]!.id;
    }

    /*
     * A component kept - the same label and kind as before - keeps its row,
     * and with it the internal marks teachers have entered against it (0304).
     * One renamed or of another kind is a new component; one no longer named
     * is removed, and its unpublished marks with it.
     */
    const kept = new Set<string>();
    for (const [position, c] of components.entries()) {
      const match = before?.find(
        (b) => !kept.has(b.id) && b.kind === c.kind && b.label.toLowerCase() === c.label.toLowerCase(),
      );
      if (match) {
        kept.add(match.id);
        await client.query(
          `UPDATE assessment_component
              SET position = $2, label = $3, max_marks = $4, exam_kind = $5, exam_plan_id = $6, combine = $7,
                  best_count = $8, attendance_rule = $9, attendance_bands = $10::jsonb, homework_rule = $11
            WHERE id = $1`,
          [
            match.id,
            position,
            c.label,
            c.maxMarks,
            c.examKind,
            c.examPlanId,
            c.combine,
            c.bestCount,
            c.attendanceRule,
            c.attendanceBands ? JSON.stringify(c.attendanceBands) : null,
            c.homeworkRule,
          ],
        );
        continue;
      }
      const { rows: added } = await client.query<{ id: string }>(
        `INSERT INTO assessment_component
           (tenant_id, scheme_id, position, label, kind, max_marks, exam_kind, exam_plan_id, combine,
            best_count, attendance_rule, attendance_bands, homework_rule)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)
         RETURNING id`,
        [
          id,
          position,
          c.label,
          c.kind,
          c.maxMarks,
          c.examKind,
          c.examPlanId,
          c.combine,
          c.bestCount,
          c.attendanceRule,
          c.attendanceBands ? JSON.stringify(c.attendanceBands) : null,
          c.homeworkRule,
        ],
      );
      // Kept too, or the clean-up below would take the component just added.
      kept.add(added[0]!.id);
    }

    if (before) {
      await client.query('DELETE FROM assessment_component WHERE scheme_id = $1 AND NOT (id = ANY($2::uuid[]))', [
        id,
        [...kept],
      ]);
    }

    const total = components.reduce((sum, c) => sum + c.maxMarks, 0);
    audit({
      action: before ? 'assessment_scheme.changed' : 'assessment_scheme.created',
      entityType: 'assessment_scheme',
      entityId: id,
      branchId: place.branchId,
      summary:
        `${place.className}, ${place.termName}: ${components.map((c) => `${c.label} ${c.maxMarks}`).join(', ')} ` +
        `= ${total}${copiedFrom ? ' (copied)' : ''}`,
      before: before ? { components: before } : undefined,
      after: { components, copiedFrom: copiedFrom ?? null },
    });
    return id;
  }

  private async one(client: PoolClient, schemeId: string): Promise<AssessmentSchemeView & { branchId: string }> {
    const { rows } = await client.query<SchemeRow>(`${SCHEME_SELECT} WHERE s.id = $1`, [schemeId]);
    if (!rows[0]) throw new NotFoundException('No such assessment scheme.');
    const [view] = await this.views(client, rows);
    return { ...view!, branchId: rows[0].branch_id };
  }

  private async components(client: PoolClient, schemeIds: string[]): Promise<Map<string, AssessmentComponentView[]>> {
    const { rows } = await client.query<ComponentRow>(
      `SELECT id, scheme_id, position, label, kind, max_marks, exam_kind, exam_plan_id, combine, best_count,
              attendance_rule, attendance_bands, homework_rule
         FROM assessment_component WHERE scheme_id = ANY($1::uuid[]) ORDER BY position`,
      [schemeIds],
    );
    const by = new Map<string, AssessmentComponentView[]>();
    for (const r of rows) {
      const list = by.get(r.scheme_id) ?? [];
      list.push({
        id: r.id,
        position: r.position,
        label: r.label,
        kind: r.kind,
        maxMarks: Number(r.max_marks),
        examKind: r.exam_kind,
        examPlanId: r.exam_plan_id,
        combine: r.combine,
        bestCount: r.best_count,
        attendanceRule: r.attendance_rule,
        attendanceBands: r.attendance_bands,
        homeworkRule: r.homework_rule,
      });
      by.set(r.scheme_id, list);
    }
    return by;
  }

  private async views(client: PoolClient, rows: SchemeRow[]): Promise<AssessmentSchemeView[]> {
    if (!rows.length) return [];
    const by = await this.components(client, rows.map((r) => r.id));
    return rows.map((r) => {
      const components = by.get(r.id) ?? [];
      return {
        id: r.id,
        classId: r.class_id,
        className: r.class_name,
        termId: r.term_id,
        termName: r.term_name,
        subjectId: r.subject_id,
        subjectName: r.subject_name,
        totalMarks: components.reduce((sum, c) => sum + c.maxMarks, 0),
        updatedBy: r.updated_by_label,
        updatedAt: r.updated_at.toISOString(),
        components,
      };
    });
  }
}

/**
 * A scheme whose internal marks are published is not edited: a total a family
 * has read would change under them. The sentence names the first such sheet.
 */
async function refuseIfPublished(client: PoolClient, schemeId: string): Promise<void> {
  const { rows } = await client.query<{ class_name: string; section_name: string; subject_name: string }>(
    `SELECT c.name AS class_name, sec.name AS section_name, sub.name AS subject_name
       FROM internal_sheet s
       JOIN section sec ON sec.id = s.section_id
       JOIN class c ON c.id = sec.class_id
       JOIN subject sub ON sub.id = s.subject_id
      WHERE s.scheme_id = $1 AND s.status = 'published'
      ORDER BY c.ordinal, sec.name, sub.name
      LIMIT 1`,
    [schemeId],
  );
  const first = rows[0];
  if (first) {
    throw new ConflictException(
      `${first.class_name}-${first.section_name} ${first.subject_name}'s internal marks are published under ` +
        'this scheme. Recall them first, or set the change for the next term.',
    );
  }
}

/**
 * One kind's settings kept, every other kind's dropped, and the defaults
 * filled in: an exam component averages unless told otherwise, an attendance
 * one with bands uses them, a homework one counts what was handed in.
 */
function normalise(input: AssessmentComponentInput): Component {
  const exam = input.kind === 'exam';
  const attendance = input.kind === 'attendance';
  const combine = exam ? (input.combine ?? 'average') : null;
  const attendanceRule = attendance
    ? (input.attendanceRule ?? (input.attendanceBands ? 'bands' : 'proportional'))
    : null;
  return {
    label: input.label.trim(),
    kind: input.kind,
    maxMarks: Number(input.maxMarks),
    examKind: exam ? (input.examKind ?? null) : null,
    examPlanId: exam ? (input.examPlanId ?? null) : null,
    combine,
    bestCount: combine === 'best' ? (input.bestCount ?? null) : null,
    attendanceRule,
    attendanceBands: attendanceRule === 'bands' ? (input.attendanceBands ?? null) : null,
    homeworkRule: input.kind === 'homework' ? (input.homeworkRule ?? 'completion') : null,
  };
}

/** The rules a scheme keeps, each refused in a sentence the screen can show. */
function checkComponents(components: Component[]): void {
  const labels = new Set<string>();
  for (const c of components) {
    const key = c.label.toLowerCase();
    if (labels.has(key)) throw new UnprocessableEntityException(`Two components are called ${c.label}.`);
    labels.add(key);

    if (c.kind === 'exam') {
      if (!c.examKind && !c.examPlanId) {
        throw new UnprocessableEntityException(`${c.label} needs the kind of exam that counts, or one exam.`);
      }
      if (c.examKind && c.examPlanId) {
        throw new UnprocessableEntityException(`${c.label} names a kind of exam and one exam; choose one.`);
      }
      if (c.combine === 'best' && !c.bestCount) {
        throw new UnprocessableEntityException(`${c.label} counts the best exams: say how many.`);
      }
    }

    if (c.kind === 'attendance' && c.attendanceRule === 'bands') {
      const bands = c.attendanceBands;
      if (!bands?.length) throw new UnprocessableEntityException(`${c.label} needs at least one attendance band.`);
      for (const [i, band] of bands.entries()) {
        if (band.marks > c.maxMarks) {
          throw new UnprocessableEntityException(
            `${c.label}: a band gives ${band.marks}, more than the component's ${c.maxMarks}.`,
          );
        }
        const prev = bands[i - 1];
        if (prev && !(band.minPct < prev.minPct)) {
          throw new UnprocessableEntityException(`${c.label}: bands go from the highest attendance down, each lower than the last.`);
        }
        if (prev && band.marks > prev.marks) {
          throw new UnprocessableEntityException(`${c.label}: lower attendance cannot earn more marks than higher.`);
        }
      }
    }
  }
}

