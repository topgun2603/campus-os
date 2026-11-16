import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * The creator studio, part one (S4-PUB-05): the teach page, the studio's
 * dashboard and profile, and KYC - through the same server code the route
 * handlers run, against a fake API, and the same views the pages draw.
 *
 * What must hold: every KYC state renders with its own words and the
 * platform's reason; the full PAN and account number are never drawn and
 * never pass through in an answer; a typo is refused on its field before the
 * API is asked; a refusal by the API or by Route reaches the page as its own
 * error; and a learner account gets the no-permission state.
 */
const studio = await import('../dist-test/studio/bff.js');
const kycMod = await import('../dist-test/studio/kyc.js');
const views = await import('../dist-test/studio/views.js');
const { TeachLanding } = await import('../dist-test/studio/teach.js');
const { KycStepper } = await import('../dist-test/studio/kyc-form.js');
const { ProfileEditor } = await import('../dist-test/studio/profile.js');
const { studioStrings } = await import('../dist-test/studio/strings.js');
const { signUpHref } = await import('../dist-test/auth/flows.js');

const s = studioStrings('en');
const html = (el) => renderToString(el);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fresh = () => `${b64({ alg: 'EdDSA' })}.${b64({ name: 'Meera Krishnan', exp: Math.floor(Date.now() / 1000) + 900 })}.sig`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method ?? 'GET', path, body, headers: init.headers ?? {} });
    const respond = routes[`${init.method ?? 'GET'} ${path}`];
    return respond ? respond(body, init) : json({ message: 'no route' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch }, calls };
}

const teacher = () => ({ access: fresh(), refresh: 'rt.1', who: { name: 'Meera', kind: 'teacher' } });

const profile = {
  id: 'p1',
  tenantId: 't1',
  tenantSlug: 'creator-0f3a9c21b7d4',
  displayName: 'Maths with Meera',
  legalName: 'Meera Krishnan',
  stateCode: '29',
  stateName: 'Karnataka',
  phone: '+919876543210',
  createdAt: '2026-10-20T10:00:00.000Z',
};

const apiKyc = (over = {}) => ({
  state: 'draft',
  canSell: false,
  revision: 0,
  legalName: null,
  panMasked: null,
  bankIfsc: null,
  bankAccountLast4: null,
  routeAccountId: 'acc_secret_internal',
  routeStatus: null,
  routeError: null,
  routeSetUp: false,
  reason: null,
  submittedAt: null,
  activatedAt: null,
  stateChangedAt: null,
  ...over,
});

const goodForm = {
  legalName: 'Meera Krishnan',
  pan: 'abcpk1234f',
  accountNumber: '5010 0123 4567 89',
  accountConfirm: '50100123456789',
  ifsc: 'hdfc0001234',
  email: 'meera@example.com',
  street: '12, 4th Cross, Jayanagar',
  city: 'Bengaluru',
  postalCode: '560041',
};

// ------------------------------------------------------------------- reads

test('the overview reads the profile and the KYC with the session, and passes on only what the studio draws', async () => {
  const { ctx, calls } = fakeApi({
    'GET /v1/creator/me': () => json(profile),
    'GET /v1/creator/kyc': () => json(apiKyc({ state: 'active', canSell: true, panMasked: 'XXXXXX234F', bankAccountLast4: '6789', bankIfsc: 'HDFC0001234' })),
  });
  const r = await studio.studioOverview(teacher(), ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.profile.displayName, 'Maths with Meera');
  assert.equal(r.body.kyc.state, 'active');
  assert.equal(r.body.kyc.panMasked, 'XXXXXX234F');
  assert.ok(!('routeAccountId' in r.body.kyc), 'the linked account id is not the page’s business');
  assert.ok(calls.every((c) => c.headers.authorization?.startsWith('Bearer ')));
});

test('a learner account is no-permission, and the API is not asked', async () => {
  const { ctx, calls } = fakeApi({});
  const r = await studio.studioOverview({ ...teacher(), who: { name: 'Priya', kind: 'learner' } }, ctx);
  assert.deepEqual([r.status, r.body.error], [403, 'forbidden']);
  assert.equal(calls.length, 0);
  // And when the cookie said teacher but the API says otherwise.
  const api = fakeApi({ 'GET /v1/creator/me': () => json({ message: 'no' }, 403) });
  const r2 = await studio.studioOverview(teacher(), api.ctx);
  assert.deepEqual([r2.status, r2.body.error], [403, 'forbidden']);
});

test('signed out, or the API down, the overview says so', async () => {
  const none = await studio.studioOverview({}, fakeApi({}).ctx);
  assert.deepEqual([none.status, none.body.error], [401, 'expired']);
  const down = await studio.studioOverview(teacher(), { baseUrl: 'http://api.test', fetch: async () => { throw new TypeError('fetch failed'); } });
  assert.deepEqual([down.status, down.body.error], [502, 'unreachable']);
});

test('a masked value that is not masked is dropped, whatever the API sends', () => {
  const k = kycMod.readKyc(apiKyc({ panMasked: 'ABCPK1234F', bankAccountLast4: '50100123456789' }));
  assert.equal(k.panMasked, null);
  assert.equal(k.bankAccountLast4, null);
  assert.equal(kycMod.readKyc({ state: 'approved' }), null);
});

// -------------------------------------------------------------- submission

test('KYC is submitted tidied - capitals, no spaces - and the answer is the masked KYC', async () => {
  const { ctx, calls } = fakeApi({
    'POST /v1/creator/kyc': () => json(apiKyc({ state: 'submitted', revision: 1, panMasked: 'XXXXXX234F', bankAccountLast4: '6789', bankIfsc: 'HDFC0001234', legalName: 'Meera Krishnan' })),
  });
  const r = await studio.submitKyc(goodForm, teacher(), ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(calls[0].body, {
    legalName: 'Meera Krishnan',
    pan: 'ABCPK1234F',
    accountNumber: '50100123456789',
    ifsc: 'HDFC0001234',
    email: 'meera@example.com',
    address: { street: '12, 4th Cross, Jayanagar', city: 'Bengaluru', postalCode: '560041' },
  });
  assert.equal(r.body.kyc.state, 'submitted');
  const answer = JSON.stringify(r.body);
  assert.ok(!answer.includes('ABCPK1234F') && !answer.includes('50100123456789'), 'nothing typed comes back');
});

test('validation: each problem on its own field, and the API is never asked', async () => {
  const { ctx, calls } = fakeApi({});
  const r = await studio.submitKyc(
    { ...goodForm, pan: 'ABCPK12345', accountConfirm: '50100123456788', ifsc: 'HDFC1001234', email: 'meera@', postalCode: '060041', legalName: ' ' },
    teacher(),
    ctx,
  );
  assert.deepEqual([r.status, r.body.error], [422, 'fields']);
  assert.deepEqual(r.body.fields, { legalName: 'required', pan: 'pan', accountConfirm: 'accountMatch', ifsc: 'ifsc', email: 'email', postalCode: 'postalCode' });
  assert.equal(calls.length, 0);
  assert.deepEqual(kycMod.checkKyc({ ...goodForm, accountNumber: '1234' }, ['accountNumber']), { accountNumber: 'account' });
  assert.deepEqual(kycMod.checkKyc(goodForm), {});
});

test('server refusals: a PAN the API rejects, a fixed PAN, a locked KYC', async () => {
  const pan = await studio.submitKyc(goodForm, teacher(), fakeApi({ 'POST /v1/creator/kyc': () => json({ message: 'not a PAN' }, 422) }).ctx);
  assert.deepEqual([pan.status, pan.body.error, pan.body.fields], [422, 'pan', { pan: 'pan' }]);
  const fixed = await studio.submitKyc(goodForm, teacher(), fakeApi({ 'POST /v1/creator/kyc': () => json({ code: 'creator_kyc_pan_fixed' }, 409) }).ctx);
  assert.deepEqual([fixed.status, fixed.body.error], [409, 'panFixed']);
  const locked = await studio.submitKyc(goodForm, teacher(), fakeApi({ 'POST /v1/creator/kyc': () => json({ code: 'creator_kyc_rejected' }, 409) }).ctx);
  assert.deepEqual([locked.status, locked.body.error], [409, 'locked']);
  const learner = await studio.submitKyc(goodForm, { ...teacher(), who: { name: 'P', kind: 'learner' } }, fakeApi({}).ctx);
  assert.deepEqual([learner.status, learner.body.error], [403, 'forbidden']);
});

test('Route refusing or not answering comes back with the KYC as it now stands', async () => {
  const after = apiKyc({ state: 'submitted', revision: 1, routeError: 'IFSC does not match the account', panMasked: 'XXXXXX234F' });
  const refused = fakeApi({ 'POST /v1/creator/kyc': () => json({ message: 'Route refused' }, 502), 'GET /v1/creator/kyc': () => json(after) });
  const r = await studio.submitKyc(goodForm, teacher(), refused.ctx);
  assert.deepEqual([r.status, r.body.error], [502, 'route']);
  assert.equal(r.body.kyc.routeError, 'IFSC does not match the account');
  const down = fakeApi({ 'POST /v1/creator/kyc': () => json({ message: 'no answer' }, 503), 'GET /v1/creator/kyc': () => json(after) });
  const d = await studio.submitKyc(goodForm, teacher(), down.ctx);
  assert.deepEqual([d.status, d.body.error], [503, 'routeDown']);
});

test('an expired session is refreshed once; a refused refresh ends it', async () => {
  const stale = { access: undefined, refresh: 'rt.old', who: { name: 'Meera', kind: 'teacher' } };
  const ok = fakeApi({
    'POST /v1/auth/refresh': () => json({ accessToken: fresh(), refreshToken: 'rt.new', expiresIn: 900 }),
    'GET /v1/creator/me': () => json(profile),
    'GET /v1/creator/kyc': () => json(apiKyc()),
  });
  const r = await studio.studioOverview({ ...stale }, ok.ctx);
  assert.equal(r.status, 200);
  assert.ok(r.cookies.some((c) => c.name === 'learn_rt' && c.value === 'rt.new'));
  const gone = await studio.studioOverview({ ...stale }, fakeApi({ 'POST /v1/auth/refresh': () => json({}, 401) }).ctx);
  assert.deepEqual([gone.status, gone.body.error], [401, 'expired']);
});

// ------------------------------------------------------------------ screens

const states = {
  draft: apiKyc(),
  submitted: apiKyc({ state: 'submitted', revision: 1, panMasked: 'XXXXXX234F', bankAccountLast4: '6789', bankIfsc: 'HDFC0001234', legalName: 'Meera Krishnan', submittedAt: '2026-10-27T10:00:00.000Z' }),
  needs_info: apiKyc({ state: 'needs_info', revision: 1, reason: 'The name on the bank account does not match the PAN.' }),
  rejected: apiKyc({ state: 'rejected', revision: 1, reason: 'The PAN belongs to a company, not a person.' }),
  active: apiKyc({ state: 'active', canSell: true, revision: 1, panMasked: 'XXXXXX234F', bankAccountLast4: '6789', bankIfsc: 'HDFC0001234', activatedAt: '2026-10-28T10:00:00.000Z' }),
  suspended: apiKyc({ state: 'suspended', revision: 1, reason: 'Chargebacks under review.' }),
};

test('each KYC state renders with its own words, and the platform’s reason when there is one', () => {
  const words = {
    draft: /Not started/,
    submitted: /Pending verification/,
    needs_info: /Information requested/,
    rejected: /Not approved/,
    active: /Active/,
    suspended: /Suspended/,
  };
  for (const [state, raw] of Object.entries(states)) {
    const kyc = kycMod.readKyc(raw);
    const out = html(createElement(views.KycStatusCard, { s, kyc }));
    assert.match(out, words[state], state);
    assert.match(out, new RegExp(`data-kyc="${state}"`));
    if (raw.reason) assert.ok(out.includes(raw.reason.replace(/'/g, '&#x27;')), `${state} shows the reason`);
  }
  const needs = html(createElement(views.KycStatusCard, { s, kyc: kycMod.readKyc(states.needs_info) }));
  assert.match(needs, /Note from our team/);
  assert.match(needs, /data-stage="details" data-status="blocked"/);
  const active = html(createElement(views.KycStatusCard, { s, kyc: kycMod.readKyc(states.active) }));
  assert.equal((active.match(/data-status="done"/g) ?? []).length, 4);
});

test('what is on file is masked: never the full PAN or account number', () => {
  const out = html(createElement(views.OnFile, { s, kyc: kycMod.readKyc(states.active) }));
  assert.match(out, /XXXXXX234F/);
  assert.match(out, /•••• •••• 6789/);
  assert.doesNotMatch(out, /ABCPK1234F|50100123456789/);
});

test('the dashboard: you can author now, you can sell once KYC is active', () => {
  const draft = html(createElement(views.DashboardView, { s, profile: kycMod.readProfile(profile), kyc: kycMod.readKyc(states.draft) }));
  assert.match(draft, /Hello, Maths with Meera/);
  assert.match(draft, /You can author now/);
  assert.match(draft, /You can sell once KYC is active/);
  assert.match(draft, /Verify PAN and bank/);
  assert.match(draft, /No courses yet/);
  assert.match(draft, /No sales yet/);
  assert.match(draft, /1 of 3 done/);
  const active = html(createElement(views.DashboardView, { s, profile: kycMod.readProfile(profile), kyc: kycMod.readKyc(states.active) }));
  assert.match(active, /You can sell/);
  assert.match(active, /2 of 3 done/);
});

test('the profile shows the display and legal names and masks the phone', () => {
  const out = html(createElement(ProfileEditor, { s, initial: kycMod.readProfile(profile) }));
  assert.match(out, /Maths with Meera/);
  assert.match(out, /Meera Krishnan/);
  assert.match(out, /Karnataka/);
  assert.doesNotMatch(out, /9876543210/);
  assert.match(out, /3210/);
  assert.match(out, /Edit profile/);
  assert.match(out, /No introduction yet/);
  assert.match(out, /Upload a photo/);
});

test('a profile with a bio, subjects and a photo draws them; the photo goes through this site', () => {
  const read = kycMod.readProfile({ ...profile, bio: 'Twelve years of CBSE maths.', subjects: ['Algebra', 'Geometry', 7], photoUpdatedAt: '2026-10-28T10:00:00.000Z' });
  assert.deepEqual(read.subjects, ['Algebra', 'Geometry']);
  const out = html(createElement(ProfileEditor, { s, initial: read }));
  assert.match(out, /Twelve years of CBSE maths/);
  assert.match(out, /Algebra/);
  assert.match(out, /Change photo/);
  assert.match(out, /\/api\/studio\/photo\?v=2026-10-28/);
});

test('the profile form is checked before a round trip', () => {
  assert.deepEqual(kycMod.checkProfile({ displayName: 'A', bio: '', subjects: [] }), {});
  assert.equal(kycMod.checkProfile({ displayName: '  ', bio: '', subjects: [] }).displayName, 'required');
  assert.equal(kycMod.checkProfile({ displayName: 'A', bio: 'x'.repeat(601), subjects: [] }).bio, 'long');
  assert.equal(kycMod.checkProfile({ displayName: 'A', bio: '', subjects: Array.from({ length: 9 }, (_, i) => 's' + i) }).subjects, 'many');
  assert.equal(kycMod.checkProfile({ displayName: 'A', bio: '', subjects: ['y'.repeat(41)] }).subjects, 'long');
});

test('the five screen states: loading, empty, offline, error, no-permission', () => {
  assert.match(html(createElement(views.StudioSkeleton, { s, page: 'dashboard' })), /data-state="loading"/);
  assert.match(html(createElement(views.DashboardView, { s, profile: kycMod.readProfile(profile), kyc: kycMod.readKyc(states.draft) })), /data-state="empty"/);
  assert.match(html(createElement(views.StudioState, { s, kind: 'offline' })), /data-state="offline"/);
  const error = html(createElement(views.StudioState, { s, kind: 'error', onRetry: () => {} }));
  assert.match(error, /data-state="error"/);
  assert.match(error, /Try again/);
  const learner = html(createElement(views.StudioState, { s, kind: 'learner' }));
  assert.match(learner, /data-state="noPermission"/);
  assert.match(learner, /Sign in to your studio/);
});

test('the shell marks the current page, and every page is open', () => {
  const out = html(createElement(views.StudioShell, { s, page: 'kyc', name: 'Meera', children: 'x' }));
  assert.match(out, /href="\/studio\/kyc" aria-current="page"/);
  // Sales was the last page marked "soon" (S4-PUB-07).
  assert.match(out, /href="\/studio\/sales"/);
  assert.doesNotMatch(out, /Soon/);
  assert.match(out, /Meera’s studio/);
});

test('the KYC form opens on identity, step 1 of 4, empty but for the legal name', () => {
  const out = html(createElement(KycStepper, { s, legalName: 'Meera Krishnan', onDone: () => {} }));
  assert.match(out, /Step 1 of 4/);
  assert.match(out, /value="Meera Krishnan"/);
  assert.match(out, /name="pan" value=""/);
});

test('the teach page: sign up to teach, or open the studio when already a teacher', () => {
  const out = html(createElement(TeachLanding, { s, who: null }));
  assert.match(out, /Your teaching, in every home that needs it/);
  assert.match(out, /href="\/sign-up\?as=teacher&amp;next=%2Fstudio"/);
  assert.match(out, /href="\/sign-in\?as=teacher&amp;next=%2Fstudio"/);
  assert.match(out, /encrypted on our own servers/);
  assert.doesNotMatch(out, /never the full numbers/);
  const signedIn = html(createElement(TeachLanding, { s, who: { name: 'Meera', kind: 'teacher' } }));
  assert.match(signedIn, /href="\/studio"/);
  assert.doesNotMatch(signedIn, /sign-up\?as=teacher/);
});

test('sign-up from sign-in keeps that the visitor came to teach', () => {
  assert.equal(signUpHref('/', 'learner'), '/sign-up');
  assert.equal(signUpHref('/studio', 'teacher'), '/sign-up?as=teacher&next=%2Fstudio');
});

// ------------------------------------------------- connect saved details

const notConfigured = (over = {}) => apiKyc({ state: 'submitted', revision: 1, panMasked: 'XXXXXX234F', routeError: 'Route is not configured on this deployment', ...over });

test('connecting sends no body, uses the session, and answers with the masked KYC', async () => {
  const { ctx, calls } = fakeApi({
    'POST /v1/creator/kyc/connect': () => json(apiKyc({ state: 'submitted', revision: 1, routeSetUp: true, panMasked: 'XXXXXX234F' })),
  });
  const r = await studio.connectKyc(teacher(), ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kyc.routeSetUp, true);
  assert.ok(!('routeAccountId' in r.body.kyc));
  assert.equal(calls[0].body, undefined);
  assert.ok(calls[0].headers.authorization?.startsWith('Bearer '));
  const learner = await studio.connectKyc({ ...teacher(), who: { name: 'P', kind: 'learner' } }, fakeApi({}).ctx);
  assert.deepEqual([learner.status, learner.body.error], [403, 'forbidden']);
  const out = await studio.connectKyc({}, fakeApi({}).ctx);
  assert.deepEqual([out.status, out.body.error], [401, 'expired']);
});

test('connecting passes the API’s 409 codes, and Route refusing or not answering, through', async () => {
  const run = (routes) => studio.connectKyc(teacher(), fakeApi(routes).ctx);
  const notKept = await run({ 'POST /v1/creator/kyc/connect': () => json({ code: 'creator_kyc_details_not_kept' }, 409) });
  assert.deepEqual([notKept.status, notKept.body.error], [409, 'detailsNotKept']);
  const none = await run({ 'POST /v1/creator/kyc/connect': () => json({ code: 'creator_kyc_not_submitted' }, 409) });
  assert.deepEqual([none.status, none.body.error], [409, 'notSubmitted']);
  const other = await run({ 'POST /v1/creator/kyc/connect': () => json({ code: 'creator_kyc_rejected' }, 409) });
  assert.deepEqual([other.status, other.body.error], [409, 'locked']);
  const after = apiKyc({ state: 'submitted', routeError: 'IFSC does not match the account' });
  const refused = await run({ 'POST /v1/creator/kyc/connect': () => json({ message: 'refused' }, 502), 'GET /v1/creator/kyc': () => json(after) });
  assert.deepEqual([refused.status, refused.body.error], [502, 'route']);
  assert.equal(refused.body.kyc.routeError, 'IFSC does not match the account');
  const down = await run({ 'POST /v1/creator/kyc/connect': () => json({ message: 'no answer' }, 503), 'GET /v1/creator/kyc': () => json(after) });
  assert.deepEqual([down.status, down.body.error], [503, 'routeDown']);
});

test('payouts view: not configured is calm, a refusal keeps the form, other states say nothing', () => {
  const k = (o) => kycMod.readKyc(apiKyc(o));
  const nc = k({ state: 'submitted', routeError: 'Route is not configured on this deployment' });
  assert.equal(kycMod.payoutsView(nc), 'notConfigured');
  assert.equal(kycMod.payoutsView(k({ state: 'submitted', routeError: 'IFSC does not match the account' })), 'refused');
  assert.equal(kycMod.payoutsView(k({ state: 'submitted', routeError: null })), null);
  assert.equal(kycMod.payoutsView(k({ state: 'submitted', routeSetUp: true, routeError: 'Route is not configured' })), null);
  assert.equal(kycMod.payoutsView(k({ state: 'draft', routeError: 'Route is not configured on this deployment' })), null);
  // The form: shut while nothing needs typing, open on "send again", open on a refusal.
  const off = { changing: false, resubmit: false };
  assert.equal(kycMod.kycFormOpen(nc, off), false);
  assert.equal(kycMod.kycFormOpen(nc, { ...off, resubmit: true }), true);
  assert.equal(kycMod.kycFormOpen(k({ state: 'submitted', routeError: 'Bad IFSC' }), off), true);
  assert.equal(kycMod.kycFormOpen(k({ state: 'submitted' }), off), false);
  assert.equal(kycMod.kycFormOpen(k({ state: 'draft' }), off), true);
  assert.equal(kycMod.kycFormOpen(k({ state: 'active' }), off), false);
  assert.equal(kycMod.kycFormOpen(k({ state: 'active' }), { ...off, changing: true }), true);
  assert.equal(kycMod.kycFormOpen(k({ state: 'rejected' }), off), false);
});

test('the not-configured status card shows no raw error; a refusal still does; Hindi is there', () => {
  const card = (kyc, str = s) => html(createElement(views.KycStatusCard, { s: str, kyc: kycMod.readKyc(kyc) }));
  const nc = card(notConfigured());
  assert.ok(!nc.includes('data-route-error') && !nc.includes('Route is not configured'));
  const refused = card(notConfigured({ routeError: 'IFSC does not match the account' }));
  assert.ok(refused.includes('data-route-error') && refused.includes('IFSC does not match the account'));
  const hi = studioStrings('hi');
  assert.notEqual(hi.payoutsNotConfigured, s.payoutsNotConfigured);
  assert.notEqual(hi.payoutsConnect, s.payoutsConnect);
  assert.notEqual(hi.err.detailsNotKept, s.err.detailsNotKept);
  assert.equal(hi.err.route, s.err.route);
});

test('the studio’s payout words are in Tamil too, and the rest falls back to English', () => {
  const ta = studioStrings('ta');
  assert.equal(ta.payoutsConnect, 'பணப் பரிமாற்றங்களை இணை');
  assert.notEqual(ta.payoutsNotConfigured, s.payoutsNotConfigured);
  assert.notEqual(ta.err.detailsNotKept, s.err.detailsNotKept);
  assert.equal(ta.err.route, s.err.route);
  assert.equal(ta.loading, s.loading);
  assert.match(ta.payoutsNotConfigured, /பணப் பரிமாற்றங்கள் இன்னும் இணைக்கப்படவில்லை/);
});
