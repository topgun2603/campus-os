import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import {
  caller,
  GRACE_MS,
  holdsData,
  HORIZON_DAYS,
  platformBranch,
  reachable,
  readRoster,
  refuseUnlessAcknowledged,
} from './plans.service';
import { PLUG_IN_MODULES, type PlugInModuleKey } from './plug-in-modules';
import {
  holdingAt,
  offeredModules,
  readModuleSwitches,
  readProductChanges,
  switchedOffAt,
  type ProductChangeRow,
} from './product-holdings';
import { PRODUCT_KEYS, PRODUCTS, type ProductKey, UNDER_EVERY_PRODUCT } from './products';
import type {
  ChangeProduct,
  Product,
  ProductChange,
  ProductOverview,
  SchoolProductHistory,
  SchoolProducts,
  SetProductPrice,
} from './products.dto';
import { SCHOOL_MODULES } from './school-modules';

const PRICE_ENTITY = 'product_price';
const CHANGE_ENTITY = 'tenant_product_change';

const MRR_BASIS =
  'Product list prices: enrolled students x (the per-student monthly base of each product a school holds, plus each ' +
  'of its optional modules switched on), summed. Unpriced products and modules count at nothing. It is not billing: no invoices, discounts, tax, trials or collections.';

/**
 * Products: their prices, which school holds which from when, and the MRR
 * that follows (S4-API-37, ADR-0026).
 *
 * What a product contains is code (products.ts); what it costs is a row
 * (product_price); who holds it is an insert-only history
 * (tenant_product_change). All three are the platform's: a school reads zero
 * rows of either table. What holding a product DOES is decided in one place,
 * the gate (0235), which nothing here enforces - this file only writes the
 * rows it reads.
 */
@Injectable()
export class ProductsService {
  constructor(private readonly db: DatabaseService) {}

  async overview(): Promise<ProductOverview> {
    return this.db.withCurrentTenant(async (client) => {
      const prices = await readPrices(client);
      const roster = await readRoster(client);
      const changes = await readProductChanges(client);
      const switches = await readModuleSwitches(client);
      const modulePrices = await readModulePrices(client);
      const students = new Map(
        (await client.query<{ id: string; students: string }>('SELECT * FROM app_platform_school_students()')).rows.map(
          (r) => [r.id, Number(r.students)],
        ),
      );

      const now = new Date();
      // Per school and product held: students x (the base + each optional module on).
      const paid = new Map<string, Map<ProductKey, number>>();
      const schools: SchoolProducts[] = roster.map((school) => {
        const holding = holdingAt(changes, school.id, now);
        const enrolled = students.get(school.id) ?? 0;
        const off = switchedOffAt(switches, school.id, now);
        const per = new Map<ProductKey, number>(
          holding.held.map((h) => [h.key, enrolled * perStudentPrice(h.key, off, prices, modulePrices)]),
        );
        paid.set(school.id, per);
        return {
          schoolId: school.id,
          name: school.name,
          held: holding.held.map((h) => ({ key: h.key, since: h.since.toISOString() })),
          scheduled: changes
            .filter((c) => c.school_id === school.id && c.effective_from.getTime() > now.getTime())
            .map((c) => ({ key: c.product_key as ProductKey, held: c.held, effectiveFrom: c.effective_from.toISOString() })),
          byProducts: holding.byProducts,
          students: enrolled,
          monthlyPaise: [...per.values()].reduce((sum, p) => sum + p, 0),
        };
      });

      const items: Product[] = PRODUCT_KEYS.map((key) => {
        const holders = schools.filter((s) => s.held.some((h) => h.key === key));
        const enrolled = holders.reduce((sum, s) => sum + s.students, 0);
        const price = prices.get(key);
        return {
          key,
          name: PRODUCTS[key].name,
          modules: [...PRODUCTS[key].modules],
          perStudentMonthPaise: price ?? null,
          schools: holders.length,
          students: enrolled,
          monthlyPaise: holders.reduce((sum, s) => sum + (paid.get(s.schoolId)?.get(key) ?? 0), 0),
        };
      });

      const current = items.reduce((sum, p) => sum + p.monthlyPaise, 0);
      return {
        items,
        schools,
        sharedModules: [...UNDER_EVERY_PRODUCT],
        mrr: {
          currentPaise: current,
          currentAnnualPaise: current * 12,
          schoolsWithProducts: schools.filter((s) => s.held.length > 0).length,
          basis: MRR_BASIS,
        },
      };
    });
  }

  async history(schoolId: string): Promise<SchoolProductHistory> {
    return this.db.withCurrentTenant((client) => readSchoolProductHistory(client, schoolId));
  }

  /** Sets a product's per-student monthly list price. Audited with before and after. */
  async setPrice(key: ProductKey, body: SetProductPrice): Promise<Product> {
    await this.db.mutate(async (client, audit) => {
      const branchId = await platformBranch(client);
      const { rows: was } = await client.query<{ per_student_month_paise: string }>(
        'SELECT per_student_month_paise FROM product_price WHERE product_key = $1 FOR UPDATE',
        [key],
      );
      const before = was[0] ? Number(was[0].per_student_month_paise) : null;
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO product_price (tenant_id, branch_id, product_key, per_student_month_paise)
         VALUES (app_current_tenant_id(), $1, $2, $3)
         ON CONFLICT (tenant_id, product_key) DO UPDATE SET per_student_month_paise = EXCLUDED.per_student_month_paise
         RETURNING id`,
        [branchId, key, body.perStudentMonthPaise],
      );
      audit({
        action: 'product.priced',
        entityType: PRICE_ENTITY,
        entityId: rows[0]!.id,
        branchId,
        summary: `Priced ${PRODUCTS[key].name} at ${body.perStudentMonthPaise} paise per student a month`,
        before: { productKey: key, perStudentMonthPaise: before },
        after: { productKey: key, perStudentMonthPaise: body.perStudentMonthPaise },
      });
    });
    return (await this.overview()).items.find((p) => p.key === key)!;
  }

  /**
   * A school starts or stops holding a product, from a moment.
   *
   * One transaction, behind the same per-school lock as plan changes (both
   * move the gate): the checks, the row and the audit event. Refused, in
   * order: a school that is not one (404); a time that is not in the coming
   * year (422); a change that changes nothing at that moment, or a moment
   * already taken (409); and a change that closes a module the school holds
   * data in without the operator naming it (409). Nothing is deleted.
   */
  async change(schoolId: string, body: ChangeProduct): Promise<ProductChange> {
    const me = caller();
    const requested = body.effectiveFrom === undefined ? null : new Date(body.effectiveFrom);
    if (requested && requested.getTime() < Date.now() - GRACE_MS) {
      throw new UnprocessableEntityException('A product change cannot start in the past. Leave effectiveFrom out for now.');
    }
    if (requested && requested.getTime() > Date.now() + HORIZON_DAYS * 86_400_000) {
      throw new UnprocessableEntityException('A product change starts within a year.');
    }
    const product = PRODUCTS[body.productKey];

    return this.db
      .mutate(async (client, audit) => {
        const branchId = await platformBranch(client);
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`plan_change:${schoolId}`]);

        const school = (await readRoster(client)).find((r) => r.id === schoolId);
        if (!school) throw new NotFoundException('No such school.');

        const { rows: when } = await client.query<{ at: Date }>(
          'SELECT coalesce($1::timestamptz, clock_timestamp()) AS at',
          [requested],
        );
        const at = when[0]!.at;

        const changes = await readProductChanges(client, schoolId);
        const before = holdingAt(changes, schoolId, at);
        const holdsIt = before.held.some((h) => h.key === body.productKey);
        if (holdsIt === body.held) {
          throw new ConflictException(
            body.held
              ? `${school.name} already holds ${product.name} at that moment.`
              : `${school.name} does not hold ${product.name} at that moment.`,
          );
        }

        const planModules = await planModulesAt(client, schoolId, at);
        const after = holdingAt(
          [...changes, { school_id: schoolId, product_key: body.productKey, held: body.held, effective_from: at } satisfies ProductChangeRow],
          schoolId,
          at,
        );
        const off = switchedOffAt(await readModuleSwitches(client, schoolId), schoolId, at);
        const was = offeredModules(before, planModules, off);
        const will = offeredModules(after, planModules, off) ?? [];
        const reach = (list: readonly string[] | null) =>
          SCHOOL_MODULES.filter((m) => reachable(school.modules_enabled, m) && (!list || list.includes(m)));
        const closed = reach(was).filter((m) => !will.includes(m));
        const opened = reach(will).filter((m) => !reach(was).includes(m));

        const withData: string[] = [];
        for (const module of closed) if (await holdsData(client, schoolId, module)) withData.push(module);
        // A dry run stops here: what the console shows before the operator confirms.
        // Thrown to roll the transaction back, so it holds no lock and writes no row.
        if (body.dryRun === true) {
          throw new DryRun({
            id: null,
            dryRun: true,
            schoolId,
            productKey: body.productKey,
            held: body.held,
            effectiveFrom: at.toISOString(),
            openedModules: opened,
            closedModules: closed,
            closedModulesWithData: withData,
          });
        }
        refuseUnlessAcknowledged(withData, body.acknowledgeClosedModules);

        const { rows } = await client.query<{ id: string; effective_from: Date }>(
          `INSERT INTO tenant_product_change
             (tenant_id, branch_id, school_id, product_key, held, effective_from, reason,
              acknowledged_modules, assigned_by, assigned_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
           RETURNING id, effective_from`,
          [branchId, schoolId, body.productKey, body.held, at, body.reason.trim(), JSON.stringify(withData), me.userId, me.label],
        );
        const made = rows[0]!;

        audit({
          action: body.held ? 'tenant.product_added' : 'tenant.product_removed',
          entityType: CHANGE_ENTITY,
          entityId: made.id,
          branchId,
          summary: `${body.held ? 'Gave' : 'Took'} ${product.name} ${body.held ? 'to' : 'from'} ${school.name} from ${at.toISOString()}`,
          reason: body.reason.trim(),
          before: { held: before.held.map((h) => h.key), byProducts: before.byProducts },
          after: {
            schoolId,
            productKey: body.productKey,
            held: body.held,
            effectiveFrom: at.toISOString(),
            openedModules: opened,
            closedModules: closed,
            closedModulesWithData: withData,
          },
        });

        return {
          id: made.id,
          dryRun: false,
          schoolId,
          productKey: body.productKey,
          held: body.held,
          effectiveFrom: made.effective_from.toISOString(),
          openedModules: opened,
          closedModules: closed,
          closedModulesWithData: withData,
        };
      })
      .catch((error: unknown) => {
        if (error instanceof DryRun) return error.result;
        if ((error as { constraint?: string }).constraint === 'tenant_product_change_one_per_moment') {
          throw new ConflictException('Another change to this product already starts for this school at that moment.');
        }
        throw error;
      });
  }
}

/**
 * What one student costs a month on a product, for a school with these
 * optional modules switched off: the product's base, plus each of its
 * optional modules that is on (DEC-10). Unpriced counts at nothing.
 */
export function perStudentPrice(
  product: ProductKey,
  switchedOff: readonly PlugInModuleKey[],
  prices: ReadonlyMap<ProductKey, number>,
  modulePrices: ReadonlyMap<PlugInModuleKey, number>,
): number {
  const addOns = PLUG_IN_MODULES.filter((m) => m.product === product && !m.core && !switchedOff.includes(m.key));
  return (prices.get(product) ?? 0) + addOns.reduce((sum, m) => sum + (modulePrices.get(m.key) ?? 0), 0);
}

/** Every product change for one school, newest first, with who and why (S4-PLT-50). */
async function readSchoolProductHistory(client: PoolClient, schoolId: string): Promise<SchoolProductHistory> {
  const school = (await readRoster(client)).find((r) => r.id === schoolId);
  if (!school) throw new NotFoundException('No such school.');
  const { rows } = await client.query<{
    id: string;
    product_key: ProductKey;
    held: boolean;
    effective_from: Date;
    reason: string;
    acknowledged_modules: string[];
    assigned_by_label: string;
    created_at: Date;
  }>(
    `SELECT id, product_key, held, effective_from, reason, acknowledged_modules, assigned_by_label, created_at
       FROM tenant_product_change
      WHERE school_id = $1
      ORDER BY effective_from DESC, created_at DESC`,
    [schoolId],
  );
  return {
    schoolId,
    items: rows.map((r) => ({
      id: r.id,
      productKey: r.product_key,
      held: r.held,
      effectiveFrom: r.effective_from.toISOString(),
      reason: r.reason,
      acknowledgedModules: r.acknowledged_modules,
      byLabel: r.assigned_by_label,
      createdAt: r.created_at.toISOString(),
    })),
  };
}

/** Carries a dry run's answer out of the transaction it rolls back. */
class DryRun extends Error {
  constructor(readonly result: ProductChange) {
    super('dry run');
  }
}

export async function readModulePrices(client: PoolClient): Promise<Map<PlugInModuleKey, number>> {
  const { rows } = await client.query<{ module_key: PlugInModuleKey; per_student_month_paise: string }>(
    'SELECT module_key, per_student_month_paise FROM module_price',
  );
  return new Map(rows.map((r) => [r.module_key, Number(r.per_student_month_paise)]));
}

export async function readPrices(client: PoolClient): Promise<Map<ProductKey, number>> {
  const { rows } = await client.query<{ product_key: ProductKey; per_student_month_paise: string }>(
    'SELECT product_key, per_student_month_paise FROM product_price',
  );
  return new Map(rows.map((r) => [r.product_key, Number(r.per_student_month_paise)]));
}

/** The plan's module list in force for a school at a moment, or null with no plan on file. */
async function planModulesAt(client: PoolClient, schoolId: string, at: Date): Promise<string[] | null> {
  const { rows } = await client.query<{ modules: string[] }>(
    `SELECT p.modules
       FROM tenant_plan_change c
       JOIN plan p ON p.tenant_id = c.tenant_id AND p.id = c.plan_id
      WHERE c.school_id = $1 AND c.effective_from <= $2
      ORDER BY c.effective_from DESC LIMIT 1`,
    [schoolId, at],
  );
  return rows[0]?.modules ?? null;
}
