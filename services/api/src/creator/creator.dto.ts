import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Length, Matches, MaxLength } from 'class-validator';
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
