import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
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
export const NETWORK_ENTRY_STATUSES = ['listed', 'under_review', 'withdrawn'] as const;
export const NETWORK_PURCHASE_STATUSES = ['pending', 'paid', 'failed', 'refunded'] as const;
export const NETWORK_REFUND_REFUSALS = ['not_paid', 'window_closed', 'watched_too_much'] as const;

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
}

export class NetworkReview {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) sellerTenantId!: string;
  @ApiProperty({ example: 'Greenwood Public School' }) sellerName!: string;
  @ApiProperty({ format: 'uuid' }) courseId!: string;
  @ApiProperty() courseTitle!: string;
  @ApiProperty() lessonCount!: number;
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
  @ApiProperty() createdAt!: string;
}
