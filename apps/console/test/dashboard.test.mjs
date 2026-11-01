import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import { tenant } from './fixture.mjs';

/**
 * The dashboard.
 *
 * The API decides which panels exist and why the rest do not; this screen
 * draws what it is told. So these tests are mostly about the three sentences a
 * missing panel can carry, and about the chart being readable without a
 * gesture that does not exist on a phone.
 */
const { DashboardScreen, AttendanceChart, MissingCard } = await import(
  '../dist-test/dash/DashboardScreen.js'
);
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');

const chart = (points) => renderToStaticMarkup(h(AttendanceChart, { points }));

const summary = (over = {}) => ({
  asOf: '2026-09-07',
  kpis: [
    {
      key: 'attendance_today',
      label: 'Attendance today',
      value: '94.2%',
      note: '1,735 of 1,842 marked present',
      delta: '+1.8%',
      deltaTone: 'good',
    },
  ],
  attendance: [
    { date: '2026-09-04', present: 5, marked: 6, rate: 83.3 },
    { date: '2026-09-07', present: 4, marked: 5, rate: 80 },
  ],
  unavailable: [],
  ...over,
});

/** Rendered after its effect has run, which server rendering will not do. */
const render = (props) =>
  renderToStaticMarkup(
    h(TenantProvider, { value: tenant() }, h(DashboardScreen, props)),
  );

// ---------------------------------------------------------------- the chart

/** One bar, found by the attribute it carries rather than by a class name. */
const bars = (html) => (html.match(/data-rate="/g) ?? []).length;

test('the chart draws one bar per day and labels both ends', async () => {
  const html = chart(summary().attendance);
  assert.equal(bars(html), 2);
  assert.match(html, /2026-09-04/);
  assert.match(html, /2026-09-07/);
});

test('every bar carries its number for a screen reader, not only a tooltip', async () => {
  // A tooltip is a fact hidden behind a gesture that does not exist on a
  // phone, and does not exist at all for somebody using a screen reader.
  const html = chart(summary().attendance);
  assert.match(html, /2026-09-07: 80% of 5 marked/);
});

test('a quiet day is drawn shorter, not as nothing', async () => {
  // A bar of zero height is indistinguishable from a day with no data, and the
  // two are very different facts.
  const html = chart([{ date: '2026-09-07', present: 0, marked: 40, rate: 0 }]);
  assert.equal(bars(html), 1);
});

test('no registers at all says so rather than drawing an empty chart', async () => {
  // An empty chart reads as a broken chart. This says what would put something
  // in it.
  const html = chart([]);
  assert.match(html, /No registers have been marked yet/);
  assert.equal(bars(html), 0);
});

// ------------------------------------------------------- the missing panels

test('a panel nobody has built names the item that will build it', async () => {
  const html = missing('no_data_yet', 'S2-API-02');
  assert.match(html, /Not built yet — S2-API-02/);
  assert.match(html, /Fees collected/);
});

test('a panel outside somebody’s role does not name an item', async () => {
  // There is nothing for them to wait for, only somebody to ask.
  const html = missing('no_permission', null);
  assert.match(html, /Not part of your role/);
  assert.ok(!html.includes('Not built yet'));
});

test('a module the school has not bought says that, not that it is missing', async () => {
  // Three reasons and three different sentences: a fact about us, a fact about
  // them, and a fact about their school. Collapsing them sends every reader to
  // the wrong person.
  const html = missing('module_off', null);
  assert.match(html, /has not switched this on/);
});

test('attendance not marked today is not "not built"', async () => {
  // S1-WEB-40. The API's fourth reason (S1-API-27): built, and simply not
  // done yet this morning. It used to fall through to "Not built yet — no
  // item."
  const html = missing('not_marked_today', null);
  assert.match(html, /Not marked yet today\./);
  assert.ok(!html.includes('Not built'));
  assert.ok(!html.includes('no item'));
});

test('the not-marked sentence names the last register, in Hindi too', async () => {
  const { reasonFor } = await import('../dist-test/dash/DashboardScreen.js');
  const { stringsFor } = await import('../dist-test/i18n/strings.js');
  const panel = { key: 'attendance_today', label: 'Attendance today', reason: 'not_marked_today', item: null };
  assert.match(reasonFor(stringsFor('en'), panel, '2026-09-04'), /Last register: 4 Sept?\./);
  assert.match(reasonFor(stringsFor('hi'), panel, '2026-09-04'), /पिछला रजिस्टर/);
  assert.equal(reasonFor(stringsFor('en'), panel, null), 'Not marked yet today.');
});

test('a panel with no item is "not built yet", never "no item"', async () => {
  const html = missing('no_data_yet', null);
  assert.match(html, /Not built yet\./);
  assert.ok(!html.includes('no item'));
});

/*
 * The card on its own.
 *
 * The screen loads through an effect and effects do not run under
 * react-dom/server, so the card is rendered directly rather than through a
 * screen that would always be in its loading state here. What that leaves
 * uncovered is the wiring between them, not the card.
 */
function missing(reason, item) {
  return renderToStaticMarkup(
    h(MissingCard, { panel: { key: 'fees_collected', label: 'Fees collected', reason, item } }),
  );
}

// -------------------------------------------------------------- the screen

test('the screen shows skeletons before the answer arrives', async () => {
  // Effects do not run here, so this is the loading state - which is the
  // useful thing to assert about a first paint anyway.
  const html = render({ load: () => new Promise(() => {}) });
  assert.match(html, /kpi--skeleton/);
  assert.match(html, /Greenwood Public School/);
});

test('the school is named before its numbers are known', async () => {
  // A dashboard that renders a blank heading while it loads is a dashboard
  // that looks like it lost the school.
  const html = render({ load: () => new Promise(() => {}) });
  assert.match(html, /Greenwood Public School/);
  assert.match(html, /Welcome back/);
});
