import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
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
    description: 'The name on the creator’s PAN and bank account, for KYC and the bill of supply.',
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
}

export class CreatorSignupResultDto {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty()
  refreshToken!: string;

  @ApiProperty({ example: 900 })
  expiresIn!: number;

  @ApiProperty({ format: 'uuid', description: 'The creator’s own tenant.' })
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
}
