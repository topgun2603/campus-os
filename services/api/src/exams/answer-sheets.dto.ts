import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsUUID } from 'class-validator';

/** The multipart fields beside the file. */
export class UploadAnswerSheet {
  @ApiProperty({ format: 'uuid', description: 'The pupil whose sheet this is.' })
  @IsUUID()
  studentId!: string;
}

export class AnswerSheetScan {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  paperId!: string;

  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ enum: ['photo', 'pdf'] })
  kind!: string;

  @ApiProperty({ example: 'image/jpeg' })
  contentType!: string;

  @ApiProperty()
  sizeBytes!: number;

  @ApiProperty({ type: Number, nullable: true })
  width!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  height!: number | null;

  @ApiProperty({ format: 'date-time' })
  uploadedAt!: string;

  @ApiProperty({
    example: '/v1/exams/scans/0190.../image',
    description: 'A path on this API, asked again on every request. Never the URL in the store.',
  })
  imageUrl!: string;
}

export class ReadAnswerSheets {
  @ApiPropertyOptional({
    type: [String],
    description:
      'Read these scans of this paper, again if they were read before (an undecided read is ' +
      'superseded). Omitted: the newest scan of every pupil whose sheet has no open or confirmed read.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @IsUUID('all', { each: true })
  scanIds?: string[];
}

/** Where on the page a mark was read, as fractions of the page from its top-left. */
export class AnswerSheetRegion {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 0.82 })
  x!: number;

  @ApiProperty({ example: 0.31 })
  y!: number;

  @ApiProperty({ example: 0.1 })
  width!: number;

  @ApiProperty({ example: 0.05 })
  height!: number;
}

export class AnswerSheetQuestion {
  @ApiProperty({ example: '3' })
  number!: string;

  @ApiProperty({ example: 5 })
  maxMarks!: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Null: no legible mark.' })
  marks!: number | null;

  @ApiProperty({ example: 0.62 })
  confidence!: number;

  @ApiProperty({ type: AnswerSheetRegion, nullable: true, description: 'The crop to highlight on the scan.' })
  region!: AnswerSheetRegion | null;

  @ApiProperty({ description: 'Under the confidence floor or unread: the teacher must answer it.' })
  needsReview!: boolean;
}

/** One read in the review queue: an undecided proposal of kind ocr. */
export class AnswerSheetRead {
  @ApiProperty({ format: 'uuid', description: 'Confirm or reject it at /v1/ai/proposals/{id}.' })
  proposalId!: string;

  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ example: 'Asha Menon' })
  studentName!: string;

  @ApiProperty({ example: 'ADM-0042' })
  admissionNo!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  scanId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  imageUrl!: string | null;

  @ApiProperty({ example: 'anthropic/claude-haiku-5-5' })
  model!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: Number, nullable: true, description: 'The lowest field confidence.' })
  confidence!: number | null;

  @ApiProperty({ description: 'Flagged questions or a total mismatch: confirm only after review.' })
  needsReview!: boolean;

  @ApiProperty({ type: [String] })
  reasons!: string[];

  @ApiProperty({ type: [AnswerSheetQuestion] })
  questions!: AnswerSheetQuestion[];

  @ApiProperty({ type: Number, nullable: true })
  readTotal!: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'The total written on the sheet.' })
  writtenTotal!: number | null;

  @ApiProperty()
  totalMismatch!: boolean;

  @ApiProperty({ type: Number, nullable: true, description: 'Every read paid for this sheet, in US dollars.' })
  costUsd!: number | null;

  @ApiProperty({ description: 'True when an idempotent retry answered with the read on file.' })
  replayed!: boolean;
}

export class AnswerSheetSkipped {
  @ApiProperty({ format: 'uuid' })
  scanId!: string;

  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({
    example: 'consent_missing',
    description:
      'consent_missing, consent_withdrawn, already_confirmed, not_permitted, addon_disabled, ' +
      'addon_cap_reached, or the own code the AI service gave for a sheet it could not read.',
  })
  code!: string;

  @ApiProperty({ example: 'No consent to AI reading of answer sheets is on record. Mark this sheet by hand.' })
  reason!: string;
}

export class AnswerSheetReadResult {
  @ApiProperty({ type: [AnswerSheetRead] })
  read!: AnswerSheetRead[];

  @ApiProperty({ type: [AnswerSheetSkipped] })
  skipped!: AnswerSheetSkipped[];

  @ApiProperty({ description: 'Unread sheets beyond this batch of 40. Ask again to read them.' })
  remaining!: number;
}

export class AnswerSheetQueue {
  @ApiProperty({ format: 'uuid' })
  paperId!: string;

  @ApiProperty({ description: 'Undecided reads in reach of the caller.' })
  open!: number;

  @ApiProperty({ description: 'Of those, the ones that need review before they can be confirmed.' })
  needsReview!: number;

  @ApiProperty({ description: 'Pupils whose newest scan has no open or confirmed read.' })
  unread!: number;

  @ApiProperty({
    type: [AnswerSheetRead],
    description: 'Reads needing review first, least sure first; then the rest, oldest first.',
  })
  items!: AnswerSheetRead[];
}
