import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PRESETS } from './grading';

const PRESET_KEYS = PRESETS.map((p) => p.key);
const YEAR = /^[0-9]{4}-[0-9]{2}$/;

export class GradeBandInput {
  @ApiProperty({ example: 'A1' })
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  label!: string;

  @ApiProperty({ example: 91, description: 'Included: 91% is in this band.' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  minPct!: number;

  @ApiProperty({
    example: 100,
    description: 'Excluded - 91% is not in a band ending at 91 - except 100, which the top band includes.',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  maxPct!: number;

  @ApiPropertyOptional({ example: 10, type: Number, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  gradePoint?: number | null;

  @ApiProperty({ description: 'Whether a result in this band is a pass.' })
  @IsBoolean()
  passes!: boolean;

  @ApiPropertyOptional({ example: 'Outstanding' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  remark?: string;
}

export class GradeBand {
  @ApiProperty({ example: 'A1' }) label!: string;
  @ApiProperty({ example: 91 }) minPct!: number;
  @ApiProperty({ example: 100 }) maxPct!: number;
  @ApiProperty({ type: Number, nullable: true, example: 10 }) gradePoint!: number | null;
  @ApiProperty() passes!: boolean;
  @ApiProperty({ type: String, nullable: true }) remark!: string | null;
}

export class GradingScaleQuery {
  @ApiPropertyOptional({ example: '2026-27' })
  @IsOptional()
  @Matches(YEAR)
  academicYear?: string;

  @ApiPropertyOptional({ description: 'Include superseded and retired revisions.' })
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeEnded?: boolean;
}

/**
 * A new scale: from a preset, or from bands of the school's own. Exactly one.
 *
 * The year and the classes are what the scale is for, and are not revisable:
 * a scale for other classes is a different scale. Retire this one and write it.
 */
export class CreateGradingScale {
  @ApiProperty({ example: 'Secondary (CBSE)' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: '2026-27', description: 'The year it grades, as exams and classes carry it.' })
  @Matches(YEAR)
  academicYear!: string;

  @ApiPropertyOptional({
    example: 9,
    description:
      'The lowest class ordinal it grades (Grade 9 is 9). With maxClassOrdinal, a level; ' +
      'without both, the whole school. A level beats the school-wide scale.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  minClassOrdinal?: number;

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  maxClassOrdinal?: number;

  @ApiPropertyOptional({ enum: PRESET_KEYS, description: 'Clone a preset’s bands.' })
  @IsOptional()
  @IsIn(PRESET_KEYS)
  preset?: string;

  @ApiPropertyOptional({ type: [GradeBandInput] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => GradeBandInput)
  bands?: GradeBandInput[];
}

/** A new revision: the bands as the screen holds them, and why they changed. */
export class ReviseGradingScale {
  @ApiPropertyOptional({ example: 'Secondary (CBSE)' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiProperty({ type: [GradeBandInput] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => GradeBandInput)
  bands!: GradeBandInput[];

  @ApiProperty({ example: 'Board circular: A1 from 95% from this term.' })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}

export class GradingScaleView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ type: Number, nullable: true }) minClassOrdinal!: number | null;
  @ApiProperty({ type: Number, nullable: true }) maxClassOrdinal!: number | null;
  @ApiProperty({ type: [GradeBand], description: 'Top grade first.' }) bands!: GradeBand[];
  @ApiProperty({ type: String, nullable: true, example: 'cbse_9_point' }) preset!: string | null;
  @ApiProperty({ example: 1 }) revision!: number;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) supersedesId!: string | null;
  @ApiProperty({ enum: ['active', 'superseded', 'retired'] }) status!: string;
  @ApiProperty() createdBy!: string;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ type: String, nullable: true }) endedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) endedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) endReason!: string | null;
  @ApiProperty({
    description: 'Published mark sheets graded on this revision. They keep it whatever happens to the scale.',
  })
  publishedSheets!: number;
}

export class GradingPresetView {
  @ApiProperty({ example: 'cbse_9_point' }) key!: string;
  @ApiProperty() name!: string;
  @ApiProperty() description!: string;
  @ApiProperty({ type: [GradeBand] }) bands!: GradeBand[];
}

/** Which revision a sheet or a result is graded on. */
export class GradingScaleRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() revision!: number;
}
