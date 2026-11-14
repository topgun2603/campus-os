import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The profile's Awards tab, with writes (S4-WEB-95).
 *
 * Held here: Add sends the body the contract asks for and the list is read
 * again, with a status line saying what changed; a bad or future day and a
 * blank title are refused before anything is sent; Change sends only what
 * changed; Remove asks first, names the award, and Keep sends nothing; a
 * chosen certificate is uploaded after the award is created, and a failed
 * upload does not record the award twice; a refusal shows the API's sentence
 * in the dialog; the certificate opens through the source; a reader sees no
 * write buttons; Hindi.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/students/s-1?tab=awards',
  pretendToBeVisual: true,
});
const { window } = dom;
const install = (name, value) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
});
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
window.URL.createObjectURL ??= () => 'blob:certificate';
window.URL.revokeObjectURL ??= () => {};
globalThis.URL.createObjectURL ??= window.URL.createObjectURL;
globalThis.URL.revokeObjectURL ??= window.URL.revokeObjectURL;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { StudentProfileScreen } = await import('../dist-test/students/profile/StudentProfileScreen.js');
const { AwardWriteError } = await import('../dist-test/students/profile/profile.source.js');
const { changesFrom, createBody, draftProblem, schoolToday } = await import('../dist-test/students/profile/Awards.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const c = t.profile.awards;
const noop = () => undefined;

const RECORD = {
  id: 's-1',
  admissionNo: 'ADM-0042',
  fullName: 'Asha Menon',
  status: 'enrolled',
  branchId: 'branch-main',
  campusName: 'Anna Nagar Campus',
  className: 'Grade 8',
  sectionName: 'A',
  rollNumber: '17',
  photoUpdatedAt: null,
  withheldFields: [],
};

const award = (over = {}) => ({
  id: 'aw-1',
  studentId: 's-1',
  branchId: 'branch-main',
  title: 'Inter-school chess, first place',
  category: 'sports',
  level: 'district',
  awardedOn: '2026-09-12',
  academicYear: '2026-27',
  note: null,
  certificate: null,
  recordedBy: 'Office',
  recordedAt: '2026-09-13T05:00:00.000Z',
  updatedAt: '2026-09-13T05:00:00.000Z',
  ...over,
});

/**
 * Reads answer from a list the writes change, as the server would; every
 * write is recorded. `refuse[method]` throws an AwardWriteError with that
 * status and sentence.
 */
function fakeSource({ awards = [award(), award({ id: 'aw-2', title: 'Science fair', category: 'academic', level: 'state', awardedOn: '2026-10-01', certificate: { name: 'fair.pdf', contentType: 'application/pdf', bytes: 1000 } })], refuse = {} } = {}) {
  const list = structuredClone(awards);
  const writes = [];
  let reads = 0;
  const refused = (method) => {
    if (method in refuse) throw new AwardWriteError(refuse[method][0], refuse[method][1]);
  };
  const never = () => new Promise(() => undefined);
  const source = {
    photoUrl: (id) => `/v1/students/${id}/photo`,
    student: async () => structuredClone(RECORD),
    attendance: never,
    invoices: never,
    results: never,
    awards: async () => {
      reads += 1;
      return structuredClone(list);
    },
    addAward: async (id, body) => {
      writes.push(['add', id, body]);
      refused('addAward');
      const made = award({ id: `aw-new-${writes.length}`, ...body, note: body.note ?? null });
      list.push(made);
      return structuredClone(made);
    },
    updateAward: async (id, awardId, body) => {
      writes.push(['update', id, awardId, body]);
      refused('updateAward');
      const found = list.find((a) => a.id === awardId);
      Object.assign(found, body);
      return structuredClone(found);
    },
    removeAward: async (id, awardId) => {
      writes.push(['remove', id, awardId]);
      refused('removeAward');
      list.splice(list.findIndex((a) => a.id === awardId), 1);
    },
    setAwardCertificate: async (id, awardId, file) => {
      writes.push(['certificate', id, awardId, file.name]);
      refused('setAwardCertificate');
      const found = list.find((a) => a.id === awardId);
      found.certificate = { name: file.name, contentType: file.type, bytes: file.size };
      return structuredClone(found);
    },
    awardCertificate: async (id, awardId) => {
      writes.push(['read-certificate', id, awardId]);
      // Node's own Blob: the preview hands it to Node's URL.createObjectURL.
      return new Blob(['%PDF'], { type: 'application/pdf' });
    },
  };
  return { source, writes, reads: () => reads };
}

const students = { classes: async () => [], update: async () => RECORD, setPhoto: async () => undefined, photoUrl: (id) => `/v1/students/${id}/photo` };
const guardians = { list: () => new Promise(() => undefined) };
const kits = { handouts: async () => [] };
const lookups = { list: async () => ({ key: 'gender', options: [] }), lists: async () => [] };

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

async function mount(fake, { level = 'W', locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(
    LanguageProvider,
    { locale, setLocale: noop },
    h(StudentProfileScreen, { studentId: 's-1', source: fake.source, students, guardians, kits, lookups, tab: 'awards', onTab: noop }),
  );
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant() }, h(ModulesProvider, { value: { modules: [{ key: 'student_records', level }], signOut: noop } }, screen)));
  });
  await settle();
  return {
    $: (sel) => container.querySelector(sel),
    $$: (sel) => [...container.querySelectorAll(sel)],
    dialog: (name) => window.document.querySelector(`[data-dialog="${name}"]`),
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

const click = async (el) => {
  await act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
  await settle();
};

async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

async function choose(scope, field, label) {
  await act(async () => {
    scope.querySelector(`[role="combobox"][data-field="${field}"]`).dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
  });
  await click([...window.document.querySelectorAll('[role="option"]')].find((o) => o.textContent.startsWith(label)));
}

async function attach(scope, file) {
  const input = scope.querySelector('[data-field="certificate"]');
  await act(async () => {
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
}

const pdf = (name = 'chess.pdf', size = 2000) => {
  const file = new window.File(['x'.repeat(10)], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

async function save(dialog) {
  await click(dialog.querySelector('[data-action="save-award"]'));
}

// ------------------------------------------------------------------ add

test('Add award sends the body the contract asks for, reads the list again and says what changed', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  assert.equal(fake.reads(), 1);
  await click(m.$('[data-action="add-award"]'));
  const d = m.dialog('award');
  assert.ok(d, 'the award dialog');
  await type(d.querySelector('[data-field="title"]'), '  District athletics, 100 m  ');
  await choose(d, 'category', c.category.sports);
  await choose(d, 'level', c.level.district);
  await type(d.querySelector('[data-field="awardedOn"]'), '2026-08-15');
  await type(d.querySelector('[data-field="note"]'), 'Silver');
  await save(d);
  assert.deepEqual(fake.writes, [
    ['add', 's-1', { title: 'District athletics, 100 m', category: 'sports', level: 'district', awardedOn: '2026-08-15', note: 'Silver' }],
  ]);
  assert.equal(m.dialog('award'), null, 'the dialog closes');
  assert.equal(fake.reads(), 2, 'the list is read again');
  assert.equal(m.$('[data-part="awards-status"]').textContent, c.added('District athletics, 100 m'));
  assert.equal(m.$$('[data-award]').length, 3);
  await m.unmount();
});

test('a future day, a day that is not one, and a blank title are refused before anything is sent', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  await click(m.$('[data-action="add-award"]'));
  const d = m.dialog('award');
  await save(d);
  assert.equal(d.querySelector('[data-part="award-error"]').textContent, c.refused.title);
  await type(d.querySelector('[data-field="title"]'), 'Quiz');
  await save(d);
  assert.equal(d.querySelector('[data-part="award-error"]').textContent, c.refused.day);
  await type(d.querySelector('[data-field="awardedOn"]'), '2999-01-01');
  await save(d);
  assert.equal(d.querySelector('[data-part="award-error"]').textContent, c.refused.future);
  assert.deepEqual(fake.writes, [], 'nothing sent');
  assert.ok(m.dialog('award'), 'still open');
  await m.unmount();

  assert.equal(draftProblem({ title: 'x', category: 'arts', level: 'class', awardedOn: '2026-02-30', note: '' }, null, c), c.refused.day);
  assert.equal(draftProblem({ title: 'x', category: 'arts', level: 'class', awardedOn: '2026-11-15', note: '' }, null, c, '2026-11-14'), c.refused.future);
  assert.equal(draftProblem({ title: 'x', category: 'arts', level: 'class', awardedOn: '2026-11-14', note: '' }, null, c, '2026-11-14'), null);
  assert.match(schoolToday(new Date('2026-11-13T20:00:00Z')), /^2026-11-14$/, 'the school day, in India');
});

test('a certificate of the wrong kind or too big is refused before sending', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  await click(m.$('[data-action="add-award"]'));
  const d = m.dialog('award');
  await type(d.querySelector('[data-field="title"]'), 'Quiz');
  await type(d.querySelector('[data-field="awardedOn"]'), '2026-08-15');
  await attach(d, new window.File(['x'], 'notes.txt', { type: 'text/plain' }));
  await save(d);
  assert.equal(d.querySelector('[data-part="award-error"]').textContent, c.refused.fileType);
  await attach(d, pdf('big.pdf', 6 * 1024 * 1024));
  await save(d);
  assert.equal(d.querySelector('[data-part="award-error"]').textContent, c.refused.fileSize);
  assert.deepEqual(fake.writes, []);
  await m.unmount();
});

test('a chosen certificate is uploaded after the award is created', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  await click(m.$('[data-action="add-award"]'));
  const d = m.dialog('award');
  await type(d.querySelector('[data-field="title"]'), 'Quiz');
  await type(d.querySelector('[data-field="awardedOn"]'), '2026-08-15');
  await attach(d, pdf());
  await save(d);
  assert.deepEqual(
    fake.writes.map((w) => w[0]),
    ['add', 'certificate'],
  );
  assert.equal(fake.writes[1][2], 'aw-new-1', 'to the award just created');
  assert.equal(fake.writes[1][3], 'chess.pdf');
  assert.equal(m.dialog('award'), null);
  assert.ok(m.$('[data-award="aw-new-1"] [data-action="award-certificate"]'), 'the certificate is on the new row');
  await m.unmount();
});

test('a failed upload keeps the dialog open on the award it saved, and trying again does not record it twice', async () => {
  const fake = fakeSource({ refuse: { setAwardCertificate: [415, 'A certificate must be a PDF, JPEG, PNG or WebP.'] } });
  const m = await mount(fake);
  await click(m.$('[data-action="add-award"]'));
  const d = m.dialog('award');
  await type(d.querySelector('[data-field="title"]'), 'Quiz');
  await type(d.querySelector('[data-field="awardedOn"]'), '2026-08-15');
  await attach(d, pdf());
  await save(d);
  assert.equal(
    d.querySelector('[data-part="award-error"]').textContent,
    c.certificateFailed('A certificate must be a PDF, JPEG, PNG or WebP.'),
  );
  assert.ok(m.dialog('award'), 'still open');
  assert.ok(m.$('[data-award="aw-new-1"]'), 'the saved award is in the list behind');
  await save(m.dialog('award'));
  assert.deepEqual(
    fake.writes.map((w) => w[0]),
    ['add', 'certificate', 'certificate'],
    'the second try only uploads',
  );
  await m.unmount();
});

// --------------------------------------------------------------- change

test('Change opens filled and sends only what changed; an emptied note is null', async () => {
  const fake = fakeSource({ awards: [award({ note: 'Under-14' })] });
  const m = await mount(fake);
  await click(m.$('[data-award="aw-1"] [data-action="change-award"]'));
  const d = m.dialog('award');
  assert.equal(d.querySelector('[data-field="title"]').value, 'Inter-school chess, first place');
  assert.equal(d.querySelector('[data-field="awardedOn"]').value, '2026-09-12');
  assert.equal(d.querySelector('[data-field="note"]').value, 'Under-14');
  await save(d);
  assert.equal(d.querySelector('[data-part="award-error"]').textContent, c.refused.nothing);
  assert.deepEqual(fake.writes, [], 'nothing changed, nothing sent');
  await choose(d, 'level', c.level.state);
  await type(d.querySelector('[data-field="note"]'), '  ');
  await save(d);
  assert.deepEqual(fake.writes, [['update', 's-1', 'aw-1', { level: 'state', note: null }]]);
  assert.equal(m.dialog('award'), null);
  assert.equal(m.$('[data-part="awards-status"]').textContent, c.changed('Inter-school chess, first place'));
  assert.equal(fake.reads(), 2);
  await m.unmount();

  assert.deepEqual(
    changesFrom(award(), { title: 'Inter-school chess, first place', category: 'sports', level: 'district', awardedOn: '2026-09-12', note: '' }),
    {},
  );
  assert.deepEqual(createBody({ title: ' A ', category: 'arts', level: 'class', awardedOn: '2026-01-01', note: ' ' }), {
    title: 'A',
    category: 'arts',
    level: 'class',
    awardedOn: '2026-01-01',
  });
});

test('a refusal shows the API sentence inside the dialog, and nothing is said to have changed', async () => {
  const fake = fakeSource({ refuse: { updateAward: [403, 'Not permitted.'], addAward: [422, 'An award cannot be dated in the future.'] } });
  const m = await mount(fake);
  await click(m.$('[data-award="aw-1"] [data-action="change-award"]'));
  let d = m.dialog('award');
  await type(d.querySelector('[data-field="title"]'), 'Chess');
  await save(d);
  assert.equal(d.querySelector('[data-part="award-error"]').textContent, 'Not permitted.');
  assert.ok(m.dialog('award'));
  assert.equal(m.$('[data-part="awards-status"]'), null);
  await click(d.querySelector('[data-action="cancel-award"]'));

  await click(m.$('[data-action="add-award"]'));
  d = m.dialog('award');
  await type(d.querySelector('[data-field="title"]'), 'Quiz');
  await type(d.querySelector('[data-field="awardedOn"]'), '2026-08-15');
  await save(d);
  assert.equal(d.querySelector('[data-part="award-error"]').textContent, 'An award cannot be dated in the future.');
  assert.equal(fake.reads(), 1, 'no re-read after a refusal');
  await m.unmount();
});

// --------------------------------------------------------------- remove

test('Remove asks first and names the award; Keep sends nothing; Remove removes and says so', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  await click(m.$('[data-award="aw-1"] [data-action="remove-award"]'));
  let d = m.dialog('award-remove');
  assert.ok(d, 'a confirm dialog');
  assert.match(d.textContent, /Remove “Inter-school chess, first place”\?/);
  await click(d.querySelector('[data-action="keep-award"]'));
  assert.equal(m.dialog('award-remove'), null);
  assert.deepEqual(fake.writes, [], 'Keep sends nothing');

  await click(m.$('[data-award="aw-1"] [data-action="remove-award"]'));
  d = m.dialog('award-remove');
  await click(d.querySelector('[data-action="confirm-remove-award"]'));
  assert.deepEqual(fake.writes, [['remove', 's-1', 'aw-1']]);
  assert.equal(m.dialog('award-remove'), null);
  assert.equal(m.$('[data-award="aw-1"]'), null, 'read again without it');
  assert.equal(m.$('[data-part="awards-status"]').textContent, c.removed('Inter-school chess, first place'));
  await m.unmount();
});

test('a refused removal shows the API sentence in the confirm dialog', async () => {
  const fake = fakeSource({ refuse: { removeAward: [404, 'No such award for this student.'] } });
  const m = await mount(fake);
  await click(m.$('[data-award="aw-1"] [data-action="remove-award"]'));
  const d = m.dialog('award-remove');
  await click(d.querySelector('[data-action="confirm-remove-award"]'));
  assert.equal(d.querySelector('[data-part="award-error"]').textContent, 'No such award for this student.');
  assert.ok(m.dialog('award-remove'));
  await m.unmount();
});

// ---------------------------------------------------------- certificate

test('the certificate opens through the source, with the session, in a preview', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  assert.equal(m.$('[data-award="aw-1"] [data-action="award-certificate"]'), null, 'no certificate, no link');
  await click(m.$('[data-award="aw-2"] [data-action="award-certificate"]'));
  assert.deepEqual(fake.writes, [['read-certificate', 's-1', 'aw-2']]);
  assert.ok(window.document.querySelector('[data-dialog="staff-preview"]'), 'the file preview');
  await m.unmount();
});

// -------------------------------------------------------------- readers

test('a reader sees the list and no add, change or remove', async () => {
  const fake = fakeSource();
  const m = await mount(fake, { level: 'R' });
  assert.equal(m.$$('[data-award]').length, 2);
  assert.equal(m.$('[data-action="add-award"]'), null);
  assert.equal(m.$('[data-action="change-award"]'), null);
  assert.equal(m.$('[data-action="remove-award"]'), null);
  await m.unmount();

  const admin = await mount(fakeSource(), { level: 'A' });
  assert.ok(admin.$('[data-action="add-award"]'), 'A writes too');
  await admin.unmount();
});

// ---------------------------------------------------------------- Hindi

test('Hindi: the buttons and the dialog are in Hindi, and every key has both', async () => {
  const hi = stringsFor('hi').profile.awards;
  const m = await mount(fakeSource(), { locale: 'hi' });
  assert.match(m.$('[data-action="add-award"]').textContent, new RegExp(hi.add));
  assert.match(m.$('[data-action="change-award"]').textContent, new RegExp(hi.change));
  await click(m.$('[data-action="add-award"]'));
  const d = m.dialog('award');
  assert.match(d.textContent, new RegExp(hi.addTitle));
  await save(d);
  assert.equal(d.querySelector('[data-part="award-error"]').textContent, hi.refused.title);
  await m.unmount();
  const walk = (en, other, path) => {
    for (const [k, v] of Object.entries(en)) {
      assert.equal(typeof other[k], typeof v, `${path}.${k}`);
      if (v && typeof v === 'object') walk(v, other[k], `${path}.${k}`);
    }
  };
  walk(c, hi, 'profile.awards');
});

test('the awards file carries no role names and no hand-rolled transitions', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'students', 'profile', 'Awards.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[|'(teacher|principal|accountant|parent|admin)'/.test(src));
  assert.ok(!/transition-|animate-|@keyframes/.test(src));
});
