/**
 * Demo logins for local testing (S4-API-24).
 *
 * DEV_FIXED_OTP_CODE (six digits) and DEV_FIXED_OTP_PHONES (comma separated
 * E.164) make the generated OTP a known value for the listed numbers only.
 * Everything downstream - hashing, rate limits, attempts, expiry, audit - is
 * untouched, because only the value of the code changes.
 *
 * A predictable login code in a real deployment is an account takeover, so the
 * API refuses to boot with these set when anything says "production".
 */
export interface DevFixedOtp {
  readonly code: string;
  readonly phones: ReadonlySet<string>;
}

const E164 = /^\+[1-9]\d{7,14}$/;
const PRODUCTION = /^(prod|production|live)$/i;

/** Every variable a deployment might use to say which environment it is. */
const ENV_NAME_VARS = ['NODE_ENV', 'APP_ENV', 'DEPLOY_ENV', 'DEPLOYMENT_ENV', 'ENVIRONMENT'] as const;

export function readDevFixedOtp(env: NodeJS.ProcessEnv = process.env): DevFixedOtp | null {
  const code = env['DEV_FIXED_OTP_CODE']?.trim();
  const rawPhones = env['DEV_FIXED_OTP_PHONES']?.trim();
  if (!code && !rawPhones) return null;

  const prodVar = ENV_NAME_VARS.find((name) => PRODUCTION.test(env[name]?.trim() ?? ''));
  if (prodVar) {
    throw new Error(
      `Refusing to start: DEV_FIXED_OTP_CODE / DEV_FIXED_OTP_PHONES are set while ${prodVar} indicates production. ` +
        'A fixed login code is for local testing only. Unset both.',
    );
  }
  if (!code || !/^\d{6}$/.test(code)) {
    throw new Error('Refusing to start: DEV_FIXED_OTP_CODE must be exactly 6 digits.');
  }
  const phones = (rawPhones ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (phones.length === 0 || phones.some((p) => !E164.test(p))) {
    throw new Error('Refusing to start: DEV_FIXED_OTP_PHONES must be a comma-separated list of E.164 numbers.');
  }
  return { code, phones: new Set(phones) };
}

/** The fixed code for this phone, or undefined (the normal case). */
export function fixedOtpFor(phone: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const cfg = readDevFixedOtp(env);
  return cfg?.phones.has(phone) ? cfg.code : undefined;
}

/** True when this phone has a fixed code, so log lines can omit it. */
export function isFixedOtpPhone(phone: string, env: NodeJS.ProcessEnv = process.env): boolean {
  return fixedOtpFor(phone, env) !== undefined;
}
