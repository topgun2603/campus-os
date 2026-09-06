import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import type { ClassList, ClassSummary, ListClassesQuery } from './classes.dto';

interface Row {
  class_id: string;
  class_name: string;
  academic_year: string;
  ordinal: number;
  branch_id: string;
  section_id: string;
  section_name: string;
  student_count: string;
}

/**
 * The classes a person reaches, which is what a filter chip is made of.
 *
 * S1-WEB-06 shipped without chips because nothing answered this. GET /students
 * filters by class id, but a screen cannot offer a chip for a class it has no
 * way to name - so it offered none, which was honest and useless.
 *
 * "Reaches" is the same question the student list asks, deliberately: a class
 * teacher gets their own sections, a parent the classes their children sit in,
 * a principal the school. A chip for a class whose students would all be
 * filtered away is a chip that opens an empty list, and an empty list reads as
 * a broken screen rather than as a permission.
 */
@Injectable()
export class ClassesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  async list(tenantId: string, userId: string, query: ListClassesQuery): Promise<ClassList> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    const params: unknown[] = [...filter.params];
    let year = '';
    if (query.academicYear) {
      params.push(query.academicYear);
      year = `AND c.academic_year = $${params.length}`;
    }

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<Row>(
        `SELECT c.id AS class_id, c.name AS class_name, c.academic_year, c.ordinal,
                c.branch_id, sec.id AS section_id, sec.name AS section_name,
                count(s.id) AS student_count
           FROM section sec
           JOIN class c ON c.id = sec.class_id
           -- An inner join, so a section this person reaches no student in is
           -- not offered at all. The count is of the students they reach
           -- rather than of the section roll: a chip promising forty and
           -- showing four is worse than no chip.
           JOIN student s ON s.section_id = sec.id AND ${filter.sql}
          WHERE s.status = 'enrolled' ${year}
          GROUP BY c.id, c.name, c.academic_year, c.ordinal, c.branch_id, sec.id, sec.name
          ORDER BY c.academic_year DESC, c.ordinal, sec.name`,
        params,
      );
      return result.rows;
    });

    const byClass = new Map<string, ClassSummary>();
    for (const row of rows) {
      let klass = byClass.get(row.class_id);
      if (!klass) {
        klass = {
          id: row.class_id,
          name: row.class_name,
          academicYear: row.academic_year,
          ordinal: row.ordinal,
          branchId: row.branch_id,
          sections: [],
        };
        byClass.set(row.class_id, klass);
      }
      klass.sections.push({
        id: row.section_id,
        name: row.section_name,
        // The school's own words joined, not an abbreviation of them. A chip
        // may shorten this to fit; inventing a short form here would mean two
        // names for one section.
        label: `${row.class_name} ${row.section_name}`,
        studentCount: Number(row.student_count),
      });
    }

    return { items: [...byClass.values()] };
  }
}
