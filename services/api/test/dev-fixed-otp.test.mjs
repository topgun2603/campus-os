import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * S4-API-24: demo logins with a predefined OTP, for local testing only.
 * Pure and process level - no database. The rate limit, attempt and expiry
 * paths are untouched because only the generated value changes.
 */
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const { generateOtpCode } = await import('../dist/auth/otp.js');
const { readDevFixedOtp } = await import('../dist/auth/dev-fixed-otp.js');

const LISTED = '+919000000001';
const UNLISTED = '+919000000009';

function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) saved[k] = process.env[k];
  Object.assign(process.env, vars);
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const ON = {
  NODE_ENV: 'test',
  DEV_FIXED_OTP_CODE: '123456',
  DEV_FIXED_OTP_PHONES: `${LISTED}, +919000000002`,
};

test('a listed phone gets the fixed code every time', () => {
  withEnv(ON, () => {
    for (let i = 0; i < 20; i += 1) assert.equal(generateOtpCode(LISTED), '123456');
    assert.equal(generateOtpCode('+919000000002'), '123456');
  });
});

test('an unlisted phone, or no phone, still gets a random six digit code', () => {
  withEnv(ON, () => {
    const seen = new Set();
    for (let i = 0; i < 30; i += 1) {
      const code = generateOtpCode(UNLISTED);
      assert.match(code, /^\d{6}$/);
      seen.add(code);
    }
    assert.ok(seen.size > 1, 'unlisted codes must vary');
    assert.match(generateOtpCode(), /^\d{6}$/);
  });
});

test('unset, the feature is off for everyone', () => {
  withEnv({ DEV_FIXED_OTP_CODE: '', DEV_FIXED_OTP_PHONES: '' }, () => {
    assert.equal(readDevFixedOtp(), null);
  });
});

test('a malformed code or phone list is refused', () => {
  assert.throws(() => readDevFixedOtp({ DEV_FIXED_OTP_CODE: '12345', DEV_FIXED_OTP_PHONES: LISTED }), /6 digits/);
  assert.throws(() => readDevFixedOtp({ DEV_FIXED_OTP_CODE: '123456', DEV_FIXED_OTP_PHONES: '9000000001' }), /E\.164/);
  assert.throws(() => readDevFixedOtp({ DEV_FIXED_OTP_CODE: '123456' }), /E\.164/);
});

test('production is refused by NODE_ENV and by any environment name variable', () => {
  for (const name of ['NODE_ENV', 'APP_ENV', 'DEPLOY_ENV', 'DEPLOYMENT_ENV', 'ENVIRONMENT']) {
    assert.throws(
      () =>
        readDevFixedOtp({
          DEV_FIXED_OTP_CODE: '123456',
          DEV_FIXED_OTP_PHONES: LISTED,
          [name]: 'Production',
        }),
      /indicates production/,
      name,
    );
  }
});

test('the API process refuses to boot in production and never prints the code', () => {
  const run = spawnSync(process.execPath, [join(dist, 'main.js')], {
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://x:y@127.0.0.1:1/none',
      DEV_FIXED_OTP_CODE: '654321',
      DEV_FIXED_OTP_PHONES: LISTED,
    },
    encoding: 'utf8',
    timeout: 30000,
  });
  const out = `${run.stdout}${run.stderr}`;
  assert.equal(run.status, 1, out);
  assert.match(out, /Refusing to start: DEV_FIXED_OTP/);
  assert.ok(!out.includes('654321'), 'the fixed code must never be logged');
});
