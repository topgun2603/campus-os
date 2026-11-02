import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * The platform's integrations report (S4-PLT-16): what each service is, read
 * from configuration, and never a secret - the whole point of putting it on a
 * screen many people can open.
 */
const { integrations } = await import('../dist/platform/system.js');

const SECRETS = {
  RAZORPAY_KEY_ID: 'rzp_test_AbCdEf123456',
  RAZORPAY_KEY_SECRET: 'super-secret-razorpay',
  RAZORPAY_WEBHOOK_SECRET: 'whsec-zzz',
  WHATSAPP_PROVIDER: 'http',
  WHATSAPP_API_TOKEN: 'EAAG-whatsapp-token',
  WHATSAPP_PHONE_NUMBER_ID: '1234567890',
  MUX_TOKEN_ID: 'mux-id-1',
  MUX_TOKEN_SECRET: 'mux-secret-1',
  AI_SERVICE_URL: 'http://ai:8000',
  AI_SERVICE_TOKEN: 'ai-token-1',
  FIREBASE_PROJECT_ID: 'campus-os-64417',
  SMS_PROVIDER: 'aws',
  AWS_REGION: 'ap-south-1',
  UPLOADS_BUCKET: 'campus-uploads',
};

test('every service reads as connected when its keys are set, and no secret is ever in the answer', () => {
  const said = integrations(SECRETS);
  const text = JSON.stringify(said);
  for (const secret of ['super-secret-razorpay', 'whsec-zzz', 'EAAG-whatsapp-token', 'mux-secret-1', 'ai-token-1', 'rzp_test_AbCdEf123456']) {
    assert.ok(!text.includes(secret), `leaked ${secret}`);
  }
  const by = Object.fromEntries(said.map((i) => [i.key, i]));
  assert.equal(by.razorpay.state, 'connected');
  assert.match(by.razorpay.detail, /^Test keys/);
  assert.equal(by.whatsapp.state, 'connected');
  assert.equal(by.sms.state, 'connected');
  assert.match(by.firebase.detail, /campus-os-64417/, 'the Firebase project id is public, and shown');
  assert.equal(by.email.state, 'not_set');
});

test('nothing set: payments not set, messages to the log only, storage on disk', () => {
  const by = Object.fromEntries(integrations({}).map((i) => [i.key, i]));
  assert.equal(by.razorpay.state, 'not_set');
  assert.equal(by.sms.state, 'log_only');
  assert.equal(by.whatsapp.state, 'log_only');
  assert.equal(by.storage.state, 'log_only');
  assert.equal(by.claude.state, 'not_set');
});

test('a live Razorpay key says live, and a missing webhook secret is called out', () => {
  const r = integrations({ RAZORPAY_KEY_ID: 'rzp_live_X', RAZORPAY_KEY_SECRET: 'y' }).find((i) => i.key === 'razorpay');
  assert.match(r.detail, /^Live keys are set; the webhook secret is missing/);
});

/*
 * S4-PLT-23: which key is in use, masked; when it was rotated; a harmless
 * test call; and a pause that stops WhatsApp and SMS leaving the building.
 */
const { masked } = await import('../dist/platform/system.js');
const { testConnection } = await import('../dist/platform/integrations.js');
const { setPaused } = await import('../dist/common/integration-pauses.js');
const { PausableWhatsAppSender } = await import('../dist/notifications/senders.js');
const { PausableSender } = await import('../dist/sms/sender.js');

test('identity: the public half masked to its last four, never the whole key', () => {
  assert.equal(masked('rzp_live_AbCdEf123456'), 'rzp_live_…3456');
  assert.equal(masked('1234567890'), '…7890');
  assert.equal(masked('short'), null, 'too short to mask is not shown');
  const by = Object.fromEntries(integrations({ ...SECRETS, RAZORPAY_ROTATED_AT: '2026-10-01', MUX_ROTATED_AT: 'not a date' }).map((i) => [i.key, i]));
  assert.equal(by.razorpay.identity, 'rzp_test_…3456');
  assert.equal(by.razorpay.rotatedAt, '2026-10-01T00:00:00.000Z');
  assert.equal(by.video.rotatedAt, null, 'a bad date is no date');
  assert.equal(by.claude.identity, 'ai:8000');
  assert.equal(by.razorpay.testable, true);
  assert.equal(by.sms.testable, false, 'a test would be a real text');
  assert.deepEqual(Object.values(by).filter((i) => i.pausable).map((i) => i.key).sort(), ['sms', 'whatsapp']);
  assert.equal(Object.fromEntries(integrations({}).map((i) => [i.key, i])).razorpay.testable, false, 'nothing set, nothing to test');
});

test('a test: the keys sent as the provider wants, and each answer said in words', async () => {
  const seen = [];
  const answer = (status) => async (url, init) => (seen.push({ url, auth: init.headers.authorization }), new Response('{}', { status }));
  const ok = await testConnection('razorpay', SECRETS, answer(200));
  assert.equal(ok.ok, true);
  assert.match(ok.detail, /Razorpay accepted the keys/);
  assert.equal(seen[0].url, 'https://api.razorpay.com/v1/payments?count=1');
  assert.equal(seen[0].auth, `Basic ${Buffer.from('rzp_test_AbCdEf123456:super-secret-razorpay').toString('base64')}`);

  const refused = await testConnection('video', SECRETS, answer(401));
  assert.equal(refused.ok, false);
  assert.match(refused.detail, /Mux refused the keys \(401\)/);
  assert.ok(!refused.detail.includes('mux-secret-1'));

  const down = await testConnection('claude', SECRETS, async () => {
    throw new Error('connect ECONNREFUSED');
  });
  assert.equal(down.ok, false);
  assert.match(down.detail, /did not answer: connect ECONNREFUSED/);
  assert.equal((await testConnection('whatsapp', { ...SECRETS, WHATSAPP_API_BASE: 'https://graph.example/v19.0/' }, answer(500))).detail, 'The WhatsApp provider answered 500.');
  assert.equal((await testConnection('email', SECRETS, answer(200))).ok, false, 'no test for what has none');
});

test('paused: WhatsApp and SMS log instead of sending, and resume sends again', async () => {
  const sent = [];
  const whatsapp = new PausableWhatsAppSender({ provider: 'whatsapp-http', send: async (m) => (sent.push(m.to), { ref: 'wamid.1' }) });
  const sms = new PausableSender({ provider: 'aws', send: async (m) => (sent.push(m.to), { ref: 'sms-1', provider: 'aws' }) });
  const wa = { to: '+919800000001', templateName: 'fee_due', language: 'en', variables: [], dltTemplateId: null, idempotencyKey: 'k' };
  const text = { to: '+919800000002', body: 'hi', header: 'SCHOOL', entityId: 'e', templateId: 't' };
  try {
    setPaused(['whatsapp', 'sms']);
    assert.deepEqual(await whatsapp.send(wa), { ref: null });
    assert.equal(whatsapp.provider, 'paused');
    assert.deepEqual(await sms.send(text), { ref: null, provider: 'paused' });
    assert.deepEqual(sent, [], 'nothing left');

    setPaused([]);
    assert.deepEqual(await whatsapp.send(wa), { ref: 'wamid.1' });
    assert.equal(whatsapp.provider, 'whatsapp-http');
    assert.equal((await sms.send(text)).provider, 'aws');
    assert.deepEqual(sent, ['+919800000001', '+919800000002']);
  } finally {
    setPaused([]);
  }
});
