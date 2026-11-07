import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The storefront's open reads (S4-MKT-11): the real catalogue, and nothing
 * else. Only an approved seller's live product shows, a seller's money details
 * never do, and no rating, sale or discount is ever invented.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_mks_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

let owner;
let app;
let base;
const id = {};
let n = 0;

/** A KYC move, named as the database requires; approving also names a second person. */
async function move(vendorId, state, reason = null) {
  const by = randomUUID();
  await owner.query(
    `UPDATE vendor SET kyc_state = $2, state_changed_by = $3, state_changed_by_label = 'Ops', state_reason = $4, state_changed_at = now(),
            approved_by = CASE WHEN $2 = 'approved' THEN $3::uuid ELSE approved_by END,
            approved_by_label = CASE WHEN $2 = 'approved' THEN 'Ops' ELSE approved_by_label END,
            approved_at = CASE WHEN $2 = 'approved' THEN now() ELSE approved_at END
      WHERE id = $1`,
    [vendorId, state, by, reason],
  );
}

async function vendor(name, { approve = true, categories = ['uniforms'] } = {}) {
  n += 1;
  const pan = `ABCDE${String(1000 + n).slice(-4)}F`;
  const { rows } = await owner.query(
    `INSERT INTO vendor (tenant_id, branch_id, display_name, legal_name, categories, gstin, pan, bank_account_holder, bank_ifsc,
                         bank_account_last4, route_account_id, contact_email, kyc_entered_by, kyc_entered_by_label)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $4, 'HDFC0001234', '4321', $8, 'secret@seller.example', $9, 'Seller') RETURNING id`,
    [id.platform, id.branch, name, `${name} Private Limited`, categories, `29${pan}1Z5`, pan, `acc_Testacct${1000 + n}`, randomUUID()],
  );
  const vendorId = rows[0].id;
  if (approve) {
    for (const state of ['submitted', 'under_review']) await move(vendorId, state);
    await move(vendorId, 'approved');
  }
  return vendorId;
}

async function sku(vendorId, name, { category = 'uniforms', price = 100000, stock = 10, state = 'active', description = null, specifications = [] } = {}) {
  n += 1;
  const { rows } = await owner.query(
    `INSERT INTO vendor_sku (tenant_id, branch_id, vendor_id, sku_code, name, category, hsn, gst_rate_bp, unit_price_paise, stock, state, description, specifications)
     VALUES ($1, $2, $3, $4, $5, $6, '6203', 500, $7, $8, $9, $10, $11::jsonb) RETURNING id`,
    [id.platform, id.branch, vendorId, `SKU-${n}`, name, category, price, stock, state, description, JSON.stringify(specifications)],
  );
  return rows[0].id;
}

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  id.platform = (await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")).rows[0].id;
  id.branch = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform') RETURNING id", [id.platform])).rows[0].id;

  id.threadline = await vendor('Threadline Uniforms');
  id.lab = await vendor('Ambala Lab Glass', { categories: ['lab_science'] });
  id.draft = await vendor('Draft Seller', { approve: false });
  id.blazer = await sku(id.threadline, 'Winter blazer', { price: 160000, description: 'Navy wool.\n\nWith a crest.', specifications: [{ name: 'Material', value: 'Wool' }] });
  id.socks = await sku(id.threadline, 'House socks', { price: 10000, stock: 0 });
  id.retired = await sku(id.threadline, 'Old pinafore', { state: 'retired' });
  id.beaker = await sku(id.lab, 'Glass beaker', { category: 'lab_science', price: 25000, stock: 3 });
  id.hidden = await sku(id.draft, 'Draft product');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const get = async (path) => {
  const response = await fetch(`${base}/v1/market/${path}`);
  const text = await response.text();
  return { status: response.status, text, body: text ? JSON.parse(text) : null };
};
const names = (page) => page.items.map((p) => p.name).sort();

test('only an approved seller’s live products are on sale, signed out', async () => {
  const r = await get('products');
  assert.equal(r.status, 200);
  assert.deepEqual(names(r.body), ['Glass beaker', 'House socks', 'Winter blazer']);
});

test('a seller’s money details never reach the open list', async () => {
  const { text } = await get('products');
  for (const secret of ['secret@seller.example', 'HDFC0001234', 'acc_Testacct', 'Private Limited']) {
    assert.equal(text.includes(secret), false, secret);
  }
});

test('nothing is invented: no rating, sale, discount or fake seller figure', async () => {
  const p = (await get('products')).body.items.find((x) => x.name === 'Winter blazer');
  assert.equal(p.rating, 0);
  assert.equal(p.reviewCount, 0);
  assert.equal(p.sold, 0);
  assert.equal(p.mrpPaise, null);
  assert.deepEqual(p.seller.services, { delivery: true, pickup: false, cod: false });
  const home = (await get('home')).body;
  assert.deepEqual(home.bestSellers, []);
  assert.deepEqual(home.deals, []);
  assert.deepEqual(home.collections, []);
  assert.equal(home.stats.schools, 0);
  assert.equal(home.stats.products, 3);
  const seller = (await get(`sellers/${p.seller.slug}`)).body;
  for (const figure of ['ordersServed', 'onTimePct', 'responseHours', 'since', 'reviews']) assert.equal(seller[figure], 0, figure);
});

test('search, category, price, stock and sort work, and the lab category keeps its URL word', async () => {
  assert.deepEqual(names((await get('products?q=beaker')).body), ['Glass beaker']);
  assert.deepEqual(names((await get('products?q=threadline%20socks')).body), ['House socks']);
  assert.deepEqual(names((await get('products?category=lab')).body), ['Glass beaker']);
  // ₹1,680 with 5% GST.
  assert.deepEqual(names((await get('products?price=500-2000')).body), ['Winter blazer']);
  assert.deepEqual(names((await get('products?stock=1')).body), ['Glass beaker', 'Winter blazer']);
  assert.deepEqual((await get('products?sort=price-asc')).body.items.map((p) => p.name), ['House socks', 'Glass beaker', 'Winter blazer']);
  const lab = (await get('products?q=beaker')).body.items[0];
  assert.equal(lab.category, 'lab');
  assert.equal(lab.stock, 'low');
  assert.equal((await get('products?q=socks')).body.items[0].stock, 'out');
  assert.deepEqual(names((await get('products?q=nothing-called-this')).body), []);
});

test('filtering by seller uses the slug the page was given', async () => {
  const all = (await get('products')).body;
  const slug = all.items.find((p) => p.name === 'Glass beaker').seller.slug;
  assert.deepEqual(names((await get(`products?seller=${slug}`)).body), ['Glass beaker']);
  const facet = all.facets.seller.find((f) => f.value === slug);
  assert.equal(facet.label, 'Ambala Lab Glass');
});

test('a product page reads by slug, and never shows what is not on sale', async () => {
  const slug = (await get('products?q=blazer')).body.items[0].slug;
  const p = await get(`products/${slug}`);
  assert.equal(p.status, 200);
  assert.deepEqual(p.body.description, ['Navy wool.', 'With a crest.']);
  assert.deepEqual(p.body.specs, [{ label: 'Material', value: 'Wool' }]);
  assert.equal(p.body.variants[0].id, id.blazer);
  assert.equal(p.body.offers.length, 1);
  assert.equal((await get(`products/old-pinafore-${id.retired}`)).status, 404);
  assert.equal((await get(`products/draft-product-${id.hidden}`)).status, 404);
  assert.equal((await get('products/not-a-product')).status, 404);
  // The words can change; the id is what is read, so an old link still works.
  assert.equal((await get(`products/an-older-name-${id.blazer}`)).status, 200);
});

test('a suspended seller leaves the shop on the next read', async () => {
  await move(id.lab, 'suspended', 'A test');
  try {
    assert.equal(names((await get('products')).body).includes('Glass beaker'), false);
    assert.equal((await get(`sellers/x-${id.lab}`)).status, 404);
  } finally {
    await move(id.lab, 'approved', 'Reinstated after the test');
  }
});

test('a seller page shows the seller and masks the GSTIN; a draft seller is not there', async () => {
  const r = await get(`sellers/threadline-${id.threadline}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Threadline Uniforms');
  assert.match(r.body.gstinMasked, /^29•+[A-Z0-9]{3}$/);
  assert.equal(r.text.includes('secret@seller.example'), false);
  assert.equal(r.text.includes('HDFC0001234'), false);
  assert.deepEqual(r.body.products.map((p) => p.name).sort(), ['House socks', 'Winter blazer']);
  assert.equal((await get(`sellers/draft-${id.draft}`)).status, 404);
});

test('no seller has a place yet, so no map pin and no claim to be open', async () => {
  const r = (await get('sellers')).body;
  assert.deepEqual(r.pins, []);
  assert.equal(r.total, 2);
  assert.ok(r.items.every((s) => s.km === null && s.open === false));
  assert.equal((await get('sellers?open=1')).body.total, 0);
  assert.equal((await get('sellers?within=5')).body.total, 0);
});
