import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** The five competencies, in the order the screen draws them. */
export const COMPETENCIES = [
  'subject_knowledge',
  'lesson_delivery',
  'assessment_feedback',
  'student_care',
  'professionalism',
] as const;
export type Competency = (typeof COMPETENCIES)[number];

export const CYCLE_STATUSES = ['open', 'finalised'] as const;
export type CycleStatus = (typeof CYCLE_STATUSES)[number];

export const EVIDENCE_KEYS = ['attendance_on_time', 'homework_set', 'homework_checked', 'marks_on_time'] as const;
export type EvidenceKey = (typeof EVIDENCE_KEYS)[number];

// ------------------------------------------------------------------ queries

export class AppraisalListQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'One campus.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: ['all', ...CYCLE_STATUSES], default: 'all' })
  @IsOptional()
  @IsIn(['all', ...CYCLE_STATUSES])
  status?: 'all' | CycleStatus;
}

export class AppraisalOptionsQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'One campus.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class CycleParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() cycleId!: string;
}

export class ScoreParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() cycleId!: string;
  @ApiProperty({ enum: COMPETENCIES }) @IsIn(COMPETENCIES) competency!: Competency;
}

// ------------------------------------------------------------------- views

export class EvidenceItem {
  @ApiProperty({ enum: EVIDENCE_KEYS }) key!: EvidenceKey;
  @ApiProperty({ example: 41, description: 'How many met the standard.' }) count!: number;
  @ApiProperty({ example: 46, description: 'Out of how many. 0 means there was nothing to measure.' }) of!: number;
  @ApiProperty({
    example: 'attendance_mark: register sessions this teacher marked, synced by the end of the next day',
    description: 'The table and rule the figure is computed from. Evidence is never typed in.',
  })
  source!: string;
  @ApiPropertyOptional({
    example: 1,
    description:
      'marks_on_time only: submitted mark sheets carrying this teacher’s name but no recorded submitter. Left out of count and of; shown so the gap is visible.',
  })
  unattributed?: number;
}

export class EvidenceView {
  @ApiProperty({ type: [EvidenceItem] }) items!: EvidenceItem[];
  @ApiProperty({ description: 'False when the teacher has no login, so nothing in the ERP can be attributed to them.' })
  linked!: boolean;
  @ApiProperty({ example: '2026-10-28T09:30:00.000Z' }) computedAt!: string;
  @ApiProperty({ description: 'True once finalised: the figures as they stood then, no longer recomputed.' })
  frozen!: boolean;
}

export class ScoreView {
  @ApiProperty({ enum: COMPETENCIES }) competency!: Competency;
  @ApiProperty({ example: 4, minimum: 1, maximum: 5 }) score!: number;
  @ApiProperty({ type: String, nullable: true }) comment!: string | null;
  @ApiProperty({ example: 'Sunita Rao' }) scoredBy!: string;
  @ApiProperty() scoredAt!: string;
}

export class CycleSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) staffId!: string;
  @ApiProperty({ example: 'R. Iyer' }) teacherName!: string;
  @ApiProperty({ example: 'EMP-9' }) employeeNo!: string;
  @ApiProperty({ example: 'Annual appraisal 2026-27' }) title!: string;
  @ApiProperty({ example: '2026-04-01' }) periodStart!: string;
  @ApiProperty({ example: '2027-03-31' }) periodEnd!: string;
  @ApiProperty({ enum: CYCLE_STATUSES }) status!: CycleStatus;
  @ApiProperty({ example: 'Sunita Rao' }) appraiserName!: string;
  @ApiProperty({ example: 3, description: 'How many of the five competencies are scored.' }) scored!: number;
  @ApiProperty({ type: Number, nullable: true, example: 3.8, description: 'Set when finalised.' }) overallScore!: number | null;
  @ApiProperty() selfReviewed!: boolean;
  @ApiProperty() acknowledged!: boolean;
  @ApiProperty({ description: 'The caller is the teacher this appraisal is about.' }) isMine!: boolean;
}

export class CycleList {
  @ApiProperty({ type: [CycleSummary] }) items!: CycleSummary[];
}

export class CycleDetail extends CycleSummary {
  @ApiProperty({ type: String, nullable: true }) selfReview!: string | null;
  @ApiProperty({ type: String, nullable: true }) selfReviewedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) summary!: string | null;
  @ApiProperty({ type: String, nullable: true }) finalisedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) finalisedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) acknowledgedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) acknowledgement!: string | null;
  @ApiProperty({ type: [ScoreView] }) scores!: ScoreView[];
  @ApiProperty({ type: EvidenceView }) evidence!: EvidenceView;
  @ApiProperty({ description: 'The caller may write the self-review now (the teacher, while open).' }) canSelfReview!: boolean;
  @ApiProperty({ description: 'The caller may score the competencies now (the named appraiser, while open).' }) canScore!: boolean;
  @ApiProperty({ description: 'The caller may finalise now.' }) canFinalise!: boolean;
  @ApiProperty({ description: 'The caller may acknowledge now (the teacher, once finalised, once).' }) canAcknowledge!: boolean;
}

export class TeacherOption {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'R. Iyer' }) name!: string;
  @ApiProperty({ example: 'EMP-9' }) employeeNo!: string;
  @ApiProperty({ description: 'Has a login, so evidence can be attributed to them.' }) hasLogin!: boolean;
}

export class AppraiserOption {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty({ example: 'Sunita Rao' }) name!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Their campus; null for the whole school.' })
  branchId!: string | null;
}

export class AppraisalOptions {
  @ApiProperty({ type: [TeacherOption] }) teachers!: TeacherOption[];
  @ApiProperty({ type: [AppraiserOption] }) appraisers!: AppraiserOption[];
}

// ------------------------------------------------------------------ bodies

export class OpenCycle {
  @ApiProperty({ format: 'uuid', description: 'The teacher (a staff row).' }) @IsUUID() staffId!: string;

  @ApiProperty({ format: 'uuid', description: 'The appraiser: a login that holds appraisal W or A at the teacher’s campus.' })
  @IsUUID()
  appraiserUserId!: string;

  @ApiProperty({ example: 'Annual appraisal 2026-27' }) @IsString() @MinLength(1) @MaxLength(120) title!: string;

  @ApiProperty({ example: '2026-04-01' }) @IsISO8601({ strict: true }) periodStart!: string;
  @ApiProperty({ example: '2027-03-31' }) @IsISO8601({ strict: true }) periodEnd!: string;
}

export class SelfReview {
  @ApiProperty({ example: 'I moved unit tests to a rubric and ran two remedial weeks.' })
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  text!: string;
}

export class ScoreBody {
  @ApiProperty({ example: 4, minimum: 1, maximum: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  score!: number;

  @ApiPropertyOptional({ example: 'Explains difficult ideas with worked examples.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}

export class FinaliseBody {
  @ApiProperty({ example: 'A steady year. Marks entry is the one habit to tighten.' })
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  summary!: string;
}

export class AcknowledgeBody {
  @ApiPropertyOptional({ example: 'Read and understood.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}
