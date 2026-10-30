import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { PageQuery } from '../common/paging';

const toBool = ({ value }: { value: unknown }): unknown =>
  value === 'true' || value === true ? true : value === 'false' || value === false ? false : value;

// ------------------------------------------------------------------ shapes

export class DoubtSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ description: 'The question, Markdown with maths as lessons are.' }) body!: string;
  @ApiProperty({ description: 'The asker’s first name.' }) authorName!: string;
  @ApiProperty({ description: 'This account asked it.' }) mine!: boolean;
  @ApiPropertyOptional({ nullable: true, type: String, format: 'uuid' }) lessonId!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) lessonTitle!: string | null;
  @ApiProperty() commentCount!: number;
  @ApiProperty() answered!: boolean;
  @ApiProperty({ enum: ['visible', 'hidden'] }) status!: 'visible' | 'hidden';
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) lastActivityAt!: string;
}

export class DoubtComment {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['buyer', 'creator'], description: 'The creator’s comments are marked as theirs.' })
  authorKind!: 'buyer' | 'creator';
  @ApiProperty() authorName!: string;
  @ApiProperty() mine!: boolean;
  @ApiProperty() body!: string;
  @ApiProperty({ description: 'The comment marked as the answer.' }) isAnswer!: boolean;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class DoubtThread extends DoubtSummary {
  @ApiProperty({ type: [DoubtComment], description: 'Oldest first. Hidden comments are left out.' }) comments!: DoubtComment[];
  @ApiPropertyOptional({ nullable: true, type: String, format: 'uuid' }) answeredCommentId!: string | null;
  @ApiProperty({ description: 'Whether this person may mark the answer: the asker, or the creator.' }) mayMarkAnswer!: boolean;
}

export class DoubtFacets {
  @ApiProperty() answered!: number;
  @ApiProperty() unanswered!: number;
}

export class DoubtPage {
  @ApiProperty({ type: [DoubtSummary] }) items!: DoubtSummary[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: DoubtFacets, description: 'With every filter but answered.' }) facets!: DoubtFacets;
}

export class CreatorDoubt extends DoubtSummary {
  @ApiProperty({ format: 'uuid', description: 'The catalogue entry.' }) entryId!: string;
  @ApiProperty() courseTitle!: string;
}

export class CreatorDoubtPage {
  @ApiProperty({ type: [CreatorDoubt] }) items!: CreatorDoubt[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: DoubtFacets }) facets!: DoubtFacets;
}

export class DoubtReport {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) doubtId!: string;
  @ApiPropertyOptional({ nullable: true, type: String, format: 'uuid' }) commentId!: string | null;
  @ApiProperty() courseTitle!: string;
  @ApiProperty() sellerName!: string;
  @ApiProperty({ description: 'What was reported: the doubt’s title and words, or the comment.' }) text!: string;
  @ApiProperty() reason!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) details!: string | null;
  @ApiProperty({ enum: ['open', 'dismissed', 'actioned'] }) status!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class DoubtReportPage {
  @ApiProperty({ type: [DoubtReport] }) items!: DoubtReport[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

// ----------------------------------------------------------------- queries

export const DOUBT_SORTS = ['active', 'newest', 'oldest', 'most_comments'] as const;

class DoubtFilters extends PageQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'About this lesson.' })
  @IsOptional()
  @IsUUID()
  lessonId?: string;

  @ApiPropertyOptional({ description: 'true: answered; false: still waiting.' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  answered?: boolean;

  @ApiPropertyOptional({ enum: DOUBT_SORTS, description: 'Defaults to recently active.' })
  @IsOptional()
  @IsIn(DOUBT_SORTS)
  sort?: (typeof DOUBT_SORTS)[number];
}

export class DoubtQuery extends DoubtFilters {
  @ApiPropertyOptional({ description: 'Only the doubts this account asked.' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  mine?: boolean;
}

export class CreatorDoubtQuery extends DoubtFilters {
  @ApiPropertyOptional({ format: 'uuid', description: 'One course (its catalogue entry).' })
  @IsOptional()
  @IsUUID()
  entryId?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Asked on or after, India time.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Asked on or before, India time.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

export class DoubtReportQuery extends PageQuery {
  @ApiPropertyOptional({ enum: ['open', 'dismissed', 'actioned', 'all'], description: 'Defaults to open.' })
  @IsOptional()
  @IsIn(['open', 'dismissed', 'actioned', 'all'])
  status?: 'open' | 'dismissed' | 'actioned' | 'all';
}

// ------------------------------------------------------------------ bodies

export class AskDoubtDto {
  @ApiProperty({ minLength: 3, maxLength: 200 })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title!: string;

  @ApiProperty({ minLength: 1, maxLength: 5000 })
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  body!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'The lesson it is about; a lesson of this course.' })
  @IsOptional()
  @IsUUID()
  lessonId?: string;

  @ApiProperty({ description: 'Made once by the app, so a replay is the same doubt.' })
  @IsString()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;
}

export class CommentOnDoubtDto {
  @ApiProperty({ minLength: 1, maxLength: 5000 })
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  body!: string;

  @ApiProperty({ description: 'Made once by the app, so a replay is the same comment.' })
  @IsString()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;
}

export class MarkAnswerDto {
  @ApiPropertyOptional({ nullable: true, type: String, format: 'uuid', description: 'The answering comment; null takes the mark off.' })
  @ValidateIf((_o, v) => v !== null)
  @IsUUID()
  commentId!: string | null;
}

export const DOUBT_REPORT_REASONS = ['inappropriate', 'spam', 'unsafe_for_children', 'off_topic', 'other'] as const;

export class ReportDoubtDto {
  @ApiProperty({ enum: DOUBT_REPORT_REASONS })
  @IsIn(DOUBT_REPORT_REASONS)
  reason!: (typeof DOUBT_REPORT_REASONS)[number];

  @ApiPropertyOptional({ format: 'uuid', description: 'A comment in the thread, rather than the doubt itself.' })
  @IsOptional()
  @IsUUID()
  commentId?: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

export class HideDoubtDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
