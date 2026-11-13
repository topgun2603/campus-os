import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { COLLECTORS, type Collector } from './kit-handouts.dto';
import { HolderView, ITEM_KINDS, type ItemKind } from './inventory.dto';

/** One line of a kit, as the person it is for sees it: how many, how many came, how many are still to come. */
export class MyKitLine {
  @ApiProperty({ format: 'uuid' }) kitLineId!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty() itemName!: string;
  @ApiProperty({ example: 'piece' }) unit!: string;
  @ApiProperty({ enum: ITEM_KINDS }) itemKind!: ItemKind;
  @ApiProperty({ description: 'How many the kit gives.' }) entitledQty!: number;
  @ApiProperty({ description: 'How many have been handed over (undone hand-outs not counted).' }) receivedQty!: number;
  @ApiProperty({ description: 'entitledQty - receivedQty, never below 0.' }) pendingQty!: number;
  @ApiProperty() charged!: boolean;
  @ApiProperty({ type: Number, nullable: true, description: 'Integer paise per unit when charged.' }) pricePaise!: number | null;
  @ApiProperty({ enum: COLLECTORS, nullable: true, description: 'Who collected it the last time.' })
  lastCollectedBy!: Collector | null;
  @ApiProperty({ type: String, nullable: true }) lastCollectorName!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Mother' }) lastCollectorRelationship!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-11-13' }) lastHandedOn!: string | null;
}

export class MyKit {
  @ApiProperty({ format: 'uuid' }) kitId!: string;
  @ApiProperty({ example: 'Class 5 books' }) name!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Term 1' }) termName!: string | null;
  @ApiProperty({ type: [MyKitLine] }) @Type(() => MyKitLine) lines!: MyKitLine[];
  @ApiProperty({ description: 'Units still to come across the kit.' }) pendingQty!: number;
}

/** Something the person has: a returnable still with them, or a consumable they were given. */
export class MyHeldItem {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty() itemName!: string;
  @ApiProperty({ enum: ITEM_KINDS }) kind!: ItemKind;
  @ApiProperty({ example: 'piece' }) unit!: string;
  @ApiProperty() qty!: number;
  @ApiProperty({ description: 'Units of a returnable still to bring back. 0 for a consumable.' }) outstandingQty!: number;
  @ApiProperty({ example: '2026-11-13' }) issuedOn!: string;
  @ApiProperty({ type: String, nullable: true, example: '2027-03-31' }) dueOn!: string | null;
  @ApiProperty({ description: 'Still held past the due day.' }) overdue!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'The kit it came from, or null for a plain issue.' })
  kitName!: string | null;
}

/** A charged kit item: the amount and the invoice it was added to (S4-API-87). */
export class MyKitCharge {
  @ApiProperty({ format: 'uuid' }) handoutId!: string;
  @ApiProperty() kitName!: string;
  @ApiProperty() itemName!: string;
  @ApiProperty() qty!: number;
  @ApiProperty({ description: 'Integer paise.' }) amountPaise!: number;
  @ApiProperty({ format: 'uuid' }) invoiceId!: string;
  @ApiProperty({ example: 'INV/2627/00123' }) invoiceNumber!: string;
  @ApiProperty({ example: '2026-11-13' }) handedOn!: string;
}

export class MyKitItems {
  @ApiProperty({ type: HolderView }) holder!: HolderView;
  @ApiProperty({ type: String, nullable: true, example: '2026-27' }) academicYear!: string | null;
  @ApiProperty({ type: [MyKit], description: 'Every active kit the person is entitled to, line by line.' })
  @Type(() => MyKit)
  kits!: MyKit[];
  @ApiProperty({ type: [MyHeldItem], description: 'Returnables still held, and consumables given, newest first.' })
  @Type(() => MyHeldItem)
  held!: MyHeldItem[];
  @ApiProperty({ type: [MyKitCharge], description: 'Charged kit items billed to the pupil, newest first. Empty for staff.' })
  @Type(() => MyKitCharge)
  charges!: MyKitCharge[];
  @ApiProperty({ description: 'The sum of charges, integer paise.' }) chargedTotalPaise!: number;
}
