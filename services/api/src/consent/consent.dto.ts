import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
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
} from 'class-validator';

const toNumber = ({ value }: { value: unknown }) => (value === undefined ? undefined : Number(value));

/**
 * What a guardian can consent to (0133's pupil_consent_purpose_known).
 *
 *   school_administration    the admission consent: the school's ordinary processing (ADR-0018)
 *   ai_answer_sheet_reading  a scanned answer sheet read by an outside model (ADR-0017)
 *   classroom_recording      a recording that shows the child, on the video service (ADR-0013)
 *   photo_publication        the child's photograph used outside the school
 *   ai_performance_analysis  the child's record read by an outside model for an AI reading of their progress (0297)
 */
export const CONSENT_PURPOSES = [
  'school_administration',
  'ai_answer_sheet_reading',
  'classroom_recording',
  'photo_publication',
  'ai_performance_analysis',
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/** How the school verified it (0133's pupil_consent_method_known). */
export const CONSENT_METHODS = [
  'signed_form',
  'digital_signature',
  'otp',
  'email',
  'in_person',
  'phone',
  'other',
] as const;
export type ConsentMethod = (typeof CONSENT_METHODS)[number];

export const CONSENT_DECISIONS = ['granted', 'withdrawn'] as const;
export type ConsentDecision = (typeof CONSENT_DECISIONS)[number];

/** granted or withdrawn as recorded, or none: nothing on record, which is a gap. */
export const CONSENT_STATES = ['granted', 'withdrawn', 'none'] as const;
export type ConsentState = (typeof CONSENT_STATES)[number];

const KEY = /^[A-Za-z0-9._:-]+$/;

// ------------------------------------------------------------------ params

export class ConsentPupilParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;
}

// ------------------------------------------------------------------ writes

class ConsentEvidenceBase {
  @ApiProperty({ enum: CONSENT_PURPOSES })
  @IsIn(CONSENT_PURPOSES)
  purpose!: ConsentPurpose;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The guardian, when they are a user of this school: must be linked to this pupil as a guardian. ' +
      'Their name and relationship are then taken from the school’s records unless given.',
  })
  @IsOptional()
  @IsUUID()
  guardianUserId?: string;

  @ApiPropertyOptional({
    maxLength: 120,
    example: 'Meera Sharma',
    description: 'Who gave or withdrew consent. Required when guardianUserId is not given.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  givenByName?: string;

  @ApiPropertyOptional({
    maxLength: 40,
    example: 'Mother',
    description: 'Their relationship to the pupil. Required when guardianUserId is not given.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  relationship?: string;

  @ApiProperty({ enum: CONSENT_METHODS, description: 'How the school verified it.' })
  @IsIn(CONSENT_METHODS)
  method!: ConsentMethod;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiProperty({
    maxLength: 200,
    example: 'consent-7f1c…',
    description: 'One per request. A second submit with the same key records nothing and answers with the first.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(KEY, { message: 'idempotencyKey may hold letters, digits and . _ : - only.' })
  idempotencyKey!: string;
}

export class RecordConsentGrant extends ConsentEvidenceBase {
  @ApiProperty({
    maxLength: 200,
    example: 'Admission form 2026/0412, signed',
    description: 'Where the school’s own record of this consent is: a form number, a file reference, a message id.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  evidenceRef!: string;

  @ApiProperty({
    maxLength: 40,
    example: '2026-04',
    description: 'The version of the school’s privacy notice the guardian was given.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  noticeVersion!: string;

  @ApiProperty({
    format: 'date-time',
    description:
      'When the guardian gave it. Not in the future, and not before the latest record already on file for this ' +
      'pupil and purpose.',
  })
  @IsDateString({ strict: true })
  decidedAt!: string;
}

export class RecordConsentWithdrawal extends ConsentEvidenceBase {
  @ApiPropertyOptional({ maxLength: 200, description: 'The school’s own record of the withdrawal, if it has one.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  evidenceRef?: string;

  @ApiPropertyOptional({
    format: 'date-time',
    description: 'When the guardian withdrew it. Omitted, now. It takes effect the moment it is recorded.',
  })
  @IsOptional()
  @IsDateString({ strict: true })
  decidedAt?: string;
}

/**
 * One set of evidence for many pupils: a class's signed forms, collected
 * together (owner, 2026-11-13). Who consented is not typed: each pupil's
 * record names their primary guardian on file, or their only one. A pupil
 * with none, or with several and no primary, is skipped and named, so the
 * school records them one at a time.
 */
export class RecordConsentBulkGrant {
  @ApiProperty({ enum: CONSENT_PURPOSES })
  @IsIn(CONSENT_PURPOSES)
  purpose!: ConsentPurpose;

  @ApiProperty({ type: [String], format: 'uuid', minItems: 1, maxItems: 200, description: 'The pupils, at most 200.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  studentIds!: string[];

  @ApiProperty({ enum: CONSENT_METHODS, description: 'How the school verified it.' })
  @IsIn(CONSENT_METHODS)
  method!: ConsentMethod;

  @ApiProperty({
    maxLength: 200,
    example: 'Consent forms 2026, Grade 8 A file',
    description: 'Where the school keeps these pupils’ forms. The same reference on every record.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  evidenceRef!: string;

  @ApiProperty({ maxLength: 40, example: '2026-04', description: 'The privacy notice version the guardians were given.' })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  noticeVersion!: string;

  @ApiProperty({ format: 'date-time', description: 'When the guardians gave it. Not in the future.' })
  @IsDateString({ strict: true })
  decidedAt!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiProperty({
    maxLength: 150,
    description: 'One per submit. Sent again, pupils already recorded under it are not recorded twice.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  @Matches(KEY, { message: 'idempotencyKey may hold letters, digits and . _ : - only.' })
  idempotencyKey!: string;
}

// ------------------------------------------------------------------- reads

export class ConsentGapQuery {
  @ApiProperty({ enum: CONSENT_PURPOSES })
  @IsIn(CONSENT_PURPOSES)
  purpose!: ConsentPurpose;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'One campus. A campus the caller does not reach narrows to nothing; it never widens anything.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'One section.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

/** The register's state filter: one recorded state, or `missing` for none and withdrawn together. */
export const CONSENT_REGISTER_STATES = ['granted', 'withdrawn', 'none', 'missing'] as const;
export type ConsentRegisterState = (typeof CONSENT_REGISTER_STATES)[number];

export class ConsentRegisterQuery {
  @ApiProperty({ enum: CONSENT_PURPOSES })
  @IsIn(CONSENT_PURPOSES)
  purpose!: ConsentPurpose;

  @ApiPropertyOptional({ enum: CONSENT_REGISTER_STATES, description: 'Omitted, every state.' })
  @IsOptional()
  @IsIn(CONSENT_REGISTER_STATES)
  state?: ConsentRegisterState;

  @ApiPropertyOptional({ maxLength: 100, description: 'Part of a pupil’s name or admission number.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'One campus. A campus the caller does not reach narrows to nothing; it never widens anything.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'One section.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

// ----------------------------------------------------------------- answers

export class ConsentRecordView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ enum: CONSENT_PURPOSES }) purpose!: ConsentPurpose;
  @ApiProperty({ enum: CONSENT_DECISIONS }) decision!: ConsentDecision;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) guardianUserId!: string | null;
  @ApiProperty() givenByName!: string;
  @ApiProperty() relationship!: string;
  @ApiProperty({ enum: CONSENT_METHODS }) method!: ConsentMethod;
  @ApiProperty({ nullable: true, type: String }) evidenceRef!: string | null;
  @ApiProperty({ nullable: true, type: String }) noticeVersion!: string | null;
  @ApiProperty({ format: 'date-time' }) decidedAt!: string;
  @ApiProperty({ nullable: true, type: String }) note!: string | null;
  @ApiProperty() recordedBy!: string;
  @ApiProperty({ format: 'date-time' }) recordedAt!: string;
}

export class ConsentPurposeState {
  @ApiProperty({ enum: CONSENT_PURPOSES }) purpose!: ConsentPurpose;
  @ApiProperty({ enum: CONSENT_STATES, description: 'none: nothing on record, a gap for the school to close.' })
  state!: ConsentState;
  @ApiProperty({ type: ConsentRecordView, nullable: true, description: 'The record the state comes from.' })
  latest!: ConsentRecordView | null;
}

export class PupilConsent {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() studentName!: string;
  @ApiProperty() admissionNo!: string;
  @ApiProperty({ type: [ConsentPurposeState], description: 'Every purpose, in a fixed order.' })
  purposes!: ConsentPurposeState[];
  @ApiProperty({ type: [ConsentRecordView], description: 'Every record, newest first. Nothing is ever removed.' })
  history!: ConsentRecordView[];
}

export class ConsentRecorded {
  @ApiProperty({ description: 'True when this idempotency key was already recorded: nothing was written.' })
  replayed!: boolean;
  @ApiProperty({ type: ConsentRecordView }) record!: ConsentRecordView;
  @ApiProperty({ type: ConsentPurposeState, description: 'Where this purpose stands now.' })
  current!: ConsentPurposeState;
}

export class ConsentGap {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() admissionNo!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty({ nullable: true, type: String }) className!: string | null;
  @ApiProperty({ nullable: true, type: String }) sectionName!: string | null;
  @ApiProperty({ enum: ['withdrawn', 'none'] }) state!: 'withdrawn' | 'none';
  @ApiProperty({ format: 'date-time', nullable: true, type: String, description: 'When it was withdrawn.' })
  since!: string | null;
}

export class ConsentGapPage {
  @ApiProperty({ enum: CONSENT_PURPOSES }) purpose!: ConsentPurpose;
  @ApiProperty({ type: [ConsentGap], description: 'Enrolled pupils in reach with no consent in force.' })
  items!: ConsentGap[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class ConsentRegisterRow {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() admissionNo!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) sectionId!: string | null;
  @ApiProperty({ nullable: true, type: String }) className!: string | null;
  @ApiProperty({ nullable: true, type: String }) sectionName!: string | null;
  @ApiProperty({ enum: CONSENT_STATES }) state!: ConsentState;
  @ApiProperty({ format: 'date-time', nullable: true, type: String, description: 'When the latest record was dated.' })
  since!: string | null;
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'The guardian a bulk grant would name: the primary one, or the only one. Null when there is none.',
  })
  guardianName!: string | null;
  @ApiProperty({ nullable: true, type: String }) guardianRelationship!: string | null;
}

export class ConsentStateCounts {
  @ApiProperty() granted!: number;
  @ApiProperty() withdrawn!: number;
  @ApiProperty() none!: number;
}

export class ConsentSectionCount {
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) sectionId!: string | null;
  @ApiProperty({ description: '"Grade 8 A", or "No section".' }) label!: string;
  @ApiProperty() pupils!: number;
  @ApiProperty({ description: 'Of them, with no consent in force for the purpose.' }) missing!: number;
}

export class ConsentRegisterPage {
  @ApiProperty({ enum: CONSENT_PURPOSES }) purpose!: ConsentPurpose;
  @ApiProperty({ type: [ConsentRegisterRow] }) items!: ConsentRegisterRow[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ description: 'Rows matching every filter.' }) total!: number;
  @ApiProperty({ type: ConsentStateCounts, description: 'Pupils in each state, under every filter but the state.' })
  counts!: ConsentStateCounts;
  @ApiProperty({
    type: [ConsentSectionCount],
    description: 'Every section in reach, in class order, with its pupils and gaps. Search and section filters do not narrow it.',
  })
  sections!: ConsentSectionCount[];
}

export const CONSENT_BULK_SKIPS = ['not_found', 'already_granted', 'no_guardian', 'later_record'] as const;
export type ConsentBulkSkip = (typeof CONSENT_BULK_SKIPS)[number];

export class ConsentBulkSkipped {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ nullable: true, type: String, description: 'Null when the pupil is not found in reach.' })
  fullName!: string | null;
  @ApiProperty({
    enum: CONSENT_BULK_SKIPS,
    description:
      'not_found: no such enrolled pupil in reach. already_granted: consent is in force. no_guardian: no guardian on ' +
      'file, or several and none primary. later_record: a record dated after this one is on file.',
  })
  reason!: ConsentBulkSkip;
}

export class ConsentBulkRecorded {
  @ApiProperty({ description: 'Records written now.' }) recorded!: number;
  @ApiProperty({ description: 'Pupils already recorded under this idempotency key: nothing written for them.' })
  replayed!: number;
  @ApiProperty({ type: [ConsentBulkSkipped] }) skipped!: ConsentBulkSkipped[];
}
