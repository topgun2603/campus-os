import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type {
  AssignPlan,
  CreatePlan,
  Mrr,
  Plan,
  PlanChange,
  PlanList,
  PlanRef,
  TenantOverview,
  TenantRow,
  UpdatePlan,
} from './plans.dto';
import { ADDON_MODULES, isSchoolModule, SCHOOL_MODULES } from './school-modules';
import type { PlatformModule } from './platform-permission';
import {
  holdingAt,
  offeredModules,
  readModuleSwitches,
  readProductChanges,
  switchedOffAt,
  type ModuleSwitchRow,
  type ProductChangeRow,
} from './product-holdings';
import { PRODUCT_KEYS, PRODUCTS, type ProductKey } from './products';
import { perStudentPrice, readModulePrices, readPrices } from './products.service';
import type { PlugInModuleKey } from './plug-in-modules';

/** The platform's permission cell for schools and plans (0129). */
export const TENANTS_MODULE = 'platform_tenants' satisfies PlatformModule;

const PLAN_ENTITY = 'plan';
const CHANGE_ENTITY = 'tenant_plan_change';

/** How far ahead a plan change may be scheduled. A typo in the year is refused, not scheduled. */
export const HORIZON_DAYS = 366;
/** A request takes a moment to arrive; "now" typed a second ago is not the past. */
export const GRACE_MS = 60_000;

const MRR_BASIS =
  'Plan list prices for a year - enrolled students x the yearly price, or a monthly price x 12 - summed over ' +
  'the plan each school is on. It is not billing: no invoices, discounts, tax, trials or collections are included.';

interface PlanRow {
  id: string;
  key: string;
  name: string;
  monthly_paise: string;
  price_basis: 'per_school_month' | 'per_student_year';
  per_student_year_paise: string;
  student_cap: number | null;
  modules: string[];
  state: 'active' | 'retired';
  created_at: Date;
  updated_at: Date;
}

interface RosterRow {
  id: string;
  slug: string;
  name: string;
  created_at: Date;
  modules_enabled: string[] | null;
}

interface ChangeRow {
  school_id: string;
  plan_id: string;
  effective_from: Date;
}

const PLAN_COLUMNS =
  'p.id, p.key, p.name, p.monthly_paise, p.price_basis, p.per_student_year_paise, p.student_cap, p.modules, p.state, ' +
  'p.created_at, p.updated_at';

/**
 * Plans, putting a school on one, and the MRR that follows (S4-API-07).
 *
 * Everything written here lives in the platform tenant, so the ordinary tenant
 * policy is what keeps a school out: it reads zero rows. The two things that
 * must reach into schools - the roster, and "does this school hold data behind
 * this module" - go through SECURITY DEFINER functions that each return one
 * narrow thing (0128), and only after the controller has checked the caller
 * holds the platform_tenants cell.
 *
 * What a plan does is decided in one place, `app_tenant_has_module`, which the
 * permission check, /me and the grant lookups already ask. Nothing in this file
 * enforces a plan; it only writes the rows that gate reads.
 */
@Injectable()
export class PlansService {
  constructor(private readonly db: DatabaseService) {}

  // --------------------------------------------------------------- plans

  async listPlans(): Promise<PlanList> {
    return { items: await this.readPlans(), modules: [...SCHOOL_MODULES] };
  }

  async createPlan(body: CreatePlan): Promise<Plan> {
    const modules = cleanModules(body.modules);
    const id = await this.db.mutate(async (client, audit) => {
      const branchId = await platformBranch(client);
      const { rows } = await client
        .query<{ id: string }>(
          `INSERT INTO plan (tenant_id, branch_id, key, name, monthly_paise, student_cap, modules,
                             price_basis, per_student_year_paise)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6::jsonb, $7, $8)
           RETURNING id`,
          [
            branchId,
            body.key,
            body.name.trim(),
            body.monthlyPaise,
            body.studentCap ?? null,
            JSON.stringify(modules),
            body.priceBasis ?? 'per_school_month',
            body.perStudentYearPaise ?? 0,
          ],
        )
        .catch((error: unknown) => {
          if ((error as { constraint?: string }).constraint === 'plan_key_unique') {
            throw new ConflictException(`There is already a plan with the key "${body.key}".`);
          }
          throw error;
        });
      const created = rows[0];
      if (!created) throw new ConflictException('The plan could not be recorded.');
      audit({
        action: 'plan.created',
        entityType: PLAN_ENTITY,
        entityId: created.id,
        branchId,
        summary: `Created the plan ${body.name.trim()} (${body.key})`,
        after: {
          key: body.key,
          name: body.name.trim(),
          monthlyPaise: body.monthlyPaise,
          priceBasis: body.priceBasis ?? 'per_school_month',
          perStudentYearPaise: body.perStudentYearPaise ?? 0,
          studentCap: body.studentCap ?? null,
          modules,
        },
      });
      return created.id;
    });
    return this.readPlan(id);
  }

  async updatePlan(id: string, body: UpdatePlan): Promise<Plan> {
    const modules = body.modules === undefined ? undefined : cleanModules(body.modules);
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<PlanRow>(
        `SELECT ${PLAN_COLUMNS} FROM plan p WHERE p.id = $1 FOR UPDATE`,
        [id],
      );
      const before = rows[0];
      if (!before) throw new NotFoundException('No such plan.');

      const next = {
        name: body.name === undefined ? before.name : body.name.trim(),
        monthlyPaise: body.monthlyPaise ?? Number(before.monthly_paise),
        priceBasis: body.priceBasis ?? before.price_basis,
        perStudentYearPaise: body.perStudentYearPaise ?? Number(before.per_student_year_paise),
        studentCap: body.studentCap === undefined ? before.student_cap : body.studentCap,
        modules: modules ?? before.modules,
        state: body.state ?? before.state,
      };

      // Taking a module out of a plan closes it for every school on it, now.
      // The same rule as moving one school down: a school that holds data
      // behind it is not stranded without somebody saying so.
      const removed = before.modules.filter((m) => !next.modules.includes(m));
      if (removed.length > 0) {
        const stranded = new Set<string>();
        const roster = await readRoster(client);
        const { rows: onPlan } = await client.query<{ school_id: string }>(
          `SELECT school_id FROM (${IN_FORCE_NOW}) f WHERE f.plan_id = $1`,
          [id],
        );
        for (const { school_id } of onPlan) {
          const school = roster.find((r) => r.id === school_id);
          if (!school) continue;
          for (const module of removed) {
            if (!reachable(school.modules_enabled, module)) continue;
            if (await holdsData(client, school_id, module)) stranded.add(module);
          }
        }
        refuseUnlessAcknowledged([...stranded], body.acknowledgeClosedModules);
      }

      await client.query(
        `UPDATE plan
            SET name = $2, monthly_paise = $3, student_cap = $4, modules = $5::jsonb, state = $6,
                price_basis = $7, per_student_year_paise = $8
          WHERE id = $1`,
        [
          id,
          next.name,
          next.monthlyPaise,
          next.studentCap,
          JSON.stringify(next.modules),
          next.state,
          next.priceBasis,
          next.perStudentYearPaise,
        ],
      );
      audit({
        action: 'plan.updated',
        entityType: PLAN_ENTITY,
        entityId: id,
        summary: `Edited the plan ${next.name} (${before.key})`,
        before: {
          name: before.name,
          monthlyPaise: Number(before.monthly_paise),
          priceBasis: before.price_basis,
          perStudentYearPaise: Number(before.per_student_year_paise),
          studentCap: before.student_cap,
          modules: before.modules,
          state: before.state,
        },
        after: next,
      });
    });
    return this.readPlan(id);
  }

  // ------------------------------------------------------------- schools

  async overview(): Promise<TenantOverview> {
    return this.db.withCurrentTenant(async (client) => {
      const roster = await readRoster(client);
      const plans = await readPlanRows(client);
      const byId = new Map(plans.map((p) => [p.id, p]));
      const inForce = new Map((await client.query<ChangeRow>(IN_FORCE_NOW)).rows.map((c) => [c.school_id, c]));
      const next = new Map((await client.query<ChangeRow>(NEXT_SCHEDULED)).rows.map((c) => [c.school_id, c]));
      const last = new Map((await client.query<ChangeRow>(LATEST_OF_ALL)).rows.map((c) => [c.school_id, c]));

      const campusCounts = new Map(
        (
          await client.query<{ id: string; open_campuses: string; closed_campuses: string }>(
            'SELECT * FROM app_platform_school_campuses()',
          )
        ).rows.map((r) => [r.id, { open: Number(r.open_campuses), closed: Number(r.closed_campuses) }]),
      );
      const students = new Map(
        (await client.query<{ id: string; students: string }>('SELECT * FROM app_platform_school_students()')).rows.map(
          (r) => [r.id, Number(r.students)],
        ),
      );
      const yearly = (p: PlanRow | undefined, schoolId: string): number =>
        !p ? 0 : p.price_basis === 'per_student_year' ? (students.get(schoolId) ?? 0) * Number(p.per_student_year_paise) : Number(p.monthly_paise) * 12;
      // A school that holds products is gated by them, not its plan (0235).
      const productChanges = await readProductChanges(client);
      const switches = await readModuleSwitches(client);
      const now = new Date();
      // A school gated by products is counted at its products' list prices -
      // the same figure the products page shows - and not at its plan's
      // (S4-PLT-50): one school, one figure, on the same yearly basis.
      const money: ProductMoney = {
        changes: productChanges,
        switches,
        prices: await readPrices(client),
        modulePrices: await readModulePrices(client),
      };
      const items: TenantRow[] = roster.map((school) => {
        const current = inForce.get(school.id);
        const plan = current ? byId.get(current.plan_id) : undefined;
        const scheduled = next.get(school.id);
        const scheduledPlan = scheduled ? byId.get(scheduled.plan_id) : undefined;
        const holding = holdingAt(productChanges, school.id, now);
        const offered = offeredModules(
          holding,
          plan ? plan.modules : null,
          switchedOffAt(switches, school.id, now),
        );
        const open = SCHOOL_MODULES.filter(
          (m) => reachable(school.modules_enabled, m) && (!offered || offered.includes(m)),
        );
        return {
          id: school.id,
          slug: school.slug,
          name: school.name,
          createdAt: school.created_at.toISOString(),
          plan: plan ? ref(plan) : null,
          planSince: current ? current.effective_from.toISOString() : null,
          scheduled:
            scheduled && scheduledPlan
              ? { plan: ref(scheduledPlan), effectiveFrom: scheduled.effective_from.toISOString() }
              : null,
          modules: open,
          closedModules: SCHOOL_MODULES.filter((m) => !open.includes(m)),
          campuses: campusCounts.get(school.id)?.open ?? 0,
          closedCampuses: campusCounts.get(school.id)?.closed ?? 0,
          annualPaise: holding.byProducts
            ? productMonth(money, school.id, students.get(school.id) ?? 0, now).total * 12
            : yearly(plan, school.id),
          students: students.get(school.id) ?? 0,
          byProducts: holding.byProducts,
          products: PRODUCT_KEYS.filter((k) => holding.held.some((h) => h.key === k)),
        };
      });

      return { items, mrr: mrr(roster, plans, inForce, last, students, money) };
    });
  }

  /**
   * Puts a school on a plan from a moment.
   *
   * One transaction: the lock that makes two operators' changes to one school
   * take turns, the checks, the row, and the audit event. Refused, in order: a
   * school that is not one (404), a retired plan or a time that is not in the
   * coming year (422), a plan the school is already on at that moment or a
   * moment already taken (409), and a change that closes a module the school
   * holds data in without the operator naming it (409). Data is never deleted:
   * a closed module waits, unreachable, for the school to come back to a plan
   * that includes it.
   */
  async assign(schoolId: string, body: AssignPlan): Promise<PlanChange> {
    const me = caller();
    const requested = body.effectiveFrom === undefined ? null : new Date(body.effectiveFrom);
    if (requested && Number.isNaN(requested.getTime())) {
      throw new UnprocessableEntityException('effectiveFrom is not a time.');
    }
    if (requested && requested.getTime() < Date.now() - GRACE_MS) {
      throw new UnprocessableEntityException(
        'A plan cannot start in the past. Leave effectiveFrom out for now.',
      );
    }
    if (requested && requested.getTime() > Date.now() + HORIZON_DAYS * 86_400_000) {
      throw new UnprocessableEntityException('A plan change starts within a year.');
    }

    return this.db
      .mutate(async (client, audit) => {
        const branchId = await platformBranch(client);
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`plan_change:${schoolId}`]);

        const school = (await readRoster(client)).find((r) => r.id === schoolId);
        // The same answer whether it is not a school or does not exist.
        if (!school) throw new NotFoundException('No such school.');

        const { rows: planRows } = await client.query<PlanRow>(
          `SELECT ${PLAN_COLUMNS} FROM plan p WHERE p.id = $1`,
          [body.planId],
        );
        const plan = planRows[0];
        if (!plan) throw new NotFoundException('No such plan.');
        if (plan.state !== 'active') {
          throw new UnprocessableEntityException('That plan is retired. Put the school on an active plan.');
        }

        const { rows: when } = await client.query<{ at: Date }>('SELECT coalesce($1::timestamptz, clock_timestamp()) AS at', [
          requested,
        ]);
        // clock_timestamp, not now(): taken after the lock, so a change that queued behind
        // another sees it as already in force rather than starting before it.
        const at = when[0]!.at;

        const { rows: current } = await client.query<{ plan_id: string; modules: string[] }>(
          `SELECT c.plan_id, p.modules
             FROM tenant_plan_change c
             JOIN plan p ON p.tenant_id = c.tenant_id AND p.id = c.plan_id
            WHERE c.school_id = $1 AND c.effective_from <= $2
            ORDER BY c.effective_from DESC LIMIT 1`,
          [schoolId, at],
        );
        const before = current[0];
        if (before?.plan_id === plan.id) {
          throw new ConflictException(`The school is already on ${plan.name} at that moment.`);
        }

        // A school gated by products at that moment is not gated by its plan
        // (0235): moving the plan closes nothing it can reach.
        const byProducts = holdingAt(await readProductChanges(client, schoolId), schoolId, at).byProducts;
        const closed = SCHOOL_MODULES.filter(
          (m) =>
            !byProducts &&
            reachable(school.modules_enabled, m) &&
            (!before || before.modules.includes(m)) &&
            !plan.modules.includes(m),
        );
        const withData: string[] = [];
        for (const module of closed) if (await holdsData(client, schoolId, module)) withData.push(module);
        refuseUnlessAcknowledged(withData, body.acknowledgeClosedModules);

        const { rows } = await client.query<{ id: string; effective_from: Date }>(
          `INSERT INTO tenant_plan_change
             (tenant_id, branch_id, school_id, plan_id, effective_from, reason,
              acknowledged_modules, assigned_by, assigned_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6::jsonb, $7, $8)
           RETURNING id, effective_from`,
          [
            branchId,
            schoolId,
            plan.id,
            at,
            body.reason.trim(),
            JSON.stringify(withData),
            me.userId,
            me.label,
          ],
        );
        const made = rows[0];
        if (!made) throw new ConflictException('The plan change could not be recorded.');

        audit({
          action: 'tenant.plan_changed',
          entityType: CHANGE_ENTITY,
          entityId: made.id,
          branchId,
          summary: `Put ${school.name} on ${plan.name} from ${at.toISOString()}`,
          reason: body.reason.trim(),
          before: { planId: before?.plan_id ?? null },
          after: {
            schoolId,
            planId: plan.id,
            effectiveFrom: at.toISOString(),
            closedModules: closed,
            closedModulesWithData: withData,
          },
        });

        return {
          id: made.id,
          schoolId,
          plan: ref(plan),
          effectiveFrom: made.effective_from.toISOString(),
          closedModules: closed,
          closedModulesWithData: withData,
        };
      })
      .catch((error: unknown) => {
        // Two changes for one moment, sent at once: the second loses.
        if ((error as { constraint?: string }).constraint === 'tenant_plan_change_one_per_moment') {
          throw new ConflictException('Another plan change already starts for this school at that moment.');
        }
        throw error;
      });
  }

  // ---------------------------------------------------------------- reads

  private async readPlans(): Promise<Plan[]> {
    return this.db.withCurrentTenant(async (client) => {
      const plans = await readPlanRows(client);
      const { rows } = await client.query<{ plan_id: string; n: string }>(
        `SELECT f.plan_id, count(*) AS n FROM (${IN_FORCE_NOW}) f GROUP BY f.plan_id`,
      );
      const counts = new Map(rows.map((r) => [r.plan_id, Number(r.n)]));
      return plans.map((p) => toPlan(p, counts.get(p.id) ?? 0));
    });
  }

  private async readPlan(id: string): Promise<Plan> {
    const found = (await this.readPlans()).find((p) => p.id === id);
    if (!found) throw new NotFoundException('No such plan.');
    return found;
  }
}

// ------------------------------------------------------------------- queries

const IN_FORCE_NOW = `
  SELECT DISTINCT ON (c.school_id) c.school_id, c.plan_id, c.effective_from
    FROM tenant_plan_change c
   WHERE c.effective_from <= now()
   ORDER BY c.school_id, c.effective_from DESC`;

const NEXT_SCHEDULED = `
  SELECT DISTINCT ON (c.school_id) c.school_id, c.plan_id, c.effective_from
    FROM tenant_plan_change c
   WHERE c.effective_from > now()
   ORDER BY c.school_id, c.effective_from ASC`;

const LATEST_OF_ALL = `
  SELECT DISTINCT ON (c.school_id) c.school_id, c.plan_id, c.effective_from
    FROM tenant_plan_change c
   ORDER BY c.school_id, c.effective_from DESC`;

export async function readRoster(client: PoolClient): Promise<RosterRow[]> {
  const { rows } = await client.query<RosterRow>('SELECT * FROM app_platform_school_roster()');
  return rows;
}

async function readPlanRows(client: PoolClient): Promise<PlanRow[]> {
  const { rows } = await client.query<PlanRow>(`SELECT ${PLAN_COLUMNS} FROM plan p ORDER BY p.state, p.monthly_paise, p.key`);
  return rows;
}

export async function platformBranch(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    'SELECT id FROM branch WHERE tenant_id = app_current_tenant_id() ORDER BY created_at, id LIMIT 1',
  );
  const branch = rows[0];
  if (!branch) throw new ConflictException('The platform has no campus to file this under.');
  return branch.id;
}

export async function holdsData(client: PoolClient, schoolId: string, module: string): Promise<boolean> {
  const { rows } = await client.query<{ held: boolean }>('SELECT app_school_holds_data($1, $2) AS held', [
    schoolId,
    module,
  ]);
  return rows[0]?.held === true;
}

// ------------------------------------------------------------------- helpers

/** The school's own switch: NULL is every module. */
export const reachable = (enabled: string[] | null, module: string): boolean => enabled === null || enabled.includes(module);

function cleanModules(modules: readonly string[]): string[] {
  const addons = modules.filter((m) => (ADDON_MODULES as readonly string[]).includes(m));
  if (addons.length > 0) {
    throw new UnprocessableEntityException(
      `${addons.join(', ')} is an add-on, bought beside a plan and switched per school, not a module a plan includes.`,
    );
  }
  const unknown = modules.filter((m) => !isSchoolModule(m));
  if (unknown.length > 0) {
    throw new UnprocessableEntityException(
      `Not a school module: ${unknown.join(', ')}. A plan includes modules from the school matrix.`,
    );
  }
  return SCHOOL_MODULES.filter((m) => modules.includes(m));
}

/**
 * The downgrade rule, written down: REFUSED unless acknowledged, never
 * destructive.
 *
 * A change that closes a module the school holds data behind is refused with
 * 409 and the module list. The operator repeats it naming each module in
 * acknowledgeClosedModules, which is recorded on the change. The data is kept;
 * the module is unreachable (403 with a reason, absent from /me) until the
 * school is moved to a plan that includes it again. A read-only middle state
 * was rejected: the gate is a yes/no on the module and a half-open module
 * would need every route to know which of its verbs are reads.
 */
export function refuseUnlessAcknowledged(withData: readonly string[], acknowledged: readonly string[] | undefined): void {
  const missing = withData.filter((m) => !(acknowledged ?? []).includes(m));
  if (missing.length === 0) return;
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    code: 'closes_modules_with_data',
    message:
      `This closes ${missing.join(', ')}, which the school holds data in. The data is kept and ` +
      'comes back if the school returns to a plan with the module. Repeat the request with ' +
      'acknowledgeClosedModules to go ahead.',
    modules: missing,
  });
}

const ref = (p: PlanRow): PlanRef => ({ id: p.id, key: p.key, name: p.name, monthlyPaise: Number(p.monthly_paise) });

const toPlan = (p: PlanRow, schools: number): Plan => ({
  id: p.id,
  key: p.key,
  name: p.name,
  monthlyPaise: Number(p.monthly_paise),
  priceBasis: p.price_basis,
  perStudentYearPaise: Number(p.per_student_year_paise),
  studentCap: p.student_cap,
  modules: SCHOOL_MODULES.filter((m) => p.modules.includes(m)),
  state: p.state,
  schools,
  createdAt: p.created_at.toISOString(),
  updatedAt: p.updated_at.toISOString(),
});

function mrr(
  roster: readonly RosterRow[],
  plans: readonly PlanRow[],
  inForce: ReadonlyMap<string, ChangeRow>,
  latest: ReadonlyMap<string, ChangeRow>,
  students: ReadonlyMap<string, number> = new Map(),
  money: ProductMoney = { changes: [], switches: [], prices: new Map(), modulePrices: new Map() },
): Mrr {
  const byId = new Map(plans.map((p) => [p.id, p]));
  // What one school pays a month on a plan: the flat price, or - per student
  // per year - its enrolled students times the price, over twelve.
  const monthly = (planId: string, schoolId: string): number => {
    const p = byId.get(planId);
    if (!p) return 0;
    if (p.price_basis === 'per_student_year') {
      return Math.round(((students.get(schoolId) ?? 0) * Number(p.per_student_year_paise)) / 12);
    }
    return Number(p.monthly_paise);
  };
  // And a year, exactly: plans are sold per student per year (owner, 2026-11-01: "ARR is correct, not MRR").
  const annual = (planId: string, schoolId: string): number => {
    const p = byId.get(planId);
    if (!p) return 0;
    if (p.price_basis === 'per_student_year') return (students.get(schoolId) ?? 0) * Number(p.per_student_year_paise);
    return Number(p.monthly_paise) * 12;
  };
  const per = new Map<string, number>();
  const perAnnual = new Map<string, number>();
  let currentAnnual = 0;
  let afterAnnual = 0;
  const perPaise = new Map<string, number>();
  let current = 0;
  let after = 0;
  let onPlan = 0;
  let onProducts = 0;
  const today = new Date();
  // Far enough ahead that every scheduled product change and switch has landed.
  const someday = new Date(8.64e15);
  const productPer = new Map<ProductKey, { schools: number; students: number; paise: number }>(
    PRODUCT_KEYS.map((k) => [k, { schools: 0, students: 0, paise: 0 }]),
  );
  for (const school of roster) {
    const enrolled = students.get(school.id) ?? 0;
    // A school gated by products (0235) is counted at them, and its plan not at all.
    const byProducts = holdingAt(money.changes, school.id, today).byProducts;
    const byProductsLater = holdingAt(money.changes, school.id, someday).byProducts;
    if (byProducts) {
      onProducts += 1;
      const month = productMonth(money, school.id, enrolled, today);
      current += month.total;
      currentAnnual += month.total * 12;
      for (const [key, paise] of month.per) {
        const split = productPer.get(key)!;
        split.schools += 1;
        split.students += enrolled;
        split.paise += paise;
      }
    }
    if (byProductsLater) {
      const month = productMonth(money, school.id, enrolled, someday).total;
      after += month;
      afterAnnual += month * 12;
    }
    const now = byProducts ? undefined : inForce.get(school.id);
    if (now) {
      onPlan += 1;
      const paid = monthly(now.plan_id, school.id);
      current += paid;
      per.set(now.plan_id, (per.get(now.plan_id) ?? 0) + 1);
      perPaise.set(now.plan_id, (perPaise.get(now.plan_id) ?? 0) + paid);
      const year = annual(now.plan_id, school.id);
      currentAnnual += year;
      perAnnual.set(now.plan_id, (perAnnual.get(now.plan_id) ?? 0) + year);
    }
    const last = byProductsLater ? undefined : latest.get(school.id);
    if (last) {
      after += monthly(last.plan_id, school.id);
      afterAnnual += annual(last.plan_id, school.id);
    }
  }
  return {
    currentPaise: current,
    afterScheduledPaise: after,
    currentAnnualPaise: currentAnnual,
    afterScheduledAnnualPaise: afterAnnual,
    schoolsOnPlan: onPlan,
    schoolsOnProducts: onProducts,
    schoolsWithoutPlan: roster.length - onPlan - onProducts,
    byProduct: PRODUCT_KEYS.map((k) => {
      const split = productPer.get(k)!;
      return { productKey: k, name: PRODUCTS[k].name, ...split, annualPaise: split.paise * 12 };
    }),
    byPlan: plans
      .filter((p) => per.has(p.id))
      .map((p) => ({
        planId: p.id,
        key: p.key,
        name: p.name,
        schools: per.get(p.id) ?? 0,
        paise: perPaise.get(p.id) ?? 0,
        annualPaise: perAnnual.get(p.id) ?? 0,
      })),
    basis: MRR_BASIS,
  };
}

/** What the Schools page needs to count a product-gated school as the products page does. */
interface ProductMoney {
  changes: readonly ProductChangeRow[];
  switches: readonly ModuleSwitchRow[];
  prices: ReadonlyMap<ProductKey, number>;
  modulePrices: ReadonlyMap<PlugInModuleKey, number>;
}

/** A school's products for a month at a moment: per product held, students x (base + optional modules on). */
function productMonth(
  money: ProductMoney,
  schoolId: string,
  enrolled: number,
  at: Date,
): { total: number; per: Map<ProductKey, number> } {
  const off = switchedOffAt(money.switches, schoolId, at);
  const per = new Map<ProductKey, number>(
    holdingAt(money.changes, schoolId, at).held.map((h) => [
      h.key,
      enrolled * perStudentPrice(h.key, off, money.prices, money.modulePrices),
    ]),
  );
  return { total: [...per.values()].reduce((a, b) => a + b, 0), per };
}

export function caller(): { userId: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { userId: context.userId, label: `${context.actorLabel ?? 'An operator'} (platform)` };
}
