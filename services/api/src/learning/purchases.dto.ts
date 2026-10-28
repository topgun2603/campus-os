import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { GST_STATE_CODES } from '../tax/gstin';

/*
 * Every class here starts with "Course" and a word the contract did not have
 * before - Listing, Purchase, Checkout, Refund, Sale, Entitlement - because
 * @nestjs/swagger keys schemas by class name and two DTOs with one name
 * collapse into one schema. See the note at the top of learning.dto.ts.
 */

/*
 * 'network' is a sale to a learner with no school, through the network
 * catalogue (S3-API-16, ADR-0014). The buyer is a number, never a person.
 */
export const PURCHASE_KINDS = ['self', 'student', 'section', 'class', 'network'] as const;
export const PURCHASE_STATUSES = ['pending', 'paid', 'failed', 'refunded'] as const;
export const SPLIT_STATES = ['none', 'held', 'owed', 'reversed'] as const;

// ------------------------------------------------------------- the listing

export class SetCourseListing {
  @ApiProperty({
    example: 49900,
    description:
      'The taxable value of one seat, in paise. GST is added on top, so ₹499 plus 18% is ' +
      'an order for ₹588.82.',
  })
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  pricePaise!: number;

  @ApiProperty({
    example: 1800,
    description: 'GST in basis points: 1800 is 18%. Zero is an exempt supply.',
  })
  @IsInt()
  @Min(0)
  @Max(5000)
  gstRateBp!: number;

  @ApiProperty({
    example: '999293',
    description: 'The SAC code the invoice and the return carry against the line.',
  })
  @IsString()
  @Matches(/^[0-9]{4,8}$/, { message: 'hsnSac must be a 4 to 8 digit code' })
  hsnSac!: string;

  @ApiProperty({
    format: 'uuid',
    description:
      'Who made the course: a user at this school who authors LMS content (W or better on ' +
      'smart_lms). Their share is recorded on every sale.',
  })
  @IsUUID()
  creatorUserId!: string;

  @ApiProperty({
    example: 7000,
    description:
      'The creator’s share of the taxable value, in basis points. Floored to the paisa; the ' +
      'school, as the supplier, takes the remainder. Never a share of the tax.',
  })
  @IsInt()
  @Min(0)
  @Max(10_000)
  creatorShareBp!: number;

  @ApiPropertyOptional({
    default: true,
    description: 'False takes it off sale. Seats already bought are kept.',
  })
  @IsOptional()
  @IsBoolean()
  onSale?: boolean;
}

export class CourseListing {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  courseId!: string;

  @ApiProperty({ example: 49900 })
  pricePaise!: number;

  @ApiProperty({ example: 1800 })
  gstRateBp!: number;

  @ApiProperty({ example: 8982, description: 'GST on one seat, rounded half up.' })
  taxPaise!: number;

  @ApiProperty({ example: 58882, description: 'What one seat costs, tax included.' })
  totalPaise!: number;

  @ApiProperty({ example: '999293' })
  hsnSac!: string;

  @ApiProperty({ format: 'uuid' })
  creatorUserId!: string;

  @ApiPropertyOptional({ nullable: true, example: 'Meera Pillai' })
  creatorName!: string | null;

  @ApiProperty({ example: 7000 })
  creatorShareBp!: number;

  @ApiProperty()
  onSale!: boolean;
}

// ------------------------------------------------------------- buying

export class BuyCourse {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  courseId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The child the seat is for - a guardian buying for their own child, or staff for a ' +
      'child they reach. Omitted, the seat is the buyer’s own: an open learner buying for ' +
      'themselves.',
  })
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({
    enum: GST_STATE_CODES,
    example: '29',
    description:
      'The two-digit GST code of the state the buyer is in - their billing state. It is the ' +
      'place of supply on the tax invoice, and a buyer in another state than the campus is ' +
      'an inter-state sale. Omitted, the campus’s own state is used, which is what GST says ' +
      'when the buyer’s location is not known.',
  })
  @IsOptional()
  @IsIn(GST_STATE_CODES)
  buyerStateCode?: string;
}

export class BuyCourseForRoom {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  courseId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Every active child in this section. Give this or classId.',
  })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Every active child in every section of this class. Give this or sectionId.',
  })
  @IsOptional()
  @IsUUID()
  classId?: string;
}

/** What a checkout needs, and the order it is for. */
export class CourseCheckout {
  @ApiProperty({ format: 'uuid', description: 'The course order.' })
  purchaseId!: string;

  @ApiProperty({ format: 'uuid', description: 'Our payment row, already created as pending.' })
  paymentId!: string;

  @ApiProperty({ example: 'order_Nq8xYz1234abcd', description: 'The aggregator’s order id.' })
  orderId!: string;

  @ApiProperty({ example: 1 })
  seats!: number;

  @ApiProperty({ example: 49900 })
  pricePaise!: number;

  @ApiProperty({ example: 8982 })
  taxPaise!: number;

  @ApiProperty({ example: 58882, description: 'Paise, as the order was created for.' })
  amountPaise!: number;

  @ApiProperty({ example: 'INR' })
  currency!: string;

  @ApiProperty({ example: 'rzp_test_1234567890', description: 'The publishable key. Never the secret.' })
  keyId!: string;
}

export class RefundCoursePurchase {
  @ApiProperty({
    example: 'Bought for the wrong child; parent asked the office the same day.',
    description: 'Why, in the words of whoever is giving the money back. Required.',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class CoursePurchase {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  courseId!: string;

  @ApiProperty({ example: 'Quadratics, the full chapter' })
  courseTitle!: string;

  @ApiProperty({ enum: PURCHASE_KINDS })
  kind!: (typeof PURCHASE_KINDS)[number];

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  studentId!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  sectionId!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  classId!: string | null;

  @ApiProperty({ example: 1 })
  seats!: number;

  @ApiProperty({ enum: PURCHASE_STATUSES })
  status!: (typeof PURCHASE_STATUSES)[number];

  @ApiProperty({ example: 49900 })
  unitPricePaise!: number;

  @ApiProperty({ example: 49900, description: 'Taxable value: unit price times seats.' })
  pricePaise!: number;

  @ApiProperty({ example: 1800 })
  gstRateBp!: number;

  @ApiProperty({ example: 8982 })
  taxPaise!: number;

  @ApiProperty({ example: 58882 })
  totalPaise!: number;

  @ApiProperty({ example: '₹588.82' })
  total!: string;

  @ApiProperty({ example: '999293' })
  hsnSac!: string;

  @ApiPropertyOptional({
    nullable: true,
    example: 'TX/2627/00042',
    description: 'The tax invoice number, from the branch’s gapless series. Set once paid.',
  })
  invoiceNumber!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '2026-10-19' })
  invoicedOn!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    enum: ['tax_invoice', 'bill_of_supply'],
    example: 'tax_invoice',
    description:
      'What the invoice number is: a tax invoice, or a bill of supply (Rule 49) for an exempt sale or an ' +
      'unregistered creator’s sale, which charges no GST. Null until paid.',
  })
  documentKind!: 'tax_invoice' | 'bill_of_supply' | null;

  @ApiProperty({
    description:
      'The seller was a creator not registered for GST when the order was opened (ADR-0020): a bill of ' +
      'supply from their own series, no GST, no supplier GSTIN.',
  })
  supplierUnregistered!: boolean;

  @ApiPropertyOptional({
    nullable: true,
    example: '33AAATG0001A1ZZ',
    description:
      'The selling campus’s GSTIN, which the tax invoice is issued under. Always present on ' +
      'a taxable sale - one is refused without it. Null on an exempt sale by a campus that ' +
      'is not registered.',
  })
  supplierGstin!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '29',
    description:
      'The place of supply, as a GST state code: the buyer’s state where they gave one, ' +
      'otherwise the campus’s own.',
  })
  placeOfSupply!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Karnataka' })
  placeOfSupplyState!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'True when the place of supply is in another state than the supplier’s GSTIN - IGST ' +
      'rather than CGST and SGST. Null when there is no supplier GSTIN.',
  })
  interState!: boolean | null;

  @ApiPropertyOptional({ nullable: true })
  paidAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  refundedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  refundReason!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'CN/2627/00003',
    description:
      'The GST credit note reversing the tax invoice, from the campus’s credit note series ' +
      '(CGST s.34), issued in the same commit as the refund of a taxable sale. Null until ' +
      'refunded, and always null on an exempt sale: its bill of supply charged no tax to reverse.',
  })
  creditNoteNumber!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '2026-10-28' })
  creditNoteIssuedOn!: string | null;

  @ApiProperty()
  createdAt!: string;
}

/** A sale as the school and its creator see it: the purchase and its split. */
export class CourseSale extends CoursePurchase {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  creatorUserId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  creatorName!: string | null;

  @ApiProperty({ example: 7000 })
  creatorShareBp!: number;

  @ApiProperty({ example: 34930, description: 'The creator’s share, floored to the paisa.' })
  creatorPaise!: number;

  @ApiProperty({ example: 14970, description: 'The school’s share: the rest, to the paisa.' })
  schoolPaise!: number;

  @ApiProperty({
    enum: SPLIT_STATES,
    description:
      'none: not paid. held: the aggregator has the money. owed: settled to the school, ' +
      'which now owes the creator their share. reversed: refunded.',
  })
  splitState!: (typeof SPLIT_STATES)[number];
}

export class CourseSaleQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  courseId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  creatorUserId?: string;

  @ApiPropertyOptional({ enum: SPLIT_STATES })
  @IsOptional()
  @IsIn(SPLIT_STATES)
  splitState?: (typeof SPLIT_STATES)[number];
}

export class CourseSaleReport {
  @ApiProperty({ type: [CourseSale] })
  items!: CourseSale[];

  @ApiProperty({ description: 'Creator shares not yet settled to the school.', example: 34930 })
  creatorHeldPaise!: number;

  @ApiProperty({
    description: 'Creator shares the school has received and now owes.',
    example: 0,
  })
  creatorOwedPaise!: number;
}

export class CourseEntitlement {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  courseId!: string;

  @ApiProperty({ example: 'Quadratics, the full chapter' })
  courseTitle!: string;

  @ApiProperty({ format: 'uuid' })
  purchaseId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'The child it is for, or null when it is the signed-in person’s own.',
  })
  studentId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  studentName!: string | null;

  @ApiProperty({ enum: ['active', 'revoked'] })
  status!: 'active' | 'revoked';

  @ApiProperty()
  grantedAt!: string;

  @ApiPropertyOptional({ nullable: true })
  revokedAt!: string | null;
}
