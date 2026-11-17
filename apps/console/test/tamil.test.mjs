import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Tamil in the console (S4-WEB-112): the order every language menu lists, that
 * Tamil holds every word Hindi does, and that a word Tamil lacks falls back to
 * English instead of breaking.
 */
const { stringsFor, LOCALES, LOCALE_NAMES, intlTag } = await import('../dist-test/i18n/strings.js');
const { withFallback } = await import('../dist-test/i18n/fallback.js');

const TAMIL = /[\u0B80-\u0BFF]/;
const DEVANAGARI = /[\u0900-\u097F]/;

/** Every leaf under an object, as [path, value]. Arrays and functions are leaves. */
function leaves(value, path = '') {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
  }
  return [[path, value]];
}

const en = stringsFor('en');
const ta = stringsFor('ta');
const hi = stringsFor('hi');

test('English, Tamil, Hindi, in that order, each named in its own script', () => {
  assert.deepEqual([...LOCALES], ['en', 'ta', 'hi']);
  assert.deepEqual(LOCALES.map((l) => LOCALE_NAMES[l]), ['English', 'தமிழ்', 'हिन्दी']);
});

test('Tamil has a word wherever Hindi has one, of the same kind, and none of it is Hindi', () => {
  const tamil = new Map(leaves(ta));
  const missing = [];
  const kind = [];
  for (const [path, value] of leaves(hi)) {
    if (!tamil.has(path)) missing.push(path);
    else if (typeof tamil.get(path) !== typeof value) kind.push(path);
  }
  assert.deepEqual(missing, []);
  assert.deepEqual(kind, []);
  const strings = [...tamil].filter(([, v]) => typeof v === 'string');
  assert.deepEqual(strings.filter(([, v]) => DEVANAGARI.test(v)).map(([p]) => p), []);
  // Codes, brand names and examples stay in Latin script; nearly everything else is Tamil.
  const inTamil = strings.filter(([, v]) => TAMIL.test(v)).length;
  assert.ok(inTamil / strings.length > 0.9, `${inTamil} of ${strings.length} strings are in Tamil`);
});

test('a sentence with a number in it is a Tamil sentence', () => {
  assert.equal(ta.look.noticesUnread(3), '3 படிக்காத அறிவிப்புகள்');
  assert.match(ta.library.lateBy(2), /^2 .*[஀-௿]/);
  assert.equal(ta.authoring.newLesson.tamil, 'தமிழ்');
  assert.equal(en.authoring.newLesson.tamil, 'Tamil');
});

test('a word Tamil does not have falls back to English, never to nothing', () => {
  const base = { a: 'A', b: { c: 'C', d: (n) => `${n} D`, e: ['one', 'two'] }, f: 'F' };
  const merged = withFallback(base, { b: { c: 'சி' }, f: 'எஃப்' });
  assert.equal(merged.a, 'A');
  assert.equal(merged.b.c, 'சி');
  assert.equal(merged.b.d(2), '2 D');
  assert.deepEqual(merged.b.e, ['one', 'two']);
  assert.equal(merged.f, 'எஃப்');
  assert.equal(base.b.c, 'C', 'English is not changed by the merge');
  assert.equal(withFallback(base, undefined), base);
  // An array or a function is one translation, taken whole.
  assert.deepEqual(withFallback(base, { b: { e: ['ஒன்று'] } }).b.e, ['ஒன்று']);
  // And the console's own table: every key English has is there in Tamil.
  const tamil = new Set(leaves(ta).map(([p]) => p));
  assert.deepEqual(leaves(en).map(([p]) => p).filter((p) => !tamil.has(p)), []);
});

test('dates and numbers are written for the reader', () => {
  assert.equal(intlTag('en'), 'en-IN');
  assert.equal(intlTag('ta'), 'ta-IN');
  assert.equal(intlTag('hi'), 'hi-IN');
  assert.equal(intlTag(undefined), 'en-IN');
  assert.match(new Date(Date.UTC(2026, 10, 16)).toLocaleDateString(intlTag('ta'), { month: 'long', timeZone: 'UTC' }), TAMIL);
});
