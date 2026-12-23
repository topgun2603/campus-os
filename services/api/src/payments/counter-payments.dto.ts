import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

/** How money handed to the office arrived. Online methods go through the aggregator instead. */
export const COUNTER_METHODS = ['cash', 'cheque', 'bank_transfer'] as const;
export type CounterMethod = (typeof COUNTER_METHODS)[number];

/**
 * A payment the office took at the counter (S3-API-60).
 *
 * The receipt number is not sent: the campus's series gives it (S4-API-136).
 */
export class RecordCounterPayment {
  @ApiProperty({
    example: 1548000,
    minimum: 100,
    description: 'Paise: one rupee (100) or more, up to what is left to pay on the bill.',
  })
  @IsInt()
  @Min(100, { message: 'A payment is at least one rupee (100 paise).' })
  amountPaise!: number;

  @ApiProperty({ enum: COUNTER_METHODS, example: 'cash' })
  @IsIn(COUNTER_METHODS, { message: 'Say how it was paid: cash, cheque or bank transfer.' })
  method!: CounterMethod;

  @ApiPropertyOptional({
    example: '2026-07-15',
    description:
      'The day the money was handed over, in India. Omitted is today. Not in the future, ' +
      'and not more than a year ago.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'The date is written YYYY-MM-DD.' })
  paidOn?: string;

  @ApiPropertyOptional({ example: '004512', description: 'For a cheque or demand draft: its six-digit number.' })
  @ValidateIf((o: RecordCounterPayment) => o.method === 'cheque')
  @Matches(/^\d{6}$/, { message: 'A cheque number is the six digits printed at its foot.' })
  chequeNo?: string;

  @ApiPropertyOptional({ example: 'State Bank of India, Ooty', description: 'For a cheque: the bank it is drawn on.' })
  @ValidateIf((o: RecordCounterPayment) => o.method === 'cheque')
  @IsString()
  @Matches(/\S/, { message: 'Say which bank the cheque is drawn on.' })
  @MaxLength(80)
  bank?: string;

  @ApiPropertyOptional({
    example: 'SBIN226123456789',
    description: 'For a bank transfer: the UTR or transaction reference the family was given.',
  })
  @ValidateIf((o: RecordCounterPayment) => o.method === 'bank_transfer')
  @Matches(/^[A-Za-z0-9]{6,30}$/, { message: 'A transfer reference (UTR) is 6 to 30 letters and digits.' })
  reference?: string;

  @ApiPropertyOptional({ example: 'Paid by the grandfather', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  @ApiProperty({
    format: 'uuid',
    description:
      'Made by the screen once per payment it records. Sending the same key again - a ' +
      'double click, a retry after the connection dropped - answers with the payment ' +
      'already recorded rather than taking the money twice.',
  })
  @IsUUID('all', { message: 'The idempotency key is a UUID.' })
  idempotencyKey!: string;
}

export class CounterPaymentBill {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'KRO/2324/02575' })
  number!: string;

  @ApiProperty({ example: 'part_paid' })
  status!: string;

  @ApiProperty({ example: 778000, description: 'Paise still owed after this payment.' })
  outstandingPaise!: number;
}

export class CounterPayment {
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty({ example: 'RCT-OOTY/2627/00001' })
  receiptNo!: string;

  @ApiProperty({ example: 770000 })
  amountPaise!: number;

  @ApiProperty({ enum: COUNTER_METHODS })
  method!: CounterMethod;

  @ApiProperty({ example: '2026-07-15' })
  paidOn!: string;

  @ApiProperty({ type: CounterPaymentBill })
  invoice!: CounterPaymentBill;

  @ApiProperty({ description: 'True when this key had already recorded the payment and nothing new was taken.' })
  replayed!: boolean;
}

/** A cheque the bank returned unpaid (S4-API-140). */
export class BounceCheque {
  @ApiProperty({ example: 'Insufficient funds', maxLength: 200, description: 'What the bank wrote on the return memo.' })
  @IsString()
  @Matches(/\S/, { message: 'Say why the bank returned the cheque.' })
  @MaxLength(200)
  reason!: string;

  @ApiPropertyOptional({
    example: '2026-07-20',
    description: 'The day the bank returned it, in India. Omitted is today. Not before the cheque was received, not in the future.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'The date is written YYYY-MM-DD.' })
  returnedOn?: string;
}

export class BouncedCheque {
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty({ example: 'RCT-OOTY/2627/00001', description: 'Kept: the receipt stays in the register, marked returned.' })
  receiptNo!: string;

  @ApiProperty({ example: '2026-07-20' })
  returnedOn!: string;

  @ApiProperty({ type: CounterPaymentBill, description: 'The bill, owing the cheque\u2019s amount again.' })
  invoice!: CounterPaymentBill;
}
