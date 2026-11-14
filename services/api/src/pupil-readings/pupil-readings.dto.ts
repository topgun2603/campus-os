import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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

/**
 * An AI reading of a pupil (S4-AI-11), as staff read it.
 *
 * The status is the human decision on the proposal, in the item's words:
 * draft until a teacher approves it (S4-WEB-96), which is the only way a
 * family ever sees it (S4-MOB-30).
 */
export const READING_STATUSES = ['draft', 'approved', 'edited_and_approved', 'dropped'] as const;
export type ReadingStatus = (typeof READING_STATUSES)[number];

export const FIGURE_AREAS = ['attendance', 'results', 'homework', 'practice', 'learning', 'awards'] as const;

export class ReadingFigureView {
  @ApiProperty({ example: 'attendance_30d' }) key!: string;
  @ApiProperty({ enum: FIGURE_AREAS }) area!: (typeof FIGURE_AREAS)[number];
  @ApiProperty({ example: 'Attendance, last 30 days' }) label!: string;
  @ApiProperty({ example: '93% (28 of 30 days marked); class 90%' }) value!: string;
}

export class ReadingPointView {
  @ApiProperty({ example: 'Mathematics is well above the class average.' }) point!: string;
  @ApiProperty({ type: [ReadingFigureView], description: 'The figures it rests on, as the school’s rows gave them.' })
  figures!: ReadingFigureView[];
}

export class ReadingStepView {
  @ApiProperty({ example: 'Agree a homework routine at home.' }) step!: string;
}

/**
 * The text a teacher approved (S4-WEB-96): the model's words as written, or
 * the teacher's own. What a family reads (S4-MOB-30); the AI draft stays on
 * the proposal for the trail.
 */
export class ApprovedReadingText {
  @ApiProperty({ description: 'True when the teacher changed the wording before approving.' }) edited!: boolean;
  @ApiProperty() summary!: string;
  @ApiProperty({ type: [ReadingPointView] }) strengths!: ReadingPointView[];
  @ApiProperty({ type: [ReadingPointView] }) concerns!: ReadingPointView[];
  @ApiProperty({ type: [ReadingStepView] }) nextSteps!: ReadingStepView[];
  @ApiProperty({ description: 'Who approved it, by name.' }) approvedBy!: string;
  @ApiProperty({ format: 'date-time' }) approvedAt!: string;
}

export class PupilReadingView {
  @ApiProperty({ format: 'uuid', description: 'The ai_proposal this reading is.' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ enum: READING_STATUSES }) status!: ReadingStatus;
  @ApiProperty({ enum: [true], description: 'Always true: written by a model, and shown as such.' })
  writtenWithAi!: true;
  @ApiProperty({ format: 'date-time', description: 'When the figures it was written from were read.' })
  asOf!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ enum: ['nightly', 'on_demand'] }) mode!: 'nightly' | 'on_demand';
  @ApiProperty() summary!: string;
  @ApiProperty({ type: [ReadingPointView] }) strengths!: ReadingPointView[];
  @ApiProperty({ type: [ReadingPointView] }) concerns!: ReadingPointView[];
  @ApiProperty({ type: [ReadingStepView] }) nextSteps!: ReadingStepView[];
  @ApiProperty({ type: [ReadingFigureView], description: 'Every figure the model was given.' })
  figures!: ReadingFigureView[];
  @ApiProperty({ example: 'anthropic/claude-sonnet-5-5' }) model!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Who approved or dropped it.' })
  decidedBy!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) decidedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Why it was dropped, or the note on approving.' })
  decisionReason!: string | null;
  @ApiProperty({
    type: ApprovedReadingText,
    nullable: true,
    description: 'Once approved: the text a family reads - the model’s as written, or the teacher’s edit.',
  })
  approved!: ApprovedReadingText | null;
}

export class ReadingAddonState {
  @ApiProperty({ description: 'The school’s Claude add-on is switched on now.' }) enabled!: boolean;
  @ApiProperty({ description: 'This month’s Claude spend has reached the school’s cap.' }) capReached!: boolean;
}

export class PupilReadings {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({
    enum: ['granted', 'withdrawn', 'none'],
    description: 'The pupil’s ai_performance_analysis consent as it stands (ADR-0018).',
  })
  consent!: 'granted' | 'withdrawn' | 'none';
  @ApiProperty({ type: ReadingAddonState }) addon!: ReadingAddonState;
  @ApiProperty({ description: 'Whether Read again would be taken now: consent in force and the add-on on.' })
  canRead!: boolean;
  @ApiProperty({
    description:
      'Whether this person may approve, edit or drop this pupil’s draft: exams_grading W with the pupil ' +
      'in that grant’s reach as staff (S4-WEB-96).',
  })
  canDecide!: boolean;
  @ApiProperty({
    type: [PupilReadingView],
    description: 'Newest first, drafts included; a reading replaced before anybody decided it is left out.',
  })
  items!: PupilReadingView[];
}

export class PupilReadingQuery {
  @ApiProperty({ required: false, minimum: 1, maximum: 20, default: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}

// ------------------------------------------------------------ S4-WEB-96

/**
 * An approved AI reading of a pupil, as a family may read it: the approved
 * text only - never a draft, and no figure beyond those a point cites. The
 * shape S4-MOB-30's /me/children route returns.
 */
export class ApprovedPupilReading {
  @ApiProperty({ format: 'uuid', description: 'The reading (the ai_proposal) this approves.' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ enum: ['approved', 'edited_and_approved'] }) status!: 'approved' | 'edited_and_approved';
  @ApiProperty({ enum: [true], description: 'Always true: written with AI, and shown as such.' })
  writtenWithAi!: true;
  @ApiProperty({ enum: [true], description: 'Always true: a teacher read and approved it.' })
  checkedByTeacher!: true;
  @ApiProperty({ format: 'date-time', description: 'When the figures it was written from were read.' })
  asOf!: string;
  @ApiProperty() summary!: string;
  @ApiProperty({ type: [ReadingPointView] }) strengths!: ReadingPointView[];
  @ApiProperty({ type: [ReadingPointView] }) concerns!: ReadingPointView[];
  @ApiProperty({ type: [ReadingStepView] }) nextSteps!: ReadingStepView[];
  @ApiProperty({ description: 'The teacher who approved it, by name.' }) approvedBy!: string;
  @ApiProperty({ format: 'date-time' }) approvedAt!: string;
}

export class ApprovedPupilReadings {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ type: [ApprovedPupilReading], description: 'Newest approval first.' })
  items!: ApprovedPupilReading[];
}

/** One figure, then and now: what changed since the pupil's previous reading. */
export class ReadingFigureChange {
  @ApiProperty({ example: 'attendance_30d' }) key!: string;
  @ApiProperty({ enum: FIGURE_AREAS }) area!: (typeof FIGURE_AREAS)[number];
  @ApiProperty() label!: string;
  @ApiProperty({ enum: ['changed', 'new', 'gone'] }) change!: 'changed' | 'new' | 'gone';
  @ApiProperty({ type: String, nullable: true, description: 'At the previous reading.' }) was!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'In this reading.' }) now!: string | null;
}

export class ReadingReviewItem {
  @ApiProperty({ type: PupilReadingView }) reading!: PupilReadingView;
  @ApiProperty() studentName!: string;
  @ApiProperty() admissionNo!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) sectionId!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Grade 8' }) className!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'A' }) sectionName!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'date-time',
    description: 'The as-of of the pupil’s previous decided reading; null for a first reading.',
  })
  previousAsOf!: string | null;
  @ApiProperty({ type: [ReadingFigureChange], description: 'Empty for a first reading, or when nothing moved.' })
  changes!: ReadingFigureChange[];
}

export class ReadingReviewSection {
  @ApiProperty({ format: 'uuid' }) sectionId!: string;
  @ApiProperty({ example: 'Grade 8' }) className!: string;
  @ApiProperty({ example: 'A' }) sectionName!: string;
  @ApiProperty({ description: 'Drafts waiting in this class.' }) drafts!: number;
}

export class ReadingReviewQueue {
  @ApiProperty({ type: [ReadingReviewItem], description: 'Drafts in my reach, newest first.' })
  items!: ReadingReviewItem[];
  @ApiProperty({ type: [ReadingReviewSection], description: 'The classes those drafts are in.' })
  sections!: ReadingReviewSection[];
}

export class ReadingReviewQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'One class (section) only.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;
}

export class ApproveReading {
  @ApiPropertyOptional({ example: 'Checked against the register.', description: 'Optional, kept with the decision.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class EditedReadingPoint {
  @ApiProperty({ example: 'Mathematics is well above the class average.' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  point!: string;

  @ApiPropertyOptional({
    type: [String],
    description: 'Keys of the figures this point cites - only from those the model was given.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  figureKeys?: string[];
}

export class EditedReadingStep {
  @ApiProperty({ example: 'Agree a homework routine at home.' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  step!: string;
}

export class ApproveEditedReading extends ApproveReading {
  @ApiProperty({ description: 'The summary as the teacher words it.' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  summary!: string;

  @ApiProperty({ type: [EditedReadingPoint] })
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => EditedReadingPoint)
  strengths!: EditedReadingPoint[];

  @ApiProperty({ type: [EditedReadingPoint] })
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => EditedReadingPoint)
  concerns!: EditedReadingPoint[];

  @ApiProperty({ type: [EditedReadingStep] })
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => EditedReadingStep)
  nextSteps!: EditedReadingStep[];
}

export class DropReading {
  @ApiProperty({ example: 'The attendance figure is wrong: she was on a school trip.', description: 'Required.' })
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}

export class ApproveClassReadings {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description:
      'The drafts the teacher read on the screen. Only those are approved - a draft that arrived since ' +
      'waits for its own reading - and only those still drafts, in this class, in the caller’s reach.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  readingIds!: string[];
}

export class ClassReadingsApproved {
  @ApiProperty({ format: 'uuid' }) sectionId!: string;
  @ApiProperty({ description: 'Approved now, in one transaction.' }) approved!: number;
  @ApiProperty({ description: 'Sent but not approved: decided already, another class, or out of reach.' })
  skipped!: number;
  @ApiProperty({ type: [String], format: 'uuid' }) approvedIds!: string[];
}

// ------------------------------------------------------------ S4-MOB-30

/** A guardian's own child's approved readings, for the parent app. */
export class MyChildAiReadings {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({
    enum: ['granted', 'withdrawn', 'none'],
    description:
      'The pupil’s ai_performance_analysis consent as it stands. Unless granted, items is empty: a family ' +
      'sees no reading once consent is withdrawn, even one approved before.',
  })
  consent!: 'granted' | 'withdrawn' | 'none';
  @ApiProperty({
    type: [ApprovedPupilReading],
    description: 'Newest approval first, at most 10: the approved text only, never a draft or a dropped reading.',
  })
  items!: ApprovedPupilReading[];
}
