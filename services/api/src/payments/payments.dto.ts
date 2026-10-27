import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import { Transform } from 'class-transformer';

/**
 * Collecting a fee through the aggregator.
 *
 * `ADR-0007`: Razorpay Route, so that money never rests with the
 * platform. This item is the first half of it - an order, a webhook and
 * a reconciliation - and says nothing about how a payment splits, which
 * is `S2-PAY-03` and waits on `DEC-08`.
 */

export class StartPayment {
  @ApiProperty({ format: 'uuid', description: 'The invoice being paid.' })
  @IsUUID()
  invoiceId!: string;

  @ApiPropertyOptional({
    example: 250000,
    description:
      'Part payment, in paise. Omitted pays what is outstanding. A school that ' +
      'takes fees in instalments already has one invoice per instalment, so this is ' +
      'for the family paying half of one now and half next week.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  amountPaise?: number;
}

/**
 * What a family pays on one bill (S2-PAY-12, owner answer D32).
 *
 * Any amount from one rupee up to what is left to pay - what the bill owes
 * less any checkout still open on it. Omitted pays all of that. The bill is
 * named by the path, never here, so a body cannot point the payment at a
 * different invoice.
 */
export class PayInvoice {
  @ApiPropertyOptional({
    example: 250000,
    minimum: 100,
    description:
      'Paise: one rupee (100) or more, up to what is left to pay on the bill. Omitted ' +
      'pays all of it. More than is left is refused, never quietly reduced.',
  })
  @IsOptional()
  @IsInt()
  @Min(100, { message: 'A payment is at least one rupee (100 paise).' })
  amountPaise?: number;
}

/**
 * What the browser needs to open the checkout, and nothing more.
 *
 * The key id is publishable and is meant to reach a browser; the secret
 * never leaves the server and is not on this object. Saying so here
 * because the two are adjacent in every Razorpay dashboard and sending
 * the wrong one is a single character.
 */
export class PaymentOrder {
  @ApiProperty({ format: 'uuid', description: 'Our payment row, already created as pending.' })
  paymentId!: string;

  @ApiProperty({ example: 'order_Nq8xYz1234abcd' })
  orderId!: string;

  @ApiProperty({ example: 250000, description: 'Paise, as the order was created for.' })
  amountPaise!: number;

  @ApiProperty({ example: 'INR' })
  currency!: string;

  @ApiProperty({
    example: 'rzp_test_1234567890',
    description: 'The publishable key. Never the secret.',
  })
  keyId!: string;
}

export class PaymentRecord {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'The bill this pays. Null where the payment belongs to a mandate instead - the ' +
      'rupee charged to register one, or a debit taken without an invoice behind it.',
  })
  invoiceId!: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'The standing authorisation it was taken under, where it was automatic.',
  })
  mandateId!: string | null;

  @ApiProperty({ example: 250000 })
  amountPaise!: number;

  @ApiProperty({ example: '₹2,500' })
  amount!: string;

  @ApiProperty({ enum: ['pending', 'succeeded', 'failed', 'refunded'] })
  status!: string;

  @ApiProperty({ enum: ['held', 'settled', 'refunded'] })
  escrowState!: string;

  @ApiProperty({ example: 'upi' })
  method!: string;

  @ApiPropertyOptional({ nullable: true, example: 'razorpay' })
  provider!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'order_Nq8xYz1234abcd',
    description:
      'The aggregator’s order id, not its payment id. One order is one row here; a ' +
      'family may make several attempts against it and each of those has an id of ' +
      'its own, so the order is the reference that stays one-to-one.',
  })
  providerRef!: string | null;

  @ApiPropertyOptional({ nullable: true })
  paidAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  settledAt!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    enum: ['processed', 'failed', 'reversed', 'not_reversed'],
    description:
      'What became of the transfer to the school’s linked account, as the aggregator last ' +
      'said: processed; failed (the money has not reached the school); reversed (refunded, ' +
      'and taken back from the school); not_reversed (refunded, and the school kept it). ' +
      'Null until the aggregator has said.',
  })
  transferStatus!: string | null;
}

export class ReconcileQuery {
  @ApiPropertyOptional({
    default: 30,
    description:
      'How many minutes a payment must have been pending before it is worth asking ' +
      'about. A parent still on the checkout page is not a discrepancy.',
  })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  olderThanMinutes?: number;
}

export class ReconcileResult {
  @ApiProperty({ example: 12, description: 'Pending payments old enough to ask about.' })
  checked!: number;

  @ApiProperty({
    example: 2,
    description: 'Payments the aggregator had captured and we had not recorded.',
  })
  settled!: number;

  @ApiProperty({ example: 1, description: 'Payments the aggregator reports as failed.' })
  failed!: number;

  @ApiProperty({
    example: 0,
    description:
      'Payments where the amount captured is not the amount we asked for. Left ' +
      'untouched and reported: a mismatch is a question for a person, not something ' +
      'to resolve by overwriting one number with the other.',
  })
  mismatched!: number;

  @ApiProperty({
    example: 3,
    description: 'Still pending there too, which is the ordinary answer.',
  })
  stillPending!: number;

  @ApiProperty({
    type: [String],
    description: 'The ids of the mismatched payments, so somebody can go and look.',
  })
  needsAttention!: string[];
}
