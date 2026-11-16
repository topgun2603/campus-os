import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { paperReach } from './exam-reach';
import type { PaperReach } from './exam-reach';
import { actorLabel, translated } from './paper-context';
import type {
  InternalCalculation,
  InternalCell,
  InternalComponent,
  InternalEntry,
  InternalSheetQuery,
  InternalSheetView,
  RecallInternalSheet,
  SaveInternalMarks,
} from './internal-assessment.dto';

const NOT_PERMITTED = 'Not permitted for this section and subject.';

/** The section, subject and term a sheet is for, with what they belong to. */
interface Place {
  sectionId: string;
  sectionName: string;
  classId: string;
  branchId: string;
  subjectId: string;
  subjectName: string;
  termId: string;
  termName: string;
  from: string | null;
  to: string | null;
  windowNote: string | null;
}

interface SchemeComponent {
  id: string;
  label: string;
  kind: string;
  maxMarks: number;
  attendanceRule: string | null;
  attendanceBands: { minPct: number; marks: number }[] | null;
  homeworkRule: string | null;
}

interface SheetRow {
  id: string;
  scheme_id: string;
  status: string;
  published_by_label: string | null;
  published_at: Date | null;
  reopened_by_label: string | null;
  reopen_reason: string | null;
  reopen_count: number;
}

interface MarkRow {
  component_id: string;
  student_id: string;
  value: string;
  source: string;
  inputs: Record<string, unknown> | null;
  reason: string | null;
  entered_by_label: string;
}

interface Pupil {
  id: string;
  full_name: string;
  admission_no: string;
}

/**
 * Internal assessment (S4-API-108, ADR-0034 point 4): a section's
 * attendance, homework and manual marks for a subject and term, under the
 * scheme in force for its class and subject.
 *
 * Calculated components are worked out each time the sheet is read - from
 * the register and the homework, over the term's dates up to today - and kept
 * only when the teacher confirms or overrides them. What is kept is frozen
 * with its inputs, so a late register correction shows as "changed since"
 * rather than moving a mark. This is arithmetic, never a model: nothing here
 * writes ai_proposal or reads one.
 *
 * Reading: whoever teaches the subject to the section, reaches the class or
 * the subject whole, or is the section's class teacher. Writing, publishing
 * and recalling: whoever teaches the subject to the section or reaches it
 * whole - the teacher publishes, with no HOD sign-off (ADR-0034 point 2).
 */
@Injectable()
export class InternalAssessmentService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  async sheet(tenantId: string, userId: string, query: InternalSheetQuery): Promise<InternalSheetView> {
    const scope = await this.scope.studentScope(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const place = await this.place(client, query);
      const reach = await this.reach(client, userId, place);
      const reads =
        writes(reach, place) ||
        scope.everyone ||
        scope.branchIds.includes(place.branchId) ||
        scope.sectionIds.includes(place.sectionId);
      if (!reads) throw new ForbiddenException(NOT_PERMITTED);
      return this.view(client, place, writes(reach, place));
    });
  }

  /**
   * Confirm, override, enter or clear marks, all or nothing. Every child must
   * sit in the section; every component must be one of the sheet's; every
   * figure within the component's maximum.
   */
  async save(userId: string, body: SaveInternalMarks): Promise<InternalSheetView> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const place = await this.place(client, body);
        await this.mayWrite(client, userId, place);
        const sheet = await this.openSheet(client, place);
        if (sheet.status !== 'entering') {
          throw new ConflictException('These internal marks are published. Recall them, with a reason, to change one.');
        }
        const components = await this.components(client, sheet.scheme_id);
        const pupils = await this.pupils(client, place, sheet.id);
        const byComponent = new Map(components.map((c) => [c.id, c]));
        const pupilIds = new Set(pupils.map((p) => p.id));
        const calculated = await this.calculate(client, place, components, [...pupilIds]);

        const changes: Record<string, unknown>[] = [];
        for (const entry of body.entries) {
          const component = byComponent.get(entry.componentId);
          if (!component) throw new UnprocessableEntityException('A component in the batch is not on this sheet.');
          if (!pupilIds.has(entry.studentId)) {
            throw new UnprocessableEntityException('A child in the batch is not in this section.');
          }
          const calc = calculated.get(key(component.id, entry.studentId)) ?? null;
          const write = decide(entry, component, calc);
          if (write === null) {
            await client.query(
              'DELETE FROM internal_mark WHERE sheet_id = $1 AND component_id = $2 AND student_id = $3',
              [sheet.id, component.id, entry.studentId],
            );
          } else {
            await client.query(
              `INSERT INTO internal_mark
                 (tenant_id, sheet_id, component_id, student_id, value, source, calculated_value, inputs, reason,
                  entered_by_label)
               VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
               ON CONFLICT (sheet_id, component_id, student_id) DO UPDATE
                 SET value = EXCLUDED.value, source = EXCLUDED.source,
                     calculated_value = EXCLUDED.calculated_value, inputs = EXCLUDED.inputs,
                     reason = EXCLUDED.reason, entered_by_label = EXCLUDED.entered_by_label`,
              [
                sheet.id,
                component.id,
                entry.studentId,
                write.value,
                write.source,
                write.calculatedValue,
                write.inputs ? JSON.stringify(write.inputs) : null,
                write.reason,
                actorLabel(),
              ],
            );
          }
          changes.push({
            studentId: entry.studentId,
            component: component.label,
            action: entry.action,
            value: write?.value ?? null,
            ...(write?.reason ? { reason: write.reason } : {}),
          });
        }

        audit({
          action: 'internal_marks.saved',
          entityType: 'internal_sheet',
          entityId: sheet.id,
          branchId: place.branchId,
          summary: `${place.sectionName} ${place.subjectName}, ${place.termName}: ${tally(body.entries)}`,
          after: { changes },
        });
        return this.view(client, place, true);
      }),
    );
  }

  /** Every calculated figure that can be worked out and is not yet kept, kept. */
  async confirmAll(tenantId: string, userId: string, query: InternalSheetQuery): Promise<InternalSheetView> {
    // Read first, then one ordinary save: the same checks and the same audit as confirming by hand.
    const entries: InternalEntry[] = await this.db.withTenant(tenantId, async (client) => {
      const place = await this.place(client, query);
      await this.mayWrite(client, userId, place);
      const view = await this.view(client, place, true);
      const calculatedKinds = new Set(view.components.filter((c) => c.kind !== 'manual').map((c) => c.id));
      const out: InternalEntry[] = [];
      for (const row of view.rows) {
        for (const cell of row.cells) {
          if (calculatedKinds.has(cell.componentId) && cell.value === null && cell.calculated?.value != null) {
            out.push({ studentId: row.studentId, componentId: cell.componentId, action: 'confirm' });
          }
        }
      }
      return out;
    });
    if (!entries.length) {
      throw new ConflictException('Every calculated mark that can be worked out is already kept.');
    }
    return this.save(userId, { ...query, entries });
  }

  /**
   * entering -> published, by the teacher. Every child in the section has a
   * kept mark for every component, each within the component's maximum as it
   * stands now - a maximum lowered since a mark was kept is caught here.
   */
  async publish(userId: string, query: InternalSheetQuery): Promise<InternalSheetView> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const place = await this.place(client, query);
        await this.mayWrite(client, userId, place);
        const sheet = await this.openSheet(client, place);
        if (sheet.status === 'published') throw new ConflictException('These internal marks are already published.');

        const components = await this.components(client, sheet.scheme_id);
        const pupils = await this.pupils(client, place, sheet.id);
        const kept = await this.marks(client, sheet.id);
        const byKey = new Map(kept.map((m) => [key(m.component_id, m.student_id), m]));
        let missing = 0;
        for (const pupil of pupils) {
          for (const component of components) {
            const mark = byKey.get(key(component.id, pupil.id));
            if (!mark) {
              missing += 1;
              continue;
            }
            if (Number(mark.value) > component.maxMarks) {
              throw new UnprocessableEntityException(
                `${pupil.full_name}'s ${component.label} is ${Number(mark.value)}, more than its ${component.maxMarks}.`,
              );
            }
          }
        }
        if (missing) {
          throw new UnprocessableEntityException(
            `${missing === 1 ? 'One mark is' : `${missing} marks are`} still to be kept. Confirm, override or ` +
              'enter every mark before publishing.',
          );
        }

        await client.query(
          `UPDATE internal_sheet SET status = 'published', published_by_label = $2, published_at = now()
            WHERE id = $1`,
          [sheet.id, actorLabel()],
        );
        audit({
          action: 'internal_sheet.published',
          entityType: 'internal_sheet',
          entityId: sheet.id,
          branchId: place.branchId,
          summary: `${place.sectionName} ${place.subjectName}, ${place.termName}: published by the teacher, ${pupils.length} children`,
          before: { status: sheet.status },
          after: { status: 'published' },
        });
        return this.view(client, place, true);
      }),
    );
  }

  /**
   * published -> entering, for a fix, with a reason. The calculated marks
   * that were confirmed as they stood are let go, so the sheet shows the
   * figures now and the teacher confirms again; overrides and typed marks stay.
   */
  async recall(userId: string, body: RecallInternalSheet): Promise<InternalSheetView> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const place = await this.place(client, body);
        await this.mayWrite(client, userId, place);
        const sheet = await this.openSheet(client, place);
        if (sheet.status !== 'published') {
          throw new ConflictException('These internal marks are not published; nothing needs recalling.');
        }
        await client.query(
          `UPDATE internal_sheet
              SET status = 'entering', published_by_label = NULL, published_at = NULL,
                  reopened_by_label = $2, reopened_at = now(), reopen_reason = $3,
                  reopen_count = reopen_count + 1
            WHERE id = $1`,
          [sheet.id, actorLabel(), body.reason],
        );
        const { rowCount } = await client.query(
          "DELETE FROM internal_mark WHERE sheet_id = $1 AND source = 'calculated'",
          [sheet.id],
        );
        audit({
          action: 'internal_sheet.recalled',
          entityType: 'internal_sheet',
          entityId: sheet.id,
          branchId: place.branchId,
          summary:
            `${place.sectionName} ${place.subjectName}, ${place.termName}: recalled for a fix; ` +
            `${rowCount ?? 0} calculated marks to confirm again`,
          reason: body.reason,
          before: { status: 'published' },
          after: { status: 'entering' },
        });
        return this.view(client, place, true);
      }),
    );
  }

  // -------------------------------------------------------------- reading

  private async view(client: PoolClient, place: Place, mayWrite: boolean): Promise<InternalSheetView> {
    const sheet = await this.findSheet(client, place);
    const schemeId = sheet?.scheme_id ?? (await this.schemeFor(client, place));
    const all = await this.components(client, schemeId, true);
    const components = all.filter((c) => c.kind !== 'exam');
    const pupils = await this.pupils(client, place, sheet?.id ?? null);
    const kept = sheet ? await this.marks(client, sheet.id) : [];
    const byKey = new Map(kept.map((m) => [key(m.component_id, m.student_id), m]));
    const calculated = await this.calculate(client, place, components, pupils.map((p) => p.id));
    const status = sheet?.status ?? 'entering';

    return {
      sheetId: sheet?.id ?? null,
      status,
      schemeId,
      sectionId: place.sectionId,
      sectionName: place.sectionName,
      subjectId: place.subjectId,
      subjectName: place.subjectName,
      termId: place.termId,
      termName: place.termName,
      from: place.from,
      to: place.to,
      components: components.map(
        (c): InternalComponent => ({
          id: c.id,
          label: c.label,
          kind: c.kind,
          maxMarks: c.maxMarks,
          rule: c.attendanceRule ?? c.homeworkRule,
        }),
      ),
      fromExams: all.filter((c) => c.kind === 'exam').map((c) => c.label),
      publishedBy: sheet?.published_by_label ?? null,
      publishedAt: sheet?.published_at?.toISOString() ?? null,
      reopenedBy: sheet?.reopened_by_label ?? null,
      reopenReason: sheet?.reopen_reason ?? null,
      reopenCount: sheet?.reopen_count ?? 0,
      writable: mayWrite && status === 'entering',
      rows: pupils.map((pupil) => {
        const cells = components.map((component): InternalCell => {
          const mark = byKey.get(key(component.id, pupil.id));
          const calc = component.kind === 'manual' ? null : (calculated.get(key(component.id, pupil.id)) ?? null);
          return {
            componentId: component.id,
            value: mark ? Number(mark.value) : null,
            source: mark?.source ?? null,
            inputs: mark?.inputs ?? null,
            reason: mark?.reason ?? null,
            enteredBy: mark?.entered_by_label ?? null,
            calculated: calc,
            changedSince:
              mark?.source === 'calculated' && calc !== null && calc.value !== Number(mark.value),
          };
        });
        const values = cells.map((c) => c.value);
        return {
          studentId: pupil.id,
          studentName: pupil.full_name,
          admissionNo: pupil.admission_no,
          cells,
          total: round(values.reduce<number>((sum, v) => sum + (v ?? 0), 0)),
          complete: values.every((v) => v !== null),
        };
      }),
    };
  }

  /**
   * The figure now, for each child and calculated component.
   *
   * Attendance: days present or late out of the days the register was taken
   * for the child, from the term's first day to its last or today - so a
   * child who joined mid-term is counted on their own days. Homework: the
   * section's work in the subject that fell due in the term and is past due;
   * completion is handed in (or marked) out of set, average is the mark over
   * scored work with work not handed in as nothing, so skipping homework
   * never raises it.
   */
  private async calculate(
    client: PoolClient,
    place: Place,
    components: SchemeComponent[],
    pupilIds: string[],
  ): Promise<Map<string, InternalCalculation>> {
    const out = new Map<string, InternalCalculation>();
    const wanted = components.filter((c) => c.kind === 'attendance' || c.kind === 'homework');
    if (!wanted.length || !pupilIds.length) return out;

    if (!place.from || !place.to) {
      for (const c of wanted) {
        for (const id of pupilIds) out.set(key(c.id, id), { value: null, inputs: null, note: place.windowNote });
      }
      return out;
    }

    const attendance = wanted.some((c) => c.kind === 'attendance')
      ? await client.query<{ student_id: string; marked: number; attended: number }>(
          `SELECT student_id,
                  count(DISTINCT attendance_date)::int AS marked,
                  count(DISTINCT attendance_date) FILTER (WHERE state IN ('present', 'late'))::int AS attended
             FROM attendance_mark
            WHERE student_id = ANY($1::uuid[]) AND attendance_date BETWEEN $2::date AND $3::date
            GROUP BY student_id`,
          [pupilIds, place.from, place.to],
        )
      : { rows: [] };
    const days = new Map(attendance.rows.map((r) => [r.student_id, r]));

    const homework = wanted.some((c) => c.kind === 'homework')
      ? await client.query<{ id: string; max_marks: number | null }>(
          `SELECT id, max_marks FROM homework
            WHERE section_id = $1 AND subject_id = $2 AND due_at <= now()
              AND (due_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $3::date AND $4::date`,
          [place.sectionId, place.subjectId, place.from, place.to],
        )
      : { rows: [] };
    const set = homework.rows;
    const submissions = set.length
      ? await client.query<{ homework_id: string; student_id: string; state: string; marks: string | null }>(
          `SELECT homework_id, student_id, state, marks FROM homework_submission
            WHERE homework_id = ANY($1::uuid[]) AND student_id = ANY($2::uuid[])`,
          [set.map((h) => h.id), pupilIds],
        )
      : { rows: [] };
    const handed = new Map<string, { state: string; marks: string | null }>();
    for (const s of submissions.rows) handed.set(key(s.homework_id, s.student_id), s);

    for (const component of wanted) {
      for (const pupilId of pupilIds) {
        out.set(
          key(component.id, pupilId),
          component.kind === 'attendance'
            ? attendanceMark(component, days.get(pupilId), place)
            : homeworkMark(component, set, (homeworkId) => handed.get(key(homeworkId, pupilId)), place),
        );
      }
    }
    return out;
  }

  // -------------------------------------------------------------- helpers

  private async place(client: PoolClient, query: InternalSheetQuery): Promise<Place> {
    const { rows: sections } = await client.query<{
      name: string;
      class_id: string;
      class_name: string;
      branch_id: string;
      academic_year: string;
    }>(
      `SELECT sec.name, sec.class_id, c.name AS class_name, c.branch_id, c.academic_year
         FROM section sec JOIN class c ON c.id = sec.class_id WHERE sec.id = $1`,
      [query.sectionId],
    );
    const section = sections[0];
    // Another school's section and none at all are one answer.
    if (!section) throw new ForbiddenException(NOT_PERMITTED);

    const { rows: subjects } = await client.query<{ name: string }>(
      `SELECT s.name FROM subject s JOIN class_subject cs ON cs.subject_id = s.id
        WHERE s.id = $1 AND cs.class_id = $2`,
      [query.subjectId, section.class_id],
    );
    if (!subjects[0]) throw new UnprocessableEntityException(`${section.class_name} does not take that subject.`);
    // The class takes it, but this section may not (S4-API-112).
    const { rowCount: dropped } = await client.query(
      'SELECT 1 FROM section_subject WHERE section_id = $1 AND subject_id = $2 AND NOT taken',
      [query.sectionId, query.subjectId],
    );
    if (dropped) {
      throw new UnprocessableEntityException(`${section.class_name}-${section.name} does not take ${subjects[0].name}.`);
    }

    const { rows: terms } = await client.query<{
      name: string;
      branch_id: string;
      academic_year: string;
      starts_on: string | null;
      ends_on: string | null;
    }>(
      `SELECT name, branch_id, academic_year, starts_on::text, ends_on::text FROM academic_term WHERE id = $1`,
      [query.termId],
    );
    const term = terms[0];
    if (!term || term.branch_id !== section.branch_id || term.academic_year !== section.academic_year) {
      throw new UnprocessableEntityException(`No such term for ${section.class_name} in ${section.academic_year}.`);
    }

    let from: string | null = null;
    let to: string | null = null;
    let windowNote: string | null = null;
    const today = indiaToday();
    if (!term.starts_on || !term.ends_on) {
      windowNote = `${term.name} has no dates yet. Give it a first and last day in Academic settings.`;
    } else if (term.starts_on > today) {
      windowNote = `${term.name} starts on ${term.starts_on}; there is nothing to count yet.`;
    } else {
      from = term.starts_on;
      to = term.ends_on < today ? term.ends_on : today;
    }

    return {
      sectionId: query.sectionId,
      sectionName: `${section.class_name}-${section.name}`,
      classId: section.class_id,
      branchId: section.branch_id,
      subjectId: query.subjectId,
      subjectName: subjects[0].name,
      termId: query.termId,
      termName: term.name,
      from,
      to,
      windowNote,
    };
  }

  private reach(client: PoolClient, userId: string, place: Place): Promise<PaperReach> {
    return paperReach(client, userId, { branchId: place.branchId, classId: place.classId, subjectId: place.subjectId });
  }

  private async mayWrite(client: PoolClient, userId: string, place: Place): Promise<void> {
    if (!writes(await this.reach(client, userId, place), place)) throw new ForbiddenException(NOT_PERMITTED);
  }

  /** The subject's own scheme for the class and term, or the class default. */
  private async schemeFor(client: PoolClient, place: Place): Promise<string> {
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM assessment_scheme
        WHERE class_id = $1 AND term_id = $2 AND (subject_id = $3 OR subject_id IS NULL)
        ORDER BY subject_id NULLS LAST LIMIT 1`,
      [place.classId, place.termId, place.subjectId],
    );
    const found = rows[0];
    if (!found) {
      throw new NotFoundException(
        `There is no assessment scheme for ${place.sectionName.split('-')[0]} in ${place.termName} yet. ` +
          'Set one in Settings, Academic, Assessment schemes.',
      );
    }
    return found.id;
  }

  private async findSheet(client: PoolClient, place: Place, lock = false): Promise<SheetRow | null> {
    const { rows } = await client.query<SheetRow>(
      `SELECT id, scheme_id, status, published_by_label, published_at, reopened_by_label, reopen_reason, reopen_count
         FROM internal_sheet WHERE section_id = $1 AND subject_id = $2 AND term_id = $3
         ${lock ? 'FOR UPDATE' : ''}`,
      [place.sectionId, place.subjectId, place.termId],
    );
    return rows[0] ?? null;
  }

  /** The sheet, made under the scheme in force on first use, locked for this transaction. */
  private async openSheet(client: PoolClient, place: Place): Promise<SheetRow> {
    const existing = await this.findSheet(client, place, true);
    if (existing) return existing;
    const schemeId = await this.schemeFor(client, place);
    await client.query(
      `INSERT INTO internal_sheet (tenant_id, branch_id, scheme_id, section_id, subject_id, term_id)
       VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
       ON CONFLICT (section_id, subject_id, term_id) DO NOTHING`,
      [place.branchId, schemeId, place.sectionId, place.subjectId, place.termId],
    );
    return (await this.findSheet(client, place, true))!;
  }

  private async components(client: PoolClient, schemeId: string, withExams = false): Promise<SchemeComponent[]> {
    const { rows } = await client.query<{
      id: string;
      label: string;
      kind: string;
      max_marks: string;
      attendance_rule: string | null;
      attendance_bands: { minPct: number; marks: number }[] | null;
      homework_rule: string | null;
    }>(
      `SELECT id, label, kind, max_marks, attendance_rule, attendance_bands, homework_rule
         FROM assessment_component
        WHERE scheme_id = $1 ${withExams ? '' : "AND kind <> 'exam'"}
        ORDER BY position`,
      [schemeId],
    );
    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      kind: r.kind,
      maxMarks: Number(r.max_marks),
      attendanceRule: r.attendance_rule,
      attendanceBands: r.attendance_bands,
      homeworkRule: r.homework_rule,
    }));
  }

  /** The section's children now, and anyone with a mark kept on the sheet who has since moved. */
  private async pupils(client: PoolClient, place: Place, sheetId: string | null): Promise<Pupil[]> {
    const { rows } = await client.query<Pupil>(
      `SELECT s.id, s.full_name, s.admission_no FROM student s
        WHERE (s.section_id = $1 AND s.status = 'enrolled')
           OR ($2::uuid IS NOT NULL AND EXISTS (SELECT 1 FROM internal_mark m WHERE m.sheet_id = $2 AND m.student_id = s.id))
        ORDER BY s.full_name, s.admission_no`,
      [place.sectionId, sheetId],
    );
    return rows;
  }

  private async marks(client: PoolClient, sheetId: string): Promise<MarkRow[]> {
    const { rows } = await client.query<MarkRow>(
      `SELECT component_id, student_id, value, source, inputs, reason, entered_by_label
         FROM internal_mark WHERE sheet_id = $1`,
      [sheetId],
    );
    return rows;
  }
}

/** Whoever teaches the subject to this section, or reaches it whole. */
function writes(reach: PaperReach, place: Place): boolean {
  return reach.whole || reach.department || reach.sectionIds.includes(place.sectionId);
}

/** What one entry keeps, or null to remove the mark. */
function decide(
  entry: InternalEntry,
  component: SchemeComponent,
  calc: InternalCalculation | null,
): { value: number; source: string; calculatedValue: number | null; inputs: Record<string, unknown> | null; reason: string | null } | null {
  const manual = component.kind === 'manual';
  const within = (value: number | undefined): number => {
    if (value === undefined) throw new UnprocessableEntityException(`A ${component.label} mark needs a value.`);
    if (value > component.maxMarks) {
      throw new UnprocessableEntityException(`A ${component.label} mark of ${value} is more than its ${component.maxMarks}.`);
    }
    return value;
  };

  switch (entry.action) {
    case 'clear':
      return null;
    case 'enter':
      if (!manual) throw new UnprocessableEntityException(`${component.label} is calculated: confirm or override it.`);
      return { value: within(entry.value), source: 'manual', calculatedValue: null, inputs: null, reason: null };
    case 'confirm':
      if (manual) throw new UnprocessableEntityException(`${component.label} is typed, not calculated.`);
      if (calc?.value == null) {
        throw new UnprocessableEntityException(
          `${component.label} cannot be worked out for this child: ${calc?.note ?? 'nothing to count'} Override it instead.`,
        );
      }
      return { value: calc.value, source: 'calculated', calculatedValue: calc.value, inputs: calc.inputs, reason: null };
    case 'override': {
      if (manual) throw new UnprocessableEntityException(`${component.label} is typed: enter it instead.`);
      if (!entry.reason || entry.reason.length < 3) {
        throw new UnprocessableEntityException(`Overriding ${component.label} needs a reason.`);
      }
      return {
        value: within(entry.value),
        source: 'override',
        calculatedValue: calc?.value ?? 0,
        inputs: calc?.inputs ?? { note: calc?.note ?? null },
        reason: entry.reason,
      };
    }
    default:
      throw new UnprocessableEntityException('Unknown action.');
  }
}

function attendanceMark(
  component: SchemeComponent,
  days: { marked: number; attended: number } | undefined,
  place: Place,
): InternalCalculation {
  if (!days?.marked) {
    return { value: null, inputs: null, note: 'No attendance was taken for this child in the term.' };
  }
  const pct = round((days.attended / days.marked) * 100);
  let value: number;
  if (component.attendanceRule === 'bands') {
    value = component.attendanceBands?.find((b) => pct >= b.minPct)?.marks ?? 0;
  } else {
    value = round((pct / 100) * component.maxMarks);
  }
  return {
    value,
    inputs: { daysPresent: days.attended, daysMarked: days.marked, pct, from: place.from, to: place.to },
    note: null,
  };
}

function homeworkMark(
  component: SchemeComponent,
  set: { id: string; max_marks: number | null }[],
  handIn: (homeworkId: string) => { state: string; marks: string | null } | undefined,
  place: Place,
): InternalCalculation {
  if (component.homeworkRule === 'average') {
    const scored = set.filter((h) => h.max_marks !== null);
    if (!scored.length) return { value: null, inputs: null, note: 'No scored homework fell due in the term.' };
    const shares = scored.map((h) => {
      const s = handIn(h.id);
      return s?.state === 'marked' && s.marks !== null ? Number(s.marks) / (h.max_marks as number) : 0;
    });
    const average = shares.reduce((a, b) => a + b, 0) / shares.length;
    return {
      value: round(Math.min(average, 1) * component.maxMarks),
      inputs: { scored: scored.length, averagePct: round(average * 100), from: place.from, to: place.to },
      note: null,
    };
  }
  if (!set.length) return { value: null, inputs: null, note: 'No homework fell due in the term.' };
  const handedIn = set.filter((h) => {
    const s = handIn(h.id);
    return s?.state === 'submitted' || s?.state === 'marked';
  }).length;
  return {
    value: round((handedIn / set.length) * component.maxMarks),
    inputs: { handedIn, set: set.length, from: place.from, to: place.to },
    note: null,
  };
}

function tally(entries: InternalEntry[]): string {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.action, (counts.get(e.action) ?? 0) + 1);
  return [...counts].map(([action, n]) => `${n} ${action}`).join(', ');
}

const key = (a: string, b: string): string => `${a}:${b}`;
const round = (n: number): number => Math.round(n * 100) / 100;

/** Today in India, where every school this serves keeps its calendar. */
function indiaToday(): string {
  return new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
}
