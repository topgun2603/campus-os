import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  Equals,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const PHONE = /^\+[1-9][0-9]{7,14}$/;
const VERSION = /^[0-9]{4}-[0-9]{2}-v[0-9]+$/;

export const CONSENT_PURPOSES = ['child_account', 'school_link', 'minor_self_signup'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export const MINOR_CONSENT_STATES = ['not_needed', 'pending', 'approved'] as const;
export type MinorConsentState = (typeof MINOR_CONSENT_STATES)[number];

// ------------------------------------------------------------- consent text

export class ConsentTextParams {
  @ApiProperty({ enum: CONSENT_PURPOSES })
  @IsIn(CONSENT_PURPOSES)
  purpose!: ConsentPurpose;
}

export class ConsentTextDto {
  @ApiProperty({ enum: CONSENT_PURPOSES })
  purpose!: ConsentPurpose;

  @ApiProperty({
    example: '2026-10-v1',
    description: 'Echo this back when consenting. A consent to any other version is refused.',
  })
  version!: string;

  @ApiProperty({ description: 'Show this, in full, before asking for consent.' })
  body!: string;

  @ApiProperty({ format: 'date-time' })
  publishedAt!: string;
}

/**
 * A parent's agreement, as the client sends it.
 *
 * `accepted` must be the literal `true`. A missing field, `false`, or the
 * string "true" are all refused: the one value that means "yes" is the only
 * one that is accepted as yes.
 */
export class ConsentInput {
  @ApiProperty({ example: '2026-10-v1', description: 'The version of the text that was shown.' })
  @Matches(VERSION, { message: 'textVersion must look like 2026-10-v1.' })
  textVersion!: string;

  @ApiProperty({ example: true, description: 'Must be true.' })
  @IsBoolean()
  @Equals(true, { message: 'Consent must be given to continue.' })
  accepted!: boolean;
}

// ------------------------------------------------------------------ sign-up

export class OpenOtpRequestDto {
  @ApiProperty({ example: '+919876543210', description: 'E.164. Indian mobiles are +91…' })
  @Matches(PHONE, { message: 'phone must be in E.164 format, e.g. +919876543210.' })
  phone!: string;
}

export class OpenSignupDto extends OpenOtpRequestDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  code!: string;

  @ApiProperty({
    example: 'Priya Sharma',
    description:
      'The person signing up. For a learner under 18 only the first word is kept: ' +
      'before a parent approves, a first name is all the platform may hold.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName!: string;

  @ApiPropertyOptional({
    example: 2010,
    description:
      'Year of birth (ADR-0020). Judged by year alone, so the doubt goes to the child: a ' +
      'learner who may still be 12 this year is refused (422, a parent adds them from their ' +
      'own account), and one who may still be 17 needs a parent’s consent. Absent is read as ' +
      'an adult who confirmed 18 or over in the app’s own age gate, as before ADR-0020.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1900)
  @Max(2100)
  yearOfBirth?: number;

  @ApiPropertyOptional({
    example: '+919812345678',
    description:
      'Required for a learner under 18: the parent or guardian who will be texted a code ' +
      'and a link to approve. Must not be the learner’s own number. Ignored for an adult.',
  })
  @IsOptional()
  @Matches(PHONE, { message: 'parentPhone must be in E.164 format, e.g. +919876543210.' })
  parentPhone?: string;

  @ApiPropertyOptional({
    example: 'The Sharmas',
    description: 'What the family is called in the app. Defaults to the parent’s name.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  familyName?: string;
}

export class OpenSignupResultDto {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty()
  refreshToken!: string;

  @ApiProperty({ example: 900 })
  expiresIn!: number;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    type: String,
    description: 'The family this account owns. Null for a learner under 18, who has none.',
  })
  familyId!: string | null;

  @ApiProperty({
    description:
      'True when this call created the account. False for a parent who had already ' +
      'signed up - signing up again signs them in and creates nothing.',
  })
  created!: boolean;

  @ApiProperty({
    enum: MINOR_CONSENT_STATES,
    description:
      'not_needed for an adult. pending for a learner under 18 whose parent has not approved: ' +
      'the account may browse and nothing else. approved once the parent has.',
  })
  parentalConsent!: MinorConsentState;
}

// --------------------------------------------- a minor's parental consent

/** The 43 characters of a 32-byte token in base64url. */
const CONSENT_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export class ConsentRequestParams {
  @ApiProperty({ description: 'The token from the link in the parent’s SMS.' })
  @Matches(CONSENT_TOKEN, { message: 'Not a consent link.' })
  token!: string;
}

export class MinorConsentRequestDto {
  @ApiProperty({ example: 'Aarav', description: 'The learner’s first name, as they gave it.' })
  firstName!: string;

  @ApiProperty({ example: 2011 })
  yearOfBirth!: number;

  @ApiProperty({ example: '+91******3210', description: 'The learner’s phone, masked.' })
  learnerPhone!: string;

  @ApiProperty({ example: '+91******5678', description: 'The phone the code goes to, masked.' })
  parentPhone!: string;

  @ApiProperty({ format: 'date-time', description: 'After this the request and the account are deleted.' })
  expiresAt!: string;

  @ApiProperty({ type: ConsentTextDto, description: 'Show this, in full, before asking.' })
  consentText!: ConsentTextDto;
}

export class ConsentCodeSentDto {
  @ApiProperty({ example: true })
  accepted!: boolean;

  @ApiProperty({ example: 900 })
  expiresInSeconds!: number;
}

export class ApproveMinorConsentDto {
  @ApiProperty({ example: '123456', description: 'The code texted to the parent’s phone.' })
  @IsString()
  @Length(6, 6)
  code!: string;

  @ApiProperty({ example: 'Priya Sharma', description: 'The parent or guardian approving.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  parentName!: string;

  @ApiProperty({ type: ConsentInput, description: 'To the minor_self_signup text shown.' })
  @IsDefined({ message: 'consent is required to approve.' })
  @ValidateNested()
  @Type(() => ConsentInput)
  consent!: ConsentInput;
}

export class DeclineMinorConsentDto {
  @ApiProperty({ example: '123456', description: 'The code texted to the parent’s phone.' })
  @IsString()
  @Length(6, 6)
  code!: string;
}

export class MinorConsentDecisionDto {
  @ApiProperty({ enum: ['approved', 'declined'] })
  outcome!: 'approved' | 'declined';
}

export class WithdrawalCodeRequestDto {
  @ApiProperty({ example: '+919876543210', description: 'The learner’s phone.' })
  @Matches(PHONE, { message: 'learnerPhone must be in E.164 format, e.g. +919876543210.' })
  learnerPhone!: string;

  @ApiProperty({ example: '+919812345678', description: 'The parent’s phone, which gets the code.' })
  @Matches(PHONE, { message: 'parentPhone must be in E.164 format, e.g. +919876543210.' })
  parentPhone!: string;
}

export class WithdrawMinorConsentDto extends WithdrawalCodeRequestDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  code!: string;

  @ApiPropertyOptional({ example: 'We would rather they did not use it yet.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class MyParentalConsentDto {
  @ApiProperty({ enum: MINOR_CONSENT_STATES })
  status!: MinorConsentState;

  @ApiPropertyOptional({ nullable: true, type: String, example: '+91******5678' })
  parentPhone!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date-time',
    description: 'While pending: when the account is deleted unless a parent approves.',
  })
  expiresAt!: string | null;
}

// ------------------------------------------------------------------ children

export class AddChildDto {
  @ApiProperty({ example: 'Aarav Sharma' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName!: string;

  @ApiPropertyOptional({ example: '2015-06-01' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dateOfBirth must be YYYY-MM-DD' })
  dateOfBirth?: string;

  @ApiPropertyOptional({ example: 'Grade 6' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  gradeLabel?: string;

  @ApiProperty({
    type: ConsentInput,
    description: 'Required. A child profile is never written without a recorded consent.',
  })
  // ValidateNested checks a consent that is there and passes one that is not;
  // IsDefined is what makes leaving it out a 400 rather than a child.
  @IsDefined({ message: 'consent is required to add a child.' })
  @ValidateNested()
  @Type(() => ConsentInput)
  consent!: ConsentInput;

  @ApiProperty({
    example: 'b7c1c1a2-3f0e-4c1a-9a51-0d6f1c0e2f11',
    description:
      'Chosen by the client, once per child it adds. Sending the same key again returns ' +
      'the child it already made, so a retried request never adds a second child or ' +
      'records a second consent.',
  })
  @IsString()
  @Length(8, 100)
  idempotencyKey!: string;
}

export class WithdrawConsentDto {
  @ApiPropertyOptional({ example: 'We no longer use the app.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ChildDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  fullName!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  dateOfBirth!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  gradeLabel!: string | null;

  @ApiProperty({ format: 'uuid' })
  consentId!: string;

  @ApiProperty({ example: '2026-10-v1' })
  consentVersion!: string;

  @ApiProperty({ format: 'date-time' })
  consentGivenAt!: string;
}

export class FamilyDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty({ type: [ChildDto] })
  children!: ChildDto[];
}
