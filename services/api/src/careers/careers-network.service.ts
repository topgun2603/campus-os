import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { OpenTenant } from '../open/open-tenant';
import { BOARDS, initialsOf, paletteOf, searchJobs, statsOf, summaryOf } from './careers-board';
import type { ApplyQuestion, Board, Job, JobFilter, JobPage, JobSummary, SchoolRef } from './careers-board';

interface SchoolRow {
  tenant_id: string;
  slug: string;
  name: string;
  city: string | null;
  board: string | null;
  tagline: string;
  about: string[];
  founded: number | null;
  students: number | null;
  staff: number | null;
  classes: string;
  address: string;
  state: string;
  facts: { label: string; value: string }[];
}

interface OpenPostingRow {
  id: string;
  tenant_id: string;
  branch_id: string;
  slug: string;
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
  summary: string;
  about: string[];
  responsibilities: string[];
  requirements: string[];
  benefits: string[];
  hours: string;
  start_date: string;
  questions: ApplyQuestion[];
  closes_at: Date | null;
  published_at: Date;
  mediums: string[];
  required_training: string[];
  campus_kind: string;
  pupils: string;
  perk_keys: string[];
}

/** A job on the board, and which school's rows an application to it belongs in. */
export interface OpenJob extends Job {
  tenantId: string;
  branchId: string;
}

const PRODUCTION = /^(prod|production|live)$/i;
const ENV_NAME_VARS = ['NODE_ENV', 'APP_ENV', 'DEPLOY_ENV', 'DEPLOYMENT_ENV', 'ENVIRONMENT'] as const;

/** A sandbox school is a demo with invented children: on a laptop's board, never a real one. */
export const showsSandboxSchools = (env: NodeJS.ProcessEnv = process.env): boolean =>
  !ENV_NAME_VARS.some((name) => PRODUCTION.test(env[name]?.trim() ?? ''));

const boardOf = (raw: string | null): Board => {
  const board = raw?.toLowerCase();
  return (BOARDS as readonly string[]).includes(board ?? '') ? (board as Board) : 'state';
};

const refOf = (s: SchoolRow): SchoolRef => ({
  slug: s.slug,
  name: s.name,
  city: s.city ?? '',
  state: s.state,
  board: boardOf(s.board),
  crest: { initials: initialsOf(s.name), palette: paletteOf(s.slug) },
});

const jobOf = (p: OpenPostingRow, school: SchoolRow): OpenJob => ({
  tenantId: p.tenant_id,
  branchId: p.branch_id,
  id: p.id,
  slug: p.slug,
  title: p.title,
  role: p.role,
  family: p.family,
  subject: p.subject,
  level: p.level,
  school: refOf(school),
  type: p.job_type,
  salary: { minMonthly: p.salary_min, maxMonthly: p.salary_max },
  experience: { minYears: p.experience_min, maxYears: p.experience_max },
  openings: p.openings,
  postedAt: p.published_at.toISOString(),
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
});

/** The public part of an open job: which tenant it is in is ours to know. */
const publicJob = ({ tenantId: _tenantId, branchId: _branchId, ...job }: OpenJob): Job => job;

/**
 * The public board (S4-API-49): what anybody may read, across schools.
 *
 * Everything comes through the two definers of migration 0267, which return
 * only the public columns of what is on the network right now. The session they
 * run in is the open tenant's only because every query needs one; they answer
 * the same whoever asks.
 */
@Injectable()
export class CareersNetworkService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
  ) {}

  private async read(): Promise<{ schools: SchoolRow[]; jobs: OpenJob[] }> {
    const { tenantId } = await this.open.ids();
    const sandbox = showsSandboxSchools();
    return this.db.withTenant(tenantId, async (client) => {
      const schools = (await client.query<SchoolRow>('SELECT * FROM app_careers_schools($1)', [sandbox])).rows;
      const postings = (await client.query<OpenPostingRow>('SELECT * FROM app_careers_open_postings($1)', [sandbox])).rows;
      const bySchool = new Map(schools.map((s) => [s.tenant_id, s]));
      const jobs = postings.flatMap((p) => {
        const school = bySchool.get(p.tenant_id);
        return school ? [jobOf(p, school)] : [];
      });
      return { schools, jobs };
    });
  }

  async search(filter: JobFilter, limit: number): Promise<JobPage> {
    const { jobs } = await this.read();
    return searchJobs(jobs, filter, limit);
  }

  /** An open job with the tenant it belongs to, for filing an application. Null when it is not open. */
  async findOpen(slug: string): Promise<OpenJob | null> {
    const { jobs } = await this.read();
    return jobs.find((j) => j.slug === slug) ?? null;
  }

  async job(slug: string): Promise<Job> {
    const job = await this.findOpen(slug);
    if (!job) throw new NotFoundException('No such job.');
    return publicJob(job);
  }

  async schools(): Promise<{ items: (SchoolRef & { openJobs: number })[] }> {
    const { schools, jobs } = await this.read();
    return {
      items: schools.map((s) => ({ ...refOf(s), openJobs: jobs.filter((j) => j.tenantId === s.tenant_id).length })),
    };
  }

  async school(slug: string): Promise<Omit<SchoolRow, 'tenant_id' | 'slug' | 'name' | 'city' | 'board' | 'state'> & SchoolRef & { jobs: JobSummary[] }> {
    const { schools, jobs } = await this.read();
    const school = schools.find((s) => s.slug === slug);
    if (!school) throw new NotFoundException('No such school.');
    const mine = jobs.filter((j) => j.tenantId === school.tenant_id).sort((a, b) => b.postedAt.localeCompare(a.postedAt));
    return {
      ...refOf(school),
      tagline: school.tagline,
      about: school.about,
      founded: school.founded,
      students: school.students,
      staff: school.staff,
      classes: school.classes,
      address: school.address,
      facts: school.facts,
      jobs: mine.map(summaryOf),
    };
  }

  async stats(now = Date.now()): Promise<ReturnType<typeof statsOf>> {
    const { jobs } = await this.read();
    return statsOf(jobs, now);
  }
}
