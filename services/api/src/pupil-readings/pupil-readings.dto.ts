import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/**
 * An AI reading of a pupil (S4-AI-11), as staff read it.
 *
 * The status is the human decision on the proposal, in the item's words:
 * draft until a teacher approves it (S4-WEB-96), which is the only way a
 * family ever sees it (S4-MOB-30).
 */
export const READING_STATUSES = ['draft', 'approved', 'edited_and_approved', 'dropped'] as const;
export type ReadingStatus = (typeof READING_STATUSES)[number];

export const FIGURE_AREAS = ['attendance', 'results', 'homework', 'practice', 'learning', 'awards'] as const;

export class ReadingFigureView {
  @ApiProperty({ example: 'attendance_30d' }) key!: string;
  @ApiProperty({ enum: FIGURE_AREAS }) area!: (typeof FIGURE_AREAS)[number];
  @ApiProperty({ example: 'Attendance, last 30 days' }) label!: string;
  @ApiProperty({ example: '93% (28 of 30 days marked); class 90%' }) value!: string;
}

export class ReadingPointView {
  @ApiProperty({ example: 'Mathematics is well above the class average.' }) point!: string;
  @ApiProperty({ type: [ReadingFigureView], description: 'The figures it rests on, as the school’s rows gave them.' })
  figures!: ReadingFigureView[];
}

export class ReadingStepView {
  @ApiProperty({ example: 'Agree a homework routine at home.' }) step!: string;
}

export class PupilReadingView {
  @ApiProperty({ format: 'uuid', description: 'The ai_proposal this reading is.' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ enum: READING_STATUSES }) status!: ReadingStatus;
  @ApiProperty({ enum: [true], description: 'Always true: written by a model, and shown as such.' })
  writtenWithAi!: true;
  @ApiProperty({ format: 'date-time', description: 'When the figures it was written from were read.' })
  asOf!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ enum: ['nightly', 'on_demand'] }) mode!: 'nightly' | 'on_demand';
  @ApiProperty() summary!: string;
  @ApiProperty({ type: [ReadingPointView] }) strengths!: ReadingPointView[];
  @ApiProperty({ type: [ReadingPointView] }) concerns!: ReadingPointView[];
  @ApiProperty({ type: [ReadingStepView] }) nextSteps!: ReadingStepView[];
  @ApiProperty({ type: [ReadingFigureView], description: 'Every figure the model was given.' })
  figures!: ReadingFigureView[];
  @ApiProperty({ example: 'anthropic/claude-sonnet-5-5' }) model!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Who approved or dropped it.' })
  decidedBy!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) decidedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Why it was dropped, or the note on approving.' })
  decisionReason!: string | null;
}

export class ReadingAddonState {
  @ApiProperty({ description: 'The school’s Claude add-on is switched on now.' }) enabled!: boolean;
  @ApiProperty({ description: 'This month’s Claude spend has reached the school’s cap.' }) capReached!: boolean;
}

export class PupilReadings {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({
    enum: ['granted', 'withdrawn', 'none'],
    description: 'The pupil’s ai_performance_analysis consent as it stands (ADR-0018).',
  })
  consent!: 'granted' | 'withdrawn' | 'none';
  @ApiProperty({ type: ReadingAddonState }) addon!: ReadingAddonState;
  @ApiProperty({ description: 'Whether Read again would be taken now: consent in force and the add-on on.' })
  canRead!: boolean;
  @ApiProperty({
    type: [PupilReadingView],
    description: 'Newest first, drafts included; a reading replaced before anybody decided it is left out.',
  })
  items!: PupilReadingView[];
}

export class PupilReadingQuery {
  @ApiProperty({ required: false, minimum: 1, maximum: 20, default: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}
