import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * The two ends of the enrolment join, as a person walks them.
 *
 * The rendering is covered where each screen is covered; what is worth
 * pinning here is the part that silently rots - the seed that decides
 * whether a link somebody clicked actually opens onto anything. It reads
 * the address bar, and the address bar is not something a type checker
 * or a screenshot will tell you has changed.
 */
const { arrivingWith } = await import('../dist-test/lib/arriving.js');

/** The browser, as this helper sees it. */
const at = (search, run) => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', {
    value: search === null ? undefined : { search },
    configurable: true,
  });
  try {
    return run();
  } finally {
    if (had) Object.defineProperty(globalThis, 'location', had);
    else delete globalThis.location;
  }
};

test('the roster opens on the child an admission record pointed at', () => {
  assert.equal(at('?q=ADM-2026-0042', () => arrivingWith('q')), 'ADM-2026-0042');
});

test('the pipeline opens on the application a student record pointed at', () => {
  const id = '01a0bc99-2798-73be-9e80-914570f5ea9b';
  assert.equal(at(`?application=${id}`, () => arrivingWith('application')), id);
});

test('an empty parameter is not a filter', () => {
  /*
   * `?q=` is what a form submitting an untouched box produces, and
   * seeding a roster with an empty search that it then treats as a
   * search is how nineteen hundred children become zero.
   */
  assert.equal(at('?q=', () => arrivingWith('q')), null);
  assert.equal(at('', () => arrivingWith('q')), null);
});

test('a parameter meant for the other screen is ignored', () => {
  assert.equal(at('?application=abc', () => arrivingWith('q')), null);
});

test('it survives a page with no location at all', () => {
  /*
   * The reason this is a plain function and not useSearch. Screens are
   * rendered on their own in these tests, with no router and no
   * browser, and a screen must not fail to render because nothing told
   * it what the address was.
   */
  assert.equal(
    at(null, () => arrivingWith('q')),
    null,
  );
});

test('a malformed query is a screen with no filter, not a broken screen', () => {
  assert.equal(at('?%E0%A4', () => arrivingWith('q')), null);
});

test('the value is decoded, because a reference can carry a space', () => {
  assert.equal(at('?q=ADM%202026%200042', () => arrivingWith('q')), 'ADM 2026 0042');
});
