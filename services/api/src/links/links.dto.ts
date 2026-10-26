import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDefined,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ConsentInput } from '../open/open.dto';
import { LINK_CODE_DEFAULT_HOURS, LINK_CODE_MAX_HOURS } from './link-code';

// ------------------------------------------------------------ the school

export class IssueLinkCodeDto {
  @ApiPropertyOptional({
    example: '+919876543210',
    description:
      'The parent’s number as the school has it. When given, only a family signed up ' +
      'with that number can use the code.',
  })
  @IsOptional()
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'forPhone must be in E.164 format.' })
  forPhone?: string;

  @ApiPropertyOptional({
    example: LINK_CODE_DEFAULT_HOURS,
    description: `How long the code works. Default ${LINK_CODE_DEFAULT_HOURS}, at most ${LINK_CODE_MAX_HOURS}.`,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(LINK_CODE_MAX_HOURS)
  expiresInHours?: number;
}

export class LinkCodeIssuedDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    example: '7K2QF-9XM4A',
    description: 'Shown once. Only its hash is kept; a lost code is replaced, not looked up.',
  })
  code!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  forPhone!: string | null;
}

export class StudentLinkParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  linkId!: string;
}

export class UnlinkDto {
  @ApiPropertyOptional({ example: 'Custody order on file.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class FamilyLinkDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'The parent, as they named themselves when signing up.' })
  familyLabel!: string;

  @ApiProperty({ example: 'Mother' })
  relationship!: string;

  @ApiProperty({ format: 'date-time' })
  linkedAt!: string;

  @ApiPropertyOptional({ format: 'date-time', nullable: true, type: String })
  unlinkedAt!: string | null;

  @ApiPropertyOptional({ enum: ['school', 'family'], nullable: true, type: String })
  unlinkedBySide!: 'school' | 'family' | null;
}

// ------------------------------------------------------------ the family

export class LinkToSchoolDto {
  @ApiProperty({ example: 'greenwood-public', description: 'The school’s subdomain, as on the slip.' })
  @Matches(/^[a-z][a-z0-9-]{1,62}$/, { message: 'schoolSlug is not a valid subdomain.' })
  schoolSlug!: string;

  @ApiProperty({ example: '7K2QF-9XM4A' })
  @IsString()
  @MaxLength(20)
  code!: string;

  @ApiProperty({ example: 'Mother' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  relationship!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'A child profile in this family that is the same child, if there is one.',
  })
  @IsOptional()
  @IsUUID()
  learnerId?: string;

  @ApiProperty({ type: ConsentInput, description: 'Consent to the current school_link text.' })
  @IsDefined({ message: 'consent is required to link a school.' })
  @ValidateNested()
  @Type(() => ConsentInput)
  consent!: ConsentInput;
}

export class SchoolLinkDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  schoolName!: string;

  @ApiProperty({ description: 'The slug to sign in to the school with, by the same phone.' })
  schoolSlug!: string;

  @ApiProperty({ description: 'The child, as the school has them.' })
  studentName!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  learnerId!: string | null;

  @ApiProperty({ format: 'date-time' })
  linkedAt!: string;

  @ApiPropertyOptional({ format: 'date-time', nullable: true, type: String })
  unlinkedAt!: string | null;

  @ApiPropertyOptional({ enum: ['school', 'family'], nullable: true, type: String })
  unlinkedBySide!: 'school' | 'family' | null;
}
