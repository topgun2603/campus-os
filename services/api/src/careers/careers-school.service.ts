import { randomBytes } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { ScopeService } from '../authz/scope.service';
import type { AuditRecorder } from '../database';
import { DatabaseService } from '../database/database.service';
import type { ObjectStream } from '../storage/storage.service';
import { FileStore, tenantOf } from '../storage/storage.service';
import { BOARDS, initialsOf, paletteOf, postingSlug } from './careers-board';
import { csvOf, fitOf, pipeline } from './careers-pipeline';
import type { ApplicantFilter, ApplicantSort, FitPosting } from './careers-pipeline';
import type { EducationEntry, ExperienceEntry, TrainingEntry } from './careers-profile';
import type {
  ApplicantDto,
  ApplicantListDto,
  ApplicantQuery,
  BulkMoveDto,
  BulkMoveResultDto,
  MoveApplicationDto,
  PostingDto,
  PostingListDto,
  SavePostingDto,
  SaveSchoolProfileDto,
  SchoolProfileDto,
} from './careers.dto';

interface PostingRow {
  id: string;
  branch_id: string;
  slug: string;
  status: string;
  title: string;
  role: string;
  family: string;
  subject: string | null;
  level: string | null;
  job_type: string;
  salary_min: number;
  salary_max: number;
  experience_min: number;
  experience_max: number | null;
  openings: number;
  perks: string[];
  urgent: boolean;
  mediums: string[];
  required_training: string[];
  campus_kind: string;
  pupils: string;
  perk_keys: string[];
  summary: string;
  about: string[];
  responsibilities: string[];
  requirements: string[];
  benefits: string[];
  hours: string;
  start_date: string;
  questions: PostingDto['questions'];
  closes_at: Date | null;
  published_at: Date | null;
  created_at: Date;
  taken_down_at: Date | null;
  taken_down_reason: string | null;
  applicants: string;
}

interface ApplicantRow {
  id: string;
  posting_id: string;
  status: string;
  submitted_at: Date;
  interview_at: Date | null;
  applicant_name: string;
  applicant_email: string | null;
  applicant_phone: string | null;
  applicant_headline: string;
  applicant_city: string;
  applicant_experience: number;
  applicant_subjects: string[];
  applicant_boards: string[];
  applicant_qualifications: string[];
  applicant_about: string;
  cover_note: string;
  expected_monthly: number | null;
  notice_days: number;
  answers: Record<string, string>;
  resume_file_name: string | null;
  has_photo: boolean;
  applicant_education: EducationEntry[];
  applicant_training: TrainingEntry[];
  applicant_experience_entries: ExperienceEntry[];
  applicant_gender: string | null;
  applicant_date_of_birth: string | null;
  applicant_languages: string[];
  applicant_skills: string[];
  applicant_preferred_cities: string[];
  applicant_relocate: boolean;
  applicant_current_monthly: number | null;
  applicant_highest_education: string | null;
  applicant_training_kinds: string[];
  applicant_current_school: string | null;
  applicant_current_title: string | null;
}

const POSTING_SELECT = `SELECT p.*, t.slug AS school_slug, t.name AS school_name, t.city AS school_city, t.board AS school_board,
         coalesce(sp.state, '') AS school_state,
         (SELECT count(*) FROM careers_application a WHERE a.posting_id = p.id AND a.status <> 'withdrawn') AS applicants
    FROM careers_posting p
    JOIN tenant t ON t.id = p.tenant_id
    LEFT JOIN careers_school_profile sp ON sp.tenant_id = p.tenant_id`;

const APPLICANT_COLUMNS = `id, posting_id, status, submitted_at, interview_at, applicant_name, applicant_email,
       applicant_phone, applicant_headline, applicant_city, applicant_experience, applicant_subjects,
       applicant_boards, applicant_qualifications, applicant_about, cover_note, expected_monthly,
       notice_days, answers, resume_file_name, photo_key IS NOT NULL AS has_photo, applicant_education,
       applicant_training, applicant_experience_entries, applicant_gender,
       to_char(applicant_date_of_birth, 'YYYY-MM-DD') AS applicant_date_of_birth, applicant_languages,
       applicant_skills, applicant_preferred_cities, applicant_relocate, applicant_current_monthly,
       applicant_highest_education, applicant_training_kinds, applicant_current_school,
       applicant_current_title`;

type PostingWithSchool = PostingRow & {
  school_slug: string;
  school_name: string;
  school_city: string | null;
  school_board: string | null;
  school_state: string;
};

const toPosting = (p: PostingWithSchool): PostingDto => {
  const board = p.school_board?.toLowerCase() ?? '';
  return {
    id: p.id,
    branchId: p.branch_id,
    // To a school it is a posting that closed and will not reopen, and takenDown says why.
    status: p.status === 'taken_down' ? 'closed' : p.status,
    applicants: Number(p.applicants),
    slug: p.slug,
    title: p.title,
    role: p.role,
    family: p.family,
    subject: p.subject,
    level: p.level,
    school: {
      slug: p.school_slug,
      name: p.school_name,
      city: p.school_city ?? '',
      state: p.school_state,
      board: (BOARDS as readonly string[]).includes(board) ? (board) : 'state',
      crest: { initials: initialsOf(p.school_name), palette: paletteOf(p.school_slug) },
    },
    type: p.job_type,
    salary: { minMonthly: p.salary_min, maxMonthly: p.salary_max },
    experience: { minYears: p.experience_min, maxYears: p.experience_max },
    openings: p.openings,
    postedAt: (p.published_at ?? p.created_at).toISOString(),
    closesAt: p.closes_at?.toISOString() ?? null,
    perks: p.perks,
    urgent: p.urgent,
    mediums: p.mediums,
    requiredTraining: p.required_training,
    campus: p.campus_kind,
    pupils: p.pupils,
    perkKeys: p.perk_keys,
    summary: p.summary,
    about: p.about,
    responsibilities: p.responsibilities,
    requirements: p.requirements,
    benefits: p.benefits,
    hours: p.hours,
    startDate: p.start_date,
    questions: p.questions,
    takenDown: p.taken_down_at ? { at: p.taken_down_at.toISOString(), reason: p.taken_down_reason ?? '' } : null,
  };
};

/**
 * The database's refusal to change a posting Realtime Schools took down (0269), as the
 * school hears it. The trigger is the one check, so a write that races the
 * take-down gets this answer too.
 */
async function unlessTakenDown<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if ((error as { constraint?: string }).constraint === 'careers_posting_taken_down') {
      throw new ConflictException({ statusCode: 409, message: 'Realtime Schools took this posting down. It cannot be changed or published again.', reason: 'taken_down' });
    }
    throw error;
  }
}

/** The query string, as the pipeline's filter. */
const filterOf = (q: ApplicantQuery): ApplicantFilter => ({
  status: q.status,
  q: q.q,
  minYears: q.minYears,
  maxYears: q.maxYears,
  training: q.training,
  education: q.education,
  employed: q.employed === undefined ? undefined : q.employed === 'true',
  maxNotice: q.maxNotice,
  inBand: q.inBand === 'true',
  city: q.city,
  relocate: q.relocate === 'true',
  board: q.board,
  subject: q.subject,
});

/**
 * A school's side of the network (S4-API-49): its postings and the people who
 * applied to them.
 *
 * Everything runs in the school's own tenant, so row level security answers for
 * other schools: a posting or application of theirs is simply not there. A
 * school reads an applicant only from the application, which holds what the
 * candidate chose to send; careers_candidate is out of its reach altogether.
 *
 * Inside the school, the guard walks a posting or application back to its campus,
 * and lists are narrowed to the campuses the caller's careers grant reaches.
 */
@Injectable()
export class CareersSchoolService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly store: FileStore,
  ) {}

  private async findPosting(client: PoolClient, id: string): Promise<PostingWithSchool> {
    const { rows } = await client.query<PostingWithSchool>(`${POSTING_SELECT} WHERE p.id = $1`, [id]);
    if (!rows[0]) throw new NotFoundException('No such posting.');
    return rows[0];
  }

  private checkBand(body: SavePostingDto): void {
    if (body.salaryMax < body.salaryMin) throw new UnprocessableEntityException('salaryMax must be at least salaryMin.');
    if (body.experienceMax != null && body.experienceMax < body.experienceMin) {
      throw new UnprocessableEntityException('experienceMax must be at least experienceMin.');
    }
  }

  async listPostings(tenantId: string, userId: string): Promise<PostingListDto> {
    const reach = await this.scope.branchReach(tenantId, userId);
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<PostingWithSchool>(
        `${POSTING_SELECT} WHERE $1::boolean OR p.branch_id = ANY($2::uuid[]) ORDER BY p.created_at DESC`,
        [reach.everyone, reach.branchIds],
      );
      return { items: rows.map(toPosting) };
    });
  }

  getPosting(id: string): Promise<PostingDto> {
    return this.db.withCurrentTenant(async (client) => toPosting(await this.findPosting(client, id)));
  }

  async createPosting(tenantId: string, userId: string, body: SavePostingDto): Promise<PostingDto> {
    this.checkBand(body);
    return this.db.mutate(async (client, audit) => {
      const school = await client.query<{ slug: string }>('SELECT slug FROM tenant WHERE id = $1', [tenantId]);
      const slug = postingSlug(body.title, school.rows[0]?.slug ?? 'school', randomBytes(3).toString('hex'));
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO careers_posting
           (tenant_id, branch_id, slug, title, role, family, subject, level, job_type, salary_min, salary_max,
            experience_min, experience_max, openings, perks, urgent, summary, about, responsibilities,
            requirements, benefits, hours, start_date, questions, closes_at, created_by,
            mediums, required_training, campus_kind, pupils, perk_keys)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
                 $21, $22, $23, $24::jsonb, $25, $26, $27, $28, $29, $30, $31)
         RETURNING id`,
        [
          tenantId,
          body.branchId,
          slug,
          body.title,
          body.role,
          body.family,
          body.subject ?? null,
          body.level ?? null,
          body.type,
          body.salaryMin,
          body.salaryMax,
          body.experienceMin,
          body.experienceMax ?? null,
          body.openings,
          body.perks ?? [],
          body.urgent ?? false,
          body.summary ?? '',
          body.about ?? [],
          body.responsibilities ?? [],
          body.requirements ?? [],
          body.benefits ?? [],
          body.hours ?? '',
          body.startDate ?? '',
          JSON.stringify(body.questions ?? []),
          body.closesAt ?? null,
          userId,
          body.mediums ?? ['english'],
          body.requiredTraining ?? [],
          body.campus ?? 'day',
          body.pupils ?? 'co_ed',
          body.perkKeys ?? [],
        ],
      );
      const id = rows[0]?.id as string;
      audit({
        action: 'careers_posting.drafted',
        entityType: 'careers_posting',
        entityId: id,
        branchId: body.branchId,
        summary: `Drafted the posting "${body.title}"`,
        after: { title: body.title, role: body.role, salaryMin: body.salaryMin, salaryMax: body.salaryMax },
      });
      return toPosting(await this.findPosting(client, id));
    });
  }

  /** A posting stays at its campus: moving one would move its applicants out of reach of who is hiring. */
  async updatePosting(id: string, body: SavePostingDto): Promise<PostingDto> {
    this.checkBand(body);
    return unlessTakenDown(() => this.db.mutate(async (client, audit) => {
      const before = await this.findPosting(client, id);
      if (before.status === 'closed') throw new ConflictException('A closed posting is reopened before it is changed.');
      if (before.branch_id !== body.branchId) throw new ConflictException('A posting stays at its campus. Close it and post again.');
      await client.query(
        `UPDATE careers_posting
            SET title = $2, role = $3, family = $4, subject = $5, level = $6, job_type = $7, salary_min = $8,
                salary_max = $9, experience_min = $10, experience_max = $11, openings = $12, perks = $13,
                urgent = $14, summary = $15, about = $16, responsibilities = $17, requirements = $18,
                benefits = $19, hours = $20, start_date = $21, questions = $22::jsonb, closes_at = $23,
                mediums = $24, required_training = $25, campus_kind = $26, pupils = $27, perk_keys = $28,
                updated_at = now()
          WHERE id = $1`,
        [
          id,
          body.title,
          body.role,
          body.family,
          body.subject ?? null,
          body.level ?? null,
          body.type,
          body.salaryMin,
          body.salaryMax,
          body.experienceMin,
          body.experienceMax ?? null,
          body.openings,
          body.perks ?? [],
          body.urgent ?? false,
          body.summary ?? '',
          body.about ?? [],
          body.responsibilities ?? [],
          body.requirements ?? [],
          body.benefits ?? [],
          body.hours ?? '',
          body.startDate ?? '',
          JSON.stringify(body.questions ?? []),
          body.closesAt ?? null,
          body.mediums ?? ['english'],
          body.requiredTraining ?? [],
          body.campus ?? 'day',
          body.pupils ?? 'co_ed',
          body.perkKeys ?? [],
        ],
      );
      audit({
        action: 'careers_posting.updated',
        entityType: 'careers_posting',
        entityId: id,
        branchId: before.branch_id,
        summary: `Changed the posting "${body.title}"`,
        before: { title: before.title, salaryMin: before.salary_min, salaryMax: before.salary_max },
        after: { title: body.title, salaryMin: body.salaryMin, salaryMax: body.salaryMax },
      });
      return toPosting(await this.findPosting(client, id));
    }));
  }

  /**
   * Publish a draft or reopen a closed posting. A closed posting cannot be
   * changed, so one whose closing date has passed is reopened with a new date
   * here (S4-API-54, owner 2026-11-08), or it could never come back.
   */
  publishPosting(id: string, closesAt?: string): Promise<PostingDto> {
    const newClose = closesAt ? new Date(closesAt) : null;
    if (newClose && newClose.getTime() <= Date.now()) {
      throw new UnprocessableEntityException('The new closing date must be in the future.');
    }
    return unlessTakenDown(() => this.db.mutate(async (client, audit) => {
      const before = await this.findPosting(client, id);
      const closes = newClose ?? before.closes_at;
      if (closes && closes.getTime() <= Date.now()) {
        throw new ConflictException({
          statusCode: 409,
          message: 'This posting’s closing date has passed. Give it a new one.',
          reason: 'closing_date_passed',
        });
      }
      const moved = newClose !== null && newClose.getTime() !== before.closes_at?.getTime();
      if (before.status !== 'published' || moved) {
        await client.query(
          `UPDATE careers_posting
              SET status = 'published', published_at = CASE WHEN status = 'published' THEN published_at ELSE now() END,
                  closed_at = NULL, closes_at = $2, updated_at = now()
            WHERE id = $1`,
          [id, closes],
        );
        audit({
          action: before.status === 'closed' ? 'careers_posting.reopened' : before.status === 'published' ? 'careers_posting.closing_date_moved' : 'careers_posting.published',
          entityType: 'careers_posting',
          entityId: id,
          branchId: before.branch_id,
          summary:
            before.status === 'closed'
              ? `Reopened the posting "${before.title}"`
              : before.status === 'published'
                ? `Moved the closing date of "${before.title}"`
                : `Published the posting "${before.title}"`,
          before: { status: before.status, closesAt: before.closes_at?.toISOString() ?? null },
          after: { status: 'published', closesAt: closes?.toISOString() ?? null },
        });
      } else {
        audit({ action: 'careers_posting.publish_repeated', entityType: 'careers_posting', entityId: id, branchId: before.branch_id, summary: 'Already published' });
      }
      return toPosting(await this.findPosting(client, id));
    }));
  }

  closePosting(id: string): Promise<PostingDto> {
    return unlessTakenDown(() => this.db.mutate(async (client, audit) => {
      const before = await this.findPosting(client, id);
      if (before.status !== 'closed') {
        await client.query(`UPDATE careers_posting SET status = 'closed', closed_at = now(), updated_at = now() WHERE id = $1`, [id]);
        audit({
          action: 'careers_posting.closed',
          entityType: 'careers_posting',
          entityId: id,
          branchId: before.branch_id,
          summary: `Closed the posting "${before.title}"`,
          before: { status: before.status },
          after: { status: 'closed' },
        });
      } else {
        audit({ action: 'careers_posting.close_repeated', entityType: 'careers_posting', entityId: id, branchId: before.branch_id, summary: 'Already closed' });
      }
      return toPosting(await this.findPosting(client, id));
    }));
  }

  // ------------------------------------------------------------- applicants

  /** What the posting asks, and the school it is at: all the pipeline reads of it. */
  private fitPosting(p: PostingWithSchool): FitPosting {
    const posting = toPosting(p);
    return {
      subject: posting.subject,
      experienceMin: posting.experience.minYears,
      experienceMax: posting.experience.maxYears,
      salaryMax: posting.salary.maxMonthly,
      requiredTraining: posting.requiredTraining,
      city: posting.school.city,
      board: posting.school.board,
    };
  }

  /** An applicant as the application holds it, before its timeline and its fit. */
  private shape(a: ApplicantRow): Omit<ApplicantDto, 'timeline' | 'fit'> {
    return {
      id: a.id,
      postingId: a.posting_id,
      status: a.status,
      submittedAt: a.submitted_at.toISOString(),
      interviewAt: a.interview_at?.toISOString() ?? null,
      fullName: a.applicant_name,
      email: a.applicant_email,
      phone: a.applicant_phone,
      headline: a.applicant_headline,
      city: a.applicant_city,
      experienceYears: a.applicant_experience,
      subjects: a.applicant_subjects,
      boards: a.applicant_boards,
      qualifications: a.applicant_qualifications,
      about: a.applicant_about,
      coverNote: a.cover_note,
      expectedMonthly: a.expected_monthly,
      noticeDays: a.notice_days,
      answers: a.answers,
      education: a.applicant_education,
      training: a.applicant_training,
      experience: a.applicant_experience_entries,
      gender: a.applicant_gender,
      dateOfBirth: a.applicant_date_of_birth,
      languages: a.applicant_languages,
      skills: a.applicant_skills,
      preferredCities: a.applicant_preferred_cities,
      willingToRelocate: a.applicant_relocate,
      currentMonthly: a.applicant_current_monthly,
      currentSchool: a.applicant_current_school,
      currentTitle: a.applicant_current_title,
      highestEducation: a.applicant_highest_education,
      trainingKinds: a.applicant_training_kinds,
      resumeFileName: a.resume_file_name,
      hasPhoto: a.has_photo,
    };
  }

  /** Every step of each application, in one read. */
  private async withTimelines<T extends { id: string }>(client: PoolClient, shaped: T[]): Promise<(T & { timeline: ApplicantDto['timeline'] })[]> {
    if (shaped.length === 0) return [];
    const { rows } = await client.query<{ application_id: string; status: string; at: Date; note: string | null }>(
      'SELECT application_id, status, at, note FROM careers_application_step WHERE application_id = ANY($1::uuid[]) ORDER BY at, id',
      [shaped.map((a) => a.id)],
    );
    const steps = new Map<string, ApplicantDto['timeline']>();
    for (const s of rows) {
      const list = steps.get(s.application_id) ?? [];
      list.push({ status: s.status, at: s.at.toISOString(), note: s.note });
      steps.set(s.application_id, list);
    }
    return shaped.map((a) => ({ ...a, timeline: steps.get(a.id) ?? [] }));
  }

  private async toApplicants(client: PoolClient, rows: ApplicantRow[], posting: FitPosting): Promise<ApplicantDto[]> {
    const shaped = rows.map((r) => {
      const a = this.shape(r);
      return { ...a, fit: fitOf(a, posting) };
    });
    return this.withTimelines(client, shaped);
  }

  private async toApplicant(client: PoolClient, a: ApplicantRow): Promise<ApplicantDto> {
    const posting = this.fitPosting(await this.findPosting(client, a.posting_id));
    return (await this.toApplicants(client, [a], posting))[0] as ApplicantDto;
  }

  /** The posting's applicants, scored, filtered, sorted and counted. */
  private async pipelineOf(client: PoolClient, postingId: string, query: ApplicantQuery) {
    const posting = await this.findPosting(client, postingId);
    const { rows } = await client.query<ApplicantRow>(
      `SELECT ${APPLICANT_COLUMNS} FROM careers_application
        WHERE posting_id = $1 AND tenant_id = app_current_tenant_id()
        ORDER BY submitted_at DESC`,
      [postingId],
    );
    const result = pipeline(rows.map((r) => this.shape(r)), this.fitPosting(posting), filterOf(query), (query.sort ?? 'fit') as ApplicantSort);
    return { posting, result };
  }

  listApplicants(postingId: string, query: ApplicantQuery): Promise<ApplicantListDto> {
    return this.db.withCurrentTenant(async (client) => {
      const { result } = await this.pipelineOf(client, postingId, query);
      return { items: await this.withTimelines(client, result.items), total: result.total, matching: result.matching, facets: result.facets };
    });
  }

  /**
   * The applicants a hiring manager has narrowed to, as a spreadsheet. Personal
   * data leaves the system here, so it is a writer's act and it is recorded, with
   * the filters used and the count and nothing about who. Gender and date of birth
   * are not in it.
   */
  exportApplicants(postingId: string, query: ApplicantQuery): Promise<{ slug: string; csv: string }> {
    return this.db.mutate(async (client, audit) => {
      const { posting, result } = await this.pipelineOf(client, postingId, query);
      audit({
        action: 'careers_application.exported',
        entityType: 'careers_posting',
        entityId: postingId,
        branchId: posting.branch_id,
        summary: `Exported ${result.items.length} applicants of "${posting.title}"`,
        after: { postingId, count: result.items.length, filters: Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined)) },
      });
      const csv = csvOf(
        ['Name', 'Email', 'Phone', 'Current title', 'Current school', 'Years', 'Highest education', 'Training', 'City', 'Willing to relocate', 'Expected monthly', 'Notice days', 'Status', 'Applied on', 'Fit'],
        result.items.map((a) => [
          a.fullName,
          a.email,
          a.phone,
          a.currentTitle,
          a.currentSchool,
          a.experienceYears,
          a.highestEducation,
          a.trainingKinds.join('; '),
          a.city,
          a.willingToRelocate ? 'Yes' : 'No',
          a.expectedMonthly,
          a.noticeDays,
          a.status,
          a.submittedAt.slice(0, 10),
          a.fit.score,
        ]),
      );
      return { slug: posting.slug, csv };
    });
  }

  /** Opening a new applicant tells them somebody looked: submitted becomes viewed, and only that. */
  getApplicant(id: string, role: { canWrite: boolean }): Promise<ApplicantDto> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<ApplicantRow & { branch_id: string }>(
        `SELECT ${APPLICANT_COLUMNS}, branch_id FROM careers_application WHERE id = $1 AND tenant_id = app_current_tenant_id()`,
        [id],
      );
      if (!rows[0]) throw new NotFoundException('No such application.');
      return { row: rows[0] };
    }).then(async ({ row }) => {
      if (row.status !== 'submitted' || !role.canWrite) {
        return this.db.withCurrentTenant((client) => this.toApplicant(client, row));
      }
      return this.db.mutate(async (client, audit) => {
        const moved = await client.query<ApplicantRow>(
          `UPDATE careers_application SET status = 'viewed', updated_at = now()
            WHERE id = $1 AND status = 'submitted' AND tenant_id = app_current_tenant_id()
            RETURNING ${APPLICANT_COLUMNS}`,
          [id],
        );
        audit({ action: 'careers_application.viewed', entityType: 'careers_application', entityId: id, branchId: row.branch_id, summary: 'Opened an application' });
        return this.toApplicant(client, moved.rows[0] ?? row);
      });
    });
  }

  /** One move, the same SQL and the same audit whether it is one application or a hundred. */
  private async applyMove(
    client: PoolClient,
    audit: AuditRecorder,
    current: { id: string; status: string; branch_id: string },
    body: Pick<MoveApplicationDto, 'status' | 'note' | 'interviewAt'>,
  ): Promise<ApplicantRow> {
    const { rows } = await client.query<ApplicantRow>(
      `UPDATE careers_application
          SET status = $2, status_note = $3, interview_at = $4, updated_at = now()
        WHERE id = $1 AND tenant_id = app_current_tenant_id()
        RETURNING ${APPLICANT_COLUMNS}`,
      [current.id, body.status, body.note ?? null, body.status === 'interview' ? body.interviewAt : null],
    );
    audit({
      action: 'careers_application.moved',
      entityType: 'careers_application',
      entityId: current.id,
      branchId: current.branch_id,
      summary: `Moved an application from ${current.status} to ${body.status}`,
      before: { status: current.status },
      after: { status: body.status },
    });
    return rows[0] as ApplicantRow;
  }

  async moveApplicant(id: string, body: MoveApplicationDto): Promise<ApplicantDto> {
    if (body.status === 'interview' && !body.interviewAt) {
      throw new UnprocessableEntityException('An interview needs a date and time.');
    }
    try {
      return await this.db.mutate(async (client, audit) => {
        const before = await client.query<{ id: string; status: string; branch_id: string }>(
          'SELECT id, status, branch_id FROM careers_application WHERE id = $1 AND tenant_id = app_current_tenant_id()',
          [id],
        );
        const current = before.rows[0];
        if (!current) throw new NotFoundException('No such application.');
        return this.toApplicant(client, await this.applyMove(client, audit, current, body));
      });
    } catch (error) {
      // The guard's refusal: hired and withdrawn do not move.
      if ((error as { code?: string }).code === '23514') throw new ConflictException('This application can no longer move.');
      throw error;
    }
  }

  /**
   * Several applications of one posting to the same place. All of them must be
   * this posting's, or none move. The guard's refusal of one (hired, withdrawn)
   * skips that one: a savepoint undoes its half-made move and the rest go on.
   */
  async moveApplicants(postingId: string, body: BulkMoveDto): Promise<BulkMoveResultDto> {
    if (body.status === 'interview' && !body.interviewAt) {
      throw new UnprocessableEntityException('An interview needs a date and time.');
    }
    return this.db.mutate(async (client, audit) => {
      const posting = await this.findPosting(client, postingId);
      const found = await client.query<{ id: string; status: string; branch_id: string }>(
        'SELECT id, status, branch_id FROM careers_application WHERE id = ANY($1::uuid[]) AND posting_id = $2 AND tenant_id = app_current_tenant_id()',
        [body.ids, postingId],
      );
      if (found.rows.length !== body.ids.length) throw new NotFoundException('Not every one of these is an application to this posting.');
      const byId = new Map(found.rows.map((r) => [r.id, r]));
      const moved: ApplicantRow[] = [];
      const skipped: BulkMoveResultDto['skipped'] = [];
      for (const id of body.ids) {
        await client.query('SAVEPOINT bulk_move');
        try {
          moved.push(await this.applyMove(client, audit, byId.get(id) as { id: string; status: string; branch_id: string }, body));
          await client.query('RELEASE SAVEPOINT bulk_move');
        } catch (error) {
          if ((error as { code?: string }).code !== '23514') throw error;
          await client.query('ROLLBACK TO SAVEPOINT bulk_move');
          skipped.push({ id, reason: (error as Error).message });
        }
      }
      return { moved: await this.toApplicants(client, moved, this.fitPosting(posting)), skipped };
    });
  }

  /**
   * The resume that went with an application. Read through the application, the
   * only way a school reaches it, and recorded: this is a stranger's personal
   * document leaving the system.
   */
  async openResume(id: string): Promise<{ fileName: string; contentType: string; object: ObjectStream }> {
    const found = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        resume_key: string | null;
        resume_file_name: string | null;
        resume_type: string | null;
        candidate_tenant_id: string;
        branch_id: string;
      }>(
        `SELECT resume_key, resume_file_name, resume_type, candidate_tenant_id, branch_id
           FROM careers_application WHERE id = $1 AND tenant_id = app_current_tenant_id()`,
        [id],
      );
      const row = rows[0];
      if (!row?.resume_key || !row.resume_file_name || !row.resume_type) throw new NotFoundException('No resume came with this application.');
      audit({ action: 'careers_application.resume_read', entityType: 'careers_application', entityId: id, branchId: row.branch_id, summary: 'Downloaded an applicant’s resume' });
      return row;
    });
    // The key's own tenant is the candidate's, never the school's. Checked here
    // as every read of the store checks a prefix.
    if (tenantOf(found.resume_key as string) !== found.candidate_tenant_id) throw new NotFoundException('No resume came with this application.');
    const object = (await this.store.open(found.resume_key as string, null));
    if (!object || 'unsatisfiable' in object) throw new NotFoundException('No resume came with this application.');
    return { fileName: found.resume_file_name as string, contentType: found.resume_type as string, object };
  }

  /**
   * The photograph that went with an application, as the resume is read: through
   * the application, in this school's tenant. Not audited per look; the board
   * draws it on every card, and a face is on the application the school was sent.
   */
  async openPhoto(id: string): Promise<ObjectStream> {
    const found = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ photo_key: string | null; candidate_tenant_id: string }>(
        `SELECT photo_key, candidate_tenant_id FROM careers_application WHERE id = $1 AND tenant_id = app_current_tenant_id()`,
        [id],
      );
      return rows[0];
    });
    if (!found?.photo_key || tenantOf(found.photo_key) !== found.candidate_tenant_id) throw new NotFoundException('No photo came with this application.');
    const object = await this.store.open(found.photo_key);
    if (!object) throw new NotFoundException('No photo came with this application.');
    return object;
  }

  // ---------------------------------------------------------- school profile

  getProfile(tenantId: string): Promise<SchoolProfileDto> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        tagline: string;
        about: string[];
        founded: number | null;
        students: number | null;
        staff: number | null;
        classes: string;
        address: string;
        state: string;
        facts: SchoolProfileDto['facts'];
      }>('SELECT tagline, about, founded, students, staff, classes, address, state, facts FROM careers_school_profile WHERE tenant_id = $1', [tenantId]);
      return rows[0] ?? { tagline: '', about: [], founded: null, students: null, staff: null, classes: '', address: '', state: '', facts: [] };
    });
  }

  saveProfile(tenantId: string, body: SaveSchoolProfileDto): Promise<SchoolProfileDto> {
    return this.db.mutate(async (client, audit) => {
      await client.query(
        `INSERT INTO careers_school_profile (tenant_id, tagline, about, founded, students, staff, classes, address, state, facts)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
         ON CONFLICT (tenant_id) DO UPDATE
           SET tagline = EXCLUDED.tagline, about = EXCLUDED.about, founded = EXCLUDED.founded,
               students = EXCLUDED.students, staff = EXCLUDED.staff, classes = EXCLUDED.classes,
               address = EXCLUDED.address, state = EXCLUDED.state, facts = EXCLUDED.facts, updated_at = now()`,
        [tenantId, body.tagline, body.about, body.founded ?? null, body.students ?? null, body.staff ?? null, body.classes, body.address, body.state, JSON.stringify(body.facts)],
      );
      audit({ action: 'careers_school_profile.saved', entityType: 'careers_school_profile', entityId: tenantId, summary: 'Changed what the school says about itself on the careers network' });
      return { ...body, founded: body.founded ?? null, students: body.students ?? null, staff: body.staff ?? null };
    });
  }
}
