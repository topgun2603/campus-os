import { ApiProperty } from '@nestjs/swagger';
import type { PoolClient } from 'pg';
import { PLUG_IN_MODULE_KEYS, PLUG_IN_MODULES, type PlugInModuleKey } from '../platform/plug-in-modules';

/**
 * Module usage per school (S4-PLT-40, META-88): for each plug-in module a
 * school holds, who used it and how often over the last 30 days - counted
 * from the school's own audit trail, which every mutation already writes in
 * the same transaction (CLAUDE.md), and its sign-ins. No estimate: a module
 * nobody changed anything in has zero actions, and says so.
 *
 * An audit event belongs to a module by the first word of its action
 * (`attendance.marked` is Academics). The map below is the one place that
 * says which; an action it does not name is counted as the school's activity
 * but no module's, so a new action never inflates a module silently.
 */

export const USAGE_WINDOW_DAYS = 30;
/** Active on at least this many of the 30 days: "used daily". */
export const DAILY_FROM_DAYS = 20;

export const ACTION_MODULE: Readonly<Record<string, PlugInModuleKey>> = {
  // Administrative
  student: 'administrative', student_guardian: 'administrative', admission: 'administrative', staff: 'administrative',
  payroll: 'administrative', salary_component: 'administrative', leave: 'administrative', leave_type: 'administrative',
  role: 'administrative', role_grant: 'administrative', app_user: 'administrative', user: 'administrative',
  consent: 'administrative', support: 'administrative', alumni: 'administrative', donation: 'administrative',
  donations: 'administrative', family_link: 'administrative', family: 'administrative', guardian_link: 'administrative',
  guardian_link_code: 'administrative', guardian_access: 'administrative', certificate: 'administrative',
  approval: 'administrative', settings: 'administrative', branch: 'administrative', campus: 'administrative',
  school: 'administrative', data_request: 'administrative', person: 'administrative',
  // Academics
  attendance: 'academics', homework: 'academics', homework_file: 'academics', assignment_submission: 'academics',
  timetable: 'academics', substitution: 'academics', academic: 'academics', appraisal: 'academics',
  calendar: 'academics', ai_proposal: 'academics',
  // Examinations
  exam: 'examinations', exam_mark: 'examinations', exam_mark_sheet: 'examinations', exam_paper: 'examinations',
  exam_paper_item: 'examinations', grading_scale: 'examinations', question_bank_item: 'examinations',
  answer_sheet_scan: 'examinations',
  // Accounts
  fee: 'accounts', payment: 'accounts', invoice: 'accounts', invoice_series: 'accounts', mandate: 'accounts',
  settlement: 'accounts', tax: 'accounts',
  // The rest, one word each
  library: 'library',
  inventory: 'inventory',
  hostel: 'hostel', facilities: 'hostel',
  event: 'events',
  chat_channel: 'communication', chat_message: 'communication', chat_attachment: 'communication',
  notification: 'communication', announcement: 'communication', sms: 'communication', user_notice: 'communication',
  whatsapp_template: 'communication',
  course: 'learning', content: 'learning', course_order: 'learning', course_entitlement: 'learning',
  course_discussion: 'learning', course_credit_note: 'learning', practice_set: 'learning', practice: 'learning',
  quiz_attempt: 'learning', learner: 'learning',
  transport: 'transport',
  vendor: 'store', vendor_sku: 'store', store_order: 'store',
};

export type UsageFlag = 'unused' | 'daily' | null;

export class ModuleUsage {
  @ApiProperty({ enum: PLUG_IN_MODULE_KEYS }) key!: PlugInModuleKey;
  @ApiProperty({ description: 'The school can reach it now: its products or plan, and its own switches.' }) held!: boolean;
  @ApiProperty({ description: `Audited actions in the module, last ${USAGE_WINDOW_DAYS} days.` }) actions!: number;
  @ApiProperty({ description: 'People who did something in it in the last 7 days.' }) weeklyUsers!: number;
  @ApiProperty({ description: `People who did something in it in the last ${USAGE_WINDOW_DAYS} days.` }) users!: number;
  @ApiProperty({ description: `Days with any action, of the last ${USAGE_WINDOW_DAYS}.` }) activeDays!: number;
  @ApiProperty({ format: 'date-time', nullable: true, type: String }) lastUsedAt!: string | null;
  @ApiProperty({
    enum: ['unused', 'daily'],
    nullable: true,
    description: `unused: held, and no action in ${USAGE_WINDOW_DAYS} days (an upsell or churn sign). daily: active on ${DAILY_FROM_DAYS} or more of them.`,
  })
  flag!: UsageFlag;
}

export class SchoolModuleUsage {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ description: `Active accounts that signed in, last ${USAGE_WINDOW_DAYS} days.` }) signedIn!: number;
  @ApiProperty({ description: 'Active accounts.' }) accounts!: number;
  @ApiProperty({ type: [ModuleUsage], description: 'Every plug-in module that has permission keys today.' })
  modules!: ModuleUsage[];
}

export class ModuleUsageOverview {
  @ApiProperty() windowDays!: number;
  @ApiProperty({ format: 'date-time' }) asOf!: string;
  @ApiProperty() basis!: string;
  @ApiProperty({ description: 'Held modules unused for the whole window, across schools.' }) unused!: number;
  @ApiProperty({ description: 'Held modules used daily, across schools.' }) daily!: number;
  @ApiProperty({ type: [SchoolModuleUsage], description: 'Most unused modules first.' }) items!: SchoolModuleUsage[];
}

export const USAGE_BASIS =
  `Counted from each school's own audit trail over the last ${USAGE_WINDOW_DAYS} days: every change a person makes is ` +
  'recorded there, so actions are changes, not page views. Users are distinct people; weekly users the last 7 days. ' +
  `Unused: a module the school holds with no action in ${USAGE_WINDOW_DAYS} days. Daily: active on ${DAILY_FROM_DAYS} ` +
  'or more of those days. Sign-ins are active accounts that signed in.';

/** Modules that have permission keys today: the ones a school can hold, and so the ones measured. */
const MEASURED = PLUG_IN_MODULES.filter((m) => m.permissionKeys.length > 0);

/** The flag for a module's numbers. */
export function flagOf(held: boolean, actions: number, activeDays: number): UsageFlag {
  if (held && actions === 0) return 'unused';
  if (activeDays >= DAILY_FROM_DAYS) return 'daily';
  return null;
}

/**
 * One school's usage, read inside the school's own transaction: its audit
 * events, its sign-ins, and the gate it is subject to. Nothing of another
 * school can be counted, because nothing of another school is visible here.
 */
export async function readModuleUsage(client: PoolClient, schoolId: string, schoolName: string): Promise<SchoolModuleUsage> {
  const days = USAGE_WINDOW_DAYS;
  const { rows: events } = await client.query<{ word: string; actions: string; last_at: Date | null }>(
    `SELECT split_part(action, '.', 1) AS word, count(*) AS actions, max(occurred_at) AS last_at
       FROM audit_event
      WHERE tenant_id = app_current_tenant_id()
        AND occurred_at >= now() - make_interval(days => $1)
        AND actor_kind = 'user'
      GROUP BY 1`,
    [days],
  );
  // People and days are not additive across a module's words: read them as marks and count per module.
  const { rows: perModule } = await client.query<{ word: string; actor: string | null; day: string; recent: boolean }>(
    `SELECT DISTINCT split_part(action, '.', 1) AS word, actor_user_id AS actor,
            to_char((occurred_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
            occurred_at >= now() - interval '7 days' AS recent
       FROM audit_event
      WHERE tenant_id = app_current_tenant_id()
        AND occurred_at >= now() - make_interval(days => $1)
        AND actor_kind = 'user'`,
    [days],
  );
  const keys = MEASURED.flatMap((m) => m.permissionKeys);
  const { rows: gate } = await client.query<{ key: string; open: boolean }>(
    'SELECT k AS key, app_tenant_has_module(app_current_tenant_id(), k) AS open FROM unnest($1::text[]) k',
    [keys],
  );
  const open = new Set(gate.filter((g) => g.open).map((g) => g.key));
  const { rows: signIns } = await client.query<{ accounts: string; signed_in: string }>(
    `SELECT (SELECT count(*) FROM app_user WHERE status = 'active') AS accounts,
            (SELECT count(DISTINCT s.user_id) FROM auth_session s
               JOIN app_user u ON u.id = s.user_id AND u.status = 'active'
              WHERE s.issued_at >= now() - make_interval(days => $1)) AS signed_in`,
    [days],
  );

  const modules: ModuleUsage[] = MEASURED.map((m) => {
    const words = new Set(Object.entries(ACTION_MODULE).filter(([, k]) => k === m.key).map(([w]) => w));
    const mine = events.filter((e) => words.has(e.word));
    const marks = perModule.filter((p) => words.has(p.word));
    const actions = mine.reduce((s, e) => s + Number(e.actions), 0);
    const users = new Set(marks.filter((p) => p.actor).map((p) => p.actor)).size;
    const weeklyUsers = new Set(marks.filter((p) => p.actor && p.recent).map((p) => p.actor)).size;
    const activeDays = new Set(marks.map((p) => p.day)).size;
    const last = mine.reduce<Date | null>((latest, e) => (e.last_at && (!latest || e.last_at > latest) ? e.last_at : latest), null);
    const held = m.permissionKeys.some((k) => open.has(k));
    return {
      key: m.key,
      held,
      actions,
      weeklyUsers,
      users,
      activeDays,
      lastUsedAt: last ? last.toISOString() : null,
      flag: flagOf(held, actions, activeDays),
    };
  });

  return {
    schoolId,
    schoolName,
    signedIn: Number(signIns[0]?.signed_in ?? 0),
    accounts: Number(signIns[0]?.accounts ?? 0),
    modules,
  };
}
