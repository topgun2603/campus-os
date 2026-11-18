import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Students by year (S4-WEB-130).
 *
 * A school starting its records two years back fills 2024-25 and promotes it
 * forward. What has to be right is the requests: the roster, its filter and
 * the import each ask for one year, and the add form and the template are
 * offered that year's sections even when no child sits in them yet.
 */
const { apiStudentSource } = await import('../dist-test/students/students.source.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const ok = (data) => Promise.resolve({ data, error: undefined, response: { status: 200 } });

function recording(answer) {
  const calls = [];
  const client = {
    GET: (path, init) => {
      calls.push({ method: 'GET', path, query: init?.params?.query });
      return ok(answer(path));
    },
    POST: (path, init) => {
      calls.push({ method: 'POST', path, body: init.body });
      return ok({ committed: false, created: 0, rows: [], problems: [] });
    },
  };
  return { calls, source: apiStudentSource(client) };
}

const PAGE = { items: [], page: 1, pageSize: 10, total: 0, withheldFields: [] };

test('the roster asks for one year, and for every year when none is chosen', async () => {
  const { calls, source } = recording(() => PAGE);
  await source.list({ academicYear: '2024-25', page: 1 });
  await source.list({ page: 1 });
  assert.deepEqual(calls.map((c) => c.query), [{ academicYear: '2024-25', page: 1 }, { page: 1 }]);
});

test('the class filter is that year’s classes', async () => {
  const { calls, source } = recording(() => ({ items: [] }));
  await source.classes('2024-25');
  await source.classes();
  assert.deepEqual(calls.map((c) => [c.path, c.query]), [
    ['/v1/classes', { academicYear: '2024-25' }],
    ['/v1/classes', {}],
  ]);
});

test('an empty year still offers its sections to place a child in, without the retired ones', async () => {
  const { calls, source } = recording(() => ({
    academicYear: '2024-25',
    years: ['2026-27', '2025-26', '2024-25'],
    classes: [
      {
        id: 'k1',
        name: 'Grade 1',
        branchId: 'b1',
        active: true,
        sections: [
          { id: 's-a', name: 'A', active: true, studentCount: 0 },
          { id: 's-b', name: 'B', active: false, studentCount: 0 },
        ],
      },
      { id: 'k2', name: 'Grade 2', branchId: 'b1', active: false, sections: [{ id: 's-2a', name: 'A', active: true }] },
      { id: 'k3', name: 'Grade 3', branchId: 'b1', active: true, sections: [{ id: 's-3a', name: 'A', active: false }] },
    ],
    subjects: [],
    terms: [],
    branches: [],
  }));
  const places = await source.places('2024-25');
  assert.deepEqual(calls[0], {
    method: 'GET',
    path: '/v1/academic',
    query: { placeable: true, academicYear: '2024-25' },
  });
  assert.equal(places.year, '2024-25');
  assert.deepEqual(places.years, ['2026-27', '2025-26', '2024-25']);
  assert.deepEqual(places.classes, [{ id: 'k1', label: 'Grade 1', sections: [{ id: 's-a', label: 'A', name: 'A' }] }]);
});

test('without a year the server’s newest is taken', async () => {
  const { calls, source } = recording(() => ({ academicYear: '2026-27', years: ['2026-27'], classes: [] }));
  const places = await source.places();
  assert.deepEqual(calls[0].query, { placeable: true });
  assert.equal(places.year, '2026-27');
});

test('a year that cannot be read is a refusal the screen can fall back from, not an empty school', async () => {
  const source = apiStudentSource({
    GET: () => Promise.resolve({ data: undefined, error: {}, response: { status: 403 } }),
  });
  await assert.rejects(source.places('2024-25'), (error) => error.status === 403);
});

test('the import names its year, and leaves it out when there is none', async () => {
  const { calls, source } = recording(() => null);
  const rows = [{ line: 2, admissionNo: 'A1', fullName: 'Asha' }];
  await source.importStudents(rows, true, '2024-25');
  await source.importStudents(rows, false);
  assert.deepEqual(calls.map((c) => c.body), [
    { rows, dryRun: true, academicYear: '2024-25' },
    { rows, dryRun: false },
  ]);
});

test('the import dialog says which year the rows go into, in every language', () => {
  assert.equal(stringsFor('en').students.importIntoYear('2024-25'), 'Students go into 2024-25 classes.');
  for (const locale of ['hi', 'ta']) {
    const line = stringsFor(locale).students.importIntoYear('2024-25');
    assert.match(line, /2024-25/);
    assert.notEqual(line, 'Students go into 2024-25 classes.', `${locale} is translated`);
  }
});
