import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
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
  ValidateNested,
} from 'class-validator';

export const HOLD_REASONS = ['fees_owing', 'detained', 'other'] as const;
export type HoldReason = (typeof HOLD_REASONS)[number];

export class PromotionBoardQuery {
  @ApiPropertyOptional({
    example: '2026-27',
    description: 'The year closing. The current academic year (April to March, India) when left out.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/, { message: 'year is an academic year, as 2026-27.' })
  year?: string;
}

export class PromotionSection {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'A' }) name!: string;
  @ApiProperty({ example: 'Grade 8 A' }) label!: string;
  @ApiProperty({ description: 'Enrolled children sitting in it now.' }) children!: number;
  @ApiProperty({ nullable: true, type: Number, description: 'Seats; null when the school set no cap.' })
  capacity!: number | null;
}

export class PromotionClass {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Grade 8' }) name!: string;
  @ApiProperty() ordinal!: number;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'Main campus' }) branchName!: string;
  @ApiProperty({ description: 'Enrolled children still in this class.' }) children!: number;
  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'Of them, how many owe fees for this year. Null when this person may not read fees.',
  })
  owing!: number | null;
  @ApiProperty({ type: [PromotionSection] }) sections!: PromotionSection[];
}

export class PromotionBoard {
  @ApiProperty({ example: '2026-27' }) year!: string;
  @ApiProperty({ example: '2027-28' }) nextYear!: string;
  @ApiProperty({ type: [String], description: 'Years the school has classes for, and the one asked about.' })
  years!: string[];
  @ApiProperty({ description: 'Enrolled children in sections of the year closing.' }) waiting!: number;
  @ApiProperty({ description: 'Enrolled children already in sections of next year.' }) moved!: number;
  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'Children who owe fees for the year closing. Null when this person may not read fees.',
  })
  owing!: number | null;
  @ApiProperty({ type: [PromotionClass], description: 'The year closing, in the school’s own order.' })
  classes!: PromotionClass[];
  @ApiProperty({ type: [PromotionClass], description: 'Next year’s classes and their sections.' })
  nextClasses!: PromotionClass[];
}

export class PromotionChildrenQuery {
  @ApiPropertyOptional({ description: 'A name or an admission number.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'One section of this class.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({ description: 'Only the children who owe fees for this year.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  owing?: boolean;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 25, default: 25, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class PromotionChild {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() admissionNo!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty({ format: 'uuid' }) sectionId!: string;
  @ApiProperty({ example: 'Grade 8 A' }) sectionLabel!: string;
  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'Outstanding for this year, in paise. Null when this person may not read fees.',
  })
  owingPaise!: number | null;
}

export class PromotionChildrenPage {
  @ApiProperty({ type: [PromotionChild] }) items!: PromotionChild[];
  @ApiProperty({ description: 'Children matching the filters.' }) total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({
    type: [String],
    description: 'Every child of the class who owes fees, whatever the filters: what "hold back all who owe" acts on.',
  })
  owingIds!: string[];
}

export class SectionMapping {
  @ApiProperty({ format: 'uuid', description: 'A section of the class being promoted.' })
  @IsUUID()
  fromSectionId!: string;

  @ApiProperty({ format: 'uuid', description: 'A section of next year, on the same campus.' })
  @IsUUID()
  toSectionId!: string;
}

export class HeldChild {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiProperty({ enum: HOLD_REASONS })
  @IsIn(HOLD_REASONS)
  reason!: HoldReason;
}

export class PromotionPlanBody {
  @ApiProperty({ format: 'uuid', description: 'This year’s class.' })
  @IsUUID()
  classId!: string;

  @ApiProperty({
    type: [SectionMapping],
    description: 'Where each section goes. A section left out stays where it is, and the preview says so.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SectionMapping)
  mappings!: SectionMapping[];

  @ApiProperty({ type: [HeldChild], description: 'Named children who stay, and why.' })
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => HeldChild)
  holdBack!: HeldChild[];
}

export class PromotionMoveBody extends PromotionPlanBody {
  @ApiProperty({
    description:
      'The fingerprint the preview returned. If the children who would move are no longer the ones ' +
      'previewed, the move is refused rather than moving somebody nobody looked at.',
  })
  @IsString()
  @MaxLength(128)
  fingerprint!: string;
}

export class PromotionPreviewRow {
  @ApiProperty({ format: 'uuid' }) fromSectionId!: string;
  @ApiProperty({ example: 'Grade 8 A' }) fromLabel!: string;
  @ApiProperty({ format: 'uuid' }) toSectionId!: string;
  @ApiProperty({ example: 'Grade 9 A' }) toLabel!: string;
  @ApiProperty() moving!: number;
  @ApiProperty() held!: number;
}

export class PromotionTarget {
  @ApiProperty({ format: 'uuid' }) sectionId!: string;
  @ApiProperty({ example: 'Grade 9 A' }) label!: string;
  @ApiProperty({ description: 'Enrolled children there already.' }) already!: number;
  @ApiProperty({ description: 'How many this promotion would add.' }) arriving!: number;
  @ApiProperty({ nullable: true, type: Number }) capacity!: number | null;
  @ApiProperty({ description: 'More children than seats: the move is refused until this is settled.' })
  over!: boolean;
}

export class PromotionPreviewChild {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() admissionNo!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty({ example: 'Grade 8 A' }) fromLabel!: string;
  @ApiProperty({ nullable: true, type: String, example: 'Grade 9 A' }) toLabel!: string | null;
  @ApiProperty({ enum: ['moves', 'held', 'stays'], description: 'stays: their section was not mapped.' })
  outcome!: 'moves' | 'held' | 'stays';
  @ApiProperty({ nullable: true, enum: HOLD_REASONS, type: String }) reason!: HoldReason | null;
}

export class PromotionPreview {
  @ApiProperty({ format: 'uuid' }) classId!: string;
  @ApiProperty({ example: 'Grade 8' }) className!: string;
  @ApiProperty({ example: '2026-27' }) year!: string;
  @ApiProperty({ example: '2027-28' }) nextYear!: string;
  @ApiProperty() moving!: number;
  @ApiProperty() held!: number;
  @ApiProperty({ description: 'In a section nobody mapped.' }) staying!: number;
  @ApiProperty({ description: 'Suspended children: not enrolled, so not moved. They stay where they are.' })
  suspended!: number;
  @ApiProperty({ type: [PromotionPreviewRow] }) rows!: PromotionPreviewRow[];
  @ApiProperty({ type: [PromotionTarget] }) targets!: PromotionTarget[];
  @ApiProperty({ type: [PromotionPreviewChild] }) children!: PromotionPreviewChild[];
  @ApiProperty({ description: 'Send this back with the move.' }) fingerprint!: string;
}

export class PromotionResult {
  @ApiProperty({ format: 'uuid' }) classId!: string;
  @ApiProperty({ example: 'Grade 8' }) className!: string;
  @ApiProperty({ example: '2027-28' }) nextYear!: string;
  @ApiProperty() moved!: number;
  @ApiProperty() held!: number;
  @ApiProperty() staying!: number;
}
