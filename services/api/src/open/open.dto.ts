import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  Equals,
  IsBoolean,
  IsDefined,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

const PHONE = /^\+[1-9][0-9]{7,14}$/;
const VERSION = /^[0-9]{4}-[0-9]{2}-v[0-9]+$/;

export const CONSENT_PURPOSES = ['child_account', 'school_link'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/**
 * The one confirmation on the sign-up form (ADR-0020 section 4, as amended by
 * META-73). The version is recorded with it in the sign-up's audit event, so a
 * later change of wording is a new version, never a silent edit.
 */
export const ADULT_CONFIRMATION = {
  version: '2026-10-v1',
  text: 'I am 18 or older. Parents add their children after signing up.',
} as const;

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

  @ApiProperty({ example: 'Priya Sharma', description: 'The adult signing up.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({
    example: true,
    description:
      'The form’s one required confirmation: "I am 18 or older. Parents add their children ' +
      'after signing up." Only adults sign up (ADR-0020 section 4); a child never does, and is ' +
      'added by a parent from their own account. Anything but true is refused (422) before ' +
      'the code is spent. Recorded, with its text version, in the sign-up’s audit event.',
  })
  @IsDefined({ message: 'adultConfirmed is required: only adults sign up.' })
  @IsBoolean()
  adultConfirmed!: boolean;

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

/**
 * Signing up with what Firebase proved - a Google account or an opened email
 * link (ADR-0030, S4-PUB-26) - instead of a phone code. The account is made
 * with the verified email and no phone; everything else is as the phone
 * sign-up: adults only, the confirmation recorded, a family and the preset.
 */
export class OpenFirebaseSignupDto {
  @ApiProperty({ description: 'The Firebase ID token from the client�s Google or email-link sign-in.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  idToken!: string;

  @ApiProperty({ example: 'Priya Sharma', description: 'The adult signing up.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({
    example: true,
    description:
      'The same one required confirmation as the phone sign-up. Anything but true is refused (422) ' +
      'before anything is written.',
  })
  @IsDefined({ message: 'adultConfirmed is required: only adults sign up.' })
  @IsBoolean()
  adultConfirmed!: boolean;

  @ApiPropertyOptional({
    example: 'The Sharmas',
    description: 'What the family is called in the app. Defaults to the parent�s name.',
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

  @ApiProperty({ format: 'uuid' })
  familyId!: string;

  @ApiProperty({
    description:
      'True when this call created the account. False for a parent who had already ' +
      'signed up - signing up again signs them in and creates nothing.',
  })
  created!: boolean;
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
