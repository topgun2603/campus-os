import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import { tenant } from './fixture.mjs';

/**
 * The permission designer.
 *
 * "We ship presets; schools clone and tighten per module." The screen's job is
 * to make the consequence of a change visible before it is made: a permission
 * applies to everybody holding the role, at once, without their knowing.
 */
globalThis.SVGElement = class SVGElement {};
globalThis.HTMLElement = class HTMLElement {};

const { PermissionDesigner, RoleCard, Editor } = await import(
  '../dist-test/roles/PermissionDesigner.js'
);
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');

const role = (over = {}) => ({
  id: 'role-1',
  key: 'class_teacher',
  name: 'Class teacher',
  grantCount: 4,
  permissions: [
    { module: 'student_records', level: 'R', deny: ['medical_notes', 'counsellor_notes'] },
    { module: 'attendance', level: 'W' },
  ],
  ...over,
});

const card = (over = {}) =>
  renderToStaticMarkup(h(RoleCard, { role: role(over), onEdit: () => {} }));

const screen = (props = {}) =>
  renderToStaticMarkup(
    h(
      TenantProvider,
      { value: tenant() },
      h(PermissionDesigner, { load: () => new Promise(() => {}), ...props }),
    ),
  );

// ----------------------------------------------------------------- the card

test('a role says what it opens, in words rather than keys', async () => {
  const html = card();
  // Levels in words, not letters (owner, 2026-11-12).
  assert.match(html, /Student records · View/);
  assert.match(html, /Attendance · Edit/);
  assert.ok(!html.includes('student_records R'));
});

test('a masked field is shown as what the role cannot see', async () => {
  // "Sees a student record without the medical notes" is the sentence a school
  // admin is trying to construct, and the stored jsonb is not it.
  const html = card();
  assert.match(html, /Can’t see: Medical notes, Counsellor notes/);
});

test('how many people a role would change is on the card', async () => {
  // The first thing an admin needs: a role held by nobody can be edited
  // freely, one held by forty people cannot.
  assert.match(card(), /4 people hold this/);
  assert.match(card({ grantCount: 1 }), /1 person holds this/);
  assert.match(card({ grantCount: 0 }), /Held by nobody/);
});

test('a role that opens nothing says so rather than showing an empty row', async () => {
  // An empty row of pills is indistinguishable from a rendering failure.
  assert.match(card({ permissions: [] }), /Opens nothing/);
});

// --------------------------------------------------------------- the screen

test('the screen says what changing a row does before anybody opens one', async () => {
  const html = screen();
  assert.match(html, /changes it for everyone holding that role, at once/);
});

test('the editor says how far approve rights go until chains exist', async () => {
  // Moved here from the trail (S4-WEB-89): this is the page about Full, and
  // Full is what approves. Chains are S4-API-92.
  const html = screen();
  assert.match(html, /data-part="approvals-note"/);
  assert.match(html, /Each approval is one decision, by anyone with Full on that module/);
  assert.match(html, /chains of signatures/);
});

test('the loading state is rows, not a spinner', async () => {
  assert.match(screen(), /data-slot="skeleton"/);
});

// ---------------------------------------------------------------- the levels

test('none is offered as a level even though it is never stored', async () => {
  // A level of none is the absence of a row. It still has to be clickable:
  // "take this away" is the commonest change a school makes, and a designer
  // that could only add would be a designer that could only widen.
  const loaded = rendered();
  assert.match(loaded, /data-level="N"/);
  for (const [level, word] of [['N', 'No access'], ['R', 'View'], ['W', 'Edit'], ['A', 'Full']]) {
    assert.match(loaded, new RegExp(`data-level="${level}"[^>]*>${word}<`), `${level} reads as ${word}`);
  }
});

test('the editor warns in proportion to who it affects', async () => {
  const many = rendered({ grantCount: 12 });
  assert.match(many, /changes what 12 people can open, the moment you save/);

  const nobody = rendered({ grantCount: 0 });
  assert.match(nobody, /Nobody holds this role/);
});

test('a reason is asked for, and says where it goes', async () => {
  // The only part of the record a person writes. An audit trail full of
  // permission changes with no reasons is a trail that says what happened and
  // never why.
  const html = rendered();
  assert.match(html, /it goes on the record/);
});

test('fields to hide are only offered where the role opens the module', async () => {
  // "Cannot see the medical notes" beside a module the role cannot open at all
  // is a question with no meaning.
  const html = rendered({ permissions: [{ module: 'attendance', level: 'W' }] });
  // student_records is at N for this role, so its maskable fields are not
  // offered - the dash is.
  assert.match(html, /data-part="nothing-to-hide"/);
});

/**
 * The editor, with one role open in it.
 *
 * Rendered directly: effects do not run under react-dom/server, so the list
 * never loads and the editor can never be opened by a click here. What that
 * leaves uncovered is the wiring between the two, not the editor.
 */
function rendered(over = {}) {
  const data = { items: [role(over)], modules: ['student_records', 'attendance', 'roles_audit'] };
  return renderToStaticMarkup(
    h(Editor, {
      role: data.items[0],
      modules: data.modules,
      draft: Object.fromEntries(
        data.modules.map((m) => [
          m,
          data.items[0].permissions.find((p) => p.module === m)?.level ?? 'N',
        ]),
      ),
      deny: Object.fromEntries(
        data.items[0].permissions.map((p) => [p.module, [...(p.deny ?? [])]]),
      ),
      reason: '',
      saving: false,
      onLevel: () => {},
      onDeny: () => {},
      onReason: () => {},
      onCancel: () => {},
      onSave: () => {},
    }),
  );
}
