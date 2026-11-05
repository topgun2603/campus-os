import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { TokenPairDto } from '../auth/auth.dto';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotEquals,
  ValidateNested,
} from 'class-validator';

export const KYC_STATES = ['draft', 'submitted', 'under_review', 'approved', 'rejected', 'suspended'] as const;
export type KycState = (typeof KYC_STATES)[number];

/** What the marketplace sells (0243, META-91): to parents, and to schools for themselves. */
export const CATEGORIES = [
  'lab_science',
  'sports',
  'furniture',
  'stationery',
  'uniforms',
  'books',
  'tech',
  'housekeeping',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const ORDER_STATUSES = [
  'pending_payment',
  'placed',
  'paid',
  'accepted',
  'shipped',
  'delivered',
  'ready_for_pickup',
  'collected',
  'cancelled',
  'refunded',
] as const;

export const ESCROW_STATES = ['awaiting_payment', 'held', 'released', 'settled', 'reversed', 'cash'] as const;

export const BANK_CHANGE_STATES = ['pending', 'approved', 'rejected', 'withdrawn', 'replaced', 'expired'] as const;
export type BankChangeState = (typeof BANK_CHANGE_STATES)[number];

export const GST_SLABS = [0, 500, 1200, 1800, 2800] as const;

// ----------------------------------------------------------------- requests

/** The details a vendor is created or edited with. KYC fields change only in draft. */
export class VendorDetails {
  @ApiPropertyOptional({ maxLength: 160, nullable: true, description: 'KYC. As on the GST registration.' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  legalName?: string | null;

  @ApiPropertyOptional({ enum: CATEGORIES, isArray: true, description: 'KYC. What the vendor may list.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CATEGORIES.length)
  @IsIn(CATEGORIES, { each: true })
  categories?: Category[];

  @ApiPropertyOptional({ nullable: true, maxLength: 254 })
  @IsOptional()
  @IsString()
  @MaxLength(254)
  contactEmail?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '+919812345678', description: 'E.164.' })
  @IsOptional()
  @IsString()
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'contactPhone is E.164, like +919812345678.' })
  contactPhone?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '29ABCDE1234F1Z5', description: 'KYC. Carries the PAN.' })
  @IsOptional()
  @IsString()
  @Matches(/^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, { message: 'gstin is not a GSTIN.' })
  gstin?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'ABCDE1234F', description: 'KYC.' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{5}[0-9]{4}[A-Z]$/, { message: 'pan is not a PAN.' })
  pan?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 160, description: 'KYC.' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  bankAccountHolder?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'HDFC0001234', description: 'KYC.' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/, { message: 'bankIfsc is not an IFSC.' })
  bankIfsc?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '4321',
    description: 'KYC. The last four digits only: the full number is held by Razorpay on the linked account.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{4}$/, { message: 'bankAccountLast4 is four digits.' })
  bankAccountLast4?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'acc_Threadline01', description: 'KYC. The Route linked account.' })
  @IsOptional()
  @IsString()
  @Matches(/^acc_[A-Za-z0-9]{6,32}$/, { message: 'routeAccountId is a Route linked account id (acc_...).' })
  routeAccountId?: string | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 5000, description: 'KYC. Commission in basis points of the taxable value.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5000)
  commissionRateBp?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 2800, description: 'KYC. GST on the commission, basis points. Default 18%.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2800)
  commissionGstRateBp?: number;
}

export class CreateVendor extends VendorDetails {
  @ApiProperty({ maxLength: 120, example: 'Threadline Apparel' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  displayName!: string;
}

export class UpdateVendor extends VendorDetails {
  @ApiPropertyOptional({ maxLength: 120, description: 'Not a KYC detail: changes in any state.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  displayName?: string;
}

export class RequestKycMove {
  @ApiProperty({
    enum: ['submitted', 'draft'],
    description: 'submitted: offer the details for review. draft: withdraw a submission, or reopen a rejected or suspended vendor (reason required).',
  })
  @IsIn(['submitted', 'draft'])
  to!: 'submitted' | 'draft';

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class DecideKyc {
  @ApiProperty({
    enum: ['under_review', 'approved', 'rejected', 'suspended'],
    description:
      'under_review: pick a submission up. approved: from review, or reinstating a suspended vendor (reason required). rejected and suspended need a reason.',
  })
  @IsIn(['under_review', 'approved', 'rejected', 'suspended'])
  to!: 'under_review' | 'approved' | 'rejected' | 'suspended';

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ApproveForSchool {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  schoolId!: string;

  @ApiProperty({ maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class RevokeForSchool {
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

/** The buyer's platform fee in force (S4-MKT-10). */
export class MarketFeeTerms {
  @ApiProperty({ description: 'Basis points of the goods with their GST, before delivery.' }) rateBp!: number;
  @ApiProperty({ description: 'GST on the fee, basis points.' }) gstRateBp!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Null while the starting figure applies.' }) since!: string | null;
  @ApiProperty({ description: 'Whether this deployment takes cash orders at all (ADR-0031).' }) cashOpen!: boolean;
}

export class MarketFeeChange {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() rateBp!: number;
  @ApiProperty() gstRateBp!: number;
  @ApiProperty({ format: 'date-time' }) effectiveFrom!: string;
  @ApiProperty() reason!: string;
  @ApiProperty() setBy!: string;
  @ApiProperty({ format: 'date-time' }) setAt!: string;
}

export class SetMarketFee {
  @ApiProperty({ minimum: 0, maximum: 5000, description: 'Basis points: 500 is 5%.' })
  @IsInt()
  @Min(0)
  @Max(5000)
  rateBp!: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 2800, description: 'GST on the fee, basis points. Default 18%.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2800)
  gstRateBp?: number;

  @ApiPropertyOptional({ format: 'date-time', description: 'From when. Default now; never the past.' })
  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @ApiProperty({ minLength: 3, maxLength: 300, description: 'Why it is changing. Kept with the change.' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

/** One seller's bill for one month (S4-MKT-09, ADR-0032). */
export class SellerChargeView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) vendorId!: string;
  @ApiProperty({ type: String, nullable: true }) vendorName!: string | null;
  @ApiProperty({ example: '2026-11-01' }) month!: string;
  @ApiProperty({ enum: ['subscription', 'commission', 'waived'] }) kind!: string;
  @ApiProperty() salesPaise!: number;
  @ApiProperty() thresholdPaise!: number;
  @ApiProperty({ description: 'What the month’s sales owe in commission.' }) commissionDuePaise!: number;
  @ApiProperty({ description: 'What order legs already took.' }) commissionTakenPaise!: number;
  @ApiProperty() basePaise!: number;
  @ApiProperty() baseGstPaise!: number;
  @ApiProperty({ description: 'The buyer’s fee, with its GST, collected in cash and passed on.' }) cashFeePaise!: number;
  @ApiProperty() totalPaise!: number;
  @ApiProperty() dueOn!: string;
  @ApiProperty() hiddenAfter!: string;
  @ApiProperty({ enum: ['due', 'paid', 'nil'] }) state!: string;
  @ApiProperty() overdue!: boolean;
  @ApiProperty({ description: 'Unpaid past its last day: the shop is out of search and takes no new orders.' }) hidden!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) paidAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) paidHow!: string | null;
  @ApiProperty({ type: String, nullable: true }) paidReference!: string | null;
}

export class VendorPlan {
  @ApiProperty() month!: string;
  @ApiProperty() salesThisMonthPaise!: number;
  @ApiProperty() thresholdPaise!: number;
  @ApiProperty() subscriptionPaise!: number;
  @ApiProperty() rateBp!: number;
  @ApiProperty() gstRateBp!: number;
  @ApiProperty() waivedThisMonth!: boolean;
  @ApiProperty({ type: [SellerChargeView] }) charges!: SellerChargeView[];
  @ApiProperty() hidden!: boolean;
  @ApiProperty() owedPaise!: number;
}

export class SellerPricingView {
  @ApiProperty() subscriptionPaise!: number;
  @ApiProperty() thresholdPaise!: number;
  @ApiProperty() defaultRateBp!: number;
  @ApiProperty() gstRateBp!: number;
  @ApiProperty({ description: 'Days from the 1st until a charge is due.' }) dueDays!: number;
  @ApiProperty({ description: 'Days after that before an unpaid shop is hidden.' }) graceDays!: number;
}

export class SellerPricingInput {
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) subscriptionPaise?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) thresholdPaise?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(5000) defaultRateBp?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(2800) gstRateBp?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(28) dueDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(60) graceDays?: number;
  @ApiPropertyOptional({ format: 'date-time' }) @IsOptional() @IsDateString() effectiveFrom?: string;

  @ApiProperty({ minLength: 3, maxLength: 300 })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class SellerConcessionInput {
  @ApiProperty({ format: 'uuid' }) @IsUUID() vendorId!: string;
  @ApiProperty({ example: '2026-11-01' }) @Matches(/^\d{4}-\d{2}-01$/) fromMonth!: string;
  @ApiProperty({ example: '2027-01-01' }) @Matches(/^\d{4}-\d{2}-01$/) toMonth!: string;

  @ApiProperty({ minLength: 3, maxLength: 300 })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class SellerConcessionView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) vendorId!: string;
  @ApiProperty() fromMonth!: string;
  @ApiProperty() toMonth!: string;
  @ApiProperty() reason!: string;
}

export class MarkChargePaid {
  @ApiProperty({ minLength: 3, maxLength: 120, description: 'A UPI or bank reference to find the money by.' })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  reference!: string;
}

export class RaiseCharges {
  @ApiProperty({ example: '2026-11-01' }) @Matches(/^\d{4}-\d{2}-01$/) month!: string;
}

export class VendorListQuery {
  @ApiPropertyOptional({ enum: KYC_STATES })
  @IsOptional()
  @IsIn(KYC_STATES)
  state?: KycState;
}

export class StoreCampusQuery {
  @ApiProperty({ format: 'uuid', description: 'The campus whose catalogue to read.' })
  @IsUUID()
  branchId!: string;
}

export class PutCatalogueItem {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  skuId!: string;

  @ApiProperty({ description: 'false takes it off sale at the campus; the row stays.' })
  @IsBoolean()
  onSale!: boolean;
}

// ---------------------------------------------------------------- responses

export class KycEvent {
  @ApiProperty({ enum: KYC_STATES, nullable: true }) from!: KycState | null;
  @ApiProperty({ enum: KYC_STATES }) to!: KycState;
  @ApiProperty({ nullable: true }) reason!: string | null;
  @ApiProperty() byLabel!: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
}

export class VendorSchool {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty({ nullable: true }) schoolName!: string | null;
  @ApiProperty({ enum: ['active', 'revoked'] }) state!: 'active' | 'revoked';
  @ApiProperty() reason!: string;
  @ApiProperty() decidedByLabel!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class Vendor {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty({ nullable: true }) legalName!: string | null;
  @ApiProperty({ enum: CATEGORIES, isArray: true }) categories!: Category[];
  @ApiProperty({ nullable: true }) contactEmail!: string | null;
  @ApiProperty({ nullable: true }) contactPhone!: string | null;
  @ApiProperty({ nullable: true }) gstin!: string | null;
  @ApiProperty({
    nullable: true,
    example: 'XXXXXX234F',
    description: 'Masked: the last four characters only. In full only on the vendor’s own KYC form (getVendorKyc).',
  })
  pan!: string | null;
  @ApiProperty({ nullable: true, description: 'From the GSTIN.' }) stateCode!: string | null;
  @ApiProperty({ nullable: true }) bankAccountHolder!: string | null;
  @ApiProperty({ nullable: true }) bankIfsc!: string | null;
  @ApiProperty({ nullable: true }) bankAccountLast4!: string | null;
  @ApiProperty({ nullable: true }) routeAccountId!: string | null;
  @ApiProperty() commissionRateBp!: number;
  @ApiProperty() commissionGstRateBp!: number;
  @ApiProperty({ enum: KYC_STATES }) kycState!: KycState;
  @ApiProperty() kycEnteredByLabel!: string;
  @ApiProperty({ nullable: true }) stateReason!: string | null;
  @ApiProperty({ nullable: true, format: 'date-time' }) stateChangedAt!: string | null;
  @ApiProperty({ nullable: true }) approvedByLabel!: string | null;
  @ApiProperty({ nullable: true, format: 'date-time' }) approvedAt!: string | null;
  @ApiProperty({
    type: [String],
    description: 'The KYC details still missing before this vendor can be approved. Empty when complete.',
  })
  missingForApproval!: string[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class VendorDetail extends Vendor {
  @ApiProperty({ type: [KycEvent] }) history!: KycEvent[];
  @ApiProperty({ type: [VendorSchool] }) schools!: VendorSchool[];
  @ApiProperty({
    type: () => BankChange,
    nullable: true,
    description: 'A bank change waiting on the platform, if there is one. The account above stays in force until it is approved.',
  })
  pendingBankChange!: BankChange | null;
}

export class OfferedSku {
  @ApiProperty({ format: 'uuid' }) skuId!: string;
  @ApiProperty({ format: 'uuid' }) vendorId!: string;
  @ApiProperty() vendorName!: string;
  @ApiProperty() skuCode!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: CATEGORIES }) category!: Category;
  @ApiProperty({ nullable: true }) variant!: string | null;
  @ApiProperty() hsn!: string;
  @ApiProperty() gstRateBp!: number;
  @ApiProperty({ description: 'Taxable value of one unit, before GST.' }) unitPricePaise!: number;
  @ApiProperty({ description: 'One unit with GST, as a parent pays it.' }) unitTotalPaise!: number;
}

export class CatalogueItem extends OfferedSku {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
}

export class CatalogueEntry {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) skuId!: string;
  @ApiProperty() onSale!: boolean;
  @ApiProperty({
    description: 'Whether parents see it now: on sale, and the vendor, its approval for this school and the SKU all live.',
  })
  visible!: boolean;
}

export class OrderLine {
  @ApiProperty() skuCode!: string;
  @ApiProperty() description!: string;
  @ApiProperty() hsn!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty() unitPricePaise!: number;
  @ApiProperty() taxablePaise!: number;
  @ApiProperty() gstRateBp!: number;
  @ApiProperty() gstPaise!: number;
  @ApiProperty() totalPaise!: number;
  @ApiPropertyOptional({ type: () => OrderLinePrint, nullable: true }) print?: OrderLinePrint | null;
}

export class ShipTo {
  @ApiProperty() name!: string;
  @ApiProperty() phone!: string;
  @ApiProperty() address!: string;
  @ApiProperty() pincode!: string;
}

/** An order as its school and its buyer see it. */
export class StoreOrder {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) vendorId!: string;
  @ApiProperty() supplierLegalName!: string;
  @ApiProperty() supplierGstin!: string;
  @ApiProperty({ enum: ['intra_state', 'inter_state'] }) supplyType!: string;
  @ApiProperty({ enum: ORDER_STATUSES }) status!: string;
  @ApiProperty({ nullable: true, format: 'uuid' }) forStudentId!: string | null;
  @ApiProperty({ type: ShipTo }) shipTo!: ShipTo;
  @ApiProperty() taxablePaise!: number;
  @ApiProperty() gstPaise!: number;
  @ApiProperty() totalPaise!: number;
  @ApiProperty({ type: [OrderLine] }) lines!: OrderLine[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

/**
 * An order as its vendor sees it: what to deliver, where, and what it is paid.
 * No buyer account, no child, no class.
 */
export class VendorOrder {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty({ nullable: true }) schoolName!: string | null;
  @ApiProperty({ enum: ORDER_STATUSES }) status!: string;
  @ApiProperty({ enum: ['delivery', 'pickup'] }) fulfilment!: string;
  @ApiProperty({ description: 'Paid to the seller in hand: nothing is held for anyone.' }) cash!: boolean;
  @ApiProperty({ description: 'On a cash order, what the seller takes from the buyer, the buyer\u2019s platform fee included. Otherwise 0.' }) collectPaise!: number;
  @ApiProperty({ format: 'date-time' }) placedAt!: string;
  @ApiProperty({ nullable: true, format: 'date-time' }) readyAt!: string | null;
  @ApiProperty({ nullable: true, format: 'date-time' }) collectedAt!: string | null;
  @ApiProperty({ type: ShipTo }) shipTo!: ShipTo;
  @ApiProperty({ enum: ['intra_state', 'inter_state'] }) supplyType!: string;
  @ApiProperty() placeOfSupplyStateCode!: string;
  @ApiProperty() taxablePaise!: number;
  @ApiProperty() gstPaise!: number;
  @ApiProperty() totalPaise!: number;
  @ApiProperty({ description: 'The platform’s commission and its GST.' }) platformLegPaise!: number;
  @ApiProperty({ description: 'What settles to the vendor’s linked account.' }) vendorLegPaise!: number;
  @ApiProperty({ enum: ESCROW_STATES }) escrowState!: string;
  @ApiProperty({ type: [OrderLine] }) lines!: OrderLine[];
  @ApiProperty({ nullable: true, format: 'date-time' }) paidAt!: string | null;
  @ApiProperty({ nullable: true, format: 'date-time' }) acceptedAt!: string | null;
  @ApiProperty({ nullable: true, format: 'date-time' }) shippedAt!: string | null;
  @ApiProperty({ nullable: true, format: 'date-time' }) deliveredAt!: string | null;
}

// ------------------------------------------------------- the vendor portal (S4-MKT-02)

/**
 * The vendor's own KYC, entered by its own people while in draft. The bank
 * account number is taken whole and kept as its last four digits: the full
 * number goes to Razorpay with the linked account, and this database never
 * holds it. The linked account and the commission are the platform's to
 * record, not the vendor's.
 */
export class VendorKycInput {
  @ApiPropertyOptional({ maxLength: 160, nullable: true, description: 'As on the GST registration.' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  legalName?: string | null;

  @ApiPropertyOptional({ enum: CATEGORIES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CATEGORIES.length)
  @IsIn(CATEGORIES, { each: true })
  categories?: Category[];

  @ApiPropertyOptional({ nullable: true, example: '29ABCDE1234F1Z5', description: 'Carries the PAN.' })
  @IsOptional()
  @IsString()
  @Matches(/^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, { message: 'gstin is not a GSTIN.' })
  gstin?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'ABCDE1234F' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{5}[0-9]{4}[A-Z]$/, { message: 'pan is not a PAN.' })
  pan?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 160 })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  bankAccountHolder?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'HDFC0001234' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/, { message: 'bankIfsc is not an IFSC.' })
  bankIfsc?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '50100123454321',
    description: 'The whole number, 9 to 18 digits. Only its last four digits are kept.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{9,18}$/, { message: 'bankAccountNumber is 9 to 18 digits.' })
  bankAccountNumber?: string | null;
}

export class VendorKycMove {
  @ApiProperty({ enum: ['submitted', 'draft'], description: 'submitted: offer for review. draft: withdraw a submission.' })
  @IsIn(['submitted', 'draft'])
  to!: 'submitted' | 'draft';
}

/** The vendor's own KYC, as its entry form reads it: the PAN in full, here and nowhere else. */
export class VendorKyc {
  @ApiProperty({ format: 'uuid' }) vendorId!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty({ nullable: true }) legalName!: string | null;
  @ApiProperty({ enum: CATEGORIES, isArray: true }) categories!: Category[];
  @ApiProperty({ nullable: true }) gstin!: string | null;
  @ApiProperty({ nullable: true, description: 'In full: this is the vendor’s own entry form.' }) pan!: string | null;
  @ApiProperty({ nullable: true }) bankAccountHolder!: string | null;
  @ApiProperty({ nullable: true }) bankIfsc!: string | null;
  @ApiProperty({ nullable: true }) bankAccountLast4!: string | null;
  @ApiProperty({ description: 'Whether the platform has recorded the Route linked account.' })
  linkedAccountRecorded!: boolean;
  @ApiProperty() commissionRateBp!: number;
  @ApiProperty({ enum: KYC_STATES }) kycState!: KycState;
  @ApiProperty({ nullable: true }) stateReason!: string | null;
  @ApiProperty({ description: 'Whether the details can be edited now: only in draft.' }) editable!: boolean;
  @ApiProperty({ type: [String] }) missingForApproval!: string[];
  @ApiProperty({ type: [KycEvent] }) history!: KycEvent[];
}

/** One line of a SKU's specifications: "Material" - "65% polyester, 35% cotton". */
export class SkuSpecification {
  @ApiProperty({ maxLength: 60, example: 'Material' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @ApiProperty({ maxLength: 300, example: '65% polyester, 35% cotton' })
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  value!: string;
}

export class SkuInput {
  @ApiProperty({ example: 'TA-UNI-0612', description: 'The vendor’s own code; unique per vendor.' })
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/, { message: 'skuCode is letters, digits, dot, dash or underscore.' })
  skuCode!: string;

  @ApiProperty({ maxLength: 160 })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @ApiProperty({ enum: CATEGORIES })
  @IsIn(CATEGORIES)
  category!: Category;

  @ApiPropertyOptional({ nullable: true, maxLength: 80, example: 'Size 32' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  variant?: string | null;

  @ApiProperty({ example: '6203', description: 'HSN: 4, 6 or 8 digits.' })
  @IsString()
  @Matches(/^[0-9]{4}([0-9]{2}){0,2}$/, { message: 'hsn is 4, 6 or 8 digits.' })
  hsn!: string;

  @ApiProperty({ enum: GST_SLABS, description: 'The HSN’s GST slab, in basis points.' })
  @IsIn(GST_SLABS)
  gstRateBp!: number;

  @ApiProperty({ minimum: 1, maximum: 10000000, description: 'Taxable value of one unit, before GST, in paise.' })
  @IsInt()
  @Min(1)
  @Max(10000000)
  unitPricePaise!: number;

  @ApiPropertyOptional({ nullable: true, maxLength: 5000, description: 'Plain text, shown on the product page.' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @ApiPropertyOptional({
    type: [SkuSpecification],
    maxItems: 40,
    description: 'Ordered name/value pairs. Sending the list replaces the whole list.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => SkuSpecification)
  specifications?: SkuSpecification[];

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 1000000,
    description: 'Units in stock, for a SKU sold without variants. Never below zero.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000000)
  stock?: number;
}

export class SkuPatch {
  @ApiPropertyOptional({ maxLength: 160 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  variant?: string | null;

  @ApiPropertyOptional({ example: '6203' })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{4}([0-9]{2}){0,2}$/, { message: 'hsn is 4, 6 or 8 digits.' })
  hsn?: string;

  @ApiPropertyOptional({ enum: GST_SLABS })
  @IsOptional()
  @IsIn(GST_SLABS)
  gstRateBp?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 10000000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000000)
  unitPricePaise?: number;

  @ApiPropertyOptional({ nullable: true, maxLength: 5000, description: 'Plain text, shown on the product page.' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @ApiPropertyOptional({
    type: [SkuSpecification],
    maxItems: 40,
    description: 'Ordered name/value pairs. Sending the list replaces the whole list.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => SkuSpecification)
  specifications?: SkuSpecification[];

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 1000000,
    description: 'Units in stock, for a SKU sold without variants. Never below zero.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000000)
  stock?: number;

  @ApiPropertyOptional({
    enum: ['active', 'retired'],
    description: 'retired: leaves every catalogue; orders that name it keep it.',
  })
  @IsOptional()
  @IsIn(['active', 'retired'])
  state?: 'active' | 'retired';
}

export class VendorSku {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() skuCode!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: CATEGORIES }) category!: Category;
  @ApiProperty({ nullable: true }) variant!: string | null;
  @ApiProperty() hsn!: string;
  @ApiProperty() gstRateBp!: number;
  @ApiProperty() unitPricePaise!: number;
  @ApiProperty({ description: 'One unit with GST, as a parent pays it.' }) unitTotalPaise!: number;
  @ApiProperty({ enum: ['active', 'retired'] }) state!: 'active' | 'retired';
  @ApiProperty({ nullable: true }) description!: string | null;
  @ApiProperty({ type: [SkuSpecification] }) specifications!: SkuSpecification[];
  @ApiProperty({ description: 'The SKU’s own stock, for a SKU sold without variants.' }) stock!: number;
  @ApiProperty({ description: 'What can be sold: the variants’ stock when it has variants, else the SKU’s.' })
  totalStock!: number;
  @ApiProperty({ type: () => [SkuImage] }) images!: SkuImage[];
  @ApiProperty({ type: () => [SkuVariant] }) variants!: SkuVariant[];
  @ApiProperty({ type: () => [SkuPriceTier], description: 'By quantity, lowest first.' }) tiers!: SkuPriceTier[];
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class OrderMove {
  @ApiProperty({
    enum: ['accepted', 'shipped', 'delivered', 'ready_for_pickup', 'collected', 'cancelled'],
    description: 'paid or placed→accepted, accepted→shipped→delivered, accepted→ready_for_pickup→collected. A cash order can be cancelled until it is handed over. Anything else is refused.',
  })
  @IsIn(['accepted', 'shipped', 'delivered', 'ready_for_pickup', 'collected', 'cancelled'])
  to!: 'accepted' | 'shipped' | 'delivered' | 'ready_for_pickup' | 'collected' | 'cancelled';

  @ApiPropertyOptional({ description: 'What the buyer shows at the counter. Needed to mark an order collected.', maxLength: 6 })
  @IsOptional()
  @IsString()
  @MaxLength(6)
  code?: string;

  @ApiPropertyOptional({ description: 'Why a cash order is called off.', maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

const SHOP_KINDS = ['maker', 'xerox', 'stationery', 'uniforms', 'books', 'sports'] as const;

/** A seller's place, hours and services, as it reads them (S4-MKT-07). Null until it has set a place. */
export class VendorShop {
  @ApiProperty({ type: String, nullable: true, enum: SHOP_KINDS }) kind!: string | null;
  @ApiProperty({ type: String, nullable: true }) address!: string | null;
  @ApiProperty({ type: String, nullable: true }) area!: string | null;
  @ApiProperty({ type: String, nullable: true }) city!: string | null;
  @ApiProperty({ type: String, nullable: true }) pin!: string | null;
  @ApiProperty({ type: Number, nullable: true }) lat!: number | null;
  @ApiProperty({ type: Number, nullable: true }) lng!: number | null;
  @ApiProperty({ description: 'Minutes after midnight, IST.' }) opensMin!: number;
  @ApiProperty({ description: 'Minutes after midnight, IST.' }) closesMin!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'A day of the week, Sunday 0.' }) closedOn!: number | null;
  @ApiProperty() readyMinutes!: number;
  @ApiProperty() offersDelivery!: boolean;
  @ApiProperty() offersPickup!: boolean;
  @ApiProperty() offersCod!: boolean;
  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true, description: 'Its print rate card. Null: it does not print.' }) printRates!: Record<string, unknown> | null;
}

/** What a shop prints a job from, on one of its orders. A line that is not a print job has none. */
export class OrderLinePrint {
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Null once the file has been deleted.' }) fileId!: string | null;
  @ApiProperty({ type: String, nullable: true }) fileName!: string | null;
  @ApiProperty({ type: Number, nullable: true }) filePages!: number | null;
  @ApiProperty({ description: 'What to print: pages, sides, colour, paper and binding, or a picture’s size.' }) label!: string;
  @ApiProperty({ type: 'object', additionalProperties: true }) job!: Record<string, unknown>;
}

export class VendorShopInput {
  @ApiProperty({ enum: SHOP_KINDS })
  @IsIn(SHOP_KINDS)
  kind!: string;

  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  address!: string;

  @ApiProperty({ maxLength: 80 })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  area!: string;

  @ApiProperty({ maxLength: 80 })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  city!: string;

  @ApiProperty({ example: '560066' })
  @Matches(/^[1-9][0-9]{5}$/)
  pin!: string;

  @ApiProperty({ minimum: 6, maximum: 38 })
  @IsNumber()
  @Min(6)
  @Max(38)
  lat!: number;

  @ApiProperty({ minimum: 68, maximum: 98 })
  @IsNumber()
  @Min(68)
  @Max(98)
  lng!: number;

  @ApiProperty({ minimum: 0, maximum: 1439 })
  @IsInt()
  @Min(0)
  @Max(1439)
  opensMin!: number;

  @ApiProperty({ minimum: 1, maximum: 1440 })
  @IsInt()
  @Min(1)
  @Max(1440)
  closesMin!: number;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0, maximum: 6 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  closedOn?: number | null;

  @ApiProperty({ minimum: 5, maximum: 10080 })
  @IsInt()
  @Min(5)
  @Max(10080)
  readyMinutes!: number;

  @ApiProperty() @IsBoolean() offersDelivery!: boolean;
  @ApiProperty() @IsBoolean() offersPickup!: boolean;
  @ApiProperty() @IsBoolean() offersCod!: boolean;
}

export class UncollectedOrder {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid', description: 'The buyer’s tenant, which the refund is asked against.' }) tenantId!: string;
  @ApiProperty() number!: string;
  @ApiProperty() sellerName!: string;
  @ApiProperty() buyerName!: string;
  @ApiProperty({ description: 'To ring before refunding.' }) buyerPhone!: string;
  @ApiProperty({ description: 'The goods, GST and this part’s share of the buyer’s fee.' }) amountPaise!: number;
  @ApiProperty({ format: 'date-time' }) readyAt!: string;
  @ApiProperty({ enum: ['due', 'processing', 'failed'], description: 'due: nobody has started it. failed: stopped part way, and asking again carries on.' }) refund!: 'due' | 'processing' | 'failed';
  @ApiProperty({ type: String, nullable: true }) lastError!: string | null;
  @ApiProperty({ type: String, nullable: true }) decidedByLabel!: string | null;
}

export class RefundUncollectedOrder {
  @ApiProperty({ maxLength: 500, description: 'Why, for the audit trail: who was rung, and what they said.' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  note!: string;
}

export class ProposeBankChange {
  @ApiProperty({ maxLength: 160 })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  bankAccountHolder!: string;

  @ApiProperty({ example: 'ICIC0004321' })
  @IsString()
  @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/, { message: 'bankIfsc is not an IFSC.' })
  bankIfsc!: string;

  @ApiProperty({
    example: '000401234567',
    description: 'The whole number, 9 to 18 digits. Only its last four digits are kept.',
  })
  @IsString()
  @Matches(/^[0-9]{9,18}$/, { message: 'bankAccountNumber is 9 to 18 digits.' })
  bankAccountNumber!: string;
}

export class RecordBankChangeAccount {
  @ApiProperty({ example: 'acc_Threadline02', description: 'The Route linked account made for the new bank.' })
  @IsString()
  @Matches(/^acc_[A-Za-z0-9]{6,32}$/, { message: 'routeAccountId is a Route linked account id (acc_...).' })
  routeAccountId!: string;
}

export class RejectBankChange {
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class BankChange {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) vendorId!: string;
  @ApiProperty() vendorName!: string;
  @ApiProperty() bankAccountHolder!: string;
  @ApiProperty() bankIfsc!: string;
  @ApiProperty({ description: 'Masked: the last four digits only, everywhere.' }) bankAccountLast4!: string;
  @ApiProperty({ nullable: true }) routeAccountId!: string | null;
  @ApiProperty({ nullable: true }) previousRouteAccountId!: string | null;
  @ApiProperty({ enum: BANK_CHANGE_STATES }) state!: BankChangeState;
  @ApiProperty() proposedByLabel!: string;
  @ApiProperty({ format: 'date-time' }) proposedAt!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ nullable: true }) routeRecordedByLabel!: string | null;
  @ApiProperty({ nullable: true }) decidedByLabel!: string | null;
  @ApiProperty({ nullable: true, format: 'date-time' }) decidedAt!: string | null;
  @ApiProperty({ nullable: true }) reason!: string | null;
}

export class BankChangeListQuery {
  @ApiPropertyOptional({ enum: BANK_CHANGE_STATES, description: 'Default: pending.' })
  @IsOptional()
  @IsIn(BANK_CHANGE_STATES)
  state?: BankChangeState;
}

export class PayoutBucket {
  @ApiProperty({ enum: ESCROW_STATES }) escrowState!: string;
  @ApiProperty() orders!: number;
  @ApiProperty({ description: 'The vendor’s legs, in paise.' }) vendorLegPaise!: number;
  @ApiProperty({ description: 'The platform’s commission and its GST on those orders.' }) platformLegPaise!: number;
}

export class PayoutSchool {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty({ nullable: true }) schoolName!: string | null;
  @ApiProperty({ type: [PayoutBucket] }) buckets!: PayoutBucket[];
}

export class PayoutAccountView {
  @ApiProperty({ nullable: true }) bankAccountHolder!: string | null;
  @ApiProperty({ nullable: true }) bankIfsc!: string | null;
  @ApiProperty({ nullable: true, description: 'The last four digits only.' }) bankAccountLast4!: string | null;
  @ApiProperty({ description: 'Whether the platform has recorded the Route linked account.' })
  linkedAccountRecorded!: boolean;
}

/**
 * Read-only. What the vendor is owed and has been paid, from its orders' legs
 * as the aggregator's settlements leave them: held (paid, not yet shipped),
 * released (shipped, in the settlement cycle), settled (in the vendor's
 * bank), reversed (refunded). Nothing here is something the vendor can write.
 */
export class VendorPayouts {
  @ApiProperty({ type: PayoutAccountView }) account!: PayoutAccountView;
  @ApiProperty({ type: () => BankChange, nullable: true }) pendingBankChange!: BankChange | null;
  @ApiProperty({ type: [PayoutBucket], description: 'Across every school.' }) totals!: PayoutBucket[];
  @ApiProperty({ type: [PayoutSchool] }) schools!: PayoutSchool[];
}

// ------------------------------------------- product detail on a SKU (S4-MKT-05)

/** What a seller's product photograph may be, and how large. */
export const SKU_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_SKU_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_SKU_IMAGES = 8;
export const MAX_SKU_VARIANTS = 60;
export const MAX_SKU_TIERS = 6;

export class SkuImageUpload {
  @ApiProperty({ maxLength: 200, example: 'Navy blazer, front, on a hanger' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  altText!: string;
}

export class SkuImagePatch {
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  altText?: string;

  @ApiPropertyOptional({ enum: [true], description: 'true makes this image the cover; the old cover stops being one.' })
  @IsOptional()
  @IsIn([true])
  cover?: true;
}

export class SkuImageOrder {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'Every image of the SKU, each once, in the order to show them.',
  })
  @IsArray()
  @ArrayMaxSize(MAX_SKU_IMAGES)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  imageIds!: string[];
}

export class SkuImage {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ description: 'From 0, in the order shown.' }) position!: number;
  @ApiProperty() cover!: boolean;
  @ApiProperty() altText!: string;
  @ApiProperty({ enum: SKU_IMAGE_TYPES }) contentType!: string;
  @ApiProperty() width!: number;
  @ApiProperty() height!: number;
  @ApiProperty({
    description: 'Where to fetch the bytes, relative to the API origin. A new image is a new address.',
    example: '/v1/vendor/skus/0190.../images/0190...',
  })
  path!: string;
}

export class SkuVariantInput {
  @ApiPropertyOptional({ nullable: true, maxLength: 40, example: '32' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  size?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 40, example: 'Navy' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  colour?: string | null;

  @ApiProperty({ minimum: 0, maximum: 1000000, description: 'Never below zero.' })
  @IsInt()
  @Min(0)
  @Max(1000000)
  stock!: number;

  @ApiPropertyOptional({
    nullable: true,
    minimum: 1,
    maximum: 10000000,
    description: 'Taxable price of one unit of this variant; null sells it at the SKU’s price.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000000)
  unitPricePaise?: number | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 99 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99)
  position?: number;
}

export class SkuVariantPatch {
  @ApiPropertyOptional({ nullable: true, maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  size?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  colour?: string | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 1000000 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000000)
  stock?: number;

  @ApiPropertyOptional({ nullable: true, minimum: 1, maximum: 10000000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000000)
  unitPricePaise?: number | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 99 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99)
  position?: number;
}

export class SkuVariant {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ nullable: true }) size!: string | null;
  @ApiProperty({ nullable: true }) colour!: string | null;
  @ApiProperty() stock!: number;
  @ApiProperty({ nullable: true, description: 'The variant’s own price, or null for the SKU’s.' })
  unitPricePaise!: number | null;
  @ApiProperty({ description: 'Taxable value of one unit, as sold.' }) effectiveUnitPricePaise!: number;
  @ApiProperty({ description: 'One unit with GST.' }) unitTotalPaise!: number;
  @ApiProperty() position!: number;
}

export class SkuPriceTierInput {
  @ApiProperty({ minimum: 2, maximum: 100000, example: 25, description: 'From this many units on one order.' })
  @IsInt()
  @Min(2)
  @Max(100000)
  minQuantity!: number;

  @ApiProperty({ minimum: 1, maximum: 10000000, description: 'Taxable price of one unit. Never above the base.' })
  @IsInt()
  @Min(1)
  @Max(10000000)
  unitPricePaise!: number;
}

export class SkuPriceTiers {
  @ApiProperty({
    type: [SkuPriceTierInput],
    maxItems: MAX_SKU_TIERS,
    description:
      'The whole set; an empty list removes every tier. Each at or below the base price, and a larger ' +
      'quantity never dearer than a smaller one.',
  })
  @IsArray()
  @ArrayMaxSize(MAX_SKU_TIERS)
  @ValidateNested({ each: true })
  @Type(() => SkuPriceTierInput)
  tiers!: SkuPriceTierInput[];
}

export class SkuPriceTier {
  @ApiProperty() minQuantity!: number;
  @ApiProperty({ description: 'Taxable value of one unit at this quantity.' }) unitPricePaise!: number;
  @ApiProperty({ description: 'One unit with GST at this quantity.' }) unitTotalPaise!: number;
}

export class SkuStockChange {
  @ApiPropertyOptional({ format: 'uuid', description: 'The variant whose stock changes; omitted for the SKU’s own.' })
  @IsOptional()
  @IsUUID()
  variantId?: string;

  @ApiProperty({
    minimum: -1000000,
    maximum: 1000000,
    example: -3,
    description: 'Units received (positive) or gone (negative). Refused if the stock would fall below zero.',
  })
  @IsInt()
  @NotEquals(0)
  @Min(-1000000)
  @Max(1000000)
  change!: number;
}

// --------------------------------------------- the open storefront (S4-MKT-05)

export const SHOP_SORTS = ['newest', 'price_asc', 'price_desc', 'name'] as const;
export type ShopSort = (typeof SHOP_SORTS)[number];

export class ShopProductsQuery {
  @ApiPropertyOptional({ maxLength: 80, description: 'Words in the name, description or seller.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ enum: CATEGORIES })
  @IsOptional()
  @IsIn(CATEGORIES)
  category?: Category;

  @ApiPropertyOptional({ minimum: 0, description: 'Lowest unit price with GST, in paise.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  minPricePaise?: number;

  @ApiPropertyOptional({ minimum: 0, description: 'Highest unit price with GST, in paise.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  maxPricePaise?: number;

  @ApiPropertyOptional({ enum: SHOP_SORTS, default: 'newest' })
  @IsOptional()
  @IsIn(SHOP_SORTS)
  sort?: ShopSort;

  @ApiPropertyOptional({ minimum: 1, maximum: 500, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 48, default: 24 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(48)
  pageSize?: number;
}

/** A photograph as a shopper is given it: no storage key, no size in bytes. */
export class ShopImage {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() altText!: string;
  @ApiProperty() width!: number;
  @ApiProperty() height!: number;
  @ApiProperty({ example: '/v1/shop/products/0190.../images/0190...' }) path!: string;
}

export class ShopVariant {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ nullable: true }) size!: string | null;
  @ApiProperty({ nullable: true }) colour!: string | null;
  @ApiProperty({ description: 'Taxable value of one unit.' }) unitPricePaise!: number;
  @ApiProperty({ description: 'One unit with GST.' }) unitTotalPaise!: number;
  @ApiProperty({ description: 'Whether any is in stock. The count is the seller’s business.' }) inStock!: boolean;
}

/** One product as the storefront lists it. Nothing of the seller but its shop name. */
export class ShopProductSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() skuCode!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: CATEGORIES }) category!: Category;
  @ApiProperty({ format: 'uuid' }) sellerId!: string;
  @ApiProperty() sellerName!: string;
  @ApiProperty() gstRateBp!: number;
  @ApiProperty({ description: 'Taxable value of one unit at the base price.' }) unitPricePaise!: number;
  @ApiProperty({ description: 'One unit with GST at the base price.' }) unitTotalPaise!: number;
  @ApiProperty({ description: 'The lowest unit price with GST across variants and bulk tiers: “from”.' })
  fromUnitTotalPaise!: number;
  @ApiProperty({ type: ShopImage, nullable: true }) cover!: ShopImage | null;
  @ApiProperty() inStock!: boolean;
  @ApiProperty() variantCount!: number;
  @ApiProperty({ description: 'Whether buying more lowers the unit price.' }) hasBulkPricing!: boolean;
}

export class ShopProduct extends ShopProductSummary {
  @ApiProperty({ nullable: true }) description!: string | null;
  @ApiProperty({ type: [SkuSpecification] }) specifications!: SkuSpecification[];
  @ApiProperty({ type: [ShopImage] }) images!: ShopImage[];
  @ApiProperty({ type: [ShopVariant] }) variants!: ShopVariant[];
  @ApiProperty({ type: [SkuPriceTier] }) tiers!: SkuPriceTier[];
}

export class ShopCategoryFacet {
  @ApiProperty({ enum: CATEGORIES }) category!: Category;
  @ApiProperty({ description: 'Products matching every other filter.' }) count!: number;
}

export class ShopPriceBand {
  @ApiProperty({ description: 'From this unit price with GST, in paise, inclusive.' }) minPaise!: number;
  @ApiProperty({ nullable: true, description: 'Below this, exclusive; null is no ceiling.' }) maxPaise!: number | null;
  @ApiProperty() count!: number;
}

export class ShopPriceFacet {
  @ApiProperty({ nullable: true }) minPaise!: number | null;
  @ApiProperty({ nullable: true }) maxPaise!: number | null;
  @ApiProperty({ type: [ShopPriceBand] }) bands!: ShopPriceBand[];
}

export class ShopFacets {
  @ApiProperty({ type: [ShopCategoryFacet], description: 'Every category, counted under the other filters.' })
  categories!: ShopCategoryFacet[];
  @ApiProperty({ type: ShopPriceFacet, description: 'Unit prices with GST, counted under the other filters.' })
  price!: ShopPriceFacet;
}

export class ShopProductPage {
  @ApiProperty({ type: [ShopProductSummary] }) items!: ShopProductSummary[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: ShopFacets }) facets!: ShopFacets;
}

// ---------------------------------------------------------------- sign-up

const E164 = /^\+[1-9][0-9]{7,14}$/;

export class VendorSignUpCodeDto {
  @ApiProperty({ example: '+919876543210' })
  @Matches(E164, { message: 'phone must be in E.164 format, e.g. +919876543210.' })
  phone!: string;
}

/** A seller's own sign-up (S4-API-48). Either a phone and its code, or a Firebase ID token. */
export class VendorSignUpDto {
  @ApiProperty({ maxLength: 120 })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  businessName!: string;

  @ApiProperty({ maxLength: 120 })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({ enum: CATEGORIES, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CATEGORIES.length)
  @ArrayUnique()
  @IsIn(CATEGORIES, { each: true })
  categories!: Category[];

  @ApiProperty({ enum: [true], description: 'The seller terms. Anything but true is refused.' })
  @Equals(true)
  acceptTerms!: true;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @Matches(E164, { message: 'phone must be in E.164 format, e.g. +919876543210.' })
  phone?: string;

  @ApiPropertyOptional({ example: '123456' })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{6}$/)
  code?: string;

  @ApiPropertyOptional({ description: 'From the client\u2019s Google or email-link sign-in (ADR-0030).', maxLength: 4096 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  firebaseIdToken?: string;
}

export class VendorSignUpResultDto extends TokenPairDto {
  @ApiProperty({ description: 'False when this seller already had a vendor and was only signed in.' }) created!: boolean;
}
