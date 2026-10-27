import { BadRequestException } from '@nestjs/common';

/**
 * Where a phone is in one table's change feed.
 *
 * `xid`, `seq` and `id` are the position of the last change it was sent: the
 * writing transaction, the change sequence, and the row id that breaks ties
 * when one change fans out into several rows (a child moving into reach
 * brings all their marks, at the position of the move). See 0041 for why the
 * transaction id leads.
 *
 * `baseline` is the watermark when this table was last started over. Moves
 * recorded before it are already reflected in the rows a fresh sync lists, so
 * they are not replayed.
 *
 * `fingerprint` is what the caller's reach looked like when the feed was
 * started. A cursor whose fingerprint no longer matches starts the table over.
 *
 * Opaque and unsigned on purpose. Nothing in it widens what a caller is sent -
 * every page is narrowed by the caller's live reach, whatever the cursor
 * says - so forging one can only cost the forger their own rows.
 */
export interface SyncCursor {
  readonly xid: string;
  readonly seq: string;
  readonly id: string;
  readonly baseline: string;
  readonly fingerprint: string;
}

const ZERO_ID = '00000000-0000-0000-0000-000000000000';
const DIGITS = /^\d{1,20}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX = /^[0-9a-f]{64}$/;

/** The start of a feed, under this reach, with moves before `baseline` settled. */
export const startOfFeed = (baseline: string, fingerprint: string): SyncCursor => ({
  xid: '0',
  seq: '0',
  id: ZERO_ID,
  baseline,
  fingerprint,
});

export function encodeCursor(cursor: SyncCursor): string {
  const body = {
    v: 1,
    x: cursor.xid,
    s: cursor.seq,
    i: cursor.id,
    b: cursor.baseline,
    f: cursor.fingerprint,
  };
  return Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
}

/**
 * A cursor this feed issued, or a 400.
 *
 * Every part is checked for shape, because every part becomes a query
 * parameter cast to xid8, bigint or uuid, and a bad cast is a 500 for what is
 * a malformed request.
 */
export function decodeCursor(raw: string): SyncCursor {
  const refuse = () => new BadRequestException('since is not a cursor this feed issued.');
  let body: unknown;
  try {
    body = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw refuse();
  }
  if (!body || typeof body !== 'object') throw refuse();
  const { v, x, s, i, b, f } = body as Record<string, unknown>;
  if (v !== 1) throw refuse();
  if (typeof x !== 'string' || !DIGITS.test(x)) throw refuse();
  if (typeof s !== 'string' || !DIGITS.test(s)) throw refuse();
  if (typeof b !== 'string' || !DIGITS.test(b)) throw refuse();
  if (typeof i !== 'string' || !UUID.test(i)) throw refuse();
  if (typeof f !== 'string' || !HEX.test(f)) throw refuse();
  return { xid: x, seq: s, id: i, baseline: b, fingerprint: f };
}

/**
 * Where a phone is in the chat-messages feed (S3-MOB-13): chat's own catch-up
 * cursor (chat/change-cursor.ts, 0059), carried unopened, and the reach
 * fingerprint it was issued under. Chat keeps two positions - the write order
 * and the clock that releases quiet-hours holds - and the sync feed reuses
 * them rather than inventing a third.
 */
export interface WrappedCursor {
  readonly fingerprint: string;
  readonly inner: string;
}

export function encodeWrappedCursor(cursor: WrappedCursor): string {
  const body = { v: 1, f: cursor.fingerprint, c: cursor.inner };
  return Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
}

/** A wrapped cursor's shape, or a 400. The inner cursor is checked by its own decoder. */
export function decodeWrappedCursor(raw: string): WrappedCursor {
  const refuse = () => new BadRequestException('since is not a cursor this feed issued.');
  let body: unknown;
  try {
    body = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw refuse();
  }
  if (!body || typeof body !== 'object') throw refuse();
  const { v, f, c } = body as Record<string, unknown>;
  if (v !== 1) throw refuse();
  if (typeof f !== 'string' || !HEX.test(f)) throw refuse();
  if (typeof c !== 'string' || c.length === 0 || c.length > 400) throw refuse();
  return { fingerprint: f, inner: c };
}
