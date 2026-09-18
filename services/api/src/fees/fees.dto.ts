import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/**
 * What a school decided to charge, which is not what it has billed.
 *
 * Behind `fee_structure` rather than `invoicing_payments`, and the
 * split is the point: an accounts clerk chases what is owed, and
 * deciding that Class 6 pays ₹48,000 a year in three instalments is a
 * different decision by a different person. `S2-WEB-01` reads the
 * first; this reads the second.
 */

export class FeeHead {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'tuition', description: 'The school’s own key, stable across years.' })
  key!: string;

  @ApiProperty({ example: 'Tuition' })
  name!: string;

  @ApiProperty({
    example: true,
    description:
      'Whether this head may be waived. A government examination fee the school only ' +
      'collects usually may not, because the school does not own that money.',
  })
  concessionable!: boolean;

  @ApiProperty({ example: 0, description: 'Reporting order. A fee slip reads in the school’s order.' })
  ordinal!: number;

  @ApiProperty({
    example: true,
    description: 'Whether any structure is charging it. A head nothing uses can be renamed freely.',
  })
  inUse!: boolean;
}

export class CreateFeeHead {
  @ApiProperty({ example: 'tuition' })
  @Matches(/^[a-z][a-z0-9_]{1,47}$/, {
    message: 'A key is lower case letters, digits and underscores: "tuition", "lab_fee".',
  })
  key!: string;

  @ApiProperty({ example: 'Tuition' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  /*
   * No `default:` on these, deliberately.
   *
   * A schema that declares a default is generated as a required
   * property in the typed client - the generator reasons that it will
   * always be present - and then a caller who omits it does not
   * compile. The default belongs to the server, and saying so in words
   * is the honest version.
   */
  @ApiPropertyOptional({ description: 'Whether it may be waived. Omitted means it may.' })
  @IsOptional()
  concessionable?: boolean;

  @ApiPropertyOptional({ description: 'Display order on a fee slip. Omitted means first.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  ordinal?: number;
}

export class FeeStructureLine {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  feeHeadId!: string;

  @ApiProperty({ example: 'tuition' })
  head!: string;

  @ApiProperty({ example: 'Tuition' })
  label!: string;

  @ApiProperty({ example: 1, description: '1-based. Which instalment this amount falls in.' })
  instalmentNo!: number;

  @ApiProperty({ example: 1600000 })
  amountPaise!: number;

  @ApiProperty({ example: '₹16,000' })
  amount!: string;

  @ApiPropertyOptional({ nullable: true, example: '2026-06-10' })
  dueOn!: string | null;
}

export class FeeStructure {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({ example: 'Class 6 - standard' })
  name!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Null makes it the campus default, which a class can then override.',
  })
  classId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Class 6' })
  className!: string | null;

  @ApiProperty({ example: 3, description: 'How many times a year it is billed.' })
  instalments!: number;

  @ApiProperty({ enum: ['draft', 'active', 'archived'] })
  status!: string;

  @ApiProperty({ example: 4800000, description: 'The year’s total across every instalment.' })
  totalPaise!: number;

  @ApiProperty({ example: '₹48,000' })
  total!: string;

  @ApiProperty({
    example: true,
    description:
      'Whether its amounts can still be changed - true only while it is a draft. ' +
      'Activating is the decision that closes it, because editing the plan under a bill ' +
      'already sent is how a family receives two different demands for one term.',
  })
  editable!: boolean;
}

export class FeeStructureDetail extends FeeStructure {
  @ApiProperty({ type: [FeeStructureLine] })
  lines!: FeeStructureLine[];
}

export class FeeStructureQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: '2026-27' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  academicYear?: string;

  @ApiPropertyOptional({ enum: ['draft', 'active', 'archived'] })
  @IsOptional()
  @IsIn(['draft', 'active', 'archived'])
  status?: string;
}

export class CreateFeeStructure {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: '2026-27' })
  @IsString()
  @MinLength(4)
  @MaxLength(20)
  academicYear!: string;

  @ApiProperty({ example: 'Class 6 - standard' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Omitted makes it the campus default for the year.',
  })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({
    description: 'Between 1 and 12; omitted means one. Indian schools bill termly far more often than monthly.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  instalments?: number;
}

export class SetLine {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  feeHeadId!: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  @Max(12)
  instalmentNo!: number;

  @ApiProperty({ example: 1600000, description: 'Paise. Zero is allowed; negative is not.' })
  @IsInt()
  @Min(0)
  amountPaise!: number;

  @ApiPropertyOptional({ example: '2026-06-10' })
  @IsOptional()
  @IsISO8601()
  dueOn?: string;
}

export class SetLines {
  @ApiProperty({ type: [SetLine] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SetLine)
  lines!: SetLine[];
}

export class FeeStructureDecision {
  @ApiProperty({
    enum: ['active', 'archived', 'draft'],
    description:
      'Activating is what makes a structure billable. Archiving retires it without ' +
      'touching the invoices it raised.',
  })
  @IsIn(['active', 'archived', 'draft'])
  status!: string;
}
