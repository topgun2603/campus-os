import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Reading what a school actually sends.
 *
 * These are not tests of CSV in the abstract. Each one is a shape that turned
 * up in a real export and would, parsed naively, silently produce the wrong
 * students - which is the failure mode that matters here, because nobody reads
 * four hundred imported rows to check them.
 */
const { parseDelimited, guessColumns, templateCsv } = await import('../dist-test/students/csv.js');

test('a quoted comma is part of the value, not a new column', () => {
  // The address column. Split on every comma and one student becomes three.
  const sheet = parseDelimited(
    'Admission No,Name,Address\nADM-1,"Menon, Asha","12 Nungambakkam High Rd, Chennai"\n',
  );
  assert.deepEqual(sheet.headers, ['Admission No', 'Name', 'Address']);
  assert.deepEqual(sheet.rows[0].cells, [
    'ADM-1',
    'Menon, Asha',
    '12 Nungambakkam High Rd, Chennai',
  ]);
});

test('a newline inside quotes does not start a new student', () => {
  const sheet = parseDelimited('No,Name,Address\nADM-1,Asha,"Flat 3\nAnna Nagar"\nADM-2,Rohan,\n');
  assert.equal(sheet.rows.length, 2, 'two students, not three');
  assert.equal(sheet.rows[0].cells[2], 'Flat 3\nAnna Nagar');
});

test('a doubled quote is one quote', () => {
  const sheet = parseDelimited('No,Name\nADM-1,"Asha ""Ashu"" Menon"\n');
  assert.equal(sheet.rows[0].cells[1], 'Asha "Ashu" Menon');
});

test('tabs and semicolons are separators too', () => {
  // Excel in a European locale writes semicolons; a table pasted from a
  // document arrives as tabs. Both look like a one-column file to a
  // comma-only parser, and "your file has one column" is a useless thing to
  // tell somebody whose file plainly does not.
  const tabs = parseDelimited('No\tName\nADM-1\tAsha\n');
  assert.deepEqual(tabs.headers, ['No', 'Name']);
  assert.deepEqual(tabs.rows[0].cells, ['ADM-1', 'Asha']);

  const semis = parseDelimited('No;Name\nADM-1;Asha\n');
  assert.deepEqual(semis.rows[0].cells, ['ADM-1', 'Asha']);
});

test('the byte-order mark Excel writes is not part of the first heading', () => {
  // Without this, "Admission No" fails to match itself and the column is
  // offered as unmatched with no visible reason why.
  const sheet = parseDelimited('﻿Admission No,Name\nADM-1,Asha\n');
  assert.equal(sheet.headers[0], 'Admission No');
});

test('blank lines are not students', () => {
  const sheet = parseDelimited('No,Name\nADM-1,Asha\n\n,,\nADM-2,Rohan\n\n');
  assert.equal(sheet.rows.length, 2);
});

test('every row remembers the line it came from', () => {
  /*
   * The whole point of carrying the line: "line 4 names a class that does not
   * exist" sends somebody to a row they can look at. An index into an array
   * does not, and is off by at least one because of the header.
   */
  const sheet = parseDelimited('No,Name\nADM-1,Asha\nADM-2,Rohan\nADM-3,Nila\n');
  assert.deepEqual(
    sheet.rows.map((r) => r.line),
    [2, 3, 4],
  );
});

test('windows line endings do not leave a carriage return in the last column', () => {
  const sheet = parseDelimited('No,Name\r\nADM-1,Asha\r\n');
  assert.equal(sheet.rows[0].cells[1], 'Asha');
});

// -------------------------------------------------------- matching columns

test('the usual spellings of a column are recognised', () => {
  // The same column is "Adm No", "admission_number" and "ADMISSION NO." in
  // three files from three schools. Making somebody map seven columns by hand
  // every time is how an import gets abandoned for typing.
  assert.deepEqual(guessColumns(['Admission No', 'Student Name', 'DOB', 'Class', 'Section']), [
    'admissionNo',
    'fullName',
    'dateOfBirth',
    'className',
    'section',
  ]);

  assert.deepEqual(guessColumns(['admission_number', 'NAME', 'Date of Birth']), [
    'admissionNo',
    'fullName',
    'dateOfBirth',
  ]);
});

test('a column nobody recognises is left unmatched rather than guessed at', () => {
  const guessed = guessColumns(['Admission No', 'Name', 'Blood Group', 'Bus Route']);
  assert.equal(guessed[2], null);
  assert.equal(guessed[3], null);
});

test('two columns cannot claim the same field', () => {
  /*
   * "Name" and "Father Name" both contain "name". Without this the second
   * would take fullName off the first, and the roster would be a list of
   * fathers.
   */
  const guessed = guessColumns(['Name', 'Father Name']);
  assert.equal(guessed[0], 'fullName');
  assert.notEqual(guessed[1], 'fullName');
});

// ------------------------------------------------------------- the template

test('the template we hand out is one this parser reads back', () => {
  /*
   * The round trip that matters. Handing somebody a file and then refusing it
   * is the worst possible first impression of an import, and it is exactly
   * what happens if the writer quotes differently from the reader - which is
   * why both live in this file.
   */
  const places = [
    { className: 'Grade 6', section: 'A' },
    { className: 'Grade 6', section: 'B' },
  ];
  const sheet = parseDelimited(templateCsv(places));

  assert.deepEqual(guessColumns(sheet.headers), [
    'admissionNo',
    'fullName',
    'dateOfBirth',
    'gender',
    'className',
    'section',
  ]);
  assert.equal(sheet.rows.length, 4);

  // The name with a comma in it survives being written and read again.
  const withComma = sheet.rows.find((r) => r.cells[1].includes(','));
  assert.equal(withComma.cells[1], 'Iyer, Rohan');

  // Class and section are two columns, not "Grade 6 A" in one.
  assert.equal(sheet.rows[0].cells[4], 'Grade 6');
  assert.equal(sheet.rows[0].cells[5], 'A');
});

test('a school with no classes gets a template with those columns blank', () => {
  // Rather than an invented "Grade 6" that the import would refuse - a
  // refusal caused by our own example reads as the import being broken.
  const sheet = parseDelimited(templateCsv([]));
  assert.equal(sheet.rows[0].cells[4], '');
  assert.equal(sheet.rows[0].cells[5], '');
  assert.equal(sheet.rows.length, 4, 'and still has rows to fill in');
});

test('an exact match beats a loose one, whatever order the columns are in', () => {
  /*
   * "Guardian Name" merely contains "name"; "Name" is "name". Deciding each
   * column as it is reached gives fullName to the guardian and leaves the
   * student's own column unmatched - a roster of fathers, produced in silence.
   * Found by this test, which is why the matcher does exact matches across the
   * whole file before it considers near misses.
   */
  const guessed = guessColumns(['Guardian Name', 'Name']);
  assert.equal(guessed[1], 'fullName', 'the exact match takes it');
  assert.notEqual(guessed[0], 'fullName');
});

test('the template writes dates day first, as the import reads them (S4-WEB-82)', () => {
  const sheet = parseDelimited(templateCsv([{ className: 'Grade 9', section: 'A' }]));
  const dob = sheet.headers.findIndex((h) => /birth/i.test(h));
  assert.equal(sheet.rows[0].cells[dob], '12-06-2014');
});

test('a date read by the import is shown with the month in words (S4-WEB-82)', async () => {
  const { readDay } = await import('../dist-test/students/ImportStudents.js');
  assert.equal(readDay('2014-06-12'), '12 Jun 2014');
  assert.equal(readDay('2014-07-06'), '6 Jul 2014');
});
