import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';
import { pickByValue, valuesOf } from './select-driver.mjs';

/**
 * Adding and editing staff is a dialog with the whole record (S4-WEB-71):
 * Settings lists for designation and department, a photograph, certificates
 * and a preview, against a fake source that records what it was asked.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/hr', pretendToBeVisual: true });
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

// jsdom has no object URLs; record the ones made and revoked.
const made = [];
const revoked = [];
globalThis.URL.createObjectURL = () => {
  const url = `blob:fake-${made.length}`;
  made.push(url);
  return url;
};
globalThis.URL.revokeObjectURL = (url) => revoked.push(url);

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { StaffDialog } = await import('../dist-test/staff/StaffDialog.js');
const { StaffError } = await import('../dist-test/staff/staff.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const s = stringsFor('en').hr.sd;
const doc = window.document;
const d = (sel) => doc.querySelector(sel);
const all = (sel) => [...doc.querySelectorAll(sel)];
const settle = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const chooseFile = (input, file) =>
  act(async () => {
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
const pick = (selector, value) => pickByValue(window, act, d(selector), value);
const tab = (name) => click(d(`[data-tab="${name}"]`));
const field = (name) => d(`input[data-field="${name}"], textarea[data-field="${name}"]`);

const OPTIONS = {
  designations: [{ value: 'pgt', label: 'Post Graduate Teacher (PGT)' }, { value: 'clerk', label: 'Clerk' }],
  departments: [{ value: 'sci', label: 'Science' }, { value: 'adm', label: 'Administration' }],
  employmentTypes: [{ value: 'perm', label: 'Permanent' }],
  documentTypes: [{ value: 'bed', label: 'B.Ed. certificate' }, { value: 'id', label: 'ID proof' }],
  genders: [{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }],
  bloodGroups: [{ value: 'o_pos', label: 'O+' }],
};

const member = (over = {}) => ({
  id: 'p1', branchId: 'branch-main', employeeNo: 'EMP-1', fullName: 'Meera Iyer', designation: 'Clerk', department: 'Science',
  category: 'teaching', phone: null, email: null, joinedOn: '2020-06-01', status: 'active', hasPhoto: false, photoUpdatedAt: null, ...over,
});
const stored = (over = {}) => ({
  id: 'd1', docType: 'B.Ed. certificate', title: 'B.Ed., Madras University', kind: 'photo', contentType: 'image/png', byteSize: 2048,
  fileName: 'bed.png', uploadedBy: 'Admin', createdAt: '2026-11-01T10:00:00.000Z', ...over,
});

function fakeSource(over = {}) {
  const calls = [];
  const log = (name) => (...args) => {
    calls.push([name, ...args]);
    return over[name] ? over[name](...args) : undefined;
  };
  return {
    calls,
    source: {
      formOptions: async () => (over.formOptions ? over.formOptions() : OPTIONS),
      addStaff: async (body) => { calls.push(['addStaff', body]); if (over.addStaff) return over.addStaff(body); return { id: 'new-1' }; },
      updateStaff: async (id, body) => { calls.push(['updateStaff', id, body]); if (over.updateStaff) return over.updateStaff(id, body); return member(); },
      setPhoto: async (id, file) => { calls.push(['setPhoto', id, file.name]); if (over.setPhoto) return over.setPhoto(id, file); },
      removePhoto: log('removePhoto'),
      photoPath: (id, v) => `/v1/staff/${id}/photo${v ? `?v=${v}` : ''}`,
      documents: async (id) => { calls.push(['documents', id]); return over.documents ? over.documents(id) : []; },
      addDocument: async (id, file, type, title) => {
        calls.push(['addDocument', id, file.name, type, title]);
        if (over.addDocument) return over.addDocument(id, file, type, title);
        return [stored({ fileName: file.name, docType: type })];
      },
      removeDocument: async (id, docId) => { calls.push(['removeDocument', id, docId]); return []; },
      documentFile: async (id, docId) => { calls.push(['documentFile', id, docId]); return over.documentFile ? over.documentFile() : new window.Blob(['x'], { type: 'image/png' }); },
    },
  };
}

let root;
let container;
async function open(props) {
  if (root) await close();
  container = doc.createElement('div');
  doc.body.append(container);
  root = createRoot(container);
  const closed = [];
  const saved = [];
  await act(async () => {
    root.render(
      h(TenantProvider, { value: tenant() },
        h(StaffDialog, { open: true, staff: null, onClose: () => closed.push(1), onSaved: () => saved.push(1), ...props })),
    );
  });
  await settle();
  return { closed, saved };
}
async function close() {
  if (!root) return;
  await act(async () => root.unmount());
  root = undefined;
  container.remove();
  made.length = 0;
  revoked.length = 0;
}

async function fillRequired() {
  await type(field('fullName'), 'Kavya Nair');
  await tab('job');
  await type(field('employeeNo'), 'EMP-77');
  await pick('[role="combobox"][data-field="designation"]', 'Clerk');
}
const save = () => click(d('[data-part="save"]'));

test('adding staff opens a dialog, not a drawer, with the five sections', async () => {
  const { source } = fakeSource();
  await open({ source });
  const dialog = d('[data-dialog="staff"]');
  assert.ok(dialog, 'the staff dialog is there');
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(d('[data-slot="sheet"]'), null, 'no drawer');
  assert.match(dialog.textContent, new RegExp(s.addTitle));
  assert.deepEqual(all('[role="tab"]').map((t) => t.getAttribute('data-tab')), ['personal', 'job', 'contact', 'quals', 'docs']);
  assert.ok(d('[data-part="photo"]'), 'the photograph is on the first section');
  await close();
});

test('designation and department come from Settings, and the label or value is what is sent', async () => {
  const { source, calls } = fakeSource();
  const { saved, closed } = await open({ source });
  await type(field('fullName'), 'Kavya Nair');
  await pick('[role="combobox"][data-field="gender"]', 'female');
  await tab('job');
  await type(field('employeeNo'), 'EMP-77');
  assert.deepEqual(await valuesOf(window, act, d('[role="combobox"][data-field="designation"]')), ['Post Graduate Teacher (PGT)', 'Clerk']);
  // Escape closes the open list and also reaches the dialog's own handler, so count from here.
  closed.length = 0;
  await pick('[role="combobox"][data-field="designation"]', 'Post Graduate Teacher (PGT)');
  await pick('[role="combobox"][data-field="department"]', 'Science');
  await pick('[role="combobox"][data-field="employmentType"]', 'Permanent');
  await tab('quals');
  await type(field('pan'), 'abcde1234f');
  await type(field('aadhaarLast4'), '123412341234');
  assert.match(d('[data-section="quals"]').textContent, /Only the last four digits are kept/);
  await save();
  await settle();
  const sent = calls.find((c) => c[0] === 'addStaff')[1];
  assert.equal(sent.designation, 'Post Graduate Teacher (PGT)', 'a label is sent for designation');
  assert.equal(sent.department, 'Science');
  assert.equal(sent.employmentType, 'Permanent');
  assert.equal(sent.gender, 'female', 'a value is sent for gender');
  assert.equal(sent.branchId, 'branch-main');
  assert.equal(sent.employeeNo, 'EMP-77');
  assert.equal(sent.aadhaarLast4, '123412341234');
  assert.equal('altPhone' in sent, false, 'empty fields are left out of an add');
  assert.equal(saved.length, 1);
  assert.equal(closed.length, 1);
  await close();
});

test('a designation no longer in the list is still the current selection', async () => {
  const { source, calls } = fakeSource();
  await open({ source, staff: member({ designation: 'Lab Assistant (retired post)' }) });
  await tab('job');
  const trigger = d('[role="combobox"][data-field="designation"]');
  assert.match(trigger.textContent, /Lab Assistant \(retired post\)/);
  assert.ok((await valuesOf(window, act, trigger)).includes('Lab Assistant (retired post)'));
  await save();
  await settle();
  assert.equal(calls.find((c) => c[0] === 'updateStaff')[2].designation, 'Lab Assistant (retired post)', 'editing does not silently drop it');
  await close();
});

test('an empty list says where to add the options', async () => {
  const { source } = fakeSource({ formOptions: () => ({ ...OPTIONS, designations: [], departments: [] }) });
  await open({ source });
  await tab('job');
  const hint = d('[data-part="settings-hint"] button');
  assert.ok(hint);
  assert.match(hint.textContent, /Add designations in Settings/);
  // A new tab, so the half-filled form in this one survives.
  const opened = [];
  const was = window.open;
  window.open = (...args) => opened.push(args);
  await click(hint);
  window.open = was;
  assert.deepEqual(opened, [['/settings', '_blank', 'noopener']]);
  await close();
});

test('the form-options failing shows an error with a retry', async () => {
  let fail = true;
  const { source } = fakeSource({ formOptions: () => (fail ? Promise.reject(new Error('down')) : OPTIONS) });
  await open({ source });
  assert.ok(d('[data-part="options-error"]'));
  fail = false;
  await click(d('[data-part="options-error"] button'));
  await settle();
  assert.equal(d('[data-part="options-error"]'), null);
  assert.ok(field('fullName'));
  await close();
});

test('add saves the record, then the photograph, then the queued documents, in order', async () => {
  const { source, calls } = fakeSource();
  const { closed } = await open({ source });
  await fillRequired();
  await tab('personal');
  await chooseFile(d('input[data-field="photo"]'), new window.File(['p'], 'face.jpg', { type: 'image/jpeg' }));
  assert.ok(made.length > 0, 'a live preview of the photograph was made');
  await tab('docs');
  assert.match(d('[data-part="documents"]').textContent, new RegExp(s.docQueueNote));
  await pick('[role="combobox"][data-field="docType"]', 'B.Ed. certificate');
  await chooseFile(d('input[data-field="docFile"]'), new window.File(['pdf'], 'bed.pdf', { type: 'application/pdf' }));
  await type(field('docTitle'), 'B.Ed., 2012');
  await click(d('[data-part="doc-add"]'));
  assert.equal(all('[data-doc="queued"]').length, 1, 'queued, not yet uploaded');
  assert.equal(calls.some((c) => c[0] === 'addDocument'), false);
  await save();
  await settle();
  assert.deepEqual(calls.map((c) => c[0]).filter((n) => n !== 'documents'), ['addStaff', 'setPhoto', 'addDocument']);
  assert.deepEqual(calls.find((c) => c[0] === 'setPhoto').slice(1), ['new-1', 'face.jpg']);
  assert.deepEqual(calls.find((c) => c[0] === 'addDocument').slice(1), ['new-1', 'bed.pdf', 'B.Ed. certificate', 'B.Ed., 2012']);
  assert.equal(closed.length, 1);
  await close();
});

test('an upload that fails after the record is created keeps the record and switches to edit', async () => {
  const { source, calls } = fakeSource({
    addDocument: () => { throw new StaffError(415, 'That file is not a PDF or an image.'); },
  });
  const { closed, saved } = await open({ source });
  await fillRequired();
  await tab('docs');
  await pick('[role="combobox"][data-field="docType"]', 'ID proof');
  await chooseFile(d('input[data-field="docFile"]'), new window.File(['x'], 'scan.pdf', { type: 'application/pdf' }));
  await click(d('[data-part="doc-add"]'));
  await save();
  await settle();
  assert.equal(closed.length, 0, 'the dialog stays open');
  assert.equal(saved.length, 1, 'the register is told the record exists');
  const failures = d('[data-part="upload-failures"]');
  assert.ok(failures);
  assert.match(failures.textContent, /scan\.pdf: That file is not a PDF or an image\./);
  assert.match(d('[data-dialog="staff"]').textContent, /Edit Kavya Nair/, 'now an edit of the new record');
  assert.equal(all('[data-doc="queued"]').length, 1, 'the failed file stays in the list');
  await tab('job');
  assert.equal(d('input[data-field="employeeNo"]').disabled, true, 'the number is fixed once created');
  await save();
  await settle();
  assert.equal(calls.filter((c) => c[0] === 'addStaff').length, 1, 'saving again does not create a second person');
  assert.ok(calls.some((c) => c[0] === 'updateStaff' && c[1] === 'new-1'));
  await close();
});

test('a 422 from the server is shown in its own words', async () => {
  const said = 'Chemistry is not in Settings → Department. Add it there first.';
  const { source } = fakeSource({ addStaff: () => { throw new StaffError(422, said); } });
  const { closed } = await open({ source });
  await fillRequired();
  await save();
  await settle();
  assert.equal(d('[data-part="save-error"]').textContent, said);
  assert.equal(closed.length, 0);
  await close();
});

test('saving with a required field missing marks its section and sends nothing', async () => {
  const { source, calls } = fakeSource();
  await open({ source });
  await save();
  await settle();
  assert.equal(calls.some((c) => c[0] === 'addStaff'), false);
  assert.ok(d('[data-tab="personal"] [data-part="tab-error"]'), 'the section with the missing name has a dot');
  assert.ok(d('[data-tab="job"] [data-part="tab-error"]'), 'so has the one with the missing number');
  await close();
});

test('somebody who may only read sees the record with no upload or remove', async () => {
  const { source } = fakeSource({ documents: () => [stored()] });
  await open({ source, staff: member(), canWrite: false });
  assert.ok(d('[data-part="read-only"]'));
  assert.equal(d('input[data-field="photo"]'), null, 'no photo upload');
  assert.equal(d('[data-part="save"]'), null, 'no save');
  assert.equal(field('fullName').disabled, true);
  await tab('docs');
  await settle();
  assert.equal(d('[data-part="doc-form"]'), null, 'no upload form');
  assert.equal(all('[data-part="doc-remove"]').length, 0, 'no remove');
  assert.equal(all('[data-part="doc-preview"]').length, 1, 'but the certificate can be looked at');
  await close();
});

test('a 403 on save turns the dialog read-only instead of failing silently', async () => {
  const { source } = fakeSource({ updateStaff: () => { throw new StaffError(403); } });
  await open({ source, staff: member() });
  await save();
  await settle();
  assert.ok(d('[data-part="read-only"]'));
  assert.equal(d('[data-part="save"]'), null);
  await close();
});

test('documents list with loading, empty and error states, and remove', async () => {
  let fail = true;
  const { source, calls } = fakeSource({ documents: () => (fail ? Promise.reject(new Error('down')) : [stored()]) });
  await open({ source, staff: member() });
  await tab('docs');
  assert.ok(d('[data-part="docs-error"]'));
  fail = false;
  await click(d('[data-part="docs-error"] button'));
  await settle();
  assert.equal(all('[data-doc]').length, 1);
  assert.match(d('[data-doc="d1"]').textContent, /B\.Ed\., Madras University/);
  assert.match(d('[data-doc="d1"]').textContent, /2 KB/);
  await click(d('[data-part="doc-remove"]'));
  await settle();
  assert.deepEqual(calls.find((c) => c[0] === 'removeDocument'), ['removeDocument', 'p1', 'd1']);
  assert.ok(d('[data-part="docs-empty"]'), 'the empty state appears once the last is removed');
  await close();
});

test('preview opens a second dialog over the first and revokes its URL on close', async () => {
  const { source, calls } = fakeSource({ documents: () => [stored()] });
  await open({ source, staff: member() });
  await tab('docs');
  await settle();
  const before = made.length;
  await click(d('[data-part="doc-preview"]'));
  await settle();
  assert.ok(d('[data-dialog="staff"]'), 'the first dialog is still there');
  const preview = d('[data-dialog="staff-preview"]');
  assert.ok(preview, 'a second dialog');
  assert.deepEqual(calls.find((c) => c[0] === 'documentFile'), ['documentFile', 'p1', 'd1']);
  assert.ok(preview.querySelector('[data-part="preview-image"]'), 'an image is shown as an image');
  assert.equal(preview.querySelector('[data-part="preview-download"]').getAttribute('download'), 'bed.png');
  const url = made[before];
  await click(preview.querySelector('[data-part="preview-close"]'));
  await settle();
  assert.equal(d('[data-dialog="staff-preview"]'), null);
  assert.ok(revoked.includes(url), 'the object URL is revoked');
  await close();
});

test('a PDF previews in a frame', async () => {
  const { source } = fakeSource({
    documents: () => [stored({ kind: 'pdf', contentType: 'application/pdf', fileName: 'bed.pdf' })],
    documentFile: () => new window.Blob(['%PDF'], { type: 'application/pdf' }),
  });
  await open({ source, staff: member() });
  await tab('docs');
  await settle();
  await click(d('[data-part="doc-preview"]'));
  await settle();
  assert.ok(d('[data-part="preview-pdf"]'));
  assert.equal(d('[data-part="preview-image"]'), null);
  await close();
});
