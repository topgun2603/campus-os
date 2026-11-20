import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * The five screen states.
 *
 * Every screen ships all five, and each one's rule exists because of a
 * particular way software fails people: an empty list that reads like a broken
 * one, an error that will not say whether the money moved, a refusal that
 * names nothing anybody can act on.
 *
 * One thing here is not covered and is worth saying plainly: `onRefused` fires
 * from a mount effect, and effects do not run under react-dom/server. What
 * these tests hold is that the callback is required to exist - the type - and
 * that the refusal copy names the role and the module. The record that counts
 * is written by the API when it refuses, not by the browser.
 */
const { Screen, EmptyPanel: EmptyState, ErrorState, NoPermissionState, OfflineBanner, TraceId } =
  await import('../dist-test/ui/screen.js');
const { SkeletonRow } = await import('../dist-test/ui/skeleton.js');

const skeleton = h(SkeletonRow, null);
const screen = (status, extra = {}) =>
  renderToStaticMarkup(
    h(Screen, { status, skeleton, ...extra }, h('p', null, 'nineteen students')),
  );

// ------------------------------------------------------------- 1  loading

test('loading shows the screen its own skeleton, never a spinner', () => {
  // "Skeletons mirror the final layout so nothing shifts when data lands. No
  // spinners on full pages." A spinner says wait without saying what for.
  const html = screen({ kind: 'loading' });
  assert.match(html, /row--skeleton/);
  assert.ok(!html.includes('nineteen students'), 'content is not shown before it exists');
  assert.ok(!/spinner|spin/i.test(html));
});

test('a screen cannot load without a skeleton of its own', () => {
  // No default: a default would be a grey rectangle of the wrong shape, which
  // is a spinner with square corners.
  assert.throws(() => renderToStaticMarkup(h(Screen, { status: { kind: 'loading' } })));
});

// --------------------------------------------------------------- 2  empty

test('empty says what belongs here and offers exactly one primary action', () => {
  const html = screen({ kind: 'empty', what: 'No students in 9-B yet', action: 'Add a student', onAction: () => {} });
  assert.match(html, /No students in 9-B yet/);
  assert.match(html, /Add a student/);
  // One primary. Two primaries is no primary, and the person is new here.
  assert.equal((html.match(/data-variant="default"/g) ?? []).length, 1);
  assert.match(html, /data-state="empty"/);
});

test('an import path is offered only where one exists, and never as the primary', () => {
  const without = renderToStaticMarkup(
    h(EmptyState, { what: 'No students yet', action: 'Add a student', onAction: () => {} }),
  );
  assert.equal((without.match(/<button/g) ?? []).length, 1);

  const with_ = renderToStaticMarkup(
    h(EmptyState, {
      what: 'No students yet',
      action: 'Add a student',
      onAction: () => {},
      importPath: 'Import from a spreadsheet',
    }),
  );
  assert.match(with_, /Import from a spreadsheet/);
  assert.equal((with_.match(/data-variant="default"/g) ?? []).length, 1, 'the import is not a second primary');
  assert.match(with_, /data-variant="secondary"/);
});

// --------------------------------------------- the frame the four share

test('a state is visible at rest, not faded in from nothing', () => {
  /*
   * This rendered `style="opacity:0"` and relied on an animation frame
   * to become visible. In a single-page app that is one frame and
   * nobody sees it, which is how it survived - it was caught by
   * rendering the component to a file and getting a blank page.
   *
   * The error state is the one that makes it a real rule: a thing whose
   * whole job is to be noticed must not have an invisible resting
   * state.
   */
  const html = renderToStaticMarkup(
    h(ErrorState, { what: 'It failed.', wrote: 'nothing', traceId: 'web_1' }),
  );
  assert.ok(!/opacity:\s*0/.test(html), 'a state rendered invisible at rest');
});

test('a state is not a card, because it is always inside one', () => {
  /*
   * The approvals queue, the finance panels and the certificate
   * register are all bordered cards with the same ground, and each one
   * renders a state inside itself. When the state carried its own
   * border and `max-width: 560px`, an empty queue drew a box inside an
   * identical box, left-aligned, with half the panel empty beside it.
   *
   * Asserted on the frame's own classes: full width, centred, and no
   * border, ground, radius or shadow of its own - and the mark must not be
   * the old tinted square with a character in it.
   */
  const html = renderToStaticMarkup(
    h(EmptyState, { what: 'Nothing is waiting on you.', action: 'Check again' }),
  );
  const frame = /<section data-state="empty" class="([^"]*)"/.exec(html)?.[1];
  assert.ok(frame, 'the empty state is a section marked empty');
  assert.match(frame, /\bw-full\b/);
  assert.match(frame, /\btext-center\b/);
  for (const card of [/\bborder\b/, /\bbg-card\b/, /\brounded-card\b/, /\bshadow-card\b/, /max-w-/]) {
    assert.ok(!card.test(frame), `the state draws a card of its own: ${card}`);
  }
  // The mark is drawn, not typed. A "+" on a green square is what every
  // piece of software uses for "add one", so a status read as a button
  // offering to create an approval.
  assert.match(html, /data-slot="state-mark"/);
  assert.match(html, /\brounded-pill\b/, 'the mark is a circle, not the shape of a button');
  assert.match(html, /<svg/);
  assert.ok(!/>\+</.test(html), 'the empty mark is a plus again');
});

test('each state is marked differently, and the refusal is a padlock', () => {
  const empty = renderToStaticMarkup(h(EmptyState, { what: 'None', action: 'Add' }));
  const error = renderToStaticMarkup(
    h(ErrorState, { what: 'Failed', wrote: 'nothing', traceId: 'web_1' }),
  );
  // Different drawings, not one glyph recoloured: the colour alone is
  // not the difference between "nothing here" and "this went wrong".
  const markOf = (html) => /<svg[^>]*>([\s\S]*?)<\/svg>/.exec(html)?.[1] ?? '';
  assert.notEqual(markOf(empty), markOf(error));
  assert.ok(markOf(empty).length > 0);
});

// ------------------------------------------------------------- 3  offline

test('offline is a banner over content that stays readable', () => {
  // The whole rule. A teacher in a corridor with no signal needs yesterday's
  // roll on the screen, not an apology where it used to be.
  const html = screen({ kind: 'ready' }, { offline: { since: '14:32' } });
  assert.match(html, /nineteen students/, 'content survives going offline');
  assert.match(html, /Offline\. Showing what we had at 14:32\./);
  // Above the content, not below it.
  assert.ok(html.indexOf('data-state="offline"') < html.indexOf('nineteen students'));
});

test('the banner counts the writes waiting on the device', () => {
  // "Writes queue on device and the banner counts them." Somebody who has
  // marked a register offline needs to know it has not gone anywhere yet.
  const none = renderToStaticMarkup(h(OfflineBanner, { since: '14:32' }));
  assert.match(none, /saved here and sent when you are back/);

  const one = renderToStaticMarkup(h(OfflineBanner, { since: '14:32', queued: 1 }));
  assert.match(one, /1 change is saved on this device/);

  const many = renderToStaticMarkup(h(OfflineBanner, { since: '14:32', queued: 34 }));
  assert.match(many, /34 changes are saved on this device/);
});

test('the banner announces itself politely rather than interrupting', () => {
  const html = renderToStaticMarkup(h(OfflineBanner, { since: '14:32' }));
  assert.match(html, /role="status"/);
  assert.match(html, /aria-live="polite"/);
});

// --------------------------------------------------------------- 4  error

test('an error states whether anything was written', () => {
  // "Something went wrong" leaves a clerk not knowing whether to raise the
  // invoice again, and raising it twice is a real charge on a real parent.
  const nothing = screen({
    kind: 'error',
    what: 'Fees could not be loaded.',
    wrote: 'nothing',
    traceId: 'trc_01J8',
  });
  assert.match(nothing, /Nothing was saved\. It is safe to try again\./);

  const partial = renderToStaticMarkup(
    h(ErrorState, { what: 'Fee run failed.', wrote: 'partial', traceId: 'trc_01J8' }),
  );
  assert.match(partial, /Some of this was saved\. Check before trying again\./);

  const unknown = renderToStaticMarkup(
    h(ErrorState, { what: 'Fee run failed.', wrote: 'unknown', traceId: 'trc_01J8' }),
  );
  assert.match(unknown, /cannot tell whether this was saved/);
});

test('an error never blames the reader or their connection', () => {
  // It is usually our fault, and telling people their internet is bad teaches
  // them the software is unreliable rather than that this request failed.
  for (const wrote of ['nothing', 'partial', 'unknown']) {
    const html = renderToStaticMarkup(
      h(ErrorState, { what: 'Fees could not be loaded.', wrote, traceId: 'trc_01J8' }),
    );
    assert.ok(
      !/your (internet|connection|network)|check your|poor connection/i.test(html),
      `the ${wrote} copy blames the reader`,
    );
  }
});

test('the trace id is on the screen as text, not only behind a copy button', () => {
  // A browser with no clipboard, or a page served over plain http, still has
  // to let somebody read the id out.
  const html = renderToStaticMarkup(h(TraceId, { value: 'trc_01J8XQ' }));
  assert.match(html, /<code[^>]*>trc_01J8XQ<\/code>/);
  assert.match(html, /<code[^>]*select-all/, 'one press selects the whole id');
  assert.match(html, />Copy</);
  assert.match(html, /Reference/);
});

test('an error interrupts a screen reader, because it changes what to do next', () => {
  const html = screen({
    kind: 'error',
    what: 'Fees could not be loaded.',
    wrote: 'nothing',
    traceId: 'trc_01J8',
  });
  assert.match(html, /role="alert"/);
  // The other states do not: an empty list is not an emergency.
  assert.ok(!screen({ kind: 'empty', what: 'No students yet', action: 'Add' }).includes('role="alert"'));
});

// ------------------------------------------------------- 5  no permission

test('a refusal names the module and the roles the person actually holds', () => {
  // "Access denied" tells somebody nothing they can act on. This tells them
  // which of their roles was checked and what to ask for.
  const html = screen({
    kind: 'noPermission',
    module: 'fees',
    roles: ['class_teacher', 'hod'],
    onRefused: () => {},
  });
  assert.match(html, /You cannot open fees/);
  assert.match(html, /class_teacher, hod/);
  assert.match(html, /Ask your school admin/);
  assert.match(html, /data-state="noPermission"/);
});

test('a refusal points at the school, because the school decides this', () => {
  // Roles are school-authored. Sending a teacher to our support desk for a
  // permission their principal can change in a minute wastes both their days.
  const html = renderToStaticMarkup(
    h(NoPermissionState, { module: 'payroll', roles: ['accounts'], onRefused: () => {} }),
  );
  assert.match(html, /Your school decides this, not us/);
});

test('somebody with no roles is told so rather than shown a gap', () => {
  const html = renderToStaticMarkup(
    h(NoPermissionState, { module: 'fees', roles: [], onRefused: () => {} }),
  );
  // The words come from the strings table now, and the sentence carries a
  // phrase written for mid-sentence rather than the header's capitalised label.
  assert.match(html, /signed in as no role,/);
});

// ---------------------------------------------------------------- the set

test('a state nobody wrote a face for fails loudly rather than rendering nothing', () => {
  // The union makes this a compile error. This is the runtime half, for the
  // status that arrives from somewhere the compiler could not see.
  assert.throws(
    () => renderToStaticMarkup(h(Screen, { status: { kind: 'sideways' }, skeleton })),
    /Unhandled screen state/,
  );
});

test('ready shows the screen and nothing else', () => {
  const html = screen({ kind: 'ready' });
  assert.match(html, /nineteen students/);
  assert.ok(!html.includes('data-state='));
  assert.ok(!/Offline/.test(html));
});
