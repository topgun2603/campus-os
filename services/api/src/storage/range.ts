/**
 * Byte ranges, as HTTP asks for them and as a store serves them.
 *
 * Two shapes, because they are two different facts. A RangeRequest is what the
 * client said - "from 500", "the last 200" - and cannot be turned into offsets
 * until somebody knows how long the object is. A ByteRange is offsets, both
 * ends inclusive as Content-Range writes them.
 *
 * The store is the one that knows the length, so the store resolves: the disk
 * driver from a stat, S3 from its own handling of the Range header it is
 * passed. Resolving in the controller instead would mean asking S3 for the
 * length on every request of a video before asking it for the bytes.
 */

/** What the client asked for: `bytes=start-end`, `bytes=start-`, or `bytes=-suffix`. */
export type RangeRequest = { start: number; end?: number } | { suffix: number };

/** Offsets into the object, both ends inclusive. */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * The Range header, read. Null for anything this does not serve.
 *
 * One range of bytes, in either of its forms. A multipart range, another unit,
 * or nonsense is null, and the reply is 200 with everything: a correct answer
 * to a range we decline to honour, where a 416 would stop playback.
 */
export function parseRange(header: string | undefined): RangeRequest | null {
  if (!header) return null;

  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  // `bytes=-500`: the last 500 bytes. A player asking for the trailing
  // metadata of an MP4 before it will play anything sends exactly this.
  if (!rawStart) return { suffix: Number(rawEnd) };
  return rawEnd ? { start: Number(rawStart), end: Number(rawEnd) } : { start: Number(rawStart) };
}

/**
 * A request against an object of `size` bytes: the offsets to serve, or
 * 'unsatisfiable' when there are none to serve.
 */
export function resolveRange(request: RangeRequest, size: number): ByteRange | 'unsatisfiable' {
  let start: number;
  let end: number;
  if ('suffix' in request) {
    if (request.suffix <= 0) return 'unsatisfiable';
    start = Math.max(0, size - request.suffix);
    end = size - 1;
  } else {
    start = request.start;
    end = request.end ?? size - 1;
  }

  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end: Math.min(end, size - 1) };
}

/**
 * Whether a request is unsatisfiable whatever the object's length.
 *
 * `bytes=500-400` and `bytes=-0`. Worth knowing on its own because S3 does not
 * agree with us about the first: it ignores a backwards range and sends the
 * whole object, and the S3 driver must answer what the disk driver answers.
 */
export function neverSatisfiable(request: RangeRequest): boolean {
  return 'suffix' in request
    ? request.suffix <= 0
    : request.end !== undefined && request.start > request.end;
}

/** The Range header that asks for exactly this request. */
export function rangeHeader(request: RangeRequest): string {
  if ('suffix' in request) return `bytes=-${request.suffix}`;
  return `bytes=${request.start}-${request.end ?? ''}`;
}

/** `bytes 100-199/1000`, read back into offsets and a length. Null if it is not that. */
export function parseContentRange(
  header: string | undefined,
): { range: ByteRange; size: number } | null {
  const match = header ? /^bytes (\d+)-(\d+)\/(\d+)$/.exec(header.trim()) : null;
  if (!match) return null;
  return {
    range: { start: Number(match[1]), end: Number(match[2]) },
    size: Number(match[3]),
  };
}
