import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { commaList, PageQuery } from '../common/paging';
import { IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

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

export const SHORT_SORTS = ['newest', 'oldest', 'caption_asc', 'caption_desc'] as const;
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

  @ApiPropertyOptional({
    minimum: 0,
    maximum: SHORT_MAX_SECONDS,
    description: 'Where in the clip to take the thumbnail frame from. Ignored while a cover is uploaded.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(SHORT_MAX_SECONDS)
  thumbnailSeconds?: number;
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
  @ApiProperty({ description: 'Where in the clip the thumbnail frame is taken from, unless there is a cover.' })
  thumbnailSeconds!: number;
  @ApiProperty({ description: 'Whether an uploaded cover image is the thumbnail.' }) hasCover!: boolean;
  @ApiProperty({ description: 'Changes when the thumbnail does: add it to the thumbnail URL.' }) thumbnailVersion!: string;
}

export class ShortUploadDto {
  @ApiProperty({ format: 'uuid' }) shortId!: string;
  @ApiProperty({ description: 'The one-time URL the browser PUTs the clip to.' }) uploadUrl!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

// ------------------------------------------------- review and the feed (S4-API-27)

export const MARKET_SHORT_STATUSES = ['pending', 'listed', 'rejected', 'withdrawn', 'delisted'] as const;

export class PlatformShortQuery {
  @ApiPropertyOptional({ enum: MARKET_SHORT_STATUSES, default: 'pending' })
  @IsOptional()
  @IsIn(MARKET_SHORT_STATUSES)
  status?: (typeof MARKET_SHORT_STATUSES)[number];
}

export class PlatformShortDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() caption!: string;
  @ApiProperty() sellerName!: string;
  @ApiProperty({ format: 'uuid' }) sellerTenantId!: string;
  @ApiProperty({ nullable: true, type: String, description: 'The linked course, when it is on the shelf.' })
  courseTitle!: string | null;
  @ApiProperty() durationSeconds!: number;
  @ApiProperty() width!: number;
  @ApiProperty() height!: number;
  @ApiProperty({ enum: MARKET_SHORT_STATUSES }) status!: (typeof MARKET_SHORT_STATUSES)[number];
  @ApiProperty({ nullable: true, type: String }) reviewNote!: string | null;
  @ApiProperty({ format: 'date-time' }) submittedAt!: string;
  @ApiProperty() submittedByLabel!: string;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) decidedAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) decidedByLabel!: string | null;
  @ApiProperty({ description: 'Learners’ reports still open on it.' }) openReports!: number;
  @ApiProperty() viewCount!: number;
}

export class ShortDecisionDto {
  @ApiProperty({ minLength: 5, maxLength: 500, description: 'What the creator is told.' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class ShortPlaybackDto {
  @ApiProperty({ description: 'An HLS URL with a short-lived token in it.' }) url!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class FeedSellerDto {
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String, description: 'Their teacher page, when they have a course on the shelf.' })
  slug!: string | null;
  @ApiProperty({ nullable: true, type: String, description: 'For /v1/market/creators/{slug}/photo.' })
  photoVersion!: string | null;
}

export class FeedCourseDto {
  @ApiProperty() slug!: string;
  @ApiProperty() title!: string;
  @ApiProperty() totalPaise!: number;
}

export class FeedShortDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() caption!: string;
  @ApiProperty() durationSeconds!: number;
  @ApiProperty() width!: number;
  @ApiProperty() height!: number;
  @ApiProperty({ type: FeedSellerDto }) seller!: FeedSellerDto;
  @ApiProperty({ type: FeedCourseDto, nullable: true }) course!: FeedCourseDto | null;
  @ApiProperty({ format: 'date-time' }) listedAt!: string;
  @ApiProperty({ description: 'For /v1/market/shorts/{id}/thumbnail?v=…, so a new thumbnail is a new address.' })
  thumbnailVersion!: string;
  @ApiProperty({ description: 'How many accounts like it. Who they are is never shown.' })
  likeCount!: number;
}

export class FeedPageDto {
  @ApiProperty({ type: [FeedShortDto] }) items!: FeedShortDto[];
  @ApiProperty({ nullable: true, type: String }) nextCursor!: string | null;
}

export class FeedQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) cursor?: string;

  @ApiPropertyOptional({
    description:
      "The host of a white-label site or app (S4-API-40). Shorts are the whole marketplace's, so a live brand " +
      'that lists only its own courses gets none.',
    maxLength: 253,
  })
  @IsOptional()
  @IsString()
  @MaxLength(253)
  brand?: string;
}

export const SHORT_REPORT_REASONS = ['misleading', 'inappropriate', 'copyright', 'unsafe_for_children', 'spam', 'other'] as const;

export class ReportShortDto {
  @ApiProperty({ enum: SHORT_REPORT_REASONS })
  @IsIn(SHORT_REPORT_REASONS)
  reason!: (typeof SHORT_REPORT_REASONS)[number];

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

export class ShortReportReceivedDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
}

// ------------------------------------------------------------- likes (S4-API-36)

export class ShortLikeDto {
  @ApiProperty({ description: 'Whether this account likes the short now.' }) liked!: boolean;
  @ApiProperty() likeCount!: number;
}

export class ShortLikedQuery {
  @ApiProperty({ description: 'Shorts to ask about, comma separated: the page of the feed on screen. At most 50.' })
  @IsString()
  @MaxLength(50 * 37)
  ids!: string;
}

export class ShortsLikedDto {
  @ApiProperty({ type: [String], description: 'Which of the asked shorts this account likes.' }) liked!: string[];
}

// --------------------------------------------------- the studio's table (S4-PUB-23)

export class CreatorShortsQuery extends PageQuery {
  @ApiPropertyOptional({ type: String, example: 'live,in_review', description: 'Several states, comma separated.' })
  @IsOptional()
  @Transform(commaList)
  @IsIn(SHORT_STATES, { each: true })
  states?: ShortState[];

  @ApiPropertyOptional({ format: 'uuid', description: 'Shorts linked to this course.' })
  @IsOptional()
  @IsUUID()
  courseId?: string;

  @ApiPropertyOptional({ enum: SHORT_SORTS, description: 'Defaults to newest.' })
  @IsOptional()
  @IsIn(SHORT_SORTS)
  sort?: (typeof SHORT_SORTS)[number];
}

export class CreatorShortsPage {
  @ApiProperty({ type: [CreatorShortDto] }) items!: CreatorShortDto[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number' },
    description: 'Shorts per state, with every filter but the state.',
  })
  facets!: { state: Record<ShortState, number> };
}
