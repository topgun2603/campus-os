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
import { CalendarEntry } from '../calendar/calendar.dto';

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
    example: 'Left at noon, dentist',
    description:
      "Why the mark is what it is, in the teacher's words - the sentence a parent rings " +
      'about. Omit it to leave whatever remark the mark already carries: a correction to ' +
      'the state alone must not erase a reason somebody typed since, and a batch that has ' +
      'been queued on a phone since this morning is exactly the submission that would ' +
      'otherwise do it. Blank is read as omitted for the same reason, so this endpoint ' +
      'cannot delete a remark - DELETE /v1/attendance/{date}/students/{studentId}/remark ' +
      'does that, and PUT on the same path sets one without touching the mark.',
  })
  @IsOptional()
  @IsString()
  // The same 280 the CHECK constraint enforces, so an over-long remark is a
  // message about the field rather than a constraint name.
  @MaxLength(280)
  note?: string;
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

export class DayRegisterQuery {
  @ApiProperty({
    example: '2026-09-07',
    description: 'The day to read. The day the register is for, not the day it was sent.',
  })
  // The same shape the batch takes. A timestamp would be accepted by an ISO
  // check and then silently truncated to a day, which is a different question
  // answered without saying so.
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'One section. Omitted, every student this person reaches - which for a class teacher ' +
      'is their own sections and for a parent is their own children.',
  })
  @IsOptional()
  @IsUUID()
  sectionId?: string;
}

/** One mark as it stands, for a register screen to open onto. */
export class MarkedStudent {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The period this marks, or null for the day itself.',
  })
  periodId?: string | null;

  @ApiProperty({ enum: STATES })
  state!: (typeof STATES)[number];

  @ApiPropertyOptional({
    description: 'The remark beside the mark, or null when there is none.',
  })
  note?: string | null;

  @ApiProperty({
    enum: SOURCES,
    description: 'Who recorded it. A bus reader and a teacher are not the same authority.',
  })
  source!: (typeof SOURCES)[number];
}

export class DayRegister {
  @ApiProperty({ example: '2026-09-07' })
  date!: string;

  @ApiProperty({
    type: [MarkedStudent],
    description:
      'Only students who have a mark. A student missing from this list has not been marked, ' +
      'which is a different fact from being marked present - and drawing them as present is ' +
      'the lie this endpoint exists to stop.',
  })
  marks!: MarkedStudent[];

  @ApiProperty({
    type: [CalendarEntry],
    description:
      'What the school calendar says about this day at the campuses in view - the section’s, ' +
      'when one is asked for, otherwise every campus the caller belongs to. An entry with ' +
      'schoolClosed means the campus was shut: a register with no marks that day is a day ' +
      'off, not a register nobody took, and a screen says so. Empty on an ordinary day.',
  })
  calendar!: CalendarEntry[];
}

export class AttendanceMarkResult {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  periodId?: string | null;

  @ApiProperty({
    enum: ['created', 'updated', 'unchanged', 'refused'],
    description:
      'created: there was no mark. updated: there was one and its state or its remark ' +
      'changed. unchanged: the ' +
      'same mark arrived again, which is what a replay is. refused: a lower-ranked source ' +
      'did not overrule a higher one - normal for a bus feed, not an error.',
  })
  outcome!: 'created' | 'updated' | 'unchanged' | 'refused';
}

/*
 * ------------------------------------------------------------- the remark alone
 *
 * A remark written on its own, without the register.
 *
 * It used to travel through the batch, which meant saving a remark also
 * recorded a mark - with whatever state the child happened to have on screen -
 * and a blank remark could never delete one, because the batch reads blank as
 * "leave it alone" for the sake of registers queued on phones. These are the
 * two writes the batch could not honestly be.
 */

/** Whose remark, and for which day. The path of both remark writes. */
export class AttendanceRemarkTarget {
  @ApiProperty({
    example: '2026-09-07',
    description: 'The day the mark is for, not the day the remark was typed.',
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;
}

/** Which mark of the day, when the day has periods. */
export class AttendanceRemarkPeriod {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The period whose mark this remark is beside. Omit for the day itself, which is what ' +
      'the register screen marks until the timetable exists - the same rule the batch uses.',
  })
  @IsOptional()
  @IsUUID()
  periodId?: string;
}

export class SetAttendanceRemark {
  @ApiProperty({
    example: 'Left at noon, dentist',
    maxLength: 280,
    description:
      "The remark, in the teacher's words. Stored trimmed. Must say something: blank is " +
      'not a way to clear a remark here - DELETE is, so that "remove it" is always a thing ' +
      'somebody asked for rather than an empty field that happened to be sent.',
  })
  @IsString()
  @MaxLength(280)
  @Matches(/\S/, { message: 'note must not be blank; DELETE the remark to remove it' })
  note!: string;
}

export const REMARK_OUTCOMES = ['added', 'changed', 'unchanged'] as const;

export class AttendanceRemark {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ example: '2026-09-07' })
  date!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The period of the mark it is beside, or null for the day itself.',
  })
  periodId?: string | null;

  @ApiProperty({ description: 'The remark now on file, trimmed.' })
  note!: string;

  @ApiProperty({
    enum: REMARK_OUTCOMES,
    description:
      'added: the mark had no remark. changed: it had a different one. unchanged: it ' +
      'already said this, which is what a retry of a save whose reply was lost looks like - ' +
      'nothing was written and nothing was added to the audit trail.',
  })
  outcome!: (typeof REMARK_OUTCOMES)[number];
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
