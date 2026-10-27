import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { Period } from './timetable.dto';

/** "2026-10-19". A day, with no time and so no time zone. */
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/** The longest range one call answers: a week, Monday to Sunday or any seven days. */
export const MY_DAY_MAX_DAYS = 7;

export class MyTimetableQuery {
  @ApiPropertyOptional({
    example: '2026-10-19',
    description: 'One day. Send this, or from and to - not both.',
  })
  @IsOptional()
  @Matches(DATE_SHAPE, { message: 'date must look like 2026-10-19' })
  date?: string;

  @ApiPropertyOptional({ example: '2026-10-19', description: 'The first day of a range, inclusive.' })
  @IsOptional()
  @Matches(DATE_SHAPE, { message: 'from must look like 2026-10-19' })
  from?: string;

  @ApiPropertyOptional({
    example: '2026-10-25',
    description: `The last day of a range, inclusive. A range covers at most ${MY_DAY_MAX_DAYS} days, both ends counted.`,
  })
  @IsOptional()
  @Matches(DATE_SHAPE, { message: 'to must look like 2026-10-25' })
  to?: string;
}

export const MY_COVER_STATUSES = ['unassigned', 'assigned'] as const;
export type MyCoverStatus = (typeof MY_COVER_STATUSES)[number];

/**
 * The cover arranged for a lesson on its day: its teacher is away.
 *
 * Only a cover that stands - a cancelled one is not here, and the lesson
 * reads as its own teacher's again.
 */
export class MyCover {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    enum: MY_COVER_STATUSES,
    enumName: 'MyCoverStatus',
    description: '"unassigned" is a gap: the teacher is away and nobody has been sent yet.',
  })
  status!: MyCoverStatus;

  @ApiProperty({ format: 'uuid', description: 'Who is away.' })
  absentStaffId!: string;

  @ApiProperty({ example: 'Ramesh Iyer' })
  absentName!: string;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  substituteStaffId!: string | null;

  @ApiProperty({ example: 'Anita Nair', nullable: true, type: String })
  substituteName!: string | null;
}

/** One lesson on one day, as the person in it will meet it. */
export class MyLesson {
  @ApiProperty({ format: 'uuid', description: 'The bell-schedule period; a period register names it.' })
  periodId!: string;

  @ApiProperty({ example: 'Period 3' })
  periodName!: string;

  @ApiProperty({ example: 3, description: 'The school’s own numbering: "periods 3 and 6".' })
  periodOrdinal!: number;

  @ApiProperty({ example: '10:50', description: 'The school’s wall clock, HH:MM.' })
  startsAt!: string;

  @ApiProperty({ example: '11:40' })
  endsAt!: string;

  @ApiProperty({ format: 'uuid', description: 'The campus it is taught at.' })
  branchId!: string;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    type: String,
    description:
      'The lesson in the weekly grid. Null only for a cover whose lesson a re-solve has since ' +
      'removed: the cover was confirmed by a person and still stands.',
  })
  timetableEntryId!: string | null;

  @ApiProperty({ format: 'uuid' })
  sectionId!: string;

  @ApiProperty({ example: '8-A', description: 'As the grid prints it.' })
  sectionLabel!: string;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  subjectId!: string | null;

  @ApiProperty({ example: 'Science', nullable: true, type: String })
  subjectName!: string | null;

  @ApiProperty({ example: 'Lab 2', nullable: true, type: String })
  room!: string | null;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    type: String,
    description:
      'Who teaches it on this day: the substitute when a cover is assigned, nobody while one ' +
      'is unassigned, otherwise the lesson’s own teacher. Null is also a gap in the grid.',
  })
  teacherStaffId!: string | null;

  @ApiProperty({ example: 'Anita Nair', nullable: true, type: String })
  teacherName!: string | null;

  @ApiProperty({
    example: false,
    description: 'The caller is taking this lesson as cover for an absent colleague. Always false for a pupil.',
  })
  covering!: boolean;

  @ApiProperty({
    type: MyCover,
    nullable: true,
    description: 'The cover arranged for this lesson on this day, when its teacher is away.',
  })
  cover!: MyCover | null;
}

export class MyTimetableDay {
  @ApiProperty({ example: '2026-10-19' })
  date!: string;

  @ApiProperty({ example: 1, description: 'ISO weekday: Monday 1, Sunday 7.' })
  dayOfWeek!: number;

  @ApiProperty({
    type: [MyLesson],
    description: 'In bell order. Empty is a day with nothing timetabled, not an error.',
  })
  lessons!: MyLesson[];
}

export const MY_TIMETABLE_AS = ['pupil', 'teacher'] as const;
export type MyTimetableAs = (typeof MY_TIMETABLE_AS)[number];

/**
 * The caller's own days: a pupil's section's lessons, or a teacher's own
 * lessons and the covers they have been sent to.
 */
export class MyTimetable {
  @ApiProperty({
    enum: MY_TIMETABLE_AS,
    enumName: 'MyTimetableAs',
    description:
      'Whose day this is: a pupil’s, by the student record that is this login’s own, or a ' +
      'teacher’s, by the staff record that is.',
  })
  as!: MyTimetableAs;

  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'Set for a pupil.' })
  studentId!: string | null;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    type: String,
    description:
      'Set for a teacher. A lesson whose teacherStaffId is not this one is the teacher’s own ' +
      'lesson being covered while they are away.',
  })
  staffId!: string | null;

  @ApiProperty({ example: '2026-10-19' })
  from!: string;

  @ApiProperty({ example: '2026-10-25' })
  to!: string;

  @ApiProperty({
    type: [Period],
    description:
      'The bell schedule the days are drawn against, breaks included, in bell order: a pupil’s ' +
      'campus’s for their year, and for a teacher every campus they teach at in the range plus ' +
      'their own. Each period names its campus.',
  })
  periods!: Period[];

  @ApiProperty({ type: [MyTimetableDay], description: 'Every day in the range, in order, empty or not.' })
  days!: MyTimetableDay[];
}

export const CHILD_HOLIDAY_KINDS = ['holiday', 'non_working', 'exam', 'event'] as const;

/** A calendar entry the child's campus has in the range. */
export class ChildHoliday {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: CHILD_HOLIDAY_KINDS, enumName: 'ChildHolidayKind' })
  kind!: (typeof CHILD_HOLIDAY_KINDS)[number];

  @ApiProperty({ example: 'Diwali' })
  title!: string;

  @ApiProperty({ example: '2026-11-08', description: 'Inclusive.' })
  startsOn!: string;

  @ApiProperty({ example: '2026-11-10', description: 'Inclusive.' })
  endsOn!: string;

  @ApiProperty({ description: 'The campus is shut: a holiday or non-working day.' })
  schoolClosed!: boolean;
}

/** A child's days: the same shape as their own phone gets, with the campus calendar beside it. */
export class ChildTimetable extends MyTimetable {
  @ApiProperty({
    type: [ChildHoliday],
    description: 'Calendar entries of the child’s campus that touch the range (S3-API-34).',
  })
  holidays!: ChildHoliday[];
}
