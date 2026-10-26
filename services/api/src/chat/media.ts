import sharp from 'sharp';

/**
 * What a chat file may be, and what is done to one before it is stored.
 * S3-API-26.
 *
 * The same lists are CHECKs on chat_attachment (0060), so a second writer
 * cannot store what this would not accept; this file is where a refusal gets a
 * sentence and where the bytes are inspected, because a CHECK can read a
 * declared type and not the file.
 *
 * **The bytes decide the type, not the client.** A phone's declared MIME type
 * is a label it chose; an HTML page labelled image/png is a stored script with
 * a child's chat around it. So the first bytes are read and matched against
 * the signatures of what is allowed, and the declared type is consulted only
 * where the bytes cannot tell (an Office file is a zip or an OLE container
 * whichever of Word, Excel or PowerPoint wrote it).
 *
 * **A photograph is re-encoded, not merely checked.** Decoding it through
 * sharp and writing it out again drops every metadata block - EXIF, XMP, IPTC,
 * and with them the GPS position of the child's home a phone writes into every
 * picture by default. Rotation is applied first, so a photo taken sideways
 * still stands up once its orientation tag is gone. A file sharp cannot decode
 * is not an image, whatever its first bytes said.
 */

export const ATTACHMENT_KINDS = ['image', 'document', 'voice'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

const MB = 1024 * 1024;

/** Per kind, as uploaded. The CHECK in 0060 holds the same figures. */
export const MAX_BYTES: Record<AttachmentKind, number> = {
  image: 10 * MB,
  document: 20 * MB,
  voice: 10 * MB,
};

/** The largest of them: what the multipart parser is told to stop at. */
export const MAX_UPLOAD_BYTES = Math.max(...Object.values(MAX_BYTES));

/** Five minutes. A voice note, not a lecture. */
export const MAX_VOICE_MS = 5 * 60 * 1000;

/** The longest edge a stored photograph keeps. Enough to read a worksheet. */
export const MAX_IMAGE_EDGE = 2560;

/** Forty megapixels: a phone camera, and not a decompression bomb. */
const MAX_INPUT_PIXELS = 40_000_000;

const OOXML = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
} as const;
const OLE = {
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
} as const;

export const ALLOWED_TYPES: Record<AttachmentKind, readonly string[]> = {
  image: ['image/jpeg', 'image/png', 'image/webp'],
  document: ['application/pdf', ...Object.values(OLE), ...Object.values(OOXML)],
  voice: ['audio/mp4', 'audio/aac', 'audio/mpeg', 'audio/ogg', 'audio/webm'],
};

const EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  [OLE.doc]: 'doc',
  [OLE.xls]: 'xls',
  [OLE.ppt]: 'ppt',
  [OOXML.docx]: 'docx',
  [OOXML.xlsx]: 'xlsx',
  [OOXML.pptx]: 'pptx',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
};

const startsWith = (bytes: Buffer, signature: number[], offset = 0): boolean =>
  bytes.length >= offset + signature.length &&
  signature.every((byte, i) => bytes[offset + i] === byte);

const ascii = (bytes: Buffer, text: string, offset = 0): boolean =>
  startsWith(bytes, [...Buffer.from(text, 'latin1')], offset);

const extensionOf = (name: string | undefined): string =>
  (name?.split('.').pop() ?? '').toLowerCase();

/**
 * The type these bytes are, among those allowed for `kind`, or null.
 *
 * `declared` and `fileName` are asked only where the container is shared: a
 * zip is docx, xlsx or pptx, and an OLE file is doc, xls or ppt, and only the
 * label can say which. They never make a file allowed that the bytes refuse.
 */
export function detectType(
  kind: AttachmentKind,
  bytes: Buffer,
  declared: string | undefined,
  fileName: string | undefined,
): string | null {
  const ext = extensionOf(fileName);

  if (kind === 'image') {
    if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
    if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
    if (ascii(bytes, 'RIFF') && ascii(bytes, 'WEBP', 8)) return 'image/webp';
    return null;
  }

  if (kind === 'document') {
    if (ascii(bytes, '%PDF-')) return 'application/pdf';
    if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
      const byLabel = Object.values(OOXML).find((t) => t === declared);
      if (byLabel) return byLabel;
      return ext in OOXML ? OOXML[ext as keyof typeof OOXML] : null;
    }
    if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
      const byLabel = Object.values(OLE).find((t) => t === declared);
      if (byLabel) return byLabel;
      return ext in OLE ? OLE[ext as keyof typeof OLE] : null;
    }
    return null;
  }

  // voice
  if (ascii(bytes, 'ftyp', 4)) return 'audio/mp4';
  if (ascii(bytes, 'OggS')) return 'audio/ogg';
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return 'audio/webm';
  if (ascii(bytes, 'ID3')) return 'audio/mpeg';
  if (bytes.length >= 2 && bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xf6) === 0xf0) return 'audio/aac';
  if (bytes.length >= 2 && bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0) return 'audio/mpeg';
  return null;
}

export interface CleanImage {
  bytes: Buffer;
  width: number;
  height: number;
}

/**
 * A photograph with nothing in it but the picture.
 *
 * Throws when sharp cannot decode it - the caller turns that into "not an
 * image" - so a file that merely starts like a JPEG is not stored as one.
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

/**
 * The name a file is shown and downloaded under.
 *
 * Its last path segment, without control characters, quotes or separators,
 * at most 120 characters, and with the extension its real type has - a
 * "homework.pdf" that is really a JPEG is shown as homework.jpg. Never part of
 * the store key.
 */
export function cleanFileName(
  original: string | undefined,
  kind: AttachmentKind,
  contentType: string,
): string {
  const ext = EXTENSION[contentType] ?? 'bin';
  const last = (original ?? '').split(/[\\/]/).pop() ?? '';
  const stem = last
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .replace(/\.[^.]*$/, '')
    .trim()
    .slice(0, 120);
  const fallback = kind === 'image' ? 'photo' : kind === 'voice' ? 'voice-note' : 'document';
  return `${stem || fallback}.${ext}`;
}
