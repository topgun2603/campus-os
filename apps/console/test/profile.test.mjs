import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tenant } from './fixture.mjs';

/**
 * The profile menu.
 *
 * What can be reached from here is the trigger and the initials on it.
 * Radix portals the menu into document.body, which react-dom/server does not
 * render at all, so the name, the roles, the slug and Sign out exist only in
 * a browser - the same gap the Select's option list has, and for the same
 * reason. A `defaultOpen` prop was added to Select once to reach past it and
 * removed again when it changed nothing, so it is not tried again here.
 *
 * That leaves the initials, which are the one piece of logic this component
 * actually owns and the one that names break: a mononym, a leading space,
 * three names, a name that is only punctuation.
 */
globalThis.SVGElement = class SVGElement {};
globalThis.HTMLElement = class HTMLElement {};

const HERE = dirname(fileURLToPath(import.meta.url));

const { initialsOf, roleLabel, ProfileMenu } = await import('../dist-test/shell/ProfileMenu.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');

const render = (context = {}) =>
  renderToStaticMarkup(h(TenantProvider, { value: tenant(context) }, h(ProfileMenu, null)));

// ----------------------------------------------------------- the initials

test('two names become two letters', () => {
  assert.equal(initialsOf('Lakshmi Raghavan'), 'LR');
});

test('one name becomes one letter', () => {
  // Mononyms are ordinary in India and a component that assumes two names
  // renders "R" and "undefined" side by side, or throws.
  assert.equal(initialsOf('Rajan'), 'R');
});

test('three names take the first and the last, not the first two', () => {
  assert.equal(initialsOf('Anita Devi Sharma'), 'AS');
});

test('stray spacing does not become a stray letter', () => {
  assert.equal(initialsOf('  Priya   Nair  '), 'PN');
});

test('a name with nothing usable in it still gets a button to press', () => {
  // An avatar is the only control here. Rendering an empty circle is worse
  // than rendering a question mark, because an empty circle looks broken and
  // a question mark looks like missing data - which is what it is.
  assert.equal(initialsOf('   '), '?');
  assert.equal(initialsOf(''), '?');
});

// -------------------------------------------------------------- the role

test('a role key reads as words, and an initialism stays capitals', () => {
  assert.equal(roleLabel('class_teacher'), 'Class teacher');
  assert.equal(roleLabel('platform_operator'), 'Platform operator');
  // Not "Lms operator" (S4-PLT-06).
  assert.equal(roleLabel('lms_operator'), 'LMS operator');
  assert.equal(roleLabel(undefined), null);
});

// ------------------------------------------------------------ the trigger

test('the avatar is a button, and says whose it is', () => {
  const html = render();

  // A circle of initials is the most easily mistaken thing in a header, and
  // this one now holds the only way to sign out - so it is a real button
  // rather than a styled span.
  assert.match(html, /<button[^>]*class="profile-trigger"/);
  assert.match(html, /aria-label="Lakshmi Raghavan — account and sign out"/);
});

test('the initials are hidden, because the button is already named', () => {
  // Otherwise a screen reader reads "Lakshmi Raghavan, account and sign out,
  // L R".
  const html = render();
  assert.match(html, /class="profile-avatar" aria-hidden="true"/);
});

test('the menu is closed until it is opened', () => {
  // Nothing of the menu is rendered up front - not hidden, absent. Radix
  // mounts it on open, which is also why none of its contents can be
  // asserted from a string render.
  const html = render();
  assert.ok(!html.includes('profile-menu'));
  assert.ok(!html.includes('Sign out'));
});

// ------------------------------- the condition the item put on moving it

test('sign out is a full touch target directly under the separator', () => {
  /*
   * S1-WEB-20 allowed sign out to leave the header only if it stayed one
   * press away and visible without scrolling. The press is covered in
   * modules.test.mjs; this is the other half, and the only place it can be
   * checked is the stylesheet, because the element itself is portalled.
   *
   * Reading CSS in a test is unusual and is done here deliberately: the
   * alternative is a promise in a commit message that nothing enforces.
   */
  const css = readFileSync(join(HERE, '..', 'src', 'styles.css'), 'utf8');
  const rule = css.slice(css.indexOf('.profile-item {'), css.indexOf('.profile-item[data-highlighted]'));

  assert.match(rule, /min-height: var\(--cos-layout-touch-target\)/);
  // No max-height, no overflow on the menu itself: nothing that could put
  // sign out below a scroll line.
  const menu = css.slice(css.indexOf('.profile-menu {'), css.indexOf('.profile-who {'));
  assert.ok(!menu.includes('max-height'), 'the menu can scroll, so sign out can be below the fold');
});
