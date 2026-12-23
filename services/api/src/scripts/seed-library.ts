import { Pool } from 'pg';
import type { PoolClient } from 'pg';

/**
 * Fills a school's library with something to look at (S4-API-134): a catalogue
 * of English, Tamil and Hindi titles with priced copies, books out now (some due
 * tomorrow, some overdue, one renewed, some with staff), a returned history with
 * fines due, settled and waived, a lost copy, a withdrawn copy, and holds both
 * waiting and ready.
 *
 *   pnpm seed:library                 # greenwood-public, the demo school
 *   pnpm seed:library kr-school       # any school, by its slug
 *
 * A campus that already has a title is left alone, so this can be run again,
 * and it never touches a library a librarian has started. It is deterministic:
 * the same campus code gives the same books, borrowers and dates relative to
 * today. Refused in production like the seed it follows.
 *
 * Rows are written directly, as the other seeds write theirs, so there is no
 * audit_event for them: nobody did these things.
 */
const DEFAULT_SCHOOL = 'greenwood-public';
const LABEL = 'Seed';

interface Book {
  title: string;
  author: string;
  subject: string;
  language: 'English' | 'Tamil' | 'Hindi';
  /** Rupees. */
  price: number;
  copies: number;
}

export const CATALOGUE: Book[] = [
  { title: 'Wings of Fire', author: 'A. P. J. Abdul Kalam', subject: 'Biography', language: 'English', price: 350, copies: 2 },
  { title: 'Malgudi Days', author: 'R. K. Narayan', subject: 'Fiction', language: 'English', price: 250, copies: 3 },
  { title: 'Swami and Friends', author: 'R. K. Narayan', subject: 'Fiction', language: 'English', price: 199, copies: 3 },
  { title: 'The Blue Umbrella', author: 'Ruskin Bond', subject: 'Fiction', language: 'English', price: 150, copies: 4 },
  { title: 'The Room on the Roof', author: 'Ruskin Bond', subject: 'Fiction', language: 'English', price: 225, copies: 2 },
  { title: 'Rusty Runs Away', author: 'Ruskin Bond', subject: 'Fiction', language: 'English', price: 175, copies: 2 },
  { title: 'The Discovery of India', author: 'Jawaharlal Nehru', subject: 'History', language: 'English', price: 499, copies: 2 },
  { title: 'My Experiments with Truth', author: 'M. K. Gandhi', subject: 'Biography', language: 'English', price: 300, copies: 2 },
  { title: 'Ignited Minds', author: 'A. P. J. Abdul Kalam', subject: 'Biography', language: 'English', price: 275, copies: 2 },
  { title: 'Grandma\u2019s Bag of Stories', author: 'Sudha Murty', subject: 'Fiction', language: 'English', price: 250, copies: 4 },
  { title: 'How I Taught My Grandmother to Read', author: 'Sudha Murty', subject: 'Fiction', language: 'English', price: 199, copies: 3 },
  { title: 'Panchatantra Tales', author: 'Vishnu Sharma', subject: 'Fiction', language: 'English', price: 180, copies: 4 },
  { title: 'Tales of Tenali Raman', author: 'Traditional', subject: 'Fiction', language: 'English', price: 150, copies: 3 },
  { title: 'The Jungle Book', author: 'Rudyard Kipling', subject: 'Fiction', language: 'English', price: 199, copies: 3 },
  { title: 'Treasure Island', author: 'Robert Louis Stevenson', subject: 'Fiction', language: 'English', price: 175, copies: 2 },
  { title: 'Alice\u2019s Adventures in Wonderland', author: 'Lewis Carroll', subject: 'Fiction', language: 'English', price: 160, copies: 2 },
  { title: 'Little Women', author: 'Louisa May Alcott', subject: 'Fiction', language: 'English', price: 220, copies: 2 },
  { title: 'The Adventures of Tom Sawyer', author: 'Mark Twain', subject: 'Fiction', language: 'English', price: 180, copies: 2 },
  { title: 'Gulliver\u2019s Travels', author: 'Jonathan Swift', subject: 'Fiction', language: 'English', price: 190, copies: 2 },
  { title: 'Black Beauty', author: 'Anna Sewell', subject: 'Fiction', language: 'English', price: 150, copies: 2 },
  { title: 'The Diary of a Young Girl', author: 'Anne Frank', subject: 'Biography', language: 'English', price: 250, copies: 2 },
  { title: 'A Brief History of Time', author: 'Stephen Hawking', subject: 'Science', language: 'English', price: 450, copies: 1 },
  { title: 'The Story of Physics', author: 'T. Padmanabhan', subject: 'Science', language: 'English', price: 399, copies: 1 },
  { title: 'Concepts of Physics, Part 1', author: 'H. C. Verma', subject: 'Science', language: 'English', price: 425, copies: 3 },
  { title: 'Concepts of Physics, Part 2', author: 'H. C. Verma', subject: 'Science', language: 'English', price: 425, copies: 3 },
  { title: 'Mathematics for Class 10', author: 'R. D. Sharma', subject: 'Mathematics', language: 'English', price: 560, copies: 4 },
  { title: 'Mathematics for Class 12, Volume 1', author: 'R. S. Aggarwal', subject: 'Mathematics', language: 'English', price: 580, copies: 2 },
  { title: 'The Man Who Knew Infinity', author: 'Robert Kanigel', subject: 'Biography', language: 'English', price: 399, copies: 1 },
  { title: 'Oxford Advanced Learner\u2019s Dictionary', author: 'A. S. Hornby', subject: 'Reference', language: 'English', price: 795, copies: 2 },
  { title: 'Atlas for Schools', author: 'Orient BlackSwan', subject: 'Reference', language: 'English', price: 350, copies: 3 },
  { title: 'General Knowledge 2026', author: 'Manohar Pandey', subject: 'General knowledge', language: 'English', price: 225, copies: 3 },
  { title: 'Indian Polity for Young Readers', author: 'Subhash Kashyap', subject: 'Social science', language: 'English', price: 275, copies: 1 },
  { title: 'Ponniyin Selvan, Part 1', author: 'Kalki Krishnamurthy', subject: 'Tamil literature', language: 'Tamil', price: 450, copies: 3 },
  { title: 'Ponniyin Selvan, Part 2', author: 'Kalki Krishnamurthy', subject: 'Tamil literature', language: 'Tamil', price: 450, copies: 2 },
  { title: 'Thirukkural', author: 'Thiruvalluvar', subject: 'Tamil literature', language: 'Tamil', price: 120, copies: 4 },
  { title: 'Bharathiyar Kavithaigal', author: 'Subramania Bharati', subject: 'Tamil literature', language: 'Tamil', price: 200, copies: 2 },
  { title: 'Sivagamiyin Sabatham', author: 'Kalki Krishnamurthy', subject: 'Tamil literature', language: 'Tamil', price: 380, copies: 1 },
  { title: 'Silappatikaram', author: 'Ilango Adigal', subject: 'Tamil literature', language: 'Tamil', price: 250, copies: 2 },
  { title: 'Godaan', author: 'Munshi Premchand', subject: 'Hindi literature', language: 'Hindi', price: 220, copies: 2 },
  { title: 'Idgah aur Anya Kahaniyan', author: 'Munshi Premchand', subject: 'Hindi literature', language: 'Hindi', price: 150, copies: 3 },
  { title: 'Madhushala', author: 'Harivansh Rai Bachchan', subject: 'Hindi literature', language: 'Hindi', price: 175, copies: 1 },
  { title: 'Panch Parmeshwar', author: 'Munshi Premchand', subject: 'Hindi literature', language: 'Hindi', price: 120, copies: 2 },
  { title: 'Chhota Bheem aur Jaadui Kitaab', author: 'Rajiv Chilaka', subject: 'Fiction', language: 'Hindi', price: 99, copies: 2 },
];

/** The racks a campus's library stands on (S4-API-135), and which books go where. */
export const RACKS = [
  { code: 'A1', name: 'Fiction, English', shelves: 6 },
  { code: 'B1', name: 'Biography and history', shelves: 5 },
  { code: 'C1', name: 'Science and mathematics', shelves: 5 },
  { code: 'G1', name: 'General knowledge and social science', shelves: 4 },
  { code: 'R1', name: 'Reference', shelves: 4 },
  { code: 'T1', name: 'Tamil literature', shelves: 5 },
  { code: 'H1', name: 'Hindi literature', shelves: 4 },
] as const;

export function rackFor(subject: string | null, language: string | null): string {
  if (language === 'Tamil') return 'T1';
  if (language === 'Hindi') return 'H1';
  if (subject === 'Fiction') return 'A1';
  if (subject === 'Biography' || subject === 'History') return 'B1';
  if (subject === 'Science' || subject === 'Mathematics') return 'C1';
  if (subject === 'Reference') return 'R1';
  return 'G1';
}

/** Copies a campus has just bought and not yet shelved: the newest few. */
const NEW_ARRIVALS = 3;
/** How many books stand on one shelf before the next one down. */
const PER_SHELF = 8;

/**
 * Puts the racks up at a campus that has none, and the seed's own copies on
 * them. A copy a librarian added is never moved: only titles the seed wrote
 * are placed, so a campus seeded before racks existed gets them too.
 */
async function seedRacks(client: PoolClient, tenantId: string, branchId: string): Promise<{ racks: number; shelved: number }> {
  const has = await client.query('SELECT 1 FROM library_rack WHERE tenant_id = $1 AND branch_id = $2 LIMIT 1', [tenantId, branchId]);
  if (has.rows.length > 0) return { racks: 0, shelved: 0 };
  const racks = await client.query<{ id: string; code: string; shelves: number }>(
    `INSERT INTO library_rack (tenant_id, branch_id, code, name, shelves)
     SELECT $1, $2, r.code, r.name, r.shelves FROM unnest($3::text[], $4::text[], $5::int[]) AS r(code, name, shelves)
     RETURNING id, code, shelves`,
    [tenantId, branchId, RACKS.map((r) => r.code), RACKS.map((r) => r.name), RACKS.map((r) => r.shelves)],
  );
  const byCode = new Map(racks.rows.map((r) => [r.code, r]));
  const copies = await client.query<{ id: string; subject: string | null; language: string | null }>(
    `SELECT c.id, t.subject, t.language FROM library_copy c
       JOIN library_title t ON t.tenant_id = c.tenant_id AND t.id = c.title_id
      WHERE c.tenant_id = $1 AND c.branch_id = $2 AND c.rack_id IS NULL AND t.created_by_label = $3
      ORDER BY c.accession_no`,
    [tenantId, branchId, LABEL],
  );
  const placing = copies.rows.slice(0, Math.max(0, copies.rows.length - NEW_ARRIVALS));
  const filled = new Map<string, number>();
  const ids: string[] = [];
  const rackIds: string[] = [];
  const shelves: number[] = [];
  for (const copy of placing) {
    const rack = byCode.get(rackFor(copy.subject, copy.language))!;
    const n = filled.get(rack.code) ?? 0;
    filled.set(rack.code, n + 1);
    ids.push(copy.id);
    rackIds.push(rack.id);
    shelves.push((Math.floor(n / PER_SHELF) % rack.shelves) + 1);
  }
  if (ids.length) {
    await client.query(
      `UPDATE library_copy c SET rack_id = p.rack_id, shelf = p.shelf
         FROM unnest($1::uuid[], $2::uuid[], $3::int[]) AS p(id, rack_id, shelf) WHERE c.id = p.id`,
      [ids, rackIds, shelves],
    );
  }
  return { racks: racks.rows.length, shelved: ids.length };
}

/** The title whose every copy is out, so its queue has someone waiting. */
const QUEUED_TITLE = 'Wings of Fire';

// ------------------------------------------------------------------ helpers

/** A small seeded generator, so a campus gets the same books every run. */
function generator(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A date `days` after an ISO date (negative goes back), as an ISO date. */
export function shift(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

interface Policy {
  loan_days: number;
  fine_per_day_paise: number;
  max_renewals: number;
  hold_days: number;
}

interface Copy {
  id: string;
  titleId: string;
  title: string;
  pricePaise: number;
  /** The last day a returned history loan may end, before anything open. */
  endBy: string;
  status: 'available' | 'on_loan' | 'on_hold' | 'lost' | 'withdrawn';
}

type Borrower = { student: string; staff?: undefined } | { staff: string; student?: undefined };

interface Loan {
  copy: Copy;
  borrower: Borrower;
  issued: string;
  due: string;
  returned: string | null;
  outcome: 'returned' | 'lost' | null;
  finePaise: number | null;
  fineState: 'none' | 'due' | 'settled' | 'waived';
  fineNote: string | null;
  renewals: number;
}

export interface CampusResult {
  campus: string;
  skipped: boolean;
  titles: number;
  copies: number;
  open: number;
  overdue: number;
  returned: number;
  holds: number;
  racks: number;
  shelved: number;
}

// --------------------------------------------------------------- one campus

async function seedCampus(
  client: PoolClient,
  tenantId: string,
  branch: { id: string; code: string; name: string },
  today: string,
): Promise<CampusResult> {
  const empty = { campus: branch.name, titles: 0, copies: 0, open: 0, overdue: 0, returned: 0, holds: 0, racks: 0, shelved: 0 };
  const has = await client.query('SELECT 1 FROM library_title WHERE tenant_id = $1 AND branch_id = $2 LIMIT 1', [
    tenantId,
    branch.id,
  ]);
  if (has.rows.length > 0) return { ...empty, skipped: true, ...(await seedRacks(client, tenantId, branch.id)) };

  const rand = generator(`library:${tenantId}:${branch.code}`);
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

  await client.query(
    `INSERT INTO library_policy (tenant_id, branch_id, loan_days, fine_per_day_paise, max_open_loans, max_renewals, hold_days)
     VALUES ($1, $2, 14, 200, 3, 1, 3)
     ON CONFLICT (tenant_id, branch_id) DO NOTHING`,
    [tenantId, branch.id],
  );
  const policy = (
    await client.query<Policy>(
      'SELECT loan_days, fine_per_day_paise, max_renewals, hold_days FROM library_policy WHERE tenant_id = $1 AND branch_id = $2',
      [tenantId, branch.id],
    )
  ).rows[0]!;

  // The catalogue and its copies.
  const titles = await client.query<{ id: string; title: string }>(
    `INSERT INTO library_title (tenant_id, branch_id, title, author, subject, language, created_by_label)
     SELECT $1, $2, b.title, b.author, b.subject, b.language, $3
       FROM unnest($4::text[], $5::text[], $6::text[], $7::text[]) AS b(title, author, subject, language)
     RETURNING id, title`,
    [
      tenantId,
      branch.id,
      LABEL,
      CATALOGUE.map((b) => b.title),
      CATALOGUE.map((b) => b.author),
      CATALOGUE.map((b) => b.subject),
      CATALOGUE.map((b) => b.language),
    ],
  );
  const titleId = new Map(titles.rows.map((r) => [r.title, r.id]));

  // Accession numbers are unique across a school, so each campus has its own prefix.
  const prefix = branch.code.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'LIB';
  const used = await client.query<{ n: string | null }>(
    `SELECT max(substring(accession_no FROM '^[^-]+-([0-9]+)$')::int) AS n
       FROM library_copy WHERE tenant_id = $1 AND accession_no LIKE $2`,
    [tenantId, `${prefix}-%`],
  );
  let next = Number(used.rows[0]!.n ?? 0) + 1;
  const planned: { titleId: string; title: string; accession: string; pricePaise: number }[] = [];
  for (const book of CATALOGUE) {
    for (let i = 0; i < book.copies; i += 1) {
      planned.push({
        titleId: titleId.get(book.title)!,
        title: book.title,
        accession: `${prefix}-${String(next).padStart(5, '0')}`,
        // Later copies were bought later, at a little more.
        pricePaise: (book.price + i * 10) * 100,
      });
      next += 1;
    }
  }
  const inserted = await client.query<{ id: string; accession_no: string }>(
    `INSERT INTO library_copy (tenant_id, branch_id, title_id, accession_no, price_paise)
     SELECT $1, $2, c.title_id, c.accession_no, c.price_paise
       FROM unnest($3::uuid[], $4::text[], $5::int[]) AS c(title_id, accession_no, price_paise)
     RETURNING id, accession_no`,
    [tenantId, branch.id, planned.map((p) => p.titleId), planned.map((p) => p.accession), planned.map((p) => p.pricePaise)],
  );
  const idOf = new Map(inserted.rows.map((r) => [r.accession_no, r.id]));
  const copies: Copy[] = planned.map((p) => ({
    id: idOf.get(p.accession)!,
    titleId: p.titleId,
    title: p.title,
    pricePaise: p.pricePaise,
    endBy: shift(today, -1),
    status: 'available',
  }));

  // Who borrows. A campus with nobody on its rolls gets a catalogue and no loans.
  const students = (
    await client.query<{ id: string }>(
      `SELECT id FROM student WHERE tenant_id = $1 AND branch_id = $2 AND status = 'enrolled'
        ORDER BY admission_no LIMIT 80`,
      [tenantId, branch.id],
    )
  ).rows.map((r) => r.id);
  const staff = (
    await client.query<{ id: string }>(
      `SELECT id FROM staff WHERE tenant_id = $1 AND branch_id = $2 AND status = 'active'
        ORDER BY employee_no LIMIT 6`,
      [tenantId, branch.id],
    )
  ).rows.map((r) => r.id);

  const loans: Loan[] = [];
  const holds: string[] = [];
  const result: CampusResult = { ...empty, skipped: false, titles: titles.rows.length, copies: copies.length };

  if (students.length > 0) {
    let s = 0;
    const nextStudent = (): Borrower => ({ student: students[s++ % students.length]! });
    const freeCopies = () => copies.filter((c) => c.status === 'available');
    const pick = (from: Copy[]) => from.splice(Math.floor(rand() * from.length), 1)[0]!;

    // Books out now. Each borrower holds one, well inside the campus limit.
    const open = (copy: Copy, borrower: Borrower, issued: string, renewals = 0) => {
      const due = shift(issued, policy.loan_days * (1 + renewals));
      loans.push({ copy, borrower, issued, due, returned: null, outcome: null, finePaise: null, fineState: 'none', fineNote: null, renewals });
      copy.status = 'on_loan';
      copy.endBy = shift(issued, -1);
    };
    const queued = copies.filter((c) => c.title === QUEUED_TITLE);
    for (const copy of queued) open(copy, nextStudent(), shift(today, -int(2, 9)));

    const scenarios: { count: number; issued: () => string; renewals?: number; staff?: boolean }[] = [
      // Due tomorrow: the reminder goes out tonight.
      { count: 2, issued: () => shift(today, -(policy.loan_days - 1)) },
      // Out, and not due yet.
      { count: 10, issued: () => shift(today, -int(0, policy.loan_days - 2)) },
      // Overdue, by a few days to a few weeks.
      { count: 6, issued: () => shift(today, -(policy.loan_days + int(1, 24))) },
      // Renewed once, and still overdue.
      { count: 1, issued: () => shift(today, -(policy.loan_days * 2 + int(2, 6))), renewals: Math.min(1, policy.max_renewals) },
      // Staff borrow too.
      { count: Math.min(3, staff.length), issued: () => shift(today, -int(3, policy.loan_days + 10)), staff: true },
    ];
    let st = 0;
    for (const scenario of scenarios) {
      for (let i = 0; i < scenario.count; i += 1) {
        const pool = freeCopies();
        if (pool.length === 0) break;
        const borrower: Borrower = scenario.staff ? { staff: staff[st++]! } : nextStudent();
        open(pick(pool), borrower, scenario.issued(), scenario.renewals ?? 0);
      }
    }

    // A copy set aside for a pupil whose hold came up yesterday.
    const shelf = freeCopies().filter((c) => c.title !== QUEUED_TITLE);
    const readyCopy = shelf.length > 0 ? pick(shelf) : null;
    if (readyCopy) {
      readyCopy.status = 'on_hold';
      readyCopy.endBy = shift(today, -3);
    }

    // The returned history, copy by copy, oldest first and never overlapping.
    for (const copy of copies) {
      let start = shift(today, -int(150, 175));
      while (rand() < 0.7) {
        const issued = shift(start, int(0, 12));
        const late = rand() < 0.25;
        const returned = late ? shift(issued, policy.loan_days + int(1, 12)) : shift(issued, int(3, policy.loan_days));
        if (returned > copy.endBy) break;
        const due = shift(issued, policy.loan_days);
        const finePaise = Math.max(0, daysBetween(due, returned)) * policy.fine_per_day_paise;
        let fineState: Loan['fineState'] = 'none';
        let fineNote: string | null = null;
        if (finePaise > 0) {
          const r = rand();
          if (r < 0.45) fineState = 'due';
          else if (r < 0.85) {
            fineState = 'settled';
            fineNote = 'Paid at the fee counter';
          } else {
            fineState = 'waived';
            fineNote = 'First late return: waived by the librarian';
          }
        }
        loans.push({ copy, borrower: nextStudent(), issued, due, returned, outcome: 'returned', finePaise, fineState, fineNote, renewals: 0 });
        start = shift(returned, int(1, 6));
      }
    }

    // One copy lost: its last borrower said so, and owes its price.
    const losable = freeCopies().filter((c) => c.title !== QUEUED_TITLE);
    if (losable.length > 1) {
      const copy = pick(losable);
      const lastReturn = loans.filter((l) => l.copy === copy).map((l) => l.returned!).sort().at(-1);
      const issued = lastReturn && lastReturn > shift(today, -60) ? shift(lastReturn, 1) : shift(today, -55);
      const due = shift(issued, policy.loan_days);
      const returned = shift(today, -int(5, 12));
      if (returned >= issued) {
        const overdue = Math.max(0, daysBetween(due, returned)) * policy.fine_per_day_paise;
        loans.push({
          copy,
          borrower: nextStudent(),
          issued,
          due,
          returned,
          outcome: 'lost',
          finePaise: overdue + copy.pricePaise,
          fineState: 'due',
          fineNote: null,
          renewals: 0,
        });
        copy.status = 'lost';
      }
    }

    // Insert the loans, keeping their ids for the holds that point at them.
    const loanIds: string[] = [];
    for (const l of loans) {
      const row = await client.query<{ id: string }>(
        `INSERT INTO library_loan
           (tenant_id, branch_id, copy_id, student_id, staff_id, issued_on, due_on, returned_on, outcome,
            fine_per_day_paise, fine_paise, fine_state, fine_note, renewals, issued_by_label, returned_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         RETURNING id`,
        [
          tenantId,
          branch.id,
          l.copy.id,
          l.borrower.student ?? null,
          l.borrower.staff ?? null,
          l.issued,
          l.due,
          l.returned,
          l.outcome,
          policy.fine_per_day_paise,
          l.finePaise,
          l.fineState,
          l.fineNote,
          l.renewals,
          LABEL,
          l.returned ? LABEL : null,
        ],
      );
      loanIds.push(row.rows[0]!.id);
    }

    // Holds: two waiting on the title that is all out, one ready on the shelf,
    // one that was not collected in time, and one that became a loan.
    const holding = new Set(
      loans.filter((l) => l.returned === null && l.copy.title === QUEUED_TITLE).map((l) => l.borrower.student),
    );
    const waiting = students.filter((id) => !holding.has(id)).slice(-2);
    const queuedTitle = titleId.get(QUEUED_TITLE)!;
    for (const [i, student] of waiting.entries()) {
      const r = await client.query<{ id: string }>(
        `INSERT INTO library_hold (tenant_id, branch_id, title_id, student_id, placed_at, placed_by_label)
         VALUES ($1, $2, $3, $4, ($5::date + time '10:00') - make_interval(days => $6), $7) RETURNING id`,
        [tenantId, branch.id, queuedTitle, student, today, 4 - i, LABEL],
      );
      holds.push(r.rows[0]!.id);
    }
    if (readyCopy) {
      const r = await client.query<{ id: string }>(
        `INSERT INTO library_hold
           (tenant_id, branch_id, title_id, student_id, placed_at, state, copy_id, ready_on, ready_until, placed_by_label)
         VALUES ($1, $2, $3, $4, ($5::date + time '09:30') - interval '6 days', 'ready', $6, $5::date - 1,
                 $5::date - 1 + $7::int, $8)
         RETURNING id`,
        [tenantId, branch.id, readyCopy.titleId, students[students.length - 3] ?? students[0], today, readyCopy.id, policy.hold_days, LABEL],
      );
      holds.push(r.rows[0]!.id);
    }
    const cancelledTitle = titleId.get('Ponniyin Selvan, Part 1')!;
    const cancelled = await client.query<{ id: string }>(
      `INSERT INTO library_hold
         (tenant_id, branch_id, title_id, student_id, placed_at, state, closed_at, close_reason, placed_by_label, closed_by_label)
       VALUES ($1, $2, $3, $4, $5::date - 30, 'cancelled', $5::date - 22, 'Not collected in time', $6, $6)
       RETURNING id`,
      [tenantId, branch.id, cancelledTitle, students[students.length - 4] ?? students[0], today, LABEL],
    );
    holds.push(cancelled.rows[0]!.id);
    const firstHistory = loans.findIndex((l) => l.returned !== null && l.outcome === 'returned' && l.borrower.student);
    if (firstHistory >= 0) {
      const l = loans[firstHistory]!;
      const r = await client.query<{ id: string }>(
        `INSERT INTO library_hold
           (tenant_id, branch_id, title_id, student_id, placed_at, state, loan_id, closed_at, placed_by_label, closed_by_label)
         VALUES ($1, $2, $3, $4, $5::date - 5, 'fulfilled', $6, $5::date, $7, $7)
         RETURNING id`,
        [tenantId, branch.id, l.copy.titleId, l.borrower.student, l.issued, loanIds[firstHistory], LABEL],
      );
      holds.push(r.rows[0]!.id);
    }

    result.open = loans.filter((l) => l.returned === null).length;
    result.overdue = loans.filter((l) => l.returned === null && l.due < today).length;
    result.returned = loans.filter((l) => l.returned !== null).length;
    result.holds = holds.length;
  }

  // One copy taken out of circulation, which no seed loan holds.
  const withdrawable = copies.filter((c) => c.status === 'available' && c.title !== QUEUED_TITLE);
  const withdrawn = withdrawable[Math.floor(rand() * withdrawable.length)];
  if (withdrawn) withdrawn.status = 'withdrawn';

  for (const status of ['on_loan', 'on_hold', 'lost', 'withdrawn'] as const) {
    const ids = copies.filter((c) => c.status === status).map((c) => c.id);
    if (ids.length === 0) continue;
    await client.query(
      `UPDATE library_copy SET status = $2, status_note = $3 WHERE id = ANY($1::uuid[])`,
      [ids, status, status === 'withdrawn' ? 'Water damaged: the spine has split' : null],
    );
  }
  return { ...result, ...(await seedRacks(client, tenantId, branch.id)) };
}

// -------------------------------------------------------------- the school

export async function seedLibrary(client: PoolClient, slug: string): Promise<CampusResult[]> {
  const school = await client.query<{ id: string }>('SELECT id FROM tenant WHERE slug = $1', [slug]);
  if (!school.rows[0]) throw new Error(`No school with the slug "${slug}". Run \`pnpm seed\` first, or name one that exists.`);
  const tenantId = school.rows[0].id;
  const today = (await client.query<{ d: string }>('SELECT current_date::text AS d')).rows[0]!.d;
  const branches = await client.query<{ id: string; code: string; name: string }>(
    'SELECT id, code, name FROM branch WHERE tenant_id = $1 ORDER BY code',
    [tenantId],
  );
  const results: CampusResult[] = [];
  for (const branch of branches.rows) results.push(await seedCampus(client, tenantId, branch, today));
  return results;
}

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') throw new Error('The library seed must never run against production.');
  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
  const slug = process.argv[2] ?? DEFAULT_SCHOOL;
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const results = await seedLibrary(client, slug);
    await client.query('COMMIT');
    const lines = results.map((r) =>
      r.skipped
        ? `  ${r.campus}: already has a library, left alone${r.racks ? `; put up ${r.racks} racks and shelved ${r.shelved} of its copies` : ''}`
        : `  ${r.campus}: ${r.titles} titles, ${r.copies} copies on ${r.racks} racks, ${r.open} out (${r.overdue} overdue), ${r.returned} returned, ${r.holds} holds`,
    );
    process.stdout.write(`\n  Library demo for ${slug}:\n${lines.join('\n')}\n\n`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    process.stderr.write(`\n  ${(error as Error).message}\n\n`);
    process.exit(1);
  });
}
