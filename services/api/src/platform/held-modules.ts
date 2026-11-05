import type { Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { PLUG_IN_MODULES } from './plug-in-modules';
import type { SchoolModule } from './school-modules';

/**
 * What a school holds, for work nobody asked for by name (ADR-0029, S4-API-44).
 *
 * "Not held means not loaded." A school without Accounts should run no invoice
 * query when the reminders sweep comes past, and draw no fees tile. This is
 * about speed and cost, not access: `app_tenant_has_module` already refuses
 * every route and every grant, and this asks that same function rather than
 * deciding anything of its own, so it cannot disagree with the gate.
 *
 * By permission key, not by plug-in module, because a module can be partly open:
 * a Transport-only school holds Administrative for student_records and has no
 * staff_hr_payroll, so "holds Administrative" would run the leave query for it.
 *
 * Read fresh each time and never cached. A pass asks once per school, and a
 * switch made by an operator counts from the next pass.
 *
 * NOT for retention. ADR-0029 keeps a module's retention rules running after it
 * is switched off, so the sweeps that delete old data do not ask this.
 */
export class HeldModules {
  constructor(private readonly open: ReadonlySet<string>) {}

  holds(module: SchoolModule): boolean {
    return this.open.has(module);
  }
}

/** The narrow part of DatabaseService this needs. */
interface TenantReads {
  withTenant<T>(tenantId: string, fn: (client: PoolClient) => Promise<T>): Promise<T>;
}

const KEYS = [...new Set(PLUG_IN_MODULES.flatMap((m) => m.permissionKeys))];

/**
 * Inside the school's own transaction, so it can only learn about that school.
 * Throws when the database does: a dashboard must fail as a failure, because
 * tiles quietly missing would read as a school that does not have them.
 */
export async function readHeldModules(db: TenantReads, tenantId: string): Promise<HeldModules> {
  const open = await db.withTenant(tenantId, async (client) => {
    const { rows } = await client.query<{ key: string; open: boolean }>(
      'SELECT k AS key, app_tenant_has_module(app_current_tenant_id(), k) AS open FROM unnest($1::text[]) k',
      [KEYS],
    );
    return rows.filter((r) => r.open).map((r) => r.key);
  });
  return new HeldModules(new Set(open));
}

/**
 * The same, for a background job: it does not throw. A school whose holdings
 * cannot be read holds nothing for this pass, so its module work waits for the
 * next pass and the job carries on with what needs no module and with the other
 * schools. Never the other way round: a reminder sent to a school that switched
 * the module off cannot be taken back, and one a pass late is still on time.
 */
export async function heldModulesForJob(
  db: TenantReads,
  tenantId: string,
  logger: Pick<Logger, 'warn'>,
): Promise<HeldModules> {
  try {
    return await readHeldModules(db, tenantId);
  } catch (error) {
    logger.warn(`Could not read one school's modules, skipping its module work this pass: ${(error as Error).message}`);
    return new HeldModules(new Set());
  }
}
