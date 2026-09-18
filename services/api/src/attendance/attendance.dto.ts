import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Matches,
  ValidateNested,
} from 'class-validator';

export const STATES = ['present', 'absent', 'late'] as const;
export const SOURCES = ['teacher', 'rfid', 'bus'] as const;

export class AttendanceMarkInput {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The period this marks. Omit for the day itself, which is what the register screen ' +
      'submits until the timetable exists.',
  })
  @IsOptional()
  @IsUUID()
  periodId?: string;

  @ApiProperty({ enum: STATES })
  @IsIn(STATES)
  state!: (typeof STATES)[number];

  @ApiProperty({
    example: '2026-09-07T09:12:00.000Z',
    description:
      "When the device says it was marked. Recorded and never trusted: it is a phone's " +
      'clock, nothing is ordered by it, and a teacher disputing a record needs to see ' +
      'what their own device claimed.',
  })
  @IsISO8601()
  clientTs!: string;

  @ApiProperty({
    example: 'roster-9b-2026-09-07-asha',
    description:
      'What the device calls this mark. Stable across retries of the same mark, so a ' +
      'replay can be told from a correction. It is not what prevents the duplicate - one ' +
      'student, one day, one period is one row whatever key arrives.',
  })
  @IsString()
  @MaxLength(200)
  idempotencyKey!: string;

  @ApiPropertyOptional({
    example: 'Sick — parent telephoned',
    description:
      "Why the mark is what it is, in the teacher's words. Absent leaves whatever note the " +
      'row already had, so a correction to the state alone does not silently erase the ' +
      'reason somebody typed beside it. An empty string clears it.',
  })
  @IsOptional()
  @IsString()
  // The same 280 the CHECK constraint enforces, so a refusal is a message
  // about the field rather than a constraint name.
  @MaxLength(280)
  note?: string;
}

export class DayRegisterQuery {
  @ApiProperty({ example: '2026-09-18', format: 'date', description: 'The day to read.' })
  @IsISO8601()
  date!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'One section. Omitted, every student this person reaches.',
  })
  @IsOptional()
  @IsUUID()
  sectionId?: string;
}

/** One student's mark as it stands, for the register to open onto. */
export class MarkedStudent {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ enum: STATES })
  state!: string;

  @ApiPropertyOptional({ description: 'The remark beside the mark, or null.' })
  note?: string | null;

  @ApiProperty({
    description: 'Who recorded it. A bus feed and a teacher are not the same authority.',
  })
  source!: string;
}

export class DayRegister {
  @ApiProperty({ example: '2026-09-18', format: 'date' })
  date!: string;

  @ApiProperty({
    type: [MarkedStudent],
    description:
      'Only students with a mark. A student absent from this list has not been marked, which ' +
      'is a different fact from being marked present.',
  })
  marks!: MarkedStudent[];
}

export class SubmitAttendanceBatch {
  @ApiProperty({
    example: '2026-09-07',
    description: 'The day this register is for, not the day it was sent.',
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date!: string;

  @ApiPropertyOptional({
    enum: SOURCES,
    default: 'teacher',
    description:
      'Who is claiming this. teacher beats rfid beats bus: a gate reader saying a child ' +
      'arrived does not overrule the person who looked at the room.',
  })
  @IsOptional()
  @IsIn(SOURCES)
  source?: (typeof SOURCES)[number];

  @ApiProperty({
    type: [AttendanceMarkInput],
    description: 'One entry per student. A student may appear once.',
  })
  @IsArray()
  @ArrayNotEmpty()
  // A register is a class, and no class is a thousand children. The cap is what
  // stops one request from holding a connection open across a whole school.
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => AttendanceMarkInput)
  marks!: AttendanceMarkInput[];
}

export class AttendanceMarkResult {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  periodId?: string | null;

  @ApiProperty({
    enum: ['created', 'updated', 'unchanged', 'refused'],
    description:
      'created: there was no mark. updated: there was one and it changed. unchanged: the ' +
      'same mark arrived again, which is what a replay is. refused: a lower-ranked source ' +
      'did not overrule a higher one - normal for a bus feed, not an error.',
  })
  outcome!: 'created' | 'updated' | 'unchanged' | 'refused';
}

export class AttendanceBatchResult {
  @ApiProperty({ example: '2026-09-07' })
  date!: string;

  @ApiProperty({ example: 38 })
  created!: number;

  @ApiProperty({ example: 1 })
  updated!: number;

  @ApiProperty({
    example: 0,
    description: 'Replays. A device that retries because it never saw our reply lands here.',
  })
  unchanged!: number;

  @ApiProperty({ example: 0 })
  refused!: number;

  @ApiProperty({
    type: [AttendanceMarkResult],
    description:
      'One per submitted mark, in the order submitted, so a device can clear exactly what ' +
      'was accepted rather than clearing its whole queue on a 200.',
  })
  results!: AttendanceMarkResult[];
}
