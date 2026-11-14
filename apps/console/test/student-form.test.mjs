import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';
import { pickByValue } from './select-driver.mjs';

/**
 * The student dialog takes the whole child (S4-WEB-93): five sections, the
 * API's checks run before anything is sent, a correction sends only what
 * changed, and a field the role withholds is shown as hidden and never sent.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/students', pretendToBeVisual: true });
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
globalThis.URL.createObjectURL = () => 'blob:fake';
globalThis.URL.revokeObjectURL = () => {};

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { StudentForm, FORM_SECTIONS } = await import('../dist-test/students/StudentForm.js');
const details = await import('../dist-test/students/student-details.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const hi = stringsFor('hi');
const doc = window.document;
const d = (sel) => doc.querySelector(sel);
const all = (sel) => [...doc.querySelectorAll(sel)];
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const field = (name) => d(`input[data-field="${name}"], textarea[data-field="${name}"]`);
const tab = (name) => click(d(`[data-tab="${name}"]`));
const save = () => click(d('[data-part="save"]'));

/*
 * Aadhaar numbers that pass the Verhoeff check (the API's test uses the same),
 * and the first with its last two digits swapped.
 */
const VALID_AADHAAR = '234123412346';
const TRANSPOSED_AADHAAR = '234123412364';

const lookups = {
  list: async (key) => ({
    key,
    options:
      key === 'gender'
        ? [{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]
        : key === 'blood_group'
          ? [{ value: 'o_pos', label: 'O+' }, { value: 'a_neg', label: 'A−' }]
          : [],
  }),
};
const CLASSES = [{ id: 'c8', label: 'Grade 8', sections: [{ id: 'sec8a', label: 'A', name: 'A' }] }];

const record = (over = {}) => ({
  id: 'stu-1',
  admissionNo: 'ADM-0001',
  fullName: 'Meera Krishnan',
  status: 'enrolled',
  className: 'Grade 8',
  sectionName: 'A',
  medicalNotes: '',
  counsellorNotes: '',
  photoUpdatedAt: null,
  withheldFields: [],
  dateOfBirth: '2015-03-09',
  gender: 'female',
  branchId: 'branch-main',
  campusName: 'Anna Nagar Campus',
  enrolledOn: '2026-06-03',
  addressLine: '14, 2nd Cross Street',
  city: 'Chennai',
  state: 'Tamil Nadu',
  pinCode: '600040',
  emergencyContactName: 'Lakshmi Menon',
  emergencyContactPhone: '+919840012345',
  bloodGroup: 'o_pos',
  allergies: 'Peanuts',
  aadhaar: VALID_AADHAAR,
  apaarId: '123456789012',
  pen: '21234567890',
  rollNumber: '14',
  religion: 'Hindu',
  socialCategory: 'OBC',
  motherTongue: 'Tamil',
  nationality: 'Indian',
  previousSchool: null,
  ...over,
});

let root;
let container;
async function open(props = {}, locale = 'en') {
  if (root) await close();
  container = doc.createElement('div');
  doc.body.append(container);
  root = createRoot(container);
  const saved = [];
  const closed = [];
  await act(async () => {
    root.render(
      h(LanguageProvider, { locale, setLocale: () => {} },
        h(TenantProvider, { value: tenant() },
          h(StudentForm, {
            classes: CLASSES,
            branches: [{ id: 'branch-main', label: 'Anna Nagar Campus' }],
            lookups,
            onSave: async (draft, photo) => { saved.push([draft, photo]); },
            onClose: () => closed.push(1),
            ...props,
          }))),
    );
  });
  await settle();
  return { saved, closed };
}
async function close() {
  if (!root) return;
  await act(async () => root.unmount());
  root = undefined;
  container.remove();
}

// ------------------------------------------------------------- the checks

test('the Verhoeff check takes a real Aadhaar and refuses the transposed pair and a wrong digit', () => {
  assert.equal(details.verhoeffValid(VALID_AADHAAR), true);
  assert.equal(details.aadhaarValid(VALID_AADHAAR), true);
  assert.equal(details.aadhaarValid('499118665246'), true);
  assert.equal(details.aadhaarValid(TRANSPOSED_AADHAAR), false, 'the swap Verhoeff exists to catch');
  assert.equal(details.aadhaarValid('234123412345'), false, 'one wrong digit');
  assert.equal(details.aadhaarValid('123412341234'), false, 'none is issued starting 1');
  assert.equal(details.aadhaarValid('23412341234'), false, 'eleven digits');
  assert.equal(details.verhoeffValid('12a'), false);
  // The textbook example.
  assert.equal(details.verhoeffValid('2363'), true);
  assert.equal(details.verhoeffValid('2364'), false);
});

test('the console refuses what the API refuses, and takes what it takes', () => {
  const c = details.checkDetail;
  assert.equal(c('pinCode', '600 040'), null);
  assert.equal(c('pinCode', '60004'), 'pin');
  assert.equal(c('pinCode', '060040'), 'pin');
  assert.equal(c('aadhaar', '2341 2341 2346'), null);
  assert.equal(c('aadhaar', TRANSPOSED_AADHAAR), 'aadhaar');
  assert.equal(c('apaarId', '1234-5678-9012'), null);
  assert.equal(c('apaarId', '12345678901'), 'apaar');
  assert.equal(c('emergencyContactPhone', '098400-12345'), null);
  assert.equal(c('emergencyContactPhone', '+91 98400 12345'), null);
  assert.equal(c('emergencyContactPhone', '12345'), 'phone');
  assert.equal(c('socialCategory', 'OBC'), null);
  assert.equal(c('socialCategory', 'Other'), 'category');
  assert.equal(c('city', 'x'.repeat(81)), 'tooLong');
  assert.equal(c('pinCode', '   '), null, 'blank is not given, not wrong');
});

test('a correction sends only what changed, an emptied box as null, and never a withheld field', () => {
  const was = details.detailValues({ city: 'Chennai', allergies: 'Dust', aadhaar: 'XXXX-XXXX-2346' }, new Set(['aadhaar']));
  assert.equal(was.aadhaar, '', 'a mask is not a value');
  const now = { ...was, city: 'Coimbatore', allergies: '', aadhaar: VALID_AADHAAR };
  assert.deepEqual(details.detailDraft(was, now, true, new Set(['aadhaar'])), { city: 'Coimbatore', allergies: null });
  assert.deepEqual(details.detailDraft(was, was, true, new Set()), {});
  const blank = details.detailValues();
  assert.deepEqual(details.detailDraft(blank, { ...blank, pinCode: ' 600040 ' }, false, new Set()), { pinCode: '600040' });
});

// ------------------------------------------------------------- the dialog

test('admitting opens one dialog with five sections, and each section renders its fields', async () => {
  await open();
  const dialog = d('[data-dialog="student"]');
  assert.ok(dialog, 'the student dialog is there');
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.deepEqual(all('[role="tab"]').map((x) => x.getAttribute('data-tab')), ['personal', 'contact', 'health', 'ids', 'background']);
  assert.deepEqual([...FORM_SECTIONS], ['personal', 'contact', 'health', 'ids', 'background']);
  assert.ok(field('fullName') && field('admissionNo'), 'the register line is on Personal');

  const expect = {
    contact: ['addressLine', 'city', 'state', 'pinCode', 'emergencyContactName', 'emergencyContactPhone'],
    health: ['allergies', 'medicalNotes', 'counsellorNotes'],
    ids: ['aadhaar', 'apaarId', 'pen', 'rollNumber'],
    background: ['religion', 'motherTongue', 'nationality', 'previousSchool'],
  };
  for (const [section, keys] of Object.entries(expect)) {
    await tab(section);
    assert.equal(d('[role="tabpanel"]').getAttribute('data-section'), section);
    for (const key of keys) assert.ok(field(key), `${key} on ${section}`);
  }
  await tab('health');
  assert.ok(d('[role="combobox"][data-field="bloodGroup"]'), 'blood group is the school’s list');
  await tab('background');
  assert.ok(d('[role="combobox"][data-field="socialCategory"]'), 'social category is a select');
  // Header, scrolling body and footer: the save button is outside the scroll.
  assert.ok(dialog.querySelector('footer [data-part="save"]'), 'save sits in the fixed footer');
  await close();
});

test('a bad PIN is refused before anything is sent, on its own section', async () => {
  const { saved } = await open();
  await type(field('fullName'), 'Asha Menon');
  await type(field('admissionNo'), 'ADM-0042');
  await tab('contact');
  await type(field('pinCode'), '60004');
  await tab('personal');
  await save();
  await settle();
  assert.equal(saved.length, 0, 'nothing was sent');
  assert.equal(d('[role="tabpanel"]').getAttribute('data-section'), 'contact', 'taken to the section to correct');
  assert.match(d('[data-problem="pinCode"]').textContent, /six digits/);
  assert.ok(d('[data-tab="contact"] [data-part="tab-error"]'), 'the section is marked');

  await type(field('pinCode'), '600 040');
  await save();
  await settle();
  assert.equal(saved.length, 1);
  const [draft] = saved[0];
  assert.equal(draft.pinCode, '600 040', 'normalising is the server’s; the value is what was typed');
  assert.equal(draft.fullName, 'Asha Menon');
  assert.equal(draft.admissionNo, 'ADM-0042');
  assert.equal(draft.branchId, 'branch-main');
  assert.equal('city' in draft, false, 'a blank detail is not sent on an admission');
  await close();
});

test('a mistyped Aadhaar is refused before sending', async () => {
  const { saved } = await open();
  await type(field('fullName'), 'Asha Menon');
  await type(field('admissionNo'), 'ADM-0043');
  await tab('ids');
  await type(field('aadhaar'), TRANSPOSED_AADHAAR);
  await save();
  await settle();
  assert.equal(saved.length, 0);
  assert.match(d('[data-problem="aadhaar"]').textContent, /check digit/);
  await type(field('aadhaar'), '2341 2341 2346');
  await save();
  await settle();
  assert.equal(saved.length, 1);
  assert.equal(saved[0][0].aadhaar, '2341 2341 2346');
  await close();
});

test('a name left empty is said on Personal, from whichever section the save was pressed', async () => {
  const { saved } = await open();
  await tab('background');
  await save();
  await settle();
  assert.equal(saved.length, 0);
  assert.equal(d('[role="tabpanel"]').getAttribute('data-section'), 'personal');
  assert.ok(d('[data-problem="fullName"]'));
  assert.ok(d('[data-problem="admissionNo"]'));
  await close();
});

test('a correction opens on the record and sends only what changed', async () => {
  const { saved, closed } = await open({ student: record() });
  assert.equal(field('fullName').value, 'Meera Krishnan');
  await tab('contact');
  assert.equal(field('city').value, 'Chennai');
  await type(field('city'), 'Coimbatore');
  await tab('health');
  await type(field('allergies'), '');
  await tab('background');
  await pickByValue(window, act, d('[role="combobox"][data-field="socialCategory"]'), 'EWS');
  closed.length = 0;
  await save();
  await settle();
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0][0], { city: 'Coimbatore', allergies: null, socialCategory: 'EWS' });
  await close();
});

test('a correction with nothing changed closes rather than sending an empty amendment', async () => {
  const { saved, closed } = await open({ student: record() });
  await save();
  await settle();
  assert.equal(saved.length, 0);
  assert.equal(closed.length, 1);
  await close();
});

test('a withheld Aadhaar shows its last four, cannot be edited, and is never sent', async () => {
  const masked = record({
    withheldFields: ['medicalNotes', 'counsellorNotes', 'bloodGroup', 'allergies', 'aadhaar'],
    aadhaar: 'XXXX-XXXX-2346',
    bloodGroup: undefined,
    allergies: undefined,
    medicalNotes: undefined,
    counsellorNotes: undefined,
  });
  const { saved } = await open({ student: masked });
  await tab('ids');
  const aadhaar = field('aadhaar');
  assert.equal(aadhaar.value, 'XXXX-XXXX-2346');
  assert.equal(aadhaar.disabled, true);
  assert.equal(aadhaar.getAttribute('data-withheld'), 'true');
  await tab('health');
  assert.equal(field('bloodGroup').disabled, true, 'blood group is hidden, not a list');
  assert.equal(field('bloodGroup').value, '');
  assert.equal(field('allergies').disabled, true);
  assert.equal(field('medicalNotes'), null, 'the notes are left out, as before');
  assert.match(d('[data-part="withheld"]').textContent, /Aadhaar number/);

  await tab('background');
  await type(field('motherTongue'), 'Malayalam');
  await save();
  await settle();
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0][0], { motherTongue: 'Malayalam' });
  await close();
});

test('an admission by a masked role does not offer the masked fields either', async () => {
  const { saved } = await open({ withheld: ['bloodGroup', 'allergies', 'aadhaar'] });
  await type(field('fullName'), 'Asha Menon');
  await type(field('admissionNo'), 'ADM-0044');
  await tab('ids');
  assert.equal(field('aadhaar').disabled, true);
  await save();
  await settle();
  assert.equal(saved.length, 1);
  assert.equal('aadhaar' in saved[0][0], false);
  await close();
});

// ------------------------------------------------------------------ Hindi

test('in Hindi, the sections and the refusals are in Hindi', async () => {
  const { saved } = await open({}, 'hi');
  assert.deepEqual(all('[role="tab"]').map((x) => x.textContent.trim()), FORM_SECTIONS.map((s) => hi.students.formSections[s]));
  await tab('ids');
  assert.match(d('[role="tabpanel"]').textContent, new RegExp(hi.students.detailField.aadhaar));
  await type(field('aadhaar'), TRANSPOSED_AADHAAR);
  await save();
  await settle();
  assert.equal(saved.length, 0);
  await tab('ids');
  assert.equal(d('[data-problem="aadhaar"]').textContent, hi.students.detailProblem.aadhaar);
  await close();
});

test('every new English string has a Hindi one of the same kind', () => {
  const keys = [
    'formSectionsLabel', 'formSections', 'sectionHasError', 'detailField', 'detailProblem', 'socialCategories',
    'pinHint', 'phoneHint', 'aadhaarHint', 'chooseOne', 'hiddenFromRole', 'aadhaarMaskedNote', 'nameRequired', 'admissionRequired',
  ];
  for (const key of keys) {
    assert.equal(typeof hi.students[key], typeof t.students[key], key);
    if (typeof t.students[key] === 'object') {
      assert.deepEqual(Object.keys(hi.students[key]).sort(), Object.keys(t.students[key]).sort(), key);
    }
  }
  assert.deepEqual(Object.keys(t.students.detailField).sort(), [...details.DETAIL_KEYS].sort());
  assert.notEqual(hi.students.formSections.health, t.students.formSections.health);
});
