import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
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

export const KYC_STATES = ['draft', 'submitted', 'under_review', 'approved', 'rejected', 'suspended'] as const;
export type KycState = (typeof KYC_STATES)[number];

export const CATEGORIES = ['uniforms', 'books', 'stationery'] as const;
export type Category = (typeof CATEGORIES)[number];

export const ORDER_STATUSES = [
  'pending_payment',
  'paid',
  'accepted',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
] as const;

export const ESCROW_STATES = ['awaiting_payment', 'held', 'released', 'settled', 'reversed'] as const;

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
  @ArrayMaxSize(3)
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
  @ArrayMaxSize(3)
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
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class OrderMove {
  @ApiProperty({
    enum: ['accepted', 'shipped', 'delivered'],
    description: 'paid→accepted, accepted→shipped (dispatch), shipped→delivered. Anything else is refused.',
  })
  @IsIn(['accepted', 'shipped', 'delivered'])
  to!: 'accepted' | 'shipped' | 'delivered';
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
