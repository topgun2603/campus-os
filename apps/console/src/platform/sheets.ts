import { parseDelimited, type Sheet } from '../students/csv.js';

/**
 * A spreadsheet, CSV or Excel, as rows of text (S4-PLT-29).
 *
 * Excel is a zip of XML. The browser already holds what it takes to read one -
 * DecompressionStream for the deflate, DOMParser for the XML - so the import
 * centre reads .xlsx without a library: the first worksheet, its shared
 * strings, inline strings and numbers. Formulas come through as their last
 * computed value, which is what the cell shows. Dates arrive as Excel's day
 * numbers and are turned into days by the field that expects one.
 */

interface Entry {
  name: string;
  method: number;
  compressed: Uint8Array;
}

function entries(bytes: Uint8Array): Entry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-central-directory record: the last 0x06054b50 in the file.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip');
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const out: Entry[] = [];
  const text = new TextDecoder();
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('bad zip directory');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = text.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const dataAt = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    out.push({ name, method, compressed: bytes.subarray(dataAt, dataAt + size) });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return out;
}

async function inflate(entry: Entry): Promise<string> {
  if (entry.method === 0) return new TextDecoder().decode(entry.compressed);
  if (entry.method !== 8) throw new Error(`zip method ${entry.method}`);
  const stream = new Blob([entry.compressed.slice() as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

/** "BC" is the 55th column: 0-based 54. */
const columnIndex = (ref: string) => {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

export async function readXlsx(buffer: ArrayBuffer): Promise<Sheet> {
  const files = entries(new Uint8Array(buffer));
  const find = (name: string) => files.find((f) => f.name === name);
  const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');

  const sharedEntry = find('xl/sharedStrings.xml');
  const shared = sharedEntry
    ? [...parse(await inflate(sharedEntry)).getElementsByTagName('si')].map((si) =>
        [...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join(''),
      )
    : [];
  const sheetEntry =
    find('xl/worksheets/sheet1.xml') ?? files.filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name)).sort((a, b) => a.name.localeCompare(b.name))[0];
  if (!sheetEntry) throw new Error('no worksheet');
  const sheet = parse(await inflate(sheetEntry));

  const grid: { line: number; cells: string[] }[] = [];
  for (const row of [...sheet.getElementsByTagName('row')]) {
    const line = Number(row.getAttribute('r')) || grid.length + 1;
    const cells: string[] = [];
    for (const c of [...row.getElementsByTagName('c')]) {
      const index = columnIndex(c.getAttribute('r') ?? '');
      const type = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      const value =
        type === 's'
          ? shared[Number(v)] ?? ''
          : type === 'inlineStr'
            ? [...c.getElementsByTagName('t')].map((t) => t.textContent ?? '').join('')
            : type === 'b'
              ? v === '1' ? 'TRUE' : 'FALSE'
              : v;
      cells[index] = value.trim();
    }
    if (cells.some((x) => x)) grid.push({ line, cells: Array.from(cells, (x) => x ?? '') });
  }
  const [header, ...rows] = grid;
  return { headers: header?.cells ?? [], rows: rows.map((r) => ({ line: r.line, cells: r.cells })) };
}

export async function readSpreadsheet(file: File): Promise<Sheet> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) return readXlsx(await file.arrayBuffer());
  return parseDelimited(await file.text());
}

/** An Excel day number (45231) or a typed day as the API reads it. */
export function dayCell(value: string): string {
  const v = value.trim();
  if (/^\d{4,5}(\.\d+)?$/.test(v)) {
    const serial = Math.floor(Number(v));
    if (serial > 20_000 && serial < 80_000) {
      // Excel counts from 30 December 1899 (its 1900 leap-year bug included).
      return new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000).toISOString().slice(0, 10);
    }
  }
  return v;
}

const flatten = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Which field each column most likely is, exact names first, then near ones. */
export function guess<F extends string>(headers: readonly string[], aliases: Readonly<Record<F, readonly string[]>>): (F | null)[] {
  const fields = Object.keys(aliases) as F[];
  const flat = headers.map(flatten);
  const out: (F | null)[] = headers.map(() => null);
  const taken = new Set<F>();
  const claim = (test: (alias: string, header: string) => boolean) => {
    for (let i = 0; i < flat.length; i += 1) {
      if (out[i]) continue;
      for (const field of fields) {
        if (taken.has(field)) continue;
        if (aliases[field].some((alias) => test(alias, flat[i] ?? ''))) {
          out[i] = field;
          taken.add(field);
          break;
        }
      }
    }
  };
  claim((alias, header) => header === alias);
  claim((alias, header) => header.includes(alias));
  return out;
}
