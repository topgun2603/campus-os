import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * White-label LMS brands (S4-PUB-24, ADR-0026), against the real application.
 *
 * Must never happen: a host borrowing a brand before its domain is proven by a
 * TXT record; a branded site listing or opening another seller's course; a
 * paused brand still served; a platform user without white_label, or a school,
 * reading or writing brands; a change unaudited; a seller reading the
 * platform's brand rows.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const PASSWORD = 'correct horse battery staple';

const dbName = `campus_os_brand_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

let owner;
let app;
let base;
let txt;
let LoggingOtpSender;
const id = {};
const token = {};
/** What DNS answers, by record name. */
const dns = new Map();

const COLOURS = { primary: '#1f6feb', deep: '#123E7A', cta: '#FFB020', ink: '#0F172A' };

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
  process.env.TRUST_PROXY_HOPS = '1';
  process.env.MARKET_BROWSE_LIMIT = '1000';
  process.env.PLATFORM_PRESET = join(REPO, 'authz', 'platform-preset.json');
  process.env.AUTHZ_MATRIX = join(REPO, 'authz', 'default-matrix.json');

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });
  const { applyPlatformPreset, readPlatformPreset } = await import('../dist/authz/platform-preset.js');

  const person = async (tenantId, email, roleId) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, email.split('@')[0], email],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
      tenantId,
      rows[0].id,
      roleId,
    ]);
    return rows[0].id;
  };
  const roleOf = async (tenantId, key) =>
    (await owner.query('SELECT id FROM role WHERE tenant_id = $1 AND key = $2', [tenantId, key])).rows[0].id;

  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")
  ).rows[0].id;
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform')", [id.platform]);
  await owner.query('BEGIN');
  await applyPlatformPreset(owner, id.platform, readPlatformPreset());
  await owner.query('COMMIT');
  id.lms = await person(id.platform, 'lms@campusos.example', await roleOf(id.platform, 'lms_operator'));
  id.ops = await person(id.platform, 'ops@campusos.example', await roleOf(id.platform, 'platform_operator'));
  const reader = (
    await owner.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'brand_reader', 'Reader') RETURNING id", [
      id.platform,
    ])
  ).rows[0].id;
  await owner.query("INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'white_label', 'R')", [
    id.platform,
    reader,
  ]);
  id.reader = await person(id.platform, 'reader@campusos.example', reader);

  // The marketplace: two sellers, each with courses on sale.
  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.openBranch = (await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open])).rows[0].id;
  id.bright = await seller('bright-coaching', 'Bright Coaching');
  id.river = await seller('riverdale-high', 'Riverdale High');
  id.brightCourse = await entry(id.bright, 'Bright Physics', 'school-subjects');
  await entry(id.bright, 'Bright Chemistry', 'school-subjects');
  id.riverCourse = await entry(id.river, 'Riverdale Tamil', 'languages');
  // A seller's address on the site is their name and a hash (0167).
  const slugOf = async (s) =>
    (await owner.query('SELECT seller_slug FROM network_catalogue_entry WHERE seller_tenant_id = $1 LIMIT 1', [s.id])).rows[0]
      .seller_slug;
  id.brightSlug = await slugOf(id.bright);
  id.riverSlug = await slugOf(id.river);
  // A school whose principal holds the same cell name in its own tenant.
  id.school = id.river.id;
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [id.school]);
  const principal = (
    await owner.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'Principal') RETURNING id", [
      id.school,
    ])
  ).rows[0].id;
  await owner.query("INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'white_label', 'A')", [
    id.school,
    principal,
  ]);
  id.head = await person(id.school, 'head@riverdale.example', principal);

  const { createApp } = await import('../dist/app.factory.js');
  const { TXT_LOOKUP } = await import('../dist/market/brands.service.js');
  app = await createApp();
  // DNS, answered by the test.
  txt = app.get(TXT_LOOKUP, { strict: false });
  txt.resolve = async (host) => {
    const values = dns.get(host);
    if (!values) throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
    return values.map((v) => [v]);
  };
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.lms = await signIn('platform', 'lms@campusos.example');
  token.ops = await signIn('platform', 'ops@campusos.example');
  token.reader = await signIn('platform', 'reader@campusos.example');
  token.head = await signIn('riverdale-high', 'head@riverdale.example');
  token.learner = await openSignUp('+919822000041', 'Asha Learner');
  id.learner = (await owner.query("SELECT id FROM app_user WHERE tenant_id = $1 AND full_name = 'Asha Learner'", [id.open])).rows[0].id;
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function seller(slug, name) {
  const r = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, name]);
  return { id: r.rows[0].id, name };
}

async function entry(s, title, category) {
  const review = await owner.query(
    `INSERT INTO network_review (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
       seller_course_id, revision, course_title, lesson_count, submitted_by_label, decision, decided_at,
       decided_by_label)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, 3, 'x', 'approved', now(), 'Ravi') RETURNING id`,
    [id.open, id.openBranch, s.id, s.name, randomUUID(), randomUUID(), title],
  );
  const r = await owner.query(
    `INSERT INTO network_catalogue_entry
       (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id, seller_course_id, revision,
        review_id, title, summary, lesson_count, price_paise, gst_rate_bp, status, category_slug, language)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, 'x', 3, 49900, 1800, 'listed', $9, 'en') RETURNING slug`,
    [id.open, id.openBranch, s.id, s.name, randomUUID(), randomUUID(), review.rows[0].id, title, category],
  );
  return r.rows[0].slug;
}

async function call(method, path, { bearer, body } = {}) {
  const res = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function openSignUp(phone, fullName) {
  const otp = await call('POST', 'open/signup/otp', { body: { phone } });
  assert.equal(otp.status, 202, JSON.stringify(otp.body));
  const r = await call('POST', 'open/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName, adultConfirmed: true },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

const entryId = async (title) =>
  (await owner.query('SELECT id FROM network_catalogue_entry WHERE title = $1', [title])).rows[0].id;

async function signIn(slug, email) {
  const r = await call('POST', 'auth/password', { body: { tenantSlug: slug, email, password: PASSWORD } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

const audits = async (action) =>
  (
    await owner.query('SELECT entity_id, actor_user_id, before, after FROM audit_event WHERE tenant_id = $1 AND action = $2', [
      id.platform,
      action,
    ])
  ).rows;
const titles = (page) => page.items.map((i) => i.title).sort();

// ------------------------------------------------------------ the operator

test('the LMS operator gives a seller a brand; nothing is served for its domain yet', async () => {
  const r = await call('POST', 'platform/brands', {
    bearer: token.lms,
    body: { sellerSlug: id.brightSlug, name: '  Bright Learn ', colours: COLOURS, domain: 'learn.bright.example' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  id.brand = r.body.id;
  assert.equal(r.body.name, 'Bright Learn');
  assert.deepEqual(r.body.seller, { tenantId: id.bright.id, name: 'Bright Coaching', slug: id.brightSlug });
  // Colours are stored upper-case, whatever was typed.
  assert.equal(r.body.colours.primary, '#1F6FEB');
  assert.equal(r.body.verification.recordName, '_campus-os.learn.bright.example');
  assert.match(r.body.verification.recordValue, /^campus-os-verify=[0-9a-f]{32}$/);
  assert.equal(r.body.domainVerifiedAt, null);
  assert.equal(r.body.live, false);

  const [created] = await audits('white_label_brand.created');
  assert.equal(created.entity_id, id.brand);
  assert.equal(created.actor_user_id, id.lms);

  // Unproven: the host is the marketplace itself.
  assert.equal((await call('GET', 'market/brand?host=learn.bright.example')).status, 404);
  const all = await call('GET', 'market/courses?brand=learn.bright.example');
  assert.deepEqual(titles(all.body), ['Bright Chemistry', 'Bright Physics', 'Riverdale Tamil']);
});

test('a domain is proven only by its own TXT record, and a wrong record says which one it wanted', async () => {
  const brand = (await call('GET', 'platform/brands', { bearer: token.lms })).body.items[0];
  const missing = await call('POST', `platform/brands/${id.brand}/verify`, { bearer: token.lms });
  assert.equal(missing.status, 422);
  assert.match(missing.body.message, /_campus-os\.learn\.bright\.example/);

  dns.set(brand.verification.recordName, ['campus-os-verify=somebody-else']);
  assert.equal((await call('POST', `platform/brands/${id.brand}/verify`, { bearer: token.lms })).status, 422);
  assert.equal((await audits('white_label_brand.domain_verified')).length, 0, 'a failed check writes nothing');

  dns.set(brand.verification.recordName, ['v=spf1 -all', brand.verification.recordValue]);
  const ok = await call('POST', `platform/brands/${id.brand}/verify`, { bearer: token.lms });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.live, true);
  assert.ok(ok.body.domainVerifiedAt);
  assert.equal((await audits('white_label_brand.domain_verified')).length, 1);
});

// --------------------------------------------------------------- the site

test('a proven host wears the brand, in any case and with a port, and lists only its seller', async () => {
  const brand = await call('GET', 'market/brand?host=Learn.Bright.Example:443');
  assert.equal(brand.status, 200, JSON.stringify(brand.body));
  assert.deepEqual(Object.keys(brand.body).sort(), [
    'colours', 'ctaInk', 'logoUrl', 'name', 'primaryInk', 'sellerSlug', 'showMarketplace',
  ]);
  assert.equal(brand.body.name, 'Bright Learn');
  assert.equal(brand.body.sellerSlug, id.brightSlug);
  // Dark text on the yellow call to action, white on the blue.
  assert.equal(brand.body.ctaInk, '#000000');
  assert.equal(brand.body.primaryInk, '#FFFFFF');

  const own = await call('GET', 'market/courses?brand=learn.bright.example');
  assert.deepEqual(titles(own.body), ['Bright Chemistry', 'Bright Physics']);
  // Searching on the branded site never reaches another seller.
  assert.deepEqual(titles((await call('GET', 'market/courses?brand=learn.bright.example&q=tamil')).body), []);
  // Another seller's course is not there at all, by slug or by teacher page.
  assert.equal((await call('GET', `market/courses/${id.riverCourse}?brand=learn.bright.example`)).status, 404);
  assert.equal((await call('GET', `market/courses/${id.brightCourse}?brand=learn.bright.example`)).status, 200);
  assert.equal((await call('GET', `market/creators/${id.riverSlug}?brand=learn.bright.example`)).status, 404);
  // Categories count what this site lists.
  const cats = (await call('GET', 'market/categories?brand=learn.bright.example')).body.items;
  assert.equal(cats.find((c) => c.slug === 'languages')?.courseCount ?? 0, 0);
  assert.equal(cats.find((c) => c.slug === 'school-subjects')?.courseCount, 2);

  // The marketplace's own host is unchanged.
  assert.deepEqual(titles((await call('GET', 'market/courses')).body), ['Bright Chemistry', 'Bright Physics', 'Riverdale Tamil']);
});

test('a brand that shows the marketplace lists everything under its own name', async () => {
  const r = await call('PATCH', `platform/brands/${id.brand}`, { bearer: token.lms, body: { showMarketplace: true } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.live, true, 'not a domain change: the proof stands');
  assert.deepEqual(titles((await call('GET', 'market/courses?brand=learn.bright.example')).body), [
    'Bright Chemistry',
    'Bright Physics',
    'Riverdale Tamil',
  ]);
  assert.equal((await call('GET', 'market/brand?host=learn.bright.example')).body.showMarketplace, true);
  await call('PATCH', `platform/brands/${id.brand}`, { bearer: token.lms, body: { showMarketplace: false } });
});

test('a paused brand is not served; resumed, it is again', async () => {
  assert.equal((await call('PATCH', `platform/brands/${id.brand}`, { bearer: token.lms, body: { state: 'paused' } })).status, 200);
  assert.equal((await call('GET', 'market/brand?host=learn.bright.example')).status, 404);
  assert.equal(titles((await call('GET', 'market/courses?brand=learn.bright.example')).body).length, 3);
  assert.equal((await call('PATCH', `platform/brands/${id.brand}`, { bearer: token.lms, body: { state: 'active' } })).status, 200);
  assert.equal((await call('GET', 'market/brand?host=learn.bright.example')).status, 200);
});

test('moving a brand to a new domain clears the proof and issues a new record value', async () => {
  const before = (await call('GET', 'platform/brands', { bearer: token.lms })).body.items[0];
  const r = await call('PATCH', `platform/brands/${id.brand}`, {
    bearer: token.lms,
    body: { domain: 'courses.bright.example' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.live, false);
  assert.equal(r.body.domainVerifiedAt, null);
  assert.notEqual(r.body.verification.recordValue, before.verification.recordValue);
  // Neither the old host nor the new one is served until the new one is proven.
  assert.equal((await call('GET', 'market/brand?host=learn.bright.example')).status, 404);
  assert.equal((await call('GET', 'market/brand?host=courses.bright.example')).status, 404);
  const [updated] = (await audits('white_label_brand.updated')).filter((a) => a.after.domain === 'courses.bright.example');
  assert.equal(updated.before.domain, 'learn.bright.example');

  dns.set('_campus-os.courses.bright.example', [r.body.verification.recordValue]);
  assert.equal((await call('POST', `platform/brands/${id.brand}/verify`, { bearer: token.lms })).status, 200);
  assert.equal((await call('GET', 'market/brand?host=courses.bright.example')).status, 200);
});

test('what a brand may be is checked: a real seller, a host name, readable text, one brand each', async () => {
  const post = (body) => call('POST', 'platform/brands', { bearer: token.lms, body });
  const good = { sellerSlug: id.riverSlug, name: 'Riverdale', colours: COLOURS };
  assert.equal((await post({ ...good, sellerSlug: 'nobody-here' })).status, 422);
  assert.equal((await post({ ...good, domain: 'https://riverdale.example/learn' })).status, 422);
  assert.equal((await post({ ...good, domain: 'localhost' })).status, 422);
  assert.equal((await post({ ...good, colours: { ...COLOURS, ink: '#DDDDDD' } })).status, 422);
  assert.equal((await post({ ...good, colours: { ...COLOURS, cta: 'yellow' } })).status, 400);
  assert.equal((await post({ ...good, logoUrl: 'http://riverdale.example/logo.png' })).status, 400);
  // Another brand's domain, and a second brand for the same seller, are conflicts.
  assert.equal((await post({ ...good, domain: 'courses.bright.example' })).status, 409);
  assert.equal((await post({ ...good, sellerSlug: id.brightSlug })).status, 409);
  const created = await post(good);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.verification.recordName, null, 'no domain, nothing to prove');
  assert.equal((await call('POST', `platform/brands/${created.body.id}/verify`, { bearer: token.lms })).status, 422);
});

// ------------------------------------------------------------ who may

test('reading needs white_label R and writing A; school support and a school reach neither', async () => {
  assert.equal((await call('GET', 'platform/brands', { bearer: token.reader })).status, 200);
  assert.equal(
    (await call('PATCH', `platform/brands/${id.brand}`, { bearer: token.reader, body: { name: 'x' } })).status,
    403,
  );
  assert.equal((await call('POST', `platform/brands/${id.brand}/verify`, { bearer: token.reader })).status, 403);
  for (const who of ['ops', 'head']) {
    assert.equal((await call('GET', 'platform/brands', { bearer: token[who] })).status, 403, who);
    assert.equal(
      (await call('POST', 'platform/brands', { bearer: token[who], body: { sellerSlug: id.riverSlug, name: 'x', colours: COLOURS } }))
        .status,
      403,
      who,
    );
  }
});

test('cross-tenant: a seller, or the open tenant, reads zero brand rows', async () => {
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    for (const tenant of [id.bright.id, id.open]) {
      await appClient.query('BEGIN');
      await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
      const { rows } = await appClient.query('SELECT count(*)::int AS n FROM white_label_brand');
      await appClient.query('ROLLBACK');
      assert.equal(rows[0].n, 0);
    }
    // And a write from a seller's tenant is refused by the policy.
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.bright.id]);
    await assert.rejects(
      appClient.query(
        `INSERT INTO white_label_brand (tenant_id, branch_id, seller_tenant_id, name, colours, verify_token)
         VALUES ($1, $1, $1, 'x', '{}'::jsonb, 'x')`,
        [id.platform],
      ),
    );
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});

// ------------------------------------------------ the open store (S4-API-40)

const openTitles = (rows) => rows.map((c) => c.title).sort();

test('the Learn app catalogue: a white-label app lists its own seller, the Learn app everything', async () => {
  // courses.bright.example is live and lists its own courses only (the tests above moved it there).
  const scoped = await call('GET', 'open/courses?brand=courses.bright.example', { bearer: token.learner });
  assert.equal(scoped.status, 200, JSON.stringify(scoped.body));
  assert.deepEqual(openTitles(scoped.body), ['Bright Chemistry', 'Bright Physics']);
  // Searching in the branded app never reaches another seller.
  assert.deepEqual(openTitles((await call('GET', 'open/courses?brand=courses.bright.example&q=tamil', { bearer: token.learner })).body), []);
  // No brand, an unknown host, or a host that is not a brand: the whole catalogue.
  for (const query of ['', '?brand=nobody.example', '?brand=learn.bright.example']) {
    const all = await call('GET', `open/courses${query}`, { bearer: token.learner });
    assert.deepEqual(openTitles(all.body), ['Bright Chemistry', 'Bright Physics', 'Riverdale Tamil'], query);
  }
});

test('another seller\'s course is not in a white-label app, unless the learner already holds it', async () => {
  const river = await entryId('Riverdale Tamil');
  const bright = await entryId('Bright Physics');
  assert.equal((await call('GET', `open/courses/${river}?brand=courses.bright.example`, { bearer: token.learner })).status, 404);
  assert.equal((await call('GET', `open/courses/${bright}?brand=courses.bright.example`, { bearer: token.learner })).status, 200);
  assert.equal((await call('GET', `open/courses/${river}`, { bearer: token.learner })).status, 200);

  // Bought on the marketplace: the learner keeps it wherever they open it.
  const alias = await owner.query(
    'INSERT INTO network_buyer_alias (tenant_id, branch_id, user_id, seller_tenant_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [id.open, id.openBranch, id.learner, id.river.id],
  );
  await owner.query(
    `INSERT INTO network_purchase
       (tenant_id, branch_id, user_id, entry_id, alias_id, seller_tenant_id, seller_order_id, seller_payment_id,
        course_title, seller_name, price_paise, tax_paise, total_paise, status, paid_at, refund_days,
        refund_watch_limit_bp, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Riverdale Tamil', 'Riverdale High', 49900, 8982, 58882, 'paid', now(), 7, 2000, $9)`,
    [id.open, id.openBranch, id.learner, river, alias.rows[0].id, id.river.id, randomUUID(), randomUUID(), randomUUID()],
  );
  const held = await call('GET', `open/courses/${river}?brand=courses.bright.example`, { bearer: token.learner });
  assert.equal(held.status, 200, JSON.stringify(held.body));
  assert.equal(held.body.held, true);
});

test('shorts are the marketplace\'s: a brand of its own courses gets none, everyone else the feed', async () => {
  await owner.query(
    `UPDATE white_label_brand SET show_marketplace = false WHERE domain = 'courses.bright.example'`,
  );
  const scoped = await call('GET', 'market/shorts?brand=courses.bright.example');
  assert.equal(scoped.status, 200, JSON.stringify(scoped.body));
  assert.deepEqual(scoped.body, { items: [], nextCursor: null });
  const plain = await call('GET', 'market/shorts');
  assert.equal(plain.status, 200, JSON.stringify(plain.body));
  assert.ok(Array.isArray(plain.body.items));
  // A brand that shows the marketplace shows its shorts too.
  await owner.query(`UPDATE white_label_brand SET show_marketplace = true WHERE domain = 'courses.bright.example'`);
  const shown = await call('GET', 'market/shorts?brand=courses.bright.example');
  assert.deepEqual(shown.body, plain.body);
  await owner.query(`UPDATE white_label_brand SET show_marketplace = false WHERE domain = 'courses.bright.example'`);
});

test('the open catalogue still needs a sign-in, with a brand or without', async () => {
  assert.equal((await call('GET', 'open/courses?brand=courses.bright.example')).status, 401);
});

// ------------------------------- a customer with nothing on sale (S4-PLT-52)

test('the seller list offers schools with nothing on sale beside sellers, and says who has a brand', async () => {
  id.lotus = (await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('lotus-academy', 'Lotus Academy', 'school') RETURNING id")).rows[0].id;
  const r = await call('GET', 'platform/brands/sellers', { bearer: token.reader });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const by = new Map(r.body.items.map((c) => [c.tenantId, c]));
  assert.deepEqual(by.get(id.bright.id), { tenantId: id.bright.id, name: 'Bright Coaching', slug: id.brightSlug, onSale: true, hasBrand: true });
  const lotus = by.get(id.lotus);
  assert.equal(lotus.name, 'Lotus Academy');
  assert.equal(lotus.onSale, false);
  assert.equal(lotus.hasBrand, false);
  assert.match(lotus.slug, /^lotus-academy-[0-9a-f]{6}$/);
  // Neither the platform nor the open tenant is a customer.
  assert.ok(!by.has(id.platform) && !by.has(id.open));
  for (const who of ['ops', 'head']) {
    assert.equal((await call('GET', 'platform/brands/sellers', { bearer: token[who] })).status, 403, who);
  }
});

test('a school with nothing on sale gets a brand by tenant, and its proven site serves, empty', async () => {
  const post = (body) => call('POST', 'platform/brands', { bearer: token.lms, body });
  const good = { sellerTenantId: id.lotus, name: 'Lotus Learn', colours: COLOURS, domain: 'learn.lotus.example' };
  // Exactly one way to name the customer, and it must be one.
  assert.equal((await post({ name: 'x', colours: COLOURS })).status, 422);
  assert.equal((await post({ ...good, sellerSlug: id.riverSlug })).status, 422);
  assert.equal((await post({ ...good, sellerTenantId: 'not-a-uuid' })).status, 400);
  for (const stranger of [randomUUID(), id.open, id.platform]) {
    assert.equal((await post({ ...good, sellerTenantId: stranger })).status, 422, stranger);
  }

  const created = await post(good);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.seller.tenantId, id.lotus);
  assert.equal(created.body.seller.name, 'Lotus Academy');
  const [audit] = (await audits('white_label_brand.created')).filter((a) => a.entity_id === created.body.id);
  assert.equal(audit.after.sellerTenantId, id.lotus);
  assert.equal((await post({ ...good, domain: 'other.lotus.example' })).status, 409, 'one brand each');

  dns.set(created.body.verification.recordName, [created.body.verification.recordValue]);
  assert.equal((await call('POST', `platform/brands/${created.body.id}/verify`, { bearer: token.lms })).status, 200);
  const site = await call('GET', 'market/brand?host=learn.lotus.example');
  assert.equal(site.status, 200, JSON.stringify(site.body));
  assert.equal(site.body.name, 'Lotus Learn');
  assert.equal(site.body.sellerSlug, created.body.seller.slug);
  assert.deepEqual(titles((await call('GET', 'market/courses?brand=learn.lotus.example')).body), []);
  assert.equal(
    (await call('GET', 'platform/brands/sellers', { bearer: token.lms })).body.items.find((c) => c.tenantId === id.lotus).hasBrand,
    true,
  );

  // Once they sell, the catalogue gives them the address the brand already had.
  await entry({ id: id.lotus, name: 'Lotus Academy' }, 'Lotus Maths', 'school-subjects');
  assert.deepEqual(titles((await call('GET', 'market/courses?brand=learn.lotus.example')).body), ['Lotus Maths']);
  assert.equal((await call('GET', 'market/brand?host=learn.lotus.example')).body.sellerSlug, created.body.seller.slug);
});
