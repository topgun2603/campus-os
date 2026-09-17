import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

/**
 * The finance screen's three questions.
 *
 * "What came in", "what is still owed", and "what has actually reached the
 * school's bank". They are three endpoints rather than one because they are
 * asked at different moments by different people: a head asks the first
 * every morning, an accounts clerk works from the second all day, and the
 * third is a reconciliation somebody does once a week against a statement.
 */

export class FinanceQuery {
  @ApiPropertyOptional({
    description: 'One campus. Omitted means every campus this person acts in.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    example: '2026-27',
    description: 'The academic year the invoices belong to. Defaults to the current one.',
  })
  @IsOptional()
  academicYear?: string;
}

export class Money {
  @ApiProperty({
    example: 1284500,
    description:
      'Paise, as an integer. Never a rupee float: the API and the database agree on the ' +
      'unit so that no consumer has to divide by a hundred and guess at rounding.',
  })
  paise!: number;

  @ApiProperty({ example: '₹12,845', description: 'The same amount, formatted for a screen.' })
  display!: string;
}

export class CollectionSummary {
  @ApiProperty({ type: Money })
  billed!: Money;

  @ApiProperty({ type: Money })
  collected!: Money;

  @ApiProperty({ type: Money })
  outstanding!: Money;

  @ApiProperty({
    example: 72.4,
    description:
      'Collected as a percentage of billed, to one decimal. Zero when nothing is billed - ' +
      'not null and not 100, because a school that has invoiced nothing has collected ' +
      'nothing and the donut has to draw something honest.',
  })
  collectedPercent!: number;

  @ApiProperty({
    example: 148,
    description: 'Invoices counted in these totals. Void ones are not among them.',
  })
  invoices!: number;

  @ApiProperty({
    example: '2026-27',
  })
  academicYear!: string;
}

export class OutstandingRow {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ example: 'Aarav Sharma' })
  studentName!: string;

  @ApiPropertyOptional({ example: '9-A', nullable: true })
  className!: string | null;

  @ApiProperty({ type: Money })
  outstanding!: Money;

  @ApiProperty({
    example: 34,
    description:
      'Days past the oldest unpaid due date. Zero means nothing is overdue yet, which is ' +
      'different from owing nothing - those rows are not returned at all.',
  })
  overdueDays!: number;

  @ApiProperty({ example: 2, description: 'How many invoices are unpaid or part paid.' })
  invoices!: number;
}

export class OutstandingPage {
  @ApiProperty({ type: [OutstandingRow] })
  items!: OutstandingRow[];

  @ApiProperty({ example: 1, minimum: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  pageSize!: number;

  @ApiProperty({
    example: 96,
    description: 'Every student who owes something, not only those on this page.',
  })
  total!: number;

  @ApiProperty({ type: Money, description: 'What the whole result owes, not this page.' })
  totalOutstanding!: Money;
}

export class OutstandingQuery extends FinanceQuery {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @ApiPropertyOptional({
    enum: ['amount', 'overdue', 'name'],
    default: 'amount',
    description:
      'Biggest debt first by default, because that is the call an accounts clerk makes ' +
      'next. Sorting is the server’s: ordering one page of twenty out of ninety-six ' +
      'would look like a sort and not be one.',
  })
  @IsOptional()
  @IsIn(['amount', 'overdue', 'name'])
  sort?: 'amount' | 'overdue' | 'name';
}

export class SettlementRow {
  @ApiProperty({
    example: 'settled',
    enum: ['held', 'settling', 'settled', 'failed'],
    description: 'Where the money is, in the escrow sense. Not whether the parent has paid.',
  })
  escrowState!: string;

  @ApiProperty({ type: Money })
  amount!: Money;

  @ApiProperty({ example: 37 })
  payments!: number;

  @ApiPropertyOptional({
    example: '2026-04-18',
    nullable: true,
    description: 'The most recent settlement date in this group, if any of them have one.',
  })
  latestSettledOn!: string | null;
}

export class SettlementSummary {
  @ApiProperty({ type: [SettlementRow] })
  byState!: SettlementRow[];

  @ApiProperty({
    type: Money,
    description:
      'Collected from parents but not yet in the school’s account. The number a ' +
      'bursar reconciles against a bank statement.',
  })
  inEscrow!: Money;

  @ApiProperty({ type: Money })
  settled!: Money;

  @ApiProperty({
    example: 'Razorpay Route',
    nullable: true,
    description:
      'Which aggregator these payments went through, when they all went through one. ' +
      'Null when there are none yet, or when more than one provider appears - DEC-02 is ' +
      'still open and nothing here assumes its answer.',
  })
  provider!: string | null;
}
