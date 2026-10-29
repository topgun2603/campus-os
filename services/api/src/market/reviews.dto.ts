import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PageQuery } from '../common/paging';

/** "4,5" or ["4","5"] as [4, 5]: a faceted filter's several values. */
const toStars = ({ value }: { value: unknown }): unknown => {
  const parts = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [value];
  return parts.map((p) => Number(String(p).trim()));
};
const toBool = ({ value }: { value: unknown }): unknown =>
  value === 'true' || value === true ? true : value === 'false' || value === false ? false : value;

// ------------------------------------------------------------------ shapes

export class CourseRatingSummary {
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'To one decimal. Null with no reviews.' })
  average!: number | null;
  @ApiProperty() count!: number;
  @ApiProperty({ type: [Number], description: 'How many gave 1, 2, 3, 4 and 5 stars, in that order.' })
  byStars!: number[];
}

export class ReviewReply {
  @ApiProperty() body!: string;
  @ApiProperty({ description: 'Who replied: the seller.' }) sellerName!: string;
  @ApiProperty({ format: 'date-time' }) repliedAt!: string;
}

/** A review as anyone reads it on the course page. */
export class PublicReview {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ minimum: 1, maximum: 5 }) stars!: number;
  @ApiPropertyOptional({ nullable: true, type: String }) body!: string | null;
  @ApiProperty({ description: 'The writer’s first name.' }) reviewerName!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiPropertyOptional({ nullable: true, type: String, format: 'date-time' }) editedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: ReviewReply }) reply!: ReviewReply | null;
}

export class PublicReviewPage {
  @ApiProperty({ type: [PublicReview] }) items!: PublicReview[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: CourseRatingSummary, description: 'Of every visible review, whatever the filters.' })
  summary!: CourseRatingSummary;
}

/** The writer's own review, which also says whether the platform hid it. */
export class OwnReview extends PublicReview {
  @ApiProperty({ enum: ['visible', 'hidden'] }) status!: 'visible' | 'hidden';
}

export class MyReview {
  @ApiProperty() courseTitle!: string;
  @ApiProperty({ description: 'False once the purchase is refunded.' }) mayReview!: boolean;
  @ApiPropertyOptional({ nullable: true, type: OwnReview }) review!: OwnReview | null;
}

/** A review in the creator's list: which course, and whether they replied. */
export class CreatorReview extends OwnReview {
  @ApiProperty({ format: 'uuid', description: 'The catalogue entry.' }) entryId!: string;
  @ApiProperty() courseTitle!: string;
}

export class ReviewFacets {
  @ApiProperty({ type: [Number], description: 'Matches per star, 1 to 5, with every filter but stars.' })
  stars!: number[];
  @ApiProperty({ description: 'Matches with a reply, with every filter but replied.' }) replied!: number;
  @ApiProperty({ description: 'Matches without a reply, with every filter but replied.' }) unreplied!: number;
}

export class CreatorReviewPage {
  @ApiProperty({ type: [CreatorReview] }) items!: CreatorReview[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: ReviewFacets }) facets!: ReviewFacets;
}

/** A review as the platform sees it: the seller, and why it was hidden. */
export class PlatformReview extends CreatorReview {
  @ApiProperty() sellerName!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) hiddenReason!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) hiddenByLabel!: string | null;
}

export class PlatformReviewPage {
  @ApiProperty({ type: [PlatformReview] }) items!: PlatformReview[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: ReviewFacets }) facets!: ReviewFacets;
}

// ----------------------------------------------------------------- queries

const SORTS = ['newest', 'oldest', 'highest', 'lowest'] as const;
export type ReviewSort = (typeof SORTS)[number];

class ReviewFilters extends PageQuery {
  @ApiPropertyOptional({
    type: String,
    example: '4,5',
    description: 'Only these stars, comma separated.',
  })
  @IsOptional()
  @Transform(toStars)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(5, { each: true })
  stars?: number[];

  @ApiPropertyOptional({ enum: SORTS, description: 'Defaults to newest.' })
  @IsOptional()
  @IsIn(SORTS)
  sort?: ReviewSort;
}

export class PublicReviewQuery extends ReviewFilters {
  @ApiPropertyOptional({ description: 'Only reviews with words.' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  withWords?: boolean;
}

export class CreatorReviewQuery extends ReviewFilters {
  @ApiPropertyOptional({ format: 'uuid', description: 'One course (its catalogue entry).' })
  @IsOptional()
  @IsUUID()
  entryId?: string;

  @ApiPropertyOptional({ description: 'true: replied to; false: waiting for a reply.' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  replied?: boolean;

  @ApiPropertyOptional({ format: 'date', description: 'Written on or after, India time.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Written on or before, India time.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;
}

export class PlatformReviewQuery extends CreatorReviewQuery {
  @ApiPropertyOptional({ enum: ['visible', 'hidden', 'all'], description: 'Defaults to all.' })
  @IsOptional()
  @IsIn(['visible', 'hidden', 'all'])
  status?: 'visible' | 'hidden' | 'all';
}

// ------------------------------------------------------------------ bodies

export class WriteReviewDto {
  @ApiProperty({ minimum: 1, maximum: 5 })
  @IsInt()
  @Min(1)
  @Max(5)
  stars!: number;

  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 2000, description: 'Optional words.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  body?: string | null;
}

export class ReplyToReviewDto {
  @ApiProperty({ minLength: 1, maxLength: 2000 })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  body!: string;
}

export class HideReviewDto {
  @ApiProperty({ minLength: 3, maxLength: 500, description: 'Why, for the record and the creator.' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
