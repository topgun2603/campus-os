import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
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
import { GradingScaleRef } from './grading.dto';

const QUESTION_TYPES = ['mcq', 'short', 'long', 'case'] as const;
const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;

// ----------------------------------------------------------------- exams

export class ExamQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'One class’s exams.' })
  @IsOptional()
  @IsUUID()
  classId?: string;
}

export class CreateExam {
  @ApiProperty({ format: 'uuid', description: 'The class sitting it. Its campus and year are the exam’s.' })
  @IsUUID()
  classId!: string;

  @ApiProperty({ example: 'Term 2' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'Term 2', description: 'Absent for a unit test that belongs to no term.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  termLabel?: string;

  @ApiProperty({ example: '2026-09-18' })
  @IsDateString({ strict: true })
  startsOn!: string;

  @ApiProperty({ example: '2026-09-26' })
  @IsDateString({ strict: true })
  endsOn!: string;
}

export class ExamSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) classId!: string;
  @ApiProperty({ example: 'Grade 9' }) className!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ type: String, nullable: true }) termLabel!: string | null;
  @ApiProperty({ example: 'Term 2' }) name!: string;
  @ApiProperty({ example: '2026-09-18' }) startsOn!: string;
  @ApiProperty({ example: '2026-09-26' }) endsOn!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'When marks for this exam were first published, and by whom (below).',
  })
  marksPostedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) marksPostedBy!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'uuid',
    description: 'The exam plan it belongs to (S4-API-105); null for an exam made one class at a time.',
  })
  planId!: string | null;
  @ApiProperty({
    enum: ['unit_test', 'periodic_test', 'quarterly', 'half_yearly', 'annual', 'pre_board', 'other'],
    nullable: true,
    type: String,
  })
  kind!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'The academic term, when it names one.' })
  termId!: string | null;
}

export class PaperSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) examId!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ example: 'Mathematics' }) subjectName!: string;
  @ApiProperty({ example: 'A' }) setLabel!: string;
  @ApiProperty({ example: 1 }) version!: number;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) supersedesId!: string | null;
  @ApiProperty({ enum: ['draft', 'in_review', 'signed_off', 'withdrawn'] }) status!: string;
  @ApiProperty({ example: 80 }) totalMarks!: number;
  @ApiProperty({ example: 180 }) durationMinutes!: number;
  @ApiProperty({ type: String, nullable: true }) signedOffBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) signedOffAt!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-09-18' }) sealedUntil!: string | null;
  @ApiProperty({
    enum: ['entering', 'submitted', 'signed_off', 'published'],
    nullable: true,
    type: String,
    description: 'Where its marks are. Null until the first mark is entered.',
  })
  marksStatus!: string | null;
  @ApiProperty({
    enum: ['studio', 'marks_only'],
    description: 'studio: its questions are built here. marks_only: set outside the system; marks only.',
  })
  source!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-09-18', description: 'The day it is sat.' })
  sitsOn!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '09:30', description: 'Its start time, 24-hour.' })
  startsAt!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 33 })
  passMarks!: number | null;
}

export class ExamDetail extends ExamSummary {
  @ApiProperty({ type: [PaperSummary] }) papers!: PaperSummary[];
}

// ---------------------------------------------------------------- papers

export class CreatePaper {
  @ApiProperty({ format: 'uuid', description: 'A subject on the exam’s campus.' })
  @IsUUID()
  subjectId!: string;

  @ApiPropertyOptional({
    example: 'A',
    description:
      'Sets A/B/C share a blueprint. A new paper for a subject and set that already has ' +
      'one is the next version of it, superseding the latest.',
  })
  @IsOptional()
  @Matches(/^[A-Z]$/)
  setLabel?: string;

  @ApiProperty({ example: 80 })
  @IsInt()
  @Min(1)
  @Max(1000)
  totalMarks!: number;

  @ApiProperty({ example: 180 })
  @IsInt()
  @Min(1)
  @Max(600)
  durationMinutes!: number;

  @ApiPropertyOptional({ example: 30 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  easyPct?: number;

  @ApiPropertyOptional({ example: 50 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  mediumPct?: number;

  @ApiPropertyOptional({ example: 20 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  hardPct?: number;

  @ApiPropertyOptional({
    example: { Quadratics: 60, Statistics: 40 },
    description: 'Chapter weightage in percent. Empty, or summing to 100.',
  })
  @IsOptional()
  @IsObject()
  chapterWeightage?: Record<string, number>;

  @ApiPropertyOptional({ enum: QUESTION_TYPES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsIn(QUESTION_TYPES, { each: true })
  questionTypes?: string[];
}

/**
 * A question put on a paper by a person: drawn from the bank, or typed.
 *
 * There is no `origin` here and no way to say 'ai_drafted'. A model's draft
 * reaches a paper through ai_proposal and its confirm route (S4-AI-04), never
 * through this body.
 */
export class AddPaperItem {
  @ApiPropertyOptional({ format: 'uuid', description: 'A bank item. Either this, or a prompt.' })
  @IsOptional()
  @IsUUID()
  bankItemId?: string;

  @ApiPropertyOptional({ description: 'The question as printed, when it is not a bank item.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(8000)
  prompt?: string;

  @ApiPropertyOptional({ description: 'MCQ choices.', type: 'array', items: { type: 'object' } })
  @IsOptional()
  @IsArray()
  options?: unknown[];

  @ApiPropertyOptional({ description: 'Required with a prompt.' })
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  answerKey?: string;

  @ApiPropertyOptional({ example: 4, description: 'Defaults to the bank item’s marks.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  marks?: number;
}

/**
 * Lock a question so a regenerate keeps it, or unlock it.
 *
 * The state wanted, not a toggle: sending `true` twice leaves it locked, so a
 * replayed request is harmless.
 */
export class LockPaperItem {
  @ApiProperty({ description: 'True to lock the question, false to unlock it.' })
  @IsBoolean()
  locked!: boolean;
}

/**
 * Replace a question with a bank item, in place.
 *
 * The question keeps its number and its marks - the slot is the paper's, and
 * the blueprint's total is checked against the slots at sign-off. The bank
 * item it replaced is kept on the row as `swappedFromBankItemId`.
 */
export class SwapPaperItem {
  @ApiProperty({
    format: 'uuid',
    description: 'A bank item for the paper’s subject, not retired, and not already on the paper.',
  })
  @IsUUID()
  bankItemId!: string;
}

export class PaperItemView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 1 }) ordinal!: number;
  @ApiProperty({ enum: ['bank', 'teacher_written', 'ai_drafted'] }) origin!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) bankItemId!: string | null;
  @ApiProperty({ description: 'The bank item’s prompt, or this paper’s own.' }) prompt!: string;
  @ApiProperty({ type: String, nullable: true }) answerKey!: string | null;
  @ApiProperty({ example: 4 }) marks!: number;
  @ApiProperty({ description: 'Locked questions survive a regenerate and cannot be swapped.' })
  locked!: boolean;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'uuid',
    description:
      'The bank item this question replaced when it was last swapped. Null if it was never ' +
      'swapped, or if what it replaced was typed rather than drawn from the bank.',
  })
  swappedFromBankItemId!: string | null;
  @ApiProperty({ type: String, nullable: true }) confirmedBy!: string | null;
}

export class PaperDetail extends PaperSummary {
  @ApiProperty({ example: 30 }) easyPct!: number;
  @ApiProperty({ example: 50 }) mediumPct!: number;
  @ApiProperty({ example: 20 }) hardPct!: number;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'number' } })
  chapterWeightage!: Record<string, number>;
  @ApiProperty({ enum: QUESTION_TYPES, isArray: true }) questionTypes!: string[];
  @ApiProperty({ description: 'What the questions add up to. Must equal totalMarks at sign-off.' })
  itemMarks!: number;
  @ApiProperty({ type: [PaperItemView] }) items!: PaperItemView[];
}

export class SignOffPaper {
  @ApiProperty({
    example: '2026-09-18',
    description: 'The exam date. The paper is sealed until then; no edits without a new version.',
  })
  @IsDateString({ strict: true })
  sealedUntil!: string;
}

/** A judgement somebody makes about another person's work says why. */
export class Reason {
  @ApiProperty({ example: 'Q14 and Q15 test the same skill.' })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}

// ---------------------------------------------------------- question bank

export class BankQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional({ example: 'Quadratics' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  chapter?: string;

  @ApiPropertyOptional({ enum: DIFFICULTIES })
  @IsOptional()
  @IsIn(DIFFICULTIES)
  difficulty?: string;

  @ApiPropertyOptional({ enum: ['draft', 'approved', 'retired'] })
  @IsOptional()
  @IsIn(['draft', 'approved', 'retired'])
  reviewState?: string;
}

/**
 * A bank item a person wrote or imported.
 *
 * As on a paper, `origin` cannot say 'ai_drafted': there is no route from a
 * model into the bank but ai_proposal's.
 */
export class CreateBankItem {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  subjectId!: string;

  @ApiPropertyOptional({
    description: 'True to share it with every campus. Otherwise it is the subject’s campus’s.',
  })
  @IsOptional()
  @IsBoolean()
  schoolWide?: boolean;

  @ApiProperty({ example: 'Quadratics' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  chapter!: string;

  @ApiPropertyOptional({ example: 'Discriminant' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  topic?: string;

  @ApiProperty({ enum: QUESTION_TYPES })
  @IsIn(QUESTION_TYPES)
  questionType!: string;

  @ApiProperty({ enum: DIFFICULTIES })
  @IsIn(DIFFICULTIES)
  difficulty!: string;

  @ApiPropertyOptional({ example: 3, minimum: 1, maximum: 6 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(6)
  bloomLevel?: number;

  @ApiProperty({ example: 4 })
  @IsInt()
  @Min(1)
  @Max(100)
  marks!: number;

  @ApiPropertyOptional({ example: 'en' })
  @IsOptional()
  @Matches(/^[a-z]{2}$/)
  medium?: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(8000)
  prompt!: string;

  @ApiPropertyOptional({ type: 'array', items: { type: 'object' } })
  @IsOptional()
  @IsArray()
  options?: unknown[];

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(8000)
  answerKey!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  solution?: string;

  @ApiPropertyOptional({ enum: ['school_authored', 'imported'] })
  @IsOptional()
  @IsIn(['school_authored', 'imported'])
  origin?: string;
}

export class BankItemView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) branchId!: string | null;
  @ApiProperty() chapter!: string;
  @ApiProperty({ type: String, nullable: true }) topic!: string | null;
  @ApiProperty({ enum: QUESTION_TYPES }) questionType!: string;
  @ApiProperty({ enum: DIFFICULTIES }) difficulty!: string;
  @ApiProperty({ type: Number, nullable: true }) bloomLevel!: number | null;
  @ApiProperty() marks!: number;
  @ApiProperty() medium!: string;
  @ApiProperty() prompt!: string;
  @ApiProperty({ type: 'array', items: { type: 'object' }, nullable: true }) options!: unknown[] | null;
  @ApiProperty() answerKey!: string;
  @ApiProperty({ enum: ['school_authored', 'imported', 'ai_drafted'] }) origin!: string;
  @ApiProperty({ enum: ['draft', 'approved', 'retired'] }) reviewState!: string;
  @ApiProperty({ type: String, nullable: true }) approvedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) retiredReason!: string | null;
}

// ----------------------------------------------------------------- marks

export class MarkEntry {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiPropertyOptional({
    example: 62.5,
    description: 'Out of the paper’s total marks. Omit, with absent true, for a child who did not sit it.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  marks?: number;

  @ApiPropertyOptional({ description: 'The child did not sit the paper. A mark and absent are exclusive.' })
  @IsOptional()
  @IsBoolean()
  absent?: boolean;

  @ApiPropertyOptional({ example: 'Re-evaluated on appeal' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remark?: string;
}

/**
 * A batch of marks for one paper, written all-or-nothing.
 *
 * Every child in it is asked about: in the exam's class, and reached by the
 * caller for this subject. One child out of reach refuses the whole batch and
 * writes nothing, so a sheet is never half-saved by a refusal.
 */
export class EnterMarks {
  @ApiProperty({ type: [MarkEntry] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => MarkEntry)
  entries!: MarkEntry[];
}

export class SignOffMarks {
  @ApiPropertyOptional({ example: 'Moderated against set B.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class MarkRow {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() studentName!: string;
  @ApiProperty() admissionNo!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) sectionId!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Null when absent or not yet entered.' })
  marks!: number | null;
  @ApiProperty() absent!: boolean;
  @ApiProperty({ description: 'Whether a mark or an absence has been recorded.' }) entered!: boolean;
  @ApiProperty({ type: String, nullable: true }) remark!: string | null;
  @ApiProperty({ type: String, nullable: true }) enteredBy!: string | null;
  @ApiProperty({ description: 'Whether the caller may write this child’s mark on this paper.' })
  writable!: boolean;
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'A2',
    description: 'From the sheet’s grading scale (below). Null when absent, not entered, or there is no scale.',
  })
  grade!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 9 }) gradePoint!: number | null;
  @ApiProperty({ type: Boolean, nullable: true }) passed!: boolean | null;
}

export class MarkSheet {
  @ApiProperty({ format: 'uuid' }) paperId!: string;
  @ApiProperty({ example: 80 }) totalMarks!: number;
  @ApiProperty({ enum: ['entering', 'submitted', 'signed_off', 'published'] }) status!: string;
  @ApiProperty({ description: 'Whether marks can be written now: the sheet is being entered.' })
  open!: boolean;
  @ApiProperty({ type: String, nullable: true }) submittedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) signedOffBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) signedOffAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) publishedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) reopenedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) reopenReason!: string | null;
  @ApiProperty() reopenCount!: number;
  @ApiProperty({
    type: GradingScaleRef,
    nullable: true,
    description:
      'The scale the grades are read from. Published, it is the one pinned at publication, which ' +
      'does not move. Otherwise it is the one in force now, and the grades are a preview.',
  })
  gradingScale!: GradingScaleRef | null;
  @ApiProperty({ description: 'Whether gradingScale is pinned by publication rather than a preview.' })
  gradingScalePinned!: boolean;
  @ApiProperty({ type: [MarkRow] }) rows!: MarkRow[];
}

/** A section of a paper the caller marks: one they teach the subject to. */
export class MarkingSection {
  @ApiProperty({ format: 'uuid' }) sectionId!: string;
  @ApiProperty({ example: 'A' }) name!: string;
}

/**
 * A paper whose marks the caller enters (S4-MOB-40): one of an exam's papers,
 * signed off on its date sheet, in a subject they teach the class by the
 * timetable. The teacher app's list of marking.
 */
export class MyMarkingPaper {
  @ApiProperty({ format: 'uuid' }) paperId!: string;
  @ApiProperty({ format: 'uuid' }) examId!: string;
  @ApiProperty({ example: 'Half-yearly 2026-27' }) examName!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ format: 'uuid' }) classId!: string;
  @ApiProperty({ example: 'Std 8' }) className!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ example: 'Mathematics' }) subjectName!: string;
  @ApiProperty({ example: 80 }) totalMarks!: number;
  @ApiProperty({ type: String, nullable: true, example: '2026-09-14' }) sitsOn!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '09:30', description: 'When the paper starts (S4-API-122).' })
  startsAt!: string | null;
  @ApiProperty({ example: 90, description: 'How long the sitting is, in minutes (S4-API-122).' })
  durationMinutes!: number;
  @ApiProperty({ enum: ['entering', 'submitted', 'signed_off', 'published'] }) sheetStatus!: string;
  @ApiProperty({ description: 'Marks can be entered now.' }) open!: boolean;
  @ApiProperty({ type: [MarkingSection], description: 'The sections the caller teaches it to.' })
  sections!: MarkingSection[];
  @ApiProperty({ description: 'Children in those sections who sit the paper.' }) children!: number;
  @ApiProperty({ description: 'Of them, those with a mark or marked absent.' }) entered!: number;
}

/** One sitting on a child's date sheet (S4-API-122). */
export class ChildDateSheetPaper {
  @ApiProperty({ format: 'uuid' }) paperId!: string;
  @ApiProperty({ example: 'Mathematics' }) subjectName!: string;
  @ApiProperty({ example: '2026-09-14' }) sitsOn!: string;
  @ApiProperty({ type: String, nullable: true, example: '09:30' }) startsAt!: string | null;
  @ApiProperty({ example: 90 }) durationMinutes!: number;
  @ApiProperty({ example: 50 }) totalMarks!: number;
  @ApiProperty({ type: Number, nullable: true, example: 18 }) passMarks!: number | null;
}

/**
 * One exam's published date sheet, as a family reads it (S4-API-122): only
 * papers signed off with a day, and only the subjects the child sits.
 */
export class ChildDateSheet {
  @ApiProperty({ format: 'uuid' }) examId!: string;
  @ApiProperty({ example: 'Unit Test 1 2024-25' }) examName!: string;
  @ApiProperty({ type: String, nullable: true, example: 'unit_test' }) kind!: string | null;
  @ApiProperty({ example: '2024-25' }) academicYear!: string;
  @ApiProperty({ example: 'Std 8' }) className!: string;
  @ApiProperty({ example: '2024-07-15' }) startsOn!: string;
  @ApiProperty({ example: '2024-07-19' }) endsOn!: string;
  @ApiProperty({ type: [ChildDateSheetPaper], description: 'By day, then time.' })
  papers!: ChildDateSheetPaper[];
}

export class ResultQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;
}

export class ExamResult {
  @ApiProperty({ format: 'uuid' }) examId!: string;
  @ApiProperty({ example: 'Term 2' }) examName!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ example: 'Mathematics' }) subjectName!: string;
  @ApiProperty({ type: Number, nullable: true }) marks!: number | null;
  @ApiProperty() absent!: boolean;
  @ApiProperty({ example: 80 }) totalMarks!: number;
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 78.13,
    description:
      'Marks over total, to two places. The grade is looked up from this number.',
  })
  percentage!: number | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'B1',
    description:
      'From the scale pinned when these marks were published - never a later revision. Null ' +
      'when absent, or when no scale was in force then (gradeNote says which).',
  })
  grade!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 8 }) gradePoint!: number | null;
  @ApiProperty({ type: Boolean, nullable: true }) passed!: boolean | null;
  @ApiProperty({ type: String, nullable: true, example: 'Very good' }) gradeRemark!: string | null;
  @ApiProperty({ type: GradingScaleRef, nullable: true }) gradingScale!: GradingScaleRef | null;
  @ApiProperty({ type: String, nullable: true, description: 'Why there is no grade, when there is none.' })
  gradeNote!: string | null;
  @ApiProperty({ type: String, nullable: true }) remark!: string | null;
  @ApiProperty({ description: 'Who signed these marks off.' }) signedOffBy!: string;
  @ApiProperty() publishedAt!: string;
}
