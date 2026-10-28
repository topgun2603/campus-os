import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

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

export class CreatorPayoutRefresh {
  @ApiProperty({ description: 'Settlements newly recorded from the aggregator.' })
  recorded!: number;

  @ApiProperty({ type: CreatorPayouts })
  payouts!: CreatorPayouts;
}
