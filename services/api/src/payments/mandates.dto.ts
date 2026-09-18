import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/**
 * UPI AutoPay: a guardian authorises once and the fee arrives on time
 * for the rest of the year.
 *
 * Two of NPCI's rules shape this API rather than sit behind it. A debit
 * above the authorised cap is refused by the payer's bank, and a debit
 * must be preceded by a notice to the payer - so notifying and charging
 * are two calls, not one, and that is deliberate rather than clumsy.
 */
export const FREQUENCIES = [
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'half_yearly',
  'yearly',
  'as_presented',
] as const;

export class RegisterMandate {
  @ApiProperty({ format: 'uuid', description: 'The child whose fees it will pay.' })
  @IsUUID()
  studentId!: string;

  @ApiProperty({ example: 'Meera Sharma', description: 'The guardian authorising it.' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  payerName!: string;

  @ApiProperty({
    example: '+919876543210',
    description: 'E.164. The bank knows them by it and the pre-debit notice goes to it.',
  })
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'A number must be in +91… form.' })
  payerPhone!: string;

  @ApiProperty({
    example: 5000000,
    description:
      'The ceiling, in paise - not the fee. The bank enforces it, so it is set high ' +
      'enough to cover a term’s worst case and each debit is for whatever is actually ' +
      'due. A school that raises its fees past this has to register a new mandate.',
  })
  @IsInt()
  @Min(1)
  maxAmountPaise!: number;

  @ApiPropertyOptional({
    enum: FREQUENCIES,
    default: 'monthly',
    description:
      '`as_presented` is NPCI’s own term for a mandate with no fixed period, which is ' +
      'what a school with three uneven terms actually has.',
  })
  @IsOptional()
  @IsIn(FREQUENCIES as readonly string[])
  frequency?: string;

  @ApiPropertyOptional({
    example: '2027-03-31',
    description: 'When the authorisation lapses. Omitted runs until it is revoked.',
  })
  @IsOptional()
  @IsISO8601()
  endsOn?: string;
}

/** What the parent's app needs to approve the mandate. */
export class MandateRegistration {
  @ApiProperty({ format: 'uuid', description: 'Our mandate row, already created as pending.' })
  mandateId!: string;

  @ApiProperty({ example: 'order_Nq8xYz1234abcd' })
  orderId!: string;

  @ApiProperty({ example: 'cust_Nq8xYz1234abcd' })
  customerId!: string;

  @ApiProperty({
    example: 100,
    description:
      'The registration amount in paise, which is not the fee. A rupee is charged and ' +
      'refunded to prove the account works; the mandate is the point.',
  })
  amountPaise!: number;

  @ApiProperty({ example: 'rzp_test_1234567890', description: 'The publishable key.' })
  keyId!: string;
}

export class Mandate {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiPropertyOptional({ nullable: true, example: 'Meera Sharma' })
  payerLabel!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '+919876543210' })
  payerPhone!: string | null;

  @ApiProperty({ example: 5000000 })
  maxAmountPaise!: number;

  @ApiProperty({ example: '₹50,000' })
  maxAmount!: string;

  @ApiProperty({ enum: FREQUENCIES })
  frequency!: string;

  @ApiProperty({ example: '2026-04-01' })
  startsOn!: string;

  @ApiPropertyOptional({ nullable: true, example: '2027-03-31' })
  endsOn!: string | null;

  @ApiProperty({ enum: ['pending', 'active', 'paused', 'revoked', 'expired', 'failed'] })
  status!: string;

  @ApiPropertyOptional({ nullable: true })
  endedReason!: string | null;

  @ApiProperty({
    example: true,
    description: 'Whether it can actually be charged: active, in date, and holding a token.',
  })
  usable!: boolean;
}

export class RevokeMandate {
  @ApiProperty({ example: 'The family has left the school.' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class ScheduleDebit {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  mandateId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'The invoice being collected.' })
  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @ApiProperty({ example: 250000, description: 'Paise. Must be within the mandate’s cap.' })
  @IsInt()
  @Min(1)
  amountPaise!: number;

  @ApiProperty({
    example: '2026-04-10',
    description: 'The day the money is meant to move. The notice goes before this.',
  })
  @IsISO8601()
  dueOn!: string;

  @ApiProperty({
    example: 'autopay:2026-04:student-1',
    description: 'Names this intended debit, so a collection run that repeats takes nothing twice.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  idempotencyKey!: string;
}

export class Debit {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  mandateId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  invoiceId!: string | null;

  @ApiProperty({ example: 250000 })
  amountPaise!: number;

  @ApiProperty({ example: '₹2,500' })
  amount!: string;

  @ApiProperty({ example: '2026-04-10' })
  dueOn!: string;

  @ApiProperty({ enum: ['scheduled', 'notified', 'charged', 'failed', 'cancelled'] })
  status!: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'When the payer was told. A debit cannot be charged before this is set.',
  })
  notifiedAt!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  paymentId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  failure!: string | null;
}

export class DebitQuery {
  @ApiPropertyOptional({ enum: ['scheduled', 'notified', 'charged', 'failed', 'cancelled'] })
  @IsOptional()
  @IsIn(['scheduled', 'notified', 'charged', 'failed', 'cancelled'])
  status?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  mandateId?: string;

  @ApiPropertyOptional({
    description: 'Only debits due on or before this date. The collection run’s question.',
  })
  @IsOptional()
  @IsISO8601()
  dueBy?: string;
}

export class NoticeResult {
  @ApiProperty({ example: 4, description: 'Debits a notice was sent for.' })
  notified!: number;

  @ApiProperty({
    example: 1,
    description: 'Debits whose notice could not be sent, so they were not advanced.',
  })
  failed!: number;

  @ApiProperty({ type: [String] })
  needsAttention!: string[];
}

export class ChargeQuery {
  @ApiPropertyOptional({
    default: 24,
    description:
      'How long a notice must have been out before the debit may be taken. The default ' +
      'is the twenty-four hours NPCI requires; it is a parameter so a deployment can ' +
      'be stricter, never so it can be quicker.',
  })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(24)
  noticeHours?: number;
}

export class ChargeResult {
  @ApiProperty({ example: 3 })
  charged!: number;

  @ApiProperty({ example: 1 })
  failed!: number;

  @ApiProperty({
    example: 2,
    description: 'Notified, but not long enough ago to charge yet.',
  })
  waiting!: number;

  @ApiProperty({ type: [String] })
  needsAttention!: string[];
}
