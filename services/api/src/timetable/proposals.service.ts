import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { SolverClient } from './solver.client';
import type { SolverConflictRaw, SolverLesson, SolverProblem, SolverRule } from './solver.client';
import type {
  ProposalQuery,
  ProposalStatus,
  ProposedEntry,
  SolveTimetable,
  SolverConflict,
  TimetableProposal,
} from './timetable.dto';
import { explainConstraint, one } from './timetable.errors';

interface ProposalRow {
  id: string;
  branch_id: string;
  academic_year: string;
  status: ProposalStatus;
  outcome: 'optimal' | 'feasible';
  section_ids: string[];
  days: number[];
  entries: ProposedEntry[];
  objective: number | null;
  solve_ms: number;
  proposed_by_label: string | null;
  committed_by_label: string | null;
  committed_at: Date | null;
  created_at: Date;
}

const PROPOSAL_COLUMNS = `id, branch_id, academic_year, status, outcome, section_ids, days, entries,
  objective, solve_ms, proposed_by_label, committed_by_label, committed_at, created_at`;

const toProposal = (row: ProposalRow): TimetableProposal => ({
  id: row.id,
  branchId: row.branch_id,
  academicYear: row.academic_year,
  status: row.status,
  outcome: row.outcome,
  sectionIds: row.section_ids,
  days: row.days,
  entries: row.entries,
  objective: row.objective,
  solveMs: row.solve_ms,
  proposedBy: row.proposed_by_label,
  committedBy: row.committed_by_label,
  committedAt: row.committed_at ? row.committed_at.toISOString() : null,
  createdAt: row.created_at.toISOString(),
});

/** What a lesson is, with the names an explanation needs. */
interface PlannedLesson extends SolverLesson {
  label: string;
}

interface Names {
  sections: Map<string, string>;
  subjects: Map<string, string>;
  teachers: Map<string, string>;
}

const DEFAULT_DAYS = [1, 2, 3, 4, 5];
const DEFAULT_TIME_LIMIT = 10;

/**
 * "Re-solve timetable": the solver proposes, a person commits.
 *
 * solve() gathers the week's facts - the bell schedule, the sections, who
 * teaches what and how often, who is away, which rooms and teachers other
 * classes already hold - hands them to CP-SAT as ids, and writes what comes
 * back as a timetable_proposal. Nothing in the grid changes. commit() is the
 * human step: it replaces exactly the proposal's sections' lessons with the
 * proposal's, in one transaction, under the name of the person who pressed
 * the button, and the schema's own clash keys are the last word on whether
 * the week is still valid by then.
 *
 * A week that cannot be built is not a 500 and not a row. It is a 422 whose
 * body names the rules that collide, in the school's own names: "Ramesh Iyer
 * has 14 periods to teach and is free for 6."
 */
@Injectable()
export class ProposalsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly solver: SolverClient,
  ) {}

  async list(tenantId: string, query: ProposalQuery): Promise<TimetableProposal[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const params: unknown[] = [query.branchId];
      let year = '';
      if (query.academicYear) {
        params.push(query.academicYear);
        year = 'AND academic_year = $2';
      }
      const { rows } = await client.query<ProposalRow>(
        `SELECT ${PROPOSAL_COLUMNS} FROM timetable_proposal
          WHERE branch_id = $1 ${year}
          ORDER BY created_at DESC LIMIT 50`,
        params,
      );
      return rows.map(toProposal);
    });
  }

  async get(tenantId: string, id: string): Promise<TimetableProposal> {
    return this.db.withTenant(tenantId, async (client) =>
      toProposal(
        await one<ProposalRow>(
          client,
          `SELECT ${PROPOSAL_COLUMNS} FROM timetable_proposal WHERE id = $1`,
          [id],
          'No such proposal.',
        ),
      ),
    );
  }

  async solve(tenantId: string, body: SolveTimetable): Promise<TimetableProposal> {
    const days = [...new Set(body.days ?? DEFAULT_DAYS)].sort((a, b) => a - b);
    const timeLimitSeconds = body.timeLimitSeconds ?? DEFAULT_TIME_LIMIT;

    const facts = await this.db.withTenant(tenantId, (client) => gather(client, body, days));
    const problem: SolverProblem = {
      days,
      periodIds: facts.periodIds,
      lessons: facts.lessons.map(({ label: _label, ...lesson }) => lesson),
      teacherBlocks: facts.teacherBlocks,
      roomBlocks: facts.roomBlocks,
      maxPerDay: body.maxPerDay ?? 2,
      timeLimitSeconds,
    };

    const answer = await this.solver.solve(problem);

    if (answer.status === 'infeasible') {
      throw new UnprocessableEntityException({
        statusCode: 422,
        message: 'No timetable satisfies every rule. The current timetable is unchanged.',
        outcome: 'infeasible',
        conflicts: answer.conflicts.map((c) => explain(c, facts.lessons, facts.names)),
      });
    }
    if (answer.status === 'timeout') {
      throw new UnprocessableEntityException({
        statusCode: 422,
        message: `No timetable was found within ${timeLimitSeconds} seconds. That is not proof there is none: allow longer, or loosen a constraint.`,
        outcome: 'timeout',
        conflicts: [],
      });
    }

    const byLesson = new Map(facts.lessons.map((l) => [l.id, l]));
    const entries: ProposedEntry[] = answer.assignments.map((a) => {
      const lesson = byLesson.get(a.lessonId);
      if (!lesson) throw new Error(`The solver placed a lesson it was not given: ${a.lessonId}`);
      return {
        sectionId: lesson.sectionId,
        periodId: a.periodId,
        dayOfWeek: a.day,
        subjectId: lesson.subjectId,
        teacherStaffId: lesson.teacherId,
        room: lesson.room,
      };
    });

    const context = currentContext();
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<ProposalRow>(
        `INSERT INTO timetable_proposal
           (tenant_id, branch_id, academic_year, outcome, section_ids, days, request, entries,
            objective, solve_ms, proposed_by_user_id, proposed_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4::uuid[], $5::int[], $6, $7, $8, $9, $10, $11)
         RETURNING ${PROPOSAL_COLUMNS}`,
        [
          body.branchId,
          body.academicYear,
          answer.status,
          facts.sectionIds,
          days,
          JSON.stringify(problem),
          JSON.stringify(entries),
          answer.objective ?? null,
          Math.round(answer.wallSeconds * 1000),
          context?.userId ?? null,
          context?.actorLabel ?? null,
        ],
      );
      const proposal = toProposal(rows[0] as ProposalRow);
      audit({
        action: 'timetable.proposed',
        entityType: 'timetable_proposal',
        entityId: proposal.id,
        branchId: proposal.branchId,
        summary: `${entries.length} lessons for ${facts.sectionIds.length} sections, ${answer.status}`,
        after: {
          academicYear: proposal.academicYear,
          sectionIds: proposal.sectionIds,
          days,
          lessons: entries.length,
          outcome: proposal.outcome,
        },
      });
      return proposal;
    });
  }

  /**
   * Makes a proposal the grid.
   *
   * Replaces the proposal's sections' lessons on the proposal's days in this
   * year's bell schedule, and nothing else. Covers linked to a replaced lesson
   * keep their record and lose the link, which is the schema's design. A
   * clash with a lesson written since the proposal was made - another
   * section's teacher, a room taken - is refused by the schema's own keys and
   * rolls the whole commit back: half a new week is worse than the old one.
   */
  async commit(id: string): Promise<TimetableProposal> {
    const context = currentContext();
    return this.db.mutate(async (client, audit) => {
      const proposal = await one<ProposalRow>(
        client,
        `SELECT ${PROPOSAL_COLUMNS} FROM timetable_proposal WHERE id = $1 FOR UPDATE`,
        [id],
        'No such proposal.',
      );
      if (proposal.status !== 'proposed') {
        throw new ConflictException(
          proposal.status === 'superseded'
            ? 'Another proposal for these sections was committed after this one was made. Solve again.'
            : `That proposal is already ${proposal.status}.`,
        );
      }

      const { rowCount: removed } = await client.query(
        `DELETE FROM timetable_entry e
          USING period p
          WHERE p.id = e.period_id
            AND e.section_id = ANY($1::uuid[])
            AND e.day_of_week = ANY($2::int[])
            AND p.branch_id = $3 AND p.academic_year = $4`,
        [proposal.section_ids, proposal.days, proposal.branch_id, proposal.academic_year],
      );

      try {
        await client.query(
          `INSERT INTO timetable_entry
             (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id, room)
           SELECT app_current_tenant_id(), $1, x."sectionId", x."periodId", x."dayOfWeek",
                  x."subjectId", x."teacherStaffId", x.room
             FROM jsonb_to_recordset($2::jsonb)
               AS x("sectionId" uuid, "periodId" uuid, "dayOfWeek" int,
                    "subjectId" uuid, "teacherStaffId" uuid, room text)`,
          [proposal.branch_id, JSON.stringify(proposal.entries)],
        );
      } catch (error) {
        const explained = explainConstraint(error);
        if (explained instanceof ConflictException) {
          throw new ConflictException(
            `The grid has changed since this week was proposed: ${explained.message} Solve again.`,
          );
        }
        throw explained;
      }

      const label = context?.actorLabel ?? context?.userId ?? 'Unknown';
      const { rows } = await client.query<ProposalRow>(
        `UPDATE timetable_proposal
            SET status = 'committed', committed_by_user_id = $2, committed_by_label = $3,
                committed_at = now()
          WHERE id = $1
          RETURNING ${PROPOSAL_COLUMNS}`,
        [id, context?.userId ?? null, label],
      );

      // A proposal still waiting for any of the same sections was solved
      // against a grid that no longer exists. Committing it later would
      // quietly undo this one.
      const { rows: superseded } = await client.query<{ id: string }>(
        `UPDATE timetable_proposal SET status = 'superseded'
          WHERE status = 'proposed' AND id <> $1
            AND branch_id = $2 AND academic_year = $3 AND section_ids && $4::uuid[]
          RETURNING id`,
        [id, proposal.branch_id, proposal.academic_year, proposal.section_ids],
      );

      const committed = toProposal(rows[0] as ProposalRow);
      audit({
        action: 'timetable.committed',
        entityType: 'timetable_proposal',
        entityId: id,
        branchId: proposal.branch_id,
        summary: `${proposal.entries.length} lessons replaced ${removed ?? 0}`,
        before: { lessons: removed ?? 0, status: 'proposed' },
        after: {
          lessons: proposal.entries.length,
          status: 'committed',
          sectionIds: proposal.section_ids,
          days: proposal.days,
          superseded: superseded.map((r) => r.id),
        },
      });
      return committed;
    });
  }

  async discard(id: string): Promise<TimetableProposal> {
    return this.db.mutate(async (client, audit) => {
      const proposal = await one<ProposalRow>(
        client,
        `SELECT ${PROPOSAL_COLUMNS} FROM timetable_proposal WHERE id = $1 FOR UPDATE`,
        [id],
        'No such proposal.',
      );
      if (proposal.status !== 'proposed') {
        throw new ConflictException(`That proposal is already ${proposal.status}.`);
      }
      const { rows } = await client.query<ProposalRow>(
        `UPDATE timetable_proposal SET status = 'discarded' WHERE id = $1 RETURNING ${PROPOSAL_COLUMNS}`,
        [id],
      );
      audit({
        action: 'timetable.discarded',
        entityType: 'timetable_proposal',
        entityId: id,
        branchId: proposal.branch_id,
        before: { status: 'proposed' },
        after: { status: 'discarded' },
      });
      return toProposal(rows[0] as ProposalRow);
    });
  }
}

/**
 * Everything the solver needs, read in one transaction.
 *
 * Lessons come from the request when it names them, and otherwise from the
 * grid as it stands - "re-solve" keeps who teaches what and how often, and
 * moves only when. Teachers and rooms held by sections outside the solve are
 * passed as blocks, so a proposal for 8-A cannot put Mr. Iyer in 8-A while
 * he is in 9-C.
 */
async function gather(client: PoolClient, body: SolveTimetable, days: number[]) {
  const branch = await client.query('SELECT 1 FROM branch WHERE id = $1', [body.branchId]);
  if (!branch.rows.length) throw new NotFoundException('No such campus.');

  const { rows: periods } = await client.query<{ id: string }>(
    `SELECT id FROM period
      WHERE branch_id = $1 AND academic_year = $2 AND kind = 'teaching'
      ORDER BY starts_at`,
    [body.branchId, body.academicYear],
  );
  if (!periods.length) {
    throw new UnprocessableEntityException(
      `This campus has no teaching periods in ${body.academicYear}. Set up the bell schedule first.`,
    );
  }
  const periodIds = periods.map((p) => p.id);

  const { rows: sections } = await client.query<{
    id: string;
    class_id: string;
    label: string;
    room: string | null;
    active: boolean;
  }>(
    `SELECT sec.id, sec.class_id, c.name || '-' || sec.name AS label, sec.room,
            sec.active AND c.active AS active
       FROM section sec JOIN class c ON c.id = sec.class_id
      WHERE sec.branch_id = $1 AND c.academic_year = $2
        AND ($3::uuid[] IS NULL OR sec.id = ANY($3::uuid[]))`,
    [body.branchId, body.academicYear, body.sectionIds ?? null],
  );
  if (body.sectionIds) {
    const found = new Set(sections.map((s) => s.id));
    const missing = body.sectionIds.filter((id) => !found.has(id));
    if (missing.length) {
      throw new UnprocessableEntityException(
        `${missing.length === 1 ? 'A section' : `${missing.length} sections`} named here ` +
          `${missing.length === 1 ? 'is' : 'are'} not at this campus in ${body.academicYear}.`,
      );
    }
  }
  const inScope = sections.filter((s) => body.sectionIds || s.active);
  if (!inScope.length) {
    throw new UnprocessableEntityException(`This campus has no sections in ${body.academicYear}.`);
  }
  const sectionById = new Map(inScope.map((s) => [s.id, s]));
  const sectionIds = inScope.map((s) => s.id);

  const lessons: PlannedLesson[] = [];
  if (body.lessons) {
    const subjectIds = [...new Set(body.lessons.map((l) => l.subjectId))];
    const { rows: subjects } = await client.query<{ id: string; branch_id: string; academic_year: string }>(
      'SELECT id, branch_id, academic_year FROM subject WHERE id = ANY($1::uuid[])',
      [subjectIds],
    );
    const subjectById = new Map(subjects.map((s) => [s.id, s]));
    const { rows: planned } = await client.query<{ class_id: string; subject_id: string; periods_per_week: number | null }>(
      'SELECT class_id, subject_id, periods_per_week FROM class_subject WHERE subject_id = ANY($1::uuid[])',
      [subjectIds],
    );
    const weekly = new Map(planned.map((p) => [`${p.class_id}:${p.subject_id}`, p.periods_per_week]));

    body.lessons.forEach((plan, i) => {
      const section = sectionById.get(plan.sectionId);
      if (!section) {
        throw new UnprocessableEntityException(
          `Lesson ${i + 1} is for a section that is not part of this solve.`,
        );
      }
      const subject = subjectById.get(plan.subjectId);
      if (!subject || subject.branch_id !== body.branchId || subject.academic_year !== body.academicYear) {
        throw new UnprocessableEntityException(
          `Lesson ${i + 1} names a subject that is not this campus’s in ${body.academicYear}.`,
        );
      }
      const count = plan.periodsPerWeek ?? weekly.get(`${section.class_id}:${plan.subjectId}`) ?? null;
      if (!count) {
        throw new UnprocessableEntityException(
          `Lesson ${i + 1} (${section.label}) says nothing about how many periods a week it needs, ` +
            'and the class has no plan for that subject. Give periodsPerWeek.',
        );
      }
      lessons.push({
        id: `L${i + 1}`,
        sectionId: section.id,
        subjectId: plan.subjectId,
        teacherId: plan.teacherStaffId ?? null,
        room: plan.room?.trim() || section.room,
        periodsPerWeek: count,
        label: section.label,
      });
    });
  } else {
    // The grid as it stands, counted: same teacher, same subject, same room,
    // as many periods as it has now.
    const { rows: current } = await client.query<{
      section_id: string;
      subject_id: string | null;
      teacher_staff_id: string | null;
      room: string | null;
      n: string;
    }>(
      `SELECT e.section_id, e.subject_id, e.teacher_staff_id, e.room, count(*) AS n
         FROM timetable_entry e JOIN period p ON p.id = e.period_id
        WHERE e.section_id = ANY($1::uuid[]) AND e.day_of_week = ANY($2::int[])
          AND p.academic_year = $3
        GROUP BY 1, 2, 3, 4
        ORDER BY 1, 2, 3, 4`,
      [sectionIds, days, body.academicYear],
    );
    current.forEach((row, i) => {
      const section = sectionById.get(row.section_id);
      lessons.push({
        id: `L${i + 1}`,
        sectionId: row.section_id,
        subjectId: row.subject_id,
        teacherId: row.teacher_staff_id,
        room: row.room,
        periodsPerWeek: Number(row.n),
        label: section?.label ?? row.section_id,
      });
    });
  }
  if (!lessons.length) {
    throw new UnprocessableEntityException(
      'There is nothing to schedule: these sections have no lessons in the grid, and none were given.',
    );
  }

  // Who and what other sections already hold, this year, on these days.
  const { rows: held } = await client.query<{
    teacher_staff_id: string | null;
    room: string | null;
    day_of_week: number;
    period_id: string;
  }>(
    `SELECT e.teacher_staff_id, e.room, e.day_of_week, e.period_id
       FROM timetable_entry e JOIN period p ON p.id = e.period_id
      WHERE p.branch_id = $1 AND p.academic_year = $2
        AND e.day_of_week = ANY($3::int[])
        AND NOT (e.section_id = ANY($4::uuid[]))`,
    [body.branchId, body.academicYear, days, sectionIds],
  );

  const teacherBlocks: SolverProblem['teacherBlocks'] = (body.unavailable ?? [])
    .filter((u) => days.includes(u.dayOfWeek))
    .map((u) => ({ teacherId: u.teacherStaffId, day: u.dayOfWeek, periodId: u.periodId ?? null }));
  const roomBlocks: SolverProblem['roomBlocks'] = [];
  for (const h of held) {
    if (h.teacher_staff_id) {
      teacherBlocks.push({ teacherId: h.teacher_staff_id, day: h.day_of_week, periodId: h.period_id });
    }
    if (h.room) roomBlocks.push({ room: h.room, day: h.day_of_week, periodId: h.period_id });
  }

  const names = await namesFor(client, lessons);
  return { periodIds, sectionIds, lessons, teacherBlocks, roomBlocks, names };
}

async function namesFor(client: PoolClient, lessons: PlannedLesson[]): Promise<Names> {
  const subjectIds = [...new Set(lessons.map((l) => l.subjectId).filter((v): v is string => !!v))];
  const teacherIds = [...new Set(lessons.map((l) => l.teacherId).filter((v): v is string => !!v))];
  const { rows: subjects } = await client.query<{ id: string; name: string }>(
    'SELECT id, name FROM subject WHERE id = ANY($1::uuid[])',
    [subjectIds],
  );
  const { rows: teachers } = await client.query<{ id: string; full_name: string }>(
    'SELECT id, full_name FROM staff WHERE id = ANY($1::uuid[])',
    [teacherIds],
  );
  return {
    sections: new Map(lessons.map((l) => [l.sectionId, l.label])),
    subjects: new Map(subjects.map((s) => [s.id, s.name])),
    teachers: new Map(teachers.map((t) => [t.id, t.full_name])),
  };
}

/** One solver conflict, in the school's own names. */
function explain(raw: SolverConflictRaw, lessons: PlannedLesson[], names: Names): SolverConflict {
  const section = (id?: string) => (id && names.sections.get(id)) || 'a section';
  const subject = (id?: string) => (id && names.subjects.get(id)) || 'a subject';
  const teacher = (id?: string) => (id && names.teachers.get(id)) || 'a teacher';
  const room = (key?: string) => {
    const shown = lessons.find((l) => l.room && l.room.trim().toLowerCase() === key)?.room;
    return shown ?? key ?? 'a room';
  };

  const base = {
    kind: raw.kind,
    sectionId: raw.sectionId,
    teacherStaffId: raw.teacherId,
    subjectId: raw.subjectId,
    room: raw.room,
  };
  switch (raw.kind) {
    case 'teacher_overloaded':
      return {
        ...base,
        message: `${teacher(raw.teacherId)} has ${raw.needed} periods to teach and is free for ${raw.available}.`,
      };
    case 'section_overloaded':
      return {
        ...base,
        message: `${section(raw.sectionId)} needs ${raw.needed} periods a week and the week has ${raw.available}.`,
      };
    case 'room_overloaded':
      return {
        ...base,
        message: `${room(raw.room)} is needed for ${raw.needed} periods and is free for ${raw.available}.`,
      };
    case 'spacing':
      return {
        ...base,
        message:
          `${section(raw.sectionId)} needs ${raw.needed} periods of ${subject(raw.subjectId)}, and at ` +
          `${raw.maxPerDay} a day the week holds ${raw.available}.`,
      };
    default: {
      const rule = (r: SolverRule): string => {
        switch (r.kind) {
          case 'section':
            return `${section(r.sectionId)} has one lesson at a time`;
          case 'teacher':
            return `${teacher(r.teacherId)} teaches one lesson at a time`;
          case 'room':
            return `${room(r.room)} holds one lesson at a time`;
          case 'unavailable':
            return `${teacher(r.teacherId)} is away when asked`;
          case 'spacing':
            return `${section(r.sectionId)} takes ${subject(r.subjectId)} at most ${r.maxPerDay} times a day`;
          default:
            return 'every lesson is taught as often as planned';
        }
      };
      const rules = raw.rules ?? [];
      return {
        kind: 'combination',
        message: rules.length
          ? `These cannot all hold at once: ${rules.map(rule).join('; ')}.`
          : 'The lessons asked for cannot all be placed in the week.',
      };
    }
  }
}
