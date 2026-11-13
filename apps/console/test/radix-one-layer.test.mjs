import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';

/**
 * Every Radix overlay in the console shares one dismissable layer (S4-WEB-72).
 *
 * Each copy of @radix-ui/react-dismissable-layer keeps its own layer stack
 * and its own saved `pointer-events` for the body. With two copies, a dialog
 * opened from a row menu saved "none" as the body's original and put it back
 * on close: the whole console stopped taking clicks until a refresh. A
 * version bump that splits the copies again fails here instead.
 */

/** The real directory of `name` as seen from `from` (a file path). */
function dirOf(from, name) {
  const entry = realpathSync(createRequire(from).resolve(name)).replace(/\\/g, '/');
  const at = entry.lastIndexOf(`/node_modules/${name}/`);
  return `${entry.slice(0, at)}/node_modules/${name}/`;
}

function layerOf(pkg) {
  let from = dirOf(import.meta.filename, pkg);
  // The dropdown menu reaches the layer through @radix-ui/react-menu.
  if (pkg === '@radix-ui/react-dropdown-menu') from = dirOf(`${from}package.json`, '@radix-ui/react-menu');
  return dirOf(`${from}package.json`, '@radix-ui/react-dismissable-layer');
}

test('dialog, dropdown menu and select resolve the same dismissable layer', () => {
  const dialog = layerOf('@radix-ui/react-dialog');
  assert.equal(layerOf('@radix-ui/react-dropdown-menu'), dialog);
  assert.equal(layerOf('@radix-ui/react-select'), dialog);
});
