import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { commaList, PageQuery } from '../common/paging';

export const PAYOUT_STATES = ['pending', 'settled', 'failed', 'reversed'] as const;
export type PayoutState = (typeof PAYOUT_STATES)[number];

/** The sums every payout line carries, in paise (S4-PAY-03). */
class PayoutSums {
  @ApiProperty({ enum: PAYOUT_STATES, description: 'Paid and on its way, settled to the bank, failed, or reversed.' })
  state!: PayoutState;

  @ApiPropertyOptional({ nullable: true, description: 'The aggregator’s settlement reference, once settled.' })
  settlementRef!: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date', description: 'When it reached the bank.' })
  settledOn!: string | null;

  @ApiProperty({ description: 'Sales in the line, refunded ones included.' })
  orderCount!: number;

  @ApiProperty({ description: 'What learners paid, GST included.' })
  salesPaise!: number;

  @ApiProperty({ description: 'The platform’s commission kept on sales not refunded.' })
  commissionPaise!: number;

  @ApiProperty({ description: 'GST on that commission.' })
  commissionTaxPaise!: number;

  @ApiProperty({ description: 'Paid back to learners: the whole of each refunded sale.' })
  refundsPaise!: number;

  @ApiProperty({ description: 'The creator’s: sales less commission, its GST and refunds.' })
  netPaise!: number;

  @ApiPropertyOptional({
    nullable: true,
    description: 'What the aggregator says reached the bank. A difference from net is reported, never adjusted.',
  })
  settledPaise!: number | null;
}

export class CreatorPayoutLine extends PayoutSums {}

export class CreatorPayouts {
  @ApiProperty({ description: 'Whether a payout account is on file. Without one nothing settles.' })
  hasPayoutAccount!: boolean;

  @ApiProperty({ type: [CreatorPayoutLine], description: 'Pending and failed first, then settlements, latest first.' })
  lines!: CreatorPayoutLine[];

  @ApiProperty({ description: 'Net of every line that has settled.' })
  settledNetPaise!: number;

  @ApiProperty({ description: 'Net still on its way.' })
  pendingNetPaise!: number;
}

export class PlatformCreatorPayout extends PayoutSums {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid', description: 'The creator’s tenant.' })
  sellerTenantId!: string;

  @ApiProperty()
  sellerName!: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  flaggedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  flaggedBy!: string | null;

  @ApiPropertyOptional({ nullable: true })
  flagNote!: string | null;

  @ApiProperty({ format: 'date-time', description: 'When this line was last copied from the creator’s tenant.' })
  syncedAt!: string;
}

export class PlatformCreatorPayoutQuery {
  @ApiPropertyOptional({ enum: PAYOUT_STATES })
  @IsOptional()
  @IsIn(PAYOUT_STATES)
  state?: PayoutState;

  @ApiPropertyOptional({ format: 'uuid', description: 'One creator’s lines.' })
  @IsOptional()
  @IsUUID()
  sellerTenantId?: string;
}

export class FlagCreatorPayout {
  @ApiProperty({ minLength: 3, maxLength: 500, description: 'What is wrong, for whoever picks it up.' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note!: string;
}

// ------------------------------------------------------------------ sales

export class CreatorSalesQuery {
  @ApiPropertyOptional({ format: 'date', description: 'First day, India time, inclusive. Every sale when left out.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from must be a date, YYYY-MM-DD.' })
  from?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Last day, India time, inclusive.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to must be a date, YYYY-MM-DD.' })
  to?: string;
}

/** One course's sales in a period. No buyer: a creator sells to the network, not to people they know (C6). */
export class CreatorCourseSales {
  @ApiProperty({ description: 'The creator’s course. Empty on the total.' })
  courseId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ description: 'Sales paid in the period, refunded ones included.' })
  orderCount!: number;

  @ApiProperty({ description: 'Of those, refunded since.' })
  refundedCount!: number;

  @ApiProperty({ description: 'What learners paid, GST included.' })
  salesPaise!: number;

  @ApiProperty({ description: 'Paid back: the whole of each refunded sale.' })
  refundsPaise!: number;

  @ApiProperty({ description: 'The platform’s commission kept on sales not refunded.' })
  commissionPaise!: number;

  @ApiProperty({ description: 'GST on that commission.' })
  commissionTaxPaise!: number;

  @ApiProperty({ description: 'The creator’s: sales less refunds, commission and its GST.' })
  netPaise!: number;
}

export class CreatorSales {
  @ApiPropertyOptional({ nullable: true, format: 'date' })
  from!: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date' })
  to!: string | null;

  @ApiProperty({ type: [CreatorCourseSales], description: 'Courses with a sale in the period, most sold first.' })
  courses!: CreatorCourseSales[];

  @ApiProperty({ type: CreatorCourseSales, description: 'Every course together; its courseId and title are empty.' })
  total!: CreatorCourseSales;
}

// ------------------------------------------------- the studio's tables (S4-PUB-23)

export const COURSE_SALES_SORTS = ['sales_desc', 'sales_asc', 'orders_desc', 'orders_asc', 'net_desc', 'net_asc', 'title_asc', 'title_desc'] as const;

export class CreatorCourseSalesQuery extends PageQuery {
  @ApiPropertyOptional({ format: 'date', description: 'First day, India time, inclusive.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from must be a date, YYYY-MM-DD.' })
  from?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Last day, India time, inclusive.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to must be a date, YYYY-MM-DD.' })
  to?: string;

  @ApiPropertyOptional({ enum: COURSE_SALES_SORTS, description: 'Defaults to most sold first.' })
  @IsOptional()
  @IsIn(COURSE_SALES_SORTS)
  sort?: (typeof COURSE_SALES_SORTS)[number];
}

export class CreatorCourseSalesPage {
  @ApiProperty({ type: [CreatorCourseSales] }) items!: CreatorCourseSales[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export const PAYOUT_LINE_SORTS = ['newest', 'oldest', 'net_desc', 'net_asc'] as const;

export class CreatorPayoutLinesQuery extends PageQuery {
  @ApiPropertyOptional({ type: String, example: 'pending,failed', description: 'Several states, comma separated.' })
  @IsOptional()
  @Transform(commaList)
  @IsIn(PAYOUT_STATES, { each: true })
  states?: PayoutState[];

  @ApiPropertyOptional({ format: 'date', description: 'Settled on or after. A line not yet settled has no day, so a date leaves it out.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from must be a date, YYYY-MM-DD.' })
  from?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Settled on or before.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to must be a date, YYYY-MM-DD.' })
  to?: string;

  @ApiPropertyOptional({ enum: PAYOUT_LINE_SORTS, description: 'Defaults to failed and pending first, then latest settled.' })
  @IsOptional()
  @IsIn(PAYOUT_LINE_SORTS)
  sort?: (typeof PAYOUT_LINE_SORTS)[number];
}

export class PayoutStateCounts {
  @ApiProperty() pending!: number;
  @ApiProperty() settled!: number;
  @ApiProperty() failed!: number;
  @ApiProperty() reversed!: number;
}

export class PayoutLineFacets {
  @ApiProperty({ type: PayoutStateCounts }) state!: PayoutStateCounts;
}

export class CreatorPayoutLinesPage {
  @ApiProperty({ type: [CreatorPayoutLine] }) items!: CreatorPayoutLine[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: PayoutLineFacets, description: 'Each count with every filter but the state.' }) facets!: PayoutLineFacets;
}

export class CreatorPayoutRefresh {
  @ApiProperty({ description: 'Settlements newly recorded from the aggregator.' })
  recorded!: number;

  @ApiProperty({ type: CreatorPayouts })
  payouts!: CreatorPayouts;
}
