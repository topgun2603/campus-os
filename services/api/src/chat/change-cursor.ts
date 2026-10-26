import { BadRequestException } from '@nestjs/common';

/**
 * Where a handset is in chat's change order (0059).
 *
 * Two positions, because two different things make a message newly visible:
 *
 *   `x`, `s`   a write - a message sent, withdrawn - at (change_xid,
 *              change_seq). Pages up to the oldest transaction still running,
 *              so nothing can land behind it.
 *   `r`, `ri`  the passage of time - a message held for quiet hours reaching
 *              its morning - at (deliver_after, id). Nothing is written when a
 *              hold ends (quiet-hours.ts: the hold is applied when read), so
 *              the write order cannot see it; the clock can.
 *
 * `r` is the database's own text for a timestamptz, kept as text so its
 * microseconds survive the round trip through JavaScript's milliseconds.
 *
 * Opaque and unsigned on purpose, as S3-MOB-03's cursor is: every page is
 * narrowed by the caller's seats and what each one reads, whatever the cursor
 * says, so a forged one can cost the forger only their own messages.
 */
export interface ChangeCursor {
  readonly x: string;
  readonly s: string;
  readonly r: string;
  readonly ri: string;
}

const DIGITS = /^\d{1,20}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// What Postgres prints for a timestamptz: date, time, optional fraction, offset.
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:\d{2})?|Z)$/;

export function encodeCursor(cursor: ChangeCursor): string {
  return Buffer.from(JSON.stringify({ v: 1, ...cursor }), 'utf8').toString('base64url');
}

/**
 * A cursor this endpoint issued, or a 400 - checked part by part, because each
 * part becomes a parameter cast to xid8, bigint, timestamptz or uuid, and a bad
 * cast is a 500 for what is a malformed request.
 */
export function decodeCursor(raw: string): ChangeCursor {
  const refuse = () => new BadRequestException('since is not a cursor this endpoint issued.');
  let body: unknown;
  try {
    body = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw refuse();
  }
  if (!body || typeof body !== 'object') throw refuse();
  const { v, x, s, r, ri } = body as Record<string, unknown>;
  if (v !== 1) throw refuse();
  if (typeof x !== 'string' || !DIGITS.test(x)) throw refuse();
  if (typeof s !== 'string' || !DIGITS.test(s)) throw refuse();
  if (typeof r !== 'string' || !TIMESTAMP.test(r)) throw refuse();
  if (typeof ri !== 'string' || !UUID.test(ri)) throw refuse();
  return { x, s, r, ri };
}

/** Past every id: "everything released up to r", with nothing at r itself sent twice. */
export const LAST_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
