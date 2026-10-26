import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/*
 * Homework (S3-API-35). Every class here starts with "Homework" or ends with
 * it, because @nestjs/swagger keys components.schemas by class name and two
 * DTOs with one name silently become one schema - see the note at the top of
 * learning.dto.ts. The shapes follow apps/mobile/docs/learn.md (S3-MOB-17);
 * where they differ, HOMEWORK.md beside this file says how and why.
 */

export const HOMEWORK_KINDS = ['homework', 'assignment'] as const;
export type HomeworkKind = (typeof HOMEWORK_KINDS)[number];

/** How a pupil may hand it in: typed, a photo of the notebook, a PDF. */
export const HOMEWORK_FORMATS = ['text', 'photo', 'file'] as const;
export type HomeworkFormat = (typeof HOMEWORK_FORMATS)[number];

/**
 * Where one pupil stands on one piece. `not_started` and `missing` are the
 * absence of a hand-in, before and after the due time; the other three are
 * what homework_submission.state holds.
 */
export const HOMEWORK_PUPIL_STATES = [
  'not_started',
  'missing',
  'submitted',
  'returned',
  'marked',
] as const;
export type HomeworkPupilState = (typeof HOMEWORK_PUPIL_STATES)[number];

export const HOMEWORK_FILE_KINDS = ['photo', 'pdf'] as const;

/** At most this many files on one hand-in, or on one piece of homework. */
export const MAX_HOMEWORK_FILES = 10;

// ------------------------------------------------------------------ requests

export class HomeworkFileRef {
  @ApiProperty({
    format: 'uuid',
    description: 'The uploadId POST /v1/homework/uploads returned to this same person.',
  })
  @IsUUID()
  uploadId!: string;
}

export class SetHomework {
  @ApiProperty({ example: 'Quadratics · Exercise 4.2, questions 1–8', maxLength: 200 })
  @IsString()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ enum: HOMEWORK_KINDS, default: 'homework' })
  @IsOptional()
  @IsIn(HOMEWORK_KINDS)
  kind?: HomeworkKind;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The subject, on the same campus as the sections. Optional: a class teacher’s reading ' +
      'log belongs to no one subject. The app’s draft shape sends a subjectName; this takes ' +
      'the id, because a name cannot be joined to anything.',
  })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    description:
      'One or more sections, all on one campus and all in this person’s reach. One piece of ' +
      'homework is made per section.',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  sectionIds!: string[];

  @ApiProperty({ example: '2026-10-24T14:30:00.000Z', description: 'After clientTs.' })
  @IsISO8601({ strict: true })
  dueAt!: string;

  @ApiPropertyOptional({ maxLength: 4000, default: '' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  instructions?: string;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: 1000,
    description: 'Marks out of. Absent for work that is checked and not scored.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  maxMarks?: number;

  @ApiProperty({ enum: HOMEWORK_FORMATS, isArray: true, example: ['text', 'photo'] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(HOMEWORK_FORMATS, { each: true })
  accepts!: HomeworkFormat[];

  @ApiPropertyOptional({
    type: [HomeworkFileRef],
    description: 'The teacher’s own uploads: a worksheet, a reference sheet. Shared by every section.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_HOMEWORK_FILES)
  @ValidateNested({ each: true })
  @Type(() => HomeworkFileRef)
  attachments?: HomeworkFileRef[];

  @ApiProperty({ example: '2026-10-23T09:05:00.000Z', description: 'When the teacher pressed Set.' })
  @IsISO8601({ strict: true })
  clientTs!: string;

  @ApiProperty({ example: 'hw-set-6f1c…', maxLength: 200 })
  @IsString()
  @MaxLength(200)
  idempotencyKey!: string;
}

export class HandInHomework {
  @ApiProperty({ format: 'uuid', description: 'The pupil whose work this is.' })
  @IsUUID()
  studentId!: string;

  @ApiPropertyOptional({ maxLength: 10000, default: '' })
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  text?: string;

  @ApiPropertyOptional({ type: [HomeworkFileRef] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_HOMEWORK_FILES)
  @ValidateNested({ each: true })
  @Type(() => HomeworkFileRef)
  files?: HomeworkFileRef[];

  @ApiProperty({
    example: '2026-10-23T19:55:00.000Z',
    description:
      'When the pupil pressed Hand in, by the phone. Believed between when the homework was set ' +
      'and when we heard it, and lateness decided from that.',
  })
  @IsISO8601({ strict: true })
  clientTs!: string;

  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MaxLength(200)
  idempotencyKey!: string;
}

export class MarkHomework {
  @ApiPropertyOptional({
    example: 8.5,
    minimum: 0,
    description:
      'Required to mark scored homework, absent for checked-not-scored work and when sending back.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  marks?: number;

  @ApiPropertyOptional({
    maxLength: 2000,
    description: 'Feedback with a mark; the note that says what to do again when sending back.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  feedback?: string;

  @ApiPropertyOptional({ default: false, description: 'Send it back to be done again, with a note.' })
  @IsOptional()
  @IsBoolean()
  returnForRedo?: boolean;

  @ApiPropertyOptional({
    minimum: 1,
    description:
      'The hand-in the teacher was looking at. When sent and a newer hand-in has arrived since, ' +
      'the mark is refused rather than landing on work the teacher has not seen.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  attempt?: number;

  @ApiProperty({ example: '2026-10-24T16:10:00.000Z' })
  @IsISO8601({ strict: true })
  clientTs!: string;

  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MaxLength(200)
  idempotencyKey!: string;
}

export class HomeworkListQuery {
  @ApiProperty({ format: 'uuid', description: 'The pupil, who must be in this person’s reach.' })
  @IsUUID()
  studentId!: string;
}

// ----------------------------------------------------------------- responses

export class HomeworkFileInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Heart - reference sheet.pdf' })
  name!: string;

  @ApiProperty({ enum: HOMEWORK_FILE_KINDS })
  kind!: (typeof HOMEWORK_FILE_KINDS)[number];

  @ApiProperty({ example: 'application/pdf' })
  contentType!: string;

  @ApiProperty({ example: 482000 })
  sizeBytes!: number;

  @ApiPropertyOptional({ nullable: true, description: 'Photos only.' })
  width!: number | null;

  @ApiPropertyOptional({ nullable: true, description: 'Photos only.' })
  height!: number | null;

  @ApiProperty({
    example: '/v1/homework/files/0193…',
    description:
      'A path on this API, fetched with the caller’s own bearer token. Not a link to the store: ' +
      'every read asks again whether the caller may see it.',
  })
  url!: string;
}

export class HomeworkUploadResult extends HomeworkFileInfo {
  @ApiProperty({ format: 'uuid', description: 'The same as id: what a hand-in or SetHomework names.' })
  uploadId!: string;
}

export class HomeworkDetail {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: HOMEWORK_KINDS })
  kind!: HomeworkKind;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  subjectId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Mathematics' })
  subjectName!: string | null;

  @ApiProperty()
  instructions!: string;

  @ApiProperty({ format: 'uuid' })
  setById!: string;

  @ApiProperty({ example: 'Ms Iyer' })
  setByName!: string;

  @ApiProperty({ format: 'uuid' })
  sectionId!: string;

  @ApiProperty({ example: 'Grade 8 A', description: 'The class and section, as a label.' })
  sectionName!: string;

  @ApiProperty({ example: '2026-10-23T09:05:12.000Z', description: 'When we heard it was set.' })
  setAt!: string;

  @ApiProperty()
  dueAt!: string;

  @ApiPropertyOptional({ nullable: true, description: 'Null for work checked and not scored.' })
  maxMarks!: number | null;

  @ApiProperty({ type: [HomeworkFileInfo] })
  attachments!: HomeworkFileInfo[];

  @ApiProperty({ enum: HOMEWORK_FORMATS, isArray: true })
  accepts!: HomeworkFormat[];
}

export class HomeworkPupilStanding {
  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Null until handed in.' })
  id!: string | null;

  @ApiProperty({ enum: HOMEWORK_PUPIL_STATES })
  state!: HomeworkPupilState;

  @ApiProperty({ example: 0, description: 'How many hand-ins; 0 before the first.' })
  attempt!: number;

  @ApiPropertyOptional({
    nullable: true,
    description: 'When the current hand-in counts as handed in: the phone’s time, clamped.',
  })
  submittedAt!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'When the server received it.' })
  receivedAt!: string | null;

  @ApiProperty({ description: 'The current hand-in came after the due time.' })
  late!: boolean;

  @ApiProperty({ description: 'The due time has passed and nothing was handed in.' })
  missing!: boolean;

  @ApiProperty({ description: 'The current hand-in’s text; empty when none.' })
  text!: string;

  @ApiProperty({ type: [HomeworkFileInfo] })
  files!: HomeworkFileInfo[];

  @ApiPropertyOptional({ nullable: true })
  marks!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Feedback when marked; the teacher’s note when sent back.',
  })
  feedback!: string | null;

  @ApiPropertyOptional({ nullable: true })
  markedByName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  markedAt!: string | null;
}

export class HomeworkForStudent {
  @ApiProperty({ type: HomeworkDetail })
  homework!: HomeworkDetail;

  @ApiProperty({ type: HomeworkPupilStanding })
  submission!: HomeworkPupilStanding;
}

export class HomeworkHandInResult {
  @ApiProperty({
    description:
      'True when this idempotency key had already been handed in: nothing was written, and ' +
      'item is where things stand now.',
  })
  replayed!: boolean;

  @ApiProperty({ type: HomeworkForStudent })
  item!: HomeworkForStudent;
}

export class HomeworkSetSummary {
  @ApiProperty({ type: HomeworkDetail })
  homework!: HomeworkDetail;

  @ApiProperty({ description: 'Pupils enrolled in the section now.' })
  rosterCount!: number;

  @ApiProperty({ description: 'Pupils who have handed in, whatever has happened since.' })
  submittedCount!: number;

  @ApiProperty({
    description:
      'Hand-ins the teacher has dealt with - marked or sent back - so submittedCount - ' +
      'markedCount is what waits to be marked.',
  })
  markedCount!: number;

  @ApiProperty({ description: 'Of markedCount, sent back and waiting for the pupil.' })
  returnedCount!: number;

  @ApiProperty({ description: 'Current hand-ins that came after the due time.' })
  lateCount!: number;

  @ApiProperty({
    description: 'Once the due time has passed, pupils in the section with nothing handed in. 0 before.',
  })
  missingCount!: number;

  @ApiPropertyOptional({
    nullable: true,
    description: 'The longest-waiting hand-in still to mark, for "waiting since".',
  })
  oldestUnmarkedAt!: string | null;
}

export class HomeworkSetResult {
  @ApiProperty({ description: 'True when this idempotency key had already set this homework.' })
  replayed!: boolean;

  @ApiProperty({ type: [HomeworkSetSummary], description: 'One per section.' })
  homework!: HomeworkSetSummary[];
}

export class HomeworkMarkingEntry {
  @ApiProperty({ format: 'uuid', description: 'The submission: what a mark is posted to.' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  homeworkId!: string;

  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty()
  studentName!: string;

  @ApiProperty({ enum: ['submitted', 'returned', 'marked'] })
  state!: 'submitted' | 'returned' | 'marked';

  @ApiProperty({ description: 'The current hand-in, counting from 1.' })
  attempt!: number;

  @ApiProperty()
  submittedAt!: string;

  @ApiProperty()
  receivedAt!: string;

  @ApiProperty()
  late!: boolean;

  @ApiProperty()
  text!: string;

  @ApiProperty({ type: [HomeworkFileInfo] })
  files!: HomeworkFileInfo[];

  @ApiPropertyOptional({ nullable: true })
  marks!: number | null;

  @ApiPropertyOptional({ nullable: true })
  feedback!: string | null;

  @ApiProperty({ description: 'Sent back and waiting for the pupil.' })
  returned!: boolean;

  @ApiPropertyOptional({ nullable: true })
  markedByName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  markedAt!: string | null;
}

export class HomeworkMarkResult {
  @ApiProperty({ description: 'True when this idempotency key had already been applied.' })
  replayed!: boolean;

  @ApiProperty({ type: HomeworkMarkingEntry })
  submission!: HomeworkMarkingEntry;
}

export class HomeworkRosterEntry {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty()
  studentName!: string;

  @ApiProperty()
  admissionNo!: string;

  @ApiProperty({ enum: HOMEWORK_PUPIL_STATES })
  state!: HomeworkPupilState;

  @ApiProperty()
  late!: boolean;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  submissionId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  submittedAt!: string | null;
}
