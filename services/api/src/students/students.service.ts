import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService } from '../authz/scope.service';
import type { ListStudentsQuery, StudentPage, StudentSummary } from './students.dto';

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
                s.medical_notes, s.counsellor_notes,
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
    };

    for (const [column, field] of Object.entries(MASKABLE)) {
      if (!denied.has(column)) {
        summary[field] = row[column as 'medical_notes' | 'counsellor_notes'];
      }
    }

    return summary;
  }
}
