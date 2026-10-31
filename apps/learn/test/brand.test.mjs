import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * White-label LMS (S4-PUB-24): which brand a host wears, and that a branded
 * page's catalogue reads carry the host.
 *
 * What must hold: the marketplace's own host never asks; a host that is not a
 * host name, or a brand the API does not have, is the marketplace; an answer
 * that is not a brand (a colour that is not hex, an http logo) is not worn;
 * the CSS written holds only the brand's checked colours; every catalogue read
 * on a branded page sends `brand=<host>`; and a brand's logo replaces the mark.
 */
const brand = await import('../dist-test/brand.js');
const market = await import('../dist-test/market.js');
const load = await import('../dist-test/load.js');
const { Logo } = await import('../dist-test/ui/parts.js');

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const BRIGHT = {
  name: 'Bright Learn',
  logoUrl: 'https://cdn.bright.example/mark.png',
  colours: { primary: '#1F6FEB', deep: '#123E7A', cta: '#FFB020', ink: '#0F172A' },
  ctaInk: '#000000',
  primaryInk: '#FFFFFF',
  showMarketplace: false,
  sellerSlug: 'bright-coaching-1a2b3c',
};

function fakeFetch(answer) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    return answer(url);
  };
  return { fetch, calls };
}

test('a host as sent becomes a bare host name, or nothing', () => {
  assert.equal(brand.bareHost('Learn.Bright.Example:443'), 'learn.bright.example');
  assert.equal(brand.bareHost('learn.bright.example.'), 'learn.bright.example');
  assert.equal(brand.bareHost('learn.bright.example, proxy.internal'), 'learn.bright.example');
  for (const bad of [null, '', 'localhost', 'localhost:3200', '127.0.0.1', 'evil.example/<script>', 'a b.example']) {
    assert.equal(brand.bareHost(bad), null, String(bad));
  }
});

test('the brand on a host comes from the API, with the host it was found on', async () => {
  const api = fakeFetch(() => json(BRIGHT));
  const got = await brand.brandForHost('LEARN.bright.example', { baseUrl: 'http://api', fetch: api.fetch, marketplaceHost: 'learn.example' });
  assert.deepEqual(got, { ...BRIGHT, host: 'learn.bright.example' });
  assert.deepEqual(api.calls, ['http://api/v1/market/brand?host=learn.bright.example']);
});

test('the marketplace host, a non-host and an unknown brand are the marketplace, and the first never asks', async () => {
  const api = fakeFetch(() => json({ message: 'No brand on that host.' }, 404));
  const opts = { baseUrl: 'http://api', fetch: api.fetch, marketplaceHost: 'learn.example' };
  assert.equal(await brand.brandForHost('learn.example', opts), null);
  assert.equal(await brand.brandForHost('localhost:3200', opts), null);
  assert.equal(api.calls.length, 0);
  assert.equal(await brand.brandForHost('nobody.example', opts), null);
  assert.equal(api.calls.length, 1);
});

test('an answer that is not a brand is not worn, and an API that is down is the marketplace', async () => {
  const opts = (answer) => ({ baseUrl: 'http://api', fetch: fakeFetch(answer).fetch, marketplaceHost: null });
  const bad = [
    { ...BRIGHT, colours: { ...BRIGHT.colours, primary: 'red;}body{display:none' } },
    { ...BRIGHT, logoUrl: 'http://cdn.bright.example/mark.png' },
    { ...BRIGHT, ctaInk: 'black' },
    { name: 'Only a name' },
  ];
  for (const body of bad) assert.equal(await brand.brandForHost('learn.bright.example', opts(() => json(body))), null);
  assert.equal(
    await brand.brandForHost('learn.bright.example', opts(() => Promise.reject(new Error('ECONNREFUSED')))),
    null,
  );
});

test("the CSS is the brand's colours over the learn brand's names, and nothing else", () => {
  const css = brand.brandCss({ ...BRIGHT, host: 'learn.bright.example' });
  assert.match(css, /^html:root\{[^{}]*\}$/);
  assert.match(css, /--ais-brand-learn-base:#1F6FEB;/);
  assert.match(css, /--ais-brand-learn-look-cta:#FFB020;/);
  assert.match(css, /--ais-brand-learn-look-on-cta:#000000;/);
  assert.match(css, /--ais-brand-learn-ink:#0F172A;/);
  assert.doesNotMatch(css, /url\(|@import|<|>/);
});

test('on a branded page every catalogue read carries the host; elsewhere none does', async () => {
  const api = fakeFetch((url) =>
    url.includes('/categories') ? json({ items: [] }) : url.includes('/shorts') ? json({ items: [], nextCursor: null }) : json({ items: [], nextCursor: null }),
  );
  const b = { ...BRIGHT, host: 'learn.bright.example' };
  await load.loadHome(brand.brandApi(b, { baseUrl: 'http://api', fetch: api.fetch }), brand.showsMarketplace(b));
  await load.loadSearch({ q: 'physics' }, brand.brandApi(b, { baseUrl: 'http://api', fetch: api.fetch }));
  assert.ok(api.calls.length >= 3);
  for (const url of api.calls) assert.match(url, /[?&]brand=learn\.bright\.example(&|$)/, url);
  // A brand of its own courses only shows no shorts: they are the marketplace's.
  assert.equal(api.calls.filter((u) => u.includes('/shorts')).length, 0);

  const plain = fakeFetch(() => json({ items: [], nextCursor: null }));
  await market.listCourses(market.EMPTY_QUERY, brand.brandApi(null, { baseUrl: 'http://api', fetch: plain.fetch }));
  assert.doesNotMatch(plain.calls[0], /brand=/);
});

test("a brand's logo replaces the mark, beside its name", () => {
  const branded = renderToString(h(Logo, { name: 'Bright Learn', logoUrl: BRIGHT.logoUrl }));
  assert.match(branded, /<img[^>]+src="https:\/\/cdn\.bright\.example\/mark\.png"/);
  assert.match(branded, />Bright Learn</);
  assert.doesNotMatch(branded, /<svg/);
  const plain = renderToString(h(Logo, { name: 'Learn' }));
  assert.match(plain, /<svg/);
  assert.doesNotMatch(plain, /<img/);
});
