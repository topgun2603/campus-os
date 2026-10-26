import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

export const CALENDAR_KINDS = ['holiday', 'non_working', 'exam', 'event'] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MESSAGE = (field: string) => `${field} must be YYYY-MM-DD`;

const KIND_DESCRIPTION =
  'holiday: a declared holiday. non_working: a closure that is not a holiday - rain, an ' +
  'election, a strike. Both shut the campus (schoolClosed). exam: an exam day, and event: a ' +
  'sports meet or a PTM - the school is open on both.';

export class CalendarQuery {
  @ApiPropertyOptional({
    example: '2026-06-01',
    description: 'The first day to cover. Omitted, 120 days before today at the school.',
  })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE('from') })
  from?: string;

  @ApiPropertyOptional({
    example: '2027-05-31',
    description: 'The last day to cover. Omitted, a year after today. At most two years after from.',
  })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE('to') })
  to?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'One campus. Omitted, every campus the caller belongs to. A campus they do not belong to ' +
      'narrows to nothing; it never widens anything.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class CalendarCampus {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Anna Nagar' }) name!: string;
}

export class CalendarEntry {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ enum: CALENDAR_KINDS, description: KIND_DESCRIPTION }) kind!: CalendarKind;
  @ApiProperty({ example: 'Diwali' }) title!: string;
  @ApiProperty({ type: String, nullable: true, example: 'School reopens on Monday' }) note!: string | null;
  @ApiProperty({ example: '2026-11-08', description: 'The first day, inclusive.' }) startsOn!: string;
  @ApiProperty({ example: '2026-11-10', description: 'The last day, inclusive.' }) endsOn!: string;

  @ApiProperty({
    description:
      'The campus is shut on these days (a holiday or a closure). A day it covers with no ' +
      'register is a day off, not a register nobody took.',
  })
  schoolClosed!: boolean;

  @ApiProperty({ example: '2026-10-20T09:15:00.000Z' }) updatedAt!: string;
}

export class SchoolCalendar {
  @ApiProperty({ example: '2026-06-25' }) from!: string;
  @ApiProperty({ example: '2027-10-23' }) to!: string;

  @ApiProperty({
    type: [CalendarCampus],
    description: 'The campuses this answer covers: the ones the caller belongs to, or the one asked for.',
  })
  campuses!: CalendarCampus[];

  @ApiProperty({
    type: [CalendarEntry],
    description: 'Every entry that overlaps the window, earliest first.',
  })
  entries!: CalendarEntry[];
}

export class CreateCalendarEntry {
  @ApiProperty({ format: 'uuid', description: 'The campus whose calendar this goes on.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ enum: CALENDAR_KINDS, description: KIND_DESCRIPTION })
  @IsIn(CALENDAR_KINDS)
  kind!: CalendarKind;

  @ApiProperty({ example: 'Diwali' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title!: string;

  @ApiPropertyOptional({ example: 'School reopens on Monday' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiProperty({ example: '2026-11-08' })
  @Matches(DAY, { message: DAY_MESSAGE('startsOn') })
  startsOn!: string;

  @ApiPropertyOptional({ example: '2026-11-10', description: 'Omitted, the entry is one day.' })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE('endsOn') })
  endsOn?: string;
}

export class UpdateCalendarEntry {
  @ApiPropertyOptional({ enum: CALENDAR_KINDS })
  @IsOptional()
  @IsIn(CALENDAR_KINDS)
  kind?: CalendarKind;

  @ApiPropertyOptional({ example: 'Diwali' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Null removes the note; omitted leaves it alone.',
  })
  // IsOptional lets null through, which is how a note is removed.
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiPropertyOptional({ example: '2026-11-08' })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE('startsOn') })
  startsOn?: string;

  @ApiPropertyOptional({ example: '2026-11-10' })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE('endsOn') })
  endsOn?: string;
}

export class CalendarEntryParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  entryId!: string;
}
