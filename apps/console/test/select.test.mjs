import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * The dropdown.
 *
 * Radix carries the behaviour - typeahead, arrow keys, focus return, the
 * listbox roles - and none of that is worth re-testing here. What is worth
 * testing is the part this component decides: what the closed control says,
 * which is the part that was wrong and could only be seen on screen.
 *
 * The menu itself is not covered, and cannot be from here. Radix portals it
 * into document.body, which react-dom/server does not render at all - so the
 * options exist only in a browser. A `defaultOpen` prop was added to reach
 * them and removed again when it turned out to change nothing: a prop with no
 * caller is worse than an admitted gap.
 */
globalThis.SVGElement = class SVGElement {};
globalThis.HTMLElement = class HTMLElement {};

const { Select } = await import('../dist-test/components/Select.js');

const CAMPUSES = [
  { value: 'b1', label: 'Anna Nagar Campus', hint: 'MAIN' },
  { value: 'b2', label: 'Mogappair Campus', hint: 'NORTH' },
];

const render = (props) =>
  renderToStaticMarkup(
    h(Select, { label: 'Campus', value: '', onChange: () => {}, options: CAMPUSES, ...props }),
  );

// -------------------------------------------------------------- at rest

test('a closed control says what is chosen', async () => {
  // The bug this replaced: Radix takes Select.Value's text from the matching
  // Item, and the Items live in a portal that does not exist until the menu
  // opens - so every picker in the console rendered as an empty pill until it
  // was clicked. Fine in a test that only counted elements, obviously broken
  // on screen.
  assert.match(render({ value: 'b2' }), /Mogappair Campus/);
});

test('nothing chosen says what nothing means, rather than nothing', async () => {
  // "All campuses" is not a fourth campus, it is the absence of one - and it
  // is what a school-wide grant actually is, so it has to be readable without
  // opening anything.
  assert.match(render({ value: '', clearable: true, placeholder: 'All campuses' }), /All campuses/);
});

test('nothing to choose is a different sentence from nothing chosen', async () => {
  // An empty menu reads as a failure to load. This says which it is, and is
  // disabled so nobody hunts for a list that is not coming.
  const html = render({ options: [], emptyLabel: 'No terms yet' });
  assert.match(html, /No terms yet/);
  assert.match(html, /data-disabled/);
});

test('the control names itself for a screen reader', async () => {
  // The visible label sits outside the control in most of these screens, so
  // without this the reader hears "Anna Nagar Campus, combobox" and no clue
  // what it selects.
  assert.match(render({ value: 'b1' }), /aria-label="Campus"/);
  assert.match(render({ value: 'b1' }), /role="combobox"/);
});

test('a disabled control still says what it holds', async () => {
  // Greying out a value is not the same as hiding it: a teacher who cannot
  // change the campus still needs to know which one they are looking at.
  const html = render({ value: 'b1', disabled: true });
  assert.match(html, /Anna Nagar Campus/);
  assert.match(html, /data-disabled/);
});





