import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** More than any price this product will have; a typo of a zero is refused, not stored. */
export const MAX_MONTHLY_PAISE = 100_000_000_00;

export class CreatePlan {
  @ApiProperty({ example: 'standard', description: 'The stable handle: lower case, digits and underscores.' })
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{1,31}$/, { message: 'key is 2-32 characters: a letter, then letters, digits or _.' })
  key!: string;

  @ApiProperty({ example: 'Standard', maxLength: 80 })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiProperty({
    minimum: 0,
    example: 1500000,
    description: 'The LIST price per month in paise. Not an invoice: no discount, tax or contract.',
  })
  @IsInt()
  @Min(0)
  @Max(MAX_MONTHLY_PAISE)
  monthlyPaise!: number;

  @ApiPropertyOptional({
    enum: ['per_school_month', 'per_student_year'],
    default: 'per_school_month',
    description: 'How the plan is priced: one price per school per month, or a price per enrolled student per year.',
  })
  @IsOptional()
  @IsIn(['per_school_month', 'per_student_year'])
  priceBasis?: 'per_school_month' | 'per_student_year';

  @ApiPropertyOptional({
    minimum: 0,
    example: 49900,
    description: 'Per student per year, in paise, when priceBasis is per_student_year.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_MONTHLY_PAISE)
  perStudentYearPaise?: number;

  @ApiPropertyOptional({ minimum: 1, nullable: true, description: 'Recorded and shown. Not enforced yet.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  studentCap?: number | null;

  @ApiProperty({
    type: [String],
    example: ['school_erp', 'transport'],
    description:
      'The products the package holds (ADR-0033): school_erp, lms, transport, marketplace, careers. At least one. ' +
      'Assigning the plan gives a school these, and they alone decide what it opens.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(16)
  @IsString({ each: true })
  products!: string[];

  @ApiPropertyOptional({
    type: [String],
    example: ['examinations', 'accounts'],
    description:
      'The optional plug-in modules of those products the package includes. Every one it leaves out is switched off ' +
      'for a school on it. Omitted is none. The module list is derived from these two; a client does not send it.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(32)
  @IsString({ each: true })
  optionalModules?: string[];
}

export class UpdatePlan {
  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_MONTHLY_PAISE)
  monthlyPaise?: number;

  @ApiPropertyOptional({
    enum: ['per_school_month', 'per_student_year'],
    default: 'per_school_month',
    description: 'How the plan is priced: one price per school per month, or a price per enrolled student per year.',
  })
  @IsOptional()
  @IsIn(['per_school_month', 'per_student_year'])
  priceBasis?: 'per_school_month' | 'per_student_year';

  @ApiPropertyOptional({
    minimum: 0,
    example: 49900,
    description: 'Per student per year, in paise, when priceBasis is per_student_year.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_MONTHLY_PAISE)
  perStudentYearPaise?: number;

  @ApiPropertyOptional({ minimum: 1, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  studentCap?: number | null;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Replaces the products. Refused (409, code plan_in_use) while any school is on the plan or scheduled to be: ' +
      'make a new plan and move the schools to it. The name, price, cap and state can always be edited.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(16)
  @IsString({ each: true })
  products?: string[];

  @ApiPropertyOptional({
    type: [String],
    description: 'Replaces the included optional modules. Refused as products are while the plan is in use.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(32)
  @IsString({ each: true })
  optionalModules?: string[];

  @ApiPropertyOptional({ enum: ['active', 'retired'], description: 'A retired plan takes no new school.' })
  @IsOptional()
  @IsIn(['active', 'retired'])
  state?: 'active' | 'retired';
}

export class AssignPlan {
  @ApiProperty({ format: 'uuid' })
  @IsString()
  @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, { message: 'planId must be a UUID' })
  planId!: string;

  @ApiPropertyOptional({
    format: 'date-time',
    description: 'When the plan takes effect. Omitted means now. Not in the past, and within a year.',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  effectiveFrom?: string;

  @ApiProperty({ minLength: 3, maxLength: 500, description: 'Why. Kept in the audit trail.' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Modules this change closes while the school still holds data in them - by the products it takes away or ' +
      'the optional modules it switches off. A change that closes ' +
      'such a module is refused (409) until every one is named here. The data is kept either way.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @IsString({ each: true })
  acknowledgeClosedModules?: string[];
}

export class Plan {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ description: 'List price per month, in paise.' }) monthlyPaise!: number;
  @ApiProperty({ enum: ['per_school_month', 'per_student_year'] }) priceBasis!: 'per_school_month' | 'per_student_year';
  @ApiProperty({ description: 'Per student per year, in paise; 0 for a per-school plan.' }) perStudentYearPaise!: number;
  @ApiProperty({ nullable: true }) studentCap!: number | null;
  @ApiProperty({ type: [String], description: 'The products the package holds, in catalogue order (ADR-0033).' })
  products!: string[];
  @ApiProperty({ type: [String], description: 'The optional plug-in modules it includes; the rest are switched off.' })
  optionalModules!: string[];
  @ApiProperty({
    type: [String],
    description: 'Derived: the school modules the package opens - its products less the optional modules left out.',
  })
  modules!: string[];
  @ApiProperty({ enum: ['active', 'retired'] }) state!: 'active' | 'retired';
  @ApiProperty({ description: 'Schools on this plan today.' }) schools!: number;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time', description: 'Last changed.' }) updatedAt!: string;
}

export class PlanOptionalModule {
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: [String], description: 'The permission module keys it opens.' }) permissionKeys!: string[];
}

export class PlanProduct {
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: [String], description: 'Every school module the product holds, optional ones included.' })
  modules!: string[];
  @ApiProperty({ type: [PlanOptionalModule], description: 'Its optional plug-in modules, which a package includes or not.' })
  optionalModules!: PlanOptionalModule[];
}

export class PlanList {
  @ApiProperty({ type: [Plan] }) items!: Plan[];
  @ApiProperty({
    type: [String],
    description: 'Every school matrix module: the names a derived module list is made of.',
  })
  modules!: string[];
  @ApiProperty({ type: [PlanProduct], description: 'What a package is made of: the products and their optional modules.' })
  products!: PlanProduct[];
  @ApiProperty({ type: [String], description: 'The modules every product brings, whichever is held.' })
  sharedModules!: string[];
}

export class PlanRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty() monthlyPaise!: number;
}

export class ScheduledChange {
  @ApiProperty({ type: PlanRef }) plan!: PlanRef;
  @ApiProperty({ format: 'date-time' }) effectiveFrom!: string;
}

export class TenantRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: PlanRef, nullable: true, description: 'The plan in force. Null: no plan on file, nothing closed.' })
  plan!: PlanRef | null;
  @ApiProperty({ format: 'date-time', nullable: true }) planSince!: string | null;
  @ApiProperty({ type: ScheduledChange, nullable: true, description: 'The next plan change, if one is scheduled.' })
  scheduled!: ScheduledChange | null;
  @ApiProperty({
    type: [String],
    description: 'The modules the school can reach right now: its own switch AND its products.',
  })
  modules!: string[];
  @ApiProperty({ type: [String], description: 'Matrix modules its products or the school switch have closed.' })
  closedModules!: string[];
  @ApiProperty({ description: 'Campuses open now.' }) campuses!: number;
  @ApiProperty({ description: 'Campuses closed: kept, with what was filed there.' }) closedCampuses!: number;
  @ApiProperty({
    description:
      'What the school is worth a year, in paise: its plan in force at the plan price (ADR-0033); with no plan, ' +
      'loose products at their list prices; otherwise 0 (S4-PLT-27).',
  })
  annualPaise!: number;
  @ApiProperty({ description: 'Students enrolled, the count a per-student price is made from.' }) students!: number;
  @ApiProperty({
    description:
      'A product change is in force, so the products decide the modules - since ADR-0033, every school on a plan. ' +
      'The money is the plan when there is one.',
  })
  byProducts!: boolean;
  @ApiProperty({ type: [String], description: 'The products held now, by key.' }) products!: string[];
}

export class ProductRevenue {
  @ApiProperty() productKey!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ description: 'Schools holding it now.' }) schools!: number;
  @ApiProperty({ description: 'Enrolled students at those schools.' }) students!: number;
  @ApiProperty({ description: 'Students x (base + optional modules on), in paise per month.' }) paise!: number;
  @ApiProperty({ description: 'The month x 12.' }) annualPaise!: number;
}

export class PlanMrr {
  @ApiProperty({ format: 'uuid' }) planId!: string;
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty() schools!: number;
  @ApiProperty({ description: 'Schools x list price, in paise per month.' }) paise!: number;
  @ApiProperty({ description: 'The same for a year: enrolled students x the yearly price, or the monthly price x 12.' })
  annualPaise!: number;
}

export class Mrr {
  @ApiProperty({ description: 'The sum of the list price of the plan each school is on today, in paise.' })
  currentPaise!: number;
  @ApiProperty({ description: 'The same sum if every scheduled change lands.' })
  afterScheduledPaise!: number;
  @ApiProperty({
    description:
      'Annual recurring revenue, in paise: per student per year, enrolled students x the yearly price; ' +
      'per school per month, the price x 12. Exact, not the monthly figure rounded and multiplied.',
  })
  currentAnnualPaise!: number;
  @ApiProperty({ description: 'The annual figure if every scheduled change lands.' })
  afterScheduledAnnualPaise!: number;
  @ApiProperty({ description: 'Schools with a plan in force, each counted once at its plan price (ADR-0033).' })
  schoolsOnPlan!: number;
  @ApiProperty({ description: 'Schools holding products with no plan in force: counted at the products, though nothing bills them.' })
  schoolsOnProducts!: number;
  @ApiProperty({ description: 'Schools with no plan on file: counted at nothing, not guessed.' })
  schoolsWithoutPlan!: number;
  @ApiProperty({ type: [PlanMrr] }) byPlan!: PlanMrr[];
  @ApiProperty({
    type: [ProductRevenue],
    description: 'Every product, in catalogue order: the schools holding it with no plan. A school on a plan counts in byPlan.',
  })
  byProduct!: ProductRevenue[];
  @ApiProperty({
    description:
      'What this figure is: plan list prices. It is not billing - no invoices, discounts, tax or collections.',
  })
  basis!: string;
}

export class TenantOverview {
  @ApiProperty({ type: [TenantRow] }) items!: TenantRow[];
  @ApiProperty({ type: Mrr }) mrr!: Mrr;
}

export class PlanChange {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty({ type: PlanRef }) plan!: PlanRef;
  @ApiProperty({ format: 'date-time' }) effectiveFrom!: string;
  @ApiProperty({ type: [String] }) closedModules!: string[];
  @ApiProperty({ type: [String], description: 'Closed modules the school holds data in; kept, unreachable.' })
  closedModulesWithData!: string[];
  @ApiProperty({ type: [String], description: 'The products the school holds from that moment: the package (ADR-0033).' })
  products!: string[];
  @ApiProperty({ type: [String], description: 'The optional modules of those products switched off from that moment.' })
  switchedOffModules!: string[];
}
