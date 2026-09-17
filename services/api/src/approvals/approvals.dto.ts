import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** The ten modules of the permission matrix, which is also the CHECK on the table. */
export const APPROVAL_MODULES = [
  'student_records',
  'attendance',
  'exams_grading',
  'fee_structure',
  'invoicing_payments',
  'staff_hr_payroll',
  'ai_student_insights',
  'smart_lms',
  'transport',
  'roles_audit',
] as const;

/**
 * Trimmed before it is measured.
 *
 * A reason of three spaces satisfies MinLength(1) and explains nothing, and
 * it is what a form sends when somebody tabs through the box. The transform
 * runs before validation, so the stored value is the checked value.
 */
const trimmed = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class RaiseApproval {
  @ApiProperty({
    example: 'invoice_concession',
    description:
      'What kind of thing is being approved. Free text, the way audit_event names ' +
      'things: a fee concession, a payroll run and an AI proposal are all approvable ' +
      'and none of them should need a schema change here.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  entityType!: string;

  @ApiProperty({ format: 'uuid', description: 'The row being approved.' })
  @IsUUID()
  entityId!: string;

  @ApiProperty({
    enum: APPROVAL_MODULES,
    description:
      'The module whose A level decides this. It is the permission, not a label: ' +
      'a request against invoicing_payments is decidable by whoever holds A there ' +
      'and by nobody else.',
  })
  @IsIn(APPROVAL_MODULES as readonly string[])
  module!: string;

  @ApiProperty({ example: 'Waive one term of tuition for Aarav Sharma' })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  summary!: string;

  @ApiPropertyOptional({ example: 'Father lost his job in June; the family has asked twice.' })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(2000)
  reason?: string;

  @ApiPropertyOptional({
    example: 2500000,
    description:
      'In paise, where money turns on it. Omitted rather than zero when none does - ' +
      'a role change is not a nil-value payment.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  amountPaise?: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The decided request this one revisits, when a school changes its mind.',
  })
  @IsOptional()
  @IsUUID()
  supersedesId?: string;
}

export class ApprovalDecision {
  @ApiProperty({ enum: ['approved', 'rejected'] })
  @IsIn(['approved', 'rejected'])
  status!: 'approved' | 'rejected';

  @ApiProperty({
    example: 'Approved at the fee committee on 12 September; minuted.',
    description:
      'Required, and not decoration. A decision cannot be taken twice, so this is ' +
      'the only record of why it went the way it did - and it is the question an ' +
      'auditor actually asks.',
  })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  reason!: string;
}

export class WithdrawApproval {
  @ApiProperty({ example: 'The family paid in full before the committee met.' })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  reason!: string;
}

export class ApprovalRequest {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'invoice_concession' })
  entityType!: string;

  @ApiProperty({ format: 'uuid' })
  entityId!: string;

  @ApiProperty({ enum: APPROVAL_MODULES })
  module!: string;

  @ApiProperty({ example: 'Waive one term of tuition for Aarav Sharma' })
  summary!: string;

  @ApiPropertyOptional({ nullable: true })
  reason!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 2500000 })
  amountPaise!: number | null;

  @ApiPropertyOptional({ nullable: true, example: '₹25,000' })
  amount!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  branchId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Priya Nair' })
  requestedByLabel!: string | null;

  @ApiProperty({ example: '2026-09-12T09:41:00.000Z' })
  requestedAt!: string;

  @ApiProperty({ enum: ['pending', 'approved', 'rejected', 'withdrawn'] })
  status!: string;

  @ApiPropertyOptional({ nullable: true, example: 'Meena Iyer' })
  decidedByLabel!: string | null;

  @ApiPropertyOptional({ nullable: true })
  decidedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  decisionNote!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  supersedesId!: string | null;

  @ApiProperty({
    example: true,
    description:
      'Whether this caller holds A on the module and could decide it. The queue ' +
      'shows things they may only watch as well as things they may act on, and a ' +
      'button that 403s is worse than a button that is not there.',
  })
  canDecide!: boolean;
}

const asBool = ({ value }: { value: unknown }): unknown =>
  value === 'true' || value === true ? true : value === 'false' || value === false ? false : value;

export class ApprovalQuery {
  @ApiPropertyOptional({ enum: ['pending', 'approved', 'rejected', 'withdrawn'] })
  @IsOptional()
  @IsIn(['pending', 'approved', 'rejected', 'withdrawn'])
  status?: string;

  @ApiPropertyOptional({ enum: APPROVAL_MODULES })
  @IsOptional()
  @IsIn(APPROVAL_MODULES as readonly string[])
  module?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    description:
      'Only what this caller can actually decide: pending, and in a module they hold ' +
      'A on. This is the dashboard question, and it is not the same as the queue.',
  })
  @IsOptional()
  @Transform(asBool)
  @IsBoolean()
  waitingOnMe?: boolean;
}
