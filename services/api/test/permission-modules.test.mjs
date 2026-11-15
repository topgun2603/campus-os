import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Every permission a route asks for has to be one a school can hold.
 *
 * `@RequirePermission({ module, level })` takes two strings and
 * nothing checks either. The guard asks `role_permission`, so a
 * declaration nobody can satisfy denies everybody and says only "Not
 * permitted." The endpoint is unreachable and no test notices,
 * because a test that authors its own permission row will happily
 * author an impossible one.
 *
 * Both halves of that were live. `S2-WEB-06` shipped a module the
 * matrix does not define, and four older routes required a level no
 * preset role holds - including editing roles, which was a deadlock,
 * since granting the level would itself have needed it.
 *
 * These read the source rather than the running application: the
 * mistake happens when somebody types the string, and nothing needs
 * to be booted to catch it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');

const matrix = JSON.parse(readFileSync(MATRIX, 'utf8'));
const known = new Set(Object.keys(matrix.modules));

/** A implies W implies R, as the matrix says at the top of itself. */
const RANK = { R: 1, W: 2, A: 3 };

/**
 * The strongest level any preset role holds, per module.
 *
 * Roles are school-authored and a school may grant itself more. This
 * is about what a school has before it has authored anything: a route
 * above every preset is a route nobody can reach on the day they sign
 * up.
 */
const ceiling = {};
for (const cells of Object.values(matrix.roles)) {
  for (const [module, level] of Object.entries(cells)) {
    if (module.startsWith('$')) continue;
    ceiling[module] = Math.max(ceiling[module] ?? 0, RANK[level] ?? 0);
  }
}

/*
 * A creator tenant's preset (ADR-0020, app_creator_preset() in migration
 * 0157): modules no school holds, so not in the school matrix, but a preset
 * all the same - a creator holds them the day they sign up. Read from the
 * migration rather than copied, so the two cannot drift.
 */
const CREATOR_PRESET = readFileSync(join(HERE, '..', '..', '..', 'db', 'migrations', '0157_creator_preset.sql'), 'utf8');
const creatorModules = new Set();
for (const [, module, level] of CREATOR_PRESET.matchAll(/\('creator', 'Creator', '([a-z_]+)',\s*'([RWA])'\)/g)) {
  creatorModules.add(module);
  ceiling[module] = Math.max(ceiling[module] ?? 0, RANK[level]);
}

const DECLARATION =/@RequirePermission\(\{[^}]*module:\s*'([a-z_]+)'[^}]*level:\s*'([RWA])'/g;

function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.ts') ? [path] : [];
  });
}

function declarations() {
  return sources(SRC).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(DECLARATION)].map(([, module, level]) => ({
      where: file.slice(SRC.length + 1),
      module,
      level,
    })),
  );
}

test('the matrix has the ten modules the handoff names, and the eleven it does not', () => {
  // So that the two tests below cannot pass by reading an empty set.
  //
  // Twenty-one, not ten (appraisal, S4-API-08, is the structure document's "Teacher Appraisal &
  // Performance", sensitive HR data kept out of staff_hr_payroll): learning_progress is split out of smart_lms
  // (S3-API-15) so that recording a learner's progress is a cell a parent and
  // a pupil can hold without holding the library; course_purchases is split
  // out of it (S3-API-20) so that starting a purchase is a cell a guardian and
  // staff hold and a pupil does not; fee_payments is split out of
  // invoicing_payments (S2-PAY-08) so that paying a child's bill is a cell a
  // guardian holds without holding the office's; homework_submissions is split
  // out of smart_lms (S3-API-35) so that handing homework in is a cell a pupil
  // holds - and a school may give a guardian - without authoring anything. The
  // fifth, library (S4-API-01), is the handoff's "Library & inventory" screen,
  // which its matrix has no row for. The sixth, events (S4-API-04), is its
  // "Events & calendar" screen, likewise. The seventh and eighth, hostel and
  // facilities (S4-API-05), are the "Facilities & hostel" screen split in two so
  // that a maintenance role can hold the one without ever reading which child
  // sleeps in which bed. The ninth, consent (S4-API-06), holds the consent
  // evidence ADR-0018 asks the platform to keep, which the handoff's matrix
  // has no row for. The eleventh, claude_addon (S4-API-03), is the paid
  // Claude add-on the handoff predates: choosing the model and the cap, which
  // the gate opens only once the platform has switched it on. The twelfth and
  // thirteenth, alumni and donations (S4-API-10), are the "Alumni & donations" screen
  // split in two because one half is money. The fourteenth, group_benchmarking
  // (S4-API-12), is the Group / franchise "Benchmarking" screen, which the matrix
  // has no row for. The fifteenth, school_store (S4-MKT-01), is the "Store &
  // orders" screen and the parent-facing store, likewise. The sixteenth, support
  // (S4-API-22), is the platform support desk seen from a school. The seventeenth,
  // group_finance (S4-GRP-02), is the Group / franchise "Consolidated finance"
  // screen, likewise. The eighteenth, marketplace_purchase (S4-MKT-06), is a
  // school buying for itself. The nineteenth, transport_requests (S4-TRA-07), is a
  // guardian telling the bus about their own child. All nineteen are recorded as
  // deviations from the handoff in docs/design/README.md. The twentieth, careers
  // (S4-API-49), is a school's side of the careers network, which the handoff predates.
  // The twenty-first, inventory (S4-API-46), is the Inventory plug-in module (ADR-0029).
  // The twenty-second, chat (S4-API-110, ADR-0035), is moved out of smart_lms so that the
  // School ERP, which does not include the LMS, has teacher-parent chat.
  // Another module is a decision of the same weight, and should have to change
  // this number to land.
  assert.equal(known.size, 32);
  assert.ok(known.has('chat'));
  assert.ok(known.has('roles_audit'));
  assert.ok(known.has('learning_progress'));
  assert.ok(known.has('course_purchases'));
  assert.ok(known.has('fee_payments'));
  assert.ok(known.has('homework_submissions'));
  assert.ok(known.has('library'));
  assert.ok(known.has('inventory'));
  assert.ok(known.has('events'));
  assert.ok(known.has('hostel'));
  assert.ok(known.has('facilities'));
  assert.ok(known.has('appraisal'));
  assert.ok(known.has('consent'));
  assert.ok(known.has('claude_addon'));
  assert.ok(known.has('alumni'));
  assert.ok(known.has('donations'));
  assert.ok(known.has('group_benchmarking'));
  assert.ok(known.has('school_store'));
  assert.ok(known.has('marketplace_purchase'));
  assert.ok(known.has('transport_requests'));
  assert.ok(known.has('support'));
  assert.ok(known.has('group_finance'));
});

test('every module a route requires is one of them', () => {
  const wrong = declarations()
    .filter((d) => !known.has(d.module) && !creatorModules.has(d.module))
    .map((d) => `${d.where}: ${d.module}`);

  assert.deepEqual(
    wrong,
    [],
    `These name a module this product does not have, so nobody can reach them:\n${wrong.join('\n')}`,
  );
});

test('and every level it requires is one some preset role holds', () => {
  /*
   * The half that had been there longest. Four routes required
   * `roles_audit` at A when the highest any preset holds is W, so a
   * new school could not edit its own roles, register an SMS sender
   * or export - and the roles one could never be fixed from inside
   * the product.
   */
  const wrong = declarations()
    .filter((d) => (ceiling[d.module] ?? 0) < RANK[d.level])
    .map((d) => `${d.where}: ${d.module} at ${d.level}`);

  assert.deepEqual(
    wrong,
    [],
    `No preset role can satisfy these, so no new school can reach them:\n${wrong.join('\n')}`,
  );
});

test('and the declarations are actually found, so this cannot pass by reading nothing', () => {
  // The failure mode of a source-scanning test is a regex that stops
  // matching and a suite that goes quietly green.
  assert.ok(declarations().length > 40, `only found ${declarations().length} declarations`);
});
