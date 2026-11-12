import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type {
  AssignPlan,
  CreatePlan,
  Mrr,
  Plan,
  PlanChange,
  PlanList,
  PackageApplied,
  PackageClosesModulesSchool,
  PlanRef,
  SchoolPackageApplied,
  TenantOverview,
  TenantRow,
  UpdatedPlan,
  UpdatePlan,
} from './plans.dto';
import { SCHOOL_MODULES } from './school-modules';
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
import { PRODUCT_KEYS, PRODUCTS, type ProductKey, UNDER_EVERY_PRODUCT } from './products';
import { perStudentPrice, readModulePrices, readPrices } from './products.service';
import { PLUG_IN_MODULES, type PlugInModuleKey } from './plug-in-modules';
import { cleanPackage, leftOut, packageModules, samePackage, type PlanPackage } from './plan-package';
import { changedKeys, planSchool, targetOf, type Moment, type SchoolPlan } from './package-edit';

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
  'the plan each school is on, each school once (ADR-0033); a school holding products with no plan at their list ' +
  'prices. It is not billing: no invoices, discounts, tax, trials or collections are included.';

interface PlanRow {
  id: string;
  key: string;
  name: string;
  monthly_paise: string;
  price_basis: 'per_school_month' | 'per_student_year';
  per_student_year_paise: string;
  student_cap: number | null;
  modules: string[];
  products: ProductKey[];
  optional_modules: PlugInModuleKey[];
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
  'p.id, p.key, p.name, p.monthly_paise, p.price_basis, p.per_student_year_paise, p.student_cap, p.modules, ' +
  'p.products, p.optional_modules, p.state, ' +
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
 * A plan is a package (ADR-0033): products, and the optional modules inside
 * them it includes. Putting a school on one writes the school's product
 * holdings and module switches to match, in the same transaction; those, and
 * nothing about the plan itself, are what the gate reads (0276). What a school
 * can open is decided in one place, `app_tenant_has_module`, which the
 * permission check, /me and the grant lookups already ask. Nothing in this file
 * enforces it; it only writes the rows that gate reads.
 */
@Injectable()
export class PlansService {
  constructor(private readonly db: DatabaseService) {}

  // --------------------------------------------------------------- plans

  async listPlans(): Promise<PlanList> {
    return {
      items: await this.readPlans(),
      modules: [...SCHOOL_MODULES],
      products: PRODUCT_KEYS.map((key) => ({
        key,
        name: PRODUCTS[key].name,
        modules: [...PRODUCTS[key].modules],
        optionalModules: PLUG_IN_MODULES.filter((m) => m.product === key && !m.core).map((m) => ({
          key: m.key,
          name: m.name,
          permissionKeys: [...m.permissionKeys],
        })),
      })),
      sharedModules: [...UNDER_EVERY_PRODUCT],
    };
  }

  /**
   * A plan is made from a package: its products and included optional
   * modules, checked (422 for an unknown or misplaced key); its module list
   * is derived from them, never sent.
   */
  async createPlan(body: CreatePlan): Promise<Plan> {
    const pkg = cleanPackage(body.products, body.optionalModules ?? []);
    const modules = packageModules(pkg);
    const id = await this.db.mutate(async (client, audit) => {
      const branchId = await platformBranch(client);
      const { rows } = await client
        .query<{ id: string }>(
          `INSERT INTO plan (tenant_id, branch_id, key, name, monthly_paise, student_cap, modules,
                             price_basis, per_student_year_paise, products, optional_modules)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9::jsonb, $10::jsonb)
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
            JSON.stringify(pkg.products),
            JSON.stringify(pkg.optionalModules),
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
          products: pkg.products,
          optionalModules: pkg.optionalModules,
          modules,
        },
      });
      return created.id;
    });
    return this.readPlan(id);
  }

  /**
   * Edits a plan. Its name, prices, cap and state change at any time - billing
   * reads the price the month it invoices, as before.
   *
   * Its PACKAGE changes too, and the change applies to every school on it
   * (S4-API-62, ADR-0033 amended 2026-11-12; owner: "If I want to include a
   * feature for starter plan now its not allowing"): from now for a school
   * whose plan in force is this one, and from its moment for a school
   * scheduled onto it. Each school's product changes and module switches are
   * written in this transaction with an audit event each, beside the plan's
   * own. An edit that closes a module a school holds data in is refused (409,
   * package_closes_modules, per school) until acknowledgeClosedModules names it
   * for that school; the data is kept either way.
   *
   * Locks: each affected school's plan-change lock (the one assignment,
   * product changes and switches take), in id order, before the plan row FOR
   * UPDATE - assignment takes its school's lock and then the plan FOR SHARE, so
   * this order cannot deadlock against it.
   */
  async updatePlan(id: string, body: UpdatePlan): Promise<UpdatedPlan> {
    const touchesPackage = body.products !== undefined || body.optionalModules !== undefined;
    const applied = await this.db
      .mutate(async (client, audit) => {
        const locked = new Set<string>();
        if (touchesPackage) {
          for (const school of (await schoolsOnPlan(client, id)).sort()) {
            await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`plan_change:${school}`]);
            locked.add(school);
          }
        }

        const { rows } = await client.query<PlanRow>(
          `SELECT ${PLAN_COLUMNS} FROM plan p WHERE p.id = $1 FOR UPDATE`,
          [id],
        );
        const before = rows[0];
        if (!before) throw new NotFoundException('No such plan.');

        const was: PlanPackage = { products: before.products, optionalModules: before.optional_modules };
        let pkg = was;
        if (touchesPackage) {
          const products = body.products ?? before.products;
          // New products and no word on modules: keep the included ones still inside them.
          const optional =
            body.optionalModules ??
            before.optional_modules.filter((k) => PLUG_IN_MODULES.some((m) => m.key === k && products.includes(m.product)));
          pkg = cleanPackage(products, optional);
        }

        const next = {
          name: body.name === undefined ? before.name : body.name.trim(),
          monthlyPaise: body.monthlyPaise ?? Number(before.monthly_paise),
          priceBasis: body.priceBasis ?? before.price_basis,
          perStudentYearPaise: body.perStudentYearPaise ?? Number(before.per_student_year_paise),
          studentCap: body.studentCap === undefined ? before.student_cap : body.studentCap,
          products: pkg.products,
          optionalModules: pkg.optionalModules,
          // A plan converted from nothing (0276) holds no product and keeps its empty list.
          modules: pkg === was ? before.modules : packageModules(pkg),
          state: body.state ?? before.state,
        };

        let result: PackageApplied | null = null;
        if (!samePackage(pkg, was)) {
          // A school put on the plan between the first read and the plan lock.
          for (const school of (await schoolsOnPlan(client, id)).sort()) {
            if (locked.has(school)) continue;
            const { rows: got } = await client.query<{ ok: boolean }>(
              'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS ok',
              [`plan_change:${school}`],
            );
            if (!got[0]?.ok) {
              throw new ConflictException('A school on this plan is being changed right now. Try again in a moment.');
            }
            locked.add(school);
          }
          result = await applyEditedPackage(client, audit, {
            plan: before,
            planName: next.name,
            was,
            pkg,
            acknowledged: body.acknowledgeClosedModules ?? [],
          });
        }

        await client.query(
          `UPDATE plan
              SET name = $2, monthly_paise = $3, student_cap = $4, modules = $5::jsonb, state = $6,
                  price_basis = $7, per_student_year_paise = $8, products = $9::jsonb, optional_modules = $10::jsonb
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
            JSON.stringify(next.products),
            JSON.stringify(next.optionalModules),
          ],
        );
        audit({
          action: 'plan.updated',
          entityType: PLAN_ENTITY,
          entityId: id,
          summary:
            `Edited the plan ${next.name} (${before.key})` +
            (result && result.items.length > 0
              ? `, applying its package to ${result.items.length} school${result.items.length === 1 ? '' : 's'}`
              : ''),
          before: {
            name: before.name,
            monthlyPaise: Number(before.monthly_paise),
            priceBasis: before.price_basis,
            perStudentYearPaise: Number(before.per_student_year_paise),
            studentCap: before.student_cap,
            products: before.products,
            optionalModules: before.optional_modules,
            modules: before.modules,
            state: before.state,
          },
          after: {
            ...next,
            ...(result ? { appliedTo: { schools: result.schools, scheduledSchools: result.scheduledSchools } } : {}),
          },
        });
        return result;
      })
      .catch((error: unknown) => {
        const constraint = (error as { constraint?: string }).constraint;
        if (constraint === 'tenant_product_change_one_per_moment' || constraint === 'tenant_module_switch_one_per_moment') {
          throw new ConflictException('A school on this plan was changed at the same moment. Try again.');
        }
        throw error;
      });
    return { ...(await this.readPlan(id)), applied };
  }

  /**
   * Before a school is opened on a plan (S4-PLT-10): the plan exists (404),
   * is active and holds a product (422). Checked first so a refused plan opens
   * no school.
   */
  async assertAssignable(planId: string): Promise<void> {
    await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<PlanRow>(`SELECT ${PLAN_COLUMNS} FROM plan p WHERE p.id = $1`, [planId]);
      const plan = rows[0];
      if (!plan) throw new NotFoundException('No such plan.');
      assignable(plan);
    });
  }

  /** The plan a school is on now, or null: a school half-opened and retried is not put on it twice. */
  async planInForce(schoolId: string): Promise<string | null> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ plan_id: string }>(
        `SELECT f.plan_id FROM (${IN_FORCE_NOW}) f WHERE f.school_id = $1`,
        [schoolId],
      );
      return rows[0]?.plan_id ?? null;
    });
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
      // Products decide what a school opens (0276). The money is its plan when
      // it is on one - the package price, what billing invoices - and its
      // products' list prices only when it holds loose products with no plan:
      // one school, one figure (ADR-0033).
      const productChanges = await readProductChanges(client);
      const switches = await readModuleSwitches(client);
      const now = new Date();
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
        const offered = offeredModules(holding, current !== undefined, switchedOffAt(switches, school.id, now));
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
          annualPaise: plan
            ? yearly(plan, school.id)
            : holding.byProducts
              ? productMonth(money, school.id, students.get(school.id) ?? 0, now).total * 12
              : 0,
          students: students.get(school.id) ?? 0,
          byProducts: holding.byProducts,
          products: PRODUCT_KEYS.filter((k) => holding.held.some((h) => h.key === k)),
        };
      });

      return { items, mrr: mrr(roster, plans, inForce, last, students, money) };
    });
  }

  /**
   * Puts a school on a plan from a moment, and so on its package.
   *
   * One transaction: the lock that makes two operators' changes to one school
   * take turns, the checks, the plan change, the product changes and module
   * switches that make the school hold the package from the same moment, and
   * an audit event for each. Refused, in order: a school that is not one
   * (404), a retired plan, one holding no product, or a time that is not in
   * the coming year (422), a plan the school is already on at that moment or
   * a moment already taken (409), and a change that closes a module the school
   * holds data in without the operator naming it (409). Data is never deleted:
   * a closed module waits, unreachable, for the school to come back to a
   * package that includes it.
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

        // FOR SHARE: an edit of this plan's package (which locks it FOR UPDATE)
        // waits for this assignment, and then sees the school on it.
        const { rows: planRows } = await client.query<PlanRow>(
          `SELECT ${PLAN_COLUMNS} FROM plan p WHERE p.id = $1 FOR SHARE`,
          [body.planId],
        );
        const plan = planRows[0];
        if (!plan) throw new NotFoundException('No such plan.');
        assignable(plan);
        const pkg: PlanPackage = { products: plan.products, optionalModules: plan.optional_modules };

        const { rows: when } = await client.query<{ at: Date }>('SELECT coalesce($1::timestamptz, clock_timestamp()) AS at', [
          requested,
        ]);
        // clock_timestamp, not now(): taken after the lock, so a change that queued behind
        // another sees it as already in force rather than starting before it.
        const at = when[0]!.at;

        const { rows: current } = await client.query<{ plan_id: string }>(
          `SELECT c.plan_id
             FROM tenant_plan_change c
            WHERE c.school_id = $1 AND c.effective_from <= $2
            ORDER BY c.effective_from DESC LIMIT 1`,
          [schoolId, at],
        );
        const before = current[0];
        if (before?.plan_id === plan.id) {
          throw new ConflictException(`The school is already on ${plan.name} at that moment.`);
        }

        // What the school opens at that moment, read as the gate reads it, and
        // what the package will open from it.
        const holding = holdingAt(await readProductChanges(client, schoolId), schoolId, at);
        const off = switchedOffAt(await readModuleSwitches(client, schoolId), schoolId, at);
        const was = offeredModules(holding, before !== undefined, off);
        const will = packageModules(pkg);
        const closed = SCHOOL_MODULES.filter(
          (m) => reachable(school.modules_enabled, m) && (!was || was.includes(m)) && !will.includes(m),
        );
        const withData: string[] = [];
        for (const module of closed) if (await holdsData(client, schoolId, module)) withData.push(module);
        refuseUnlessAcknowledged(withData, body.acknowledgeClosedModules);

        const reason = body.reason.trim();
        const { rows } = await client.query<{ id: string; effective_from: Date }>(
          `INSERT INTO tenant_plan_change
             (tenant_id, branch_id, school_id, plan_id, effective_from, reason,
              acknowledged_modules, assigned_by, assigned_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6::jsonb, $7, $8)
           RETURNING id, effective_from`,
          [branchId, schoolId, plan.id, at, reason, JSON.stringify(withData), me.userId, me.label],
        );
        const made = rows[0];
        if (!made) throw new ConflictException('The plan change could not be recorded.');

        audit({
          action: 'tenant.plan_changed',
          entityType: CHANGE_ENTITY,
          entityId: made.id,
          branchId,
          summary: `Put ${school.name} on ${plan.name} from ${at.toISOString()}`,
          reason,
          before: { planId: before?.plan_id ?? null, products: holding.held.map((h) => h.key), switchedOff: off },
          after: {
            schoolId,
            planId: plan.id,
            effectiveFrom: at.toISOString(),
            products: pkg.products,
            switchedOff: leftOut(pkg),
            closedModules: closed,
            closedModulesWithData: withData,
          },
        });

        // The package's products, from the same moment: held where it holds
        // one the school does not, ended where the school holds one it does not.
        const held = holding.held.map((h) => h.key);
        for (const key of PRODUCT_KEYS) {
          const wanted = pkg.products.includes(key);
          if (wanted === held.includes(key)) continue;
          const { rows: change } = await client.query<{ id: string }>(
            `INSERT INTO tenant_product_change
               (tenant_id, branch_id, school_id, product_key, held, effective_from, reason,
                acknowledged_modules, assigned_by, assigned_by_label)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
             RETURNING id`,
            [branchId, schoolId, key, wanted, at, reason, JSON.stringify(withData), me.userId, me.label],
          );
          audit({
            action: wanted ? 'tenant.product_added' : 'tenant.product_removed',
            entityType: 'tenant_product_change',
            entityId: change[0]!.id,
            branchId,
            summary: `${wanted ? 'Gave' : 'Took'} ${PRODUCTS[key].name} ${wanted ? 'to' : 'from'} ${school.name} from ${at.toISOString()}, with ${plan.name}`,
            reason,
            before: { productKey: key, held: !wanted },
            after: { schoolId, productKey: key, held: wanted, effectiveFrom: at.toISOString(), planChangeId: made.id },
          });
        }

        // And its optional modules: on where it includes one, off where it leaves one out.
        for (const m of PLUG_IN_MODULES) {
          if (m.core || !pkg.products.includes(m.product)) continue;
          const wanted = pkg.optionalModules.includes(m.key);
          if (wanted === !off.includes(m.key)) continue;
          const { rows: switched } = await client.query<{ id: string }>(
            `INSERT INTO tenant_module_switch
               (tenant_id, branch_id, school_id, module_key, enabled, effective_from, reason,
                acknowledged_modules, assigned_by, assigned_by_label)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
             RETURNING id`,
            [branchId, schoolId, m.key, wanted, at, reason, JSON.stringify(withData), me.userId, me.label],
          );
          audit({
            action: wanted ? 'tenant.module_switched_on' : 'tenant.module_switched_off',
            entityType: 'tenant_module_switch',
            entityId: switched[0]!.id,
            branchId,
            summary: `Switched ${m.name} ${wanted ? 'on' : 'off'} for ${school.name} from ${at.toISOString()}, with ${plan.name}`,
            reason,
            before: { moduleKey: m.key, enabled: !wanted },
            after: { schoolId, moduleKey: m.key, enabled: wanted, effectiveFrom: at.toISOString(), planChangeId: made.id },
          });
        }

        return {
          id: made.id,
          schoolId,
          plan: ref(plan),
          effectiveFrom: made.effective_from.toISOString(),
          closedModules: closed,
          closedModulesWithData: withData,
          products: [...pkg.products],
          switchedOffModules: leftOut(pkg),
        };
      })
      .catch((error: unknown) => {
        // Two changes for one moment, sent at once: the second loses.
        const constraint = (error as { constraint?: string }).constraint;
        if (constraint === 'tenant_plan_change_one_per_moment') {
          throw new ConflictException('Another plan change already starts for this school at that moment.');
        }
        if (constraint === 'tenant_product_change_one_per_moment' || constraint === 'tenant_module_switch_one_per_moment') {
          throw new ConflictException(
            'A product change or module switch already starts for this school at that moment. Choose another moment.',
          );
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

/**
 * The schools an edit of this plan's package reaches: on it now, or with a
 * change onto it still to come.
 */
async function schoolsOnPlan(client: PoolClient, planId: string): Promise<string[]> {
  const { rows } = await client.query<{ school_id: string }>(
    `SELECT f.school_id FROM (${IN_FORCE_NOW}) f WHERE f.plan_id = $1
     UNION
     SELECT c.school_id FROM tenant_plan_change c WHERE c.plan_id = $1 AND c.effective_from > now()`,
    [planId],
  );
  return rows.map((r) => r.school_id);
}

/**
 * Writes the edited package to every school on the plan (S4-API-62): works
 * out each school's corrections (package-edit.ts), checks the data behind
 * every module they close and refuses unless acknowledged, then writes them,
 * each with its audit event, and one event per school saying the package was
 * re-applied.
 */
async function applyEditedPackage(
  client: PoolClient,
  audit: AuditRecorder,
  input: {
    plan: PlanRow;
    planName: string;
    was: PlanPackage;
    pkg: PlanPackage;
    acknowledged: readonly { schoolId: string; modules: readonly string[] }[];
  },
): Promise<PackageApplied> {
  const me = caller();
  const branchId = await platformBranch(client);
  // Taken after the locks, as assignment takes its moment.
  const { rows: when } = await client.query<{ at: Date }>('SELECT clock_timestamp() AS at');
  const now = when[0]!.at;

  const { rows: planChanges } = await client.query<{ school_id: string; plan_id: string; effective_from: Date }>(
    'SELECT school_id, plan_id, effective_from FROM tenant_plan_change ORDER BY school_id, effective_from',
  );
  const bySchool = new Map<string, { plan_id: string; effective_from: Date }[]>();
  for (const c of planChanges) bySchool.set(c.school_id, [...(bySchool.get(c.school_id) ?? []), c]);

  const roster = new Map((await readRoster(client)).map((r) => [r.id, r]));
  const allChanges = await readProductChanges(client);
  const allSwitches = await readModuleSwitches(client);
  const changed = changedKeys(input.was, input.pkg);
  const target = targetOf(input.pkg);

  interface Planned {
    schoolId: string;
    schoolName: string;
    onPlanNow: boolean;
    plan: SchoolPlan;
    withData: string[];
  }
  const planned: Planned[] = [];
  for (const [schoolId, changes] of bySchool) {
    const school = roster.get(schoolId);
    if (!school) continue;
    const inForce = changes.filter((c) => c.effective_from.getTime() <= now.getTime()).at(-1);
    const coming = changes.filter((c) => c.effective_from.getTime() > now.getTime());
    const onPlanNow = inForce?.plan_id === input.plan.id;
    if (!onPlanNow && !coming.some((c) => c.plan_id === input.plan.id)) continue;
    const moments: Moment[] = [
      ...(onPlanNow ? [{ at: now, edited: true }] : []),
      ...coming.map((c) => ({ at: c.effective_from, edited: c.plan_id === input.plan.id })),
    ];
    const plan = planSchool(
      schoolId,
      allChanges.filter((c) => c.school_id === schoolId),
      allSwitches.filter((s) => s.school_id === schoolId),
      moments,
      changed,
      target,
      (m) => reachable(school.modules_enabled, m),
    );
    const withData: string[] = [];
    for (const module of plan.closed) if (await holdsData(client, schoolId, module)) withData.push(module);
    planned.push({ schoolId, schoolName: school.name, onPlanNow, plan, withData });
  }
  planned.sort((a, b) => a.schoolName.localeCompare(b.schoolName) || a.schoolId.localeCompare(b.schoolId));

  const missing: PackageClosesModulesSchool[] = planned
    .map((p) => {
      const named = input.acknowledged.filter((a) => a.schoolId === p.schoolId).flatMap((a) => a.modules);
      return { schoolId: p.schoolId, schoolName: p.schoolName, modules: p.withData.filter((m) => !named.includes(m)) };
    })
    .filter((p) => p.modules.length > 0);
  if (missing.length > 0) {
    const who = missing.length === 1 ? `${missing[0]!.schoolName} holds` : `${missing.length} schools hold`;
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'package_closes_modules',
      message:
        `This edit closes modules ${who} data in. The data is kept and comes back if the package includes the ` +
        'module again. Repeat the request with acknowledgeClosedModules naming them for each school to go ahead.',
      schools: missing,
    });
  }

  const reason = `The package of ${input.planName} was edited.`;
  const items: SchoolPackageApplied[] = [];
  for (const p of planned) {
    const ack = JSON.stringify(p.withData);
    for (const c of p.plan.corrections) {
      const from = c.moment.getTime() === now.getTime() ? 'from now' : `from ${c.at.toISOString()}`;
      if (c.kind === 'product') {
        const key = c.key as ProductKey;
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO tenant_product_change
             (tenant_id, branch_id, school_id, product_key, held, effective_from, reason,
              acknowledged_modules, assigned_by, assigned_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
           RETURNING id`,
          [branchId, p.schoolId, key, c.value, c.at, reason, ack, me.userId, me.label],
        );
        audit({
          action: c.value ? 'tenant.product_added' : 'tenant.product_removed',
          entityType: 'tenant_product_change',
          entityId: rows[0]!.id,
          branchId,
          summary: `${c.value ? 'Gave' : 'Took'} ${PRODUCTS[key].name} ${c.value ? 'to' : 'from'} ${p.schoolName} ${from}, with the edited ${input.planName}`,
          reason,
          before: { productKey: key, held: !c.value },
          after: { schoolId: p.schoolId, productKey: key, held: c.value, effectiveFrom: c.at.toISOString(), planId: input.plan.id },
        });
      } else {
        const m = PLUG_IN_MODULES.find((x) => x.key === c.key)!;
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO tenant_module_switch
             (tenant_id, branch_id, school_id, module_key, enabled, effective_from, reason,
              acknowledged_modules, assigned_by, assigned_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
           RETURNING id`,
          [branchId, p.schoolId, m.key, c.value, c.at, reason, ack, me.userId, me.label],
        );
        audit({
          action: c.value ? 'tenant.module_switched_on' : 'tenant.module_switched_off',
          entityType: 'tenant_module_switch',
          entityId: rows[0]!.id,
          branchId,
          summary: `Switched ${m.name} ${c.value ? 'on' : 'off'} for ${p.schoolName} ${from}, with the edited ${input.planName}`,
          reason,
          before: { moduleKey: m.key, enabled: !c.value },
          after: { schoolId: p.schoolId, moduleKey: m.key, enabled: c.value, effectiveFrom: c.at.toISOString(), planId: input.plan.id },
        });
      }
    }
    // What the edit did to this school as the package reads: the edited plan's own moments.
    const own = p.plan.corrections.filter((c) => c.edited);
    const keys = (kind: 'product' | 'module', value: boolean) => [
      ...new Set(own.filter((c) => c.kind === kind && c.value === value).map((c) => c.key)),
    ];
    const item: SchoolPackageApplied = {
      schoolId: p.schoolId,
      schoolName: p.schoolName,
      onPlanNow: p.onPlanNow,
      productsAdded: keys('product', true),
      productsRemoved: keys('product', false),
      modulesSwitchedOn: keys('module', true),
      modulesSwitchedOff: keys('module', false),
      closedModules: p.plan.closed,
      closedModulesWithData: p.withData,
    };
    items.push(item);
    audit({
      action: 'tenant.package_reapplied',
      entityType: 'tenant',
      entityId: p.schoolId,
      branchId,
      summary: `Applied the edited package of ${input.planName} to ${p.schoolName}${p.onPlanNow ? '' : ' from its scheduled moment'}`,
      reason,
      before: { planId: input.plan.id, products: input.was.products, optionalModules: input.was.optionalModules },
      after: { planId: input.plan.id, products: input.pkg.products, optionalModules: input.pkg.optionalModules, ...item },
    });
  }

  return {
    schools: items.filter((i) => i.onPlanNow).length,
    scheduledSchools: items.filter((i) => !i.onPlanNow).length,
    items,
  };
}

// ------------------------------------------------------------------- helpers

/** The school's own switch: NULL is every module. */
export const reachable = (enabled: string[] | null, module: string): boolean => enabled === null || enabled.includes(module);

/** A plan a school may be put on: active, and holding a product (a plan converted from nothing holds none). */
function assignable(plan: PlanRow): void {
  if (plan.state !== 'active') {
    throw new UnprocessableEntityException('That plan is retired. Put the school on an active plan.');
  }
  if (plan.products.length === 0) {
    throw new UnprocessableEntityException(
      `${plan.name} holds no product, so a school on it could open nothing. Give the plan products first.`,
    );
  }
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
  products: PRODUCT_KEYS.filter((k) => p.products.includes(k)),
  optionalModules: PLUG_IN_MODULES.filter((m) => p.optional_modules.includes(m.key)).map((m) => m.key),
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
    // Each school once (ADR-0033): at its plan's price when it is on one, and
    // at its products' list prices only when it holds them with no plan.
    const now = inForce.get(school.id);
    if (now) {
      onPlan += 1;
      const paid = monthly(now.plan_id, school.id);
      current += paid;
      per.set(now.plan_id, (per.get(now.plan_id) ?? 0) + 1);
      perPaise.set(now.plan_id, (perPaise.get(now.plan_id) ?? 0) + paid);
      const year = annual(now.plan_id, school.id);
      currentAnnual += year;
      perAnnual.set(now.plan_id, (perAnnual.get(now.plan_id) ?? 0) + year);
    } else if (holdingAt(money.changes, school.id, today).byProducts) {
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
    const last = latest.get(school.id);
    if (last) {
      after += monthly(last.plan_id, school.id);
      afterAnnual += annual(last.plan_id, school.id);
    } else if (holdingAt(money.changes, school.id, someday).byProducts) {
      const month = productMonth(money, school.id, enrolled, someday).total;
      after += month;
      afterAnnual += month * 12;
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
