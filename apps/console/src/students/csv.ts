/**
 * Just enough CSV to read what a school actually sends.
 *
 * Hand-written rather than a dependency, and the reasoning is not "avoid
 * dependencies" - it is what the alternative would have to be. Reading .xlsx
 * means SheetJS, which is a few hundred kilobytes on a bundle already over
 * Vite's warning, to parse a format every spreadsheet on earth can export out
 * of. So: CSV and TSV, and the dialog says so plainly rather than accepting an
 * .xlsx and failing obscurely.
 *
 * What it does handle is the part people get wrong by hand: quoted fields with
 * commas and newlines inside them, and "" as an escaped quote. A school's
 * address column has commas in it, and a parser that splits on every comma
 * turns one student into three.
 */

/** A row of cells, with the line of the file it came from. */
export interface RawRow {
  line: number;
  cells: string[];
}

export interface Sheet {
  headers: string[];
  rows: RawRow[];
}

/**
 * The separator, guessed from the header line.
 *
 * Whichever of comma, tab or semicolon appears most outside quotes. Excel in a
 * European locale writes semicolons, and a school that pasted from a table
 * gets tabs; both look like a single-column file to a comma-only parser, and
 * "your file has one column" is a useless thing to tell somebody whose file
 * plainly does not.
 */
function separatorOf(line: string): string {
  const counts = [',', '\t', ';'].map((sep) => {
    let count = 0;
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') quoted = !quoted;
      else if (ch === sep && !quoted) count += 1;
    }
    return { sep, count };
  });
  return counts.sort((a, b) => b.count - a.count)[0]?.sep ?? ',';
}

/**
 * Splits text into cells, honouring quotes.
 *
 * One pass, character by character, because the alternative - a regular
 * expression - either does not handle newlines inside quoted fields or is
 * unreadable enough that nobody will ever change it correctly.
 */
export function parseDelimited(text: string): Sheet {
  // A BOM from Excel, which otherwise becomes part of the first header's name
  // and makes "Admission No" fail to match itself.
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const firstLine = source.slice(0, source.indexOf('\n') === -1 ? undefined : source.indexOf('\n'));
  const sep = separatorOf(firstLine);

  const rows: string[][] = [];
  const lines: number[] = [];
  let cell = '';
  let row: string[] = [];
  let quoted = false;
  let line = 1;
  let rowLine = 1;

  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    // A trailing newline, or a line of separators and nothing else. Neither is
    // a student, and both are in every file exported from a spreadsheet.
    if (row.some((c) => c !== '')) {
      rows.push(row);
      lines.push(rowLine);
    }
    row = [];
    rowLine = line + 1;
  };

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else {
        if (ch === '\n') line += 1;
        cell += ch;
      }
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === sep) endCell();
    else if (ch === '\n') {
      endRow();
      line += 1;
    } else cell += ch;
  }
  if (cell !== '' || row.length) endRow();

  const [headers = [], ...body] = rows;
  return {
    headers,
    rows: body.map((cells, i) => ({ line: lines[i + 1] ?? i + 2, cells })),
  };
}

/** The fields a row can be matched to. `null` is "ignore this column". */
export type Field =
  | 'admissionNo'
  | 'fullName'
  | 'dateOfBirth'
  | 'gender'
  | 'campus'
  | 'className'
  | 'section';

export const FIELDS: readonly Field[] = [
  'admissionNo',
  'fullName',
  'dateOfBirth',
  'gender',
  'campus',
  'className',
  'section',
];

/**
 * What each field's column is usually called.
 *
 * Matched loosely - case, spaces and punctuation removed - because the same
 * column is "Adm No", "admission_number" and "ADMISSION NO." in three files
 * from three schools, and making somebody map seven columns by hand every time
 * is how an import gets abandoned for typing.
 *
 * Order matters within a field: the first match wins, so the more specific
 * spelling is listed first.
 */
const ALIASES: Record<Field, readonly string[]> = {
  admissionNo: ['admissionno', 'admissionnumber', 'admno', 'admn', 'enrolmentno', 'rollno', 'id'],
  fullName: ['fullname', 'studentname', 'nameofstudent', 'name', 'student'],
  dateOfBirth: ['dateofbirth', 'dob', 'birthdate', 'birthday'],
  gender: ['gender', 'sex'],
  campus: ['campus', 'branch', 'school', 'centre', 'center'],
  className: ['class', 'classname', 'grade', 'standard', 'std'],
  section: ['section', 'sec', 'division', 'div'],
};

const flatten = (header: string) => header.toLocaleLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Guesses which column is which.
 *
 * Deliberately a guess that the reader can overrule, not a rule they must obey.
 * "Class" matching className is right nearly always and wrong at a school that
 * calls its campuses classes, and the cost of being wrong silently is hundreds
 * of children in the wrong room.
 */
export function guessColumns(headers: readonly string[]): (Field | null)[] {
  const flat = headers.map(flatten);
  const out: (Field | null)[] = headers.map(() => null);
  const taken = new Set<Field>();

  /*
   * Exact matches across the whole file first, then near misses.
   *
   * Two passes rather than deciding each column as it is reached, because a
   * column that only nearly matches must not take a field away from one that
   * matches it outright. "Guardian Name" merely contains "name"; "Name" IS
   * "name", and a left-to-right walk would give fullName to the guardian and
   * leave the student's own column unmatched - a roster of fathers, produced
   * silently.
   */
  const claim = (test: (alias: string, header: string) => boolean) => {
    for (let i = 0; i < flat.length; i += 1) {
      if (out[i]) continue;
      for (const field of FIELDS) {
        if (taken.has(field)) continue;
        if (ALIASES[field].some((alias) => test(alias, flat[i] ?? ''))) {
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

/** The header a person reads for a column nobody matched. */
export const IGNORED = '—';

/** A cell, quoted only where it has to be. */
function cell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * A template to fill in, built from the school's own classes.
 *
 * Generated rather than shipped as a file, and that is the whole point: a
 * static template names "Grade 6", the school has "Class VI", and the first
 * thing anybody downloads is a file that cannot be imported. Somebody trying
 * the feature for the first time meets a refusal caused by the example we gave
 * them, which reads as the import being broken.
 *
 * With no classes yet it falls back to plain examples and the dialog says so -
 * at that point there is nothing to place a student into anyway.
 */
export function templateCsv(
  places: readonly { className: string; section: string }[],
): string {
  const headers = [
    'Admission No',
    'Student Name',
    'Date of Birth',
    'Gender',
    'Class',
    'Section',
  ];

  const names = [
    'Asha Menon',
    // A comma inside a quoted name, because it is the shape that breaks a
    // naive reader and the one a school will have in its own file.
    'Iyer, Rohan',
    'Nila Suresh',
    'Vikram Rao',
  ];

  const rows = names.map((name, i) => {
    const place = places[i % Math.max(1, places.length)];
    return [
      `ADM-${String(i + 1).padStart(4, '0')}`,
      name,
      ['2014-06-12', '2014-02-28', '2014-11-03', '2013-08-19'][i] ?? '2014-01-01',
      ['Female', 'Male', 'Female', 'Male'][i] ?? '',
      place?.className ?? '',
      place?.section ?? '',
    ].map(cell);
  });

  return [headers.map(cell).join(','), ...rows.map((r) => r.join(','))].join('\r\n') + '\r\n';
}
