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
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const toNumber = ({ value }: { value: unknown }) => (value === undefined ? undefined : Number(value));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const OFFLINE_MODES = ['cash', 'cheque', 'bank_transfer'] as const;
export type OfflineMode = (typeof OFFLINE_MODES)[number];
export const DONATION_MODES = ['online', ...OFFLINE_MODES] as const;
export type DonationMode = (typeof DONATION_MODES)[number];
export const DONATION_STATUSES = ['pending', 'received', 'failed', 'refunded'] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];
export const DONATION_TYPES = ['corpus', 'specific_grant', 'others'] as const;
export type DonationType = (typeof DONATION_TYPES)[number];

// ------------------------------------------------------------------ queries

export class DonationsCampusQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'One campus. Omitted, every campus the caller’s grants reach; one they do not reach narrows to nothing.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class DonationListQuery extends DonationsCampusQuery {
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() campaignId?: string;
  @ApiPropertyOptional({ enum: DONATION_STATUSES }) @IsOptional() @IsIn(DONATION_STATUSES) status?: DonationStatus;
  @ApiPropertyOptional({ default: 50, maximum: 200 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

export class Form10bdQuery {
  @ApiProperty({ example: '2026-27', description: 'The financial year, April to March.' })
  @Matches(/^\d{4}-\d{2}$/)
  financialYear!: string;
  @ApiPropertyOptional({ enum: ['json', 'csv'], default: 'json' })
  @IsOptional()
  @IsIn(['json', 'csv'])
  format?: 'json' | 'csv';
}

export class CampaignParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() campaignId!: string;
}
export class DonationParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() donationId!: string;
}

// ------------------------------------------------------------------- bodies

export class CreateCampaign {
  @ApiProperty({ format: 'uuid' }) @IsUUID() branchId!: string;
  @ApiProperty({ example: 'Science block renovation' }) @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(600) purpose?: string;
  @ApiPropertyOptional({ example: 400000000, description: 'Paise.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  goalPaise?: number;
  @ApiProperty({ example: '2026-11-01' }) @IsISO8601({ strict: true }) @Matches(DAY) startsOn!: string;
  @ApiPropertyOptional({ example: '2027-03-31' }) @IsOptional() @IsISO8601({ strict: true }) @Matches(DAY) endsOn?: string;
  @ApiPropertyOptional({ enum: DONATION_TYPES, default: 'others', description: 'How Form 10BD classifies what it collects.' })
  @IsOptional()
  @IsIn(DONATION_TYPES)
  donationType?: DonationType;
}

class DonorFields {
  @ApiPropertyOptional({ format: 'uuid', description: 'Leave out for the general fund.' })
  @IsOptional()
  @IsUUID()
  campaignId?: string;
  @ApiPropertyOptional({ format: 'uuid', description: 'Required with no campaign: the campus that receives it.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
  @ApiPropertyOptional({ format: 'uuid', description: 'The alumnus who gave it, when they are one.' })
  @IsOptional()
  @IsUUID()
  alumnusId?: string;
  @ApiProperty({ example: 'Rakesh Malhotra' }) @IsString() @MinLength(1) @MaxLength(160) donorName!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) donorEmail?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) donorPhone?: string;
  @ApiPropertyOptional({ description: 'Form 10BD reports it.' }) @IsOptional() @IsString() @MaxLength(400) donorAddress?: string;
  @ApiPropertyOptional({
    example: 'ABCPM1234F',
    description: 'Required for an 80G receipt above Rs 2,000. Validated, stored once, and shown masked.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(12)
  donorPan?: string;
  @ApiProperty({ example: 2500000, description: 'Paise.' }) @IsInt() @Min(100) @Max(100_000_000_000) amountPaise!: number;
  @ApiPropertyOptional({ default: true, description: 'The donor asks for an 80G receipt.' })
  @IsOptional()
  @IsBoolean()
  wants80g?: boolean;
}

export class RecordDonation extends DonorFields {
  @ApiProperty({ enum: OFFLINE_MODES, description: 'Money the school received by hand. Online goes through /checkout.' })
  @IsIn(OFFLINE_MODES)
  mode!: OfflineMode;
  @ApiPropertyOptional({ description: 'Cheque number or bank reference (UTR). Never an account number.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  instrumentRef?: string;
  @ApiPropertyOptional({ example: '2026-10-28', description: 'Default today. Never in the future.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(DAY)
  receivedOn?: string;
  @ApiProperty({ description: 'A key of the caller’s: the same key twice is one donation.' })
  @IsString()
  @MinLength(8)
  @MaxLength(80)
  idempotencyKey!: string;
}

export class StartDonationCheckout extends DonorFields {
  @ApiProperty({ description: 'A key of the caller’s: the same key twice is one checkout.' })
  @IsString()
  @MinLength(8)
  @MaxLength(80)
  idempotencyKey!: string;
}

export class RefundDonation {
  @ApiProperty({ example: 'Donor asked for it back: gave twice by mistake', description: 'Printed on the cancelled receipt.' })
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  note!: string;
}

export class CloseCampaign {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class SetRegistration {
  @ApiProperty({ example: 'Sri Vidya Educational Trust' }) @IsString() @MinLength(1) @MaxLength(200) trustName!: string;
  @ApiProperty({ example: 'AAATS1234K' }) @IsString() @MaxLength(12) trustPan!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) trustAddress?: string;
  @ApiProperty({ example: 'AAATS1234KF20214', description: 'The unique registration number under section 80G(5).' })
  @IsString()
  @MinLength(6)
  @MaxLength(50)
  registrationNo!: string;
  @ApiProperty({ example: '2022-04-01' }) @IsISO8601({ strict: true }) @Matches(DAY) validFrom!: string;
  @ApiProperty({ example: '2027-03-31' }) @IsISO8601({ strict: true }) @Matches(DAY) validUntil!: string;
}

// ----------------------------------------------------------------- answers

export class RegistrationView {
  @ApiProperty() trustName!: string;
  @ApiProperty({ example: 'AAATS1234K', description: 'The trust’s own PAN, printed on every receipt.' })
  trustPan!: string;
  @ApiProperty({ type: String, nullable: true }) trustAddress!: string | null;
  @ApiProperty() registrationNo!: string;
  @ApiProperty() validFrom!: string;
  @ApiProperty() validUntil!: string;
  @ApiProperty({ description: 'Whether today is inside the validity.' }) currentlyValid!: boolean;
}

export class RegistrationAnswer {
  @ApiProperty({ type: RegistrationView, nullable: true }) registration!: RegistrationView | null;
}

export class CampaignView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) purpose!: string | null;
  @ApiProperty({ type: Number, nullable: true }) goalPaise!: number | null;
  @ApiProperty({ description: 'Received and not refunded.' }) raisedPaise!: number;
  @ApiProperty({ description: 'Different donors behind it.' }) donors!: number;
  @ApiProperty() startsOn!: string;
  @ApiProperty({ type: String, nullable: true }) endsOn!: string | null;
  @ApiProperty({ enum: DONATION_TYPES }) donationType!: DonationType;
  @ApiProperty({ enum: ['open', 'closed'] }) status!: 'open' | 'closed';
}

export class CampaignList {
  @ApiProperty({ type: [CampaignView] }) items!: CampaignView[];
}

export class ReceiptView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'DON-MAIN/2627/00001' }) number!: string;
  @ApiProperty() financialYear!: string;
  @ApiProperty() issuedOn!: string;
  @ApiProperty() donorName!: string;
  @ApiProperty({ type: String, nullable: true }) donorAddress!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'XXXXXX234F', description: 'Always masked on a receipt.' })
  donorPan!: string | null;
  @ApiProperty() amountPaise!: number;
  @ApiProperty({ example: 'Rupees Two Lakh Fifty Thousand Only' }) amountInWords!: string;
  @ApiProperty({ enum: DONATION_MODES }) mode!: DonationMode;
  @ApiProperty({ type: String, nullable: true }) instrumentRef!: string | null;
  @ApiProperty({ type: String, nullable: true }) campaignName!: string | null;
  @ApiProperty({ enum: DONATION_TYPES }) donationType!: DonationType;
  @ApiProperty() eligible80g!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'Why it is not an 80G receipt, as printed.' })
  notEligibleReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) trustName!: string | null;
  @ApiProperty({ type: String, nullable: true }) trustPan!: string | null;
  @ApiProperty({ type: String, nullable: true }) registrationNo!: string | null;
  @ApiProperty({ type: String, nullable: true }) registrationValidFrom!: string | null;
  @ApiProperty({ type: String, nullable: true }) registrationValidUntil!: string | null;
  @ApiProperty({ enum: ['issued', 'cancelled'] }) status!: 'issued' | 'cancelled';
  @ApiProperty({ type: String, nullable: true }) cancelNote!: string | null;
  @ApiProperty({ type: String, nullable: true }) cancelledAt!: string | null;
}

export class DonationView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) campaignId!: string | null;
  @ApiProperty({ type: String, nullable: true }) campaignName!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) alumnusId!: string | null;
  @ApiProperty({ type: Number, nullable: true }) batchYear!: number | null;
  @ApiProperty() donorName!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Masked (XXXXXX234F) unless the caller holds invoicing_payments R with no scope.',
  })
  donorPan!: string | null;
  @ApiProperty({ description: 'Whether donorPan is the masked form.' }) panMasked!: boolean;
  @ApiProperty() amountPaise!: number;
  @ApiProperty({ enum: DONATION_MODES }) mode!: DonationMode;
  @ApiProperty() wants80g!: boolean;
  @ApiProperty({ enum: DONATION_STATUSES }) status!: DonationStatus;
  @ApiProperty({ type: String, nullable: true }) receivedOn!: string | null;
  @ApiProperty({ type: String, nullable: true }) refundNote!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ type: ReceiptView, nullable: true }) receipt!: ReceiptView | null;
}

export class DonationPage {
  @ApiProperty({ type: [DonationView] }) items!: DonationView[];
  @ApiProperty() total!: number;
}

export class DonationCheckout {
  @ApiProperty({ type: DonationView }) donation!: DonationView;
  @ApiProperty({ format: 'uuid' }) paymentId!: string;
  @ApiProperty() orderId!: string;
  @ApiProperty() amountPaise!: number;
  @ApiProperty() currency!: string;
  @ApiProperty({ description: 'The publishable key. Never the secret.' }) keyId!: string;
}

export class DonationsOverview {
  @ApiProperty() financialYear!: string;
  @ApiProperty({ description: 'Received this financial year, net of refunds.' }) raisedThisYearPaise!: number;
  @ApiProperty({ description: 'Different donors this financial year.' }) donorsThisYear!: number;
  @ApiProperty() openCampaigns!: number;
  @ApiProperty({ description: 'Online donations waiting on the aggregator.' }) pending!: number;
  @ApiProperty({ description: 'Receipts issued this financial year that carry 80G.' }) receipts80g!: number;
  @ApiProperty({ description: 'Whether the school has an 80G registration in force today.' }) registrationValid!: boolean;
}

export class Form10bdRow {
  @ApiProperty() serial!: number;
  @ApiProperty({ example: 'Permanent Account Number' }) idCode!: string;
  @ApiProperty({ type: String, nullable: true, description: 'The whole PAN: this export is finance-only.' })
  uniqueIdentificationNumber!: string | null;
  @ApiProperty({ example: 'Section 80G' }) sectionCode!: string;
  @ApiProperty() registrationNo!: string;
  @ApiProperty() registrationValidFrom!: string;
  @ApiProperty() donorName!: string;
  @ApiProperty({ type: String, nullable: true }) donorAddress!: string | null;
  @ApiProperty({ example: 'Others' }) donationType!: string;
  @ApiProperty({ example: 'Electronic modes including account payee cheque/draft' }) modeOfReceipt!: string;
  @ApiProperty() amountPaise!: number;
  @ApiProperty({ description: 'Rupees, as the form takes them.' }) amountRupees!: string;
  @ApiProperty({ type: [String] }) receiptNumbers!: string[];
}

export class Form10bdExport {
  @ApiProperty() financialYear!: string;
  @ApiProperty({ type: [Form10bdRow] }) rows!: Form10bdRow[];
  @ApiProperty({ description: '80G receipts in force, aggregated per donor, type and mode.' }) receiptCount!: number;
  @ApiProperty({ description: 'Receipts left out because they carry no 80G or were cancelled.' }) excluded!: number;
}
