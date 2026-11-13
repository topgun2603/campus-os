import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { tenant, studentSource } from './fixture.mjs';

/**
 * The roster row opens the profile and a mistaken entry can be deleted
 * (S4-WEB-77): no overflow menu, Edit and Delete on the row, a confirmation
 * dialog that asks for a reason, and a refusal that points to Withdraw.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/students',
  pretendToBeVisual: true,
});
const { window } = dom;
const install = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} });
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Where a row goes: with no router the screen falls back to location.assign.
const navigated = [];
install('location', { assign: (to) => navigated.push(to), pathname: '/students', search: '', href: 'http://localhost/students' });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { StudentsScreen, RowActions } = await import('../dist-test/students/StudentsScreen.js');
const { DeleteStudentBody, deleteFailureText, historyLines } = await import('../dist-test/students/DeleteStudentDialog.js');
const { StudentDeleteError, apiStudentSource } = await import('../dist-test/students/students.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const { renderToStaticMarkup } = await import('react-dom/server');

const t = stringsFor('en');
const doc = window.document;
const d = (sel) => doc.querySelector(sel);
const all = (sel) => [...doc.querySelectorAll(sel)];
const settle = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
async function type(el, value) {
  const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const byLabel = (label) => all('button').find((b) => b.getAttribute('aria-label') === label);
const byText = (text) => all('button').find((b) => b.textContent.trim() === text);

function makeSource(over = {}) {
  const base = studentSource();
  const calls = { list: 0, remove: [], get: [] };
  return {
    calls,
    source: {
      ...base,
      // The form reads the class chips as { label, sections }.
      classes: () => Promise.resolve([{ id: 'c1', label: 'Grade 8', sections: [{ id: 'sec1', label: 'A' }] }]),
      list: (q) => {
        calls.list += 1;
        return base.list(q);
      },
      get: (id) => {
        calls.get.push(id);
        return Promise.resolve({ id, fullName: 'x', admissionNo: 'x', status: 'enrolled', withheldFields: [] });
      },
      photoUrl: (id) => `/photo/${id}`,
      remove: (id, reason) => {
        calls.remove.push([id, reason]);
        return over.remove ? over.remove(id, reason) : Promise.resolve();
      },
    },
  };
}

let root;
let container;
async function mount(source) {
  container = doc.createElement('div');
  doc.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant() }, h(StudentsScreen, { source })));
  });
  await settle();
}
async function unmount() {
  if (!root) return;
  await act(async () => root.unmount());
  root = undefined;
  container.remove();
  navigated.length = 0;
}

// ----------------------------------------------------------------- the row

test('the row has no overflow menu, and Edit and Delete sit on it', async () => {
  const { source } = makeSource();
  await mount(source);
  const first = (await source.list()).items[0];
  assert.equal(all('button').filter((b) => /^More for/.test(b.getAttribute('aria-label') ?? '')).length, 0);
  assert.ok(byLabel(t.students.editStudent(first.fullName)), 'Edit stays');
  assert.ok(byLabel(t.students.deleteFor(first.fullName)), 'Delete is there');
  await unmount();

  const screen = await readFile(new URL('../src/students/StudentsScreen.tsx', import.meta.url), 'utf8');
  assert.ok(!screen.includes('MoreHorizontal'), 'the screen no longer draws the three dots');
});

test('the whole row opens the profile, by click and by Enter', async () => {
  const { source } = makeSource();
  await mount(source);
  const first = (await source.list()).items[0];
  const row = all('tr[role="button"]')[0];
  assert.ok(row, 'rows are keyboard targets');
  assert.equal(row.getAttribute('tabindex'), '0');

  await click(row);
  assert.deepEqual(navigated, [`/students/${first.id}`]);

  await act(async () => {
    row.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  assert.equal(navigated.length, 2);
  assert.equal(navigated[1], `/students/${first.id}`);
  await unmount();
});

test('Edit and Delete do not open the profile', async () => {
  const { source, calls } = makeSource();
  await mount(source);
  const first = (await source.list()).items[0];
  await click(byLabel(t.students.editStudent(first.fullName)));
  await settle();
  assert.deepEqual(calls.get, [first.id], 'Edit opened the record');
  assert.equal(navigated.length, 0);
  await unmount();

  const second = makeSource();
  await mount(second.source);
  await click(byLabel(t.students.deleteFor(first.fullName)));
  assert.equal(navigated.length, 0);
  assert.ok(d('[data-dialog="delete-student"]'));
  await unmount();
});

test('the card version carries the same two actions and no menu', () => {
  const html = renderToStaticMarkup(
    h(RowActions, { t, name: 'Asha Menon', compact: true, onEdit: () => {}, onDelete: () => {} }),
  );
  assert.match(html, /aria-label="Edit Asha Menon"/);
  assert.match(html, /aria-label="Delete Asha Menon"/);
  assert.doesNotMatch(html, /More for/);
});

// -------------------------------------------------------------- the dialog

test('delete asks for a reason before it will go', async () => {
  const { source, calls } = makeSource();
  await mount(source);
  const first = (await source.list()).items[0];
  await click(byLabel(t.students.deleteFor(first.fullName)));

  const dialog = d('[data-dialog="delete-student"]');
  assert.match(dialog.textContent, new RegExp(first.fullName));
  assert.match(dialog.textContent, new RegExp(first.admissionNo));
  const confirm = byText(t.students.deleteConfirm);
  assert.equal(confirm.disabled, true, 'no reason, no delete');
  const reason = dialog.querySelector('textarea');
  assert.ok(reason);

  await type(reason, 'ab');
  assert.equal(byText(t.students.deleteConfirm).disabled, true, 'two characters is not a reason');

  await type(reason, 'Entered twice by mistake');
  assert.equal(byText(t.students.deleteConfirm).disabled, false);
  assert.equal(calls.remove.length, 0, 'nothing is sent until confirmed');

  await click(byText(t.students.cancel));
  await settle();
  assert.equal(d('[data-dialog="delete-student"]'), null, 'cancel closes it');
  assert.equal(calls.remove.length, 0);
  await unmount();
});

test('a confirmed delete closes the dialog, reloads the list and says so', async () => {
  const { source, calls } = makeSource();
  await mount(source);
  const first = (await source.list()).items[0];
  const loads = calls.list;
  await click(byLabel(t.students.deleteFor(first.fullName)));
  await type(d('[data-dialog="delete-student"] textarea'), '  Entered twice by mistake ');
  await click(byText(t.students.deleteConfirm));
  await settle();

  assert.deepEqual(calls.remove, [[first.id, 'Entered twice by mistake']]);
  assert.equal(d('[data-dialog="delete-student"]'), null);
  assert.ok(calls.list > loads, 'the roster was fetched again');
  assert.match(d('[data-part="students-notice"]').textContent, new RegExp(`${first.fullName} was deleted`));
  await unmount();
});

test('a student with history is not deleted: the dialog lists it and offers Withdraw', async () => {
  const history = [
    { kind: 'attendance marks', count: 12 },
    { kind: 'invoices', count: 2 },
  ];
  const { source, calls } = makeSource({
    remove: () => Promise.reject(new StudentDeleteError(409, "Keep this student's records: withdraw them instead.", history)),
  });
  await mount(source);
  const first = (await source.list()).items[0];
  const loads = calls.list;
  await click(byLabel(t.students.deleteFor(first.fullName)));
  await type(d('[data-dialog="delete-student"] textarea'), 'Entered twice by mistake');
  await click(byText(t.students.deleteConfirm));
  await settle();

  const dialog = d('[data-dialog="delete-student"]');
  assert.ok(dialog, 'the dialog stays');
  const shown = d('[data-part="student-history"]').textContent;
  assert.match(shown, /12 attendance marks/);
  assert.match(shown, /2 invoices/);
  assert.equal(byText(t.students.deleteConfirm), undefined, 'no second try at deleting');
  assert.equal(calls.list, loads, 'nothing changed, nothing reloaded');

  // Withdraw is the existing flow: the edit form, where the status lives.
  await click(byText(t.students.withdrawInstead));
  await settle();
  assert.equal(d('[data-dialog="delete-student"]'), null);
  assert.deepEqual(calls.get, [first.id]);
  await unmount();
});

test('a refusal for lack of permission, or a network failure, is said inside the dialog', async () => {
  for (const [error, expected] of [
    [new StudentDeleteError(403, '', null), t.students.deleteForbidden],
    [new StudentDeleteError(500, '', null), t.students.deleteFailed],
    [new TypeError('network'), t.students.deleteFailed],
  ]) {
    const { source } = makeSource({ remove: () => Promise.reject(error) });
    await mount(source);
    const first = (await source.list()).items[0];
    await click(byLabel(t.students.deleteFor(first.fullName)));
    await type(d('[data-dialog="delete-student"] textarea'), 'Entered twice by mistake');
    await click(byText(t.students.deleteConfirm));
    await settle();
    assert.equal(d('[data-part="delete-student-error"]').textContent, expected);
    assert.ok(d('[data-dialog="delete-student"]'), 'the dialog stays open');
    await unmount();
  }
});

// ------------------------------------------------- words and the source

test('the history list is in the school’s language where the kind is known', () => {
  const hi = stringsFor('hi');
  const lines = historyLines(hi, [{ kind: 'attendance marks', count: 3 }, { kind: 'something new', count: 1 }]);
  assert.equal(lines[0], `3 ${hi.students.historyKinds['attendance marks']}`);
  assert.equal(lines[1], '1 something new', 'an unknown kind is shown as the server sent it');
  assert.equal(deleteFailureText(t, new StudentDeleteError(403, '', null)), t.students.deleteForbidden);
  const html = renderToStaticMarkup(
    h(DeleteStudentBody, {
      t,
      student: { id: 'a', fullName: 'Asha', admissionNo: 'ADM-1' },
      reason: '',
      onReason: () => {},
      error: null,
      history: null,
    }),
  );
  assert.match(html, /<textarea/);
  assert.match(html, /required/);
});

test('the source sends the reason, and carries a 409 history through', async () => {
  const sent = [];
  const ok = { DELETE: (path, init) => (sent.push([path, init]), Promise.resolve({ error: undefined, response: { ok: true, status: 204 } })) };
  await apiStudentSource(ok).remove('s1', 'Entered twice by mistake');
  assert.equal(sent[0][0], '/v1/students/{id}');
  assert.deepEqual(sent[0][1], { params: { path: { id: 's1' } }, body: { reason: 'Entered twice by mistake' } });

  const refused = {
    DELETE: () =>
      Promise.resolve({
        error: { code: 'student_has_history', message: 'Keep.', history: [{ kind: 'invoices', count: 1 }] },
        response: { ok: false, status: 409 },
      }),
  };
  await assert.rejects(apiStudentSource(refused).remove('s1', 'abc'), (e) => {
    assert.ok(e instanceof StudentDeleteError);
    assert.equal(e.status, 409);
    assert.deepEqual(e.history, [{ kind: 'invoices', count: 1 }]);
    return true;
  });

  const forbidden = { DELETE: () => Promise.resolve({ error: { message: 'No' }, response: { ok: false, status: 403 } }) };
  await assert.rejects(apiStudentSource(forbidden).remove('s1', 'abc'), (e) => e.status === 403 && e.history === null);
});
