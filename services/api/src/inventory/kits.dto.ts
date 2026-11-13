import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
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
import { InventoryCampusQuery, ITEM_KINDS } from './inventory.dto';
import type { ItemKind } from './inventory.dto';

const YEAR = /^\d{4}-\d{2}$/;
const toBoolean = ({ value }: { value: unknown }) =>
  value === undefined ? undefined : value === true || value === 'true' || value === '1';

export const KIT_KINDS = ['class', 'staff'] as const;
export type KitKind = (typeof KIT_KINDS)[number];

const PRICE =
  'Money is whole paise for one unit, an integer: 100 is one rupee. It is the school’s own price, typed by ' +
  'them and never computed. No fee or invoice is made from a kit here.';
const YEAR_HELP = 'The academic year, as 2026-27.';

// ------------------------------------------------------------------ queries

export class KitListQuery extends InventoryCampusQuery {
  @ApiPropertyOptional({ example: '2026-27', description: YEAR_HELP })
  @IsOptional()
  @Matches(YEAR, { message: 'academicYear must look like 2026-27.' })
  academicYear?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Only kits of this class, section kits included.' })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ enum: KIT_KINDS })
  @IsOptional()
  @IsIn(KIT_KINDS)
  forKind?: KitKind;

  @ApiPropertyOptional({ example: 'Teacher', description: 'Only staff kits for this designation, in any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  designation?: string;

  @ApiPropertyOptional({ description: 'Include kits that have been switched off.' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeInactive?: boolean;
}

export class EntitlementQuery extends InventoryCampusQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Name exactly one of studentId and staffId.' })
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({
    example: '2026-27',
    description: 'For a member of staff only: the year. Omitted, the current academic year. A pupil’s year is their class’s.',
  })
  @IsOptional()
  @Matches(YEAR, { message: 'academicYear must look like 2026-27.' })
  academicYear?: string;
}

// ------------------------------------------------------------------- bodies

export class KitLineInput {
  @ApiProperty({ format: 'uuid', description: 'A stock item at the kit’s own campus.' })
  @IsUUID()
  itemId!: string;

  @ApiProperty({ example: 2, description: 'How many each pupil or member of staff is given.' })
  @IsInt()
  @Min(1)
  @Max(10_000)
  qty!: number;

  @ApiPropertyOptional({
    default: false,
    description: 'Charged at the school’s price, or free. A charged line needs a price; a free one has none.',
  })
  @IsOptional()
  @IsBoolean()
  charged?: boolean;

  @ApiPropertyOptional({ example: 25000, nullable: true, description: PRICE })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  pricePaise?: number | null;
}

export class SetKitLines {
  @ApiProperty({
    type: [KitLineInput],
    description:
      'The whole list: it replaces what the kit holds. Order here is the order of the checklist. An item may appear once.',
  })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => KitLineInput)
  lines!: KitLineInput[];
}

export class CreateKit {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'Term 1 - books and notebooks' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: '2026-27', description: YEAR_HELP })
  @Matches(YEAR, { message: 'academicYear must look like 2026-27.' })
  academicYear!: string;

  @ApiProperty({ enum: KIT_KINDS, description: 'class: for pupils of a standard. staff: for a designation.' })
  @IsIn(KIT_KINDS)
  forKind!: KitKind;

  @ApiPropertyOptional({ format: 'uuid', description: 'A class kit: the class, at this campus and in this year.' })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A class kit for one section only; it must be a section of the class.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({ example: 'Teacher', description: 'A staff kit: the designation, as the school’s staff list spells it.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  designation?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The academic term this kit is for, at this campus and in this year. None is the whole year.',
  })
  @IsOptional()
  @IsUUID()
  termId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ type: [KitLineInput], description: 'The first list of items, saved with the kit.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => KitLineInput)
  lines?: KitLineInput[];
}

export class UpdateKit {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Another term, or null for the whole year.' })
  @IsOptional()
  @IsUUID()
  termId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiPropertyOptional({
    description: 'false switches the kit off: nobody is entitled to it, and it is kept for the record.',
  })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class CopyKit {
  @ApiProperty({ example: '2027-28', description: 'The year the copy is made for.' })
  @Matches(YEAR, { message: 'academicYear must look like 2026-27.' })
  academicYear!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The class to copy onto, in that year. Omitted, the class of the same name at the same campus in that year.',
  })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ description: 'A new name. Omitted, the kit keeps its own.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;
}

export class KitParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  kitId!: string;
}

// -------------------------------------------------------------------- views

export class KitLineView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty() itemName!: string;
  @ApiProperty() unit!: string;
  @ApiProperty({ enum: ITEM_KINDS }) itemKind!: ItemKind;
  @ApiProperty() qty!: number;
  @ApiProperty() charged!: boolean;
  @ApiProperty({ nullable: true, type: Number, description: PRICE }) pricePaise!: number | null;
  @ApiProperty({ description: 'Position on the checklist, from 1.' }) ordinal!: number;
}

export class KitView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() academicYear!: string;
  @ApiProperty({ enum: KIT_KINDS }) forKind!: KitKind;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) classId!: string | null;
  @ApiProperty({ nullable: true, type: String }) className!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) sectionId!: string | null;
  @ApiProperty({ nullable: true, type: String }) sectionName!: string | null;
  @ApiProperty({ nullable: true, type: String }) designation!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) termId!: string | null;
  @ApiProperty({ nullable: true, type: String }) termName!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({ nullable: true, type: String }) note!: string | null;
  @ApiProperty({ type: [KitLineView] }) lines!: KitLineView[];
  @ApiProperty({ description: 'How many lines the kit has.' }) lineCount!: number;
  @ApiProperty({
    description:
      'What one pupil or member of staff is charged for the whole kit: the charged lines, price times quantity. Whole paise.',
  })
  chargedTotalPaise!: number;
}

export class KitList {
  @ApiProperty({ type: [KitView] }) @Type(() => KitView) items!: KitView[];
}

export class EntitlementHolder {
  @ApiProperty({ enum: ['student', 'staff'] }) kind!: 'student' | 'staff';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String, description: 'Class and section for a pupil; the employee number for staff.' })
  label!: string | null;
  @ApiProperty({ nullable: true, type: String, description: 'The designation a member of staff is matched on.' })
  designation!: string | null;
}

export class Entitlements {
  @ApiProperty({ type: EntitlementHolder }) holder!: EntitlementHolder;
  @ApiProperty({ nullable: true, type: String }) academicYear!: string | null;
  @ApiProperty({
    type: [KitView],
    description:
      'Every active kit the person is entitled to, derived and not stored: for a pupil, the kits of their class and ' +
      'of their own section; for staff, the kits for their designation.',
  })
  kits!: KitView[];
}
