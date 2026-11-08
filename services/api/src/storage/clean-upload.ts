import sharp from 'sharp';

/**
 * What is done to a photo or a document a phone uploads, before a byte of it
 * is stored. Shared, and about bytes only: who may upload, and where the row
 * that names the object lives, are the caller's.
 *
 * First used by homework (S3-API-35). Chat media (S3-API-26) arrived at the
 * same rules independently; the two should converge on this file.
 *
 * **The bytes decide the type, not the client.** A phone's declared MIME type
 * is a label it chose: an HTML page labelled image/png is a stored script with
 * a child's homework around it. So the first bytes are matched against the
 * signatures of what is allowed and the label is never consulted.
 *
 * **A photo is re-encoded, not merely checked.** Decoding it through sharp and
 * writing it out again drops every metadata block - EXIF, XMP, IPTC, and with
 * them the GPS position of the child's home that a phone writes into every
 * picture by default. Orientation is applied first, so a page photographed
 * sideways still stands up once its tag is gone. A file sharp cannot decode is
 * not an image, whatever its first bytes said.
 *
 * **A PDF is stored as sent.** Its document information (author, producer)
 * stays; rewriting a PDF safely is a library this repository does not have,
 * and the author field of a worksheet is not the location of a home.
 */

export type UploadKind = 'photo' | 'pdf';

const MB = 1024 * 1024;

/** As uploaded. The CHECK on homework_file (0073) holds the same figures. */
export const MAX_UPLOAD_BYTES: Record<UploadKind, number> = {
  photo: 10 * MB,
  pdf: 20 * MB,
};

/** The longest edge a stored photo keeps: enough to read a page of a notebook. */
export const MAX_IMAGE_EDGE = 2560;

/** Forty megapixels: a phone camera, and not a decompression bomb. */
const MAX_INPUT_PIXELS = 40_000_000;

export interface SniffedType {
  kind: UploadKind;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
}

const startsWith = (bytes: Buffer, signature: readonly number[], offset = 0): boolean =>
  bytes.length >= offset + signature.length &&
  signature.every((byte, i) => bytes[offset + i] === byte);

const ascii = (bytes: Buffer, text: string, offset = 0): boolean =>
  startsWith(bytes, [...Buffer.from(text, 'latin1')], offset);

/** What these bytes are among a JPEG, PNG, WebP or PDF, or null for anything else. */
export function sniffUpload(bytes: Buffer): SniffedType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { kind: 'photo', contentType: 'image/jpeg' };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { kind: 'photo', contentType: 'image/png' };
  }
  if (ascii(bytes, 'RIFF') && ascii(bytes, 'WEBP', 8)) {
    return { kind: 'photo', contentType: 'image/webp' };
  }
  if (ascii(bytes, '%PDF-')) return { kind: 'pdf', contentType: 'application/pdf' };
  return null;
}

export interface CleanImage {
  bytes: Buffer;
  width: number;
  height: number;
}

/**
 * A photo with nothing in it but the picture.
 *
 * Throws when sharp cannot decode it; the caller turns that into "not a
 * picture", so a file that merely starts like a JPEG is not stored as one.
 */
export async function cleanImage(bytes: Buffer, contentType: string): Promise<CleanImage> {
  let pipeline = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
    // Orientation applied, then the tag goes with everything else: sharp
    // writes no metadata unless asked to keep it, and this never asks.
    .rotate()
    .resize({
      width: MAX_IMAGE_EDGE,
      height: MAX_IMAGE_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    });

  if (contentType === 'image/png') pipeline = pipeline.png({ compressionLevel: 9 });
  else if (contentType === 'image/webp') pipeline = pipeline.webp({ quality: 85 });
  else pipeline = pipeline.jpeg({ quality: 85, mozjpeg: true });

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height };
}

/** The edge of a stored portrait: a face at twice the size anybody draws it. */
export const PORTRAIT_EDGE = 600;

/**
 * A portrait: as {@link cleanImage}, then cropped to a square around what
 * looks like the subject and written as a JPEG, whatever came in. A
 * transparent PNG is laid on white rather than on black.
 */
export async function cleanPortrait(bytes: Buffer): Promise<CleanImage & { contentType: 'image/jpeg' }> {
  const { data, info } = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
    .rotate()
    .resize({ width: PORTRAIT_EDGE, height: PORTRAIT_EDGE, fit: 'cover', position: sharp.strategy.attention })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height, contentType: 'image/jpeg' };
}

const EXTENSION: Record<SniffedType['contentType'], string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/**
 * The name a file is shown and downloaded under.
 *
 * Its last path segment, without control characters, quotes or separators,
 * at most 120 characters before the extension, and with the extension its real
 * type has - a "homework.pdf" that is really a JPEG is shown as homework.jpg.
 * Never part of the store key.
 */
export function cleanFileName(
  original: string | undefined,
  contentType: SniffedType['contentType'],
): string {
  const last = (original ?? '').split(/[\\/]/).pop() ?? '';
  const stem = last
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .replace(/\.[^.]*$/, '')
    .trim()
    .slice(0, 120);
  const fallback = contentType === 'application/pdf' ? 'document' : 'photo';
  return `${stem || fallback}.${EXTENSION[contentType]}`;
}
