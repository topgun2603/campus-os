import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

/**
 * Settlement: the money leaving the aggregator and reaching the school.
 *
 * `ADR-0009` answered `DEC-08` with one leg, so there is no split to
 * describe here - every rupee a parent pays settles to the school's own
 * linked account. What is left is the two halves of "did it arrive":
 * where it was sent, and what actually landed.
 */

export class SetPayoutAccount {
  @ApiProperty({
    example: 'acc_Nq8xYz1234abcd',
    description:
      'The aggregator’s id for this school’s linked account. Obtained by onboarding ' +
      'the school with the aggregator, which is paperwork and KYC rather than ' +
      'something this API can do - the same shape as registering a DLT sender.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  providerAccountRef!: string;

  @ApiPropertyOptional({
    example: 'Greenwood Public School - HDFC ****4471',
    description:
      'What the bursar will recognise. Deliberately a label and not the account ' +
      'number: the aggregator holds the bank details, and this platform has no ' +
      'business keeping a second copy.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  accountLabel?: string;

  @ApiPropertyOptional({
    enum: ['pending', 'active', 'suspended'],
    default: 'pending',
    description:
      'Whether the account collects. Only an active account does: every order carries ' +
      'a transfer to it, and a school whose account is pending or suspended can raise ' +
      'invoices but cannot open a payment. Active is accepted only where Razorpay says ' +
      'this linked account is activated - it is asked at the time, and its earlier word ' +
      'stands when it cannot be - and is otherwise refused (409, or 503 when Razorpay ' +
      'cannot be asked and has never said so). Pending and suspended are always accepted.',
  })
  @IsOptional()
  @IsIn(['pending', 'active', 'suspended'])
  status?: string;
}

export class PayoutAccount {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'razorpay' })
  provider!: string;

  @ApiProperty({ example: 'acc_Nq8xYz1234abcd' })
  providerAccountRef!: string;

  @ApiPropertyOptional({ nullable: true })
  accountLabel!: string | null;

  @ApiProperty({ enum: ['pending', 'active', 'suspended'] })
  status!: string;

  @ApiProperty({
    example: true,
    description:
      'Whether money will actually reach the school today - and so whether it can ' +
      'open a payment at all.',
  })
  payingOut!: boolean;

  @ApiPropertyOptional({
    nullable: true,
    example: 'activated',
    description:
      'What Razorpay last said about this linked account - activated, under_review, ' +
      'needs_clarification, suspended, rejected - from its account webhook or from ' +
      'asking it. Null until it has said anything. The account is active only while ' +
      'this is activated; anything else drops an active account to pending.',
  })
  aggregatorStatus!: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  aggregatorStatusAt!: string | null;
}

/**
 * A change of payout account waiting on a second person (S2-PAY-13).
 *
 * Nothing here is in force. The account in `PayoutAccount` is the one every
 * order names until a different member of staff approves this.
 */
export class PayoutAccountProposal {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'razorpay' })
  provider!: string;

  @ApiProperty({ example: 'acc_Nq8xYz1234abcd', description: 'The linked account it would become.' })
  providerAccountRef!: string;

  @ApiPropertyOptional({ nullable: true })
  accountLabel!: string | null;

  @ApiProperty({
    enum: ['pending', 'active', 'suspended'],
    description: 'The status the account takes when this is approved.',
  })
  accountStatus!: string;

  @ApiPropertyOptional({
    nullable: true,
    example: 'acc_Old1234abcd',
    description: 'The account in force when it was proposed, and still in force until approval.',
  })
  currentAccountRef!: string | null;

  @ApiProperty({
    enum: ['pending', 'approved', 'withdrawn', 'replaced', 'expired'],
    description:
      'Pending until a second person approves it, somebody withdraws it, a newer proposal ' +
      'replaces it, or seven days pass.',
  })
  state!: string;

  @ApiPropertyOptional({ nullable: true })
  proposedBy!: string | null;

  @ApiProperty({ format: 'date-time' })
  proposedAt!: string;

  @ApiProperty({ format: 'date-time', description: 'Seven days after it was proposed.' })
  expiresAt!: string;

  @ApiProperty({
    description:
      'Whether the caller may approve it: pending, in time, and proposed by somebody else. ' +
      'The proposer cannot approve their own change.',
  })
  canApprove!: boolean;

  @ApiPropertyOptional({ nullable: true })
  decidedBy!: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  decidedAt!: string | null;
}

export class Settlement {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'setl_Nq8xYz1234abcd', description: 'The id to quote at the aggregator.' })
  providerRef!: string;

  @ApiProperty({ example: 500000, description: 'What the payments in this batch came to.' })
  grossPaise!: number;

  @ApiProperty({ example: 10000, description: 'What the aggregator kept.' })
  feePaise!: number;

  @ApiProperty({ example: 1800, description: 'Tax on that fee.' })
  taxPaise!: number;

  @ApiProperty({ example: 488200, description: 'What reached the bank.' })
  netPaise!: number;

  @ApiProperty({ example: '₹4,882' })
  net!: string;

  @ApiProperty({ example: '2026-04-12' })
  settledOn!: string;

  @ApiProperty({ enum: ['processed', 'reversed', 'failed'] })
  status!: string;

  @ApiProperty({
    example: 37,
    description: 'How many payments this database has matched to this payout.',
  })
  payments!: number;

  @ApiProperty({
    example: 500000,
    description:
      'What those matched payments come to here. Where this and `grossPaise` differ, ' +
      'the two records disagree - which is reported rather than resolved, because ' +
      'resolving it by overwriting one number with the other is how a ledger stops ' +
      'being evidence.',
  })
  matchedPaise!: number;

  @ApiProperty({
    example: true,
    description: 'Whether the two agree. False is a question for a person.',
  })
  reconciled!: boolean;
}

export class ImportQuery {
  @ApiPropertyOptional({
    default: 7,
    description:
      'How many days back to ask about. Settlement cycles are measured in days, and ' +
      'a window long enough to cover a weekend and a bank holiday is the useful ' +
      'default.',
  })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

export class ImportResult {
  @ApiProperty({
    example: 3,
    description:
      'Settlements from this school’s linked account that the transfers in the window ' +
      'went out in. Never the platform’s own payouts.',
  })
  fetched!: number;

  @ApiProperty({ example: 2, description: 'Payouts recorded here for the first time.' })
  recorded!: number;

  @ApiProperty({
    example: 74,
    description: 'Payments matched into a payout and moved from held to settled.',
  })
  matched!: number;

  @ApiProperty({
    example: 1,
    description:
      'Settled transfers that could not be placed against a payment here: one naming a ' +
      'payment this database does not have, for a different amount, or to an account ' +
      'the payment’s order did not name. Each is money the two records disagree about.',
  })
  unmatched!: number;

  @ApiProperty({
    type: [String],
    description: 'Payouts whose total does not agree with the payments matched into them.',
  })
  needsAttention!: string[];

  @ApiProperty({
    type: [String],
    description:
      'Payments of this school whose transfer went to an account their order did not ' +
      'name. Should always be empty; anything here is money in the wrong place.',
  })
  misdirected!: string[];

  @ApiProperty({
    type: [String],
    description:
      'Payments of this school whose transfer to its linked account failed, so the money ' +
      'has not reached the school. Reported every day until the aggregator says it went ' +
      'through.',
  })
  transferFailed!: string[];

  @ApiProperty({
    type: [String],
    description:
      'Payments refunded - at the aggregator’s dashboard, usually - without the transfer to ' +
      'the school being taken back: the family was repaid with money that was not the ' +
      'school’s, and the school still holds the fee.',
  })
  refundLeftTransfer!: string[];
}
