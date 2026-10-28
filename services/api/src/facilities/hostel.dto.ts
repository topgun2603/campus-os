import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const toNumber = ({ value }: { value: unknown }) => (value === undefined ? undefined : Number(value));

export const BLOCK_KINDS = ['boys', 'girls', 'mixed'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const BED_STATUSES = ['active', 'retired'] as const;
export type BedStatus = (typeof BED_STATUSES)[number];

const SENSITIVE =
  'Who sleeps in which bed is child-safety data: it is read only with the hostel permission and only ' +
  'at the campuses the caller’s grants reach. A parent holds no hostel cell and sees none of it.';

// ------------------------------------------------------------------ queries

export class HostelCampusQuery {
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

export class HostelPupilQuery extends HostelCampusQuery {
  @ApiPropertyOptional({ example: 'ishita', description: 'Matches a name or an admission number, in any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;

  @ApiPropertyOptional({ description: 'Only pupils who hold no bed now.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  unallottedOnly?: boolean;

  @ApiPropertyOptional({ example: 10, default: 10, maximum: 25 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(25)
  pageSize?: number;
}

export class BlockParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() blockId!: string;
}
export class RoomParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() roomId!: string;
}
export class BedParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() bedId!: string;
}
export class AllotmentParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() allotmentId!: string;
}

// ----------------------------------------------------------------- answers

export class Occupant {
  @ApiProperty({ format: 'uuid' }) allotmentId!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ example: 'Ishita Sharma' }) name!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Grade 8 A', description: 'The pupil’s class and section.' })
  label!: string | null;
  @ApiProperty({ example: '2026-10-01' }) allottedOn!: string;
}

export class BedView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'B1' }) label!: string;
  @ApiProperty({ enum: BED_STATUSES }) status!: BedStatus;
  @ApiProperty({
    enum: ['free', 'occupied', 'maintenance', 'retired'],
    description:
      'What the grid draws: occupied (green), free (outline), maintenance (peach: the room has an open job that ' +
      'closes it) or retired.',
  })
  state!: 'free' | 'occupied' | 'maintenance' | 'retired';
  @ApiProperty({ type: Occupant, nullable: true, description: SENSITIVE }) occupant!: Occupant | null;
}

export class RoomView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: '204' }) label!: string;
  @ApiProperty({ example: 2 }) floor!: number;
  @ApiProperty({ description: 'An open maintenance job closes this room: no bed in it can be allotted.' })
  inMaintenance!: boolean;
  @ApiProperty({ type: [BedView] }) beds!: BedView[];
}

export class BlockView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'Boys’ hostel, block A' }) name!: string;
  @ApiProperty({ enum: BLOCK_KINDS }) kind!: BlockKind;
  @ApiProperty({ type: [RoomView] }) rooms!: RoomView[];
}

export class HostelTotals {
  @ApiProperty({ example: 120, description: 'Beds not retired.' }) beds!: number;
  @ApiProperty({ example: 96 }) occupied!: number;
  @ApiProperty({ example: 18, description: 'Free beds that can be allotted now.' }) free!: number;
  @ApiProperty({ example: 6, description: 'Beds in rooms an open job has closed.' }) maintenance!: number;
}

export class HostelGrid {
  @ApiProperty({ type: HostelTotals }) totals!: HostelTotals;
  @ApiProperty({ type: [BlockView] }) blocks!: BlockView[];
}

export class HostelPupil {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Ishita Sharma' }) name!: string;
  @ApiProperty({ example: 'ADM-1' }) admissionNo!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Grade 8 A' }) label!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'female', description: 'As the school recorded it.' })
  gender!: string | null;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ description: 'The pupil holds a bed now.' }) allotted!: boolean;
}

export class HostelPupilList {
  @ApiProperty({ type: [HostelPupil] }) items!: HostelPupil[];
}

export class AllotmentView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) bedId!: string;
  @ApiProperty({ example: 'Block A / 204 / B1' }) bedLabel!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ example: 'Ishita Sharma' }) studentName!: string;
  @ApiProperty({ example: '2026-10-01' }) allottedOn!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-10-28' }) vacatedOn!: string | null;
  @ApiProperty({ type: String, nullable: true }) vacateNote!: string | null;
}

// ---------------------------------------------------------------- writing

export class CreateBlock {
  @ApiProperty({ format: 'uuid', description: 'The campus this block stands on.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'Boys’ hostel, block A' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ enum: BLOCK_KINDS, description: 'boys and girls take only that gender; mixed takes any.' })
  @IsIn(BLOCK_KINDS)
  kind!: BlockKind;
}

export class CreateRoom {
  @ApiProperty({ example: '204' })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  label!: string;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsInt()
  @Min(-2)
  @Max(50)
  floor!: number;

  @ApiProperty({ type: [String], example: ['B1', 'B2', 'B3', 'B4'], description: 'The beds in the room, by label.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(40, { each: true })
  beds!: string[];
}

export class AddBeds {
  @ApiProperty({ type: [String], example: ['B5'] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(40, { each: true })
  beds!: string[];
}

export class AllotBed {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  bedId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;
}

export class VacateBed {
  @ApiPropertyOptional({ example: 'Moved to a day scholar', description: 'Why; kept on the allotment and the audit trail.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}
