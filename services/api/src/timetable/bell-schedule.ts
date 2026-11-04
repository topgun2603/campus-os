import { BadRequestException, Body, ConflictException, Controller, Injectable, Put } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
  ApiPropertyOptional,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { RequirePermission } from '../authz/permission.decorator';
import { DatabaseService } from '../database/database.service';
import { TeacherQuery } from './teachers';
import { guarded } from './timetable.errors';
import { PeriodList } from './timetable.dto';
import { PERIOD_COLUMNS, toPeriod } from './timetable.service';

/**
 * The whole day at once (owner, 2026-11-03, S4-API-53): "the no of periods,
 * no of breaks everything should be dynamic and the time also dynamic".
 *
 * The timetable creator's first step draws a day - a start, so many periods
 * of so many minutes, breaks after this one and that one - and sends it here
 * whole. One transaction replaces the campus's bell schedule for the year, so
 * a day is never left half-moved, and one audit event records before and after.
 *
 * Lessons belong to period rows, so rows are reused rather than recreated:
 * the k-th teaching period of the new day is the k-th teaching period of the
 * old one, and so on for breaks. A period the new day has no place for is
 * removed, and if lessons are still in it the whole change is refused in words.
 * Reused rows are first parked late at night with high numbers, because the
 * schema refuses two periods that overlap or share a number even for a moment.
 */
const TIME_SHAPE = /^([01]\d|2[0-3]):[0-5]\d$/;
const KINDS = ['teaching', 'break', 'assembly', 'activity'] as const;
type Kind = (typeof KINDS)[number];

export class BellPeriod {
  @ApiProperty({ example: 'Period 1' }) @IsString() @MinLength(1) @MaxLength(60) name!: string;
  @ApiProperty({ example: '08:40' }) @Matches(TIME_SHAPE, { message: 'startsAt must be HH:MM' }) startsAt!: string;
  @ApiProperty({ example: '09:20' }) @Matches(TIME_SHAPE, { message: 'endsAt must be HH:MM' }) endsAt!: string;
  @ApiProperty({ enum: KINDS }) @IsIn(KINDS) kind!: Kind;
}

export class SetBellSchedule extends TeacherQuery {
  @ApiPropertyOptional({ description: 'Also remove the lessons in any period the new day no longer has. Without it, such a day is refused, and the refusal says how many.' })
  @IsOptional()
  @IsBoolean()
  dropLessons?: boolean;

  @ApiProperty({ type: [BellPeriod], description: 'The day in order. Numbered 1, 2, 3 in this order.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => BellPeriod)
  periods!: BellPeriod[];
}

interface Row {
  id: string;
  branch_id: string;
  academic_year: string;
  ordinal: number;
  name: string;
  starts_at: string;
  ends_at: string;
  kind: Kind;
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** What is wrong with a day, in the school's words; null when it is a day. */
export function dayProblem(periods: readonly BellPeriod[]): string | null {
  if (!periods.some((p) => p.kind === 'teaching')) return 'A day needs at least one teaching period.';
  for (const [i, p] of periods.entries()) {
    if (minutes(p.endsAt) <= minutes(p.startsAt)) return `${p.name} has to end after it starts.`;
    const next = periods[i + 1];
    if (next && minutes(next.startsAt) < minutes(p.endsAt)) {
      return `${next.name} starts at ${next.startsAt}, before ${p.name} ends at ${p.endsAt}.`;
    }
  }
  return null;
}

@Injectable()
export class BellScheduleService {
  constructor(private readonly db: DatabaseService) {}

  async set(body: SetBellSchedule): Promise<PeriodList> {
    const day = body.periods.map((p) => ({ ...p, name: p.name.trim() }));
    const problem = dayProblem(day);
    if (problem) throw new BadRequestException(problem);

    const after = await this.db.mutate(async (client, audit) => {
      const existing = (
        await client.query<Row>(
          `SELECT ${PERIOD_COLUMNS} FROM period WHERE branch_id = $1 AND academic_year = $2 ORDER BY starts_at FOR UPDATE`,
          [body.branchId, body.academicYear],
        )
      ).rows;
      const pools = {
        teaching: existing.filter((p) => p.kind === 'teaching'),
        other: existing.filter((p) => p.kind !== 'teaching'),
      };
      const reuse = day.map((p) => (p.kind === 'teaching' ? pools.teaching : pools.other).shift() ?? null);
      const left = [...pools.teaching, ...pools.other];

      if (left.length) {
        // The school has confirmed it: the lessons in a period the day no longer has go.
        if (body.dropLessons === true) {
          const { rowCount } = await client.query('DELETE FROM timetable_entry WHERE period_id = ANY($1::uuid[])', [left.map((p) => p.id)]);
          if (rowCount) {
            audit({
              action: 'timetable.lessons_dropped_with_period',
              entityType: 'branch',
              entityId: body.branchId,
              branchId: body.branchId,
              summary: `${rowCount} lesson${rowCount === 1 ? '' : 's'} removed with the periods the new day no longer has`,
              after: { periods: left.map((p) => p.name), lessons: rowCount },
            });
          }
        }
        const { rows } = await client.query<{ name: string; n: string }>(
          `SELECT p.name, count(*) AS n FROM timetable_entry e JOIN period p ON p.id = e.period_id
            WHERE e.period_id = ANY($1::uuid[]) GROUP BY p.name, p.starts_at ORDER BY p.starts_at`,
          [left.map((p) => p.id)],
        );
        const busy = rows[0];
        if (busy) {
          const teaching = day.filter((p) => p.kind === 'teaching').length;
          throw new ConflictException({
            statusCode: 409,
            reason: 'lessons_in_the_way',
            lessons: rows.reduce((sum, r) => sum + Number(r.n), 0),
            message:
            `${busy.name} has ${Number(busy.n) === 1 ? 'a lesson' : `${busy.n} lessons`} in it, and a day of ` +
              `${teaching} teaching period${teaching === 1 ? '' : 's'} has no place for it. Remove those lessons with the new day, or keep the period.`,
          });
        }
        await guarded(() => client.query('DELETE FROM period WHERE id = ANY($1::uuid[])', [left.map((p) => p.id)]));
      }

      // Parked one minute apart from 22:00 with numbers from 1000: nothing the new day uses.
      const kept = reuse.filter((r): r is Row => r !== null);
      for (const [i, r] of kept.entries()) {
        await guarded(() =>
          client.query('UPDATE period SET ordinal = $2, starts_at = $3, ends_at = $4 WHERE id = $1', [
            r.id,
            1000 + i,
            clock(22 * 60 + i),
            clock(22 * 60 + i + 1),
          ]),
        );
      }
      for (const [i, p] of day.entries()) {
        const row = reuse[i];
        await guarded(() =>
          row
            ? client.query('UPDATE period SET ordinal = $2, name = $3, starts_at = $4, ends_at = $5, kind = $6 WHERE id = $1', [
                row.id,
                i + 1,
                p.name,
                p.startsAt,
                p.endsAt,
                p.kind,
              ])
            : client.query(
                `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at, kind)
                 VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7)`,
                [body.branchId, body.academicYear, i + 1, p.name, p.startsAt, p.endsAt, p.kind],
              ),
        );
      }

      const now = (
        await client.query<Row>(
          `SELECT ${PERIOD_COLUMNS} FROM period WHERE branch_id = $1 AND academic_year = $2 ORDER BY ordinal`,
          [body.branchId, body.academicYear],
        )
      ).rows.map(toPeriod);
      const teaching = day.filter((p) => p.kind === 'teaching').length;
      audit({
        action: 'timetable.bell_schedule_set',
        entityType: 'branch',
        entityId: body.branchId,
        branchId: body.branchId,
        summary: `${body.academicYear} day: ${teaching} teaching period${teaching === 1 ? '' : 's'}, ${day.length - teaching} other, ${day[0]?.startsAt}–${day.at(-1)?.endsAt}`,
        before: existing.map(toPeriod),
        after: now,
      });
      return now;
    });
    return { items: after };
  }
}

@ApiTags('timetable')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'timetable/bell-schedule', version: '1' })
export class BellScheduleController {
  constructor(private readonly bells: BellScheduleService) {}

  @Put()
  @RequirePermission({ module: 'roles_audit', level: 'W', row: { kind: 'branch', from: 'body', key: 'branchId' } })
  @ApiOperation({
    operationId: 'setBellSchedule',
    summary: 'Replace a campus’s whole day for a year in one go: periods, breaks and times. Audited.',
    description:
      'Teaching periods keep their lessons in order (the 3rd stays the 3rd). A period with lessons the new day has ' +
      'no place for refuses the whole change.',
  })
  @ApiOkResponse({ type: PeriodList })
  @ApiBadRequestResponse({ description: 'Periods out of order, overlapping, or no teaching period.' })
  @ApiConflictResponse({ description: 'A period with lessons would go.' })
  set(@Body() body: SetBellSchedule): Promise<PeriodList> {
    return this.bells.set(body);
  }
}
