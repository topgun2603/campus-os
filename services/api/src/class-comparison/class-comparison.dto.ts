import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import { MIN_OTHERS, WITHHELD } from './disclosure';
import type { Withheld } from './disclosure';

const WITHHELD_DESCRIPTION =
  'Why there is no class figure, when there is none. too_few_children: fewer than ' +
  `${MIN_OTHERS} children whose rows the caller cannot read are in it, so it would come ` +
  'close to describing one of them - this includes a caller who reaches the whole class, ' +
  'from whom it would hide nobody. no_class: the child is not in a section. ' +
  'nothing_recorded: there is nothing to compare yet. Null when the figure is shown.';

export class AttendanceComparisonQuery {
  @ApiProperty({ format: 'uuid', description: 'The child being compared.' })
  @IsUUID()
  studentId!: string;

  @ApiPropertyOptional({
    example: '2026-09',
    description:
      "A calendar month, YYYY-MM. Omitted, this month so far in the school's timezone. Whole " +
      'months only: a range a caller could slide by a day is a way to isolate one day.',
  })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be YYYY-MM' })
  month?: string;
}

export class ExamComparisonQuery {
  @ApiProperty({ format: 'uuid', description: 'The child being compared.' })
  @IsUUID()
  studentId!: string;
}

export class ChildAttendance {
  @ApiProperty({ example: 18, description: 'School days the child has a mark for in the window.' })
  daysMarked!: number;

  @ApiProperty({
    example: 17.5,
    description:
      'Days at school: present or late is a day, a day absent for some periods and not ' +
      'others is half of one - the same fold the parent app draws its calendar with.',
  })
  daysAttended!: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 97.2,
    description: 'daysAttended over daysMarked, to one place. Null when nothing is marked: no register is not 0%.',
  })
  ratePercent!: number | null;
}

export class ClassAttendance {
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  classId!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Grade 8' })
  className!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 93,
    description:
      'The class - every section of it - attended this share of the school days it was ' +
      'marked for, to a whole percent. Only days on which enough children were marked count.',
  })
  ratePercent!: number | null;

  @ApiProperty({ example: 18, description: 'How many school days the class figure covers.' })
  days!: number;

  @ApiProperty({ type: String, enum: WITHHELD, nullable: true, description: WITHHELD_DESCRIPTION })
  withheld!: Withheld | null;
}

export class AttendanceComparison {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ example: '2026-09' })
  month!: string;

  @ApiProperty({ example: '2026-09-01', description: 'The first day of the window.' })
  from!: string;

  @ApiProperty({
    example: '2026-09-30',
    description: "The last day of the window: the month's last, or today for this month.",
  })
  to!: string;

  @ApiProperty({
    example: MIN_OTHERS,
    description:
      'The fewest children whose rows the caller cannot read that a class figure may describe.',
  })
  minimumOthers!: number;

  @ApiProperty({ type: ChildAttendance })
  child!: ChildAttendance;

  @ApiProperty({
    type: ClassAttendance,
    description: 'Not `class`, which is a reserved word in two of the clients generated from this.',
  })
  wholeClass!: ClassAttendance;
}

export class ExamSubjectComparison {
  @ApiProperty({ format: 'uuid' }) examId!: string;
  @ApiProperty({ example: 'Term 1' }) examName!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ example: '2026-09-14' }) startsOn!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ example: 'Mathematics' }) subjectName!: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 78.13,
    description: "The child's own percentage, as /v1/exams/results gives it. Null when absent.",
  })
  percentage!: number | null;

  @ApiProperty() absent!: boolean;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 71,
    description:
      'The average percentage of everybody who sat this subject in this exam - the class the ' +
      'exam was set for, every section - to a whole percent. Absent children are not in it. ' +
      'Only published marks, as everywhere a parent reads.',
  })
  classAveragePercent!: number | null;

  @ApiProperty({ type: String, enum: WITHHELD, nullable: true, description: WITHHELD_DESCRIPTION })
  withheld!: Withheld | null;
}

export class ExamComparison {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ example: MIN_OTHERS })
  minimumOthers!: number;

  @ApiProperty({
    type: [ExamSubjectComparison],
    description:
      'One row per subject of every exam the child has a published result in, newest exam ' +
      'first - the same rows as /v1/exams/results, so a screen can join them on exam and subject.',
  })
  subjects!: ExamSubjectComparison[];
}
