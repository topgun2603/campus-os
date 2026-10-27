import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';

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

/**
 * One child's bills and receipts (S2-API-21).
 *
 * Asked about one child at a time, because the question a family asks is
 * "what does Asha owe", and a guardian's grant reaches their own children and
 * nobody else's: the route names the child and the guard decides whether the
 * caller reaches them, the same way the exam results do.
 */
export class StudentFeesQuery {
  @ApiProperty({ format: 'uuid', description: 'The child whose bills these are.' })
  @IsUUID()
  studentId!: string;

  @ApiPropertyOptional({
    example: '2026-27',
    description: 'One academic year. Omitted means every year the child has been billed in.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/)
  academicYear?: string;
}

export class StudentInvoice {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({
    example: 'ADM-0142-Q2',
    description: 'The number the school prints and a parent quotes.',
  })
  number!: string;

  @ApiProperty({
    example: 'Tuition, second instalment',
    description:
      'What the bill is for, from its own lines in the school’s head order - the ' +
      'descriptions copied onto the invoice when it was raised, so a head renamed since ' +
      'does not rewrite it. "Instalment 2" for a bill with no lines.',
  })
  title!: string;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({ example: 2 })
  instalmentNo!: number;

  @ApiProperty({ example: '2026-09-15', format: 'date' })
  issuedOn!: string;

  @ApiProperty({ example: '2026-10-15', format: 'date' })
  dueOn!: string;

  @ApiProperty({ type: Money, description: 'What the bill comes to after concessions.' })
  net!: Money;

  @ApiProperty({
    type: Money,
    description: 'Money that arrived against it. A payment still pending is not counted.',
  })
  paid!: Money;

  @ApiProperty({
    type: Money,
    description:
      'Net less paid, never below zero, and zero on a voided bill: a voided bill is ' +
      'one the school decided should not exist, so nothing is owed on it.',
  })
  owed!: Money;

  @ApiProperty({
    enum: ['issued', 'part_paid', 'paid', 'void'],
    description:
      'Derived from the arithmetic by the database, never set by hand. A draft is not ' +
      'here: it has not been issued, so it is not yet a bill anybody owes.',
  })
  status!: string;

  @ApiProperty({
    description:
      'Whether a payment can be opened against it now: issued or part paid, with ' +
      'something owed. Overdue is the client’s to work out from the due date.',
  })
  payable!: boolean;
}

export class StudentReceipt {
  @ApiProperty({ format: 'uuid', description: 'The payment.' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  invoiceId!: string;

  @ApiProperty({ example: 'ADM-0142-Q2' })
  invoiceNumber!: string;

  @ApiProperty({ example: 'Tuition, second instalment', description: 'As on the invoice.' })
  invoiceTitle!: string;

  @ApiProperty({ type: Money })
  amount!: Money;

  @ApiProperty({
    enum: ['upi', 'card', 'netbanking', 'cash', 'cheque', 'bank_transfer'],
    example: 'upi',
  })
  method!: string;

  @ApiProperty({
    enum: ['succeeded', 'refunded'],
    description:
      'Money that arrived, or arrived and went back. A payment still pending or one ' +
      'that failed is an attempt, not a receipt, and is not listed.',
  })
  status!: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'When the money was recorded as arriving.',
    example: '2026-09-20T10:15:00.000Z',
  })
  paidAt!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'order_Nq8xYz1234abcd',
    description:
      'The aggregator’s order id, which is what a bank or the school office asks for. ' +
      'Null for cash or a cheque taken at the counter.',
  })
  reference!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'The school’s own receipt number, where it gave one.',
  })
  receiptNo!: string | null;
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

/**
 * A payment a family started and that has not finished (S2-PAY-12).
 *
 * Exactly the checkouts that hold part of a bill (payments/owed.ts): an
 * order still open on it, so what is left to pay is what is owed less these.
 * A failed attempt took nothing and is never listed; a succeeded one is a
 * receipt.
 */
export class StudentPaymentInProgress {
  @ApiProperty({ format: 'uuid', description: 'The payment.' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  invoiceId!: string;

  @ApiProperty({ example: 'ADM-0142-Q2' })
  invoiceNumber!: string;

  @ApiProperty({ example: 'Tuition, second instalment', description: 'As on the invoice.' })
  invoiceTitle!: string;

  @ApiProperty({ type: Money, description: 'What the checkout was opened for.' })
  amount!: Money;

  @ApiProperty({ example: 'upi' })
  method!: string;

  @ApiProperty({ example: '2026-10-27T10:15:00.000Z', description: 'When it was started.' })
  startedAt!: string;

  @ApiProperty({
    example: '2026-10-27T10:45:00.000Z',
    description:
      'Until when it holds its part of the bill. After this it stops counting against ' +
      'what is owed and drops off this list; if the bank does confirm it later, it ' +
      'arrives as a receipt (or is refunded where the bill was paid another way).',
  })
  holdsUntil!: string;
}
