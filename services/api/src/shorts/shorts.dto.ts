import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from 'class-validator';

/** The longest a short may be: two minutes (ADR-0024, raised from 60 s by S4-API-28). */
export const SHORT_MAX_SECONDS = 120;

export const SHORT_STATES = [
  'awaiting_upload',
  'processing',
  'needs_fixing',
  'ready',
  'in_review',
  'live',
  'rejected',
  'withdrawn',
  'delisted',
] as const;
export type ShortState = (typeof SHORT_STATES)[number];

export const SHORT_PROBLEMS = ['not_vertical', 'too_long', 'video_failed'] as const;
export type ShortProblem = (typeof SHORT_PROBLEMS)[number];

export class CreateShortDto {
  @ApiProperty({ example: 'The discriminant in 40 seconds', maxLength: 300 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  caption!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'A course of the creator’s own to point learners to.' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  courseId?: string | null;

  @ApiProperty({
    example: 42,
    description:
      'The clip’s length as the browser read it, so a long clip is refused before it is uploaded. ' +
      'What decides is the provider’s measurement on submit.',
  })
  @IsInt()
  @Min(1)
  @Max(SHORT_MAX_SECONDS)
  durationSeconds!: number;
}

export class UpdateShortDto {
  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  caption?: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Null removes the link.' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  courseId?: string | null;
}

export class CreatorShortDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() caption!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) courseId!: string | null;
  @ApiProperty({ nullable: true, type: String }) courseTitle!: string | null;
  @ApiProperty({
    enum: SHORT_STATES,
    description:
      'Where the short stands: awaiting its upload, processing, needs fixing (see problem), ready to submit, ' +
      'in review, live on the feed, rejected (see reviewNote), withdrawn by the creator, or delisted by the platform.',
  })
  state!: ShortState;
  @ApiProperty({ enum: SHORT_PROBLEMS, nullable: true, type: String, description: 'Why a ready video cannot be a short.' })
  problem!: ShortProblem | null;
  @ApiProperty({ nullable: true, type: String, description: 'The reviewer’s reason, when rejected or delisted.' })
  reviewNote!: string | null;
  @ApiProperty({ nullable: true, type: Number }) durationSeconds!: number | null;
  @ApiProperty({ nullable: true, type: Number }) width!: number | null;
  @ApiProperty({ nullable: true, type: Number }) height!: number | null;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) submittedAt!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class ShortUploadDto {
  @ApiProperty({ format: 'uuid' }) shortId!: string;
  @ApiProperty({ description: 'The one-time URL the browser PUTs the clip to.' }) uploadUrl!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}
