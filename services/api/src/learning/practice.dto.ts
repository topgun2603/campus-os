import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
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

/*
 * Every class here starts with Practice. @nestjs/swagger keys schemas by class
 * name, and two DTOs with one name collapse silently into one schema - see the
 * note at the top of learning.dto.ts. Checked against contracts/openapi.json.
 */

const KEY_SHAPE = /^[A-Za-z0-9._:-]{1,200}$/;

// ------------------------------------------------------------ the learner

export class PracticeStudentQuery {
  @ApiProperty({ format: 'uuid', description: 'The learner: one’s own record, one’s child, a pupil of one’s section.' })
  @IsUUID()
  studentId!: string;
}

export class PracticeQuestion {
  @ApiProperty({ format: 'uuid', description: 'The bank question. Unique within its set.' })
  id!: string;

  @ApiProperty({ example: 'What are the roots of x² − 5x + 6 = 0?' })
  prompt!: string;

  @ApiProperty({ type: [String], example: ['2 and 3', '−2 and −3', '1 and 6', '−1 and 6'] })
  options!: string[];
}

export class PracticeScore {
  @ApiProperty({ example: 5 }) correct!: number;
  @ApiProperty({ example: 6 }) total!: number;
}

export class PracticeSetOffer {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Quadratics · quick six' }) title!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ example: 'Mathematics' }) subjectName!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Quadratic equations' }) topic!: string | null;

  @ApiProperty({
    enum: ['teacher', 'suggested'],
    description:
      'teacher: a teacher chose the questions for the section. suggested: a model suggested ' +
      'them for this pupil and a teacher accepted the suggestion - nothing a model chose ' +
      'reaches a pupil before that.',
  })
  source!: 'teacher' | 'suggested';

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Fractions tripped you up in last week’s class test.',
    description: 'Why this pupil is offered it, in words for the pupil.',
  })
  reason!: string | null;

  @ApiProperty({ example: 'Ms Iyer', description: 'Who wrote the set, or accepted the suggestion.' })
  setByName!: string;

  @ApiProperty({ format: 'date-time' }) createdAt!: string;

  @ApiProperty({
    type: [PracticeQuestion],
    description:
      'Approved bank questions only, in order. No answers and no explanations: those are ' +
      'returned with an attempt, never before one.',
  })
  questions!: PracticeQuestion[];

  @ApiProperty({ example: 2, description: 'This pupil’s attempts at the set.' })
  attempts!: number;

  @ApiProperty({ type: PracticeScore, nullable: true, description: 'This pupil’s best attempt, or null.' })
  best!: PracticeScore | null;
}

export class PracticeResponse {
  @ApiProperty({ format: 'uuid', description: 'A question of the set (PracticeQuestion.id).' })
  @IsUUID()
  questionId!: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 0,
    description: 'The option chosen, 0-based, or null for a question skipped.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(49)
  choice!: number | null;
}

export class RecordPracticeAttempt {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiProperty({
    type: [PracticeResponse],
    description:
      'Which option the pupil chose for each question. The server marks them against the ' +
      'bank: a score the phone worked out is not sent and would not be believed. A question ' +
      'not listed counts as skipped.',
  })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PracticeResponse)
  responses!: PracticeResponse[];

  @ApiProperty({ example: '2026-10-23T19:55:00.000Z', description: 'When the pupil finished, by the phone’s clock.' })
  @IsISO8601()
  clientTs!: string;

  @ApiProperty({
    example: 'practice-ps-quadratics-asha-7f3a',
    description: 'Minted when the pupil finishes. The same key again returns the same attempt.',
  })
  @IsString()
  @Matches(KEY_SHAPE)
  idempotencyKey!: string;
}

export class PracticeReviewItem {
  @ApiProperty({ format: 'uuid' }) questionId!: string;
  @ApiProperty() prompt!: string;
  @ApiProperty({ type: [String] }) options!: string[];
  @ApiProperty({ type: Number, nullable: true, description: 'What the pupil chose, or null.' }) choice!: number | null;
  @ApiProperty({ description: 'The right option, 0-based, as it was when the attempt was marked.' }) answer!: number;
  @ApiProperty() correct!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'The bank’s worked solution.' })
  explanation!: string | null;
}

export class PracticeAttemptRecord {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) setId!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ example: 5 }) correct!: number;
  @ApiProperty({ example: 6 }) answered!: number;
  @ApiProperty({ example: 6 }) total!: number;
  @ApiProperty({ format: 'date-time', description: 'The phone’s clock.' }) clientTs!: string;
  @ApiProperty({
    format: 'date-time',
    description: 'When the server heard it. The day a pupil practised is this one, in the school’s time zone.',
  })
  recordedAt!: string;
  @ApiProperty({
    description: 'True when this key had already been recorded and nothing new was written.',
  })
  replayed!: boolean;
  @ApiProperty({ type: [PracticeReviewItem], description: 'Each question with its answer and explanation.' })
  review!: PracticeReviewItem[];
}

export class PracticeSetLine {
  @ApiProperty({ format: 'uuid' }) setId!: string;
  @ApiProperty() title!: string;
  @ApiProperty() subjectName!: string;
  @ApiProperty({ enum: ['teacher', 'suggested'] }) source!: 'teacher' | 'suggested';
  @ApiProperty() attempts!: number;
  @ApiProperty({ type: PracticeScore }) best!: PracticeScore;
  @ApiProperty({ format: 'date-time' }) lastAttemptAt!: string;
}

export class PracticeSummary {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ description: 'Every attempt, counted once.' }) attempts!: number;
  @ApiProperty() setsAttempted!: number;
  @ApiProperty({ description: 'Right answers since Monday, in the school’s time zone.' }) rightThisWeek!: number;
  @ApiProperty({ description: 'Right answers the week before.' }) rightLastWeek!: number;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) lastPractisedAt!: string | null;
  @ApiProperty({
    type: [String],
    example: ['2026-10-21', '2026-10-23'],
    description:
      'The days in the last 28 on which the pupil practised, oldest first, by server time in ' +
      'the school’s time zone (Asia/Kolkata). A streak across all learning is S3-API-32’s.',
  })
  days!: string[];
  @ApiProperty({ type: [PracticeSetLine], description: 'The sets attempted, most recent first. No questions.' })
  sets!: PracticeSetLine[];
}

// -------------------------------------------------------------- the staff

export class PracticeSectionSet {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() subjectName!: string;
  @ApiProperty({ type: String, nullable: true }) topic!: string | null;
  @ApiProperty({ enum: ['teacher', 'suggested'] }) source!: 'teacher' | 'suggested';
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'A suggestion’s pupil; null for the section’s.' })
  studentId!: string | null;
  @ApiProperty({ type: String, nullable: true }) studentName!: string | null;
  @ApiProperty({ enum: ['live', 'withdrawn'] }) status!: 'live' | 'withdrawn';
  @ApiProperty() questionCount!: number;
  @ApiProperty() setByName!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ description: 'Pupils of the section who have attempted it.' }) pupilsAttempted!: number;
  @ApiProperty() attempts!: number;
}

export class PracticePupilLine {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() studentName!: string;
  @ApiProperty() attempts!: number;
  @ApiProperty() setsAttempted!: number;
  @ApiProperty() rightThisWeek!: number;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) lastPractisedAt!: string | null;
}

export class PracticeSectionReport {
  @ApiProperty({ format: 'uuid' }) sectionId!: string;
  @ApiProperty({ example: 'A' }) sectionName!: string;
  @ApiProperty({ type: [PracticeSectionSet], description: 'The section’s sets and its pupils’ accepted suggestions, newest first.' })
  sets!: PracticeSectionSet[];
  @ApiProperty({ type: [PracticePupilLine], description: 'Every pupil of the section, by name.' })
  pupils!: PracticePupilLine[];
}

export class CreatePracticeSet {
  @ApiProperty({ format: 'uuid', description: 'The section it is for. Must be one the caller reaches.' })
  @IsUUID()
  sectionId!: string;

  @ApiProperty({ format: 'uuid', description: 'A subject of the section’s campus.' })
  @IsUUID()
  subjectId!: string;

  @ApiProperty({ example: 'Quadratics · quick six' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ example: 'Quadratic equations' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  topic?: string;

  @ApiPropertyOptional({ example: 'Before Friday’s test.', description: 'A note the pupils read.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiProperty({
    type: [String],
    description:
      'Bank questions, in the order they are asked. Approved, multiple choice, of the subject, ' +
      'from the school’s bank or the campus’s, and with an answer key that names one option.',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  itemIds!: string[];
}

export class WithdrawPracticeSet {
  @ApiProperty({ example: 'Two questions were for the wrong chapter.' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}

export class PracticeSuggestionQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only pupils of this section.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({ enum: ['proposed', 'accepted', 'rejected', 'superseded'], default: 'proposed' })
  @IsOptional()
  @IsIn(['proposed', 'accepted', 'rejected', 'superseded'])
  status?: 'proposed' | 'accepted' | 'rejected' | 'superseded';

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

export class PracticeEvidence {
  @ApiProperty({ example: 'class_test' }) signal!: string;
  @ApiProperty({ example: 'Scored 3 of 10 on fractions in the class test of 17 October.' }) detail!: string;
  @ApiPropertyOptional({ type: Number, nullable: true }) weight?: number | null;
}

export class PracticeSuggestionItem {
  @ApiProperty({ format: 'uuid' }) bankItemId!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Null when the bank has no such question.' })
  prompt!: string | null;
  @ApiProperty({ type: [String], nullable: true }) options!: string[] | null;
  @ApiProperty({ type: Number, nullable: true, description: 'The right option, for the teacher deciding.' })
  answer!: number | null;
  @ApiProperty({ type: String, nullable: true }) explanation!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why this question cannot be practised - not approved, not multiple choice, no answer the server can mark - or null.',
  })
  problem!: string | null;
}

export class PracticeSuggestion {
  @ApiProperty({ format: 'uuid', description: 'The ai_proposal.' }) id!: string;
  @ApiProperty({ enum: ['proposed', 'accepted', 'rejected', 'superseded'] }) status!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() studentName!: string;
  @ApiProperty({ type: String, nullable: true }) sectionName!: string | null;
  @ApiProperty({ type: String, nullable: true }) title!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) subjectId!: string | null;
  @ApiProperty({ type: String, nullable: true }) subjectName!: string | null;
  @ApiProperty({ type: String, nullable: true }) topic!: string | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: [PracticeSuggestionItem] }) items!: PracticeSuggestionItem[];
  @ApiProperty({ type: [PracticeEvidence], description: 'Why the model suggested it. Never empty.' })
  evidence!: PracticeEvidence[];
  @ApiProperty({ type: Number, nullable: true }) confidence!: number | null;
  @ApiProperty({ example: 'fake/deterministic-1' }) model!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why it cannot be accepted as it stands, or null when it can.',
  })
  problem!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'The set accepting it wrote.' })
  setId!: string | null;
  @ApiProperty({
    type: Boolean,
    description: 'Always true: a suggestion is a proposal, and nothing reaches a pupil until a person accepts it.',
  })
  confirmRequired!: true;
}

export class AcceptPracticeSuggestion {
  @ApiPropertyOptional({ example: 'Good choice of questions for her.', description: 'Optional, kept with the decision.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectPracticeSuggestion {
  @ApiProperty({
    example: 'She has already done these in class.',
    description: 'Required. It is the answer to "why did the school ignore this suggestion".',
  })
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}

export class PracticeSetCreated {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['teacher', 'suggested'] }) source!: 'teacher' | 'suggested';
  @ApiProperty() title!: string;
  @ApiProperty() questionCount!: number;
  @ApiProperty({ enum: ['live', 'withdrawn'] }) status!: 'live' | 'withdrawn';
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) aiProposalId!: string | null;
}
