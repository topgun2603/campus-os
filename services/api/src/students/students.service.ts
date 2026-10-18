import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService } from '../authz/scope.service';
import { FileStore, objectKey, tenantOf } from '../storage/storage.service';
import type {
  CreateStudent,
  ListStudentsQuery,
  StudentAdmission,
  StudentPage,
  StudentRecord,
  StudentSummary,
  UpdateStudent,
} from './students.dto';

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

/** The columns a field mask can withhold, and what they are called in the API. */
const MASKABLE = {
  medical_notes: 'medicalNotes',
  counsellor_notes: 'counsellorNotes',
} as const;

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

    for (const [column, field] of Object.entries(MASKABLE)) {
      if (!denied.has(column)) {
        summary[field] = row[column as 'medical_notes' | 'counsellor_notes'];
      }
    }

    return summary;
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

    const id = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO student
           (tenant_id, branch_id, admission_no, full_name, date_of_birth, gender,
            section_id, medical_notes, counsellor_notes)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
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
        after: { admissionNo: body.admissionNo, fullName: body.fullName },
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

      const { rowCount } = await client.query(
        `UPDATE student
            SET full_name        = coalesce($2, full_name),
                date_of_birth    = coalesce($3::date, date_of_birth),
                gender           = coalesce($4, gender),
                section_id       = coalesce($5::uuid, section_id),
                status           = coalesce($6, status),
                medical_notes    = coalesce($7, medical_notes),
                counsellor_notes = coalesce($8, counsellor_notes)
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
        },
      });
    }).catch((error: unknown) => {
      throw translateStudent(error);
    });

    return this.get(tenantId, userId, id);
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
    // face is not a diagnosis.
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
   */
  async photo(
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<{ body: Buffer; contentType: string }> {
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

    const object = await this.files.get(row.photo_key);
    if (!object) throw new NotFoundException('No photograph.');
    return object;
  }

  async get(tenantId: string, userId: string, id: string): Promise<StudentRecord> {
    const denied = await this.writableFields(tenantId, userId);

    const row = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<Row>(
        `SELECT s.id, s.admission_no, s.full_name, s.status,
                c.name AS class_name, sec.name AS section_name,
                s.medical_notes, s.counsellor_notes, s.photo_updated_at, '1' AS total
           FROM student s
           LEFT JOIN section sec ON sec.id = s.section_id
           LEFT JOIN class c ON c.id = sec.class_id
          WHERE s.id = $1`,
        [id],
      );
      return result.rows[0];
    });

    if (!row) throw new NotFoundException('No such student.');
    return { ...this.present(row, denied), withheldFields: [...denied].map(apiName) };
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
function translateStudent(error: unknown): unknown {
  const code = (error as { code?: string }).code;
  const constraint = (error as { constraint?: string }).constraint;

  if (code === '23505') {
    return new ConflictException('That admission number is already in use at this school.');
  }
  if (code === '23503') {
    return new UnprocessableEntityException(
      constraint?.includes('section')
        ? 'That section does not exist at this school.'
        : 'That branch does not exist at this school.',
    );
  }
  if (code === '23514') {
    return new UnprocessableEntityException('That is not a status a student may hold.');
  }
  return error;
}

