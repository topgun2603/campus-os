import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { EXAM_KINDS } from './exam-plans.dto';

export const COMPONENT_KINDS = ['exam', 'attendance', 'homework', 'manual'] as const;

/** "95% and over earns 5": one rung of an attendance ladder. */
export class AttendanceBand {
  @ApiProperty({ example: 95, description: 'The lowest attendance percentage on this rung.' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  minPct!: number;

  @ApiProperty({ example: 5 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  marks!: number;
}

export class AssessmentComponentInput {
  @ApiProperty({ example: 'Periodic tests' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  label!: string;

  @ApiProperty({ enum: COMPONENT_KINDS })
  @IsIn(COMPONENT_KINDS)
  kind!: string;

  @ApiProperty({ example: 5 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.5)
  @Max(1000)
  maxMarks!: number;

  @ApiPropertyOptional({ enum: EXAM_KINDS, description: 'exam: the kind of exam in the term that counts.' })
  @IsOptional()
  @IsIn(EXAM_KINDS)
  examKind?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'exam: one plan instead of a kind.' })
  @IsOptional()
  @IsUUID()
  examPlanId?: string;

  @ApiPropertyOptional({
    enum: ['average', 'best'],
    description: 'exam: several exams are averaged, or the best `bestCount` averaged.',
  })
  @IsOptional()
  @IsIn(['average', 'best'])
  combine?: string;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  bestCount?: number;

  @ApiPropertyOptional({ enum: ['bands', 'proportional'] })
  @IsOptional()
  @IsIn(['bands', 'proportional'])
  attendanceRule?: string;

  @ApiPropertyOptional({ type: [AttendanceBand], description: 'attendance with bands: highest first.' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => AttendanceBand)
  attendanceBands?: AttendanceBand[];

  @ApiPropertyOptional({ enum: ['completion', 'average'] })
  @IsOptional()
  @IsIn(['completion', 'average'])
  homeworkRule?: string;
}

/** A scheme, sent whole: the screen edits its components as one list. */
export class SaveAssessmentScheme {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  classId!: string;

  @ApiProperty({ format: 'uuid', description: 'A term of the class’s campus and year.' })
  @IsUUID()
  termId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'One subject’s own scheme; left out, the class default.' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiProperty({ type: [AssessmentComponentInput], description: 'In order.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AssessmentComponentInput)
  components!: AssessmentComponentInput[];
}

export class CopyAssessmentScheme {
  @ApiProperty({ type: [String], format: 'uuid', description: 'Classes of the same campus and year.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(60)
  @IsUUID(undefined, { each: true })
  classIds!: string[];
}

export class AssessmentSchemeQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  termId?: string;
}

export class AssessmentComponentView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() position!: number;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: COMPONENT_KINDS }) kind!: string;
  @ApiProperty() maxMarks!: number;
  @ApiProperty({ type: String, nullable: true, enum: EXAM_KINDS }) examKind!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) examPlanId!: string | null;
  @ApiProperty({ type: String, nullable: true, enum: ['average', 'best'] }) combine!: string | null;
  @ApiProperty({ type: Number, nullable: true }) bestCount!: number | null;
  @ApiProperty({ type: String, nullable: true, enum: ['bands', 'proportional'] }) attendanceRule!: string | null;
  @ApiProperty({ type: [AttendanceBand], nullable: true }) attendanceBands!: AttendanceBand[] | null;
  @ApiProperty({ type: String, nullable: true, enum: ['completion', 'average'] }) homeworkRule!: string | null;
}

export class AssessmentSchemeView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) classId!: string;
  @ApiProperty({ example: 'Grade 9' }) className!: string;
  @ApiProperty({ format: 'uuid' }) termId!: string;
  @ApiProperty({ example: 'Term 1' }) termName!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) subjectId!: string | null;
  @ApiProperty({ type: String, nullable: true }) subjectName!: string | null;
  @ApiProperty({ example: 100, description: 'The components’ maximums added up.' }) totalMarks!: number;
  @ApiProperty() updatedBy!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty({ type: [AssessmentComponentView] }) components!: AssessmentComponentView[];
}

export class AssessmentPreset {
  @ApiProperty({ example: 'cbse_9_10' }) key!: string;
  @ApiProperty({ example: 'CBSE 80 + 20 (classes 9-10, also used for 6-8)' }) name!: string;
  @ApiProperty() description!: string;
  @ApiProperty({ type: [AssessmentComponentInput] }) components!: AssessmentComponentInput[];
}
