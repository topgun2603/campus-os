import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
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
} from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const toNumber = ({ value }: { value: unknown }) => (value === undefined ? undefined : Number(value));
const toBoolean = ({ value }: { value: unknown }) =>
  value === undefined ? undefined : value === true || value === 'true' || value === '1';

export const ITEM_KINDS = ['consumable', 'returnable'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const MOVEMENT_KINDS = ['received', 'issued', 'returned', 'lost', 'damaged', 'written_off', 'corrected'] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export const ISSUE_STATES = ['held', 'closed'] as const;
export type IssueState = (typeof ISSUE_STATES)[number];

const MONEY =
  'Money is whole paise, an integer: 100 is one rupee. It is only what the school paid its supplier; ' +
  'nothing in inventory is ever charged to a pupil, a parent or a member of staff.';
const KEY =
  'A retry of the same request carries the same key and gets the same answer, never a second movement. ' +
  'The same key with a different body is refused with 409.';

// ------------------------------------------------------------------ queries

export class InventoryCampusQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'One campus. Omitted, every campus the caller’s grants reach. A campus they do not reach ' +
      'narrows to nothing; it never widens anything.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ItemListQuery extends InventoryCampusQuery {
  @ApiPropertyOptional({ example: 'notebook', description: 'Matches a name or a category, in any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;

  @ApiPropertyOptional({ example: 'Stationery' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({ enum: ITEM_KINDS })
  @IsOptional()
  @IsIn(ITEM_KINDS)
  kind?: ItemKind;

  @ApiPropertyOptional({ description: 'Only items at or under their reorder level.' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  lowStock?: boolean;

  @ApiPropertyOptional({ description: 'Include items taken out of use. Default false.' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeInactive?: boolean;
}

export class SupplierListQuery extends InventoryCampusQuery {
  @ApiPropertyOptional({ description: 'Matches a name, a phone number or a GSTIN, in any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;

  @ApiPropertyOptional({ description: 'Include suppliers taken out of use. Default false.' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeInactive?: boolean;
}

export class MovementListQuery extends InventoryCampusQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  itemId?: string;

  @ApiPropertyOptional({ enum: MOVEMENT_KINDS })
  @IsOptional()
  @IsIn(MOVEMENT_KINDS)
  kind?: MovementKind;

  @ApiPropertyOptional({ example: '2026-04-01', description: 'The first day, inclusive.' })
  @IsOptional()
  @Matches(DAY)
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-13', description: 'The last day, inclusive.' })
  @IsOptional()
  @Matches(DAY)
  to?: string;

  @ApiPropertyOptional({ example: 50, default: 50, maximum: 200 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiPropertyOptional({ description: 'From a previous response. Paging is by cursor, newest first.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  cursor?: string;
}

export class HoldingsQuery extends InventoryCampusQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Name exactly one of studentId, staffId and room.' })
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({ example: 'Physics lab' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  room?: string;
}

export class IssueListQuery extends InventoryCampusQuery {
  @ApiPropertyOptional({ enum: ISSUE_STATES, description: 'held: something is still with the holder.' })
  @IsOptional()
  @IsIn(ISSUE_STATES)
  state?: IssueState;

  @ApiPropertyOptional({ description: 'Only returnables held past their due day.' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  overdue?: boolean;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  itemId?: string;

  @ApiPropertyOptional({ example: 100, default: 100, maximum: 500 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

// ------------------------------------------------------------------ bodies

export class CreateItem {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'Notebook (A4)' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'Stationery' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({ example: 'piece', default: 'piece', description: 'What one is counted in: piece, set, pack, ream.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  unit?: string;

  @ApiProperty({
    enum: ITEM_KINDS,
    description:
      'consumable: handed over for good. returnable: lent with a due day, and comes back, or is closed ' +
      'as lost or damaged. Fixed once the item is made.',
  })
  @IsIn(ITEM_KINDS)
  kind!: ItemKind;

  @ApiPropertyOptional({ example: 20, default: 0, description: 'On hand at or under this raises a reorder alert. 0 is no alert.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  reorderLevel?: number;
}

export class UpdateItem {
  @ApiPropertyOptional({ example: 'Notebook (A4)' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ description: 'An empty string clears it.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({ example: 'piece' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  unit?: string;

  @ApiPropertyOptional({ example: 20 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  reorderLevel?: number;

  @ApiPropertyOptional({ description: 'False takes the item out of use: it cannot be issued or received. Its history stays.' })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class CreateSupplier {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'Sharma Stationers' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: '+91 98765 43210' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional({ example: 'orders@sharma.example' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  email?: string;

  @ApiPropertyOptional({ example: '29ABCDE1234F1Z5', description: 'Checked for shape only.' })
  @IsOptional()
  @IsString()
  @MaxLength(15)
  gstin?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  address?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateSupplier {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ description: 'An empty string clears it, here and on the fields below.' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(15)
  gstin?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  address?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiPropertyOptional({ description: 'False takes the supplier out of use. Receipts already made keep their name.' })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class ReceiveStock {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;

  @ApiProperty({ example: 100, minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  qty!: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'A supplier at the item’s campus.' })
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({ example: 'INV-2291', description: 'The supplier’s bill number.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  billRef?: string;

  @ApiPropertyOptional({ example: 2500, description: `What one unit cost. ${MONEY}` })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  unitCostPaise?: number;

  @ApiPropertyOptional({ example: '2026-11-13', description: 'The day it arrived. Default today; never in the future.' })
  @IsOptional()
  @Matches(DAY)
  receivedOn?: string;

  @ApiPropertyOptional({ description: KEY })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  idempotencyKey?: string;
}

export class IssueStock {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;

  @ApiProperty({ example: 2, minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  qty!: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'Name exactly one of studentId, staffId and room. At the item’s campus.' })
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({ example: 'Physics lab', description: 'The school’s own name for a room.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  room?: string;

  @ApiPropertyOptional({
    example: '2027-03-31',
    description: 'Required for a returnable item, refused for a consumable. Not before today.',
  })
  @IsOptional()
  @Matches(DAY)
  dueOn?: string;

  @ApiPropertyOptional({ example: 'Term 2 textbooks' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ description: KEY })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  idempotencyKey?: string;
}

export class ReturnIssue {
  @ApiPropertyOptional({ example: 1, default: 0, description: 'Units handed back. They go back on the shelf.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  returned?: number;

  @ApiPropertyOptional({ example: 0, default: 0, description: 'Units lost. Recorded and written off, never charged.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  lost?: number;

  @ApiPropertyOptional({ example: 0, default: 0, description: 'Units damaged beyond use. Recorded and written off, never charged.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  damaged?: number;

  @ApiPropertyOptional({ description: 'Required when any are lost or damaged.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({ description: KEY })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  idempotencyKey?: string;
}

export class WriteOff {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;

  @ApiProperty({ example: 5, minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  qty!: number;

  @ApiProperty({ example: 'Water damage in the store room' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class CorrectStock {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;

  @ApiProperty({ example: 42, minimum: 0, description: 'What a stock-take counted on the shelf. Units out with holders are not counted here.' })
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  countedQty!: number;

  @ApiProperty({ example: 'Annual stock-take' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

// ------------------------------------------------------------------ params

export class ItemParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;
}

export class SupplierParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  supplierId!: string;
}

export class IssueParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  issueId!: string;
}

// ----------------------------------------------------------------- answers

export class ItemView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'Notebook (A4)' }) name!: string;
  @ApiProperty({ type: String, nullable: true }) category!: string | null;
  @ApiProperty({ example: 'piece' }) unit!: string;
  @ApiProperty({ enum: ITEM_KINDS }) kind!: ItemKind;
  @ApiProperty({ example: 20 }) reorderLevel!: number;
  @ApiProperty({ example: 140, description: 'Units on the shelf now.' }) onHand!: number;
  @ApiProperty({ example: 0, description: 'Returnable units out with a holder. Always 0 for a consumable.' }) issuedOut!: number;
  @ApiProperty({ description: 'On hand is at or under a reorder level that is set.' }) low!: boolean;
  @ApiProperty() active!: boolean;
}

export class ItemList {
  @ApiProperty({ type: [ItemView] }) @Type(() => ItemView) items!: ItemView[];
}

export class SupplierView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ type: String, nullable: true }) gstin!: string | null;
  @ApiProperty({ type: String, nullable: true }) address!: string | null;
  @ApiProperty({ type: String, nullable: true }) notes!: string | null;
  @ApiProperty() active!: boolean;
}

export class SupplierList {
  @ApiProperty({ type: [SupplierView] }) @Type(() => SupplierView) items!: SupplierView[];
}

export class MovementView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty() itemName!: string;
  @ApiProperty({ enum: MOVEMENT_KINDS }) kind!: MovementKind;
  @ApiProperty({ example: 100, description: 'Units moved. Signed only for a correction: +4 found, -2 missing.' }) qty!: number;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) supplierId!: string | null;
  @ApiProperty({ type: String, nullable: true }) supplierName!: string | null;
  @ApiProperty({ type: String, nullable: true }) billRef!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: MONEY }) unitCostPaise!: number | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) issueId!: string | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ example: '2026-11-13' }) occurredOn!: string;
  @ApiProperty({ description: 'Who recorded it.' }) actor!: string;
}

export class MovementPage {
  @ApiProperty({ type: [MovementView] }) @Type(() => MovementView) items!: MovementView[];
  @ApiProperty({ type: String, nullable: true, description: 'Pass as `cursor` for the next page. Null at the end.' })
  nextCursor!: string | null;
}

export class HolderView {
  @ApiProperty({ enum: ['student', 'staff', 'room'] }) kind!: 'student' | 'staff' | 'room';
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) id!: string | null;
  @ApiProperty({ description: 'A name, or the room’s own name.' }) name!: string;
  @ApiProperty({ type: String, nullable: true, description: 'A pupil’s class and section, or a member of staff’s employee number.' })
  label!: string | null;
}

export class IssueView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty() itemName!: string;
  @ApiProperty({ enum: ITEM_KINDS }) kind!: ItemKind;
  @ApiProperty({ example: 'piece' }) unit!: string;
  @ApiProperty({ example: 2 }) qty!: number;
  @ApiProperty({ type: HolderView }) holder!: HolderView;
  @ApiProperty({ example: '2026-11-13' }) issuedOn!: string;
  @ApiProperty({ type: String, nullable: true, example: '2027-03-31', description: 'Null for a consumable.' }) dueOn!: string | null;
  @ApiProperty() returnedQty!: number;
  @ApiProperty() lostQty!: number;
  @ApiProperty() damagedQty!: number;
  @ApiProperty({ example: 1, description: 'Units still with the holder. 0 once closed.' }) outstandingQty!: number;
  @ApiProperty({ enum: ISSUE_STATES }) state!: IssueState;
  @ApiProperty({ type: String, nullable: true }) closedOn!: string | null;
  @ApiProperty({ description: 'Held past the due day.' }) overdue!: boolean;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty() issuedBy!: string;
}

export class IssueList {
  @ApiProperty({ type: [IssueView] }) @Type(() => IssueView) items!: IssueView[];
}

export class HoldingsView {
  @ApiProperty({ type: HolderView }) holder!: HolderView;
  @ApiProperty({
    type: [IssueView],
    description: 'Returnables still held, and consumables handed over, newest first.',
  })
  @Type(() => IssueView)
  items!: IssueView[];
}

export class ReorderRow extends ItemView {
  @ApiProperty({ example: 'Main', description: 'The campus the item is stocked at.' }) branchName!: string;
  @ApiProperty({ example: 0, description: 'Units to buy to get back above the level.' }) shortBy!: number;
}

export class ReorderList {
  @ApiProperty({ type: [ReorderRow] }) @Type(() => ReorderRow) items!: ReorderRow[];
}

export class SummaryFigures {
  @ApiProperty({ description: 'Items in use.' }) items!: number;
  @ApiProperty({ description: 'Items in use at or under their reorder level.' }) lowStock!: number;
  @ApiProperty({ description: 'Returnable units out with holders now.' }) returnablesOut!: number;
  @ApiProperty({ description: 'Returnable hand-overs held past their due day.' }) overdueIssues!: number;
  @ApiProperty({ description: 'Units written off in this academic year (April to March).' }) writtenOffThisYear!: number;
  @ApiProperty({ description: 'Units closed as lost or damaged in this academic year.' }) lostOrDamagedThisYear!: number;
}

export class CampusSummary extends SummaryFigures {
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty() branchName!: string;
}

export class InventorySummary {
  @ApiProperty({ example: '2026-27', description: 'The year the write-off figures count. Terms carry no dates, so the year is used.' })
  academicYear!: string;
  @ApiProperty({ description: 'The campuses together.', type: SummaryFigures }) total!: SummaryFigures;
  @ApiProperty({ type: [CampusSummary] }) @Type(() => CampusSummary) campuses!: CampusSummary[];
}
