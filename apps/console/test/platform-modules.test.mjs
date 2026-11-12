import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type } from './platform-harness.mjs';

/**
 * A school's modules as tiles (S4-PLT-09): the operator's view grouped by
 * product, core included, optional switched from a date with the price before
 * and after, a dependency refusal that names the module; and the school's own
 * read-only tiles with "Ask for this module". Five states for both.
 */
const { SchoolModulesPanel, switchFromDraft, priceAfter } = await import('../dist-test/platform/ModuleTiles.js');
const { ModulesScreen } = await import('../dist-test/settings/ModulesScreen.js');
const { ModulesError } = await import('../dist-test/platform/modules.source.js');

const tile = (key, product, core, state, over = {}) => ({
  key, name: key, product, core, state, since: null, scheduled: [], perStudentMonthPaise: core ? null : 1_000, needs: [], neededBy: [], ...over,
});
const school = (over = {}) => ({
  schoolId: 'gw', name: 'Greenwood', byProducts: true, students: 400, feesCollectedThroughUs: true,
  perStudentMonthPaise: 12_000, monthlyPaise: 4_800_000,
  items: [
    tile('administrative', 'school_erp', true, 'included'),
    tile('academics', 'school_erp', true, 'included'),
    tile('accounts', 'school_erp', false, 'on', { neededBy: ['hostel', 'store'] }),
    tile('hostel', 'school_erp', false, 'on', { needs: [{ module: 'accounts', when: 'fees_collected_through_us', why: 'x' }] }),
    tile('library', 'school_erp', false, 'off'),
    tile('events', 'school_erp', false, 'on', { scheduled: [{ enabled: false, effectiveFrom: '2026-12-01T00:00:00.000Z' }] }),
    tile('learning', 'lms', true, 'not_held'),
    tile('transport', 'transport', true, 'included'),
  ],
  ...over,
});

function fakePlatform(over = {}) {
  const calls = [];
  return {
    calls,
    source: {
      ofSchool: over.ofSchool ?? (async () => school()),
      switchModule: async (id, body) => {
        calls.push([id, body]);
        if (over.switchModule) return over.switchModule(body);
        return { id: 's1', schoolId: id, moduleKey: body.moduleKey, enabled: body.enabled, effectiveFrom: 'x', closedModules: [], closedModulesWithData: [] };
      },
    },
  };
}
// The panel opens in a dialog (S4-PLT-65), a portal: its text is the dialog's.
const { FormDialog } = await import('../dist-test/platform/FormDialog.js');
const panel = (source) =>
  h(FormDialog, { open: true, onClose: () => undefined, name: 'school-modules', width: 1080 }, h(SchoolModulesPanel, { schoolId: 'gw', schoolName: 'Greenwood', source, onClose: () => undefined }));
const dialogText = () => window.document.querySelector('[data-dialog="school-modules"]').textContent;

test('tiles grouped by product: core included, optional on or off with its price, needs and schedule', async () => {
  const m = await mount(panel(fakePlatform().source));
  assert.deepEqual(m.all('[data-group]').map((g) => g.dataset.group), ['school_erp', 'lms', 'transport']);
  assert.equal(m.q('[data-tile="academics"]').dataset.state, 'included');
  assert.match(m.q('[data-tile="academics"] [data-part="tile-price"]').textContent, /In the product price/);
  assert.equal(m.q('[data-tile="academics"] [data-part="switch-off"]'), null, 'a core module is not switched');
  assert.match(m.q('[data-tile="library"] [data-part="tile-price"]').textContent, /\+₹10 per student a month/);
  assert.ok(m.q('[data-tile="library"] [data-part="switch-on"]'));
  assert.match(m.q('[data-tile="hostel"] [data-part="tile-needs"]').textContent, /Needs Accounts when fees are collected through us/);
  assert.match(m.q('[data-tile="accounts"] [data-part="tile-needed-by"]').textContent, /Hostel, Store/);
  assert.match(m.q('[data-tile="events"] [data-part="tile-scheduled"]').textContent, /Switches off/);
  assert.equal(m.q('[data-tile="learning"]').dataset.state, 'not_held');
  assert.match(m.q('[data-part="module-price"]').textContent, /₹120.*₹48,000/);
  await m.unmount();
});

test('switching off shows the price before and after, needs a reason, and is sent', async () => {
  const { source, calls } = fakePlatform();
  const m = await mount(panel(source));
  await click(m.q('[data-tile="events"] [data-part="switch-off"]'));
  assert.equal(m.container.querySelector('[data-form="switch-module"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="switch-module"]'), 'it is in a dialog');
  assert.match(m.q('[data-part="price-now"]').textContent, /₹120/);
  assert.match(m.q('[data-part="price-after"]').textContent, /₹110/);
  await click(m.q('[data-part="submit-switch"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Say why/);
  await type(m.q('[data-field="reason"]'), 'No events this term.');
  await click(m.q('[data-part="submit-switch"]'));
  await settle();
  assert.deepEqual(calls, [['gw', { moduleKey: 'events', enabled: false, reason: 'No events this term.' }]]);
  assert.match(m.q('[data-part="modules-message"]').textContent, /Events is switched off/);
  await m.unmount();
});

test('a module another one needs: the refusal names it', async () => {
  const { source } = fakePlatform({
    switchModule: () => {
      throw new ModulesError(409, 'Hostel needs Accounts.', 'needed_by_other_modules', ['hostel']);
    },
  });
  const m = await mount(panel(source));
  await click(m.q('[data-tile="accounts"] [data-part="switch-off"]'));
  await type(m.q('[data-field="reason"]'), 'Cheaper.');
  await click(m.q('[data-part="submit-switch"]'));
  await settle();
  assert.match(m.q('[data-part="refused"]').textContent, /Accounts is needed by Hostel\. Switch Hostel off first/);
  await m.unmount();
});

test('switch drafts: a past date is refused; the price after follows the module price', () => {
  const past = new Date(Date.now() - 86_400_000).toISOString();
  assert.deepEqual(switchFromDraft('library', true, { effectiveFrom: past, reason: 'Late.' }), { problem: 'start' });
  const s = school();
  assert.equal(priceAfter(s, s.items.find((i) => i.key === 'library'), true), 13_000);
});

test('the operator panel: loading, error, offline, no permission, and a school on a plan says so', async () => {
  const loading = await mount(panel(fakePlatform({ ofSchool: () => new Promise(() => {}) }).source));
  assert.ok(loading.q('[data-skeleton="school-modules"]'));
  await loading.unmount();
  const broken = await mount(panel(fakePlatform({ ofSchool: failing(ModulesError, 500) }).source));
  assert.match(dialogText(), /could not be loaded/);
  await broken.unmount();
  const offline = await mount(panel(fakePlatform({ ofSchool: failing(ModulesError, 0) }).source));
  assert.match(dialogText(), /You are offline/);
  await offline.unmount();
  const refused = await mount(panel(fakePlatform({ ofSchool: failing(ModulesError, 403) }).source));
  assert.match(dialogText(), /Schools and plans \(platform\)/);
  await refused.unmount();
  const plan = await mount(panel(fakePlatform({ ofSchool: async () => school({ byProducts: false }) }).source));
  assert.ok(plan.q('[data-part="on-plan-note"]'));
  await plan.unmount();
});

// ------------------------------------------------------------ the school's own

const mine = () => ({
  items: [
    { key: 'administrative', name: 'Administrative', product: 'school_erp', core: true, state: 'on' },
    { key: 'library', name: 'Library', product: 'school_erp', core: false, state: 'off' },
    { key: 'sports', name: 'Sports', product: 'school_erp', core: false, state: 'coming' },
    { key: 'transport', name: 'Transport', product: 'transport', core: true, state: 'on' },
  ],
});

test("the school's tiles: read-only, counts, and asking for a module raises a ticket", async () => {
  const asked = [];
  const source = { mine: async () => mine(), request: async (key, note) => (asked.push([key, note]), { ticketId: 't', number: 7 }) };
  const m = await mount(h(ModulesScreen, { source }));
  assert.match(m.q('[data-part="my-stats"]').textContent, /Modules on.*2/);
  assert.equal(m.all('[data-part="switch-off"]').length, 0, 'the school switches nothing');
  assert.equal(m.all('[data-part="ask"]').length, 1, 'only an off module can be asked for');
  await click(m.q('[data-tile="library"] [data-part="ask"]'));
  assert.ok(window.document.querySelector('[data-dialog="ask-module"] [data-form="ask-module"]'), 'the ask form opens in a dialog, not under the tiles');
  // The page itself, not the harness's q(), which also looks in dialogs (S4-PLT-65).
  assert.equal(m.container.querySelector('[data-form="ask-module"]'), null);
  await type(window.document.querySelector('[data-dialog="ask-module"] [data-field="note"]'), 'For the new block.');
  await click(window.document.querySelector('[data-dialog="ask-module"] [data-part="send-ask"]'));
  await settle();
  assert.deepEqual(asked, [['library', 'For the new block.']]);
  assert.match(m.q('[data-part="asked"]').textContent, /Asked for Library\. Your ticket is #7/);
  await m.unmount();
});

test("the school's screen: loading, error and no permission", async () => {
  const loading = await mount(h(ModulesScreen, { source: { mine: () => new Promise(() => {}), request: async () => ({}) } }));
  assert.ok(loading.q('[data-skeleton="my-modules"]'));
  await loading.unmount();
  const broken = await mount(h(ModulesScreen, { source: { mine: failing(ModulesError, 500), request: async () => ({}) } }));
  assert.match(broken.container.textContent, /could not be loaded/);
  await broken.unmount();
  const refused = await mount(h(ModulesScreen, { source: { mine: failing(ModulesError, 403), request: async () => ({}) } }));
  assert.match(refused.container.textContent, /You cannot open Modules/);
  await refused.unmount();
});
