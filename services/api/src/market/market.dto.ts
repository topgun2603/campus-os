import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export const MARKET_SORTS = ['relevance', 'newest', 'price_asc', 'price_desc', 'rating'] as const;

export class MarketCoursesQuery {
  @ApiPropertyOptional({ description: 'Words in the title, summary, subject or seller.', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ description: 'A category slug.', example: 'exam-preparation' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({ description: 'Lowest price before tax, in paise.', minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  minPricePaise?: number;

  @ApiPropertyOptional({ description: 'Highest price before tax, in paise.', minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  maxPricePaise?: number;

  @ApiPropertyOptional({ description: 'ISO 639 language code.', example: 'en' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z]{2,3}$/)
  language?: string;

  @ApiPropertyOptional({
    enum: MARKET_SORTS,
    description: 'Relevance applies only with q; without it the order is newest first.',
  })
  @IsOptional()
  @IsIn(MARKET_SORTS)
  sort?: (typeof MARKET_SORTS)[number];

  @ApiPropertyOptional({ description: 'The nextCursor of the previous page.', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  cursor?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({
    description:
      'The host the LMS site was asked on (S4-PUB-24): a live brand there lists only its own courses, ' +
      'unless it shows the marketplace.',
    maxLength: 253,
  })
  @IsOptional()
  @IsString()
  @MaxLength(253)
  brand?: string;
}

export class MarketSeller {
  @ApiProperty() name!: string;
  @ApiProperty({ description: "The seller's address on the site." }) slug!: string;
}

export class MarketCourse {
  @ApiProperty({ format: 'uuid', description: 'The catalogue entry, which is what is bought.' })
  id!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() title!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) summary!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) classLabel!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) subjectLabel!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) categorySlug!: string | null;
  @ApiProperty({ example: 'en' }) language!: string;
  @ApiProperty() lessonCount!: number;
  @ApiProperty({ description: 'Taxable value of one seat, in paise.' }) pricePaise!: number;
  @ApiProperty() gstRateBp!: number;
  @ApiProperty() taxPaise!: number;
  @ApiProperty({ description: 'What is charged: price plus GST.' }) totalPaise!: number;
  @ApiProperty({ type: MarketSeller }) seller!: MarketSeller;
  @ApiProperty({ format: 'date-time' }) listedAt!: string;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Average stars to one decimal; null with no reviews (S4-API-34).' })
  ratingAverage!: number | null;
  @ApiProperty({ description: 'Visible reviews.' }) ratingCount!: number;
}

export class MarketCoursePage {
  @ApiProperty({ type: [MarketCourse] }) items!: MarketCourse[];
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Null on the last page.' })
  nextCursor!: string | null;
}

export class MarketCategory {
  @ApiProperty() slug!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ description: 'Courses on sale in this category.' }) courseCount!: number;
}

export class MarketCategoryList {
  @ApiProperty({ type: [MarketCategory] }) items!: MarketCategory[];
}

export class MarketCreator {
  @ApiProperty() name!: string;
  @ApiProperty() slug!: string;
  @ApiProperty({ description: 'Courses on sale.' }) courseCount!: number;
  @ApiProperty({ type: [MarketCourse], description: 'Their courses on sale, newest first (at most 50).' })
  courses!: MarketCourse[];

  @ApiProperty({ type: String, nullable: true, description: 'Their introduction for learners, when they wrote one.' })
  bio!: string | null;

  @ApiProperty({ type: [String], description: 'What they teach, as they put it. Empty when they named nothing.' })
  subjects!: string[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Null: no photograph. Otherwise a version to add to /v1/market/creators/{slug}/photo, so a new photograph is a new address.',
  })
  photoVersion!: string | null;
}
