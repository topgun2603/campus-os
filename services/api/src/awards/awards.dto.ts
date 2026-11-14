import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

/** The same closed lists are CHECK constraints in 0291. */
export const AWARD_CATEGORIES = ['academic', 'sports', 'arts', 'conduct', 'other'] as const;
export type AwardCategory = (typeof AWARD_CATEGORIES)[number];

export const AWARD_LEVELS = ['class', 'school', 'district', 'state', 'national', 'international'] as const;
export type AwardLevel = (typeof AWARD_LEVELS)[number];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class AwardParams {
  @ApiProperty({ format: 'uuid', description: 'The student.' })
  @IsUUID()
  id!: string;

  @ApiProperty({ format: 'uuid', description: 'The award.' })
  @IsUUID()
  awardId!: string;
}

export class CreateAward {
  @ApiProperty({ maxLength: 160, example: 'First place, inter-school science quiz' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title!: string;

  @ApiProperty({ enum: AWARD_CATEGORIES })
  @IsIn(AWARD_CATEGORIES)
  category!: AwardCategory;

  @ApiProperty({ enum: AWARD_LEVELS, description: 'How far the competition or recognition reached.' })
  @IsIn(AWARD_LEVELS)
  level!: AwardLevel;

  @ApiProperty({ format: 'date', example: '2026-08-15', description: 'The day it was awarded. Not in the future.' })
  @Matches(DAY, { message: 'awardedOn must be a date, YYYY-MM-DD.' })
  awardedOn!: string;

  @ApiPropertyOptional({ maxLength: 1000, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}

/** Any of the fields; `note: null` clears the note. */
export class UpdateAward {
  @ApiPropertyOptional({ maxLength: 160 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title?: string;

  @ApiPropertyOptional({ enum: AWARD_CATEGORIES })
  @IsOptional()
  @IsIn(AWARD_CATEGORIES)
  category?: AwardCategory;

  @ApiPropertyOptional({ enum: AWARD_LEVELS })
  @IsOptional()
  @IsIn(AWARD_LEVELS)
  level?: AwardLevel;

  @ApiPropertyOptional({ format: 'date', description: 'Not in the future.' })
  @IsOptional()
  @Matches(DAY, { message: 'awardedOn must be a date, YYYY-MM-DD.' })
  awardedOn?: string;

  @ApiPropertyOptional({ maxLength: 1000, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}

export class AwardCertificate {
  @ApiProperty({ example: 'quiz-certificate.pdf' }) name!: string;
  @ApiProperty({ enum: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] }) contentType!: string;
  @ApiProperty({ example: 182044 }) bytes!: number;
}

export class AwardView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ format: 'uuid', description: 'The pupil’s campus when it was recorded.' }) branchId!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: AWARD_CATEGORIES }) category!: AwardCategory;
  @ApiProperty({ enum: AWARD_LEVELS }) level!: AwardLevel;
  @ApiProperty({ format: 'date' }) awardedOn!: string;
  @ApiProperty({
    example: '2026-27',
    description: 'The academic year the day falls in (April to March), for grouping on the profile.',
  })
  academicYear!: string;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({
    type: AwardCertificate,
    nullable: true,
    description: 'The scanned certificate, if one was attached. Read it from the certificate route.',
  })
  certificate!: AwardCertificate | null;
  @ApiProperty({ description: 'Who recorded it.' }) recordedBy!: string;
  @ApiProperty({ format: 'date-time' }) recordedAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class AwardList {
  @ApiProperty({ type: [AwardView], description: 'Newest first.' })
  items!: AwardView[];
}

export class AwardRemoval {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() removed!: true;
}
