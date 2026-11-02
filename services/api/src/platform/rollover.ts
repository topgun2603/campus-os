import { BadRequestException, Controller, Get, Injectable, Query, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { DatabaseService } from '../database/database.service';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';

/**
 * Academic year rollover (owner, 2026-11-02, S4-PLT-28).
 *
 * Every school moves to the next year in April or June, and that is the
 * season the support line rings. Per school: whether next year's classes
 * exist, how many children have moved into them, and what is holding the
 * rest - children in no section, fees outstanding for the year closing.
 */
export const DONE_AT = 0.95;
export type RolloverState = 'not_started' | 'classes_ready' | 'in_progress' | 'done' | 'no_students';

export class RolloverSchool {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['not_started', 'classes_ready', 'in_progress', 'done', 'no_students'] }) state!: RolloverState;
  @ApiProperty() classesNow!: number;
  @ApiProperty() classesNext!: number;
  @ApiProperty() sectionsNext!: number;
  @ApiProperty({ description: 'Enrolled children.' }) enrolled!: number;
  @ApiProperty({ description: 'Already in a next-year section.' }) moved!: number;
  @ApiProperty({ description: 'Still in a section of the year closing.' }) waiting!: number;
  @ApiProperty({ description: 'In no section at all.' }) unplaced!: number;
  @ApiProperty({ description: 'Children with fees outstanding for the year closing.' }) owing!: number;
  @ApiProperty({ description: '0 to 1: moved over enrolled.' }) share!: number;
  @ApiProperty({ type: [String], description: 'What holds it, in words; empty when nothing does.' }) blockers!: string[];
  @ApiProperty({ nullable: true, type: String, format: 'date-time', description: "When next year's first class was made." }) startedAt!: string | null;
}

export class RolloverCounts {
  @ApiProperty() not_started!: number;
  @ApiProperty() classes_ready!: number;
  @ApiProperty() in_progress!: number;
  @ApiProperty() done!: number;
  @ApiProperty() no_students!: number;
}

export class RolloverBoard {
  @ApiProperty({ example: '2026-27' }) year!: string;
  @ApiProperty({ example: '2027-28' }) nextYear!: string;
  @ApiProperty({ format: 'date', description: 'The day the next year begins (1 April).' }) nextYearStarts!: string;
  @ApiProperty({ description: 'Days until then; negative once it has begun.' }) daysToNextYear!: number;
  @ApiProperty({ type: RolloverCounts, description: 'Schools per state.' }) counts!: RolloverCounts;
  @ApiProperty() childrenMoved!: number;
  @ApiProperty() childrenEnrolled!: number;
  @ApiProperty({ type: [RolloverSchool], description: 'Furthest behind first.' }) items!: RolloverSchool[];
}

interface Row {
  id: string;
  name: string;
  classes_now: string;
  classes_next: string;
  sections_next: string;
  enrolled: string;
  in_next: string;
  in_now: string;
  unplaced: string;
  owing: string;
  first_next_class_at: Date | null;
}

/** The academic year a day falls in: April to March, as '2026-27'. */
export function academicYearOf(d: Date): string {
  const ist = new Date(d.getTime() + 5.5 * 3_600_000);
  const start = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function nextYearOf(year: string): string {
  const start = Number(year.slice(0, 4)) + 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function rolloverFor(r: Row, nextYear: string, closing: string): RolloverSchool {
  const n = (v: string) => Number(v);
  const enrolled = n(r.enrolled);
  const moved = n(r.in_next);
  const share = enrolled ? moved / enrolled : 0;
  const classesNext = n(r.classes_next);
  const state: RolloverState =
    enrolled === 0 ? 'no_students' : share >= DONE_AT ? 'done' : moved > 0 ? 'in_progress' : classesNext > 0 ? 'classes_ready' : 'not_started';
  const blockers: string[] = [];
  if (state !== 'done' && state !== 'no_students') {
    if (classesNext === 0) blockers.push(`No classes made for ${nextYear}`);
    else if (n(r.sections_next) === 0) blockers.push(`${nextYear} has classes but no sections`);
    if (n(r.unplaced) > 0) blockers.push(`${n(r.unplaced)} children in no section`);
    if (n(r.owing) > 0) blockers.push(`${n(r.owing)} children owe fees for ${closing}`);
  }
  return {
    id: r.id,
    name: r.name,
    state,
    classesNow: n(r.classes_now),
    classesNext,
    sectionsNext: n(r.sections_next),
    enrolled,
    moved,
    waiting: n(r.in_now),
    unplaced: n(r.unplaced),
    owing: n(r.owing),
    share,
    blockers,
    startedAt: r.first_next_class_at?.toISOString() ?? null,
  };
}

const ORDER: RolloverState[] = ['not_started', 'classes_ready', 'in_progress', 'done', 'no_students'];

@Injectable()
export class RolloverService {
  constructor(private readonly db: DatabaseService) {}

  async board(yearRaw?: string, now: Date = new Date()): Promise<RolloverBoard> {
    const year = yearRaw ?? academicYearOf(now);
    if (!/^\d{4}-\d{2}$/.test(year) || (Number(year.slice(0, 4)) + 1) % 100 !== Number(year.slice(5))) {
      throw new BadRequestException('year is an academic year, as 2026-27.');
    }
    const nextYear = nextYearOf(year);
    const rows = await this.db.withCurrentTenant(async (client) =>
      (await client.query<Row>('SELECT * FROM app_platform_rollover($1, $2)', [year, nextYear])).rows,
    );
    const items = rows
      .map((r) => rolloverFor(r, nextYear, year))
      .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.share - b.share || b.enrolled - a.enrolled);
    const starts = `${nextYear.slice(0, 4)}-04-01`;
    const today = academicDay(now);
    return {
      year,
      nextYear,
      nextYearStarts: starts,
      daysToNextYear: Math.round((Date.parse(`${starts}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000),
      counts: Object.fromEntries(ORDER.map((s) => [s, items.filter((i) => i.state === s).length])) as unknown as RolloverCounts,
      childrenMoved: items.reduce((n, i) => n + i.moved, 0),
      childrenEnrolled: items.reduce((n, i) => n + i.enrolled, 0),
      items,
    };
  }
}

const academicDay = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/rollover', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class RolloverController {
  constructor(private readonly rollover: RolloverService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getRolloverBoard',
    summary: "Per school: next year's classes, how many children have moved into them, and what holds the rest",
    description: 'year is the one closing, as 2026-27; the current academic year (April to March, India) when left out.',
  })
  @ApiQuery({ name: 'year', required: false, type: String })
  @ApiOkResponse({ type: RolloverBoard })
  @ApiBadRequestResponse({ description: 'Not an academic year.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  get(@Query('year') year?: string): Promise<RolloverBoard> {
    return this.rollover.board(year);
  }
}
