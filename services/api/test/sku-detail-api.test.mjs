import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { migrate } from '@ai-school/migrate';

/**
 * A SKU's product detail and the open storefront over HTTP (S4-MKT-05):
 * photographs, description, specifications, category, variants with stock,
 * bulk tiers, and the signed-out catalogue.
 *
 * The failure paths the item names, each asked the way a caller would:
 *   - another vendor's SKU is not found, whatever the route, and nothing changes
 *   - a cross-tenant read of the new tables returns zero rows
 *   - a tier above the base price is refused, by the API and by the database
 *   - stock below zero is refused, by the API and by the database
 *   - a photograph over the limit, or not a picture, is refused and nothing is stored
 *   - the open catalogue hides an unapproved vendor's products
 * and the success path beside each, so a refusal cannot pass by refusing everybody.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_skudetail_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
let owner;
let app;
let base;
let storageDir;
const token = {};
const id = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  storageDir = await mkdtemp(join(tmpdir(), 'sku-detail-'));
  process.env.STORAGE_DIR = storageDir;
  delete process.env.UPLOADS_BUCKET;
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.AUTHZ_MATRIX = join(REPO, 'authz', 'default-matrix.json');
  process.env.PLATFORM_PRESET = join(REPO, 'authz', 'platform-preset.json');

  await seed();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const [who, slug, email] of [
    ['ops1', 'platform', 'ops1@aischool.example'],
    ['ops2', 'platform', 'ops2@aischool.example'],
    ['vendorA', 'platform', 'sales@labline.example'],
    ['vendorB', 'platform', 'sales@sportsden.example'],
    ['vendorC', 'platform', 'sales@drafty.example'],
    ['principal', 'sd-one', 'principal@one.example'],
  ]) {
    token[who] = await signIn(slug, email);
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
});

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function call(who, method, path, body) {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed, text };
}

async function upload(who, skuId, bytes, type = 'image/png', altText = 'A product photograph') {
  const form = new FormData();
  form.append('altText', altText);
  form.append('image', new Blob([bytes], { type }), 'photo.png');
  const response = await fetch(`${base}/v1/vendor/skus/${skuId}/images`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token[who]}` },
    body: form,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
}

const png = (r, g, b, width = 40, height = 30) =>
  sharp({ create: { width, height, channels: 3, background: { r, g, b } } }).png().toBuffer();

async function seed() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const { applyPlatformPreset, readPlatformPreset } = await import('../dist/authz/platform-preset.js');
  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const person = async (tenantId, name, email) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, name, email],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const grant = (tenantId, userId, roleId) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [tenantId, userId, roleId]);
  const roleId = async (tenantId, key) =>
    (await owner.query('SELECT id FROM role WHERE tenant_id = $1 AND key = $2', [tenantId, key])).rows[0].id;

  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  id.platformBranch = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform') RETURNING id", [id.platform])
  ).rows[0].id;
  await owner.query('BEGIN');
  await applyPlatformPreset(owner, id.platform, readPlatformPreset());
  await owner.query('COMMIT');
  const operator = await roleId(id.platform, 'platform_operator');
  const vendorRole = await roleId(id.platform, 'vendor');
  for (const key of ['ops1', 'ops2']) {
    id[key] = await person(id.platform, key === 'ops1' ? 'Gowtham' : 'Lakshmi', `${key}@aischool.example`);
    await grant(id.platform, id[key], operator);
  }
  id.vendorAUser = await person(id.platform, 'Labline sales', 'sales@labline.example');
  id.vendorBUser = await person(id.platform, 'Sports Den sales', 'sales@sportsden.example');
  id.vendorCUser = await person(id.platform, 'Drafty sales', 'sales@drafty.example');
  for (const u of [id.vendorAUser, id.vendorBUser, id.vendorCUser]) await grant(id.platform, u, vendorRole);

  const matrix = readMatrix();
  id.one = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('sd-one', 'Greenfield Public') RETURNING id")).rows[0].id;
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [id.one]);
  for (const key of matrix.roleKeys) {
    await owner.query('INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true)', [id.one, key]);
  }
  await applyMatrix(owner, id.one, matrix);
  id.principal = await person(id.one, 'R. Menon', 'principal@one.example');
  await grant(id.one, id.principal, await roleId(id.one, 'principal'));
}

// ------------------------------------------------------------ helpers

async function draftVendor(name, user) {
  const made = await call('ops1', 'POST', 'platform/vendors', { displayName: name, commissionRateBp: 700 });
  assert.equal(made.status, 201, made.text);
  await owner.query(
    "INSERT INTO vendor_user (tenant_id, branch_id, vendor_id, user_id, linked_by_label) VALUES ($1, $2, $3, $4, 'Ops')",
    [id.platform, id.platformBranch, made.body.id, user],
  );
  return made.body.id;
}

let n = 0;
async function enterKyc(who, categories) {
  n += 1;
  const pan = `ABCDE${String(2000 + n).slice(-4)}F`;
  const r = await call(who, 'PUT', 'vendor/kyc', {
    legalName: `Vendor ${n} Private Limited`,
    categories,
    gstin: `29${pan}1Z5`,
    pan,
    bankAccountHolder: `Vendor ${n} Private Limited`,
    bankIfsc: 'HDFC0001234',
    bankAccountNumber: '50100123454321',
  });
  assert.equal(r.status, 200, r.text);
}

async function onboard(who, vendorId, categories, account) {
  await enterKyc(who, categories);
  assert.equal((await call(who, 'POST', 'vendor/kyc/status', { to: 'submitted' })).status, 200);
  assert.equal((await call('ops1', 'POST', `platform/vendors/${vendorId}/kyc/decision`, { to: 'under_review' })).status, 200);
  assert.equal((await call('ops1', 'PATCH', `platform/vendors/${vendorId}`, { routeAccountId: account })).status, 200);
  const approved = await call('ops2', 'POST', `platform/vendors/${vendorId}/kyc/decision`, { to: 'approved' });
  assert.equal(approved.status, 200, approved.text);
}

const trail = async (entityId) =>
  (
    await owner.query(
      'SELECT action FROM audit_event WHERE tenant_id = $1 AND entity_id = $2 ORDER BY occurred_at, id',
      [id.platform, entityId],
    )
  ).rows.map((r) => r.action);

const coat = {
  skuCode: 'LL-COAT-01',
  name: 'Lab coat, cotton',
  category: 'lab_science',
  hsn: '6211',
  gstRateBp: 500,
  unitPricePaise: 60000,
  description: 'Full-sleeve white lab coat with two pockets and press studs.',
  specifications: [
    { name: 'Material', value: '100% cotton drill' },
    { name: 'Care', value: 'Machine wash, 40 °C' },
  ],
  stock: 0,
};

// --------------------------------------------------------- happy path

test('a vendor gives its SKU a description, specifications, variants, bulk tiers and photographs', async () => {
  id.vendorA = await draftVendor('Labline Scientific', id.vendorAUser);
  await onboard('vendorA', id.vendorA, ['lab_science', 'sports'], 'acc_Labline0001');

  const made = await call('vendorA', 'POST', 'vendor/skus', coat);
  assert.equal(made.status, 201, made.text);
  id.coat = made.body.id;
  assert.equal(made.body.category, 'lab_science');
  assert.equal(made.body.description, coat.description);
  assert.deepEqual(made.body.specifications, coat.specifications);
  assert.deepEqual([made.body.images, made.body.variants, made.body.tiers], [[], [], []]);

  for (const [size, stock, price] of [['S', 12, null], ['M', 30, null], ['XL', 4, 65000]]) {
    const r = await call('vendorA', 'POST', `vendor/skus/${id.coat}/variants`, {
      size,
      colour: 'White',
      stock,
      unitPricePaise: price,
    });
    assert.equal(r.status, 201, r.text);
  }
  const twice = await call('vendorA', 'POST', `vendor/skus/${id.coat}/variants`, { size: 's', colour: 'white', stock: 1 });
  assert.equal(twice.status, 409, 'the same size and colour twice');
  assert.equal((await call('vendorA', 'POST', `vendor/skus/${id.coat}/variants`, { stock: 1 })).status, 422);

  const tiers = await call('vendorA', 'PUT', `vendor/skus/${id.coat}/tiers`, {
    tiers: [
      { minQuantity: 50, unitPricePaise: 52000 },
      { minQuantity: 10, unitPricePaise: 56000 },
    ],
  });
  assert.equal(tiers.status, 200, tiers.text);
  assert.deepEqual(
    tiers.body.tiers.map((t) => [t.minQuantity, t.unitPricePaise, t.unitTotalPaise]),
    [[10, 56000, 58800], [50, 52000, 54600]],
  );

  const first = await upload('vendorA', id.coat, await png(250, 250, 250), 'image/png', 'Lab coat, front');
  assert.equal(first.status, 201, first.text);
  const second = await upload('vendorA', id.coat, await png(200, 0, 0), 'image/png', 'Lab coat, pocket detail');
  assert.equal(second.status, 201, second.text);
  const [front, pocket] = second.body.images;
  assert.equal(front.cover, true, 'the first photograph is the cover');
  assert.equal(pocket.cover, false);
  assert.deepEqual([front.width, front.height], [40, 30]);

  // The vendor reads its own photograph back.
  const bytes = await fetch(`${base}${pocket.path}`, { headers: { authorization: `Bearer ${token.vendorA}` } });
  assert.equal(bytes.status, 200);
  assert.equal(bytes.headers.get('content-type'), 'image/png');
  assert.ok((await bytes.arrayBuffer()).byteLength > 0);

  const reordered = await call('vendorA', 'PUT', `vendor/skus/${id.coat}/images/order`, {
    imageIds: [pocket.id, front.id],
  });
  assert.equal(reordered.status, 200, reordered.text);
  assert.deepEqual(reordered.body.images.map((i) => i.id), [pocket.id, front.id]);
  assert.equal(
    (await call('vendorA', 'PUT', `vendor/skus/${id.coat}/images/order`, { imageIds: [pocket.id] })).status,
    422,
    'every photograph, each once',
  );
  const covered = await call('vendorA', 'PATCH', `vendor/skus/${id.coat}/images/${pocket.id}`, {
    cover: true,
    altText: 'Lab coat, chest pocket',
  });
  assert.equal(covered.status, 200, covered.text);
  assert.deepEqual(
    covered.body.images.map((i) => [i.id, i.cover, i.altText]),
    [[pocket.id, true, 'Lab coat, chest pocket'], [front.id, false, 'Lab coat, front']],
  );

  const stocked = await call('vendorA', 'POST', `vendor/skus/${id.coat}/stock`, {
    variantId: covered.body.variants.find((v) => v.size === 'M').id,
    change: -5,
  });
  assert.equal(stocked.status, 200, stocked.text);
  assert.equal(stocked.body.variants.find((v) => v.size === 'M').stock, 25);
  assert.equal(stocked.body.totalStock, 12 + 25 + 4);
  const xl = stocked.body.variants.find((v) => v.size === 'XL');
  assert.deepEqual([xl.unitPricePaise, xl.effectiveUnitPricePaise, xl.unitTotalPaise], [65000, 65000, 68250]);

  // The list reads the same detail.
  const listed = (await call('vendorA', 'GET', 'vendor/skus')).body.find((s) => s.id === id.coat);
  assert.equal(listed.images.length, 2);
  assert.equal(listed.variants.length, 3);
  assert.equal(listed.tiers.length, 2);
  assert.deepEqual((await call('vendorA', 'GET', `vendor/skus/${id.coat}`)).body, listed);

  // Removing the cover makes the next the cover, and the rows close up.
  const removed = await call('vendorA', 'DELETE', `vendor/skus/${id.coat}/images/${pocket.id}`);
  assert.equal(removed.status, 200, removed.text);
  assert.deepEqual(removed.body.images.map((i) => [i.id, i.position, i.cover]), [[front.id, 0, true]]);
  const back = await upload('vendorA', id.coat, await png(250, 250, 250), 'image/png', 'Lab coat, back');
  assert.equal(back.status, 201, back.text);

  assert.deepEqual(await trail(id.coat), [
    'vendor_sku.created',
    'vendor_sku.variant_added',
    'vendor_sku.variant_added',
    'vendor_sku.variant_added',
    'vendor_sku.tiers_set',
    'vendor_sku.image_added',
    'vendor_sku.image_added',
    'vendor_sku.images_reordered',
    'vendor_sku.image_cover',
    'vendor_sku.stock_changed',
    'vendor_sku.image_removed',
    'vendor_sku.image_added',
  ]);
});

// ------------------------------------------------- another vendor's SKU

test('another vendor’s SKU is not found, on every route, and nothing of it changes', async () => {
  id.vendorB = await draftVendor('Sports Den', id.vendorBUser);
  await onboard('vendorB', id.vendorB, ['sports'], 'acc_SportsDen01');
  const ball = await call('vendorB', 'POST', 'vendor/skus', {
    skuCode: 'SD-FB-5', name: 'Football, size 5', category: 'sports', hsn: '9506', gstRateBp: 1200,
    unitPricePaise: 85000, stock: 40,
  });
  assert.equal(ball.status, 201, ball.text);
  id.ball = ball.body.id;

  const coat = (await call('vendorA', 'GET', `vendor/skus/${id.coat}`)).body;
  const variant = coat.variants[0].id;
  const image = coat.images[0].id;
  for (const [method, path, body] of [
    ['GET', `vendor/skus/${id.coat}`],
    ['PATCH', `vendor/skus/${id.coat}`, { description: 'Mine now' }],
    ['POST', `vendor/skus/${id.coat}/variants`, { size: 'XXL', stock: 1 }],
    ['PATCH', `vendor/skus/${id.coat}/variants/${variant}`, { stock: 0 }],
    ['DELETE', `vendor/skus/${id.coat}/variants/${variant}`],
    ['PUT', `vendor/skus/${id.coat}/tiers`, { tiers: [] }],
    ['POST', `vendor/skus/${id.coat}/stock`, { change: 5 }],
    ['PATCH', `vendor/skus/${id.coat}/images/${image}`, { cover: true }],
    ['PUT', `vendor/skus/${id.coat}/images/order`, { imageIds: coat.images.map((i) => i.id) }],
    ['DELETE', `vendor/skus/${id.coat}/images/${image}`],
    ['GET', `vendor/skus/${id.coat}/images/${image}`],
  ]) {
    const r = await call('vendorB', method, path, body);
    assert.equal(r.status, 404, `${method} ${path}: ${r.text}`);
    assert.ok(!r.text.includes('Lab coat'), `${method} ${path} says nothing of the SKU`);
  }
  const photo = await upload('vendorB', id.coat, await png(0, 0, 0));
  assert.equal(photo.status, 404, photo.text);
  // A's variant id under B's own SKU is not found either.
  assert.equal((await call('vendorB', 'PATCH', `vendor/skus/${id.ball}/variants/${variant}`, { stock: 0 })).status, 404);

  assert.deepEqual((await call('vendorA', 'GET', `vendor/skus/${id.coat}`)).body, coat, 'nothing changed');
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM vendor_sku_image WHERE sku_id = $1', [id.coat]);
  assert.equal(rows[0].n, coat.images.length, 'and nothing stored');
});

// --------------------------------------------------------- cross tenant

test('a cross-tenant read of the new tables returns zero rows', async () => {
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    const count = async (tenantId, table) => {
      await appClient.query('BEGIN');
      await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      const { rows } = await appClient.query(`SELECT count(*)::int AS n FROM ${table}`);
      await appClient.query('COMMIT');
      return rows[0].n;
    };
    for (const table of ['vendor_sku_image', 'vendor_sku_variant', 'vendor_sku_price_tier', 'vendor_sku']) {
      assert.ok((await count(id.platform, table)) > 0, `${table} has rows in the platform tenant`);
      assert.equal(await count(id.one, table), 0, `${table} from a school`);
    }
    // And a school's write into them is refused by the policy.
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.one]);
    await assert.rejects(
      appClient.query(
        `INSERT INTO vendor_sku_price_tier (tenant_id, branch_id, vendor_id, sku_id, min_quantity, unit_price_paise)
         VALUES ($1, $2, $3, $4, 5, 1)`,
        [id.platform, id.platformBranch, id.vendorA, id.coat],
      ),
    );
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
  // A school's people never reach the vendor routes.
  assert.equal((await call('principal', 'GET', `vendor/skus/${id.coat}`)).status, 403);
});

// ---------------------------------------------------------- tiers

test('a bulk tier above the base price is refused, by the API and by the database', async () => {
  const above = await call('vendorA', 'PUT', `vendor/skus/${id.coat}/tiers`, {
    tiers: [{ minQuantity: 10, unitPricePaise: 60001 }],
  });
  assert.equal(above.status, 422, above.text);
  assert.match(above.body.message, /never prices above the base/);
  const dearer = await call('vendorA', 'PUT', `vendor/skus/${id.coat}/tiers`, {
    tiers: [{ minQuantity: 10, unitPricePaise: 50000 }, { minQuantity: 20, unitPricePaise: 55000 }],
  });
  assert.equal(dearer.status, 422, 'more units never dearer');
  assert.equal(
    (await call('vendorA', 'PUT', `vendor/skus/${id.coat}/tiers`, { tiers: [{ minQuantity: 1, unitPricePaise: 1 }] })).status,
    400,
    'a tier starts from two units',
  );
  // Lowering the base below a tier is the same rule from the other side.
  const lower = await call('vendorA', 'PATCH', `vendor/skus/${id.coat}`, { unitPricePaise: 54000 });
  assert.equal(lower.status, 422, lower.text);
  assert.match(lower.body.message, /Lower the tiers first/);
  const tiers = (await call('vendorA', 'GET', `vendor/skus/${id.coat}`)).body.tiers;
  assert.deepEqual(tiers.map((t) => t.unitPricePaise), [56000, 52000], 'nothing changed');

  // The database holds it without the API.
  await assert.rejects(
    owner.query(
      `INSERT INTO vendor_sku_price_tier (tenant_id, branch_id, vendor_id, sku_id, min_quantity, unit_price_paise)
       VALUES ($1, $2, $3, $4, 100, 60001)`,
      [id.platform, id.platformBranch, id.vendorA, id.coat],
    ),
    (e) => e.code === '23514' && /above the base price/.test(e.message),
  );
  await assert.rejects(
    owner.query('UPDATE vendor_sku SET unit_price_paise = 50000 WHERE id = $1', [id.coat]),
    (e) => e.code === '23514',
  );
});

// ---------------------------------------------------------- stock

test('stock never goes below zero, by the API and by the database', async () => {
  const sku = (await call('vendorA', 'GET', `vendor/skus/${id.coat}`)).body;
  const small = sku.variants.find((v) => v.size === 'XL');

  assert.equal((await call('vendorA', 'POST', `vendor/skus/${id.coat}/variants`, { size: 'XXS', stock: -1 })).status, 400);
  assert.equal((await call('vendorA', 'PATCH', `vendor/skus/${id.coat}/variants/${small.id}`, { stock: -1 })).status, 400);
  assert.equal((await call('vendorA', 'PATCH', `vendor/skus/${id.coat}`, { stock: -1 })).status, 400);

  const tooMany = await call('vendorA', 'POST', `vendor/skus/${id.coat}/stock`, { variantId: small.id, change: -5 });
  assert.equal(tooMany.status, 409, tooMany.text);
  assert.match(tooMany.body.message, /Not enough stock: 4 in stock/);
  const own = await call('vendorA', 'POST', `vendor/skus/${id.ball}/stock`, { change: -41 });
  assert.equal(own.status, 404, 'B’s SKU is not A’s to move');
  const ownB = await call('vendorB', 'POST', `vendor/skus/${id.ball}/stock`, { change: -41 });
  assert.equal(ownB.status, 409, ownB.text);
  const exactly = await call('vendorB', 'POST', `vendor/skus/${id.ball}/stock`, { change: -40 });
  assert.equal(exactly.status, 200, exactly.text);
  assert.equal(exactly.body.stock, 0, 'down to zero is fine');
  assert.equal((await call('vendorB', 'POST', `vendor/skus/${id.ball}/stock`, { change: 40 })).status, 200);

  const { rows } = await owner.query('SELECT stock FROM vendor_sku_variant WHERE id = $1', [small.id]);
  assert.equal(rows[0].stock, 4, 'nothing moved');
  await assert.rejects(
    owner.query('UPDATE vendor_sku_variant SET stock = -1 WHERE id = $1', [small.id]),
    (e) => e.code === '23514' && e.constraint === 'vendor_sku_variant_stock_not_negative',
  );
  await assert.rejects(
    owner.query('UPDATE vendor_sku SET stock = -1 WHERE id = $1', [id.ball]),
    (e) => e.code === '23514' && e.constraint === 'vendor_sku_stock_not_negative',
  );
});

// ---------------------------------------------------------- images

test('a photograph over the size limit, or not a picture, is refused and nothing is stored', async () => {
  const before = (await call('vendorA', 'GET', `vendor/skus/${id.coat}`)).body.images.length;

  const huge = Buffer.alloc(5 * 1024 * 1024 + 1);
  (await png(1, 2, 3)).copy(huge);
  const big = await upload('vendorA', id.coat, huge);
  assert.equal(big.status, 413, big.text);

  const html = await upload('vendorA', id.coat, Buffer.from('<html><script>alert(1)</script></html>'), 'image/png');
  assert.equal(html.status, 415, html.text);
  const pdf = await upload('vendorA', id.coat, Buffer.from('%PDF-1.4\n%fake'), 'image/png');
  assert.equal(pdf.status, 415, 'a PDF is not a product photograph');
  // Starts like a PNG, and is not one.
  const fake = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  assert.equal((await upload('vendorA', id.coat, fake)).status, 415);
  // Alt text is required.
  const noAlt = await upload('vendorA', id.coat, await png(9, 9, 9), 'image/png', '');
  assert.equal(noAlt.status, 400, noAlt.text);

  const after = (await call('vendorA', 'GET', `vendor/skus/${id.coat}`)).body.images.length;
  assert.equal(after, before, 'no row');
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM vendor_sku_image WHERE sku_id = $1', [id.coat]);
  assert.equal(rows[0].n, before);
});

// --------------------------------------------------- the open storefront

test('the open catalogue shows approved sellers’ active products only, with facets, and nothing a shopper should not see', async () => {
  // A vendor still in draft lists a product; it must not reach the shop.
  id.vendorC = await draftVendor('Drafty Furniture', id.vendorCUser);
  await enterKyc('vendorC', ['furniture']);
  const desk = await call('vendorC', 'POST', 'vendor/skus', {
    skuCode: 'DF-DESK-2', name: 'Two-seater desk', category: 'furniture', hsn: '9403', gstRateBp: 1800,
    unitPricePaise: 450000, stock: 10, description: 'Steel frame, laminated top.',
  });
  assert.equal(desk.status, 201, desk.text);
  id.desk = desk.body.id;
  const deskPhoto = await upload('vendorC', id.desk, await png(90, 60, 30));
  assert.equal(deskPhoto.status, 201, deskPhoto.text);
  const deskImage = deskPhoto.body.images[0].id;
  // And a retired product of an approved vendor stays out too.
  const old = await call('vendorB', 'POST', 'vendor/skus', {
    skuCode: 'SD-OLD', name: 'Old cricket bat', category: 'sports', hsn: '9506', gstRateBp: 1200, unitPricePaise: 90000,
  });
  await call('vendorB', 'PATCH', `vendor/skus/${old.body.id}`, { state: 'retired' });

  const shop = await call(null, 'GET', 'shop/products');
  assert.equal(shop.status, 200, shop.text);
  assert.deepEqual(shop.body.items.map((p) => p.id).sort(), [id.coat, id.ball].sort());
  assert.equal(shop.body.total, 2);
  assert.ok(!shop.text.includes('Drafty') && !shop.text.includes('desk'), 'no word of the draft vendor');
  const facet = (c) => shop.body.facets.categories.find((f) => f.category === c).count;
  assert.deepEqual([facet('lab_science'), facet('sports'), facet('furniture')], [1, 1, 0]);
  assert.equal(shop.body.facets.categories.length, 8);
  assert.deepEqual([shop.body.facets.price.minPaise, shop.body.facets.price.maxPaise], [63000, 95200]);
  assert.equal(shop.body.facets.price.bands.reduce((sum, b) => sum + b.count, 0), 2);

  const card = shop.body.items.find((p) => p.id === id.coat);
  assert.equal(card.sellerName, 'Labline Scientific');
  assert.equal(card.unitTotalPaise, 63000);
  assert.equal(card.fromUnitTotalPaise, 54600, 'the fifty-unit tier is the “from” price');
  assert.equal(card.inStock, true);
  assert.equal(card.hasBulkPricing, true);
  assert.ok(card.cover.path.startsWith(`/v1/shop/products/${id.coat}/images/`));

  // Filters: a category, a price, words.
  const sports = await call(null, 'GET', 'shop/products?category=sports');
  assert.deepEqual(sports.body.items.map((p) => p.id), [id.ball]);
  assert.equal(sports.body.facets.categories.find((f) => f.category === 'lab_science').count, 1, 'counted under the other filters');
  const cheap = await call(null, 'GET', 'shop/products?maxPricePaise=70000&sort=price_asc');
  assert.deepEqual(cheap.body.items.map((p) => p.id), [id.coat]);
  const words = await call(null, 'GET', `shop/products?q=${encodeURIComponent('football')}`);
  assert.deepEqual(words.body.items.map((p) => p.id), [id.ball]);
  assert.deepEqual((await call(null, 'GET', 'shop/products?q=100%25')).body.items, [], 'a % is a character, not a wildcard');
  assert.equal((await call(null, 'GET', 'shop/products?category=weapons')).status, 400);

  // The product page: detail, no stock count, nothing of the seller's KYC, no storage key.
  const page = await call(null, 'GET', `shop/products/${id.coat}`);
  assert.equal(page.status, 200, page.text);
  assert.deepEqual(page.body.specifications, coat.specifications);
  assert.deepEqual(page.body.variants.map((v) => [v.size, v.inStock]), [['M', true], ['S', true], ['XL', true]]);
  for (const v of page.body.variants) assert.equal(v.stock, undefined);
  for (const secret of ['Private Limited', 'GSTIN', 'gstin', 'acc_Labline', 'HDFC', 'objectKey', 'object_key', id.platform, '"stock"']) {
    assert.ok(!page.text.includes(secret), `the product page does not carry ${secret}`);
    assert.ok(!shop.text.includes(secret), `the list does not carry ${secret}`);
  }

  // The draft vendor's product and photograph, and the retired one, are not found.
  assert.equal((await call(null, 'GET', `shop/products/${id.desk}`)).status, 404);
  assert.equal((await call(null, 'GET', `shop/products/${old.body.id}`)).status, 404);
  assert.equal((await fetch(`${base}/v1/shop/products/${id.desk}/images/${deskImage}`)).status, 404);
  // A live product's photograph is public.
  const photo = await fetch(`${base}${card.cover.path}`);
  assert.equal(photo.status, 200);
  assert.match(photo.headers.get('cache-control'), /public/);

  // Suspend a seller and its products leave the shop at once.
  const suspend = await call('ops2', 'POST', `platform/vendors/${id.vendorB}/kyc/decision`, { to: 'suspended', reason: 'Audit' });
  assert.equal(suspend.status, 200, suspend.text);
  assert.deepEqual((await call(null, 'GET', 'shop/products')).body.items.map((p) => p.id), [id.coat]);
  assert.equal((await call(null, 'GET', `shop/products/${id.ball}`)).status, 404);
});
