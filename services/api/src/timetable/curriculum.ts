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
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { RequirePermission } from '../authz/permission.decorator';
import { DatabaseService } from '../database/database.service';
import { TeacherQuery, TimetableSubject } from './teachers';

/**
 * How many periods a week each class takes of each subject (owner,
 * 2026-11-03, S4-API-52): the timetable creator's second step.
 *
 * The number lives on class_subject.periods_per_week, which existed since
 * 0029 with nothing to set it. A class given a number for a subject it does
 * not take yet starts taking it; clearing the number (null) keeps the subject
 * and drops only the count, so the solver leaves it out. Taking a subject away
 * from a class altogether stays on the academic screen, where it always was.
 *
 * A section can differ from its class (owner, 2026-11-16, S4-API-112): not
 * take one of the class's subjects, or take it a different number of periods
 * a week. Those exceptions are section_subject rows (0307); a section with
 * none follows its class. Saving a class "for all sections" clears the
 * exceptions for the subjects it names.
 *
 * Read at student_records:R and written at roles_audit:W against the campus,
 * like the rest of the timetable.
 */
export class CurriculumClass {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Grade 8' }) name!: string;
  @ApiProperty({ description: 'Sections in it: each one takes the whole curriculum.' }) sections!: number;
}

export class CurriculumSection {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) classId!: string;
  @ApiProperty({ example: 'A' }) name!: string;
}

export class SectionCurriculumCell {
  @ApiProperty({ format: 'uuid' }) sectionId!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ description: 'False: the section does not take this subject of its class.' }) taken!: boolean;
  @ApiProperty({ nullable: true, type: Number, description: 'The section’s own periods a week; null when not taken.' })
  periodsPerWeek!: number | null;
}

export class CurriculumCell {
  @ApiProperty({ format: 'uuid' }) classId!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ nullable: true, type: Number, description: 'Null: taken, but no weekly count yet.' })
  periodsPerWeek!: number | null;
}

export class Curriculum {
  @ApiProperty({ type: [CurriculumClass] }) classes!: CurriculumClass[];
  @ApiProperty({ type: [TimetableSubject] }) subjects!: TimetableSubject[];
  @ApiProperty({ type: [CurriculumCell] }) cells!: CurriculumCell[];
  @ApiProperty({ type: [CurriculumSection], description: 'Active sections, in class order.' })
  sections!: CurriculumSection[];
  @ApiProperty({
    type: [SectionCurriculumCell],
    description: 'Only where a section differs from its class; every other section follows the class.',
  })
  sectionCells!: SectionCurriculumCell[];
}

export class SetCurriculumCell {
  @ApiProperty({ format: 'uuid' }) @IsUUID() subjectId!: string;
  @ApiProperty({ nullable: true, type: Number, minimum: 1, maximum: 60 })
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  periodsPerWeek!: number | null;
}

export class SetClassCurriculum extends TeacherQuery {
  @ApiProperty({ type: [SetCurriculumCell], description: 'Only the subjects named change.' })
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => SetCurriculumCell)
  cells!: SetCurriculumCell[];

  @ApiProperty({
    required: false,
    description: 'Every section takes the subjects named as the class does: their own exceptions for them are removed.',
  })
  @IsOptional()
  @IsBoolean()
  applyToAllSections?: boolean;
}

export class SetSectionCurriculumCell {
  @ApiProperty({ format: 'uuid' }) @IsUUID() subjectId!: string;

  @ApiProperty({ description: 'False: the section does not take this subject.' })
  @IsBoolean()
  taken!: boolean;

  @ApiProperty({
    nullable: true,
    type: Number,
    minimum: 1,
    maximum: 60,
    description: 'When taken: the section’s own periods a week, or null to follow the class.',
  })
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  periodsPerWeek!: number | null;
}

export class SetSectionCurriculum extends TeacherQuery {
  @ApiProperty({ type: [SetSectionCurriculumCell], description: 'Only the subjects named change.' })
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => SetSectionCurriculumCell)
  cells!: SetSectionCurriculumCell[];
}

@Injectable()
export class CurriculumService {
  constructor(private readonly db: DatabaseService) {}

  async read(query: TeacherQuery): Promise<Curriculum> {
    return this.db.withCurrentTenant(async (client) => {
      const classes = await client.query<{ id: string; name: string; sections: string }>(
        `SELECT c.id, c.name, (SELECT count(*) FROM section s WHERE s.class_id = c.id AND s.active) AS sections
           FROM class c
          WHERE c.branch_id = $1 AND c.academic_year = $2 AND c.active
          ORDER BY c.ordinal, c.name`,
        [query.branchId, query.academicYear],
      );
      const subjects = await client.query<TimetableSubject>(
        'SELECT id, code, name FROM subject WHERE branch_id = $1 AND academic_year = $2 AND active ORDER BY ordinal, name',
        [query.branchId, query.academicYear],
      );
      const cells = await client.query<{ class_id: string; subject_id: string; periods_per_week: number | null }>(
        `SELECT cs.class_id, cs.subject_id, cs.periods_per_week
           FROM class_subject cs JOIN class c ON c.id = cs.class_id
          WHERE c.branch_id = $1 AND c.academic_year = $2`,
        [query.branchId, query.academicYear],
      );
      const sections = await client.query<{ id: string; class_id: string; name: string }>(
        `SELECT s.id, s.class_id, s.name
           FROM section s JOIN class c ON c.id = s.class_id
          WHERE c.branch_id = $1 AND c.academic_year = $2 AND c.active AND s.active
          ORDER BY c.ordinal, c.name, s.name`,
        [query.branchId, query.academicYear],
      );
      const own = await client.query<{ section_id: string; subject_id: string; taken: boolean; periods_per_week: number | null }>(
        `SELECT ss.section_id, ss.subject_id, ss.taken, ss.periods_per_week
           FROM section_subject ss JOIN class c ON c.id = ss.class_id
          WHERE c.branch_id = $1 AND c.academic_year = $2`,
        [query.branchId, query.academicYear],
      );
      return {
        classes: classes.rows.map((c) => ({ id: c.id, name: c.name, sections: Number(c.sections) })),
        subjects: subjects.rows,
        cells: cells.rows.map((r) => ({ classId: r.class_id, subjectId: r.subject_id, periodsPerWeek: r.periods_per_week })),
        sections: sections.rows.map((s) => ({ id: s.id, classId: s.class_id, name: s.name })),
        sectionCells: own.rows.map((r) => ({
          sectionId: r.section_id,
          subjectId: r.subject_id,
          taken: r.taken,
          periodsPerWeek: r.periods_per_week,
        })),
      };
    });
  }

  async set(classId: string, body: SetClassCurriculum): Promise<Curriculum> {
    const ids = body.cells.map((c) => c.subjectId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Each subject once.');

    await this.db.mutate(async (client, audit) => {
      const klass = await client.query<{ name: string }>(
        'SELECT name FROM class WHERE id = $1 AND branch_id = $2 AND academic_year = $3 FOR UPDATE',
        [classId, body.branchId, body.academicYear],
      );
      if (!klass.rows[0]) throw new NotFoundException('No such class at this campus in that year.');
      if (ids.length) {
        const known = await client.query('SELECT id FROM subject WHERE id = ANY($1::uuid[]) AND branch_id = $2 AND academic_year = $3', [
          ids,
          body.branchId,
          body.academicYear,
        ]);
        if (known.rowCount !== ids.length) {
          throw new BadRequestException(`Every subject has to be one of this campus’s ${body.academicYear} subjects.`);
        }
      }
      const before = await client.query<{ subject_id: string; periods_per_week: number | null }>(
        'SELECT subject_id, periods_per_week FROM class_subject WHERE class_id = $1 AND subject_id = ANY($2::uuid[])',
        [classId, ids],
      );
      /*
       * Which classes take which subjects is Academic settings' to say
       * (S4-WEB-84). This sets how many periods a pair already there gets; it
       * does not make the pair, or a number typed here would quietly add a
       * subject to a class behind the screen that owns that decision.
       */
      const taken = new Set(before.rows.map((r) => r.subject_id));
      const missing = ids.filter((id) => !taken.has(id));
      if (missing.length) {
        const names = await client.query<{ name: string }>('SELECT name FROM subject WHERE id = ANY($1::uuid[]) ORDER BY ordinal, name', [
          missing,
        ]);
        throw new BadRequestException(
          `${klass.rows[0].name} does not take ${names.rows.map((r) => r.name).join(', ')}. Tick it for the class in Academic settings first.`,
        );
      }
      for (const cell of body.cells) {
        await client.query('UPDATE class_subject SET periods_per_week = $3 WHERE class_id = $1 AND subject_id = $2', [
          classId,
          cell.subjectId,
          cell.periodsPerWeek,
        ]);
      }
      let cleared = 0;
      if (body.applyToAllSections && ids.length) {
        const gone = await client.query('DELETE FROM section_subject WHERE class_id = $1 AND subject_id = ANY($2::uuid[])', [
          classId,
          ids,
        ]);
        cleared = gone.rowCount ?? 0;
      }
      const total = body.cells.reduce((n, c) => n + (c.periodsPerWeek ?? 0), 0);
      audit({
        action: 'timetable.curriculum_set',
        entityType: 'class',
        entityId: classId,
        summary:
          `${klass.rows[0].name}: ${body.cells.length} subject${body.cells.length === 1 ? '' : 's'} set, ${total} periods a week among them` +
          (body.applyToAllSections
            ? `, for all sections${cleared ? ` (${cleared} section exception${cleared === 1 ? '' : 's'} removed)` : ''}`
            : ''),
        before: Object.fromEntries(before.rows.map((r) => [r.subject_id, r.periods_per_week])),
        after: Object.fromEntries(body.cells.map((c) => [c.subjectId, c.periodsPerWeek])),
      });
    });
    return this.read(body);
  }

  /**
   * One section's exceptions to its class. A cell that ends up saying what
   * the class says - taken, at the class's count or with no count of its own -
   * removes the exception rather than storing a copy, so a later change to
   * the class still reaches the section.
   */
  async setSection(sectionId: string, body: SetSectionCurriculum): Promise<Curriculum> {
    const ids = body.cells.map((c) => c.subjectId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Each subject once.');

    await this.db.mutate(async (client, audit) => {
      const found = await client.query<{ class_id: string; label: string }>(
        `SELECT s.class_id, c.name || '-' || s.name AS label
           FROM section s JOIN class c ON c.id = s.class_id
          WHERE s.id = $1 AND c.branch_id = $2 AND c.academic_year = $3
          FOR UPDATE OF s`,
        [sectionId, body.branchId, body.academicYear],
      );
      const section = found.rows[0];
      if (!section) throw new NotFoundException('No such section at this campus in that year.');

      const plan = await client.query<{ subject_id: string; periods_per_week: number | null; name: string }>(
        `SELECT cs.subject_id, cs.periods_per_week, sub.name
           FROM class_subject cs JOIN subject sub ON sub.id = cs.subject_id
          WHERE cs.class_id = $1 AND cs.subject_id = ANY($2::uuid[])`,
        [section.class_id, ids],
      );
      const classPlan = new Map(plan.rows.map((r) => [r.subject_id, r]));
      const missing = ids.filter((id) => !classPlan.has(id));
      if (missing.length) {
        throw new BadRequestException(
          `The class of ${section.label} does not take ${missing.length === 1 ? 'one of these subjects' : `${missing.length} of these subjects`}. ` +
            'A section can only differ about a subject its class takes.',
        );
      }

      const before = await client.query<{ subject_id: string; taken: boolean; periods_per_week: number | null }>(
        'SELECT subject_id, taken, periods_per_week FROM section_subject WHERE section_id = $1 AND subject_id = ANY($2::uuid[])',
        [sectionId, ids],
      );
      const after: Record<string, string> = {};
      for (const cell of body.cells) {
        const klass = classPlan.get(cell.subjectId)!;
        const follows = cell.taken && (cell.periodsPerWeek === null || cell.periodsPerWeek === klass.periods_per_week);
        if (follows) {
          await client.query('DELETE FROM section_subject WHERE section_id = $1 AND subject_id = $2', [sectionId, cell.subjectId]);
          after[cell.subjectId] = 'class';
          continue;
        }
        await client.query(
          `INSERT INTO section_subject (tenant_id, branch_id, section_id, class_id, subject_id, taken, periods_per_week)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
           ON CONFLICT (tenant_id, section_id, subject_id)
           DO UPDATE SET taken = EXCLUDED.taken, periods_per_week = EXCLUDED.periods_per_week, updated_at = now()`,
          [body.branchId, sectionId, section.class_id, cell.subjectId, cell.taken, cell.taken ? cell.periodsPerWeek : null],
        );
        after[cell.subjectId] = cell.taken ? String(cell.periodsPerWeek) : 'not taken';
      }
      const dropped = body.cells.filter((c) => !c.taken).map((c) => classPlan.get(c.subjectId)!.name);
      audit({
        action: 'timetable.section_curriculum_set',
        entityType: 'section',
        entityId: sectionId,
        summary:
          `${section.label}: ${body.cells.length} subject${body.cells.length === 1 ? '' : 's'} set` +
          (dropped.length ? `, does not take ${dropped.join(', ')}` : ''),
        before: Object.fromEntries(before.rows.map((r) => [r.subject_id, r.taken ? String(r.periods_per_week) : 'not taken'])),
        after,
      });
    });
    return this.read(body);
  }
}

@ApiTags('timetable')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'timetable/curriculum', version: '1' })
export class CurriculumController {
  constructor(private readonly curriculum: CurriculumService) {}

  @Get()
  @RequirePermission({ module: 'student_records', level: 'R', row: { kind: 'branch', from: 'query', key: 'branchId' } })
  @ApiOperation({ operationId: 'getCurriculum', summary: 'Every class at a campus and the periods a week it takes of each subject' })
  @ApiOkResponse({ type: Curriculum })
  @ApiForbiddenResponse({ description: 'No read access, or not at this campus.' })
  read(@Query() query: TeacherQuery): Promise<Curriculum> {
    return this.curriculum.read(query);
  }

  @Put(':classId')
  @RequirePermission({ module: 'roles_audit', level: 'W', row: { kind: 'branch', from: 'body', key: 'branchId' } })
  @ApiOperation({
    operationId: 'setClassCurriculum',
    summary: 'Set the periods a week one class takes of the subjects named. Audited.',
    description: 'A subject the class does not take yet starts being taken; null keeps the subject and clears the count.',
  })
  @ApiOkResponse({ type: Curriculum })
  @ApiBadRequestResponse({ description: 'A subject from another campus or year, or one named twice.' })
  @ApiNotFoundResponse({ description: 'No such class at this campus in that year.' })
  set(@Param('classId', new ParseUUIDPipe()) classId: string, @Body() body: SetClassCurriculum): Promise<Curriculum> {
    return this.curriculum.set(classId, body);
  }

  @Put('sections/:sectionId')
  @RequirePermission({ module: 'roles_audit', level: 'W', row: { kind: 'branch', from: 'body', key: 'branchId' } })
  @ApiOperation({
    operationId: 'setSectionCurriculum',
    summary: 'Where one section differs from its class: a subject it does not take, or its own periods a week. Audited.',
    description: 'A cell that matches the class removes the exception, so the section follows its class again.',
  })
  @ApiOkResponse({ type: Curriculum })
  @ApiBadRequestResponse({ description: 'A subject the section’s class does not take, or one named twice.' })
  @ApiNotFoundResponse({ description: 'No such section at this campus in that year.' })
  setSection(
    @Param('sectionId', new ParseUUIDPipe()) sectionId: string,
    @Body() body: SetSectionCurriculum,
  ): Promise<Curriculum> {
    return this.curriculum.setSection(sectionId, body);
  }
}
