import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import { CONTENT_KINDS } from '../learning/learning.dto';
import { GST_STATE_CODES } from '../tax/gstin';

/*
 * Every class here starts with "Network", because @nestjs/swagger keys
 * schemas by class name and two DTOs with one name collapse into one schema.
 */

export const NETWORK_REVIEW_STATES = [
  'not_submitted',
  'pending',
  'approved',
  'rejected',
  'changed',
  'withdrawn',
] as const;
export const NETWORK_REVIEW_DECISIONS = ['pending', 'approved', 'rejected', 'superseded'] as const;
export const NETWORK_ENTRY_STATUSES = ['listed', 'under_review', 'withdrawn', 'delisted'] as const;
export const NETWORK_PURCHASE_STATUSES = ['pending', 'paid', 'failed', 'refunded'] as const;
export const NETWORK_REFUND_REFUSALS = ['not_paid', 'window_closed', 'watched_too_much'] as const;
export const NETWORK_REFUND_ROUTES = ['policy', 'dispute'] as const;
export const NETWORK_REFUND_STATUSES = ['refunding', 'open', 'refunded', 'declined', 'failed'] as const;

// ------------------------------------------------------- the seller's side

export class NetworkListingStatus {
  @ApiProperty({ format: 'uuid' }) courseId!: string;
  @ApiProperty({ format: 'uuid' }) listingId!: string;
  @ApiProperty({ enum: NETWORK_REVIEW_STATES }) reviewState!: (typeof NETWORK_REVIEW_STATES)[number];
  @ApiProperty({ description: 'Bumped by every lesson or price change.' }) revision!: number;
  @ApiPropertyOptional({ nullable: true }) submittedAt!: string | null;
  @ApiPropertyOptional({ nullable: true }) reviewedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Our reviewer’s note, for a rejection.' })
  reviewNote!: string | null;
}

// ------------------------------------------------------- the platform's side

export class NetworkReviewQuery {
  @ApiPropertyOptional({ enum: NETWORK_REVIEW_DECISIONS, default: 'pending' })
  @IsOptional()
  @IsIn(NETWORK_REVIEW_DECISIONS)
  decision?: (typeof NETWORK_REVIEW_DECISIONS)[number];

  @ApiPropertyOptional({ enum: ['school', 'creator'], description: 'Only this kind of seller.' })
  @IsOptional()
  @IsIn(['school', 'creator'])
  sellerKind?: 'school' | 'creator';
}

export class NetworkReview {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) sellerTenantId!: string;
  @ApiProperty({ example: 'Greenwood Public School' }) sellerName!: string;
  @ApiProperty({ format: 'uuid' }) courseId!: string;
  @ApiProperty() courseTitle!: string;
  @ApiProperty() lessonCount!: number;
  @ApiProperty({ enum: ['school', 'creator'], description: 'Who is selling, so the queue can be filtered.' })
  sellerKind!: 'school' | 'creator';
  @ApiProperty() revision!: number;
  @ApiProperty() submittedAt!: string;
  @ApiProperty() submittedBy!: string;
  @ApiProperty({ enum: NETWORK_REVIEW_DECISIONS }) decision!: (typeof NETWORK_REVIEW_DECISIONS)[number];
  @ApiPropertyOptional({ nullable: true }) decidedAt!: string | null;
  @ApiPropertyOptional({ nullable: true }) decidedBy!: string | null;
  @ApiPropertyOptional({ nullable: true }) note!: string | null;
}

export class NetworkReviewDecision {
  @ApiPropertyOptional({
    description: 'Required to reject: what the school must change. Shown to the school.',
    maxLength: 1000,
  })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  note?: string;
}

// -------------------------------------------------------- the learner's side

export class NetworkCatalogueQuery {
  @ApiPropertyOptional({ description: 'Words in the title or summary.', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({
    description:
      "A white-label app's brand host (S4-API-40): a live brand there lists only its own seller's courses, " +
      'unless it shows the marketplace. Any other host, or none, is the whole catalogue.',
    maxLength: 253,
  })
  @IsOptional()
  @IsString()
  @MaxLength(253)
  brand?: string;
}

export class NetworkCourse {
  @ApiProperty({ format: 'uuid', description: 'The catalogue entry, which is what is bought.' })
  id!: string;
  @ApiProperty() title!: string;
  @ApiPropertyOptional({ nullable: true }) summary!: string | null;
  @ApiPropertyOptional({ nullable: true, example: 'Grade 10' }) classLabel!: string | null;
  @ApiPropertyOptional({ nullable: true, example: 'Mathematics' }) subjectLabel!: string | null;
  @ApiProperty() lessonCount!: number;
  @ApiProperty({ description: 'Who sells it, and is the supplier on the tax invoice.' })
  sellerName!: string;
  @ApiProperty({ description: 'Taxable value of one seat, in paise.' }) pricePaise!: number;
  @ApiProperty() gstRateBp!: number;
  @ApiProperty() taxPaise!: number;
  @ApiProperty({ description: 'What is charged: price plus GST.' }) totalPaise!: number;
  @ApiProperty({ enum: NETWORK_ENTRY_STATUSES }) status!: (typeof NETWORK_ENTRY_STATUSES)[number];
  @ApiProperty({ description: 'Whether this learner already holds it.' }) held!: boolean;
  @ApiProperty({ description: 'The refund promise, shown before paying.' }) refundPolicy!: string;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'The public address of its page and its reviews (S4-MOB-10).' })
  slug!: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Average stars to one decimal; null with no reviews (S4-API-34).' })
  ratingAverage!: number | null;
  @ApiProperty({ description: 'Visible reviews.' }) ratingCount!: number;
}

export class NetworkBuy {
  @ApiPropertyOptional({
    enum: GST_STATE_CODES,
    example: '29',
    description:
      'The buyer’s billing state: the place of supply on the seller’s tax invoice. It is the ' +
      'one thing about the buyer the seller is told. Omitted, the seller’s campus state is used.',
  })
  @IsOptional()
  @IsIn(GST_STATE_CODES)
  buyerStateCode?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Which of this family’s children it is for. Kept here; never sent to the seller.',
  })
  @IsOptional()
  @IsUUID()
  learnerId?: string;
}

export class NetworkCheckout {
  @ApiProperty({ format: 'uuid', description: 'The learner’s purchase record.' }) purchaseId!: string;
  @ApiProperty({ description: 'The aggregator order the payment sheet opens.' }) orderId!: string;
  @ApiProperty() amountPaise!: number;
  @ApiProperty({ example: 'INR' }) currency!: string;
  @ApiProperty({ description: 'The aggregator’s publishable key.' }) keyId!: string;
  @ApiProperty() sellerName!: string;
  @ApiProperty() refundPolicy!: string;
}

export class NetworkPurchase {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) courseId!: string;
  @ApiProperty() courseTitle!: string;
  @ApiProperty() sellerName!: string;
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) learnerId!: string | null;
  @ApiProperty() pricePaise!: number;
  @ApiProperty() taxPaise!: number;
  @ApiProperty() totalPaise!: number;
  @ApiProperty({ enum: NETWORK_PURCHASE_STATUSES })
  status!: (typeof NETWORK_PURCHASE_STATUSES)[number];
  @ApiProperty({ description: 'Whether the course is theirs to learn from now.' }) access!: boolean;
  @ApiPropertyOptional({ nullable: true }) paidAt!: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'The seller’s tax invoice number.' })
  invoiceNumber!: string | null;
  @ApiPropertyOptional({ nullable: true }) refundedAt!: string | null;
  @ApiProperty({ description: 'Whether the refund policy alone would refund it now.' })
  refundable!: boolean;
  @ApiPropertyOptional({ nullable: true }) refundableUntil!: string | null;
  @ApiPropertyOptional({ enum: NETWORK_REFUND_REFUSALS, nullable: true })
  refundRefusal!: (typeof NETWORK_REFUND_REFUSALS)[number] | null;
  @ApiProperty({
    example: 1250,
    description:
      'How much of the course has been watched, in basis points (1250 is 12.5%). What the ' +
      'refund promise reads; it only ever rises.',
  })
  watchedBp!: number;
  @ApiPropertyOptional({
    nullable: true,
    description: 'The seller’s GST credit note reversing their invoice, once refunded.',
  })
  creditNoteNumber!: string | null;
  @ApiPropertyOptional({
    enum: NETWORK_REFUND_STATUSES,
    nullable: true,
    description: 'Where this learner’s refund request stands, if they made one.',
  })
  refundRequestStatus!: (typeof NETWORK_REFUND_STATUSES)[number] | null;
  @ApiProperty() createdAt!: string;
}

// ------------------------------------------------------------------ refunds

export class NetworkRefundAsk {
  @ApiProperty({
    minLength: 3,
    maxLength: 1000,
    description:
      'Why, in the learner’s words. Kept by Realtime Schools and read by us if it becomes a dispute; ' +
      'never shown to the seller.',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}

export class NetworkRefundRequest {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) purchaseId!: string;
  @ApiProperty() courseTitle!: string;
  @ApiProperty() sellerName!: string;
  @ApiProperty() totalPaise!: number;
  @ApiProperty({
    enum: NETWORK_REFUND_ROUTES,
    description: 'policy: inside the promise, refunded at once. dispute: outside it, decided by Realtime Schools.',
  })
  route!: (typeof NETWORK_REFUND_ROUTES)[number];
  @ApiProperty({ enum: NETWORK_REFUND_STATUSES }) status!: (typeof NETWORK_REFUND_STATUSES)[number];
  @ApiProperty() reason!: string;
  @ApiPropertyOptional({ enum: NETWORK_REFUND_REFUSALS, nullable: true, description: 'Why it is a dispute.' })
  policyRefusal!: (typeof NETWORK_REFUND_REFUSALS)[number] | null;
  @ApiProperty({ description: 'The share watched when the request was made.' }) watchedBp!: number;
  @ApiProperty() paidAt!: string;
  @ApiProperty({ description: 'The end of the refund window the purchase was sold with.' })
  refundUntil!: string;
  @ApiPropertyOptional({ nullable: true }) decidedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Realtime Schools’s note on a decided dispute.' })
  decisionNote!: string | null;
  @ApiPropertyOptional({ nullable: true }) refundedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'The seller’s GST credit note.' })
  creditNoteNumber!: string | null;
  @ApiProperty() createdAt!: string;
}

export class NetworkRefundDispute extends NetworkRefundRequest {
  @ApiProperty({ format: 'uuid' }) sellerTenantId!: string;
  @ApiPropertyOptional({ nullable: true, description: 'Who at Realtime Schools decided it.' })
  decidedBy!: string | null;
  @ApiProperty({ description: 'Times the money was asked back from the aggregator.' }) attempts!: number;
  @ApiPropertyOptional({ nullable: true, description: 'The last thing that went wrong returning it.' })
  lastFailure!: string | null;
}

export class NetworkRefundQuery {
  @ApiPropertyOptional({ enum: NETWORK_REFUND_STATUSES, default: 'open' })
  @IsOptional()
  @IsIn(NETWORK_REFUND_STATUSES)
  status?: (typeof NETWORK_REFUND_STATUSES)[number];
}

export class NetworkRefundDecision {
  @ApiPropertyOptional({
    description: 'Required to decline: shown to the learner.',
    maxLength: 1000,
  })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  note?: string;
}

// ------------------------------------------------------- playing what was bought

export class NetworkLessonProgress {
  @ApiProperty({ format: 'uuid' }) contentItemId!: string;
  @ApiProperty({ example: 184000, description: 'After clamping to the lesson’s length.' })
  furthestPositionMs!: number;
  @ApiProperty({ example: 201000 }) watchedMs!: number;
  @ApiProperty() firstOpenedAt!: string;
  @ApiPropertyOptional({ nullable: true }) completedAt!: string | null;
}

export class NetworkLesson {
  @ApiProperty({ format: 'uuid', description: 'The lesson, as the playback route names it.' })
  contentItemId!: string;
  @ApiProperty({ example: 1 }) position!: number;
  @ApiPropertyOptional({ nullable: true }) sectionTitle!: string | null;
  @ApiProperty() title!: string;
  @ApiPropertyOptional({ nullable: true }) description!: string | null;
  @ApiProperty({ enum: CONTENT_KINDS }) kind!: (typeof CONTENT_KINDS)[number];
  @ApiPropertyOptional({ nullable: true, example: 600 }) durationSeconds!: number | null;
  @ApiProperty({ description: 'Whether finishing the course needs this lesson.' }) required!: boolean;
  @ApiProperty() lockedUntilPreviousComplete!: boolean;
  @ApiProperty({ description: 'Whether there is anything to play.' }) hasMedia!: boolean;
  @ApiPropertyOptional({
    enum: ['vertical', 'horizontal'],
    nullable: true,
    type: String,
    description: 'The film\'s shape (S4-PUB-12): a player frames a vertical lesson as a phone would. Null when unknown.',
  })
  orientation!: 'vertical' | 'horizontal' | null;
  @ApiPropertyOptional({ type: NetworkLessonProgress, nullable: true })
  progress!: NetworkLessonProgress | null;
}

export class NetworkCourseLessons {
  @ApiProperty({ format: 'uuid' }) purchaseId!: string;
  @ApiProperty() courseTitle!: string;
  @ApiProperty() sellerName!: string;
  @ApiProperty({ example: 1250 }) watchedBp!: number;
  @ApiProperty({ type: [NetworkLesson] }) lessons!: NetworkLesson[];
}

export class NetworkProgressPacket {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  contentItemId!: string;

  @ApiPropertyOptional({
    example: 184000,
    default: 0,
    description: 'The furthest point reached, in milliseconds. Never rewinds; clamped to the end.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  furthestPositionMs?: number;

  @ApiPropertyOptional({
    example: 201000,
    default: 0,
    description: 'Time actually spent. Accumulates; a smaller total than recorded is ignored.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  watchedMs?: number;

  @ApiPropertyOptional({ description: 'Finished. Once true it stays true.' })
  @IsOptional()
  @IsBoolean()
  completed?: boolean;

  @ApiProperty({ example: '2026-10-28T19:40:00.000Z', description: 'The device clock; recorded, never trusted.' })
  @IsISO8601()
  clientTs!: string;

  @ApiProperty({ example: 'lesson-4b2-2026-10-28T19:40', description: 'Stable across retries.' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  idempotencyKey!: string;
}

export class NetworkProgressSync {
  @ApiProperty({
    type: [NetworkProgressPacket],
    description: 'A queue drained in one request; one packet per lesson.',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => NetworkProgressPacket)
  packets!: NetworkProgressPacket[];
}

export class NetworkProgressResult {
  @ApiProperty({ type: [NetworkLessonProgress], description: 'The stored rows, after clamping.' })
  records!: NetworkLessonProgress[];
  @ApiProperty({ example: 1250, description: 'The course watched, recomputed in the same write.' })
  watchedBp!: number;
}

// ------------------------------------------------------ the reviewer's preview

/** The most a preview runs, and the default. The database refuses longer. */
export const NETWORK_PREVIEW_MAX_MINUTES = 60;
export const NETWORK_PREVIEW_DEFAULT_MINUTES = 30;

export class NetworkPreviewOpen {
  @ApiProperty({
    example: 'Reviewing "Algebra in a week", revision 2, for the network.',
    description:
      'Why the course is being looked at. Written into the school’s own audit trail, which ' +
      'is where the school reads it.',
  })
  @IsString()
  @MinLength(8, { message: 'A reason is a sentence, not a word.' })
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({
    description: `Minutes. Omitted is ${NETWORK_PREVIEW_DEFAULT_MINUTES}; ${NETWORK_PREVIEW_MAX_MINUTES} is the most.`,
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(NETWORK_PREVIEW_MAX_MINUTES)
  minutes?: number;
}

export class NetworkPreview {
  @ApiProperty({ format: 'uuid', description: 'The preview, as recorded in the seller’s tenant.' })
  id!: string;
  @ApiProperty({ format: 'uuid' }) reviewId!: string;
  @ApiProperty({ format: 'uuid', description: 'The seller’s course.' }) courseId!: string;
  @ApiProperty() courseTitle!: string;
  @ApiProperty() sellerName!: string;
  @ApiProperty({ description: 'The revision under review, which is the one shown.' }) revision!: number;
  @ApiProperty() reason!: string;
  @ApiProperty({ format: 'date-time', description: 'When it stops playing, whatever anybody does.' })
  expiresAt!: string;
  @ApiProperty({
    type: [NetworkLesson],
    description: 'The course’s lessons as a learner sees them. progress is always null.',
  })
  lessons!: NetworkLesson[];
}
