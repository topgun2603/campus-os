import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export const EXAM_KINDS = [
  'unit_test',
  'periodic_test',
  'quarterly',
  'half_yearly',
  'annual',
  'pre_board',
  'other',
] as const;

const YEAR_SHAPE = /^\d{4}-\d{2}$/;
const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_SHAPE = /^([01]\d|2[0-3]):[0-5]\d$/;

// ------------------------------------------------------------ planning

/**
 * One exam for many classes at once: "Half-yearly, 14 to 26 September, Grades
 * 1 to 10". Each class gets its own exam and a marks-only paper for every
 * subject it takes, at the maximum, duration and pass mark given here; the
 * date sheet then sets each paper's day and corrects any that differ.
 */
export class CreateExamPlan {
  @ApiProperty({ example: 'Half-yearly' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ enum: EXAM_KINDS })
  @IsIn(EXAM_KINDS)
  kind!: string;

  @ApiProperty({ example: '2026-27' })
  @Matches(YEAR_SHAPE, { message: 'An academic year looks like 2026-27.' })
  academicYear!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'The school’s first campus when left out.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A term of the same campus and year.' })
  @IsOptional()
  @IsUUID()
  termId?: string;

  @ApiProperty({ example: '2026-09-14' })
  @IsDateString({ strict: true })
  @Matches(DAY_SHAPE, { message: 'A date looks like 2026-09-14.' })
  startsOn!: string;

  @ApiProperty({ example: '2026-09-26' })
  @IsDateString({ strict: true })
  @Matches(DAY_SHAPE, { message: 'A date looks like 2026-09-26.' })
  endsOn!: string;

  @ApiProperty({ type: [String], format: 'uuid', description: 'Classes of the campus and year.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(60)
  @IsUUID(undefined, { each: true })
  classIds!: string[];

  @ApiPropertyOptional({ example: 80, description: 'Each paper’s maximum; 100 when left out.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  totalMarks?: number;

  @ApiPropertyOptional({ example: 180, description: 'Each paper’s length in minutes; 180 when left out.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(600)
  durationMinutes?: number;

  @ApiPropertyOptional({ example: 33, description: 'Each paper’s pass mark; none when left out.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  passMarks?: number;
}

export class ExamPlanQuery {
  @ApiPropertyOptional({ example: '2026-27' })
  @IsOptional()
  @Matches(YEAR_SHAPE, { message: 'An academic year looks like 2026-27.' })
  academicYear?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  termId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

/** How far one class's exam has got: its papers, and where their marks are. */
export class ExamPlanClass {
  @ApiProperty({ format: 'uuid' }) examId!: string;
  @ApiProperty({ format: 'uuid' }) classId!: string;
  @ApiProperty({ example: 'Grade 9' }) className!: string;
  @ApiProperty({ description: 'Papers not withdrawn.' }) papers!: number;
  @ApiProperty({ description: 'Of those, how many have a day.' }) dated!: number;
  @ApiProperty({ description: 'Of those, how many are signed off - marks can be entered.' })
  published!: number;
  @ApiProperty({ description: 'Mark sheets still being entered.' }) marksEntering!: number;
  @ApiProperty({ description: 'Mark sheets submitted, awaiting sign-off.' }) marksSubmitted!: number;
  @ApiProperty({ description: 'Mark sheets signed off, not yet published.' }) marksSignedOff!: number;
  @ApiProperty({ description: 'Mark sheets published to families.' }) marksPublished!: number;
}

export class ExamPlanView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Half-yearly' }) name!: string;
  @ApiProperty({ enum: EXAM_KINDS }) kind!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) termId!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Term 1' }) termName!: string | null;
  @ApiProperty({ example: '2026-09-14' }) startsOn!: string;
  @ApiProperty({ example: '2026-09-26' }) endsOn!: string;
  @ApiProperty() createdBy!: string;
  @ApiProperty({ type: [ExamPlanClass] }) classes!: ExamPlanClass[];
}

// ------------------------------------------------------------ date sheet

export class DateSheetRow {
  @ApiProperty({ format: 'uuid' }) paperId!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ example: 'Mathematics' }) subjectName!: string;
  @ApiProperty({ example: 'A' }) setLabel!: string;
  @ApiProperty({ example: 1 }) version!: number;
  @ApiProperty({ enum: ['studio', 'marks_only'] }) source!: string;
  @ApiProperty({ enum: ['draft', 'in_review', 'signed_off'] }) status!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-09-14' }) sitsOn!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '09:30' }) startsAt!: string | null;
  @ApiProperty({ example: 180 }) durationMinutes!: number;
  @ApiProperty({ example: 80 }) totalMarks!: number;
  @ApiProperty({ type: Number, nullable: true, example: 27 }) passMarks!: number | null;
  @ApiProperty({
    enum: ['entering', 'submitted', 'signed_off', 'published'],
    nullable: true,
    type: String,
  })
  marksStatus!: string | null;
  @ApiProperty({ description: 'Its maximum and duration may still change: a draft.' })
  marksEditable!: boolean;
  @ApiProperty({ description: 'Its day, time and pass mark may still change: no sheet submitted.' })
  scheduleEditable!: boolean;
  @ApiProperty({
    description:
      'The subject is optional in exams (S4-API-120): left without a day the paper is not held, ' +
      'and the date sheet publishes without it.',
  })
  optional!: boolean;
}

export class DateSheet {
  @ApiProperty({ format: 'uuid' }) examId!: string;
  @ApiProperty({ example: 'Half-yearly' }) examName!: string;
  @ApiProperty({ format: 'uuid' }) classId!: string;
  @ApiProperty({ example: 'Grade 9' }) className!: string;
  @ApiProperty({ example: '2026-09-14' }) startsOn!: string;
  @ApiProperty({ example: '2026-09-26' }) endsOn!: string;
  @ApiProperty({ type: [DateSheetRow], description: 'In the order the subjects are listed.' })
  rows!: DateSheetRow[];
  @ApiProperty({
    type: [String],
    description: 'Days with more than one paper for this class, as a warning rather than a refusal.',
  })
  clashes!: string[];
}

export class DateSheetChange {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  paperId!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2026-09-14',
    description: 'Inside the exam’s window. Null clears it, and the time with it.',
  })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(DAY_SHAPE, { message: 'A date looks like 2026-09-14.' })
  sitsOn?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '09:30' })
  @IsOptional()
  @Matches(TIME_SHAPE, { message: 'A time looks like 09:30.' })
  startsAt?: string | null;

  @ApiPropertyOptional({ example: 180, description: 'Only while the paper is a draft.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(600)
  durationMinutes?: number;

  @ApiPropertyOptional({ example: 80, description: 'Only while the paper is a draft.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  totalMarks?: number;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 27, description: 'Null clears it.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  passMarks?: number | null;

  @ApiPropertyOptional({
    description: 'Take a draft marks-only paper off the date sheet: a subject not examined this time.',
  })
  @IsOptional()
  @IsBoolean()
  drop?: boolean;
}

export class ChangeDateSheet {
  @ApiProperty({ type: [DateSheetChange], description: 'All or nothing.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => DateSheetChange)
  rows!: DateSheetChange[];
}
