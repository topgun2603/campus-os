import { createConnection } from 'node:net';
import type { Socket } from 'node:net';
import { inflateRawSync, inflateSync } from 'node:zlib';

/**
 * Scanning the documents chat carries. S3-OPS-04 (D19).
 *
 * A PDF or an Office file travels from one phone to a classroom of them. Three
 * answers are possible and the third matters most:
 *
 *   clean         nothing found, and the whole file was read
 *   infected      something was found - a macro, a script, a launch action, or
 *                 the engine's own FOUND
 *   unscannable   the file could not be read to the end (encrypted, damaged,
 *                 too big to unpack safely) or the engine could not be asked
 *
 * `unscannable` is never turned into `clean`. The upload is stored with that
 * status and an audit event, and what to do about it is the caller's.
 *
 * ## No scanning service exists yet
 *
 * So there are two scanners behind one interface. LocalScanner is real but
 * narrow: it finds the things that make a document dangerous by design -
 * VBA macros in Office files, JavaScript and launch actions in a PDF - and
 * nothing it knows of as a signature. ClamavScanner speaks clamd's INSTREAM
 * protocol to a real engine when CLAMAV_HOST (or CLAMAV_SOCKET) is set, and is
 * run in addition to, never instead of, the local check.
 *
 * What LocalScanner does not see: Excel 4.0 (XLM) macro sheets in the old .xls
 * format, exploits in a parser, and anything a signature engine would know.
 * That is what the adapter is for.
 */

export type ScanVerdict = 'clean' | 'infected' | 'unscannable';

export interface ScanResult {
  verdict: ScanVerdict;
  /** Who said so: 'local', 'clamav', or both. */
  scanner: string;
  /** A sentence for the audit trail. Never the file's name or contents. */
  detail: string;
}

export interface ScanInput {
  bytes: Buffer;
  contentType: string;
  fileName: string;
}

export abstract class UploadScanner {
  abstract scan(input: ScanInput): Promise<ScanResult>;
}

// ----------------------------------------------------------------- local

const MAX_UNPACKED = 64 * 1024 * 1024;
const MAX_ENTRY = 8 * 1024 * 1024;
const MAX_ENTRIES = 5000;

const PDF = 'application/pdf';
const OOXML_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);
const OLE_TYPES = new Set([
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
]);

const EXECUTABLE_ENTRY = /\.(exe|dll|scr|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|hta|jar|msi|lnk)$/i;

export class LocalScanner extends UploadScanner {
  async scan({ bytes, contentType }: ScanInput): Promise<ScanResult> {
    try {
      if (contentType === PDF) return scanPdf(bytes);
      if (OOXML_TYPES.has(contentType)) return scanOoxml(bytes);
      if (OLE_TYPES.has(contentType)) return scanOle(bytes);
      return result('unscannable', `no local check for ${contentType}`);
    } catch (error) {
      return result('unscannable', `the file could not be read: ${(error as Error).message}`);
    }
  }
}

const result = (verdict: ScanVerdict, detail: string): ScanResult => ({
  verdict,
  scanner: 'local',
  detail,
});

// ------------------------------------------------------------------- PDF

/** The names that run something. Matched on whole names, after # escapes. */
const PDF_ACTIVE: [RegExp, string][] = [
  [/\/JavaScript(?![A-Za-z0-9])/, 'JavaScript'],
  [/\/JS(?![A-Za-z0-9])/, 'JavaScript'],
  [/\/Launch(?![A-Za-z0-9])/, 'a launch action'],
  [/\/EmbeddedFiles?(?![A-Za-z0-9])/, 'an embedded file'],
  [/\/RichMedia(?![A-Za-z0-9])/, 'embedded rich media'],
];

function scanPdf(bytes: Buffer): ScanResult {
  // PDF lets any character of a name be written as #xx, which is how
  // /JavaScript hides as /J#61vaScript. Undo that before looking.
  const unescape = (text: string): string =>
    text.replace(/#([0-9A-Fa-f]{2})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)));

  const raw = bytes.toString('latin1');
  let text = unescape(raw);

  if (/\/Encrypt(?![A-Za-z0-9])/.test(text)) {
    return result('unscannable', 'the PDF is encrypted, so its contents cannot be inspected');
  }

  // Modern PDFs keep most dictionaries inside compressed object streams.
  // Those are opened too; one that cannot be opened is a hole in the scan.
  let unpacked = 0;
  let from = 0;
  for (;;) {
    const at = raw.indexOf('stream', from);
    if (at < 0) break;
    from = at + 6;
    if (at >= 3 && raw.slice(at - 3, at) === 'end') continue;
    const dictStart = raw.lastIndexOf('obj', at);
    if (dictStart < 0 || at - dictStart > 4096) continue;
    const dict = unescape(raw.slice(dictStart, at));
    if (!/\/ObjStm(?![A-Za-z0-9])/.test(dict)) continue;
    const filter = /\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/.exec(dict)?.[1]?.replace(/[\s[\]]/g, '');
    if (filter !== '/FlateDecode') {
      return result('unscannable', 'an object stream uses a compression this check cannot open');
    }
    let start = at + 6;
    if (raw[start] === '\r') start++;
    if (raw[start] === '\n') start++;
    const end = raw.indexOf('endstream', start);
    if (end < 0) return result('unscannable', 'an object stream is cut short');
    try {
      const out = inflateSync(bytes.subarray(start, end), {
        maxOutputLength: MAX_ENTRY,
        finishFlush: 2, // Z_SYNC_FLUSH: tolerate the stream's trailing bytes
      });
      unpacked += out.length;
      if (unpacked > MAX_UNPACKED) {
        return result('unscannable', 'the PDF unpacks to more than can be inspected safely');
      }
      text += '\n' + unescape(out.toString('latin1'));
    } catch {
      return result('unscannable', 'an object stream could not be decompressed');
    }
  }

  for (const [pattern, what] of PDF_ACTIVE) {
    if (pattern.test(text)) return result('infected', `the PDF contains ${what}`);
  }
  return result('clean', 'no scripts, launch actions or embedded files found in the PDF');
}

// ------------------------------------------------------------ OOXML (zip)

interface ZipEntry {
  name: string;
  method: number;
  flags: number;
  compressed: number;
  size: number;
  offset: number;
}

function zipEntries(b: Buffer): ZipEntry[] {
  const floor = Math.max(0, b.length - 65_557);
  let eocd = -1;
  for (let i = b.length - 22; i >= floor; i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a complete zip archive');
  const count = b.readUInt16LE(eocd + 10);
  let pos = b.readUInt32LE(eocd + 16);
  if (count > MAX_ENTRIES) throw new Error('too many entries to inspect');
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (pos + 46 > b.length || b.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('the archive directory is damaged');
    }
    const nameLength = b.readUInt16LE(pos + 28);
    entries.push({
      flags: b.readUInt16LE(pos + 8),
      method: b.readUInt16LE(pos + 10),
      compressed: b.readUInt32LE(pos + 20),
      size: b.readUInt32LE(pos + 24),
      offset: b.readUInt32LE(pos + 42),
      name: b.toString('utf8', pos + 46, pos + 46 + nameLength),
    });
    pos += 46 + nameLength + b.readUInt16LE(pos + 30) + b.readUInt16LE(pos + 32);
  }
  return entries;
}

function readEntry(b: Buffer, entry: ZipEntry): Buffer {
  const at = entry.offset;
  if (at + 30 > b.length || b.readUInt32LE(at) !== 0x04034b50) {
    throw new Error('an archive entry is damaged');
  }
  const start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
  const body = b.subarray(start, start + entry.compressed);
  if (entry.method === 0) return body;
  if (entry.method === 8) return inflateRawSync(body, { maxOutputLength: MAX_ENTRY });
  throw new Error('an archive entry uses an unsupported compression');
}

function scanOoxml(bytes: Buffer): ScanResult {
  const entries = zipEntries(bytes);
  let total = 0;
  for (const entry of entries) {
    total += entry.size;
    if (total > MAX_UNPACKED) {
      return result('unscannable', 'the document unpacks to more than can be inspected safely');
    }
    if (entry.flags & 1) {
      return result('unscannable', 'the document is password-protected, so it cannot be inspected');
    }
  }
  const names = entries.map((e) => e.name);

  if (!names.includes('[Content_Types].xml')) {
    return result('unscannable', 'the archive is not a recognisable Office document');
  }
  if (names.some((n) => /(^|\/)vbaProject\.bin$/i.test(n) || /(^|\/)vbaData\.xml$/i.test(n))) {
    return result('infected', 'the document contains a VBA macro project');
  }
  if (names.some((n) => /(^|\/)(macrosheets|dialogsheets)\//i.test(n))) {
    return result('infected', 'the workbook contains an Excel 4.0 macro sheet');
  }
  const executable = names.find((n) => EXECUTABLE_ENTRY.test(n));
  if (executable) {
    return result('infected', 'the document carries an embedded executable or script file');
  }
  if (names.some((n) => /(^|\/)activeX\//i.test(n))) {
    return result('infected', 'the document contains ActiveX controls');
  }

  // A macro-enabled document type is declared in the content types too, even
  // where somebody renamed the project part.
  const types = entries.find((e) => e.name === '[Content_Types].xml');
  if (types) {
    const xml = readEntry(bytes, types).toString('utf8');
    if (/macroEnabled|vbaProject|ms-office\.vba/i.test(xml)) {
      return result('infected', 'the document declares itself macro-enabled');
    }
  }
  return result('clean', 'no macros, ActiveX controls or embedded executables found');
}

// ------------------------------------------------------- OLE (.doc/.xls/.ppt)

const utf16 = (s: string): Buffer => Buffer.from(s + '\0', 'utf16le');
const OLE_MACRO_MARKERS = ['_VBA_PROJECT', 'Macros', 'VBA', 'PROJECTwm'].map(utf16);
const OLE_ENCRYPTED_MARKERS = ['EncryptedPackage', 'EncryptionInfo'].map(utf16);

function scanOle(bytes: Buffer): ScanResult {
  if (OLE_ENCRYPTED_MARKERS.some((m) => bytes.includes(m))) {
    return result('unscannable', 'the document is password-protected, so it cannot be inspected');
  }
  // Storage and stream names in the compound file's directory are UTF-16.
  const hit = OLE_MACRO_MARKERS.some((marker) => bytes.includes(marker));
  if (hit) return result('infected', 'the document contains a VBA macro project');
  return result('clean', 'no macro project found in the document');
}

// ---------------------------------------------------------------- ClamAV

export interface ClamavOptions {
  host?: string;
  port?: number;
  socketPath?: string;
  timeoutMs?: number;
}

const CHUNK = 64 * 1024;

/**
 * clamd over its INSTREAM command: the bytes are streamed to the daemon and
 * nothing is written to disk on either side. `stream: OK`, `stream: <name>
 * FOUND` or `... ERROR` come back; a daemon that is down, slow or over its own
 * size limit is `unscannable`, never `clean`.
 */
export class ClamavScanner extends UploadScanner {
  constructor(private readonly options: ClamavOptions) {
    super();
  }

  async scan({ bytes }: ScanInput): Promise<ScanResult> {
    try {
      const reply = await this.instream(bytes);
      if (/\bOK$/.test(reply)) return clam('clean', 'no signature matched');
      const found = /^stream:\s*(.+)\s+FOUND$/.exec(reply);
      if (found) return clam('infected', `signature matched: ${found[1]}`);
      return clam('unscannable', `the scanner answered with an error: ${reply.slice(0, 120)}`);
    } catch (error) {
      return clam('unscannable', `the scanner could not be reached: ${(error as Error).message}`);
    }
  }

  private instream(bytes: Buffer): Promise<string> {
    const { host, port, socketPath, timeoutMs = 30_000 } = this.options;
    return new Promise((resolve, reject) => {
      const socket: Socket = socketPath
        ? createConnection({ path: socketPath })
        : createConnection({ host: host ?? '127.0.0.1', port: port ?? 3310 });
      const chunks: Buffer[] = [];
      let settled = false;
      const finish = (error: Error | null, value?: string): void => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (error) reject(error);
        else resolve(value ?? '');
      };
      socket.setTimeout(timeoutMs, () => finish(new Error('timed out')));
      socket.on('error', (error) => finish(error));
      socket.on('data', (data) => chunks.push(data));
      socket.on('end', () => {
        const reply = Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim();
        if (!reply) finish(new Error('no answer'));
        else finish(null, reply);
      });
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let at = 0; at < bytes.length; at += CHUNK) {
          const part = bytes.subarray(at, at + CHUNK);
          const length = Buffer.alloc(4);
          length.writeUInt32BE(part.length);
          socket.write(length);
          socket.write(part);
        }
        socket.write(Buffer.alloc(4));
      });
    });
  }
}

const clam = (verdict: ScanVerdict, detail: string): ScanResult => ({
  verdict,
  scanner: 'clamav',
  detail,
});

// ------------------------------------------------------------ composition

/** Every scanner asked; the worst answer wins: infected, then unscannable. */
export class LayeredScanner extends UploadScanner {
  constructor(private readonly layers: UploadScanner[]) {
    super();
  }

  async scan(input: ScanInput): Promise<ScanResult> {
    const results = await Promise.all(this.layers.map((layer) => layer.scan(input)));
    const infected = results.find((r) => r.verdict === 'infected');
    const worst = infected ?? results.find((r) => r.verdict === 'unscannable') ?? results[0];
    if (!worst) return result('unscannable', 'no scanner is configured');
    return {
      verdict: worst.verdict,
      scanner: results.map((r) => r.scanner).join('+'),
      detail: worst.detail,
    };
  }
}

/** The local check always; ClamAV as well when the environment names one. */
export function createScanner(env: NodeJS.ProcessEnv = process.env): UploadScanner {
  const layers: UploadScanner[] = [new LocalScanner()];
  const socketPath = env['CLAMAV_SOCKET'];
  const host = env['CLAMAV_HOST'];
  if (socketPath || host) {
    layers.push(
      new ClamavScanner({
        ...(socketPath ? { socketPath } : { host: host as string }),
        port: Number(env['CLAMAV_PORT'] ?? 3310),
        timeoutMs: Number(env['CLAMAV_TIMEOUT_MS'] ?? 30_000),
      }),
    );
  }
  return layers.length === 1 ? layers[0]! : new LayeredScanner(layers);
}
