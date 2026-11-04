import assert from 'node:assert/strict';
import { test } from 'node:test';

const { portals, siteName, talkHref, configuredOrigin } = await import('../dist-test/site.js');
const { PRODUCTS, nextAfter } = await import('../dist-test/products.js');

const withEnv = (env, run) => {
  const before = { ...process.env };
  Object.assign(process.env, env);
  try {
    run();
  } finally {
    process.env = before;
  }
};

test('a product button follows its configured origin and drops any path', () => {
  withEnv({ VENDOR_ORIGIN: 'https://sell.example/x' }, () => assert.equal(portals().vendor, 'https://sell.example'));
});

test('a broken origin falls back to the dev port, never a broken link', () => {
  withEnv({ CAREERS_ORIGIN: 'not a url' }, () => assert.equal(portals().careers, 'http://localhost:3400'));
  withEnv({ WWW_ORIGIN: 'ftp://x.example' }, () => assert.equal(configuredOrigin(), null));
});

test('talk to us never points at an address nobody gave', () => {
  withEnv({ SALES_EMAIL: '' }, () => assert.equal(talkHref('Transport'), portals().console));
  withEnv({ SALES_EMAIL: 'sales@x.example' }, () =>
    assert.equal(talkHref('Transport'), 'mailto:sales@x.example?subject=Transport%20for%20our%20school'),
  );
});

test('the name is configuration', () => {
  withEnv({ WWW_NAME: '  Other  ' }, () => assert.equal(siteName(), 'Other'));
});

test('the walk through the worlds visits all five and comes back round', () => {
  assert.equal(new Set(PRODUCTS.map((p) => p.href)).size, 5);
  assert.equal(nextAfter('careers').key, 'erp');
  assert.equal(nextAfter('erp').key, 'learn');
});
