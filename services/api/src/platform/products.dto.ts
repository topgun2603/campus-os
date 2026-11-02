import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { MAX_MONTHLY_PAISE } from './plans.dto';
import { PLUG_IN_MODULE_KEYS, type PlugInModuleKey } from './plug-in-modules';
import { PRODUCT_KEYS, type ProductKey } from './products';

export class SetProductPrice {
  @ApiProperty({
    minimum: 0,
    example: 4000,
    description: 'The LIST price per enrolled student per month, in paise. Not an invoice: no discount or tax.',
  })
  @IsInt()
  @Min(0)
  @Max(MAX_MONTHLY_PAISE)
  perStudentMonthPaise!: number;
}

export class ChangeProduct {
  @ApiProperty({ enum: PRODUCT_KEYS })
  @IsIn(PRODUCT_KEYS)
  productKey!: ProductKey;

  @ApiProperty({ description: 'true: the school starts holding the product; false: it stops.' })
  @IsBoolean()
  held!: boolean;

  @ApiPropertyOptional({
    format: 'date-time',
    description: 'When it takes effect. Omitted means now. Not in the past, and within a year.',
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
      'Modules this change closes while the school still holds data in them. Refused (409) until every ' +
      'one is named here. The data is kept either way.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @IsString({ each: true })
  acknowledgeClosedModules?: string[];
}

export class ProductChange {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty({ enum: PRODUCT_KEYS }) productKey!: ProductKey;
  @ApiProperty() held!: boolean;
  @ApiProperty({ format: 'date-time' }) effectiveFrom!: string;
  @ApiProperty({ type: [String], description: 'Modules this change opened.' }) openedModules!: string[];
  @ApiProperty({ type: [String], description: 'Modules this change closed.' }) closedModules!: string[];
  @ApiProperty({ type: [String], description: 'Closed modules the school holds data in; kept, unreachable.' })
  closedModulesWithData!: string[];
}

export class Product {
  @ApiProperty({ enum: PRODUCT_KEYS }) key!: ProductKey;
  @ApiProperty() name!: string;
  @ApiProperty({ type: [String], description: 'The school modules the product includes. Fixed in code (ADR-0026).' })
  modules!: string[];
  @ApiProperty({
    nullable: true,
    description: 'Per enrolled student per month, in paise. Null: not priced yet, counted at nothing.',
  })
  perStudentMonthPaise!: number | null;
  @ApiProperty({ description: 'Schools holding the product today.' }) schools!: number;
  @ApiProperty({ description: 'Enrolled students in those schools.' }) students!: number;
  @ApiProperty({ description: 'Students x the price, in paise per month.' }) monthlyPaise!: number;
}

export class HeldProduct {
  @ApiProperty({ enum: PRODUCT_KEYS }) key!: ProductKey;
  @ApiProperty({ format: 'date-time' }) since!: string;
}

export class ScheduledProductChange {
  @ApiProperty({ enum: PRODUCT_KEYS }) key!: ProductKey;
  @ApiProperty() held!: boolean;
  @ApiProperty({ format: 'date-time' }) effectiveFrom!: string;
}

export class SchoolProducts {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: [HeldProduct], description: 'Products held now.' }) held!: HeldProduct[];
  @ApiProperty({ type: [ScheduledProductChange], description: 'Product changes still to come, earliest first.' })
  scheduled!: ScheduledProductChange[];
  @ApiProperty({
    description: 'Whether the school is gated by products. False: no product change in force, so its plan decides.',
  })
  byProducts!: boolean;
  @ApiProperty() students!: number;
  @ApiProperty({ description: 'What its products list at a month, in paise.' }) monthlyPaise!: number;
}

export class ProductMrr {
  @ApiProperty({ description: 'The sum over every school of students x the price of each product it holds, in paise.' })
  currentPaise!: number;
  @ApiProperty({ description: 'The same figure x 12.' }) currentAnnualPaise!: number;
  @ApiProperty({ description: 'Schools holding at least one product.' }) schoolsWithProducts!: number;
  @ApiProperty({
    description: 'What this figure is: product list prices. It is not billing - no invoices, discounts, tax or collections.',
  })
  basis!: string;
}

export class ProductOverview {
  @ApiProperty({ type: [Product] }) items!: Product[];
  @ApiProperty({ type: [SchoolProducts] }) schools!: SchoolProducts[];
  @ApiProperty({
    type: [String],
    description: 'Modules every product brings with it: the roster, roles and support (ADR-0026).',
  })
  sharedModules!: string[];
  @ApiProperty({ type: ProductMrr }) mrr!: ProductMrr;
}

// ------------------------------------------------- the plug-in modules (S4-API-41)

export class ModuleNeedDto {
  @ApiProperty({ enum: PLUG_IN_MODULE_KEYS }) module!: PlugInModuleKey;
  @ApiPropertyOptional({
    enum: ['fees_collected_through_us'],
    description: 'Only under this condition. Absent: always.',
  })
  when?: 'fees_collected_through_us';
  @ApiProperty() why!: string;
}

export class PlugInModuleDto {
  @ApiProperty({ enum: PLUG_IN_MODULE_KEYS }) key!: PlugInModuleKey;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: PRODUCT_KEYS, description: 'The product that owns it, and whose price covers it.' })
  product!: ProductKey;
  @ApiProperty({ description: 'Comes with the product and is not switched off inside it.' }) core!: boolean;
  @ApiProperty({ description: 'Comes with every product, not only its own.' }) everyProduct!: boolean;
  @ApiProperty({ type: [String], description: 'The permission module keys (role_grant cells) it is today.' })
  permissionKeys!: string[];
  @ApiProperty({ type: [String], description: 'Keys the design gives it that do not exist yet.' })
  plannedKeys!: string[];
  @ApiProperty({ type: [ModuleNeedDto] }) needs!: ModuleNeedDto[];
  @ApiProperty({
    enum: PLUG_IN_MODULE_KEYS,
    isArray: true,
    description: 'Modules that need this one, under the conditions they name.',
  })
  neededBy!: PlugInModuleKey[];
}

export class ProductRef {
  @ApiProperty({ enum: PRODUCT_KEYS }) key!: ProductKey;
  @ApiProperty() name!: string;
}

export class ModuleCatalogue {
  @ApiProperty({ type: [PlugInModuleDto], description: 'The fourteen plug-in modules (ADR-0029).' })
  items!: PlugInModuleDto[];
  @ApiProperty({ type: [ProductRef] }) products!: ProductRef[];
}
