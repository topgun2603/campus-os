import { Injectable, NotFoundException } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { ModuleUsageOverview, readModuleUsage, type SchoolModuleUsage, USAGE_BASIS, USAGE_WINDOW_DAYS } from './module-usage';

/** The window every component looks back over. */
export const ADOPTION_WINDOW_DAYS = 30;

/** At or above: healthy. At or above this and below the first: watch. Below: at risk. */
export const HEALTHY_FROM = 70;
export const WATCH_FROM = 40;

export const ADOPTION_COMPONENTS = ['logins', 'attendance', 'online_fees', 'homework'] as const;
export type AdoptionComponentKey = (typeof ADOPTION_COMPONENTS)[number];
export type AdoptionBand = 'healthy' | 'watch' | 'at_risk' | 'no_data';

export class AdoptionComponent {
  @ApiProperty({ enum: ADOPTION_COMPONENTS })
  key!: AdoptionComponentKey;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 0,
    maximum: 100,
    description: 'The component as a percentage, or null when the school has nothing to measure it against.',
  })
  score!: number | null;

  @ApiProperty({ description: 'The recorded count the score is made from (the top of the fraction).' })
  numerator!: number;

  @ApiProperty({ description: 'What it is a share of (the bottom of the fraction); 0 means no data.' })
  denominator!: number;

  @ApiProperty({ description: 'What the numbers count, in words.' })
  basis!: string;
}

export class SchoolAdoption {
  @ApiProperty({ format: 'uuid' })
  schoolId!: string;

  @ApiProperty()
  schoolName!: string;

  @ApiProperty()
  schoolSlug!: string;

  @ApiProperty({ description: 'A demo school the platform may reset.' })
  isSandbox!: boolean;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'The mean of the components that have data. Null when none do.',
  })
  score!: number | null;

  @ApiProperty({ enum: ['healthy', 'watch', 'at_risk', 'no_data'] })
  band!: AdoptionBand;

  @ApiProperty({ type: [AdoptionComponent] })
  components!: AdoptionComponent[];
}

export class AdoptionOverview {
  @ApiProperty({ description: 'Days looked back over.' })
  windowDays!: number;

  @ApiProperty({ format: 'date-time' })
  asOf!: string;

  @ApiProperty({
    description:
      'How the score is made: the mean of four components, each a share of something the school already ' +
      'recorded in the window. A component with nothing to measure is left out, not counted as zero.',
  })
  basis!: string;

  @ApiProperty({ type: [SchoolAdoption], description: 'Lowest score first; schools with no data last.' })
  items!: SchoolAdoption[];
}

const BASIS =
  `The mean of four components over the last ${ADOPTION_WINDOW_DAYS} days: sign-ins (active accounts that signed in), ` +
  'attendance (weekdays with a register marked), online fees (share of money collected through UPI, card or netbanking) ' +
  'and homework (sections that set any). A component with nothing to measure is left out, never counted as zero. ' +
  'Counted from what the school recorded; nothing is estimated.';

/** Schools measured at once: enough to be quick, few enough not to starve the pool. */
const CONCURRENCY = 6;

/**
 * Adoption health per school, from usage the system already records
 * (S4-API-22). No model and no invented figure: four ratios of recorded rows,
 * averaged, each shown. Every query runs inside the school's own tenant, so
 * a school's numbers are made of that school's rows alone.
 */
@Injectable()
export class AdoptionService {
  constructor(private readonly db: DatabaseService) {}

  async overview(): Promise<AdoptionOverview> {
    const schools = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ id: string; slug: string; name: string }>(
        'SELECT id, slug, name FROM app_platform_school_roster()',
      );
      return rows;
    });
    const items: SchoolAdoption[] = [];
    for (let i = 0; i < schools.length; i += CONCURRENCY) {
      const batch = schools.slice(i, i + CONCURRENCY);
      items.push(...(await Promise.all(batch.map((s) => this.measure(s.id, s.slug, s.name)))));
    }
    items.sort(
      (a, b) =>
        Number(a.score === null) - Number(b.score === null) ||
        (a.score ?? 0) - (b.score ?? 0) ||
        a.schoolName.localeCompare(b.schoolName),
    );
    return { windowDays: ADOPTION_WINDOW_DAYS, asOf: new Date().toISOString(), basis: BASIS, items };
  }

  async forSchool(schoolId: string): Promise<SchoolAdoption> {
    const found = await this.db.withTenant(schoolId, async (client) => {
      const { rows } = await client.query<{ slug: string; name: string; kind: string }>(
        'SELECT slug, name, kind FROM tenant WHERE id = app_current_tenant_id()',
      );
      return rows[0];
    });
    if (!found || found.kind !== 'school') throw new NotFoundException('No such school.');
    return this.measure(schoolId, found.slug, found.name);
  }

  /**
   * Module usage per school (S4-PLT-40): each school read inside its own
   * transaction, a few at a time, as the scores above are.
   */
  async moduleUsage(): Promise<ModuleUsageOverview> {
    const schools = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ id: string; name: string }>('SELECT id, name FROM app_platform_school_roster()');
      return rows;
    });
    const items: SchoolModuleUsage[] = [];
    for (let i = 0; i < schools.length; i += CONCURRENCY) {
      const batch = schools.slice(i, i + CONCURRENCY);
      items.push(...(await Promise.all(batch.map((s) => this.db.withTenant(s.id, (client) => readModuleUsage(client, s.id, s.name))))));
    }
    const unusedOf = (s: SchoolModuleUsage) => s.modules.filter((m) => m.flag === 'unused').length;
    items.sort((a, b) => unusedOf(b) - unusedOf(a) || a.schoolName.localeCompare(b.schoolName));
    return {
      windowDays: USAGE_WINDOW_DAYS,
      asOf: new Date().toISOString(),
      basis: USAGE_BASIS,
      unused: items.reduce((n, s) => n + unusedOf(s), 0),
      daily: items.reduce((n, s) => n + s.modules.filter((m) => m.flag === 'daily').length, 0),
      items,
    };
  }

  private measure(schoolId: string, slug: string, name: string): Promise<SchoolAdoption> {
    return this.db.withTenant(schoolId, async (client) => {
      const sandbox = await client.query<{ is_sandbox: boolean }>(
        'SELECT is_sandbox FROM tenant WHERE id = app_current_tenant_id()',
      );
      const components = await readComponents(client);
      const scored = components.filter((c) => c.score !== null);
      const score = scored.length
        ? Math.round(scored.reduce((sum, c) => sum + (c.score ?? 0), 0) / scored.length)
        : null;
      return {
        schoolId,
        schoolName: name,
        schoolSlug: slug,
        isSandbox: sandbox.rows[0]?.is_sandbox ?? false,
        score,
        band: bandOf(score),
        components,
      };
    });
  }
}

export function bandOf(score: number | null): AdoptionBand {
  if (score === null) return 'no_data';
  if (score >= HEALTHY_FROM) return 'healthy';
  if (score >= WATCH_FROM) return 'watch';
  return 'at_risk';
}

/** A share, 0 to 100 and whole; null when there is nothing to be a share of. */
export function share(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.min(100, Math.round((numerator / denominator) * 100));
}

async function readComponents(client: PoolClient): Promise<AdoptionComponent[]> {
  const days = ADOPTION_WINDOW_DAYS;
  const { rows } = await client.query<{
    active_users: string;
    signed_in: string;
    students: string;
    marked_days: string;
    weekdays: string;
    paid_total: string;
    paid_online: string;
    sections: string;
    sections_with_homework: string;
  }>(
    `SELECT
       (SELECT count(*) FROM app_user WHERE status = 'active')                                    AS active_users,
       (SELECT count(DISTINCT s.user_id) FROM auth_session s
          JOIN app_user u ON u.id = s.user_id AND u.status = 'active'
         WHERE s.issued_at >= now() - make_interval(days => $1))                                  AS signed_in,
       (SELECT count(*) FROM student)                                                             AS students,
       (SELECT count(DISTINCT attendance_date) FROM attendance_mark
         WHERE attendance_date >= (now() - make_interval(days => $1))::date
           AND attendance_date <= current_date
           AND extract(isodow FROM attendance_date) < 6)                                          AS marked_days,
       (SELECT count(*) FROM generate_series((now() - make_interval(days => $1))::date, current_date, interval '1 day') d
         WHERE extract(isodow FROM d) < 6)                                                        AS weekdays,
       (SELECT coalesce(sum(amount_paise), 0) FROM payment
         WHERE status = 'succeeded' AND coalesce(paid_at, created_at) >= now() - make_interval(days => $1)) AS paid_total,
       (SELECT coalesce(sum(amount_paise), 0) FROM payment
         WHERE status = 'succeeded' AND method IN ('upi', 'card', 'netbanking')
           AND coalesce(paid_at, created_at) >= now() - make_interval(days => $1))                AS paid_online,
       (SELECT count(*) FROM section)                                                             AS sections,
       (SELECT count(DISTINCT section_id) FROM homework
         WHERE created_at >= now() - make_interval(days => $1))                                   AS sections_with_homework`,
    [days],
  );
  const r = rows[0]!;
  const n = (v: string): number => Number(v);

  // A number of rupees is shown as paise, whole: the bigint arrives as text.
  const paidTotal = n(r.paid_total);
  const paidOnline = n(r.paid_online);

  const components: AdoptionComponent[] = [
    {
      key: 'logins',
      numerator: n(r.signed_in),
      denominator: n(r.active_users),
      score: share(n(r.signed_in), n(r.active_users)),
      basis: `Active accounts that signed in, of all active accounts, in the last ${days} days.`,
    },
    {
      key: 'attendance',
      // With no pupils there is no register to mark, so there is nothing to measure.
      numerator: n(r.marked_days),
      denominator: n(r.students) > 0 ? n(r.weekdays) : 0,
      score: n(r.students) > 0 ? share(n(r.marked_days), n(r.weekdays)) : null,
      basis: `Weekdays with at least one attendance mark, of the weekdays in the last ${days} days.`,
    },
    {
      key: 'online_fees',
      numerator: paidOnline,
      denominator: paidTotal,
      score: share(paidOnline, paidTotal),
      basis: `Paise collected by UPI, card or netbanking, of all paise collected, in the last ${days} days.`,
    },
    {
      key: 'homework',
      numerator: n(r.sections_with_homework),
      denominator: n(r.sections),
      score: share(n(r.sections_with_homework), n(r.sections)),
      basis: `Sections that set homework, of all sections, in the last ${days} days.`,
    },
  ];
  return components;
}
