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
