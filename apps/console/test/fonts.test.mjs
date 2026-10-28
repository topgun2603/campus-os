import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The console's faces load, and Hindi and Tamil have faces of their own.
 *
 * Since S4-WEB-20 the console reads in Figtree (font.ui) and titles in Lexend
 * (font.display). Naming a family in the tokens does nothing unless the page
 * loads it, and a weight the page does not request is synthesised by smearing a
 * lighter one - which is how headings once looked soft for no visible reason.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(HERE, '..', 'index.html'), 'utf8');
const tokens = JSON.parse(readFileSync(join(HERE, '..', '..', '..', 'packages', 'tokens', 'src', 'tokens.json'), 'utf8'));

function fontsHref() {
  const m = html.match(/href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)"/);
  assert.ok(m, 'index.html loads a Google Fonts stylesheet');
  return m[1];
}

const weights = (family) =>
  new URL(fontsHref()).searchParams
    .getAll('family')
    .find((f) => f.startsWith(family + ':wght@'))
    ?.split('@')[1];

const first = (stack) => /^'([^']+)'/.exec(stack)?.[1];

test('the console stacks name their face, then Devanagari, then Tamil', () => {
  for (const name of ['ui', 'display']) {
    assert.match(tokens.font[name], /^'[^']+', 'Noto Sans Devanagari', 'Noto Sans Tamil'/, `font.${name}`);
  }
});

test('index.html requests every face the console stacks name', () => {
  for (const name of ['ui', 'display', 'mono']) {
    const family = first(tokens.font[name]);
    assert.ok(weights(family), `${family} is not requested`);
  }
  assert.ok(weights('Noto Sans Devanagari'), 'Noto Sans Devanagari is not requested');
  assert.ok(weights('Noto Sans Tamil'), 'Noto Sans Tamil is not requested');
});

test('Hindi and Tamil get the same weights as the reading face, so their headings are drawn not synthesised', () => {
  const ui = weights(first(tokens.font.ui));
  assert.equal(weights('Noto Sans Devanagari'), ui);
  assert.equal(weights('Noto Sans Tamil'), ui);
});

test('every type weight is a weight the page requests', () => {
  const display = weights(first(tokens.font.display)).split(';');
  const ui = weights(first(tokens.font.ui)).split(';');
  for (const [name, style] of Object.entries(tokens.type)) {
    if (name.startsWith('$') || name === 'sectionLabel') continue;
    const face = ['pageTitle', 'metric', 'cardTitle'].includes(name) ? display : ui;
    assert.ok(face.includes(String(style.weight)), `type.${name} weight ${style.weight} is not loaded`);
  }
});

test('it keeps display=swap so text never blocks on the font', () => {
  assert.match(fontsHref(), /display=swap/);
});
