import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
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

/** Who a structure bills (S4-API-102). */
export const AUDIENCES = ['all', 'new_admissions'] as const;
export type Audience = (typeof AUDIENCES)[number];

export class StructureSection {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Biology' }) name!: string;
}

export class FeeStructure {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    enum: AUDIENCES,
    description:
      'all: every pupil it covers. new_admissions: only pupils admitted in its academic year, ' +
      'by student.admittedOn - the admission fee (S4-API-102).',
  })
  audience!: Audience;

  @ApiProperty({
    type: [StructureSection],
    description: 'The sections of its class it bills; empty means the whole class. A stream is a section.',
  })
  sections!: StructureSection[];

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
    type: [String],
    example: ['Tuition', 'Transport'],
    description:
      'The heads this structure charges, in the school’s own order. Here because a list ' +
      'of structures is read to see what a class is charged FOR, and fetching each ' +
      'structure to answer that would be fifteen requests to draw one table.',
  })
  heads!: string[];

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

  @ApiPropertyOptional({ enum: AUDIENCES, default: 'all', description: 'new_admissions for an admission fee.' })
  @IsOptional()
  @IsIn(AUDIENCES)
  audience?: Audience;

  @ApiPropertyOptional({
    type: [String],
    description: 'Sections of classId it bills, e.g. a stream; omitted or empty means the whole class. Needs classId.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  sectionIds?: string[];
}

/** A draft's name, audience or sections, corrected (S4-API-102). A field left out is left alone. */
export class AmendFeeStructure {
  @ApiPropertyOptional({ example: 'Std 11 - Biology' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ enum: AUDIENCES })
  @IsOptional()
  @IsIn(AUDIENCES)
  audience?: Audience;

  @ApiPropertyOptional({ type: [String], description: 'Replaces the sections; empty means the whole class.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  sectionIds?: string[];
}

/** What one pupil is billed from in a year, and why (S4-API-102). */
export class PupilStructures {
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ description: 'Admitted in this academic year, by admittedOn. Null admittedOn is never new.' })
  newAdmission!: boolean;
  @ApiPropertyOptional({
    type: FeeStructure,
    nullable: true,
    description: 'The structure in force for everyone that covers them: their section, else their class, else the campus default.',
  })
  standard!: FeeStructure | null;
  @ApiPropertyOptional({
    type: FeeStructure,
    nullable: true,
    description: 'The new-admissions structure that applies, only when newAdmission is true.',
  })
  admission!: FeeStructure | null;
}

export class PupilStructuresQuery {
  @ApiProperty({ example: '2026-27' })
  @IsString()
  @Matches(/^\d{4}-\d{2}$/)
  academicYear!: string;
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

/** Drafts to put in force together (S4-API-104). */
export class ActivateStructures {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'The drafts to put in force. At most 200 - more classes than any one campus has.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  ids!: string[];
}

export class ActivatedStructure {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Class 6 - standard' })
  name!: string;
}

export class SkippedStructure {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ nullable: true, type: String, description: 'Null when no such structure was found.' })
  name!: string | null;

  @ApiProperty({ example: 'This structure has no amounts on it yet, so activating it would bill nothing.' })
  reason!: string;
}

export class StructuresActivated {
  @ApiProperty({ type: [ActivatedStructure] })
  activated!: ActivatedStructure[];

  @ApiProperty({
    type: [SkippedStructure],
    description: 'What could not go, and why. The rest went regardless.',
  })
  skipped!: SkippedStructure[];
}

/**
 * Pricing ten classes without typing ten grids.
 *
 * A school's Grade 2 is usually Grade 1 plus a few hundred rupees, and
 * the way that gets entered today is by retyping the whole table. This
 * copies a structure's amounts onto another class and leaves the copy
 * as a draft, because a duplicate nobody has looked at is not a price
 * anybody agreed to.
 */
export class DuplicateStructure {
  @ApiProperty({ format: 'uuid', description: 'The class the copy is for.' })
  @IsUUID()
  classId!: string;

  @ApiPropertyOptional({
    example: 'Class 7 - standard',
    description: 'Omitted takes the original’s name, which the unique constraint will refuse if the class and year match.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({
    example: 5,
    description:
      'A flat percentage to add to every amount, rounded to the rupee. The ordinary ' +
      'case is the next class up costing a little more, and doing it here saves ' +
      'retyping a grid to change every figure by the same fraction.',
  })
  @IsOptional()
  @IsInt()
  @Min(-90)
  @Max(200)
  upliftPercent?: number;
}

/** What a school offers, as opposed to what it has granted. */
export class ConcessionScheme {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Sibling discount' })
  name!: string;

  @ApiProperty({ example: 'sibling', description: 'The family it belongs to, for reporting.' })
  kind!: string;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 10,
    description: 'A percentage, or null when it is a fixed amount. Never both.',
  })
  percent!: number | null;

  @ApiPropertyOptional({ nullable: true, example: 400000 })
  amountPaise!: number | null;

  @ApiProperty({ example: '10%', description: 'What it takes off, in words.' })
  value!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  feeHeadId!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'Transport',
    description: 'The head it comes off. Null means the whole bill.',
  })
  head!: string | null;

  @ApiProperty({ example: true, description: 'Whether it is still offered.' })
  active!: boolean;

  @ApiProperty({
    example: 4,
    description:
      'How many waivers have been granted from it. A scheme with any cannot be deleted - ' +
      'the grants point back at it and would otherwise be unexplainable.',
  })
  granted!: number;
}

export class UpsertScheme {
  @ApiProperty({ example: 'Sibling discount' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'sibling' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  kind!: string;

  @ApiPropertyOptional({ example: 'Second and subsequent children at the school.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ example: 10, description: 'A percentage. Send this or amountPaise, not both.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  percent?: number;

  @ApiPropertyOptional({ example: 400000, description: 'Paise. Send this or percent, not both.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  amountPaise?: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'Omitted takes it off the whole bill.' })
  @IsOptional()
  @IsUUID()
  feeHeadId?: string;

  /*
   * No `default:` here. A schema that declares one is generated as a
   * REQUIRED property in the typed client - the generator reasons it
   * will always be present - and every caller who omits it stops
   * compiling. Same rule as CreateFeeHead.concessionable above.
   */
  @ApiPropertyOptional({ description: 'Whether it is still offered. Omitted means it is.' })
  @IsOptional()
  active?: boolean;
}

/**
 * The classes a structure can be written for.
 *
 * `GET /v1/classes` answers a different question - which classes hold a
 * child this person may read - and is behind `student_records` for that
 * reason. A bursar prices Class 6 without being allowed to see one
 * child in it, so pricing needs its own list behind its own permission.
 * The two are not the same narrowing and should not share an endpoint.
 */
export class PriceableClass {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Grade 6' })
  name!: string;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ example: 'Main Campus' })
  branchName!: string;

  @ApiProperty({ example: 6, description: 'The school’s own order, not alphabetical.' })
  ordinal!: number;

  @ApiProperty({
    example: false,
    description:
      'Whether a structure already names this class. A picker offering a class that ' +
      'already has one is offering a 409.',
  })
  priced!: boolean;
}
