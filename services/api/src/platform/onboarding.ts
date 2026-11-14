import { Controller, Get, Injectable, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { DatabaseService } from '../database/database.service';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';

/**
 * Where each school is in getting set up (owner, 2026-11-02, S4-PLT-26).
 *
 * Most schools that leave, leave in the first sixty days, and they leave
 * quietly: classes made, no children imported, nobody calls. Each step here is
 * done by evidence in the school's own data (migration 0224) and dated by its
 * first row, so a school is "stuck at fees for 12 days", not "opened 40 days
 * ago". Stuck means the next step has waited more than STUCK_AFTER_DAYS since
 * the last one moved.
 */
export const STUCK_AFTER_DAYS = 7;
/** The share of children with a parent linked, and of parents signed in, that counts as done. */
export const PARENTS_DONE_AT = 0.5;

export const STEPS = ['profile', 'classes', 'students', 'staff', 'fees', 'parents_linked', 'parents_active'] as const;
export type StepKey = (typeof STEPS)[number];

const STEP_NAMES: Record<StepKey, string> = {
  profile: 'School profile',
  classes: 'Classes and sections',
  students: 'Students',
  staff: 'Staff',
  fees: 'Fee structure',
  parents_linked: 'Parents linked',
  parents_active: 'Parents signed in',
};

export class OnboardingStep {
  @ApiProperty({ enum: STEPS }) key!: StepKey;
  @ApiProperty() name!: string;
  @ApiProperty() done!: boolean;
  @ApiProperty({ nullable: true, type: String, format: 'date-time', description: 'When the first evidence for it appeared.' }) at!: string | null;
  @ApiProperty({ nullable: true, type: Number, description: '0 to 1, for the steps measured as a share.' }) progress!: number | null;
  @ApiProperty({ description: 'The evidence, in words.' }) detail!: string;
}

export class OnboardingSchool {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ format: 'date-time' }) openedAt!: string;
  @ApiProperty() sandbox!: boolean;
  @ApiProperty({ type: [OnboardingStep] }) steps!: OnboardingStep[];
  @ApiProperty() done!: number;
  @ApiProperty() total!: number;
  @ApiProperty({ description: 'Every step done.' }) live!: boolean;
  @ApiProperty({ enum: STEPS, nullable: true, type: String }) nextStep!: StepKey | null;
  @ApiProperty({ format: 'date-time', description: 'When the last step moved, or the school opened.' }) waitingSince!: string;
  @ApiProperty() daysWaiting!: number;
  @ApiProperty() stuck!: boolean;
  @ApiProperty() daysSinceOpened!: number;
}

export class OnboardingSummary {
  @ApiProperty() schools!: number;
  @ApiProperty() live!: number;
  @ApiProperty() settingUp!: number;
  @ApiProperty() stuck!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'Median days from opening to the last step, over live schools.' }) medianDaysToLive!: number | null;
}

export class OnboardingBoard {
  @ApiProperty({ type: OnboardingSummary }) summary!: OnboardingSummary;
  @ApiProperty({ type: [OnboardingSchool], description: 'Stuck first, longest waiting first; then setting up; then live.' }) items!: OnboardingSchool[];
  @ApiProperty() stuckAfterDays!: number;
}

export interface OnboardingRow {
  id: string;
  name: string;
  status: string;
  opened_at: Date;
  is_sandbox: boolean;
  has_profile: boolean;
  classes: string | number;
  sections: string | number;
  first_class_at: Date | null;
  students: string | number;
  first_student_at: Date | null;
  staff: string | number;
  first_staff_at: Date | null;
  fee_structures: string | number;
  first_fee_at: Date | null;
  fee_drafts: string | number;
  students_linked: string | number;
  first_link_at: Date | null;
  parents: string | number;
  parents_signed_in: string | number;
  first_sign_in_at: Date | null;
}

const DAY = 86_400_000;
const istDay = (d: Date) => Math.floor((d.getTime() + 5.5 * 3_600_000) / DAY);
const pct = (n: number) => `${Math.round(n * 100)}%`;

/**
 * The fees step in words.
 *
 * In force, not "published": the fees screen's button is "Put in force", and a
 * school that priced every class was told it had published nothing (S4-PLT-72).
 * Drafts are named because they are the difference between "has not started"
 * and "one press from done".
 */
export function feesDetail(inForce: number, drafts: number): string {
  const many = (k: number, one: string, more: string) => `${k} ${k === 1 ? one : more}`;
  if (inForce > 0) return `${many(inForce, 'fee structure', 'fee structures')} in force.`;
  if (drafts > 0) return `${many(drafts, 'fee structure', 'fee structures')} drafted, none in force yet.`;
  return 'No fee structure yet.';
}

/** One school's checklist, from its evidence. Pure, so the rules are tested without a database. */
export function onboardingFor(row: OnboardingRow, now: Date = new Date()): OnboardingSchool {
  const n = (v: string | number) => Number(v);
  const students = n(row.students);
  const linked = students ? n(row.students_linked) / students : 0;
  const parents = n(row.parents);
  const active = parents ? n(row.parents_signed_in) / parents : 0;
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  const steps: OnboardingStep[] = [
    { key: 'profile', done: row.has_profile, at: null, progress: null, detail: row.has_profile ? 'Board and city are set.' : 'Board or city is missing.' },
    {
      key: 'classes',
      done: n(row.classes) > 0 && n(row.sections) > 0,
      at: iso(row.first_class_at),
      progress: null,
      detail: `${n(row.classes)} classes, ${n(row.sections)} sections.`,
    },
    { key: 'students', done: students > 0, at: iso(row.first_student_at), progress: null, detail: `${students} students.` },
    { key: 'staff', done: n(row.staff) > 0, at: iso(row.first_staff_at), progress: null, detail: `${n(row.staff)} staff.` },
    {
      key: 'fees',
      done: n(row.fee_structures) > 0,
      at: iso(row.first_fee_at),
      progress: null,
      detail: feesDetail(n(row.fee_structures), n(row.fee_drafts)),
    },
    {
      key: 'parents_linked',
      done: students > 0 && linked >= PARENTS_DONE_AT,
      at: iso(row.first_link_at),
      progress: students ? linked : null,
      detail: students ? `${n(row.students_linked)} of ${students} children have a parent linked (${pct(linked)}).` : 'No children yet.',
    },
    {
      key: 'parents_active',
      done: parents > 0 && active >= PARENTS_DONE_AT,
      at: iso(row.first_sign_in_at),
      progress: parents ? active : null,
      detail: parents ? `${n(row.parents_signed_in)} of ${parents} parents have signed in (${pct(active)}).` : 'No parents linked yet.',
    },
  ].map((s) => ({ ...s, key: s.key as StepKey, name: STEP_NAMES[s.key as StepKey] }));

  const done = steps.filter((s) => s.done).length;
  const live = done === steps.length;
  const moved = Math.max(row.opened_at.getTime(), ...steps.filter((s) => s.done && s.at).map((s) => Date.parse(s.at!)));
  const daysWaiting = Math.max(0, Math.floor((now.getTime() - moved) / DAY));
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    openedAt: row.opened_at.toISOString(),
    sandbox: row.is_sandbox,
    steps,
    done,
    total: steps.length,
    live,
    nextStep: steps.find((s) => !s.done)?.key ?? null,
    waitingSince: new Date(moved).toISOString(),
    daysWaiting,
    stuck: !live && daysWaiting > STUCK_AFTER_DAYS,
    // Calendar days in India: opened last night is "yesterday", not "today".
    daysSinceOpened: Math.max(0, istDay(now) - istDay(row.opened_at)),
  };
}

export function board(rows: OnboardingRow[], now: Date = new Date()): OnboardingBoard {
  const items = rows
    .map((r) => onboardingFor(r, now))
    .sort((a, b) => {
      const rank = (s: OnboardingSchool) => (s.stuck ? 0 : s.live ? 2 : 1);
      return rank(a) - rank(b) || b.daysWaiting - a.daysWaiting || a.name.localeCompare(b.name);
    });
  const toLive = items
    .filter((s) => s.live)
    .map((s) => Math.round((Date.parse(s.waitingSince) - Date.parse(s.openedAt)) / DAY))
    .sort((a, b) => a - b);
  return {
    summary: {
      schools: items.length,
      live: items.filter((s) => s.live).length,
      settingUp: items.filter((s) => !s.live && !s.stuck).length,
      stuck: items.filter((s) => s.stuck).length,
      medianDaysToLive: toLive.length ? toLive[Math.floor((toLive.length - 1) / 2)]! : null,
    },
    items,
    stuckAfterDays: STUCK_AFTER_DAYS,
  };
}

@Injectable()
export class OnboardingService {
  constructor(private readonly db: DatabaseService) {}

  async board(): Promise<OnboardingBoard> {
    const rows = await this.db.withCurrentTenant(async (client) =>
      (await client.query<OnboardingRow>('SELECT * FROM app_platform_onboarding()')).rows,
    );
    return board(rows);
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/onboarding', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getOnboardingBoard',
    summary: "Each school's setup checklist, from its own data, and who is stuck at which step",
    description: `A step is done by evidence and dated by its first row; stuck means the next step has waited more than ${STUCK_AFTER_DAYS} days.`,
  })
  @ApiOkResponse({ type: OnboardingBoard })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  get(): Promise<OnboardingBoard> {
    return this.onboarding.board();
  }
}
