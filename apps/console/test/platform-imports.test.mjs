import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { act, click, failing, h, mount, settle, type, window } from './platform-harness.mjs';

/**
 * The import centre (S4-PLT-29). The Excel reader against real zip bytes,
 * stored and deflated; columns guessed and turned into rows; and the screen:
 * nothing until a school and a reason, a preview that lists problems by line
 * and keeps nothing, an import only after a clean preview, parents on the app,
 * and the log with its range.
 */
const { readXlsx, dayCell, guess } = await import('../dist-test/platform/sheets.js');
const { ImportCentreScreen, ImportError, rowsFrom, STAFF_FIELDS, STUDENT_FIELDS, templateFor } = await import('../dist-test/platform/ImportCentreScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

/** A zip, the way Excel writes one, from {name: text}. */
function zip(files, deflate = true) {
  const enc = new TextEncoder();
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text);
    const data = deflate ? new Uint8Array(deflateRawSync(raw)) : raw;
    const nameBytes = enc.encode(name);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, deflate ? 8 : 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const entry = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(entry.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, deflate ? 8 : 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    entry.set(nameBytes, 46);
    locals.push(local);
    central.push(entry);
    offset += local.length;
  }
  const centralSize = central.reduce((n, e) => n + e.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, central.length, true);
  ev.setUint16(10, central.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const part of [...locals, ...central, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out.buffer;
}

const WORKBOOK = {
  'xl/sharedStrings.xml':
    '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Employee No</t></si><si><t>Name</t></si><si><t>Date of Joining</t></si><si><r><t>Meera </t></r><r><t>Iyer</t></r></si></sst>',
  'xl/worksheets/sheet1.xml':
    '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
    '<row r="2"><c r="A2" t="inlineStr"><is><t>EMP-1</t></is></c><c r="B2" t="s"><v>3</v></c><c r="C2"><v>43983</v></c></row>' +
    '<row r="4"><c r="A4" t="inlineStr"><is><t>EMP-2</t></is></c><c r="C4"><v>44298</v></c></row>' +
    '</sheetData></worksheet>',
};

test('Excel: shared, rich and inline strings, numbers, gaps and real line numbers, deflated or stored', async () => {
  for (const deflate of [true, false]) {
    const sheet = await readXlsx(zip(WORKBOOK, deflate));
    assert.deepEqual(sheet.headers, ['Employee No', 'Name', 'Date of Joining']);
    assert.deepEqual(sheet.rows, [
      { line: 2, cells: ['EMP-1', 'Meera Iyer', '43983'] },
      { line: 4, cells: ['EMP-2', '', '44298'] },
    ]);
  }
  await assert.rejects(readXlsx(new TextEncoder().encode('Name,Age\n').buffer), /not a zip/);
});

test('days: an Excel day number becomes a day; a typed one is left to the server', () => {
  assert.equal(dayCell('43983'), '2020-06-01');
  assert.equal(dayCell('01/06/2020'), '01/06/2020');
  assert.equal(dayCell('57'), '57');
});

test('columns guessed, exact names before near ones; rows built, blanks dropped, dates converted', async () => {
  assert.deepEqual(guess(['Guardian Name', 'Name', 'Adm No'], STUDENT_FIELDS), [null, 'fullName', 'admissionNo']);
  const sheet = await readXlsx(zip(WORKBOOK));
  const columns = guess(sheet.headers, STAFF_FIELDS);
  assert.deepEqual(columns, ['employeeNo', 'fullName', 'joinedOn']);
  assert.deepEqual(rowsFrom({ ...sheet, rows: [...sheet.rows, { line: 9, cells: ['', '', ''] }] }, columns), [
    { line: 2, employeeNo: 'EMP-1', fullName: 'Meera Iyer', joinedOn: '2020-06-01' },
    { line: 4, employeeNo: 'EMP-2', joinedOn: '2021-04-12' },
  ]);
});

const SCHOOLS = [{ id: 's-1', name: 'Lotus Valley' }];
function fake(over = {}) {
  const calls = { run: [], parents: [], history: [] };
  return {
    calls,
    source: {
      schools: async () => SCHOOLS,
      run: async (id, body) => {
        calls.run.push([id, body]);
        if (over.run) return over.run(body);
        return { committed: !body.dryRun, created: body.dryRun ? 0 : (body.staff ?? body.students).length, problems: [], visitId: 'v-1' };
      },
      parents: async (id, reason, welcome) => (calls.parents.push([id, reason, welcome]), { students: 40, created: 30, linked: 4, existing: 2, skippedNoPhone: 4, skippedDisabled: 0, skippedPupilLogin: 0, welcomed: 0, visitId: 'v-2' }),
      history: async (from, to) => (calls.history.push([from, to]), over.history ? over.history() : []),
    },
  };
}

async function upload(m, name, text) {
  const input = m.q('[data-field="file"]');
  const file = new window.File([text], name, { type: 'text/csv' });
  file.text ??= async () => text;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await settle();
}

test('nothing until a school and a reason; a preview keeps nothing and lists problems by line', async () => {
  const { source, calls } = fake({
    run: (body) => ({ committed: false, created: 0, problems: [{ line: 3, key: 'EMP-2', message: '"31/02/2020" is not a date.' }], visitId: 'v-1' }),
  });
  const m = await mount(h(ImportCentreScreen, { source, initialSchoolId: 's-1' }));
  assert.ok(m.q('[data-part="needs-who"]'), 'a reason is needed first');
  await type(m.q('[data-field="reason"]'), 'Onboarding: the staff list');
  await click(m.q('[data-kind="staff"]'));
  await upload(m, 'staff.csv', 'Employee No,Name,Date of Joining\nEMP-1,Meera Iyer,01/06/2020\nEMP-2,Arun,31/02/2020\n');
  assert.match(m.q('[data-part="file-summary"]').textContent, /staff\.csv: 2 rows/);
  assert.equal(m.q('[data-part="import"]').disabled, true, 'no import before a clean preview');
  await click(m.q('[data-part="preview"]'));
  await settle();
  const [, body] = calls.run[0];
  assert.equal(body.dryRun, true);
  assert.equal(body.kind, 'staff');
  assert.equal(body.reason, 'Onboarding: the staff list');
  assert.deepEqual(body.staff[0], { line: 2, employeeNo: 'EMP-1', fullName: 'Meera Iyer', joinedOn: '01/06/2020' });
  assert.match(m.q('[data-part="problems"]').textContent, /1 problem.*Line 3.*EMP-2.*not a date/);
  assert.equal(m.q('[data-part="import"]').disabled, true);
  await m.unmount();
});

test('a clean preview, then the import, said and logged', async () => {
  const { source, calls } = fake();
  const m = await mount(h(ImportCentreScreen, { source, initialSchoolId: 's-1' }));
  await type(m.q('[data-field="reason"]'), 'Onboarding: the admissions register');
  await upload(m, 'students.csv', 'Admission No,Student Name,Class,Section\nA-1,Asha,Grade 6,A\n');
  await click(m.q('[data-part="preview"]'));
  await settle();
  assert.match(m.q('[data-part="preview-clean"]').textContent, /All 1 rows are ready/);
  await click(m.q('[data-part="import"]'));
  await settle();
  assert.deepEqual(calls.run.map(([, b]) => b.dryRun), [true, false]);
  assert.deepEqual(calls.run[1][1].students, [{ line: 2, admissionNo: 'A-1', fullName: 'Asha', className: 'Grade 6', section: 'A' }]);
  assert.match(m.q('[data-part="imported"]').textContent, /1 students imported into Lotus Valley/);
  assert.equal(calls.history.length, 2, 'the log reloads');
  await m.unmount();
});

test('a file without the required columns is refused before sending', async () => {
  const { source, calls } = fake();
  const m = await mount(h(ImportCentreScreen, { source, initialSchoolId: 's-1' }));
  await type(m.q('[data-field="reason"]'), 'Onboarding: the admissions register');
  await upload(m, 'odd.csv', 'Pupil,Grade\nAsha,6\n');
  assert.match(m.q('[data-part="missing"]').textContent, /Admission no/);
  await click(m.q('[data-part="preview"]'));
  assert.equal(calls.run.length, 0);
  await m.unmount();
});

test('parents on the app, with the counts; a refusal said', async () => {
  const { source, calls } = fake();
  const m = await mount(h(ImportCentreScreen, { source, initialSchoolId: 's-1' }));
  await type(m.q('[data-field="reason"]'), 'Onboarding: parents on the app');
  await click(m.q('[data-kind="parents"]'));
  await click(m.q('[data-part="give-access"]'));
  await settle();
  assert.deepEqual(calls.parents, [['s-1', 'Onboarding: parents on the app', false]]);
  assert.match(m.q('[data-part="parents-result"]').textContent, /40 children looked at: 30 new parent logins, 4 linked/);
  await m.unmount();

  const refused = fake({ run: () => { throw new ImportError(403); } });
  const r = await mount(h(ImportCentreScreen, { source: refused.source, initialSchoolId: 's-1' }));
  await type(r.q('[data-field="reason"]'), 'Onboarding: the admissions register');
  await upload(r, 's.csv', 'Admission No,Name\nA-1,Asha\n');
  await click(r.q('[data-part="preview"]'));
  await settle();
  assert.match(r.q('[data-part="refused"]').textContent, /may not import/);
  await r.unmount();
});

test('the log, and the states', async () => {
  const entry = { id: 'i-1', schoolId: 's-1', schoolName: 'Lotus Valley', kind: 'staff', fileName: 'staff.xlsx', rowsIn: 3, created: 3, reason: 'Onboarding: the staff list', by: 'Priya', at: '2026-11-02T04:00:00.000Z' };
  const m = await mount(h(ImportCentreScreen, { source: fake({ history: async () => [entry] }).source }));
  assert.match(m.q('[data-import="i-1"]').textContent, /Lotus Valley.*Staff.*3 of 3.*staff\.xlsx/);
  await m.unmount();
  const empty = await mount(h(ImportCentreScreen, { source: { ...fake().source, schools: async () => [] } }));
  assert.match(empty.container.textContent, /No school has been opened yet/);
  await empty.unmount();
  const denied = await mount(h(ImportCentreScreen, { source: { ...fake().source, schools: failing(ImportError, 403) } }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const offline = await mount(h(ImportCentreScreen, { source: { ...fake().source, schools: failing(ImportError, 0) } }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').importCentre;
  const hi = stringsFor('hi').importCentre;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  for (const key of Object.keys(en.fields)) assert.notEqual(hi.fields[key], en.fields[key]);
});

// ------------------------------------------------------- S4-PLT-34

const SUNRISE = { academicYear: null, campuses: [{ code: 'MAIN', name: 'Saibaba Colony Campus', classes: [] }] };
const GREENWOOD = { academicYear: '2026-27', campuses: [{ code: 'MAIN', name: 'Anna Nagar, Main', classes: [{ name: 'Grade 6', sections: ['A', 'B'] }] }] };

test('a template from the school’s own names: its campus, and its first class and section when it has one', () => {
  assert.match(templateFor('students', SUNRISE), /\nADM-0001,Asha Menon,2014-06-12,female,Saibaba Colony Campus,,\n$/);
  assert.match(templateFor('students', GREENWOOD), /,"Anna Nagar, Main",Grade 6,A\n$/, 'a comma in a name is quoted');
  assert.match(templateFor('staff', SUNRISE), /01\/06\/2020,Saibaba Colony Campus,teaching/);
  assert.match(templateFor('students'), /female,,,\n$/, 'no school yet: left for the operator');
});

test('the guide comes first, before any school or reason, with the required columns marked', async () => {
  const m = await mount(h(ImportCentreScreen, { source: fake().source }));
  const guide = m.q('[data-part="guide"]');
  assert.ok(guide);
  assert.ok(guide.compareDocumentPosition(m.q('[data-part="who"]')) & 4, 'above the school and reason');
  assert.ok(m.q('[data-part="guide-template-students"]') && m.q('[data-part="guide-template-staff"]'));
  assert.deepEqual(m.all('[data-part="columns-students"] [data-required]').map((e) => e.textContent), ['Admission no *', 'Name *']);
  assert.deepEqual(m.all('[data-part="columns-staff"] [data-required]').map((e) => e.textContent), ['Employee no *', 'Name *']);
  await type(m.q('[data-field="reason"]'), 'short');
  assert.match(m.q('[data-part="reason-hint"]').textContent, /at least 8 characters/);
  await m.unmount();
});

test('once a school is chosen: its campuses and classes, or a warning that it has none', async () => {
  const { source } = fake();
  source.places = async () => SUNRISE;
  const m = await mount(h(ImportCentreScreen, { source, initialSchoolId: 's-1' }));
  await settle();
  assert.match(m.q('[data-part="places"]').textContent, /Saibaba Colony Campus \(MAIN\)/);
  assert.match(m.q('[data-part="no-classes"]').textContent, /no classes yet.*Leave Class and Section empty/);
  await m.unmount();
  const g = fake().source;
  g.places = async () => GREENWOOD;
  const n = await mount(h(ImportCentreScreen, { source: g, initialSchoolId: 's-1' }));
  await settle();
  assert.match(n.q('[data-part="places"]').textContent, /Classes 2026-27: Grade 6 \(A, B\)/);
  await n.unmount();
});

