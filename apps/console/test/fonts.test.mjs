import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Hindi renders in Noto Sans Devanagari. The token stack names it second after
 * Plus Jakarta Sans; naming a family does nothing unless the page loads it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(HERE, '..', 'index.html'), 'utf8');
const tokens = JSON.parse(readFileSync(join(HERE, '..', '..', '..', 'packages', 'tokens', 'src', 'tokens.json'), 'utf8'));

function fontsHref() {
  const m = html.match(/href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)"/);
  assert.ok(m, 'index.html loads a Google Fonts stylesheet');
  return m[1];
}

test('the token stack names Noto Sans Devanagari after Jakarta', () => {
  const stack = JSON.stringify(tokens);
  assert.match(stack, /'Plus Jakarta Sans', 'Noto Sans Devanagari'/);
});

test('index.html requests Noto Sans Devanagari', () => {
  assert.match(fontsHref(), /family=Noto\+Sans\+Devanagari/);
});

test('it requests the same weights as Jakarta, so Hindi headings are drawn not synthesised', () => {
  const href = fontsHref();
  const weights = (family) => new URL(href).searchParams.getAll("family").find((f) => f.startsWith(family + ":wght@"))?.split("@")[1];
  assert.ok(weights('Noto Sans Devanagari'), 'Noto has an explicit weight list');
  assert.equal(weights('Noto Sans Devanagari'), weights('Plus Jakarta Sans'));
});

test('it keeps display=swap so text never blocks on the font', () => {
  assert.match(fontsHref(), /display=swap/);
});
