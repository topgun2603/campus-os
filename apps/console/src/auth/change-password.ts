import { authedFetch } from './session.js';

/**
 * Change my password (S4-WEB-65): `POST /v1/me/password`. `current` is left out
 * when the login has never had a password. Other devices are signed out by the
 * API; this one stays.
 */
export class PasswordError extends Error {
  constructor(
    readonly status: number,
    readonly code: string = '',
  ) {
    super(code || `The password API returned ${status}`);
    this.name = 'PasswordError';
  }
}

export type ChangePassword = (body: { current?: string; next: string }) => Promise<void>;

export const changeMyPassword: ChangePassword = async (body) => {
  let response: Response;
  try {
    response = await authedFetch('/v1/me/password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new PasswordError(0);
  }
  if (response.ok) return;
  const parsed = (await response.json().catch(() => ({}))) as { code?: unknown; message?: unknown };
  const code = typeof parsed.code === 'string' ? parsed.code : typeof parsed.message === 'string' ? parsed.message : '';
  throw new PasswordError(response.status, code);
};
