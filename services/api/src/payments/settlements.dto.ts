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
      'Whether the aggregator has finished KYC and will actually pay out. Separate ' +
      'from holding an id, because the gap between the two is days and is exactly ' +
      'when a school starts collecting.',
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
    description: 'Whether money will actually reach the school today.',
  })
  payingOut!: boolean;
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
  @ApiProperty({ example: 3, description: 'Payouts the aggregator reported in the window.' })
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
      'Recon lines naming a payment this database does not have. Not an error on its ' +
      'own - a refund or an adjustment is not a payment - but a payment among them is ' +
      'money the aggregator paid out that we never recorded collecting.',
  })
  unmatched!: number;

  @ApiProperty({
    type: [String],
    description: 'Payouts whose total does not agree with the payments matched into them.',
  })
  needsAttention!: string[];
}
