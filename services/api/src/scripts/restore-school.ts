import { Client } from 'pg';
import { RestoreRefused, applyRestore, planRestore, recordFailure, recordPlan } from '../restore/one-school';
import type { RestorePlan } from '../restore/one-school';

/**
 * Restores one school from a copy of the database (S4-PLT-45).
 *
 *   restore-school dry-run  --scratch <url> --school <id> [--request <id>]
 *   restore-school rehearse --scratch <url> --school <id>
 *   restore-school apply    --scratch <url> --school <id> --request <id>
 *
 * dry-run    Reads both databases and prints what would change, per table. With
 *            a request, attaches the result for a second operator to approve.
 * rehearse   Does everything the apply does, checks included, and rolls back.
 * apply      Commits, against a request a second operator approved.
 *
 * The live database is DATABASE_MIGRATION_URL or --live. It needs a role that can
 * set session_replication_role and become ai_school_restore. --scratch is a
 * database restored from a backup, migrated to the same version; this tool does
 * not make one, and making one on RDS is unproven until S4-PLT-52.
 */
function args(argv: readonly string[]): { command: string; flags: Map<string, string> } {
  const [command = '', ...rest] = argv;
  const flags = new Map<string, string>();
  for (let i = 0; i < rest.length; i += 2) flags.set(rest[i]!.replace(/^--/, ''), rest[i + 1] ?? '');
  return { command, flags };
}

function print(plan: RestorePlan): void {
  const out = process.stdout;
  out.write(`\n${plan.schoolName} (${plan.tenantId})\n`);
  out.write(`  compared ${plan.rowsCompared} rows in ${plan.tablesChecked} tables\n\n`);
  out.write('  table                                    treatment   back  changed  removed\n');
  for (const t of plan.tables) {
    out.write(`  ${t.table.padEnd(40)} ${t.treatment.padEnd(10)} ${String(t.insert).padStart(5)} ${String(t.update).padStart(8)} ${String(t.delete).padStart(8)}\n`);
  }
  out.write(`\n  ${plan.totals.insert} back, ${plan.totals.update} changed, ${plan.totals.delete} removed\n`);
  if (plan.moneyChanges) out.write(`  MONEY: ${plan.moneyChanges} rows recording money are removed or changed.\n`);
  out.write(`  fingerprint ${plan.fingerprint}\n\n`);
}

async function main(): Promise<void> {
  const { command, flags } = args(process.argv.slice(2));
  const liveUrl = flags.get('live') ?? process.env['DATABASE_MIGRATION_URL'];
  const scratchUrl = flags.get('scratch');
  const school = flags.get('school');
  const request = flags.get('request');
  if (!['dry-run', 'rehearse', 'apply'].includes(command) || !liveUrl || !scratchUrl || !school) {
    process.stderr.write('Usage: restore-school dry-run|rehearse|apply --scratch <url> --school <id> [--request <id>] [--live <url>]\n');
    process.exitCode = 2;
    return;
  }
  const live = new Client({ connectionString: liveUrl });
  const scratch = new Client({ connectionString: scratchUrl });
  await live.connect();
  await scratch.connect();
  try {
    if (command === 'dry-run') {
      const plan = await planRestore(live, scratch, school);
      print(plan);
      if (request) {
        await recordPlan(live, request, plan);
        process.stdout.write(`  Attached to request ${request}. A second operator approves it on the platform console.\n`);
      }
    } else if (command === 'rehearse') {
      const result = await applyRestore(live, scratch, school, { commit: false });
      print(result);
      process.stdout.write('  Everything held. Rolled back: nothing was changed.\n');
    } else {
      if (!request) throw new RestoreRefused('no_approval', 'apply needs --request.');
      try {
        const result = await applyRestore(live, scratch, school, { requestId: request, commit: true });
        print(result);
        process.stdout.write(`  Committed. ${result.queuedCancelled} queued messages will not be sent.\n`);
      } catch (error) {
        await recordFailure(live, request, error instanceof Error ? error.message : String(error));
        throw error;
      }
    }
  } finally {
    await live.end();
    await scratch.end();
  }
}

main().catch((error: unknown) => {
  const refused = error instanceof RestoreRefused;
  process.stderr.write(`${refused ? `Refused (${error.code})` : 'Failed'}: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
