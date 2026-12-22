import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';

/** How the series is bucketed. */
export const ANALYTICS_PERIODS = ['day', 'week', 'month'] as const;
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number];

/** A count of people below this is withheld, as S4-API-12 withholds a small class. */
export const SUPPRESS_BELOW = 5;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class MarketAnalyticsQuery {
  @ApiPropertyOptional({ description: 'First day, India time, inclusive. 29 days before `to` when left out.', example: '2026-10-01' })
  @IsOptional()
  @Matches(DAY)
  from?: string;

  @ApiPropertyOptional({ description: 'Last day, India time, inclusive. Today when left out.', example: '2026-10-30' })
  @IsOptional()
  @Matches(DAY)
  to?: string;

  @ApiPropertyOptional({ enum: ANALYTICS_PERIODS, description: 'How the series is bucketed. Day when left out.' })
  @IsOptional()
  @IsIn(ANALYTICS_PERIODS)
  period?: AnalyticsPeriod;
}

export class SellerKindTotals {
  @ApiProperty() orders!: number;
  @ApiProperty({ description: 'Paid, tax included, in paise.' }) grossPaise!: number;
}

export class AnalyticsTotals {
  @ApiProperty({ description: 'Purchases paid in the period.' }) orders!: number;
  @ApiProperty({ description: 'GMV: what learners paid in the period, tax included.' }) grossPaise!: number;
  @ApiProperty({ description: 'Refunded in the period, tax included - whenever the purchase was paid.' }) refundsPaise!: number;
  @ApiProperty() refundCount!: number;
  @ApiProperty({ description: 'Gross less refunds.' }) netPaise!: number;
  @ApiProperty({ description: 'The platform’s commission on the period’s sales, less the commission on its refunds.' })
  commissionPaise!: number;
  @ApiProperty({ description: 'GST on that commission, net of refunds.' }) commissionTaxPaise!: number;
  @ApiProperty({ type: SellerKindTotals }) school!: SellerKindTotals;
  @ApiProperty({ type: SellerKindTotals }) creator!: SellerKindTotals;
}

export class AnalyticsPoint {
  @ApiProperty({ description: 'The bucket’s first day, India time.', example: '2026-10-01' }) bucket!: string;
  @ApiProperty() orders!: number;
  @ApiProperty() grossPaise!: number;
  @ApiProperty() refundsPaise!: number;
  @ApiProperty() commissionPaise!: number;
}

export class SignupPoint {
  @ApiProperty() bucket!: string;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Null when 1 to 4: withheld.' }) adults!: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) children!: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) creators!: number | null;
}

export class AnalyticsSignups {
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Adults who signed up. Null when 1 to 4.' }) adults!: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Children added by their parents.' }) children!: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Creators whose first course went on the shelf.' }) creators!: number | null;
  @ApiProperty({ type: [SignupPoint] }) series!: SignupPoint[];
}

export class TopCourse {
  @ApiProperty({ format: 'uuid' }) entryId!: string;
  @ApiProperty() title!: string;
  @ApiProperty() sellerName!: string;
  @ApiProperty({ enum: ['school', 'creator'] }) sellerKind!: 'school' | 'creator';
  @ApiProperty() orders!: number;
  @ApiProperty() grossPaise!: number;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Learners who watched 90% or more, in basis points. Null under 5 learners.' })
  completionBp!: number | null;
}

export class AnalyticsCompletion {
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Learners on the period’s purchases. Null when 1 to 4.' }) learners!: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Of those, watched 90% or more, in basis points. Null under 5 learners.' })
  rateBp!: number | null;
}

export class RefundRoute {
  @ApiProperty() count!: number;
  @ApiProperty() paise!: number;
}

export class AnalyticsRefunds {
  @ApiProperty({ type: RefundRoute, description: 'Inside the promise: refunded at once.' }) policy!: RefundRoute;
  @ApiProperty({ type: RefundRoute, description: 'Outside it: decided by Realtime Schools.' }) dispute!: RefundRoute;
  @ApiProperty({ description: 'Disputes still waiting for a decision.' }) open!: number;
  @ApiProperty() declined!: number;
}

export class MarketCreatorSales {
  @ApiProperty({ format: 'uuid' }) sellerTenantId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() orders!: number;
  @ApiProperty() grossPaise!: number;
  @ApiProperty() commissionPaise!: number;
}

export class MarketAnalytics {
  @ApiProperty() from!: string;
  @ApiProperty() to!: string;
  @ApiProperty({ enum: ANALYTICS_PERIODS }) period!: AnalyticsPeriod;
  @ApiProperty({ description: 'Counts of people from 1 to this less one are withheld as null.' }) suppressBelow!: number;
  @ApiProperty({ type: AnalyticsTotals }) totals!: AnalyticsTotals;
  @ApiProperty({ type: [AnalyticsPoint], description: 'Every bucket in the range, empty ones as zero.' }) series!: AnalyticsPoint[];
  @ApiProperty({ type: AnalyticsSignups }) signups!: AnalyticsSignups;
  @ApiProperty({ type: [TopCourse], description: 'At most 10, by what learners paid.' }) topBySales!: TopCourse[];
  @ApiProperty({ type: [TopCourse], description: 'At most 10 with 5 learners or more, by completion.' }) topByCompletion!: TopCourse[];
  @ApiProperty({ type: AnalyticsCompletion }) completion!: AnalyticsCompletion;
  @ApiProperty({ type: AnalyticsRefunds }) refunds!: AnalyticsRefunds;
  @ApiProperty({ type: [MarketCreatorSales], description: 'At most 20 creators, by what learners paid.' }) creators!: MarketCreatorSales[];
}
