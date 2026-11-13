import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
import { HolderView, ITEM_KINDS } from './inventory.dto';
import type { ItemKind } from './inventory.dto';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const COLLECTORS = ['self', 'guardian', 'other'] as const;
export type Collector = (typeof COLLECTORS)[number];
export const HANDOUT_STATES = ['handed', 'undone'] as const;
export type HandoutState = (typeof HANDOUT_STATES)[number];
export const HANDOUT_STATUSES = ['done', 'short', 'already_had'] as const;
export type HandoutStatus = (typeof HANDOUT_STATUSES)[number];

const KEY =
  'Makes a retry safe: the same key with the same request answers with the original hand-out and moves no ' +
  'stock; the same key for a different request is a 409.';

// ------------------------------------------------------------------ queries

export class SheetQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'A class kit: the section whose pupils are shown. Omitted, every section the kit covers. Ignored for a ' +
      'staff kit, which lists the staff with its designation at the campus.',
  })
  @IsOptional()
  @IsUUID()
  sectionId?: string;
}

export class HandoutListQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Name exactly one of studentId and staffId.' })
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;
}

export class HandoutParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  handoutId!: string;
}

// ------------------------------------------------------------------- bodies

export class HandoutLineInput {
  @ApiProperty({ format: 'uuid', description: 'A line of this kit.' })
  @IsUUID()
  kitLineId!: string;

  @ApiPropertyOptional({
    minimum: 1,
    description: 'How many to hand over now. Omitted, everything still pending on the line. Never more than pending.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000)
  qty?: number;
}

export class HandOut {
  @ApiPropertyOptional({ format: 'uuid', description: 'Name exactly one of studentId and staffId.' })
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({
    type: [HandoutLineInput],
    description: 'Which lines. Omitted, everything still pending for that person, which is the whole kit the first time.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => HandoutLineInput)
  lines?: HandoutLineInput[];

  @ApiProperty({ enum: COLLECTORS, description: 'Who took the things: the pupil or member of staff, a guardian, or someone else.' })
  @IsIn(COLLECTORS)
  collectedBy!: Collector;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'For collectedBy "guardian": the guardian’s user id, as listed against the pupil (student_guardian.user_id). ' +
      'It must be one of this pupil’s guardians.',
  })
  @IsOptional()
  @IsUUID()
  guardianId?: string;

  @ApiPropertyOptional({
    example: 'Ravi, the neighbour',
    description: 'Required for "other". For "guardian" it is copied from the guardian and need not be sent.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  collectedByName?: string;

  @ApiPropertyOptional({ example: '2026-11-13', description: 'The day it was handed over. Default today; never in the future.' })
  @IsOptional()
  @Matches(DAY)
  handedOn?: string;

  @ApiPropertyOptional({ example: 'Collected at the PTM' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({
    description:
      'Hand over what stock allows. Default false: if any line is short the whole request is refused and nothing moves.',
  })
  @IsOptional()
  @IsBoolean()
  partial?: boolean;

  @ApiProperty({ minLength: 1, maxLength: 64, description: KEY })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  idempotencyKey!: string;
}

export class HandOutBulk {
  @ApiProperty({ format: 'uuid', description: 'The section whose pupils get the lines. Must be one the kit covers.' })
  @IsUUID()
  sectionId!: string;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'Only these pupils of the section. Omitted, every pupil of the section.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  studentIds?: string[];

  @ApiPropertyOptional({
    type: [HandoutLineInput],
    description: 'The same lines for each pupil: one column, or the whole kit. Omitted, everything pending for each.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => HandoutLineInput)
  lines?: HandoutLineInput[];

  @ApiPropertyOptional({
    enum: ['self', 'other'],
    description:
      'Default "self". Use "other" with a name when one person takes them for the class (the class teacher). A ' +
      'parent differs per pupil, so "guardian" is a single hand-out.',
  })
  @IsOptional()
  @IsIn(['self', 'other'])
  collectedBy?: 'self' | 'other';

  @ApiPropertyOptional({ example: 'Mrs Iyer, class teacher' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  collectedByName?: string;

  @ApiPropertyOptional({ example: '2026-11-13' })
  @IsOptional()
  @Matches(DAY)
  handedOn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ description: 'Per pupil: hand over what stock allows. Default false, so a pupil with a short line gets nothing and is reported "short".' })
  @IsOptional()
  @IsBoolean()
  partial?: boolean;

  @ApiProperty({
    minLength: 1,
    maxLength: 64,
    description: `${KEY} Each pupil’s own key is derived from it, so a replay skips the pupils already done.`,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  idempotencyKey!: string;
}

export class UndoHandout {
  @ApiProperty({ example: 'Handed to the wrong pupil', description: 'Why. Kept with the hand-out and in the audit.' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

// -------------------------------------------------------------------- views

export class SheetLine {
  @ApiProperty({ format: 'uuid' }) kitLineId!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty() itemName!: string;
  @ApiProperty({ example: 'piece' }) unit!: string;
  @ApiProperty({ enum: ITEM_KINDS }) itemKind!: ItemKind;
  @ApiProperty({ description: 'How many each person is entitled to.' }) qty!: number;
  @ApiProperty() charged!: boolean;
  @ApiProperty({ description: 'Across the people on the sheet.' }) handedTotal!: number;
  @ApiProperty({ description: 'Across the people on the sheet: units still owed.' }) pendingTotal!: number;
  @ApiProperty({ description: 'In stock at the campus now.' }) onHand!: number;
  @ApiProperty({ description: 'True when what is owed is more than is in stock, so the screen can warn.' }) short!: boolean;
}

export class SheetCell {
  @ApiProperty({ format: 'uuid' }) kitLineId!: string;
  @ApiProperty({ description: 'The line’s quantity per person.' }) entitledQty!: number;
  @ApiProperty() handedQty!: number;
  @ApiProperty({ description: 'Entitled less handed, never below zero.' }) pendingQty!: number;
  @ApiProperty({ enum: COLLECTORS, nullable: true, type: String }) lastCollectedBy!: Collector | null;
  @ApiProperty({ type: String, nullable: true, description: 'Who collected the last hand-out: a name, or "self".' })
  lastCollectorName!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-11-13' }) lastHandedOn!: string | null;
  @ApiProperty({ description: 'Paise billed to the pupil’s fees for this line, across hand-outs not undone (S4-API-87).' })
  billedPaise!: number;
  @ApiProperty({ type: String, nullable: true, example: 'KIT/2627/00012', description: 'The invoice of the latest billed hand-out.' })
  invoiceNumber!: string | null;
}

export class HandoutCharge {
  @ApiProperty({ description: 'Units charged, at the price on the kit line when handed out.' }) qty!: number;
  @ApiProperty() unitPricePaise!: number;
  @ApiProperty({ description: 'qty x unitPricePaise, integer paise.' }) amountPaise!: number;
  @ApiProperty({ enum: ['billed', 'cancelled'], description: 'Cancelled when the hand-out was undone before payment.' })
  state!: 'billed' | 'cancelled';
  @ApiProperty({ format: 'uuid' }) invoiceId!: string;
  @ApiProperty({ example: 'INV/2627/00123' }) invoiceNumber!: string;
}

export class SheetRow {
  @ApiProperty({ type: HolderView }) holder!: HolderView;
  @ApiProperty({ type: String, nullable: true, description: 'A pupil’s section, or null for staff.' }) sectionName!: string | null;
  @ApiProperty({ type: [SheetCell], description: 'One per line, in the kit’s order.' }) cells!: SheetCell[];
  @ApiProperty({ description: 'Nothing left owed to this person.' }) complete!: boolean;
}

export class KitSheet {
  @ApiProperty({ format: 'uuid' }) kitId!: string;
  @ApiProperty() kitName!: string;
  @ApiProperty({ enum: ['class', 'staff'] }) forKind!: 'class' | 'staff';
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ type: String, nullable: true }) className!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'The section asked for, or the one a section kit is for.' })
  sectionName!: string | null;
  @ApiProperty({ type: String, nullable: true }) designation!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({ type: [SheetLine] }) lines!: SheetLine[];
  @ApiProperty({ type: [SheetRow] }) rows!: SheetRow[];
  @ApiProperty({ description: 'People on the sheet.' }) peopleCount!: number;
  @ApiProperty({ description: 'People with nothing owed.' }) completeCount!: number;
}

export class HandoutView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) kitId!: string;
  @ApiProperty() kitName!: string;
  @ApiProperty({ format: 'uuid' }) kitLineId!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty() itemName!: string;
  @ApiProperty({ example: 'piece' }) unit!: string;
  @ApiProperty({ enum: ITEM_KINDS }) itemKind!: ItemKind;
  @ApiProperty() qty!: number;
  @ApiProperty({ type: HolderView }) holder!: HolderView;
  @ApiProperty({ enum: COLLECTORS }) collectedBy!: Collector;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) guardianId!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Who collected it; null when the pupil or member of staff did.' })
  collectedByName!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Mother' }) collectedRelationship!: string | null;
  @ApiProperty({ example: '2026-11-13' }) handedOn!: string;
  @ApiProperty() handedBy!: string;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ enum: HANDOUT_STATES }) state!: HandoutState;
  @ApiProperty({ format: 'uuid', description: 'The S4-API-46 issue that moved the stock.' }) issueId!: string;
  @ApiProperty({ type: String, nullable: true, description: 'When a returnable is due back.' }) dueOn!: string | null;
  @ApiProperty({ type: String, nullable: true }) undoneOn!: string | null;
  @ApiProperty({ type: String, nullable: true }) undoneBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) undoReason!: string | null;
  @ApiProperty({
    type: HandoutCharge,
    nullable: true,
    description: 'What this hand-out put on the pupil’s fees (S4-API-87); null for a free line or staff.',
  })
  charge!: HandoutCharge | null;
}

export class HandoutList {
  @ApiProperty({ type: HolderView }) holder!: HolderView;
  @ApiProperty({ type: [HandoutView], description: 'Newest first, undone ones included and marked.' }) items!: HandoutView[];
}

export class ShortLine {
  @ApiProperty({ format: 'uuid' }) kitLineId!: string;
  @ApiProperty() itemName!: string;
  @ApiProperty({ description: 'How many were wanted.' }) wanted!: number;
  @ApiProperty({ description: 'In stock when the request ran.' }) available!: number;
  @ApiProperty({ description: 'How many were handed over regardless (partial only).' }) handed!: number;
}

export class HandoutResult {
  @ApiProperty({ enum: HANDOUT_STATUSES }) status!: HandoutStatus;
  @ApiProperty({ description: 'An earlier answer handed back for a retried key; no stock moved.' }) replayed!: boolean;
  @ApiProperty({ type: HolderView }) holder!: HolderView;
  @ApiProperty({ type: [HandoutView] }) handouts!: HandoutView[];
  @ApiProperty({ type: [ShortLine], description: 'Lines that stock could not cover in full. Empty unless partial.' }) short!: ShortLine[];
  @ApiProperty({ type: String, nullable: true, description: 'The sentence the audit carries.' }) summary!: string | null;
}

export class BulkHandoutResult {
  @ApiProperty({ type: [HandoutResult], description: 'One per pupil, in the sheet’s order.' }) results!: HandoutResult[];
  @ApiProperty() doneCount!: number;
  @ApiProperty() shortCount!: number;
  @ApiProperty() alreadyHadCount!: number;
}

export class PendingLine {
  @ApiProperty({ format: 'uuid' }) kitLineId!: string;
  @ApiProperty() itemName!: string;
  @ApiProperty() pendingQty!: number;
}

export class PendingPerson {
  @ApiProperty({ type: HolderView }) holder!: HolderView;
  @ApiProperty({ type: String, nullable: true }) sectionName!: string | null;
  @ApiProperty({ type: [PendingLine] }) lines!: PendingLine[];
}

export class PendingList {
  @ApiProperty({ format: 'uuid' }) kitId!: string;
  @ApiProperty() kitName!: string;
  @ApiProperty({ type: [PendingPerson] }) items!: PendingPerson[];
}
