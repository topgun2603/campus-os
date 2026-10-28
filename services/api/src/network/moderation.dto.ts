import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export const REPORT_REASONS = [
  'misleading',
  'inappropriate',
  'copyright',
  'unsafe_for_children',
  'spam',
  'other',
] as const;
export const REPORT_STATUSES = ['open', 'dismissed', 'actioned'] as const;

export class ReportCourseDto {
  @ApiProperty({ enum: REPORT_REASONS })
  @IsIn(REPORT_REASONS)
  reason!: (typeof REPORT_REASONS)[number];

  @ApiPropertyOptional({ maxLength: 1000, description: 'What the reporter saw, in their words.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

export class CourseReportReceived {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: REPORT_STATUSES }) status!: (typeof REPORT_STATUSES)[number];
}

export class MarketReportQuery {
  @ApiPropertyOptional({ enum: REPORT_STATUSES, default: 'open' })
  @IsOptional()
  @IsIn(REPORT_STATUSES)
  status?: (typeof REPORT_STATUSES)[number];
}

export class MarketReport {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) entryId!: string;
  @ApiProperty() courseTitle!: string;
  @ApiProperty({ format: 'uuid' }) sellerTenantId!: string;
  @ApiProperty() sellerName!: string;
  @ApiProperty({ enum: ['school', 'creator'] }) sellerKind!: 'school' | 'creator';
  @ApiProperty({ enum: ['listed', 'under_review', 'withdrawn', 'delisted'] }) entryStatus!: string;
  @ApiProperty({ enum: REPORT_REASONS }) reason!: (typeof REPORT_REASONS)[number];
  @ApiPropertyOptional({ nullable: true }) details!: string | null;
  @ApiProperty({ enum: REPORT_STATUSES }) status!: (typeof REPORT_STATUSES)[number];
  @ApiProperty() createdAt!: string;
  @ApiPropertyOptional({ nullable: true }) decidedAt!: string | null;
  @ApiPropertyOptional({ nullable: true }) decidedBy!: string | null;
  @ApiPropertyOptional({ nullable: true }) decisionNote!: string | null;
}

export class MarketReviewHistoryItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() revision!: number;
  @ApiProperty() decision!: string;
  @ApiProperty() submittedAt!: string;
  @ApiPropertyOptional({ nullable: true }) decidedAt!: string | null;
  @ApiPropertyOptional({ nullable: true }) decidedBy!: string | null;
  @ApiPropertyOptional({ nullable: true }) note!: string | null;
}

export class MarketReportDetail extends MarketReport {
  @ApiProperty({ description: 'Reports on the same course, this one included.' }) reportsOnCourse!: number;
  @ApiProperty({ description: 'Whether the seller is suspended from selling.' }) sellerSuspended!: boolean;
  @ApiProperty({ type: MarketReviewHistoryItem, isArray: true }) reviewHistory!: MarketReviewHistoryItem[];
}

export class ModerationDecision {
  @ApiProperty({ minLength: 3, maxLength: 1000, description: 'Why. Recorded in every audit trail the decision touches.' })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}

export class CreatorSuspension {
  @ApiProperty({ format: 'uuid' }) sellerTenantId!: string;
  @ApiProperty({ description: 'Catalogue entries taken off the shelf by this decision.' }) delisted!: number;
}
