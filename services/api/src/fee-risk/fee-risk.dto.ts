import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class RunFeeRisk {
  @ApiPropertyOptional({ format: 'uuid', description: 'One campus. Omitted means every bill the caller reaches.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class FeeRiskRun {
  @ApiProperty({ example: 12, description: 'Overdue bills in reach that the model was asked about.' })
  asked!: number;

  @ApiProperty({ example: 10, description: 'New proposals filed.' })
  proposed!: number;

  @ApiProperty({ example: 2, description: 'Bills already proposed about today; the proposal on file was kept.' })
  replayed!: number;

  @ApiProperty({
    example: 50,
    description: 'At most this many bills are asked about per run, most overdue first. Run again for the rest.',
  })
  limit!: number;
}

export class FeeRiskReason {
  @ApiProperty({ example: 'days_overdue', description: 'What the model read.' })
  signal!: string;

  @ApiProperty({ example: 'This bill is 30 day(s) past its due date.' })
  detail!: string;

  @ApiProperty({ example: 11.7, nullable: true, type: Number, description: 'Points it added to the score.' })
  weight!: number | null;
}

export class FeeNudgeRecipient {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ example: 'Meera Menon', nullable: true, type: String })
  name!: string | null;

  @ApiProperty({
    enum: ['push', 'whatsapp', 'sms'],
    nullable: true,
    type: String,
    description: 'Null when this guardian allows no channel the reminder could use.',
  })
  channel!: string | null;

  @ApiProperty({ example: '3 of 4 earlier whatsapp reminder(s) were followed by a payment.' })
  why!: string;
}

export class FeeRiskItem {
  @ApiProperty({ format: 'uuid', description: 'The nudge proposal: confirm or reject it at /v1/ai/proposals/{id}.' })
  proposalId!: string;

  @ApiProperty({ format: 'uuid' })
  invoiceId!: string;

  @ApiProperty({ example: 'INV/2026-27/000123' })
  invoiceNumber!: string;

  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ example: 'Asha Menon' })
  studentName!: string;

  @ApiProperty({ example: '2026-09-28', format: 'date' })
  dueOn!: string;

  @ApiProperty({ example: 41, description: 'Out of 100, the sum of the reasons’ points.' })
  score!: number;

  @ApiProperty({ enum: ['low', 'medium', 'high'] })
  band!: string;

  @ApiProperty({ example: 0.9, nullable: true, type: Number, description: 'Lower with less history to go on.' })
  confidence!: number | null;

  @ApiProperty({ type: [FeeRiskReason] })
  reasons!: FeeRiskReason[];

  @ApiProperty({ type: [FeeNudgeRecipient] })
  recipients!: FeeNudgeRecipient[];

  @ApiProperty({ format: 'date-time', nullable: true, type: String, description: 'Not before this; quiet hours still apply.' })
  sendAfter!: string | null;

  @ApiProperty({ example: 'baseline/fee-default-1' })
  model!: string;

  @ApiProperty({ format: 'date-time' })
  proposedAt!: string;

  @ApiProperty({ format: 'date-time', description: 'After this it can only be rejected.' })
  expiresAt!: string;
}

export class FeeRiskList {
  @ApiProperty({ type: [FeeRiskItem], description: 'Open nudges, highest score first.' })
  items!: FeeRiskItem[];
}
