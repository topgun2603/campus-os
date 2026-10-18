import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * The student records screen.
 *
 * What is tested here is the part with the decisions in it: which of the five
 * states a response puts the screen in, what the count line claims, and
 * whether the request that reaches the API carries the filters the reader
 * chose. Effects do not run under react-dom/server, so the component itself
 * never leaves loading in a test - which is why `toStatus` and the source are
 * separate, exported, and tested directly rather than through the markup.
 */
const { toStatus, countLine, placeOf, readable, StatusPill } = await import(
  '../dist-test/students/StudentsScreen.js'
);
const { stringsFor } = await import('../dist-test/i18n/strings.js');

/** English, because these tests are about the decisions rather than the words. */
const t = stringsFor('en');
const { apiStudentSource, StudentsError } = await import('../dist-test/students/students.source.js');
import { studentSource, SECTIONS, rollSize } from './fixture.mjs';

const page = (items, over = {}) => ({
  page: { items, page: 1, pageSize: 10, total: items.length, withheldFields: [], ...over },
  token: 1,
});
const state = (over = {}) =>
  toStatus({
    t,
    loaded: null,
    failure: null,
    q: '',
    // One flag rather than a section id, since S1-WEB-21: a class filter and
    // a section filter both mean "none match" rather than "no students", and
    // the state does not care which of the two narrowed the list.
    filtered: false,
    roles: ['class_teacher'],
    onRetry: () => {},
    onClear: () => {},
    ...over,
  });

// ------------------------------------------------------------ five states

test('no answer yet is loading', () => {
  assert.equal(state().kind, 'loading');
});

test('a refusal is not a failure', () => {
  // 403 means the school has not given this person student records. Showing
  // them an error with a trace id sends them to a helpdesk that cannot help;
  // their principal can fix it in a minute.
  const refused = state({ failure: { status: 403 } });
  assert.equal(refused.kind, 'noPermission');
  assert.equal(refused.module, 'student records');
  assert.deepEqual(refused.roles, ['class_teacher']);
});

test('a failure says nothing was written, because a list is a read', () => {
  const failed = state({ failure: { status: 500 } });
  assert.equal(failed.kind, 'error');
  assert.equal(failed.wrote, 'nothing');
  assert.match(failed.traceId, /^web_/);
  assert.equal(typeof failed.onRetry, 'function');
});

test('a network failure with no status is still an error, not a refusal', () => {
  // `fetch` rejecting gives no status at all. Guessing 403 there would tell
  // somebody they lack a permission they actually hold.
  assert.equal(state({ failure: { status: 0 } }).kind, 'error');
});

test('an empty roll and an empty search are different sentences', () => {
  // The reader needs to know which of the two it is: one means add a student,
  // the other means the search was too narrow.
  const noRoll = state({ loaded: page([]) });
  assert.equal(noRoll.kind, 'empty');
  assert.match(noRoll.what, /No students on the roll yet/);
  assert.equal(noRoll.action, 'Add a student');
  assert.equal(noRoll.importPath, 'Import from a spreadsheet');

  const noMatch = state({ loaded: page([]), q: 'zzz' });
  assert.equal(noMatch.kind, 'empty');
  assert.match(noMatch.what, /No student matches “zzz”/);
  assert.equal(noMatch.action, 'Clear the search');
  // No import path here: the school's data is fine, the search is not.
  assert.equal(noMatch.importPath, undefined);
});

test('an empty class is not an empty school', () => {
  const byClass = state({ loaded: page([]), filtered: true });
  assert.match(byClass.what, /No student in that class/);
});

test('rows make the screen ready', () => {
  assert.equal(state({ loaded: page([{ id: 'a' }]) }).kind, 'ready');
});

// -------------------------------------------------------------- the count

test('the count is of everything that matches, not of what fitted on the page', () => {
  // Filtering is server-side, so "10 of 156" is honest. A screen that counted
  // its own rows would say "10 of 10" and quietly lose a hundred and forty-six
  // students.
  const line = countLine(t, page(Array.from({ length: 10 }, (_, i) => ({ id: i })), { total: 156 }), 1, 16);
  assert.match(line, /1–10 of 156/);
});

test('a second page counts from where it starts', () => {
  const second = { ...page(Array.from({ length: 10 }, (_, i) => ({ id: i })), { total: 156, page: 2 }) };
  assert.match(countLine(t, second, 2, 16), /11–20 of 156/);
});

test('one page of results does not pretend to be a range', () => {
  assert.match(countLine(t, page([{ id: 'a' }, { id: 'b' }], { total: 2 }), 1, 1), /^2 ·/);
});

// ---------------------------------------------------------------- the row

test('a student with no class says so rather than showing a gap', () => {
  // A blank where the class goes reads as a broken screen. Somebody who has
  // been admitted and not placed is a real and ordinary state, and the cell
  // says which it is.
  assert.equal(
    placeOf({ admissionNo: 'ADM-1049', fullName: 'A', status: 'enrolled', className: null }, t),
    'Not placed yet',
  );
  assert.equal(
    placeOf({ admissionNo: 'ADM-1042', fullName: 'A', status: 'enrolled', className: '9', sectionName: 'B' }, t),
    '9-B',
  );
});

test('only an unusual status gets a badge', () => {
  // Nineteen hundred rows each saying "enrolled" is nineteen hundred pieces of
  // noise hiding the one that says "suspended".
  assert.equal(renderToStaticMarkup(h(StatusPill, { status: 'enrolled' })), '');
  // The design system's Badge carries its tone as a data attribute, which is
  // the part a screen can rely on - the classes behind it are token names.
  assert.match(
    renderToStaticMarkup(h(StatusPill, { status: 'suspended' })),
    /data-tone="highRisk"/,
  );
  assert.match(renderToStaticMarkup(h(StatusPill, { status: 'withdrawn' })), /withdrawn/);
});

// ----------------------------------------------------------- withheld fields

test('withheld fields are named in words a person recognises', () => {
  // "Given so a client can show that something is hidden rather than that it
  // is empty." A teacher seeing blank medical notes must not conclude the
  // child has none.
  assert.equal(readable(['medicalNotes']), 'Medical notes');
  assert.equal(readable(['medicalNotes', 'counsellorNotes']), 'Medical notes and counsellor notes');
});

// ------------------------------------------------------------- the request

test('the chosen filters reach the API as query parameters', () => {
  // Server-side filtering is the whole contract of this screen. If the class
  // chip filtered in the browser it would filter one page of ten.
  let seen = null;
  const client = {
    GET: (path, init) => {
      seen = { path, query: init.params.query };
      return Promise.resolve({ data: page([]).page, error: undefined, response: { status: 200 } });
    },
  };
  return apiStudentSource(client)
    .list({ q: 'asha', sectionId: 'class-9b', page: 3, pageSize: 10 })
    .then(() => {
      assert.equal(seen.path, '/v1/students');
      assert.deepEqual(seen.query, { q: 'asha', section: 'class-9b', page: 3, pageSize: 10 });
    });
});

test('an unset filter is left out rather than sent empty', () => {
  // `?q=` is not the same request as no `q` at all, and the validator is
  // entitled to treat it differently.
  let seen = null;
  const client = {
    GET: (path, init) => {
      seen = init.params.query;
      return Promise.resolve({ data: page([]).page, error: undefined, response: { status: 200 } });
    },
  };
  return apiStudentSource(client)
    .list({ page: 1 })
    .then(() => assert.deepEqual(seen, { page: 1 }));
});

test('a failed request carries its status through, so the screen can tell which state it is', () => {
  const client = {
    GET: () => Promise.resolve({ data: undefined, error: {}, response: { status: 403 } }),
  };
  return apiStudentSource(client)
    .list({})
    .then(
      () => assert.fail('should have thrown'),
      (error) => {
        assert.ok(error instanceof StudentsError);
        assert.equal(error.status, 403);
      },
    );
});

test('the pickers get a class with its sections under it', () => {
  // A tree rather than the flat list of sections this used to return, because
  // the screen now has two pickers and the second one is the first one's
  // children. Every option opens onto at least one student, because
  // GET /v1/classes narrows the same way the list does.
  const client = {
    GET: () =>
      Promise.resolve({
        data: {
          items: [
            {
              id: 'c1',
              name: 'Grade 2',
              academicYear: '2026-27',
              ordinal: 2,
              branchId: 'b1',
              sections: [
                { id: 'sec-a', name: 'A', label: 'Grade 2 A', studentCount: 12 },
                { id: 'sec-b', name: 'B', label: 'Grade 2 B', studentCount: 9 },
              ],
            },
          ],
        },
        error: undefined,
        response: { status: 200 },
      }),
  };
  return apiStudentSource(client)
    .classes()
    .then((list) =>
      assert.deepEqual(list, [
        {
          id: 'c1',
          label: 'Grade 2',
          sections: [
            // Both the joined label a picker shows and the bare name, because
            // a spreadsheet has Class and Section as two columns and the
            // import template has to write "A" into one of them, not
            // "Grade 2 A".
            { id: 'sec-a', label: 'Grade 2 A', name: 'A' },
            { id: 'sec-b', label: 'Grade 2 B', name: 'B' },
          ],
        },
      ]),
    );
});

test('a whole year group is askable, which it was not before', () => {
  /*
   * The roster could only ever be narrowed one room at a time, because the
   * console sent ?section= and nothing else. The API has accepted ?class=
   * since the contract was first emitted - this is the test that the console
   * finally sends it.
   */
  let sent;
  const client = {
    GET: (_path, options) => {
      sent = options.params.query;
      return Promise.resolve({
        data: { items: [], page: 1, pageSize: 10, total: 0, withheldFields: [] },
        error: undefined,
        response: { status: 200 },
      });
    },
  };

  return apiStudentSource(client)
    .list({ classId: 'c1' })
    .then(() => {
      assert.equal(sent.class, 'c1');
      assert.equal(sent.section, undefined);
    });
});

test('a class and a section together are both sent, and the server narrows by both', () => {
  let sent;
  const client = {
    GET: (_path, options) => {
      sent = options.params.query;
      return Promise.resolve({
        data: { items: [], page: 1, pageSize: 10, total: 0, withheldFields: [] },
        error: undefined,
        response: { status: 200 },
      });
    },
  };

  return apiStudentSource(client)
    .list({ classId: 'c1', sectionId: 'sec-b' })
    .then(() => {
      assert.equal(sent.class, 'c1');
      assert.equal(sent.section, 'sec-b');
    });
});

test('a chip row that fails to load leaves the list working', () => {
  // The list underneath is the screen. Losing the chips is not worth a screen
  // state of its own; losing the list is.
  const client = {
    GET: () => Promise.resolve({ data: undefined, error: {}, response: { status: 500 } }),
  };
  return apiStudentSource(client).classes().then((list) => assert.deepEqual(list, []));
});

test('a chip carries no count, because a count goes stale', () => {
  // "Grade 2 A (12)" is wrong the moment somebody is admitted, and a filter
  // chip is not the place to learn that.
  const client = {
    GET: () =>
      Promise.resolve({
        data: {
          items: [
            {
              id: 'c1', name: 'Grade 2', academicYear: '2026-27', ordinal: 2, branchId: 'b1',
              sections: [{ id: 'sec-a', name: 'A', label: 'Grade 2 A', studentCount: 12 }],
            },
          ],
        },
        error: undefined,
        response: { status: 200 },
      }),
  };
  return apiStudentSource(client)
    .classes()
    .then((list) => assert.ok(!list[0].label.includes('12')));
});

// ------------------------------------------------------------ the fixture

test('the fixture filters and pages the way the server does', async () => {
  const source = studentSource();

  const first = await source.list({ page: 1, pageSize: 10 });
  assert.equal(first.items.length, 10);
  assert.equal(first.total, rollSize);

  // Twenty-three against ten, so the last page is partial and the pager has to
  // be right rather than lucky.
  const last = await source.list({ page: 3, pageSize: 10 });
  assert.equal(last.items.length, 3);
  assert.equal(last.total, rollSize);
});

test('the fixture narrows the total, not just the page', async () => {
  const source = studentSource();
  const searched = await source.list({ q: 'aarav' });
  assert.equal(searched.total, 1);
  assert.equal(searched.items[0].fullName, 'Aarav Khanna');

  const bySection = await source.list({ sectionId: SECTIONS[1].id });
  assert.ok(bySection.total > 0 && bySection.total < rollSize);
  for (const s of bySection.items) {
    // The label is "9 B"; the row carries the two halves separately.
    assert.equal(`${s.className} ${s.sectionName}`, SECTIONS[1].label);
  }
});

test('the fixture includes a student nobody has placed yet', async () => {
  // Deliberate. Both bugs found in the shell were found by running it against
  // something less tidy than a fixture.
  const all = await source23();
  assert.ok(all.some((s) => s.className === null), 'no unplaced student in the fixture');
  assert.ok(all.some((s) => s.status !== 'enrolled'), 'every student is enrolled in the fixture');
});

async function source23() {
  const first = await studentSource().list({ page: 1, pageSize: 200 });
  return first.items;
}

// ------------------------------------------- opening a record out of reach

const { openRefusal } = await import('../dist-test/students/StudentsScreen.js');

test('opening a record outside this person’s reach carries the 403 through', () => {
  // S1-API-25: GET /v1/students/{id} answers a child outside the caller's
  // sections with the guard's 403, and the screen has to be able to tell
  // that from a failure.
  const client = {
    GET: () => Promise.resolve({ data: undefined, error: {}, response: { status: 403 } }),
  };
  return apiStudentSource(client)
    .get('00000000-0000-7000-8000-000000000001')
    .then(
      () => assert.fail('should have thrown'),
      (error) => {
        assert.ok(error instanceof StudentsError);
        assert.equal(error.status, 403);
      },
    );
});

test('a record that will not open says whether it is reach or a fault', () => {
  // The real error class, so the instanceof narrowing is what is tested.
  assert.equal(openRefusal(new StudentsError(403), t), t.students.openNotAllowed);
  assert.match(openRefusal(new StudentsError(403), t), /outside the sections your role covers/);

  // Anything else is a failure, and says to try again rather than blaming reach.
  assert.equal(openRefusal(new StudentsError(500), t), t.students.openFailed);
  assert.equal(openRefusal(new StudentsError(0), t), t.students.openFailed);
  assert.equal(openRefusal(new Error('network'), t), t.students.openFailed);

  // Never the save message: nothing was being saved.
  assert.notEqual(openRefusal(new StudentsError(403), t), t.students.saveFailed);
});
