import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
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

/** Which internal sheet: a section's, for a subject and a term. */
export class InternalSheetQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  sectionId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  subjectId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  termId!: string;
}

export const ENTRY_ACTIONS = ['confirm', 'override', 'enter', 'clear'] as const;

export class InternalEntry {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  componentId!: string;

  @ApiProperty({
    enum: ENTRY_ACTIONS,
    description:
      'confirm: keep the calculated figure, frozen with its inputs. override: a figure of your own ' +
      'instead of the calculated one, with a reason. enter: a manual component’s mark. clear: remove it.',
  })
  @IsIn(ENTRY_ACTIONS)
  action!: string;

  @ApiPropertyOptional({ example: 4 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  value?: number;

  @ApiPropertyOptional({ example: 'Medical leave for two weeks in July' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class SaveInternalMarks extends InternalSheetQuery {
  @ApiProperty({ type: [InternalEntry], description: 'All or nothing.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => InternalEntry)
  entries!: InternalEntry[];
}

export class RecallInternalSheet extends InternalSheetQuery {
  @ApiProperty({ example: 'Homework for July was entered late' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class InternalCalculation {
  @ApiProperty({ type: Number, nullable: true, example: 4, description: 'Null when it cannot be worked out.' })
  value!: number | null;
  @ApiProperty({
    type: Object,
    nullable: true,
    example: { daysPresent: 172, daysMarked: 180, pct: 95.56 },
    description: 'What the figure came from.',
  })
  inputs!: Record<string, unknown> | null;
  @ApiProperty({ type: String, nullable: true, example: 'No attendance was taken for this child in the term.' })
  note!: string | null;
}

export class InternalCell {
  @ApiProperty({ format: 'uuid' }) componentId!: string;
  @ApiProperty({ type: Number, nullable: true, description: 'The mark kept on the sheet.' }) value!: number | null;
  @ApiProperty({ type: String, nullable: true, enum: ['calculated', 'override', 'manual'] }) source!: string | null;
  @ApiProperty({ type: Object, nullable: true, description: 'The inputs frozen with a kept calculated mark.' })
  inputs!: Record<string, unknown> | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: String, nullable: true }) enteredBy!: string | null;
  @ApiProperty({ type: InternalCalculation, nullable: true, description: 'For a calculated component: the figure now.' })
  calculated!: InternalCalculation | null;
  @ApiProperty({ description: 'A kept calculated mark differs from the figure now: the register or homework changed.' })
  changedSince!: boolean;
}

export class InternalRow {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() studentName!: string;
  @ApiProperty() admissionNo!: string;
  @ApiProperty({ type: [InternalCell] }) cells!: InternalCell[];
  @ApiProperty({ description: 'The kept marks added up.' }) total!: number;
  @ApiProperty({ description: 'Every component has a kept mark.' }) complete!: boolean;
}

export class InternalComponent {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: ['attendance', 'homework', 'manual'] }) kind!: string;
  @ApiProperty() maxMarks!: number;
  @ApiProperty({ type: String, nullable: true, example: 'bands' }) rule!: string | null;
}

export class InternalSheetView {
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Null until the first mark is kept.' })
  sheetId!: string | null;
  @ApiProperty({ enum: ['entering', 'published'] }) status!: string;
  @ApiProperty({ format: 'uuid' }) schemeId!: string;
  @ApiProperty({ format: 'uuid' }) sectionId!: string;
  @ApiProperty({ example: 'Grade 9-A' }) sectionName!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ example: 'Science' }) subjectName!: string;
  @ApiProperty({ format: 'uuid' }) termId!: string;
  @ApiProperty({ example: 'Term 1' }) termName!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-04-01', description: 'Counting from.' })
  from!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-09-30', description: 'Counting to: the term’s end or today.' })
  to!: string | null;
  @ApiProperty({ type: [InternalComponent], description: 'The components on this sheet, in the scheme’s order.' })
  components!: InternalComponent[];
  @ApiProperty({
    type: [String],
    description: 'Exam components of the scheme, which come from exam marks and are not entered here.',
  })
  fromExams!: string[];
  @ApiProperty({ type: String, nullable: true }) publishedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) publishedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) reopenedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) reopenReason!: string | null;
  @ApiProperty() reopenCount!: number;
  @ApiProperty({ description: 'The caller may change marks on it now.' }) writable!: boolean;
  @ApiProperty({ type: [InternalRow] }) rows!: InternalRow[];
}
