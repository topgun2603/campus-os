import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * The design system's component rules, as tests.
 *
 * These are not snapshots. Each one is a rule from the handoff that a screen
 * could otherwise break quietly - a red delete button, a KPI with no
 * denominator, an AI panel that forgets to say it is advisory - written down
 * where breaking it fails the build instead of reaching a school.
 *
 * Rendered with react-dom/server, same as the shell tests: what is being
 * checked is structure and token use, and neither needs a browser.
 */
const { Button } = await import('../dist-test/components/Button.js');
const { Pill } = await import('../dist-test/components/Pill.js');
const { ModuleTile, markFor } = await import('../dist-test/components/ModuleTile.js');
const { KpiCard } = await import('../dist-test/components/KpiCard.js');
const { DataRow } = await import('../dist-test/components/DataRow.js');
const { InkPanel } = await import('../dist-test/components/InkPanel.js');

const render = (type, props, ...children) =>
  renderToStaticMarkup(h(type, props, ...children));

// ----------------------------------------------------------------- buttons

test('a button is one element with its label inside it', () => {
  const html = render(Button, null, 'Save');
  assert.match(html, /<button[^>]*class="btn btn--primary"/);
  assert.match(html, /Save/);
});

test('a destructive action is secondary, never a filled danger button', () => {
  // "Destructive actions are secondary, never red-filled." The fill is the
  // thing that makes a button the easiest one on the screen to hit by
  // accident, and Delete is the last button that should be.
  const html = render(Button, { destructive: true }, 'Delete student');
  assert.match(html, /btn--secondary/);
  assert.ok(!html.includes('btn--primary'), 'a destructive button must not be the primary fill');
  // The word carries the warning; the class only colours the text and border.
  assert.match(html, /btn--destructive/);
});

test('a destructive button cannot be talked into being primary', () => {
  // Passing variant explicitly must not win: the rule is not advice a caller
  // gets to decline.
  const html = render(Button, { destructive: true, variant: 'primary' }, 'Void invoice');
  assert.match(html, /btn--secondary/);
  assert.ok(!html.includes('btn--primary'));
});

test('a confirmed action becomes its own done state, in place', () => {
  // "Confirmed actions become their own done state - no toasts." A message
  // that appears somewhere else and then leaves takes the answer with it.
  const idle = render(Button, null, 'Approve');
  const done = render(Button, { done: true, doneLabel: 'Approved' }, 'Approve');

  assert.match(done, /Approved/);
  assert.ok(!done.includes('Approve<'), 'the done state replaces the label rather than joining it');
  assert.match(done, /btn--done/);
  // Same element, same place: the confirmation is the button, not a sibling
  // that appeared beside it.
  assert.equal((done.match(/<button/g) ?? []).length, 1);
  assert.equal((idle.match(/<button/g) ?? []).length, 1);
  // And nothing anywhere in this repository renders a toast.
  assert.ok(!/toast|snackbar/i.test(done));
});

test('a done button cannot be pressed again', () => {
  // Confirming twice is a double payment, a duplicate proposal, a second
  // notification to a parent. The done state is terminal.
  assert.match(render(Button, { done: true }, 'Approve'), /disabled=""/);
});

// ------------------------------------------------------------------- pills

test('each pill tone renders its own pair, and says which', () => {
  for (const tone of ['paid', 'pending', 'highRisk', 'selected', 'read', 'skipped']) {
    const html = render(Pill, { tone }, tone);
    assert.match(html, new RegExp(`pill--${tone}`));
    // data-tone so a screen can be checked for the meaning it displayed, not
    // just the colour it happened to render.
    assert.match(html, new RegExp(`data-tone="${tone}"`));
  }
});

// ------------------------------------------------------------ module tiles

test('a mark is always exactly two upper-case characters', () => {
  assert.equal(markFor('Admissions'), 'AD');
  assert.equal(markFor('Fee run'), 'FR');
  assert.equal(markFor('AI Insights'), 'AI');
  // Three words take the first two initials, not three: a three-character
  // mark in a grid of two-character ones is the only thing anybody sees.
  assert.equal(markFor('Board of Studies'), 'BO');
  assert.equal(markFor('  Transport  '), 'TR');
});

test('a mark survives titles that cannot give it two letters', () => {
  // A module called "X" is not a reason to render a ragged tile.
  assert.equal(markFor('X').length, 2);
  assert.equal(markFor('').length, 2);
  assert.equal(markFor('   ').length, 2);
});

test('a tile derives its mark, and lets a collision be resolved by hand', () => {
  assert.match(render(ModuleTile, { title: 'Admissions', sub: '42 open', tone: 'academics' }), />AD</);
  // Attendance and Admissions both derive "AD"; one of them says so instead.
  assert.match(
    render(ModuleTile, { title: 'Attendance', sub: 'today', tone: 'academics', mark: 'AT' }),
    />AT</,
  );
});

test('a tile is a button, or a link when it has somewhere to go', () => {
  assert.match(render(ModuleTile, { title: 'Fees', sub: 'due', tone: 'finance' }), /<button/);
  assert.match(
    render(ModuleTile, { title: 'Fees', sub: 'due', tone: 'finance', href: '/fees' }),
    /<a[^>]*href="\/fees"/,
  );
});

// --------------------------------------------------------------- kpi cards

test('a KPI always carries its denominator', () => {
  // "A number alone is not a metric." 94.2% tells a principal nothing to act
  // on; 1,735 of 1,842 tells them how many children to ring about.
  const html = render(KpiCard, {
    label: 'Attendance today',
    value: '94.2%',
    note: '1,735 of 1,842 present',
  });
  assert.match(html, /94\.2%/);
  assert.match(html, /1,735 of 1,842 present/);
});

test('the tone of a delta is given, not inferred from its sign', () => {
  // Two fewer at-risk students is good news wearing a minus sign. Reading the
  // sign would have coloured it red.
  const html = render(KpiCard, {
    label: 'At-risk students',
    value: '14',
    note: 'AI flagged, teacher review',
    delta: '-2',
    deltaTone: 'good',
  });
  assert.match(html, /kpi-delta--good/);
  assert.ok(!html.includes('kpi-delta--bad'));
});

test('a KPI with nothing to compare against draws no delta', () => {
  const html = render(KpiCard, { label: 'Enrolled', value: '1,842', note: 'as at today' });
  assert.ok(!html.includes('kpi-delta'));
});

// -------------------------------------------------------------- data rows

test('the whole data row is the hit target, not the name inside it', () => {
  // A row where only the title is clickable is a row that misses on a phone,
  // every time, for somebody holding a register in the other hand.
  const html = render(DataRow, {
    title: 'Aarav Khanna',
    meta: 'Maths mastery down 22%',
    status: h(Pill, { tone: 'highRisk' }, 'High'),
  });
  assert.equal((html.match(/<button|<a /g) ?? []).length, 1, 'exactly one thing is clickable');
  assert.match(html, /^<button[^>]*class="row"/);
  assert.match(html, /Aarav Khanna/);
  assert.match(html, /Maths mastery down 22%/);
  assert.match(html, /pill--highRisk/);
});

test('the mark and the chevron are hidden from a screen reader', () => {
  // Both are there to help the eye find the row. Read aloud they are noise
  // between the name and the reason to open it.
  const html = render(DataRow, { title: 'Meera Nair', meta: 'Late submissions' });
  assert.equal((html.match(/aria-hidden="true"/g) ?? []).length, 2);
});

// ------------------------------------------------------------- ink panels

test('an AI panel always says it is advisory', () => {
  // The non-negotiable: AI proposes, a human commits. The footer is on the
  // component rather than on each screen, because a screen that forgets is a
  // screen where a model appears to have decided something.
  const html = render(InkPanel, { kind: 'ai', title: 'Student insights' }, 'Fourteen flagged');
  assert.match(html, /AI PROPOSAL/);
  assert.match(html, /Advisory\. Nothing is recorded until a named person confirms it\./);
});

test('a live or platform panel does not borrow the AI disclaimer', () => {
  // A bus's real position is not a proposal, and saying it might be would
  // teach a parent to ignore the sentence where it matters.
  for (const kind of ['live', 'platform']) {
    const html = render(InkPanel, { kind, title: 'Transport' }, '18/21');
    assert.ok(!html.includes('Advisory.'), `${kind} must not carry the AI footer`);
    assert.match(html, new RegExp(`ink-panel--${kind}`));
  }
});

// ------------------------------------------------------------- skeletons

const { SkeletonRow, SkeletonKpi, LoadingLabel } = await import(
  '../dist-test/components/Skeleton.js'
);

test('a skeleton is the shape of the thing that is coming', () => {
  // "Skeletons mirror the final layout, so nothing shifts when data lands."
  // The row skeleton stood in for the data row, which went with S1-WEB-30
  // because no screen had rendered one since the tables arrived. What it
  // mirrors now is a list of records in general, so what is worth asserting
  // is the shape: the 44px floor and the mark box the text sits beside.
  const row = render(SkeletonRow, null);
  assert.match(row, /row--skeleton/);
  assert.match(row, /--ais-layout-touch-target/);
  assert.match(row, /size-7/);

  // The KPI skeleton now stands in for `ui/stat.tsx`, so it mirrors the tile:
  // the card's own frame and the tinted icon square the number sits beside.
  // Without the square the whole row of numbers shifts sideways on landing.
  const kpi = render(SkeletonKpi, null);
  assert.match(kpi, /kpi--skeleton/);
  assert.match(kpi, /rounded-card/);
  assert.match(kpi, /size-10/);
});

test('a skeleton is not clickable and not read aloud', () => {
  // A row that can be pressed before it holds anything is a row that navigates
  // somewhere unrelated; six announced rectangles describe the wait instead of
  // reporting it.
  const row = render(SkeletonRow, null);
  assert.ok(!row.includes('<button'));
  assert.ok(!row.includes('<a '));
  assert.match(row, /aria-hidden="true"/);
  assert.ok(!/>[A-Za-z]/.test(row.replace(/<[^>]*>/g, '')), 'a skeleton says nothing');
});

test('the wait is announced once, in words', () => {
  const html = render(LoadingLabel, null, 'Loading students');
  assert.match(html, /role="status"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /Loading students/);
});

// ------------------------------------------------------------------ tokens

const css = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

test('the components hold no colours of their own', () => {
  // The design system reaches these components through custom properties. A
  // hex literal here is a colour that no token can ever change, and the first
  // one makes the second one look reasonable.
  const sheet = css('../src/components/components.css');
  const literals = sheet.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(/g) ?? [];
  assert.deepEqual(literals, [], `literal colours in components.css: ${literals.join(', ')}`);
});

test('every custom property the components use actually exists', () => {
  // Nothing warns about `var(--ais-colour-danger)`; it simply renders with no
  // colour at all, which on an ink panel is invisible text.
  // students.css is gone: S1-WEB-30 moved the roster onto the Tailwind layer
  // and every rule in that file was either a layout the layer already names or
  // a colour the tokens already hold. tokens-exist.test.mjs is what guards the
  // `var(--ais-*)` names the screens now write inline.
  const sheet = css('../src/components/components.css') + css('../src/gallery.css');
  const tokens = new Set(
    (css('../../../packages/tokens/dist/tokens.css').match(/--ais-[a-z0-9-]+(?=\s*:)/g) ?? []),
  );
  const used = new Set(sheet.match(/var\(\s*(--ais-[a-z0-9-]+)/g)?.map((m) => m.replace(/var\(\s*/, '')) ?? []);
  assert.ok(used.size > 20, 'expected the components to be built from tokens');
  const missing = [...used].filter((name) => !tokens.has(name));
  assert.deepEqual(missing, [], `custom properties with no token behind them: ${missing.join(', ')}`);
});

test('the touch target and the pill radius come from the tokens, not from a number', () => {
  const sheet = css('../src/components/components.css');
  // 44px is the floor for a row and a button; 20px is what makes a button a
  // pill. Both are decisions recorded in the token file, so neither is retyped
  // here where it could drift.
  assert.match(sheet, /\.btn\s*\{[^}]*min-height:\s*var\(--ais-layout-touch-target\)/s);
  assert.match(sheet, /\.btn\s*\{[^}]*border-radius:\s*var\(--ais-radius-pill\)/s);
  // The row's own floor left this sheet with the data row. It is on the table
  // row now, in the Tailwind layer, and still the token rather than a number.
  const table = css('../src/components/DataTable.tsx');
  assert.match(table, /h-\[var\(--ais-layout-touch-target\)\]/);
});
