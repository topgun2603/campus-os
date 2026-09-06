import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * The shell, rendered to a string.
 *
 * react-dom/server rather than a DOM: what these tests check is structure and
 * the values that come from the design tokens, and neither needs a browser.
 * It also keeps one test runner in this repository instead of two.
 */
const { AppShell } = await import('../dist-test/shell/AppShell.js');
const { TenantProvider, useTenant } = await import('../dist-test/shell/tenant-context.js');
const { devFixture } = await import('../dist-test/dev-fixture.js');
const { NAV } = await import('../dist-test/shell/nav.js');

const render = (props = {}, context = {}) =>
  renderToStaticMarkup(
    h(
      TenantProvider,
      { value: devFixture(context) },
      h(AppShell, { children: h('p', null, 'the screen'), ...props }),
    ),
  );

// ------------------------------------------------------------------- frame

test('the shell renders a rail, a header and the screen', async () => {
  const html = render();
  assert.match(html, /class="rail"/);
  assert.match(html, /class="header"/);
  assert.match(html, /the screen/);
});

test('the context column is only there when a screen asks for one', async () => {
  const without = render();
  assert.ok(!without.includes('shell-context'));
  assert.ok(!without.includes('shell-main--with-context'));

  const withColumn = render({ context: h('div', null, 'approvals') });
  assert.match(withColumn, /shell-context/);
  // The modifier is what switches the grid to two columns, so its absence
  // above is what keeps a screen without a context column full width.
  assert.match(withColumn, /shell-main--with-context/);
});

// -------------------------------------------------------------------- rail

// React escapes text, so "Roles & audit" reaches the markup as "Roles &amp;
// audit". Comparing against the raw label fails on exactly the one item whose
// label has punctuation in it.
const escaped = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

test('every nav group and item from the pillar list is rendered', async () => {
  const html = render();
  for (const group of NAV) {
    assert.ok(html.includes(group.pillar), `missing pillar ${group.pillar}`);
    for (const item of group.items) {
      assert.ok(html.includes(`href="${item.to}"`), `missing link ${item.to}`);
      assert.ok(html.includes(escaped(item.label)), `missing label ${item.label}`);
    }
  }
});

test('the school name is in the rail', async () => {
  assert.match(render(), /Greenwood Public School/);
});

test('a badge appears only for things needing a human, and only when there are any', async () => {
  // The design system's rule. A count beside Students saying how many students
  // exist is noise; a count beside Invoices saying how many await a decision
  // is the reason to look.
  const none = render();
  assert.ok(!none.includes('rail-badge'));

  const some = render({ awaiting: { Invoices: 12 } });
  assert.match(some, /rail-badge[^>]*>12</);
  assert.match(some, /aria-label="12 awaiting you"/);
});

test('a count on a section that cannot await a human is ignored', async () => {
  // Students has no canAwait, so a number against it is a mistake somewhere
  // upstream and is not drawn.
  const html = render({ awaiting: { Students: 900 } });
  assert.ok(!html.includes('rail-badge'));
});

test('a zero is not a badge', async () => {
  const html = render({ awaiting: { Invoices: 0 } });
  assert.ok(!html.includes('rail-badge'));
});

// ------------------------------------------------------------------ header

test('the header offers every campus, and "all campuses" as the absence of one', async () => {
  const html = render();
  assert.match(html, /Anna Nagar Campus/);
  assert.match(html, /Mogappair Campus/);
  // Not a fourth campus in the list: no branch is what a school-wide grant is,
  // and it is the selected one until somebody narrows.
  assert.match(html, /<option value=""[^>]*>All campuses<\/option>/);
  assert.match(html, /<option value=""\s+selected/);
});

test('the header shows the term, and says so when there are none', async () => {
  assert.match(render(), /Term 1 · 2026-27/);

  const noTerms = render({}, { terms: [], term: null });
  assert.match(noTerms, /No terms yet/);
  // Disabled rather than empty, so it reads as "nothing to choose" instead of
  // "we failed to load your terms".
  assert.match(noTerms, /disabled=""/);
});

test('the header names the person and what they are acting as', async () => {
  const html = render();
  assert.match(html, /Lakshmi Raghavan/);
  assert.match(html, /principal/);
  assert.match(html, /greenwood-public/);
});

test('somebody with no roles is said to have none rather than shown a blank', async () => {
  const html = render({}, { user: { id: 'u', name: 'New Starter', roles: [] } });
  assert.match(html, /No role/);
});

// ----------------------------------------------------------------- context

test('a screen outside the provider fails loudly', async () => {
  // Rendering a school's data under no school at all is the bug this prevents,
  // and it is much cheaper to hit here than in front of a parent.
  assert.throws(
    () => renderToStaticMarkup(h(AppShell, { children: h('p', null, 'orphan') })),
    /outside a TenantProvider/,
  );
});

test('the provider passes its value through unchanged', async () => {
  function Probe() {
    const { school, branch } = useTenant();
    return h('span', null, `${school.slug}:${branch?.code ?? 'none'}`);
  }
  const html = renderToStaticMarkup(
    h(TenantProvider, { value: devFixture() }, h(Probe, null)),
  );
  assert.match(html, /greenwood-public:none/);
});
