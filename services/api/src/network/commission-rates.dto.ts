import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

/** network_commission_rate_sane (0100): half the price is past anything a marketplace takes. */
export const MAX_RATE_BP = 5000;
/** network_commission_gst_rate_sane (0100). */
export const MAX_GST_RATE_BP = 2800;

export class ProposeCommissionRate {
  @ApiProperty({
    minimum: 0,
    maximum: MAX_RATE_BP,
    example: 1000,
    description: 'The commission, in basis points of a course’s taxable value. 1000 is 10%.',
  })
  @IsInt()
  @Min(0)
  @Max(MAX_RATE_BP)
  rateBp!: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: MAX_GST_RATE_BP,
    default: 1800,
    description: 'GST on the commission, the platform’s own supply to the seller.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_GST_RATE_BP)
  gstRateBp?: number;

  @ApiPropertyOptional({
    example: 'acc_PlatformCommission1',
    description: 'The platform’s linked account the commission leg goes to. Required above 0%.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Matches(/^acc_[A-Za-z0-9_]+$/, { message: 'platformAccountRef must be a linked account id (acc_...).' })
  platformAccountRef?: string;

  @ApiProperty({
    format: 'date-time',
    description:
      'When the rate starts to apply: later than now and within a year. Only orders opened ' +
      'from then on take it; every order already opened keeps the terms it was opened under.',
  })
  @IsISO8601({ strict: true })
  effectiveFrom!: string;

  @ApiProperty({ minLength: 3, maxLength: 500, description: 'Why. The second operator reads it.' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note!: string;
}

export class CommissionRate {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  rateBp!: number;

  @ApiProperty()
  gstRateBp!: number;

  @ApiPropertyOptional({ nullable: true })
  platformAccountRef!: string | null;

  @ApiProperty({ format: 'date-time' })
  effectiveFrom!: string;

  @ApiProperty({ description: 'Who decided, in words.' })
  decidedBy!: string;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiProperty({
    enum: ['scheduled', 'in_force', 'past'],
    description: 'Scheduled until it starts; in force while it is the latest that has started.',
  })
  status!: 'scheduled' | 'in_force' | 'past';
}

export class CommissionProposal {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  rateBp!: number;

  @ApiProperty()
  gstRateBp!: number;

  @ApiPropertyOptional({ nullable: true })
  platformAccountRef!: string | null;

  @ApiProperty({ format: 'date-time' })
  effectiveFrom!: string;

  @ApiProperty()
  note!: string;

  @ApiProperty({
    enum: ['pending', 'approved', 'withdrawn', 'replaced', 'expired'],
    description:
      'Pending until a different operator approves it, somebody withdraws it, a newer proposal ' +
      'replaces it, or it lapses - after seven days, or once the moment it was to start passes.',
  })
  state!: 'pending' | 'approved' | 'withdrawn' | 'replaced' | 'expired';

  @ApiProperty()
  proposedBy!: string;

  @ApiProperty({ format: 'date-time' })
  proposedAt!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiPropertyOptional({ nullable: true })
  decidedBy!: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  decidedAt!: string | null;

  @ApiProperty({ description: 'Whether the caller may approve it: pending, and not their own.' })
  canApprove!: boolean;
}

export class CommissionOverview {
  @ApiPropertyOptional({ type: CommissionRate, nullable: true, description: 'The terms new orders take now.' })
  inForce!: CommissionRate | null;

  @ApiProperty({ type: [CommissionRate], description: 'Every set of terms, latest start first.' })
  rates!: CommissionRate[];

  @ApiPropertyOptional({ type: CommissionProposal, nullable: true })
  pending!: CommissionProposal | null;

  @ApiProperty({ type: [CommissionProposal], description: 'The latest proposals, newest first.' })
  proposals!: CommissionProposal[];
}
