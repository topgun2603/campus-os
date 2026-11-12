import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { createInterface } from 'node:readline';
import { hashPassword } from '../auth/password';
import { writeAuditEvents } from '../database/audit';
import type { AuditEvent } from '../database/audit';

/**
 * Makes a platform operator - the platform's super admin - or resets one's
 * password (S4-PLT-55).
 *
 *   pnpm platform:operator --email ops@example.com [--name "Ops Lead"] [--all-roles]
 *
 * --all-roles grants every platform-team role (S4-PLT-58): the platform
 * operator, and the Learn marketplace's and careers' operators beside it.
 * vendor is a seller's own role and is never granted here. For a login that
 * exists already an empty password keeps the current one, so adding roles
 * neither resets it nor ends anybody's sessions.
 *
 * Before this the only way to the first platform admin was seed:year, which
 * also builds a whole demo school. This does the one thing: a login in the
 * platform tenant, its password, and the platform_operator role, with the
 * audit rows in the same transaction. Run again for the same email and it
 * resets the password and ends that person's sessions, so a forgotten
 * password on a fresh deployment is one command too.
 *
 * The password is asked for, hidden, rather than taken as an argument: an
 * argument lands in shell history and in the process list. Piped on stdin it
 * is read from there, for a script. Ten characters at least, because that is
 * the sign-in API's floor (PasswordLoginDto) - a shorter one would make an
 * account nobody can sign in to.
 *
 * Needs the platform tenant first: pnpm platform:bootstrap.
 */
const MIN_LENGTH = 10;

const TEAM_ROLES = ['platform_operator', 'lms_operator', 'careers_operator'] as const;

async function main(): Promise<void> {
  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
  const email = arg('--email')?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Give the operator with --email you@example.com.');
  const name = arg('--name')?.trim() || email.split('@')[0]!;

  const roles: readonly string[] = process.argv.includes('--all-roles') ? TEAM_ROLES : ['platform_operator'];

  const password = await readPassword();
  if (password && password.length < MIN_LENGTH) throw new Error(`The password needs at least ${MIN_LENGTH} characters; sign-in refuses anything shorter.`);
  const hash = password ? await hashPassword(password) : null;

  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const tenant = (await client.query<{ id: string }>("SELECT id FROM tenant WHERE kind = 'platform'")).rows[0];
    if (!tenant) throw new Error('There is no platform tenant yet. Run pnpm platform:bootstrap first.');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenant.id]);
    const { userId, created, events } = await upsert(client, tenant.id, email, name, hash, roles);
    await writeAuditEvents(client, { tenantId: tenant.id, actorLabel: 'platform:operator command', actorRole: 'system', requestId: 'platform-operator' }, events);
    await client.query('COMMIT');
    const did = created ? 'created' : hash ? 'password reset for' : 'updated';
    process.stdout.write(`\n  ${did} ${email}  (${userId})  ${roles.join(', ')}\n\n`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

async function upsert(
  client: PoolClient,
  tenantId: string,
  email: string,
  name: string,
  hash: string | null,
  roles: readonly string[],
): Promise<{ userId: string; created: boolean; events: AuditEvent[] }> {
  const events: AuditEvent[] = [];
  const found = (await client.query<{ id: string; key: string }>('SELECT id, key FROM role WHERE tenant_id = $1 AND key = ANY($2)', [tenantId, roles])).rows;
  const missing = roles.filter((key) => !found.some((r) => r.key === key));
  if (missing.length) throw new Error(`The platform tenant has no ${missing.join(', ')} role. Run pnpm platform:bootstrap.`);

  let user = (await client.query<{ id: string }>('SELECT id FROM app_user WHERE tenant_id = $1 AND lower(email) = $2', [tenantId, email])).rows[0];
  const created = !user;
  if (!user && !hash) throw new Error('A new login needs a password.');
  if (!user) {
    user = (await client.query<{ id: string }>(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, name, email],
    )).rows[0]!;
    events.push({ action: 'user.created', entityType: 'user', entityId: user.id, summary: `${name} was given a platform login`, after: { email } });
  }

  const credential = hash
    ? await client.query(
        `INSERT INTO user_credential (user_id, tenant_id, password_hash) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
        [user.id, tenantId, hash],
      )
    : null;
  if (!created && credential?.rowCount) {
    // A new password ends every session the old one opened.
    const ended = await client.query(
      "UPDATE auth_session SET revoked_at = now(), revoked_reason = 'password_reset' WHERE user_id = $1 AND revoked_at IS NULL",
      [user.id],
    );
    events.push({ action: 'user.password_reset', entityType: 'user', entityId: user.id, summary: `Password reset from the command line; ${ended.rowCount ?? 0} sessions ended`, after: { email } });
  }

  for (const role of found) {
    const grant = await client.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [tenantId, user.id, role.id]);
    if (grant.rowCount) {
      events.push({ action: 'role_grant.created', entityType: 'user', entityId: user.id, summary: `${role.key} granted`, after: { role: role.key } });
    }
  }
  return { userId: user.id, created, events };
}

function arg(flag: string): string | undefined {
  const at = process.argv.indexOf(flag);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

/** Hidden at a terminal; the first line of stdin when piped. */
async function readPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin });
    for await (const line of rl) {
      rl.close();
      return line;
    }
    return '';
  }
  process.stdout.write('  Password (hidden; empty keeps an existing one): ');
  return new Promise((resolve) => {
    let typed = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    const onData = (key: string) => {
      if (key === '\r' || key === '\n' || key === '\u0004') {
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdin.off('data', onData);
        process.stdout.write('\n');
        resolve(typed);
      } else if (key === '\u0003') {
        process.stdout.write('\n');
        process.exit(130);
      } else if (key === '\u007f' || key === '\b') {
        typed = typed.slice(0, -1);
      } else {
        typed += key;
      }
    };
    process.stdin.on('data', onData);
  });
}

main().catch((error: unknown) => {
  process.stderr.write(`\n  ${(error as Error).message}\n\n`);
  process.exit(1);
});
