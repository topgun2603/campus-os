import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * scripts/white-label-app.mjs (S4-MOB-15): a brand record becomes a flavor's
 * file, and a build its store checklist.
 *
 * Must never happen: a flavor named so Gradle or Flutter refuses it, or named
 * learn and so replacing ours; a customer shipped under one of our application
 * ids; a colour that is not hex reaching the app; an unsigned bundle whose
 * checklist says it is ready for the store.
 */
const wl = await import('../white-label-app.mjs');

const BRAND = {
  id: '01a1929f-b464-7c20-bfb6-46a2dcaca93b',
  name: '  Meenakshi Academy ',
  colours: { primary: '#2563eb', deep: '#1E3A8A', cta: '#F97316', ink: '#0F172A' },
  domain: 'learn.meenakshi.example',
};

test('a brand record becomes a flat file Gradle and Dart both read', () => {
  const file = wl.brandFile({ key: 'meenakshi', appId: 'com.meenakshi.learn', brand: BRAND, api: 'https://api.meenakshi.example' });
  assert.equal(file.key, 'meenakshi');
  assert.equal(file.applicationId, 'com.meenakshi.learn');
  assert.equal(file.COS_APP_NAME, 'Meenakshi Academy');
  assert.equal(file.COS_BRAND_PRIMARY, '#2563EB');
  assert.equal(file.API_BASE_URL, 'https://api.meenakshi.example');
  assert.equal(file.brandId, BRAND.id);
  // The catalogue is the customer's: their domain, and their own courses (S4-MOB-18).
  assert.equal(file.COS_BRAND_HOST, 'learn.meenakshi.example');
  assert.equal(file.COS_BRAND_SHOWS_MARKETPLACE, 'false');
  assert.equal(
    wl.brandFile({ key: 'meenakshi', appId: 'com.meenakshi.learn', brand: { ...BRAND, showMarketplace: true } }).COS_BRAND_SHOWS_MARKETPLACE,
    'true',
  );
  assert.equal(wl.brandFile({ key: 'meenakshi', appId: 'com.meenakshi.learn', brand: { ...BRAND, domain: null } }).COS_BRAND_HOST, undefined);
  // The leaf, read from the Learn flavor's own brand.xml.
  assert.match(file.glyph, /^M6\.05,8\.05/);
  // Flat: every value a string or null, as --dart-define-from-file takes them.
  for (const [k, v] of Object.entries(file)) assert.ok(v === null || typeof v === 'string', k);
});

test('the mortarboard is the student app\'s, and an unknown glyph is refused', () => {
  const file = wl.brandFile({ key: 'meenakshi', appId: 'com.meenakshi.learn', brand: BRAND, glyph: 'mortarboard' });
  assert.match(file.glyph, /^M5,13\.18/);
  assert.throws(() => wl.brandFile({ key: 'meenakshi', appId: 'com.meenakshi.learn', brand: BRAND, glyph: 'star' }), /No glyph/);
});

test('a flavor key, an application id and the colours are checked before anything is written', () => {
  const ok = { key: 'meenakshi', appId: 'com.meenakshi.learn', brand: BRAND };
  for (const key of ['learn', 'release', 'Meenakshi', 'm', 'meenakshi-academy', '9lives']) {
    assert.throws(() => wl.brandFile({ ...ok, key }), /cannot be a flavor/, key);
  }
  for (const appId of ['meenakshi', 'com.Meenakshi.learn', 'com.meenakshi-learn.app', undefined]) {
    assert.throws(() => wl.brandFile({ ...ok, appId }), /application id/, String(appId));
  }
  assert.throws(() => wl.brandFile({ ...ok, appId: 'com.lurasoftwaresolutions.meenakshi' }), /not one of ours/);
  assert.throws(() => wl.brandFile({ ...ok, brand: { ...BRAND, colours: { ...BRAND.colours, cta: 'orange' } } }), /cta colour/);
  assert.throws(() => wl.brandFile({ ...ok, brand: { ...BRAND, name: ' ' } }), /no name/);
  assert.throws(() => wl.brandFile({ ...ok, api: 'http://api.meenakshi.example' }), /https origin/);
  assert.throws(() => wl.brandFile({ ...ok, api: 'https://api.meenakshi.example/v1' }), /https origin/);
});

test('the checklist says plainly whether the bundle is signed for a store', () => {
  const file = wl.brandFile({ key: 'meenakshi', appId: 'com.meenakshi.learn', brand: BRAND });
  const signed = wl.checklist(file, { bundle: 'app.aab', signed: true, version: '0.1.0+1' });
  assert.match(signed, /^# Meenakshi Academy: store listing checklist/);
  assert.match(signed, /- \[x\] Signed with the customer's upload key/);
  assert.match(signed, /com\.meenakshi\.learn/);
  assert.match(signed, /https:\/\/learn\.meenakshi\.example/);
  assert.match(signed, /their own courses only, no Shorts/);
  const unsigned = wl.checklist(file, { bundle: 'app.aab', signed: false, version: '0.1.0+1' });
  assert.match(unsigned, /\*\*Not signed for a store\.\*\*/);
  assert.doesNotMatch(unsigned, /\[x\] Signed/);
});
