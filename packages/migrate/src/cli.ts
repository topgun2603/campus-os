#!/usr/bin/env node
import { resolve } from 'node:path';
import { migrate, status, MigrationError } from './index.js';
import { bootstrap } from './bootstrap.js';

/**
 * Migrations connect as the owner, which the running application deliberately
 * is not. DATABASE_MIGRATION_URL is a separate credential for that reason: an
 * API connected as the table owner would bypass every row level security
 * policy while appearing to enforce them.
 */
const url = process.env['DATABASE_MIGRATION_URL'];
const dir = resolve(process.env['MIGRATIONS_DIR'] ?? 'db/migrations');

function fail(message: string): never {
  process.stderr.write(`\n  ${message}\n\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  if (!url) {
    fail('DATABASE_MIGRATION_URL is not set. Copy .env.example to .env, or export it.');
  }

  const command = process.argv[2] ?? 'up';

  if (command === 'status') {
    const rows = await status({ databaseUrl: url, dir });
    if (!rows.length) {
      process.stdout.write(`\n  No migrations in ${dir}\n\n`);
      return;
    }
    process.stdout.write('\n');
    for (const r of rows) {
      const mark = r.state === 'applied' ? 'x' : ' ';
      const when = r.appliedAt ? r.appliedAt.toISOString().slice(0, 19).replace('T', ' ') : '';
      process.stdout.write(`  [${mark}] ${r.version}  ${r.name.padEnd(44)} ${when}\n`);
    }
    const pending = rows.filter((r) => r.state === 'pending').length;
    process.stdout.write(`\n  ${rows.length - pending} applied, ${pending} pending\n\n`);
    return;
  }

  /*
   * Creates the role the API connects as, then applies the migrations.
   *
   * One command rather than two, because the order is not optional and the
   * migrations grant table privileges to a role that has to exist first. On a
   * laptop this is already done - docker/postgres/init/01-roles.sql runs when
   * the data directory is created - so `up` on its own stays the everyday
   * command and this is what a managed database needs.
   */
  if (command === 'bootstrap') {
    const appPassword = process.env['APP_DATABASE_PASSWORD'];
    if (!appPassword) {
      fail(
        'APP_DATABASE_PASSWORD is not set. It is the password campus_os_app will ' +
          'authenticate with, and the API reads the matching URL from the same secret.',
      );
    }

    // Optional: only an environment that runs the AI service sets it.
    const aiPassword = process.env['AI_DATABASE_PASSWORD'] || undefined;

    const { created, aiCreated } = await bootstrap({
      databaseUrl: url,
      appPassword,
      ...(aiPassword ? { aiPassword } : {}),
    });
    process.stdout.write(
      `\n  campus_os_app ${created ? 'created' : 'already existed, password and grants reapplied'}\n`,
    );
    if (aiCreated !== undefined) {
      process.stdout.write(
        `  campus_os_ai ${aiCreated ? 'created' : 'already existed, password and grants reapplied'}\n`,
      );
    }

    const result = await migrate({ databaseUrl: url, dir });
    process.stdout.write('\n');
    for (const m of result.applied) process.stdout.write(`  applied  ${m.version}  ${m.name}\n`);
    process.stdout.write(
      `\n  ${result.applied.length} applied, ${result.alreadyApplied} already there.\n\n`,
    );
    return;
  }

  if (command !== 'up') {
    fail(`Unknown command "${command}". Use "up", "status" or "bootstrap".`);
  }

  const result = await migrate({ databaseUrl: url, dir });
  if (!result.applied.length) {
    process.stdout.write(`\n  Nothing to apply. ${result.alreadyApplied} already applied.\n\n`);
    return;
  }
  process.stdout.write('\n');
  for (const m of result.applied) process.stdout.write(`  applied  ${m.version}  ${m.name}\n`);
  process.stdout.write(`\n  ${result.applied.length} applied.\n\n`);
}

main().catch((error: unknown) => {
  // A MigrationError carries a message written for a human; anything else is a
  // bug in this tool and deserves its stack.
  if (error instanceof MigrationError) fail(error.message);
  throw error;
});
