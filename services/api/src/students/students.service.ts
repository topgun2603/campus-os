import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService, placementWithin } from '../authz/scope.service';
import { FileStore, type ObjectStream, objectKey, tenantOf } from '../storage/storage.service';
import { recordDiscussionSeats } from '../chat/course-discussion';
import { classNumber, readDate } from './import-reading';
import {
  DETAIL_FIELDS,
  PLAIN_DETAIL_FIELDS,
  detailColumn,
  type DetailKey,
  type PlainDetailColumn,
  bloodKey,
  maskAadhaar,
  openAadhaar,
  readDetail,
  sealAadhaar,
} from './student-details';
import type {
  CreateStudent,
  DeleteStudent,
  StudentImportProblem,
  StudentImportRow,
  StudentImportResult,
  ImportStudentRow,
  ListStudentsQuery,
  StudentAdmission,
  StudentPage,
  StudentRecord,
  StudentSummary,
  UpdateStudent,
} from './students.dto';

/**
 * Everything that refers to a student and counts as history: its presence
 * keeps the student on the register. [what the person reads, table, column].
 * Names are constants, never input.
 */
const STUDENT_HISTORY: ReadonlyArray<readonly [string, string, string]> = [
  ['attendance marks', 'attendance_mark', 'student_id'],
  ['exam marks', 'exam_mark', 'student_id'],
  ['invoices', 'invoice', 'student_id'],
  ['payment mandates', 'payment_mandate', 'student_id'],
  ['certificates', 'certificate', 'student_id'],
  ['admission applications', 'admission_application', 'student_id'],
  ['homework submissions', 'homework_submission', 'student_id'],
  ['practice sets', 'practice_set', 'student_id'],
  ['practice attempts', 'practice_attempt', 'student_id'],
  ['answer sheet scans', 'answer_sheet_scan', 'student_id'],
  ['answer sheet scan purge records', 'answer_sheet_scan_purge', 'student_id'],
  ['library loans', 'library_loan', 'student_id'],
  ['stock issued', 'inventory_issue', 'student_id'],
  ['hostel stays', 'hostel_allotment', 'student_id'],
  ['consent records', 'pupil_consent', 'student_id'],
  ['awards', 'student_award', 'student_id'],
  ['alumni records', 'alumnus', 'student_id'],
  ['data requests', 'data_request', 'student_id'],
  ['transport boardings', 'transport_boarding', 'student_id'],
  ['transport not-riding notices', 'transport_not_riding', 'student_id'],
  ['transport stop changes', 'transport_stop_change', 'student_id'],
  ['course enrolments', 'course_enrolment', 'student_id'],
  ['course access', 'course_entitlement', 'student_id'],
  ['lesson progress', 'content_progress', 'student_id'],
  ['learning days', 'learning_day', 'student_id'],
  ['course orders', 'course_order', 'for_student_id'],
  ['store orders', 'store_order', 'for_student_id'],
  ['family app links', 'guardian_link', 'student_id'],
  ['family link codes', 'guardian_link_code', 'student_id'],
  ['chat seats', 'chat_channel_member', 'on_behalf_of_student_id'],
];

/**
 * Setup made at admission, deleted with a mistaken entry. guardian_link and its
 * codes are not here: the app role cannot delete them (a link is revoked, never
 * removed), so one that exists is history.
 */
const STUDENT_SETUP = [
  'student_guardian',
  'transport_assignment',
] as const;

/**
 * Carries an import's verdict back out through a rolled-back transaction.
 *
 * Thrown rather than returned, because throwing is what makes `mutate` unwind -
 * which is the point. A dry run has to run the real inserts to find out what
 * the real inserts would say, and then must leave nothing behind.
 */
class ImportUnwound extends Error {
  constructor(readonly result: StudentImportResult) {
    super('import unwound');
    this.name = 'ImportUnwound';
  }
}

const DEFAULT_PAGE_SIZE = 50;

/**
 * How each sort key becomes an ORDER BY, and nothing else does.
 *
 * A lookup rather than interpolation: the query parameter is validated against
 * the same closed list in the DTO, and this is the second lock on the same
 * door. Every one ends in `s.id` so a page boundary never falls in the middle
 * of two students who sort the same - which is how a name appears on page one
 * and again on page two.
 */
const ORDER: Record<string, (direction: string) => string> = {
  name: (d) => `s.full_name ${d}, s.id`,
  admissionNo: (d) => `s.admission_no ${d}, s.id`,
  class: (d) => `c.ordinal ${d} NULLS LAST, sec.name ${d} NULLS LAST, s.full_name, s.id`,
};

/** The school's own order: year group, then section, then name. */
const DEFAULT_ORDER = 'c.ordinal NULLS LAST, sec.name NULLS LAST, s.full_name, s.id';

/**
 * The columns a field mask can withhold, and what they are called in the API.
 *
 * The health fields and Aadhaar joined with S4-API-97; the matrix denies them
 * to every role it denies the medical note. Aadhaar alone is shown masked
 * rather than removed - see StudentRecord and `details` below.
 */
const MASKABLE = {
  medical_notes: 'medicalNotes',
  counsellor_notes: 'counsellorNotes',
  blood_group: 'bloodGroup',
  allergies: 'allergies',
  aadhaar: 'aadhaar',
} as const;

/** The masked columns a roster row carries. The rest are on the record only. */
const SUMMARY_MASKED = ['medical_notes', 'counsellor_notes'] as const;

type DetailRow = Record<PlainDetailColumn, string | null> & {
  // The sealed Aadhaar (S4-API-100): opened only for a reader the mask allows.
  aadhaar_cipher: string | null;
  aadhaar_last4: string | null;
  branch_id: string;
  campus_name: string;
  date_of_birth: string | null;
  gender: string | null;
  enrolled_on: string;
};

interface Row {
  id: string;
  admission_no: string;
  full_name: string;
  status: string;
  class_name: string | null;
  section_name: string | null;
  medical_notes: string | null;
  counsellor_notes: string | null;
  photo_updated_at: Date | null;
  total: string;
}

/**
 * The first endpoint that uses all of it at once.
 *
 * Three narrowings apply to one list, and they are not interchangeable:
 *
 *   Row level security decides which school's students exist at all.
 *   Row scope decides which of that school's students this person reaches.
 *   The field mask decides which columns of those students they see.
 *
 * The first is the database's. The second and third are asked for here, and
 * both are applied in the query rather than after it - filtering in JavaScript
 * would mean the count is wrong and the page is short.
 */
@Injectable()
export class StudentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly scope: ScopeService,
    private readonly files: FileStore,
  ) {}

  async list(tenantId: string, userId: string, query: ListStudentsQuery): Promise<StudentPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;

    const [access, studentScope] = await Promise.all([
      this.permissions.accessTo({ tenantId, userId, module: 'student_records' }),
      this.scope.studentScope(tenantId, userId),
    ]);

    // The guard has already refused a caller with no permission, so this is
    // defensive - and defensively returns nothing rather than everything.
    const denied = new Set(access?.deniedFields ?? Object.keys(MASKABLE));

    const filter = this.scope.studentFilter(studentScope, userId, 's');
    const params: unknown[] = [...filter.params];
    const where: string[] = [filter.sql];

    if (query.q) {
      // Matched against the two things a person actually knows: the name they
      // were told and the number on the form in front of them.
      params.push(`%${query.q}%`);
      where.push(`(s.full_name ILIKE $${params.length} OR s.admission_no ILIKE $${params.length})`);
    }
    if (query.section) {
      params.push(query.section);
      where.push(`s.section_id = $${params.length}`);
    }
    if (query.class) {
      params.push(query.class);
      where.push(`sec.class_id = $${params.length}`);
    }
    if (query.academicYear) {
      /*
       * One year's children (S4-WEB-130), and the children placed nowhere.
       *
       * A child without a section belongs to no year, and is the one the
       * office most needs to find: dropping them from every year would hide
       * them from the only screen that can place them.
       */
      params.push(query.academicYear);
      where.push(`(s.section_id IS NULL OR c.academic_year = $${params.length})`);
    }

    // Built from the lookup, never from the parameter. `direction` is one of
    // two literals rather than anything a caller sent.
    const direction = query.desc ? 'DESC' : 'ASC';
    const orderBy = query.sort ? (ORDER[query.sort]?.(direction) ?? DEFAULT_ORDER) : DEFAULT_ORDER;

    params.push(pageSize, (page - 1) * pageSize);

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<Row>(
        `SELECT s.id, s.admission_no, s.full_name, s.status,
                c.name AS class_name, sec.name AS section_name,
                s.medical_notes, s.counsellor_notes, s.photo_updated_at,
                -- Counted in the same statement as the page, so the total can
                -- never describe a different set of filters from the rows.
                count(*) OVER () AS total
           FROM student s
           LEFT JOIN section sec ON sec.id = s.section_id
           LEFT JOIN class c ON c.id = sec.class_id
          WHERE ${where.join(' AND ')}
          ORDER BY ${orderBy}
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return result.rows;
    });

    return {
      items: rows.map((row) => this.present(row, denied)),
      page,
      pageSize,
      total: rows.length ? Number(rows[0]!.total) : 0,
      withheldFields: [...denied].map((f) => MASKABLE[f as keyof typeof MASKABLE] ?? f),
    };
  }

  /**
   * Removes the withheld fields rather than blanking them.
   *
   * A null tells a client the note is empty; an absent key tells it the note is
   * not theirs to see. Those are different facts and a screen should be able to
   * say which - hence withheldFields on the page as well.
   */
  private present(row: Row, denied: ReadonlySet<string>): StudentSummary {
    const summary: StudentSummary = {
      id: row.id,
      admissionNo: row.admission_no,
      fullName: row.full_name,
      status: row.status,
      className: row.class_name,
      sectionName: row.section_name,
      // An ISO string or null. The console uses it to decide whether to ask
      // for a photograph at all, rather than firing a request per row and
      // collecting 404s for the students who have none.
      photoUpdatedAt: row.photo_updated_at ? row.photo_updated_at.toISOString() : null,
    };

    for (const column of SUMMARY_MASKED) {
      if (!denied.has(column)) summary[MASKABLE[column]] = row[column];
    }

    return summary;
  }

  /**
   * The rest of the child, masked as the notes are (S4-API-97).
   *
   * A withheld health field is left out, as a withheld note is. A withheld
   * Aadhaar is given as its last four - "XXXX-XXXX-1234" - because that is
   * what matches a card on the desk to a child, and the full number is the
   * part that needs protecting. Either way the field is named in
   * withheldFields, which is how a client tells a mask from a value.
   *
   * Aadhaar is sealed (S4-API-100). The mask is made from the stored last
   * four and the ciphertext is not touched; only a reader whose mask shows
   * the field has it opened, bound to this school and this pupil.
   */
  private details(row: DetailRow & { id: string }, denied: ReadonlySet<string>, tenantId: string) {
    const out: Record<string, string | null> = {};
    for (const field of DETAIL_FIELDS) {
      if (field.key === 'aadhaar') {
        out[field.key] = denied.has(field.column)
          ? maskAadhaar(row.aadhaar_last4)
          : row.aadhaar_cipher
            ? openAadhaar(row.aadhaar_cipher, tenantId, row.id)
            : null;
      } else if (!denied.has(field.column)) {
        out[field.key] = row[field.column];
      }
    }
    return {
      dateOfBirth: row.date_of_birth,
      gender: row.gender,
      branchId: row.branch_id,
      campusName: row.campus_name,
      enrolledOn: row.enrolled_on,
      ...out,
    } as Omit<StudentRecord, keyof StudentSummary | 'withheldFields'>;
  }

  /**
   * Refuses a write to a field this person may not read.
   *
   * `redact` takes the notes out of a response for a role whose mask hides
   * them. Without the same check on the way in, a class teacher who cannot see
   * a diagnosis can still overwrite one - the mask would be a curtain rather
   * than a lock.
   *
   * Refused rather than quietly dropped. Ignoring the field would return 200
   * and tell somebody their correction was saved when it was discarded, and a
   * medical note that silently did not save is the kind of thing a school finds
   * out about on the day it matters.
   */
  private async writableFields(tenantId: string, userId: string): Promise<ReadonlySet<string>> {
    const access = await this.permissions.accessTo({ tenantId, userId, module: 'student_records' });
    return new Set(access?.deniedFields ?? Object.keys(MASKABLE));
  }

  private refuseMasked(body: Record<string, unknown>, denied: ReadonlySet<string>): void {
    const refused = Object.entries(MASKABLE)
      .filter(([column, field]) => denied.has(column) && body[field] !== undefined)
      .map(([, field]) => field);

    if (refused.length) {
      throw new ForbiddenException(
        `Your role may not write ${refused.join(' or ')} on a student record.`,
      );
    }
  }

  /**
   * A spreadsheet full of students, all of it or none of it.
   *
   * Three decisions worth stating, because each is a thing that could sensibly
   * have gone the other way.
   *
   * ONE TRANSACTION. A file that half-imported is worse than one that did not:
   * nobody can tell which half without reading the roster against the file line
   * by line, and the natural next move - run it again - doubles whatever did
   * land. So any problem anywhere rolls the whole thing back, and the caller is
   * told every problem at once rather than the first one.
   *
   * THE DRY RUN IS THE REAL THING. `dryRun` does not take a different path; it
   * takes this one and throws at the end so the transaction unwinds. A preview
   * computed separately would be a second implementation of these rules, and
   * the drift between them shows up as an import that previewed clean and
   * failed halfway through - at which point the preview has actively lied.
   *
   * NAMES, NOT IDS. The file says "Anna Nagar Campus" and "Grade 8" / "B",
   * because that is what a school's own spreadsheet holds. Resolving those is
   * this method's job; demanding uuids would mean the school had to do a join
   * by hand before it could use the product at all.
   */
  async importStudents(
    tenantId: string,
    userId: string,
    rows: readonly ImportStudentRow[],
    dryRun: boolean,
    academicYear?: string,
  ): Promise<StudentImportResult> {
    /*
     * The mask is checked once, for the file rather than per row.
     *
     * A field somebody may not write is a field they may not write four
     * hundred times, and there is no honest way to import "the rest" of a row
     * - a student record missing the column the mask hid is a record that
     * looks complete and is not.
     */
    const denied = await this.writableFields(tenantId, userId);
    /*
     * A masked detail anywhere in the file refuses the file (S4-WEB-93), as
     * it refuses a form: a column this person may not write is not theirs to
     * write in four hundred rows either. A blank cell is not writing it.
     */
    const carried = Object.fromEntries(
      DETAIL_FIELDS.filter(({ key }) => rows.some((row) => row[key]?.trim())).map(({ key }) => [key, '']),
    );
    this.refuseMasked({ fullName: '', admissionNo: '', ...carried }, denied);

    /*
     * Nothing to do, and said without opening a transaction.
     *
     * mutate() refuses a transaction that wrote no audit_event - deliberately,
     * because a silent mutation is the thing this codebase is built to make
     * impossible. An empty file is not a mutation at all, so it must not reach
     * that check and be reported as a bug in the server.
     */
    if (rows.length === 0) return { committed: false, created: 0, rows: [], problems: [] };

    /*
     * How far this person reaches, read once for the file.
     *
     * The guard cannot ask this for an import: the rows name their places in
     * words, and only the resolution below turns "Grade 8 / B" into a
     * section. So each row is asked here, by the same rule the guard applies
     * to a direct admission (placementWithin), and a row outside reach is a
     * problem on its line like a class that does not exist.
     *
     * A problem rather than a 403 for the file, deliberately. Either way
     * nothing is written - one problem anywhere rolls the whole file back -
     * but a class teacher whose forty-row file has one child typed into the
     * wrong section needs to be told which line, and a bare refusal tells
     * them nothing they can fix. It reveals nothing either: the sections are
     * their own school's, named in the template this screen hands out.
     */
    const reach = await this.scope.studentScope(tenantId, userId);

    try {
      return await this.db.mutate(async (client, audit) => {
        const problems: StudentImportProblem[] = [];
        const note = (row: ImportStudentRow, message: string) =>
          problems.push({ line: row.line, admissionNo: row.admissionNo, message });

        /*
         * Both of these are read inside the tenant's transaction, so row level
         * security has already narrowed them to this school. Another school's
         * campus is not a campus this file can name; it reads as absent, which
         * is the same refusal a typo gets.
         */
        const branches = (
          await client.query<{ id: string; name: string; code: string }>(
            'SELECT id, name, code FROM branch ORDER BY created_at',
          )
        ).rows;

        /*
         * Sections of one year only: the year asked for, or the newest.
         *
         * A spreadsheet says "Grade 8 / B" and means one year's. Matching
         * across years would make the same two words ambiguous the moment a
         * school has two years on record, and resolving that ambiguity
         * silently is how a child lands in last year's register. Which year
         * is the screen's to say (S4-WEB-130): a school starting its records
         * from 2024-25 imports that year's roll and promotes it forward, and
         * a file read against the newest year put every child in 2026-27.
         */
        const year =
          academicYear ??
          (await client.query<{ y: string | null }>('SELECT max(academic_year) AS y FROM class')).rows[0]?.y ??
          'this year';
        const sections = (
          await client.query<{
            id: string;
            section: string;
            class_name: string;
            branch_id: string;
            academic_year: string;
          }>(
            `SELECT sec.id, sec.name AS section, c.name AS class_name,
                    c.branch_id, c.academic_year
               FROM section sec
               JOIN class c ON c.id = sec.class_id
              WHERE c.academic_year = $1`,
            [year],
          )
        ).rows;

        /*
         * The school's blood groups, so "O+" in a file is stored as the
         * list's value, as the form and the staff record store it. Read only
         * when the file has the column.
         */
        const bloodGroups = rows.some((row) => row.bloodGroup?.trim())
          ? (
              await client.query<{ value: string; label: string }>(
                `SELECT o.value, o.label
                   FROM lookup_option o JOIN lookup_list l ON l.id = o.list_id
                  WHERE l.key = 'blood_group' AND o.active
                  ORDER BY o.ordinal, o.label`,
              )
            ).rows
          : [];

        const norm = (value: string | undefined) => (value ?? '').trim().toLocaleLowerCase();

        // Duplicates inside the file itself, which the database cannot see
        // until the second one hits the unique index - by which point the
        // message names one line and not the pair.
        const seen = new Map<string, number>();

        let created = 0;
        const read: StudentImportRow[] = [];

        for (const row of rows) {
          const admissionNo = row.admissionNo.trim();
          const fullName = row.fullName.trim();

          if (!admissionNo || !fullName) {
            note(row, 'A row needs both an admission number and a name.');
            continue;
          }

          const twin = seen.get(admissionNo.toLocaleLowerCase());
          if (twin !== undefined) {
            note(row, `The same admission number is on line ${twin} of this file.`);
            continue;
          }
          seen.set(admissionNo.toLocaleLowerCase(), row.line);

          /*
           * The campus, if the row names one. Resolved before the section so
           * that a two-campus school with a Grade 6 at each can still be told
           * which of them this row means.
           */
          let named: string | undefined;
          if (row.campus?.trim()) {
            const found = branches.find(
              (b) => norm(b.name) === norm(row.campus) || norm(b.code) === norm(row.campus),
            );
            if (!found) {
              note(row, `This school has no campus called "${row.campus.trim()}".`);
              continue;
            }
            named = found.id;
          }

          /*
           * The section, if the row asks to be placed at all.
           *
           * A row with neither class nor section is not a mistake - a student
           * can be admitted before anyone decides where they sit, which is
           * exactly what a nullable section_id is for.
           */
          let sectionId: string | null = null;
          let fromSection: string | undefined;
          let placedIn = '';
          if (row.className?.trim() || row.section?.trim()) {
            // The school's own name first; then "9" or "IX" for Grade 9, when
            // only one class at the school stands for that number (S4-API-88).
            let anywhere = sections.filter((s) => norm(s.class_name) === norm(row.className));
            const number = anywhere.length === 0 ? classNumber(row.className) : null;
            if (number !== null) {
              anywhere = sections.filter((s) => classNumber(s.class_name) === number);
              const names = [...new Set(anywhere.map((s) => s.class_name))];
              if (names.length > 1) {
                note(row, `"${row.className?.trim()}" could be ${names.join(' or ')}. Write the class as the school names it.`);
                continue;
              }
            }
            // Narrowed by the campus only when the file named one. A class
            // that exists at both campuses is ambiguous without it, and one
            // that exists at a single campus is not ambiguous at all.
            const inClass = anywhere.filter((s) => !named || s.branch_id === named);
            if (row.className?.trim() && inClass.length === 0) {
              /*
               * A class the school has, at a campus the row did not name.
               * Said as the disagreement it is, rather than as "no such
               * class": the school can see Grade 9 on its own screen, and
               * the line to fix is either column. S1-API-26.
               */
              const elsewhere = [...new Set(anywhere.map((s) => s.branch_id))]
                .map((id) => branches.find((b) => b.id === id)?.name)
                .filter((name): name is string => Boolean(name));
              note(
                row,
                elsewhere.length > 0
                  ? `${row.className.trim()} is not at ${row.campus?.trim()}; this school has it at ${elsewhere.join(', ')}. A student's section has to be on the campus they are enrolled at.`
                  : `There is no class called "${row.className.trim()}" in ${year}.`,
              );
              continue;
            }

            const candidates = row.section?.trim()
              ? inClass.filter((s) => norm(s.section) === norm(row.section))
              : inClass;

            if (candidates.length === 0) {
              note(
                row,
                `${row.className?.trim()} has no section "${row.section?.trim()}". It has ${inClass
                  .map((s) => s.section)
                  .join(', ')}.`,
              );
              continue;
            }
            if (candidates.length > 1) {
              // A class named without a section, where naming one matters -
              // or the same class at two campuses with no campus column.
              const across = new Set(candidates.map((s) => s.branch_id)).size > 1;
              note(
                row,
                across
                  ? `More than one campus has a ${row.className?.trim()}, so this row has to name one.`
                  : `Which section of ${row.className?.trim()}? It has ${candidates
                      .map((s) => s.section)
                      .join(', ')}.`,
              );
              continue;
            }
            sectionId = candidates[0]?.id ?? null;
            fromSection = candidates[0]?.branch_id;
            placedIn = `${candidates[0]?.class_name ?? ''} ${candidates[0]?.section ?? ''}`.trim();
          }

          /*
           * Which campus this student is admitted to.
           *
           * Taken from the section where there is one, because a class belongs
           * to a campus and naming both is asking the school to repeat itself.
           * The first run of this demanded a campus column from every row of a
           * two-campus school even when the class already settled it, which is
           * a column somebody has to add to a file that was otherwise correct.
           */
          const branchId =
            fromSection ?? named ?? (branches.length === 1 ? branches[0]?.id : undefined);
          if (!branchId) {
            note(
              row,
              'This school has more than one campus, so a row with no class has to name one.',
            );
            continue;
          }

          // Where the row puts the child, asked as a direct admission is.
          if (!placementWithin(reach, { branchId, sectionId })) {
            note(
              row,
              sectionId
                ? `${placedIn} is not a section you may admit students to.`
                : 'You may admit students only to your own sections, so this row needs a class and section.',
            );
            continue;
          }

          /*
           * Day first, as India writes it, or ISO (S4-API-88).
           *
           * This used to refuse anything but 2014-06-12, because "06/07/2014"
           * is a different day to a US-locale export. The owner chose day-first
           * (2026-11-13): every Indian office writes 12-06-2014. A wrong read is
           * caught where it can be seen - the check step lists every row with
           * the date it read, before anything is saved.
           */
          let dateOfBirth: string | null = null;
          if (row.dateOfBirth?.trim()) {
            const value = row.dateOfBirth.trim();
            dateOfBirth = readDate(value);
            if (!dateOfBirth) {
              note(row, `Write dates day first, as 12-06-2014, or as 2014-06-12. This row has "${value}".`);
              continue;
            }
          }

          /*
           * The details (S4-WEB-93), each read as an admission reads it. All
           * of a row's problems in one sentence, so a clerk fixes the line
           * once rather than meeting its next mistake on the next check.
           */
          const detail: Partial<Record<DetailKey, string | null>> = {};
          const wrong: string[] = [];
          for (const { key } of DETAIL_FIELDS) {
            const read = readDetail(key, row[key]);
            if ('problem' in read) wrong.push(read.problem);
            else detail[key] = read.value;
          }
          if (detail.bloodGroup && bloodGroups.length > 0) {
            const given = detail.bloodGroup;
            const found = bloodGroups.find(
              (b) => norm(b.value) === norm(given) || bloodKey(b.label) === bloodKey(given),
            );
            if (found) detail.bloodGroup = found.value;
            else {
              wrong.push(
                `This school's blood groups are ${bloodGroups.map((b) => b.label).join(', ')}; this row has "${given}".`,
              );
            }
          }
          if (wrong.length > 0) {
            note(row, wrong.join(' '));
            continue;
          }
          const givenDetails = DETAIL_FIELDS.filter(({ key }) => detail[key] != null).map(({ key }) => key);

          /*
           * Sealed before the INSERT (S4-API-100), under an id chosen here,
           * because the ciphertext is bound to the pupil it belongs to. Out of
           * the try below on purpose: a missing key is the server's problem
           * (503), not a problem on this line of the file.
           */
          const studentId = randomUUID();
          const aadhaar = detail.aadhaar ? sealAadhaar(detail.aadhaar, tenantId, studentId) : null;

          try {
            // Taken before every attempt, because a failed INSERT poisons the
            // transaction and the loop has to be able to carry on checking the
            // rest of the file.
            await client.query('SAVEPOINT row_start');
            const { rows: inserted } = await client.query<{ id: string }>(
              `INSERT INTO student
                 (id, tenant_id, branch_id, admission_no, full_name, date_of_birth, gender, section_id,
                  aadhaar_cipher, aadhaar_last4,
                  ${PLAIN_DETAIL_FIELDS.map(({ column }) => column).join(', ')})
               VALUES ($1, app_current_tenant_id(), $2, $3, $4, $5, $6, $7, $8, $9,
                  ${PLAIN_DETAIL_FIELDS.map((_, i) => `$${i + 10}`).join(', ')})
               RETURNING id`,
              [
                studentId,
                branchId,
                admissionNo,
                fullName,
                dateOfBirth,
                row.gender?.trim() || null,
                sectionId,
                aadhaar?.cipher ?? null,
                aadhaar?.last4 ?? null,
                ...PLAIN_DETAIL_FIELDS.map(({ key }) => detail[key] ?? null),
              ],
            );

            const student = inserted[0];
            if (!student) {
              note(row, 'That student could not be created.');
              continue;
            }
            created += 1;
            read.push({ line: row.line, admissionNo, fullName, dateOfBirth, placedIn: placedIn || null });

            /*
             * One event per child, not one per upload.
             *
             * The trail is asked "who added this child, and when" far more
             * often than "what happened on Tuesday afternoon", and a single
             * row saying "412 students imported" cannot answer the first.
             */
            audit({
              action: 'student.created',
              entityType: 'student',
              entityId: student.id,
              // The details by name only, as an admission's are.
              after: {
                admissionNo,
                fullName,
                via: 'import',
                ...(givenDetails.length ? { details: givenDetails } : {}),
              },
            });
          } catch (error) {
            const translated = translateStudent(error);
            note(
              row,
              translated instanceof Error
                ? translated.message
                : 'That student could not be created.',
            );
            await client.query('ROLLBACK TO SAVEPOINT row_start').catch(() => undefined);
          }
        }

        const result: StudentImportResult = {
          committed: !dryRun && problems.length === 0,
          created: problems.length === 0 ? created : 0,
          rows: read,
          problems,
        };

        // Both of these unwind the transaction. A dry run was never going to
        // keep anything; a file with a problem in it must not keep the rows
        // that happened to be fine.
        if (dryRun || problems.length > 0) throw new ImportUnwound(result);
        return result;
      });
    } catch (error) {
      if (error instanceof ImportUnwound) return error.result;
      throw error;
    }
  }

  /**
   * Creates a student.
   *
   * `branch_id` is taken from the body and not from the caller, because a
   * principal of a two-campus school admits to whichever campus the child is
   * joining. Row level security still decides which school, and the composite
   * foreign key still refuses a branch belonging to another tenant, so the worst
   * a wrong id can do here is fail.
   */
  async create(tenantId: string, userId: string, body: CreateStudent): Promise<StudentRecord> {
    const denied = await this.writableFields(tenantId, userId);
    this.refuseMasked(body as unknown as Record<string, unknown>, denied);

    // The detail columns, from the constant list - never from the body's keys.
    const detailValues = PLAIN_DETAIL_FIELDS.map(({ key }) => body[key] ?? null);
    const given = DETAIL_FIELDS.filter(({ key }) => body[key] != null).map(({ key }) => key);

    // The Aadhaar is sealed before anything is written (S4-API-100), bound to
    // the id the row is about to have - chosen here for that reason. Without
    // the key this is a 503 and nothing is admitted.
    const studentId = randomUUID();
    const aadhaar = body.aadhaar ? sealAadhaar(body.aadhaar, tenantId, studentId) : null;

    const id = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO student
           (id, tenant_id, branch_id, admission_no, full_name, date_of_birth, gender,
            section_id, medical_notes, counsellor_notes, aadhaar_cipher, aadhaar_last4,
            ${PLAIN_DETAIL_FIELDS.map(({ column }) => column).join(', ')})
         VALUES ($11, app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
            ${PLAIN_DETAIL_FIELDS.map((_, i) => `$${i + 12}`).join(', ')})
         RETURNING id`,
        [
          body.branchId,
          body.admissionNo,
          body.fullName,
          body.dateOfBirth ?? null,
          body.gender ?? null,
          body.sectionId ?? null,
          body.medicalNotes ?? null,
          body.counsellorNotes ?? null,
          aadhaar?.cipher ?? null,
          aadhaar?.last4 ?? null,
          studentId,
          ...detailValues,
        ],
      );

      const created = rows[0];
      if (!created) throw new ConflictException('The student could not be created.');

      audit({
        action: 'student.created',
        entityType: 'student',
        entityId: created.id,
        // The notes are deliberately not in the audit payload. An audit row is
        // read by more people than the record is, and copying a masked field
        // into it would route around the mask by another door.
        // The details likewise by name only: an address and an Aadhaar
        // number are no business of every reader of the trail.
        after: {
          admissionNo: body.admissionNo,
          fullName: body.fullName,
          ...(given.length ? { details: given } : {}),
        },
      });

      return created.id;
    }).catch((error: unknown) => {
      throw translateStudent(error);
    });

    return this.get(tenantId, userId, id);
  }

  /**
   * Amends a student.
   *
   * Absent means "leave alone". Every column is written as
   * `coalesce($n, column)` so that one statement handles any subset of fields
   * without building SQL from whichever keys happened to be present - a
   * generated SET list is how a typo in a field name becomes a silent no-op.
   */
  async update(
    tenantId: string,
    userId: string,
    id: string,
    body: UpdateStudent,
  ): Promise<StudentRecord> {
    const denied = await this.writableFields(tenantId, userId);
    this.refuseMasked(body as unknown as Record<string, unknown>, denied);

    await this.db.mutate(async (client, audit) => {
      const before = await client.query<{ full_name: string; status: string }>(
        'SELECT full_name, status FROM student WHERE id = $1',
        [id],
      );
      const was = before.rows[0];
      // Zero rows is the RLS answer for another school's student as well as for
      // one that does not exist, and those must look identical from outside.
      if (!was) throw new NotFoundException('No such student.');

      /*
       * The details (S4-API-97) cannot use coalesce: null is how a form says
       * "clear this", and an allergy that can never be removed is wrong in the
       * other direction. Each is a pair - was it sent, and to what - and the
       * SET list is built from the constant field list, never from the body's
       * keys, so the statement is the same shape whatever arrives.
       */
      const changed = DETAIL_FIELDS.filter(({ key }) => body[key] !== undefined).map(({ key }) => key);
      const detailParams = PLAIN_DETAIL_FIELDS.flatMap(({ key }) => [body[key] !== undefined, body[key] ?? null]);
      const detailSet = PLAIN_DETAIL_FIELDS.map(
        ({ column }, i) =>
          // The admission date is the one detail that is not text (S4-API-101).
          `${column} = CASE WHEN $${12 + i * 2}::boolean THEN $${13 + i * 2}::${column === 'admitted_on' ? 'date' : 'text'} ELSE ${column} END`,
      ).join(',\n                ');

      // Aadhaar the same way, as its sealed pair (S4-API-100): sealed to this
      // pupil when given, both cleared when set to null, untouched when absent.
      const aadhaarSent = body.aadhaar !== undefined;
      const aadhaar = body.aadhaar ? sealAadhaar(body.aadhaar, tenantId, id) : null;

      const { rowCount } = await client.query(
        `UPDATE student
            SET full_name        = coalesce($2, full_name),
                date_of_birth    = coalesce($3::date, date_of_birth),
                gender           = coalesce($4, gender),
                section_id       = coalesce($5::uuid, section_id),
                status           = coalesce($6, status),
                medical_notes    = coalesce($7, medical_notes),
                counsellor_notes = coalesce($8, counsellor_notes),
                aadhaar_cipher   = CASE WHEN $9::boolean THEN $10::text ELSE aadhaar_cipher END,
                aadhaar_last4    = CASE WHEN $9::boolean THEN $11::text ELSE aadhaar_last4 END,
                ${detailSet}
          WHERE id = $1`,
        [
          id,
          body.fullName ?? null,
          body.dateOfBirth ?? null,
          body.gender ?? null,
          body.sectionId ?? null,
          body.status ?? null,
          body.medicalNotes ?? null,
          body.counsellorNotes ?? null,
          aadhaarSent,
          aadhaar?.cipher ?? null,
          aadhaar?.last4 ?? null,
          ...detailParams,
        ],
      );
      if (!rowCount) throw new NotFoundException('No such student.');

      audit({
        action: body.status && body.status !== was.status ? 'student.status_changed' : 'student.amended',
        entityType: 'student',
        entityId: id,
        before: { fullName: was.full_name, status: was.status },
        after: {
          ...(body.fullName ? { fullName: body.fullName } : {}),
          ...(body.status ? { status: body.status } : {}),
          // Named, never valued: "somebody changed the medical note" is the
          // fact an audit trail owes a reader. What it now says is the
          // record's business, and the record is masked.
          ...(body.medicalNotes !== undefined ? { medicalNotes: 'changed' } : {}),
          ...(body.counsellorNotes !== undefined ? { counsellorNotes: 'changed' } : {}),
          // The details the same way: which, never what.
          ...(changed.length ? { details: changed } : {}),
        },
      });

      // A child who leaves the school leaves every course discussion with
      // them, by trigger (0052); this puts that on the record beside it.
      await recordDiscussionSeats(
        client,
        audit,
        { entityType: 'student', entityId: id },
        'a change of status at the school',
      );
    }).catch((error: unknown) => {
      throw translateStudent(error);
    });

    return this.get(tenantId, userId, id);
  }

  /**
   * Removes a student entered by mistake, with a reason.
   *
   * A student with any history is never removed: the answer says what exists
   * and the person withdraws the student instead (status `withdrawn` keeps
   * every mark, invoice and attendance row). Only setup that admission itself
   * creates - guardian links, a bus seat nobody has ridden, a photograph - goes
   * with the student. All of it in one transaction with the audit row.
   */
  async remove(id: string, body: DeleteStudent): Promise<void> {
    if (!body?.reason || body.reason.trim().length < 3) {
      throw new BadRequestException('Give a reason of at least three characters.');
    }
    let photoKey: string | null = null;
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        admission_no: string;
        full_name: string;
        status: string;
        photo_key: string | null;
        class_name: string | null;
        section_name: string | null;
      }>(
        `SELECT s.admission_no, s.full_name, s.status, s.photo_key,
                c.name AS class_name, sec.name AS section_name
           FROM student s
           LEFT JOIN section sec ON sec.id = s.section_id
           LEFT JOIN class c ON c.id = sec.class_id
          WHERE s.id = $1
          FOR UPDATE OF s`,
        [id],
      );
      const gone = rows[0];
      // Zero rows is the answer for another school's student as well as for
      // one that does not exist, and those must look identical from outside.
      if (!gone) throw new NotFoundException('No such student.');

      const counts = await client.query<{ kind: string; count: string }>(
        STUDENT_HISTORY.map(
          ([kind, table, column]) =>
            `SELECT '${kind}' AS kind, count(*) AS count FROM ${table} WHERE ${column} = $1`,
        ).join(' UNION ALL '),
        [id],
      );
      const history = counts.rows
        .map((r) => ({ kind: r.kind, count: Number(r.count) }))
        .filter((r) => r.count > 0);
      if (history.length) {
        throw new ConflictException({
          statusCode: 409,
          code: 'student_has_history',
          message: "Keep this student's records: withdraw them instead.",
          history,
        });
      }

      // Setup made at admission, child tables first. A seat on the bus is setup
      // only because the checks above found no boarding, notice or stop change
      // hanging off it.
      const setup: Record<string, number> = {};
      for (const table of STUDENT_SETUP) {
        const done = await client.query(`DELETE FROM ${table} WHERE student_id = $1`, [id]);
        if (done.rowCount) setup[table] = done.rowCount;
      }

      try {
        await client.query('DELETE FROM student WHERE id = $1', [id]);
      } catch (error) {
        // A table this list does not know yet. Refuse rather than orphan it.
        if ((error as { code?: string }).code === '23503') {
          throw new ConflictException({
            statusCode: 409,
            code: 'student_has_history',
            message: "Keep this student's records: withdraw them instead.",
            history: [],
          });
        }
        throw error;
      }

      photoKey = gone.photo_key;
      audit({
        action: 'student.deleted',
        entityType: 'student',
        entityId: id,
        summary: `${gone.full_name} (${gone.admission_no}): ${body.reason}`,
        before: {
          admissionNo: gone.admission_no,
          fullName: gone.full_name,
          status: gone.status,
          class: gone.class_name,
          section: gone.section_name,
          setupRemoved: setup,
        },
        after: { reason: body.reason },
      });
    });
    // After the commit: a missing face is worse than an orphaned file.
    if (photoKey) await this.files.remove(photoKey).catch(() => undefined);
  }

  /**
   * One student, masked the same way the list is.
   *
   * Written as a one-row list rather than a second query shape, so that a field
   * the list withholds cannot become a field the detail hands over.
   */
  /**
   * Stores a photograph and points the record at it.
   *
   * The old object is removed after the row is updated, never before. The
   * other order leaves a record naming a file that is gone if the UPDATE
   * fails, and a missing face is a worse failure than an orphaned file - the
   * file costs 40 KB and a sweep can find it later.
   */
  async setPhoto(
    tenantId: string,
    userId: string,
    id: string,
    body: Buffer,
    contentType: string,
  ): Promise<StudentRecord> {
    // Write access to the record is write access to its photograph. It is a
    // field of the student like any other, and is not separately masked: a
    // face is not a diagnosis. Whose record - reach - is the route's `row`
    // declaration, checked by the guard before this runs.
    const access = await this.permissions.accessTo({ tenantId, userId, module: 'student_records' });
    if (!access) throw new ForbiddenException('No access to student records.');

    const key = objectKey(tenantId, 'student-photo', id);
    await this.files.put(key, body, contentType);

    const previous = await this.db.mutate(async (client, audit) => {
      const before = await client.query<{ photo_key: string | null }>(
        'SELECT photo_key FROM student WHERE id = $1',
        [id],
      );
      const was = before.rows[0];
      if (!was) throw new NotFoundException('No such student.');

      await client.query(
        `UPDATE student
            SET photo_key = $2, photo_content_type = $3, photo_updated_at = now()
          WHERE id = $1`,
        [id, key, contentType],
      );

      audit({
        action: was.photo_key ? 'student.photo_replaced' : 'student.photo_added',
        entityType: 'student',
        entityId: id,
        after: { contentType, bytes: body.byteLength },
      });

      return was.photo_key;
    }).catch(async (error: unknown) => {
      // The row did not take it, so the object has no owner. Remove it rather
      // than leaving a file nothing points at.
      await this.files.remove(key).catch(() => undefined);
      throw translateStudent(error);
    });

    if (previous) await this.files.remove(previous).catch(() => undefined);
    return this.get(tenantId, userId, id);
  }

  /**
   * The photograph itself.
   *
   * Served through the API rather than as a link to the store, because a link
   * to the store is a URL that outlives the permission that produced it. Every
   * request is checked again, which is the whole reason the bucket is private.
   * Reach is the route's `row` declaration, so the guard has already refused a
   * child outside this person's grants before this runs.
   */
  async photo(
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<ObjectStream> {
    const access = await this.permissions.accessTo({ tenantId, userId, module: 'student_records' });
    if (!access) throw new ForbiddenException('No access to student records.');

    const row = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<{ photo_key: string | null }>(
        'SELECT photo_key FROM student WHERE id = $1',
        [id],
      );
      return result.rows[0];
    });

    // Row level security answers the same way for another school's student as
    // for one that does not exist, and so does this.
    if (!row?.photo_key) throw new NotFoundException('No photograph.');

    // Belt and braces over the key's own prefix: the row came from this
    // tenant's view, so a key naming another tenant means something upstream
    // is wrong and the right response is nothing at all.
    if (tenantOf(row.photo_key) !== tenantId) {
      throw new NotFoundException('No photograph.');
    }

    const object = await this.files.open(row.photo_key);
    if (!object) throw new NotFoundException('No photograph.');
    return object;
  }

  async get(tenantId: string, userId: string, id: string): Promise<StudentRecord> {
    const denied = await this.writableFields(tenantId, userId);

    const row = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<Row & DetailRow>(
        `SELECT s.id, s.admission_no, s.full_name, s.status,
                c.name AS class_name, sec.name AS section_name,
                s.medical_notes, s.counsellor_notes, s.photo_updated_at, '1' AS total,
                s.branch_id, b.name AS campus_name,
                s.date_of_birth::text AS date_of_birth, s.gender,
                -- The admission date when the school gave one (S4-API-101), else
                -- the day the record was made, on the school's calendar.
                coalesce(s.admitted_on, (s.created_at AT TIME ZONE 'Asia/Kolkata')::date)::text AS enrolled_on,
                -- The sealed Aadhaar (S4-API-100) is fetched only for a reader
                -- whose mask shows it; everyone else is given the last four.
                ${denied.has('aadhaar') ? 'NULL::text' : 's.aadhaar_cipher'} AS aadhaar_cipher, s.aadhaar_last4,
                ${PLAIN_DETAIL_FIELDS.map(({ column }) => detailColumn(column)).join(', ')}
           FROM student s
           JOIN branch b ON b.id = s.branch_id
           LEFT JOIN section sec ON sec.id = s.section_id
           LEFT JOIN class c ON c.id = sec.class_id
          WHERE s.id = $1`,
        [id],
      );
      return result.rows[0];
    });

    if (!row) throw new NotFoundException('No such student.');
    return {
      ...this.present(row, denied),
      ...this.details(row, denied, tenantId),
      withheldFields: [...denied].map(apiName),
    };
  }

  /**
   * The application this child came from, if they came from one.
   *
   * The other end of the join enrolment writes. `admission_application`
   * holds the pointer and `student` does not, so this is read backwards -
   * which is why 0031 exists, because without its index this is a
   * sequential scan on a page the office keeps open.
   *
   * A student with no application is not an error and must not read as one.
   * A school arriving on this product has a roll already, `POST /v1/students`
   * and the spreadsheet import both create children who never had an enquiry
   * form, and in the first year those are most of the school. Null, and the
   * screen simply does not draw the line.
   *
   * Behind `student_records`, not `admissions`. The question being asked is
   * about a child on the roll - somebody looking at a student record should
   * not need the admissions module to see one sentence of provenance about
   * the record they are already allowed to read.
   */
  async admission(tenantId: string, id: string): Promise<StudentAdmission | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        application_id: string;
        reference: string;
        stage: string;
        source: string | null;
        applied_on: Date;
        days_to_enrol: number;
      }>(
        `SELECT a.id AS application_id, a.reference, a.stage, a.source,
                a.created_at AS applied_on,
                /*
                 * Whole days, from the application arriving to the child
                 * being enrolled. The enrolment is the stage event rather
                 * than updated_at, which any later edit would move - and
                 * "we took five days" turning into "we took ninety" because
                 * somebody fixed a spelling is the kind of number a school
                 * quotes to a board.
                 */
                greatest(
                  0,
                  date_part(
                    'day',
                    coalesce(
                      (SELECT min(e.occurred_at) FROM admission_stage_event e
                        WHERE e.application_id = a.id AND e.to_stage = 'enrolled'),
                      a.updated_at
                    ) - a.created_at
                  )
                )::int AS days_to_enrol
           FROM admission_application a
          WHERE a.student_id = $1`,
        [id],
      );

      const row = rows[0];
      if (!row) {
        /*
         * Distinguishing "no such student" from "this student did not come
         * through admissions" needs a second query, and it is worth it: the
         * first is a broken link and the second is an ordinary Tuesday.
         */
        const exists = await client.query('SELECT 1 FROM student WHERE id = $1', [id]);
        if (exists.rowCount === 0) throw new NotFoundException('No such student.');
        return null;
      }

      return {
        applicationId: row.application_id,
        reference: row.reference,
        stage: row.stage,
        source: row.source,
        appliedOn: row.applied_on.toISOString(),
        daysToEnrol: row.days_to_enrol,
      };
    });
  }
}

const apiName = (column: string): string => MASKABLE[column as keyof typeof MASKABLE] ?? column;

/**
 * Turns the database's refusals into something a person can act on.
 *
 * The unique index on (tenant_id, admission_no) and the composite foreign keys
 * are the real guards; this only decides what the caller is told. Anything
 * unrecognised is rethrown rather than flattened into a 400, because a 400 on
 * an unknown fault sends somebody looking at their own request for a bug that
 * is ours.
 */
/**
 * The database's refusal of a section on another campus, in words. S1-API-26.
 *
 * student_section_on_its_campus (migration 0036) is the guard; reach is asked
 * before it by the route, so a caller only ever reads this about a section
 * they may place children in.
 */
const CAMPUS_MISMATCH =
  "That section is on another campus than the student's. A student sits in a section of the campus they are enrolled at.";

function translateStudent(error: unknown): unknown {
  const code = (error as { code?: string }).code;
  const constraint = (error as { constraint?: string }).constraint;

  if (code === '23505') {
    return new ConflictException('That admission number is already in use at this school.');
  }
  /*
   * Asked before the general foreign key case, because it is one: the
   * section exists, at this school, on another campus. A section at another
   * school breaks this key too, and the sentence is still true of it - so the
   * answer does not depend on which of the two keys Postgres reports first.
   */
  if (code === '23503' && constraint === 'student_section_on_its_campus') {
    return new UnprocessableEntityException(CAMPUS_MISMATCH);
  }
  if (code === '23503') {
    return new UnprocessableEntityException(
      constraint?.includes('section')
        ? 'That section does not exist at this school.'
        : 'That branch does not exist at this school.',
    );
  }
  // Only between applying 0295 and running the Aadhaar backfill: this row
  // still has its number in plain text, which no write may now leave there.
  if (code === '23514' && constraint === 'student_aadhaar_sealed_only') {
    return new ConflictException(
      'This student’s Aadhaar number is waiting to be encrypted, and the record cannot be changed until it is. ' +
        'The operator runs the Aadhaar backfill once after the upgrade.',
    );
  }
  if (code === '23514') {
    return new UnprocessableEntityException('That is not a status a student may hold.');
  }
  return error;
}

