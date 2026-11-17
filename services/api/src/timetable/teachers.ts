import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { RequirePermission } from '../authz/permission.decorator';
import { DatabaseService } from '../database/database.service';

/**
 * Who can teach what, and how much of the week a teacher may be given
 * (owner, 2026-11-03, S4-API-50).
 *
 * The timetable creator asks the solver to choose a section's teacher from
 * everyone who can teach the subject, inside each teacher's caps. These routes
 * hold those two facts: the subjects a teacher may take (teacher_subject) and
 * the caps the school sets for the year (teacher_load) - periods a week, and
 * optionally a day and in a row. Both change whenever the school says; the
 * next solve reads them as they are.
 *
 * S4-API-89 adds the classes a teacher takes (teacher_class): a physics teacher
 * for Grades 11 and 12 is not offered Grade 3. An empty list is "any class",
 * so a school that never narrows anyone keeps the timetable it had.
 *
 * Reading is student_records:R and writing roles_audit:W, the timetable's own
 * two cells (timetable.controller.ts says why), each checked against the
 * campus named in the request.
 */
const YEAR_SHAPE = /^\d{4}-\d{2}$/;

export class TeacherQuery {
  @ApiProperty({ format: 'uuid' }) @IsUUID() branchId!: string;
  @ApiProperty({ example: '2026-27' })
  @Matches(YEAR_SHAPE, { message: 'academicYear must look like 2026-27' })
  academicYear!: string;
}

export class TimetableSubject {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'PHY' }) code!: string;
  @ApiProperty({ example: 'Physics' }) name!: string;
}

export class TimetableClass {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Grade 8' }) name!: string;
  @ApiProperty({ example: 8, description: 'School order: the lowest class first.' }) ordinal!: number;
}

export class TeacherLoad {
  @ApiProperty({ format: 'uuid' }) staffId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String }) designation!: string | null;
  @ApiProperty({ nullable: true, type: String, description: 'The staff category: teaching, administration, support and so on.' })
  category!: string | null;
  @ApiProperty({
    nullable: true,
    type: String,
    example: 'Physics',
    description: 'The staff department, beside the designation a clue to the subjects they teach (S4-WEB-123).',
  })
  department!: string | null;
  @ApiProperty({ type: [String], description: 'Subjects this teacher may take, this year at this campus.' })
  subjectIds!: string[];
  @ApiProperty({
    type: [String],
    description: 'Classes this teacher takes, this year at this campus. Empty means any class.',
  })
  classIds!: string[];
  @ApiProperty({ nullable: true, type: Number, description: 'Periods a week at most; null is no cap but the week.' })
  maxPerWeek!: number | null;
  @ApiProperty({ nullable: true, type: Number }) maxPerDay!: number | null;
  @ApiProperty({ nullable: true, type: Number, description: 'Periods in a row without a free one.' })
  maxConsecutive!: number | null;
  @ApiProperty({ description: 'Periods the current grid gives this teacher in a week.' }) scheduledPerWeek!: number;
}

export class TeacherLoadList {
  @ApiProperty({ type: [TeacherLoad] }) items!: TeacherLoad[];
  @ApiProperty({ type: [TimetableSubject], description: 'The campus’s subjects this year, to choose from.' })
  subjects!: TimetableSubject[];
  @ApiProperty({ type: [TimetableClass], description: 'The campus’s classes this year in school order, to choose from.' })
  classes!: TimetableClass[];
}

export class SetTeacherLoad extends TeacherQuery {
  @ApiProperty({ type: [String], description: 'The whole list: subjects left out are taken away.' })
  @IsArray()
  @ArrayMaxSize(60)
  @IsUUID('all', { each: true })
  subjectIds!: string[];

  @ApiPropertyOptional({
    type: [String],
    description:
      'The whole list of classes the teacher takes: classes left out are taken away, an empty list means any class. Left out of the request, the classes stay as they are.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @IsUUID('all', { each: true })
  classIds?: string[];

  @ApiPropertyOptional({ nullable: true, type: Number, minimum: 0, maximum: 84, description: 'null removes the caps.' })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(84)
  maxPerWeek?: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, minimum: 1, maximum: 12 })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  maxPerDay?: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, minimum: 1, maximum: 12 })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  maxConsecutive?: number | null;
}

interface Row {
  staff_id: string;
  name: string;
  designation: string | null;
  category: string | null;
  department: string | null;
  subject_ids: string[];
  class_ids: string[];
  max_per_week: number | null;
  max_per_day: number | null;
  max_consecutive: number | null;
  scheduled: number;
}

const toLoad = (r: Row): TeacherLoad => ({
  staffId: r.staff_id,
  name: r.name,
  designation: r.designation,
  category: r.category,
  department: r.department,
  subjectIds: r.subject_ids,
  classIds: r.class_ids,
  maxPerWeek: r.max_per_week,
  maxPerDay: r.max_per_day,
  maxConsecutive: r.max_consecutive,
  scheduledPerWeek: Number(r.scheduled),
});

/** Every teacher at the campus with their subjects, caps and what the grid gives them now. */
const LOADS = `
  SELECT st.id AS staff_id, st.full_name AS name, st.designation, st.category, st.department,
         COALESCE(ARRAY(SELECT ts.subject_id::text FROM teacher_subject ts
                         JOIN subject su ON su.id = ts.subject_id AND su.academic_year = $2
                        WHERE ts.staff_id = st.id ORDER BY ts.subject_id), '{}') AS subject_ids,
         COALESCE(ARRAY(SELECT tc.class_id::text FROM teacher_class tc
                         JOIN class c ON c.id = tc.class_id AND c.academic_year = $2
                        WHERE tc.staff_id = st.id ORDER BY tc.class_id), '{}') AS class_ids,
         tl.max_per_week, tl.max_per_day, tl.max_consecutive,
         (SELECT count(*) FROM timetable_entry e JOIN period p ON p.id = e.period_id
           WHERE e.teacher_staff_id = st.id AND p.academic_year = $2) AS scheduled
    FROM staff st
    LEFT JOIN teacher_load tl ON tl.staff_id = st.id AND tl.academic_year = $2
   WHERE st.branch_id = $1`;

@Injectable()
export class TeacherLoadService {
  constructor(private readonly db: DatabaseService) {}

  async list(query: TeacherQuery): Promise<TeacherLoadList> {
    return this.db.withCurrentTenant(async (client) => {
      // A teacher who has left keeps their history but is not offered for a new week.
      const { rows } = await client.query<Row>(`${LOADS} AND st.status <> 'left' ORDER BY st.full_name`, [
        query.branchId,
        query.academicYear,
      ]);
      const subjects = await client.query<TimetableSubject>(
        'SELECT id, code, name FROM subject WHERE branch_id = $1 AND academic_year = $2 ORDER BY name',
        [query.branchId, query.academicYear],
      );
      const classes = await client.query<TimetableClass>(
        'SELECT id, name, ordinal FROM class WHERE branch_id = $1 AND academic_year = $2 AND active ORDER BY ordinal, name',
        [query.branchId, query.academicYear],
      );
      return { items: rows.map(toLoad), subjects: subjects.rows, classes: classes.rows };
    });
  }

  async set(staffId: string, body: SetTeacherLoad): Promise<TeacherLoad> {
    const week = body.maxPerWeek ?? null;
    const day = body.maxPerDay ?? null;
    const run = body.maxConsecutive ?? null;
    if (week === null && (day !== null || run !== null)) {
      throw new BadRequestException('Set a weekly cap before a daily or in-a-row one.');
    }
    if (day !== null && week !== null && week > 0 && day > week) {
      throw new BadRequestException('A day cannot hold more periods than the week allows.');
    }
    if (run !== null && day !== null && run > day) {
      throw new BadRequestException('Periods in a row cannot exceed the periods in a day.');
    }
    const subjectIds = [...new Set(body.subjectIds)];
    const classIds = body.classIds ? [...new Set(body.classIds)] : null;

    return this.db.mutate(async (client, audit) => {
      const staff = await client.query<{ full_name: string }>(
        'SELECT full_name FROM staff WHERE id = $1 AND branch_id = $2 FOR UPDATE',
        [staffId, body.branchId],
      );
      if (!staff.rows[0]) throw new NotFoundException('No such teacher at this campus.');

      const known = await client.query<{ id: string }>(
        'SELECT id FROM subject WHERE id = ANY($1::uuid[]) AND branch_id = $2 AND academic_year = $3',
        [subjectIds, body.branchId, body.academicYear],
      );
      if (known.rows.length !== subjectIds.length) {
        throw new BadRequestException(`Every subject has to be one of this campus’s ${body.academicYear} subjects.`);
      }

      if (classIds) {
        const classes = await client.query<{ id: string }>(
          'SELECT id FROM class WHERE id = ANY($1::uuid[]) AND branch_id = $2 AND academic_year = $3',
          [classIds, body.branchId, body.academicYear],
        );
        if (classes.rows.length !== classIds.length) {
          throw new BadRequestException(`Every class has to be one of this campus’s ${body.academicYear} classes.`);
        }
      }

      const before = await client.query<Row>(`${LOADS} AND st.id = $3`, [body.branchId, body.academicYear, staffId]);

      // This year's subjects are replaced; other years' rows are other decisions.
      await client.query(
        `DELETE FROM teacher_subject ts USING subject su
          WHERE ts.staff_id = $1 AND su.id = ts.subject_id AND su.academic_year = $2`,
        [staffId, body.academicYear],
      );
      if (subjectIds.length) {
        await client.query(
          `INSERT INTO teacher_subject (tenant_id, branch_id, staff_id, subject_id)
           SELECT app_current_tenant_id(), $1, $2, unnest($3::uuid[])`,
          [body.branchId, staffId, subjectIds],
        );
      }
      if (classIds) {
        // This year's classes are replaced; other years' rows are other decisions.
        await client.query(
          `DELETE FROM teacher_class tc USING class c
            WHERE tc.staff_id = $1 AND c.id = tc.class_id AND c.academic_year = $2`,
          [staffId, body.academicYear],
        );
        if (classIds.length) {
          await client.query(
            `INSERT INTO teacher_class (tenant_id, branch_id, staff_id, class_id)
             SELECT app_current_tenant_id(), $1, $2, unnest($3::uuid[])`,
            [body.branchId, staffId, classIds],
          );
        }
      }
      if (week === null) {
        await client.query('DELETE FROM teacher_load WHERE staff_id = $1 AND academic_year = $2', [
          staffId,
          body.academicYear,
        ]);
      } else {
        await client.query(
          `INSERT INTO teacher_load (tenant_id, branch_id, staff_id, academic_year, max_per_week, max_per_day, max_consecutive)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
           ON CONFLICT (tenant_id, staff_id, academic_year) DO UPDATE
             SET max_per_week = EXCLUDED.max_per_week, max_per_day = EXCLUDED.max_per_day,
                 max_consecutive = EXCLUDED.max_consecutive, updated_at = now()`,
          [body.branchId, staffId, body.academicYear, week, day, run],
        );
      }

      const after = (await client.query<Row>(`${LOADS} AND st.id = $3`, [body.branchId, body.academicYear, staffId]))
        .rows[0] as Row;
      const caps = week === null ? 'no cap' : `${week} a week${day ? `, ${day} a day` : ''}${run ? `, ${run} in a row` : ''}`;
      const nowClasses = after.class_ids.length;
      audit({
        action: 'timetable.teacher_load_set',
        entityType: 'staff',
        entityId: staffId,
        summary: `${staff.rows[0].full_name}, ${body.academicYear}: ${subjectIds.length} subject${subjectIds.length === 1 ? '' : 's'}, ${nowClasses ? `${nowClasses} class${nowClasses === 1 ? '' : 'es'}` : 'any class'}, ${caps}`,
        before: before.rows[0] ? toLoad(before.rows[0]) : null,
        after: toLoad(after),
      });
      return toLoad(after);
    });
  }
}

@ApiTags('timetable')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'timetable/teachers', version: '1' })
export class TeacherLoadController {
  constructor(private readonly loads: TeacherLoadService) {}

  @Get()
  @RequirePermission({ module: 'student_records', level: 'R', row: { kind: 'branch', from: 'query', key: 'branchId' } })
  @ApiOperation({
    operationId: 'listTeacherLoads',
    summary: 'Every teacher at a campus: the subjects they may take, their caps, and what the grid gives them',
  })
  @ApiOkResponse({ type: TeacherLoadList })
  @ApiForbiddenResponse({ description: 'No read access, or not at this campus.' })
  list(@Query() query: TeacherQuery): Promise<TeacherLoadList> {
    return this.loads.list(query);
  }

  @Put(':staffId')
  @RequirePermission({ module: 'roles_audit', level: 'W', row: { kind: 'branch', from: 'body', key: 'branchId' } })
  @ApiOperation({
    operationId: 'setTeacherLoad',
    summary: 'Set the subjects and classes a teacher may take this year and their caps. Audited.',
    description:
      'The subject list is the whole list, and so is classIds when sent (empty: any class; left out: unchanged). maxPerWeek null removes every cap; a day or in-a-row cap needs a weekly one.',
  })
  @ApiOkResponse({ type: TeacherLoad })
  @ApiBadRequestResponse({ description: 'A subject from another campus or year, or caps that contradict.' })
  @ApiNotFoundResponse({ description: 'No such teacher at this campus.' })
  set(@Param('staffId', new ParseUUIDPipe()) staffId: string, @Body() body: SetTeacherLoad): Promise<TeacherLoad> {
    return this.loads.set(staffId, body);
  }
}
