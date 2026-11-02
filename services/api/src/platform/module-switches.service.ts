import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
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
import {
  plugInModule,
  PLUG_IN_MODULES,
  type ModuleNeed,
  type PlugInModule,
  type PlugInModuleKey,
} from './plug-in-modules';
import {
  holdingAt,
  readModuleSwitches,
  readProductChanges,
  switchesAt,
  switchedOffAt,
  type Holding,
} from './product-holdings';
import type {
  ModuleCatalogue,
  ModuleSwitch,
  PlugInModuleDto,
  SchoolModules,
  SchoolModuleState,
  SetProductPrice,
  SwitchModule,
} from './products.dto';
import { PRODUCT_KEYS, PRODUCTS } from './products';
import { perStudentPrice, readModulePrices, readPrices } from './products.service';

const SWITCH_ENTITY = 'tenant_module_switch';
const PRICE_ENTITY = 'module_price';

/**
 * A school's optional modules, switched on or off from a date (S4-API-42,
 * ADR-0029).
 *
 * Insert-only history like plan and product changes, in the platform tenant:
 * a school reads none of it. The gate (0236) leaves out the keys of a module
 * switched off; nothing here enforces that, it only writes the rows the gate
 * reads. What IS enforced here is what the gate cannot know: that a core
 * module is the product and is not switched, that a module's product must be
 * held, and that a module another one needs stays on while that one is on.
 */
@Injectable()
export class ModuleSwitchesService {
  constructor(private readonly db: DatabaseService) {}

  /** The catalogue with each optional module's price (S4-API-41, priced here). */
  async catalogue(): Promise<ModuleCatalogue> {
    const prices = await this.db.withCurrentTenant(readModulePrices);
    return {
      items: PLUG_IN_MODULES.map((m) => toDto(m, m.core ? null : (prices.get(m.key) ?? null))),
      products: PRODUCT_KEYS.map((key) => ({ key, name: PRODUCTS[key].name })),
    };
  }

  /** Sets an optional module's per-student monthly list price. Audited with before and after. */
  async setPrice(key: PlugInModuleKey, body: SetProductPrice): Promise<PlugInModuleDto> {
    const m = plugInModule(key);
    if (m.core) {
      throw new UnprocessableEntityException(`${m.name} is core: it is in ${PRODUCTS[m.product].name}'s base price.`);
    }
    await this.db.mutate(async (client, audit) => {
      const branchId = await platformBranch(client);
      const { rows: was } = await client.query<{ per_student_month_paise: string }>(
        'SELECT per_student_month_paise FROM module_price WHERE module_key = $1 FOR UPDATE',
        [key],
      );
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO module_price (tenant_id, branch_id, module_key, per_student_month_paise)
         VALUES (app_current_tenant_id(), $1, $2, $3)
         ON CONFLICT (tenant_id, module_key) DO UPDATE SET per_student_month_paise = EXCLUDED.per_student_month_paise
         RETURNING id`,
        [branchId, key, body.perStudentMonthPaise],
      );
      audit({
        action: 'module.priced',
        entityType: PRICE_ENTITY,
        entityId: rows[0]?.id ?? key,
        branchId,
        summary: `Priced the ${m.name} module at ${body.perStudentMonthPaise} paise per student a month`,
        before: { moduleKey: key, perStudentMonthPaise: was[0] ? Number(was[0].per_student_month_paise) : null },
        after: { moduleKey: key, perStudentMonthPaise: body.perStudentMonthPaise },
      });
    });
    const found = (await this.catalogue()).items.find((i) => i.key === key);
    if (!found) throw new NotFoundException('No such module.');
    return found;
  }

  /** One school's fourteen modules, as the operator's tiles show them. */
  async ofSchool(schoolId: string): Promise<SchoolModules> {
    const collects = await this.collectsThroughUs(schoolId);
    return this.db.withCurrentTenant(async (client) => {
      const school = (await readRoster(client)).find((r) => r.id === schoolId);
      if (!school) throw new NotFoundException('No such school.');
      const now = new Date();
      const holding = holdingAt(await readProductChanges(client, schoolId), schoolId, now);
      const switches = await readModuleSwitches(client, schoolId);
      const inForce = switchesAt(switches, schoolId, now);
      const off = switchedOffAt(switches, schoolId, now);
      const prices = await readPrices(client);
      const modulePrices = await readModulePrices(client);
      const { rows } = await client.query<{ students: string }>(
        'SELECT students FROM app_platform_school_students() WHERE id = $1',
        [schoolId],
      );
      const students = Number(rows[0]?.students ?? 0);
      const perStudent = holding.held.reduce(
        (sum, h) => sum + perStudentPrice(h.key, off, prices, modulePrices),
        0,
      );

      const items: SchoolModuleState[] = PLUG_IN_MODULES.map((m) => {
        const switched = inForce.get(m.key);
        const dto = toDto(m, m.core ? null : (modulePrices.get(m.key) ?? null));
        return {
          key: m.key,
          name: m.name,
          product: m.product,
          core: m.core,
          state: stateOf(m, holding, off),
          since: switched ? switched.since.toISOString() : null,
          scheduled: switches
            .filter((s) => s.module_key === m.key && s.effective_from.getTime() > now.getTime())
            .map((s) => ({ enabled: s.enabled, effectiveFrom: s.effective_from.toISOString() })),
          perStudentMonthPaise: dto.perStudentMonthPaise,
          needs: dto.needs,
          neededBy: dto.neededBy,
        };
      });

      return {
        schoolId,
        name: school.name,
        byProducts: holding.byProducts,
        students,
        feesCollectedThroughUs: collects,
        perStudentMonthPaise: perStudent,
        monthlyPaise: perStudent * students,
        items,
      };
    });
  }

  /**
   * Switches an optional module on or off for a school, from a moment.
   *
   * One transaction behind the per-school lock plan and product changes take
   * (all three move the gate). Refused, in order: a school that is not one
   * (404); a core module, a school not gated by products, or a module whose
   * product it does not hold at that moment, or a time outside the coming
   * year (422); a switch that changes nothing or a moment already taken (409);
   * switching off a module another one on needs, or on a module that needs one
   * that is off (409, naming them); and closing keys the school holds data in,
   * unacknowledged (409). Nothing is deleted.
   */
  async switch(schoolId: string, body: SwitchModule): Promise<ModuleSwitch> {
    const me = caller();
    const target = plugInModule(body.moduleKey);
    if (target.core) {
      throw new UnprocessableEntityException(
        `${target.name} is core to ${PRODUCTS[target.product].name}: it comes with the product and is not switched.`,
      );
    }
    const requested = body.effectiveFrom === undefined ? null : new Date(body.effectiveFrom);
    if (requested && requested.getTime() < Date.now() - GRACE_MS) {
      throw new UnprocessableEntityException('A module switch cannot start in the past. Leave effectiveFrom out for now.');
    }
    if (requested && requested.getTime() > Date.now() + HORIZON_DAYS * 86_400_000) {
      throw new UnprocessableEntityException('A module switch starts within a year.');
    }
    const collects = await this.collectsThroughUs(schoolId);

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
        const at = when[0]?.at ?? new Date();

        const holding = holdingAt(await readProductChanges(client, schoolId), schoolId, at);
        if (!holding.byProducts) {
          throw new UnprocessableEntityException(
            `${school.name} is on a plan, not on products: its modules are the plan's. Give it a product first.`,
          );
        }
        if (!holding.held.some((h) => h.key === target.product)) {
          throw new UnprocessableEntityException(
            `${school.name} does not hold ${PRODUCTS[target.product].name} at that moment, so ${target.name} is not switched.`,
          );
        }

        const switches = await readModuleSwitches(client, schoolId);
        const off = switchedOffAt(switches, schoolId, at);
        const isOn = !off.includes(target.key);
        if (isOn === body.enabled) {
          throw new ConflictException(`${target.name} is already ${body.enabled ? 'on' : 'off'} for ${school.name} at that moment.`);
        }

        const applies = (need: ModuleNeed) => need.when !== 'fees_collected_through_us' || collects;
        if (!body.enabled) {
          const needing = PLUG_IN_MODULES.filter(
            (m) =>
              stateOf(m, holding, off) !== 'not_held' &&
              stateOf(m, holding, off) !== 'off' &&
              m.needs.some((n) => n.module === target.key && applies(n)),
          );
          if (needing.length > 0) {
            throw new ConflictException({
              statusCode: 409,
              error: 'Conflict',
              code: 'needed_by_other_modules',
              message: `${needing.map((m) => m.name).join(', ')} need${needing.length === 1 ? 's' : ''} ${target.name}. Switch ${needing.length === 1 ? 'it' : 'them'} off first.`,
              modules: needing.map((m) => m.key),
            });
          }
        } else {
          const missing = target.needs
            .filter(applies)
            .map((n) => plugInModule(n.module))
            .filter((m) => stateOf(m, holding, off) === 'off' || stateOf(m, holding, off) === 'not_held');
          if (missing.length > 0) {
            throw new ConflictException({
              statusCode: 409,
              error: 'Conflict',
              code: 'needs_other_modules',
              message: `${target.name} needs ${missing.map((m) => m.name).join(', ')}. Switch ${missing.length === 1 ? 'it' : 'them'} on first.`,
              modules: missing.map((m) => m.key),
            });
          }
        }

        // What switching off closes now: its keys the school could reach.
        const closed = body.enabled
          ? []
          : target.permissionKeys.filter((k) => reachable(school.modules_enabled, k));
        const withData: string[] = [];
        for (const key of closed) if (await holdsData(client, schoolId, key)) withData.push(key);
        refuseUnlessAcknowledged(withData, body.acknowledgeClosedModules);

        const { rows } = await client.query<{ id: string; effective_from: Date }>(
          `INSERT INTO tenant_module_switch
             (tenant_id, branch_id, school_id, module_key, enabled, effective_from, reason,
              acknowledged_modules, assigned_by, assigned_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
           RETURNING id, effective_from`,
          [branchId, schoolId, target.key, body.enabled, at, body.reason.trim(), JSON.stringify(withData), me.userId, me.label],
        );
        const made = rows[0];
        if (!made) throw new ConflictException('The switch could not be recorded.');

        audit({
          action: body.enabled ? 'tenant.module_switched_on' : 'tenant.module_switched_off',
          entityType: SWITCH_ENTITY,
          entityId: made.id,
          branchId,
          summary: `Switched ${target.name} ${body.enabled ? 'on' : 'off'} for ${school.name} from ${at.toISOString()}`,
          reason: body.reason.trim(),
          before: { moduleKey: target.key, enabled: isOn },
          after: {
            schoolId,
            moduleKey: target.key,
            enabled: body.enabled,
            effectiveFrom: at.toISOString(),
            closedModules: closed,
            closedModulesWithData: withData,
          },
        });

        return {
          id: made.id,
          schoolId,
          moduleKey: target.key,
          enabled: body.enabled,
          effectiveFrom: made.effective_from.toISOString(),
          closedModules: closed,
          closedModulesWithData: withData,
        };
      })
      .catch((error: unknown) => {
        if ((error as { constraint?: string }).constraint === 'tenant_module_switch_one_per_moment') {
          throw new ConflictException('Another switch of this module already starts for this school at that moment.');
        }
        throw error;
      });
  }

  /**
   * Whether a school collects fees through us: it has a payout account the
   * aggregator has not suspended (0023). The condition on Hostel's and
   * Store's need of Accounts. Read inside the school's own tenant, one
   * boolean, as the permission service reads a plan refusal.
   */
  private async collectsThroughUs(schoolId: string): Promise<boolean> {
    return this.db.withTenant(schoolId, async (client: PoolClient) => {
      const { rows } = await client.query<{ yes: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM payout_account WHERE tenant_id = $1 AND status <> 'suspended') AS yes",
        [schoolId],
      );
      return rows[0]?.yes === true;
    });
  }
}

// ------------------------------------------------------------------- helpers

/** Where a plug-in module stands for a school holding these products, with these switched off. */
export function stateOf(
  m: PlugInModule,
  holding: Holding,
  off: readonly PlugInModuleKey[],
): 'included' | 'on' | 'off' | 'not_held' {
  const held = holding.held.length > 0 && (m.everyProduct || holding.held.some((h) => h.key === m.product));
  if (!held) return 'not_held';
  if (m.core) return 'included';
  return off.includes(m.key) ? 'off' : 'on';
}

export function toDto(m: PlugInModule, price: number | null): PlugInModuleDto {
  return {
    key: m.key,
    name: m.name,
    product: m.product,
    core: m.core,
    everyProduct: m.everyProduct,
    permissionKeys: [...m.permissionKeys],
    plannedKeys: [...m.plannedKeys],
    needs: m.needs.map((n) => ({ ...n })),
    perStudentMonthPaise: price,
    neededBy: PLUG_IN_MODULES.filter((other) => other.needs.some((n) => n.module === m.key)).map((o) => o.key),
  };
}
