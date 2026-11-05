import { createHash } from 'node:crypto';
import type { ClientBase, QueryResultRow } from 'pg';
import { QUEUED_MESSAGES, TABLE_TREATMENTS } from './tables';
import type { Treatment } from './tables';

/**
 * Restoring one school from a copy of the whole database (S4-PLT-45).
 *
 * Somebody restores a backup into a scratch database, which is not this file's
 * business and has not been proven against real RDS (S4-PLT-52). This takes
 * that scratch database and one school, says what would change table by table,
 * and, once a second operator has approved exactly that, makes it so.
 *
 * WHAT HOLDS OTHER SCHOOLS OUT
 *
 * Every read and write of the live database happens as ai_school_restore, a role
 * whose only policies are `tenant_id = app_current_tenant_id()` (0280). A bug
 * here cannot name another school's row; Postgres will not show it one. It holds
 * only SELECT and INSERT on audit_event, so the trail cannot be overwritten
 * either, whatever this code says.
 *
 * WHY THE TRIGGERS ARE OFF
 *
 * The school's rows have to come back as they were: updated_at, sync stamps and
 * totals included, and without a notification firing or a ledger guard refusing.
 * session_replication_role = replica does that for this transaction alone. It
 * also turns off foreign key checks and cascades, which is what lets rows return
 * through the cycles in the schema, and means a delete cannot cascade into
 * another school. The checks are done by hand before commit (`orphans`), against
 * every foreign key with a row in play, and any failure rolls the lot back.
 *
 * WHAT HOLDS THE SCHOOL STILL
 *
 * The live row of `tenant` is locked for the transaction. Every audited write
 * inserts into a table with a foreign key to it, so that school's writes wait and
 * no other school's do. The diff is then taken again under the lock, and if it is
 * not what was approved nothing happens.
 *
 * The tool does not choose what to do with a table it has not been told about,
 * in either database. It refuses.
 */
export class RestoreRefused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'RestoreRefused';
  }
}

const RESTORE_ROLE = 'ai_school_restore';
const BATCH = 500;

export interface TablePlan {
  table: string;
  treatment: Treatment;
  /** Rows the copy has and live does not. */
  insert: number;
  /** Rows in both that differ. */
  update: number;
  /** Rows live has and the copy does not. */
  delete: number;
  /** Rows the same in both. */
  same: number;
}

export interface RestorePlan {
  tenantId: string;
  schoolName: string;
  tables: TablePlan[];
  totals: { insert: number; update: number; delete: number; same: number };
  /** Rows of money tables that would be removed or changed: what the approver must acknowledge. */
  moneyChanges: number;
  tablesChecked: number;
  rowsCompared: number;
  /** Over every row that would change. The apply refuses when it no longer matches. */
  fingerprint: string;
}

export interface RestoreResult extends RestorePlan {
  committed: boolean;
  queuedCancelled: number;
}

interface TableShape {
  name: string;
  treatment: Treatment;
  /** Every column, generated ones aside, in a stable order. */
  columns: { name: string; type: string }[];
  primaryKey: string[];
}

type Diff = {
  shape: TableShape;
  inserts: string[][];
  updates: string[][];
  deletes: string[][];
  same: number;
  /** One line per changed row, hashes included: what the fingerprint is taken over. */
  lines: string[];
};

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Every value as Postgres's own text, so nothing is reshaped by passing through JavaScript. */
const RAW = { getTypeParser: () => (value: string) => value };

async function rawRows<T extends QueryResultRow>(client: ClientBase, text: string, values: unknown[] = []): Promise<T[]> {
  return (await client.query<T>({ text, values, types: RAW as never })).rows;
}

/** The same text from both databases, or the same row would hash differently. */
async function settle(client: ClientBase): Promise<void> {
  await client.query(`
    SET LOCAL TimeZone = 'UTC';
    SET LOCAL DateStyle = 'ISO, YMD';
    SET LOCAL IntervalStyle = 'postgres';
    SET LOCAL extra_float_digits = 3;
    SET LOCAL bytea_output = 'hex';
  `);
}

/** Tables, columns and primary keys of the schema, as this connection sees them. */
async function catalogue(client: ClientBase): Promise<Map<string, Omit<TableShape, 'treatment'>>> {
  const { rows } = await client.query<{ name: string; columns: { name: string; type: string }[]; pk: string[] | null }>(`
    SELECT c.relname AS name,
           (SELECT json_agg(json_build_object('name', a.attname, 'type', format_type(a.atttypid, a.atttypmod)) ORDER BY a.attname)
              FROM pg_attribute a
             WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '') AS columns,
           (SELECT array_agg(a.attname::text ORDER BY a.attname)
              FROM pg_constraint k
              JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
             WHERE k.conrelid = c.oid AND k.contype = 'p') AS pk
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition`);
  return new Map(rows.map((r) => [r.name, { name: r.name, columns: r.columns ?? [], primaryKey: r.pk ?? [] }]));
}

/**
 * Whether the two databases are the same shape and every table is known.
 *
 * Everything that could make the tool guess is a refusal: a table nobody has
 * decided about, a table or column on one side only, a primary key missing, a
 * migration applied on one side only.
 */
async function shapes(live: ClientBase, scratch: ClientBase): Promise<TableShape[]> {
  const [mine, theirs] = await Promise.all([catalogue(live), catalogue(scratch)]);

  const unknown = [...new Set([...mine.keys(), ...theirs.keys()])].filter((t) => !TABLE_TREATMENTS.has(t)).sort();
  if (unknown.length) {
    throw new RestoreRefused(
      'unknown_table',
      `Nobody has decided what a restore does to: ${unknown.join(', ')}. Add them to restore/tables.ts. Nothing was changed.`,
    );
  }
  const gone = [...TABLE_TREATMENTS.keys()].filter((t) => !mine.has(t) || !theirs.has(t)).sort();
  if (gone.length) {
    throw new RestoreRefused('missing_table', `Named in restore/tables.ts but missing from a database: ${gone.join(', ')}.`);
  }

  const out: TableShape[] = [];
  for (const [name, table] of mine) {
    const treatment = TABLE_TREATMENTS.get(name)!;
    if (treatment === 'global') continue;
    const other = theirs.get(name)!;
    if (JSON.stringify(table.columns) !== JSON.stringify(other.columns)) {
      throw new RestoreRefused(
        'schema_differs',
        `${name} has different columns in the live and restored databases. Migrate the restored copy to the same version first.`,
      );
    }
    if (treatment !== 'keep' && !table.primaryKey.length) {
      throw new RestoreRefused('no_primary_key', `${name} has no primary key, so its rows cannot be matched.`);
    }
    out.push({ ...table, treatment });
  }

  const versions = async (client: ClientBase) =>
    (await client.query<{ version: string }>('SELECT version FROM schema_migration ORDER BY version')).rows.map((r) => r.version).join(',');
  if ((await versions(live)) !== (await versions(scratch))) {
    throw new RestoreRefused(
      'migrations_differ',
      'The live and restored databases are on different migrations. Migrate the restored copy to the same version first.',
    );
  }
  return out;
}

/** Two connections to one database would make every row "the same" and hide any mistake. */
async function refuseSameDatabase(live: ClientBase, scratch: ClientBase): Promise<void> {
  const id = async (client: ClientBase) =>
    (await client.query<{ id: string }>(`SELECT (SELECT system_identifier::text FROM pg_control_system()) || '/' || current_database() AS id`)).rows[0]!.id;
  if ((await id(live)) === (await id(scratch))) {
    throw new RestoreRefused('same_database', 'The restored copy and the live database are the same database.');
  }
}

/** The role must reach every table the tool will touch, or a new table would read as empty. */
async function refuseUnreachable(live: ClientBase, tables: readonly TableShape[]): Promise<void> {
  const touched = tables.filter((t) => t.treatment !== 'keep').map((t) => t.name);
  const { rows } = await live.query<{ name: string }>(
    `SELECT c.relname AS name
       FROM unnest($1::text[]) AS t(name)
       JOIN pg_class c ON c.relname = t.name AND c.relnamespace = 'public'::regnamespace
      WHERE NOT has_table_privilege($2, c.oid, 'SELECT')
         OR NOT EXISTS (SELECT 1 FROM pg_policy p JOIN pg_roles r ON r.oid = ANY (p.polroles)
                         WHERE p.polrelid = c.oid AND r.rolname = $2)`,
    [touched, RESTORE_ROLE],
  );
  if (rows.length) {
    throw new RestoreRefused(
      'role_cannot_reach',
      `${RESTORE_ROLE} has no grant or policy on: ${rows.map((r) => r.name).sort().join(', ')}. A migration must give it them.`,
    );
  }
}

async function refuseNotASchool(live: ClientBase, scratch: ClientBase, tenantId: string): Promise<string> {
  const read = async (client: ClientBase) =>
    (await client.query<{ kind: string; name: string }>('SELECT kind, name FROM tenant WHERE id = $1', [tenantId])).rows[0];
  const mine = await read(live);
  if (!mine) throw new RestoreRefused('no_such_school', 'That school is not in the live database.');
  if (mine.kind !== 'school') {
    throw new RestoreRefused('not_a_school', `This tool restores schools. That tenant is of kind ${mine.kind}.`);
  }
  if (!(await read(scratch))) throw new RestoreRefused('not_in_copy', 'That school is not in the restored copy.');
  return mine.name;
}

/** The primary key and a hash of the row, from either side. */
async function rowHashes(client: ClientBase, shape: TableShape, tenantId: string): Promise<Map<string, string>> {
  const pk = shape.primaryKey.map((c) => `${ident(c)}::text`);
  const row = shape.columns.map((c) => ident(c.name)).join(', ');
  const rows = await rawRows<{ k: string[] | string; h: string }>(
    client,
    `SELECT to_json(ARRAY[${pk.join(', ')}])::text AS k, md5(ROW(${row})::text) AS h
       FROM ${ident(shape.name)} WHERE tenant_id = $1`,
    [tenantId],
  );
  return new Map(rows.map((r) => [r.k as string, r.h]));
}

async function diffTable(live: ClientBase, scratch: ClientBase, shape: TableShape, tenantId: string): Promise<Diff> {
  const mine = await rowHashes(live, shape, tenantId);
  if (shape.treatment === 'clear') {
    return {
      shape,
      inserts: [],
      updates: [],
      deletes: [...mine.keys()].map((k) => JSON.parse(k) as string[]),
      same: 0,
      lines: [...mine].map(([k, h]) => `${shape.name}:d:${k}:${h}`),
    };
  }
  const theirs = await rowHashes(scratch, shape, tenantId);
  const diff: Diff = { shape, inserts: [], updates: [], deletes: [], same: 0, lines: [] };
  const append = shape.treatment === 'append';
  for (const [key, hash] of theirs) {
    const here = mine.get(key);
    if (here === undefined) {
      diff.inserts.push(JSON.parse(key) as string[]);
      diff.lines.push(`${shape.name}:i:${key}:${hash}`);
    } else if (here === hash) diff.same += 1;
    else {
      diff.updates.push(JSON.parse(key) as string[]);
      if (!append) diff.lines.push(`${shape.name}:u:${key}:${here}:${hash}`);
    }
  }
  for (const [key, here] of mine) {
    if (theirs.has(key)) continue;
    diff.deletes.push(JSON.parse(key) as string[]);
    if (!append) diff.lines.push(`${shape.name}:d:${key}:${here}`);
  }
  // The trail keeps what happened after the restore point, and a row it holds
  // is not rewritten.
  if (append) {
    diff.same += diff.updates.length + diff.deletes.length;
    diff.updates = [];
    diff.deletes = [];
  }
  return diff;
}

/**
 * Parents before children, by foreign key. Cycles have no such order, so what is
 * left over goes last, by name, and is held by the check before commit.
 */
async function dependencyOrder(live: ClientBase, names: readonly string[]): Promise<string[]> {
  const { rows } = await live.query<{ child: string; parent: string }>(`
    SELECT DISTINCT c.relname AS child, p.relname AS parent
      FROM pg_constraint k
      JOIN pg_class c ON c.oid = k.conrelid
      JOIN pg_class p ON p.oid = k.confrelid
     WHERE k.contype = 'f' AND c.relnamespace = 'public'::regnamespace AND c.oid <> p.oid`);
  const wanted = new Set(names);
  const waitingOn = new Map(names.map((n) => [n, new Set<string>()]));
  for (const { child, parent } of rows) {
    if (wanted.has(child) && wanted.has(parent)) waitingOn.get(child)!.add(parent);
  }
  const order: string[] = [];
  const left = new Set([...names].sort());
  for (;;) {
    const ready = [...left].filter((n) => [...waitingOn.get(n)!].every((p) => !left.has(p)));
    if (!ready.length) break;
    for (const n of ready) {
      order.push(n);
      left.delete(n);
    }
  }
  return [...order, ...left];
}

function planFrom(tenantId: string, schoolName: string, diffs: readonly Diff[]): RestorePlan {
  const tables = diffs.map((d) => ({
    table: d.shape.name,
    treatment: d.shape.treatment,
    insert: d.inserts.length,
    update: d.updates.length,
    delete: d.deletes.length,
    same: d.same,
  }));
  const add = (key: 'insert' | 'update' | 'delete' | 'same') => tables.reduce((n, t) => n + t[key], 0);
  const lines = diffs.flatMap((d) => d.lines);
  const totals = { insert: add('insert'), update: add('update'), delete: add('delete'), same: add('same') };
  return {
    tenantId,
    schoolName,
    tables: tables.filter((t) => t.insert + t.update + t.delete > 0).sort((a, b) => a.table.localeCompare(b.table)),
    totals,
    moneyChanges: tables.filter((t) => t.treatment === 'money').reduce((n, t) => n + t.update + t.delete, 0),
    tablesChecked: diffs.length,
    rowsCompared: totals.insert + totals.update + totals.delete + totals.same,
    fingerprint: createHash('sha256').update(lines.sort().join('\n')).digest('hex'),
  };
}

async function beginReading(client: ClientBase): Promise<void> {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await settle(client);
}

/** Works as the restricted role, on one school. Set in this transaction only. */
async function becomeSchool(live: ClientBase, tenantId: string): Promise<void> {
  await live.query(`SET LOCAL ROLE ${RESTORE_ROLE}`);
  await live.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
}

async function compute(live: ClientBase, scratch: ClientBase, tables: readonly TableShape[], tenantId: string): Promise<Diff[]> {
  const out: Diff[] = [];
  for (const shape of tables) {
    if (shape.treatment === 'keep') continue;
    out.push(await diffTable(live, scratch, shape, tenantId));
  }
  return out;
}

/**
 * The dry run: what would change, per table. Read-only on both databases.
 *
 * Says what differs, not whether the result would hold together: a live row of
 * another school that needs a row being removed shows up when the apply checks,
 * and `applyRestore` with commit false runs all of it and rolls back.
 */
export async function planRestore(live: ClientBase, scratch: ClientBase, tenantId: string): Promise<RestorePlan> {
  await beginReading(live);
  await beginReading(scratch);
  try {
    await refuseSameDatabase(live, scratch);
    const name = await refuseNotASchool(live, scratch, tenantId);
    const tables = await shapes(live, scratch);
    await refuseUnreachable(live, tables);
    await becomeSchool(live, tenantId);
    return planFrom(tenantId, name, await compute(live, scratch, tables, tenantId));
  } finally {
    await live.query('ROLLBACK');
    await scratch.query('ROLLBACK');
  }
}

async function deleteRows(live: ClientBase, shape: TableShape, keys: readonly string[][], tenantId: string): Promise<void> {
  const pkTypes = shape.primaryKey.map((c) => shape.columns.find((x) => x.name === c)!.type);
  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH);
    const arrays = shape.primaryKey.map((_, n) => batch.map((k) => k[n]));
    const left = shape.primaryKey.map(ident).join(', ');
    const right = shape.primaryKey.map((_, n) => `k.c${n}::${pkTypes[n]}`).join(', ');
    const from = shape.primaryKey.map((_, n) => `$${n + 1}::text[]`).join(', ');
    const names = shape.primaryKey.map((_, n) => `c${n}`).join(', ');
    await live.query(
      `DELETE FROM ${ident(shape.name)} t
        WHERE t.tenant_id = $${shape.primaryKey.length + 1}
          AND (${left}) IN (SELECT ${right} FROM unnest(${from}) AS k(${names}))`,
      [...arrays, tenantId],
    );
  }
}

/** Copies rows named by primary key from the scratch database, as Postgres's own text. */
async function insertRows(
  live: ClientBase,
  scratch: ClientBase,
  shape: TableShape,
  keys: readonly string[][],
  tenantId: string,
): Promise<void> {
  const pkTypes = shape.primaryKey.map((c) => shape.columns.find((x) => x.name === c)!.type);
  const cols = shape.columns.map((c) => ident(c.name));
  const pkLeft = shape.primaryKey.map(ident).join(', ');
  const select = shape.columns.map((c) => `${ident(c.name)}::text AS ${ident(c.name)}`).join(', ');
  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH);
    const arrays = shape.primaryKey.map((_, n) => batch.map((k) => k[n]));
    const rows = await rawRows<Record<string, string | null>>(
      scratch,
      `SELECT ${select} FROM ${ident(shape.name)}
        WHERE tenant_id = $${shape.primaryKey.length + 1}
          AND (${pkLeft}) IN (
            SELECT ${shape.primaryKey.map((_, n) => `c${n}::${pkTypes[n]}`).join(', ')}
              FROM unnest(${shape.primaryKey.map((_, n) => `$${n + 1}::text[]`).join(', ')}) AS k(${shape.primaryKey.map((_, n) => `c${n}`).join(', ')}))`,
      [...arrays, tenantId],
    );
    const columns = shape.columns.map((c) => rows.map((r) => r[c.name] ?? null));
    const from = shape.columns.map((_, n) => `$${n + 1}::text[]`).join(', ');
    const aliases = shape.columns.map((_, n) => `c${n}`).join(', ');
    const casts = shape.columns.map((c, n) => `c${n}::${c.type}`).join(', ');
    await live.query(
      `INSERT INTO ${ident(shape.name)} (${cols.join(', ')})
       SELECT ${casts} FROM unnest(${from}) AS k(${aliases})`,
      columns,
    );
  }
}

interface ForeignKey {
  name: string;
  child: string;
  parent: string;
  childColumns: string[];
  parentColumns: string[];
}

/**
 * What the disabled foreign keys would have said.
 *
 * Two questions. This school's rows, each foreign key they hold: is what it names
 * still there? And a foreign key that does not carry tenant_id can point across
 * schools (an order at a vendor): does any other school's row name something
 * that has gone? Rows found either way are the restore's to answer for, so it
 * rolls back and says where.
 */
async function orphans(live: ClientBase, tables: readonly TableShape[], tenantId: string): Promise<{ key: string; child: string; parent: string; rows: number }[]> {
  const { rows } = await live.query<ForeignKey>(`
    SELECT k.conname AS name, c.relname AS child, p.relname AS parent,
           (SELECT array_agg(a.attname::text ORDER BY o.n) FROM unnest(k.conkey) WITH ORDINALITY AS o(att, n)
              JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = o.att) AS "childColumns",
           (SELECT array_agg(a.attname::text ORDER BY o.n) FROM unnest(k.confkey) WITH ORDINALITY AS o(att, n)
              JOIN pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = o.att) AS "parentColumns"
      FROM pg_constraint k
      JOIN pg_class c ON c.oid = k.conrelid
      JOIN pg_class p ON p.oid = k.confrelid
     WHERE k.contype = 'f' AND c.relnamespace = 'public'::regnamespace AND NOT c.relispartition AND k.conparentid = 0`);
  const inPlay = new Set(tables.filter((t) => t.treatment !== 'keep').map((t) => t.name));
  const hasTenant = new Set(tables.map((t) => t.name));
  const found: { key: string; child: string; parent: string; rows: number }[] = [];
  for (const fk of rows) {
    if (!inPlay.has(fk.child) && !inPlay.has(fk.parent)) continue;
    const present = fk.childColumns.map((c) => `ch.${ident(c)} IS NOT NULL`).join(' AND ');
    const match = fk.childColumns.map((c, i) => `pa.${ident(fk.parentColumns[i]!)} = ch.${ident(c)}`).join(' AND ');
    const missing = `NOT EXISTS (SELECT 1 FROM ${ident(fk.parent)} pa WHERE ${match})`;
    const childTenant = hasTenant.has(fk.child);
    const scopes: string[] = [];
    if (childTenant) scopes.push('ch.tenant_id = $1');
    // Only a key without tenant_id can cross from another school.
    if (childTenant && !fk.childColumns.includes('tenant_id') && inPlay.has(fk.parent)) scopes.length = 0;
    const where = [present, missing, ...scopes].join(' AND ');
    const { rows: counted } = await live.query<{ n: string }>(
      `SELECT count(*) AS n FROM ${ident(fk.child)} ch WHERE ${where}`,
      scopes.length ? [tenantId] : [],
    );
    const n = Number(counted[0]?.n ?? 0);
    if (n > 0) found.push({ key: fk.name, child: fk.child, parent: fk.parent, rows: n });
  }
  return found;
}

export interface ApplyOptions {
  /** The approved school_restore_request. Nothing commits without one. */
  requestId?: string | undefined;
  /** False runs everything, checks included, and rolls back: the full rehearsal. */
  commit: boolean;
}

interface RequestRow {
  id: string;
  tenant_id: string;
  target_tenant_id: string;
  status: string;
  requested_by: string;
  approved_by: string | null;
  plan_fingerprint: string | null;
  money_acknowledged: boolean;
  requested_by_label: string;
  approved_by_label: string | null;
  restore_point: string;
}

/**
 * The restore. One transaction on the live database: every row or none.
 *
 * A commit needs a request a second operator approved, for this school, with the
 * plan that is still true now. Those checks are here rather than in the command
 * line around it, so that nothing that calls this can skip them.
 */
export async function applyRestore(
  live: ClientBase,
  scratch: ClientBase,
  tenantId: string,
  options: ApplyOptions,
): Promise<RestoreResult> {
  if (options.commit && !options.requestId) {
    throw new RestoreRefused('no_approval', 'A restore commits only against an approved request.');
  }
  await beginReading(scratch);
  await live.query('BEGIN');
  try {
    await settle(live);
    await live.query(`SET LOCAL session_replication_role = replica`);
    await refuseSameDatabase(live, scratch);
    const name = await refuseNotASchool(live, scratch, tenantId);
    const tables = await shapes(live, scratch);
    await refuseUnreachable(live, tables);

    const platform = (await live.query<{ id: string }>(`SELECT id FROM tenant WHERE kind = 'platform' LIMIT 1`)).rows[0]?.id;
    let request: RequestRow | undefined;
    if (options.requestId) {
      if (!platform) throw new RestoreRefused('no_platform', 'This database has no platform tenant.');
      await becomeSchool(live, platform);
      request = (
        await rawRows<RequestRow>(live, 'SELECT * FROM school_restore_request WHERE id = $1 FOR UPDATE', [options.requestId])
      )[0];
      if (!request) throw new RestoreRefused('no_request', 'No such restore request.');
      if (request.target_tenant_id !== tenantId) {
        throw new RestoreRefused('wrong_school', 'That request is for another school.');
      }
      if (request.status !== 'approved') {
        throw new RestoreRefused('not_approved', `That request is ${request.status}, not approved.`);
      }
      if (!request.approved_by || request.approved_by === request.requested_by) {
        throw new RestoreRefused('one_operator', 'Two different operators have to agree to a restore.');
      }
      await live.query('RESET ROLE');
    }

    // This school's writes wait from here. Nobody else's do.
    await live.query('SELECT id FROM tenant WHERE id = $1 FOR UPDATE', [tenantId]);

    await becomeSchool(live, tenantId);
    const diffs = await compute(live, scratch, tables, tenantId);
    const plan = planFrom(tenantId, name, diffs);
    if (request) {
      if (plan.fingerprint !== request.plan_fingerprint) {
        throw new RestoreRefused(
          'plan_changed',
          'The school has changed since this was approved, so nothing was changed. Suspend it, plan again and have it approved again.',
        );
      }
      if (plan.moneyChanges > 0 && String(request.money_acknowledged) !== 't' && String(request.money_acknowledged) !== 'true') {
        throw new RestoreRefused(
          'money_not_acknowledged',
          `This removes or changes ${plan.moneyChanges} rows recording money, and the approval did not acknowledge that.`,
        );
      }
    }

    const byName = new Map(diffs.map((d) => [d.shape.name, d]));
    const order = await dependencyOrder(live, [...byName.keys()]);
    for (const table of [...order].reverse()) {
      const d = byName.get(table)!;
      await deleteRows(live, d.shape, [...d.deletes, ...d.updates], tenantId);
    }
    for (const table of order) {
      const d = byName.get(table)!;
      await insertRows(live, scratch, d.shape, [...d.inserts, ...d.updates], tenantId);
    }

    // Read back: the live rows now are the copy's rows, not merely some rows.
    const after = await compute(live, scratch, tables, tenantId);
    const off = after.filter((d) => d.inserts.length + d.updates.length + d.deletes.length > 0).map((d) => d.shape.name);
    if (off.length) {
      throw new RestoreRefused('did_not_match', `After copying, these still differ from the restored copy: ${off.join(', ')}.`);
    }

    let queuedCancelled = 0;
    for (const queued of QUEUED_MESSAGES) {
      queuedCancelled += (await live.query(queued.sql, [tenantId])).rowCount ?? 0;
    }

    // The checks have to see every school, which the restricted role cannot.
    await live.query('RESET ROLE');
    const broken = await orphans(live, tables, tenantId);
    if (broken.length) {
      const words = broken.slice(0, 8).map((b) => `${b.rows} row(s) of ${b.child} name a missing ${b.parent} (${b.key})`);
      throw new RestoreRefused('would_break_references', `Nothing was changed. ${words.join('; ')}.`);
    }

    if (!options.commit) {
      await live.query('ROLLBACK');
      return { ...plan, committed: false, queuedCancelled };
    }

    // The school's own trail says what happened to it, appended like anything else.
    await becomeSchool(live, tenantId);
    const summary = `Restored to ${request!.restore_point} by the platform: ${plan.totals.insert} rows came back, ${plan.totals.update} changed back, ${plan.totals.delete} removed`;
    const said = {
      restorePoint: request!.restore_point,
      requestedBy: request!.requested_by_label,
      approvedBy: request!.approved_by_label,
      totals: plan.totals,
      fingerprint: plan.fingerprint,
      tables: plan.tables,
    };
    await live.query(
      `INSERT INTO audit_event (tenant_id, actor_kind, actor_label, action, entity_type, entity_id, summary, after)
       VALUES ($1, 'system', $2, 'school.restored', 'tenant', $1, $3, $4::jsonb)`,
      [tenantId, `Platform restore, ${request!.requested_by_label} and ${request!.approved_by_label}`, summary, JSON.stringify(said)],
    );
    await live.query('RESET ROLE');

    await becomeSchool(live, platform!);
    await live.query(
      `UPDATE school_restore_request
          SET status = 'completed', completed_at = now(), result = $2::jsonb
        WHERE id = $1`,
      [request!.id, JSON.stringify({ ...plan, queuedCancelled })],
    );
    await live.query(
      `INSERT INTO audit_event (tenant_id, actor_kind, actor_label, action, entity_type, entity_id, summary, after)
       VALUES ($1, 'system', $2, 'school_restore.completed', 'school_restore_request', $3, $4, $5::jsonb)`,
      [platform, `Platform restore, ${request!.requested_by_label} and ${request!.approved_by_label}`, request!.id, `${name}: ${summary}`, JSON.stringify(said)],
    );

    await live.query('COMMIT');
    return { ...plan, committed: true, queuedCancelled };
  } catch (error) {
    await live.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await scratch.query('ROLLBACK').catch(() => undefined);
  }
}

/**
 * Attaches a dry run to a request, which is what a second operator approves.
 * Only an unapproved request takes one: a new plan is a new thing to agree to.
 */
export async function recordPlan(live: ClientBase, requestId: string, plan: RestorePlan): Promise<void> {
  await live.query('BEGIN');
  try {
    const platform = (await live.query<{ id: string }>(`SELECT id FROM tenant WHERE kind = 'platform' LIMIT 1`)).rows[0]?.id;
    if (!platform) throw new RestoreRefused('no_platform', 'This database has no platform tenant.');
    await becomeSchool(live, platform);
    const { rows } = await live.query<{ id: string }>(
      `UPDATE school_restore_request
          SET status = 'planned', plan = $2::jsonb, plan_fingerprint = $3, money_changes = $4, planned_at = now()
        WHERE id = $1 AND target_tenant_id = $5 AND status IN ('requested', 'planned')
        RETURNING id`,
      [requestId, JSON.stringify(plan), plan.fingerprint, plan.moneyChanges, plan.tenantId],
    );
    if (!rows[0]) throw new RestoreRefused('not_plannable', 'That request is for another school, or has moved past planning.');
    await live.query(
      `INSERT INTO audit_event (tenant_id, actor_kind, action, entity_type, entity_id, summary, after)
       VALUES ($1, 'system', 'school_restore.planned', 'school_restore_request', $2, $3, $4::jsonb)`,
      [platform, requestId, `Dry run for ${plan.schoolName}`, JSON.stringify({ totals: plan.totals, fingerprint: plan.fingerprint })],
    );
    await live.query('COMMIT');
  } catch (error) {
    await live.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

/** A restore that did not happen, written after its transaction has gone. */
export async function recordFailure(live: ClientBase, requestId: string, failure: string): Promise<void> {
  await live.query('BEGIN');
  try {
    const platform = (await live.query<{ id: string }>(`SELECT id FROM tenant WHERE kind = 'platform' LIMIT 1`)).rows[0]?.id;
    if (!platform) throw new RestoreRefused('no_platform', 'This database has no platform tenant.');
    await becomeSchool(live, platform);
    await live.query(
      `UPDATE school_restore_request SET status = 'failed', failure = $2, completed_at = now()
        WHERE id = $1 AND status = 'approved'`,
      [requestId, failure.slice(0, 2000)],
    );
    await live.query(
      `INSERT INTO audit_event (tenant_id, actor_kind, action, entity_type, entity_id, summary)
       VALUES ($1, 'system', 'school_restore.failed', 'school_restore_request', $2, $3)`,
      [platform, requestId, failure.slice(0, 500)],
    );
    await live.query('COMMIT');
  } catch (error) {
    await live.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}
