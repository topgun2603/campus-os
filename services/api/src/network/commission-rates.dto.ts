import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { COMMISSION_SCOPES, type CommissionScope, type SellerKind } from '../payments/commission-rule';

export const SELLER_KINDS = ['school', 'creator'] as const;

/** What a rule is for: whose sales, and how narrowly (S4-PAY-02). */
class RuleTarget {
  @ApiProperty({ enum: SELLER_KINDS, description: 'Whose sales the rule prices.' })
  sellerKind!: SellerKind;

  @ApiProperty({
    enum: COMMISSION_SCOPES,
    description:
      'How narrowly: a single course, a creator, a category, or the default for the kind. ' +
      'The most specific rule in force prices a sale.',
  })
  scope!: CommissionScope;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'What the scope names: a catalogue entry id (course), a seller tenant id (creator), a category ' +
      'slug (category). Null for the default.',
  })
  scopeRef!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    format: 'date-time',
    description: 'When the rule stops applying, exclusive. Null runs on. A default never ends.',
  })
  effectiveTo!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'A promotion’s name.' })
  promoLabel!: string | null;
}

/** network_commission_rate_sane (0100): half the price is past anything a marketplace takes. */
export const MAX_RATE_BP = 5000;
/** network_commission_gst_rate_sane (0100). */
export const MAX_GST_RATE_BP = 2800;

export class ProposeCommissionRate {
  @ApiPropertyOptional({ enum: SELLER_KINDS, description: 'Whose sales the rule prices. Schools’ when left out.' })
  @IsOptional()
  @IsIn(SELLER_KINDS)
  sellerKind?: SellerKind;

  @ApiPropertyOptional({
    enum: COMMISSION_SCOPES,
    description: 'A single course, a creator, a category, or - when left out - the default for the kind.',
  })
  @IsOptional()
  @IsIn(COMMISSION_SCOPES)
  scope?: CommissionScope;

  @ApiPropertyOptional({
    description:
      'What the scope names: a catalogue entry id (course), a seller tenant id (creator), a ' +
      'category slug (category). Left out for the default.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  scopeRef?: string;

  @ApiPropertyOptional({
    format: 'date-time',
    description: 'When the rule stops applying, exclusive - a promotion. A default never ends.',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  effectiveTo?: string;

  @ApiPropertyOptional({ maxLength: 80, description: 'A promotion’s name, e.g. "Diwali 2026".' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  promoLabel?: string;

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

export class CommissionRate extends RuleTarget {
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
    enum: ['scheduled', 'in_force', 'ended', 'past'],
    description:
      'Scheduled until it starts; in force while it is the latest started rule of its scope and ' +
      'has not ended; ended once its end passes; past when a later rule of its scope replaced it.',
  })
  status!: 'scheduled' | 'in_force' | 'ended' | 'past';
}

export class CommissionProposal extends RuleTarget {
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
  @ApiPropertyOptional({
    type: CommissionRate,
    nullable: true,
    description: 'The schools’ default in force: what a school’s sale takes with no override.',
  })
  inForce!: CommissionRate | null;

  @ApiPropertyOptional({
    type: CommissionRate,
    nullable: true,
    description: 'The creators’ default in force: what a creator’s sale takes with no override.',
  })
  creatorDefault!: CommissionRate | null;

  @ApiProperty({ type: [CommissionRate], description: 'Every rule, latest start first.' })
  rates!: CommissionRate[];

  @ApiPropertyOptional({ type: CommissionProposal, nullable: true, description: 'The newest pending proposal.' })
  pending!: CommissionProposal | null;

  @ApiProperty({ type: [CommissionProposal], description: 'The latest proposals, newest first.' })
  proposals!: CommissionProposal[];
}

/** One of the creator's courses and the commission a sale of it takes now (S4-PAY-02). */
export class CreatorCourseCommission {
  @ApiProperty({ format: 'uuid', description: 'The catalogue entry.' })
  entryId!: string;

  @ApiProperty({ format: 'uuid', description: 'The creator’s own course.' })
  courseId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ description: 'The commission, in basis points of the price before GST.' })
  rateBp!: number;

  @ApiProperty({ description: 'GST on the commission, in basis points.' })
  gstRateBp!: number;

  @ApiProperty({ enum: COMMISSION_SCOPES, description: 'Which rule set it: this course, you, its category or the default.' })
  scope!: CommissionScope;

  @ApiPropertyOptional({ nullable: true, description: 'A promotion’s name, when one sets it.' })
  promoLabel!: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time', description: 'When that rule ends, if it does.' })
  until!: string | null;
}

export class CreatorCommission {
  @ApiPropertyOptional({
    nullable: true,
    description: 'The creators’ default rate now, in basis points. Null if none is in force.',
  })
  defaultRateBp!: number | null;

  @ApiProperty({ type: [CreatorCourseCommission], description: 'Each course in the catalogue, newest first.' })
  courses!: CreatorCourseCommission[];
}
