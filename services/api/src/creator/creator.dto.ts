import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import { OpenOtpRequestDto } from '../open/open.dto';

/** A code to a phone, for a creator's sign-up. The same shape as open learning's. */
export class CreatorOtpRequestDto extends OpenOtpRequestDto {}

export class CreatorSignupDto extends OpenOtpRequestDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  code!: string;

  @ApiProperty({ example: 'Maths with Meera', description: 'What learners see on the marketplace.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  displayName!: string;

  @ApiProperty({
    example: 'Meera Krishnan',
    description: 'The name on the creatorâ€™s PAN and bank account, for KYC and the bill of supply.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  legalName!: string;

  @ApiProperty({
    example: '29',
    description: 'Two-digit GST state code the creator supplies from (29 is Karnataka).',
  })
  @Matches(/^[0-9]{2}$/, { message: 'stateCode must be a two-digit GST state code, e.g. 29.' })
  stateCode!: string;

  @ApiPropertyOptional({
    description:
      'A Firebase ID token (Google or an email link, ADR-0030) to add its verified email to the account ' +
      'this code signs in to, so the email signs in to it from then on. Checked before the code is spent: ' +
      'a token that does not verify is refused (401, reason firebase_token) and the code stays unspent.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  firebaseIdToken?: string;
}

export const MARKET_ACCOUNTS = ['creator', 'learner'] as const;
export type MarketAccount = (typeof MARKET_ACCOUNTS)[number];

/**
 * Signing in on the marketplace with a code asked for in the open learning
 * tenant (POST /v1/auth/otp/request with its slug, or creator/signup/otp).
 */
export class CreatorSignInDto extends OpenOtpRequestDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  code!: string;

  @ApiPropertyOptional({
    enum: MARKET_ACCOUNTS,
    default: 'creator',
    description:
      'Which account to sign in to when the phone holds both. A phone that holds only one is signed in ' +
      'to that one whatever this says.',
  })
  @IsOptional()
  @IsIn(MARKET_ACCOUNTS)
  prefer?: MarketAccount;

  @ApiPropertyOptional({
    description:
      'A Firebase ID token (Google or an email link, ADR-0030) to add its verified email to the account ' +
      'this code signs in to, so the email signs in to it from then on. Checked before the code is spent: ' +
      'a token that does not verify is refused (401, reason firebase_token) and the code stays unspent.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  firebaseIdToken?: string;
}

export class CreatorSignInResultDto {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty()
  refreshToken!: string;

  @ApiProperty({ example: 900 })
  expiresIn!: number;

  @ApiProperty({ enum: MARKET_ACCOUNTS, description: 'Which account the tokens are for.' })
  account!: MarketAccount;

  @ApiProperty({ format: 'uuid' })
  tenantId!: string;

  @ApiProperty({ example: 'creator-0f3a9c21b7d4' })
  tenantSlug!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'With firebaseIdToken: the email now on the account. Null when it could not be added - it is ' +
      'another account’s, or the account already has a different one. Absent without a token.',
  })
  linkedEmail?: string | null;
}

/** Signing in on the marketplace with what Firebase proved: a Google account or an opened email link. */
export class MarketFirebaseSignInDto {
  @ApiProperty({ description: 'The Firebase ID token from the client’s Google or email-link sign-in (ADR-0030).' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  idToken!: string;

  @ApiPropertyOptional({
    enum: MARKET_ACCOUNTS,
    default: 'creator',
    description: 'Which account to sign in to when the email holds both, as for a phone code.',
  })
  @IsOptional()
  @IsIn(MARKET_ACCOUNTS)
  prefer?: MarketAccount;

  @ApiPropertyOptional({
    default: false,
    description:
      'Only the preferred account will do: an email that holds only the other is answered as holding ' +
      'none. Sign-up uses it, so a parent joining as a teacher is not signed in as a parent instead.',
  })
  @IsOptional()
  @IsBoolean()
  strict?: boolean;
}

export class MarketFirebaseSignInResultDto extends CreatorSignInResultDto {
  @ApiProperty({ example: 'meera@example.com', description: 'The verified email that signed in.' })
  email!: string;
}

/** Which ways in this deployment offers, so a sign-in page draws only the ones that work. */
export class SignInMethodsDto {
  @ApiProperty({ description: 'A one-time code to a phone. Always.' })
  phone!: boolean;

  @ApiProperty({ description: 'Continue with Google, through Firebase. Off until FIREBASE_PROJECT_ID is set.' })
  google!: boolean;

  @ApiProperty({ description: 'A sign-in link by email, sent by Firebase. Off until FIREBASE_PROJECT_ID is set.' })
  emailLink!: boolean;
}

export class CreatorSignupResultDto {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty()
  refreshToken!: string;

  @ApiProperty({ example: 900 })
  expiresIn!: number;

  @ApiProperty({ format: 'uuid', description: 'The creatorâ€™s own tenant.' })
  tenantId!: string;

  @ApiProperty({
    example: 'creator-0f3a9c21b7d4',
    description: 'The tenant slug to sign in with later (POST /v1/auth/otp), like any other membership.',
  })
  tenantSlug!: string;

  @ApiProperty({
    description:
      'True when this call opened the creator tenant. False for a phone that already had one - ' +
      'signing up again signs in and changes nothing.',
  })
  created!: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'With firebaseIdToken: the email now on the account. Null when it could not be added - it is ' +
      'another account’s, or the account already has a different one. Absent without a token.',
  })
  linkedEmail?: string | null;
}

export class CreatorProfileDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  tenantId!: string;

  @ApiProperty({ example: 'creator-0f3a9c21b7d4' })
  tenantSlug!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty()
  legalName!: string;

  @ApiProperty({ example: '29' })
  stateCode!: string;

  @ApiProperty({ example: 'Karnataka' })
  stateName!: string;

  @ApiProperty({ example: '+919876543210' })
  phone!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, nullable: true, description: 'A short introduction for learners. Null: none yet.' })
  bio!: string | null;

  @ApiProperty({ type: [String], example: ['Algebra', 'Geometry'], description: 'What they teach, at most eight.' })
  subjects!: string[];

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the photograph last changed; null when there is none. Read it at GET /v1/creator/me/photo.',
  })
  photoUpdatedAt!: string | null;
}

/**
 * What a creator may change about themselves. Absent fields are left as they
 * are; `bio: null` or a blank bio clears it. The legal name and GST state are
 * not here: they are what KYC and past bills of supply were made out from.
 */
export class UpdateCreatorProfileDto {
  @ApiPropertyOptional({ example: 'Maths with Meera', description: 'What learners see on the marketplace.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  displayName?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 600, description: 'Null or blank clears it.' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  bio?: string | null;

  @ApiPropertyOptional({ type: [String], maxItems: 8, description: 'Replaces the list. Each at most 40 characters.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  subjects?: string[];
}

/** The version of the below-threshold words a creator agrees to (ADR-0020). */
export const TURNOVER_DECLARATION_VERSION = 'turnover-below-threshold-v1';

export const TURNOVER_DECLARATION_TEXT =
  'My aggregate turnover this financial year is below the GST registration threshold, and I am not ' +
  'registered for GST. I will record my GSTIN here before I register or cross the threshold.';

/**
 * A creator's GST standing: a GSTIN, or the below-threshold declaration.
 * Exactly one of the two.
 */
export class SetCreatorGstDto {
  @ApiPropertyOptional({
    example: '29ABCDE1234F1Z5',
    description: 'The creatorâ€™s GSTIN, registered in the state they supply from. Sales are then tax invoices.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  gstin?: string;

  @ApiPropertyOptional({
    description:
      'True: the creator declares their turnover below the registration threshold, in the words of ' +
      '`declarationText`. Sales are then bills of supply with no GST. Clears any GSTIN recorded.',
  })
  @IsOptional()
  @IsBoolean()
  belowThreshold?: boolean;
}

export class CreatorGstDto {
  @ApiProperty({
    enum: ['registered', 'below_threshold', 'undeclared'],
    description: 'undeclared: neither, and nothing can be sold until one of the two is recorded.',
  })
  status!: 'registered' | 'below_threshold' | 'undeclared';

  @ApiPropertyOptional({ nullable: true, example: '29ABCDE1234F1Z5' })
  gstin!: string | null;

  @ApiProperty({ example: '29' })
  stateCode!: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  declaredAt!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'turnover-below-threshold-v1' })
  declarationVersion!: string | null;

  @ApiProperty({ description: 'The words a below-threshold declaration agrees to, in this version.' })
  declarationText!: string;

  @ApiPropertyOptional({
    nullable: true,
    enum: ['tax_invoice', 'bill_of_supply'],
    description: 'What a learner who buys now is given. Null while undeclared.',
  })
  documentKind!: 'tax_invoice' | 'bill_of_supply' | null;
}
