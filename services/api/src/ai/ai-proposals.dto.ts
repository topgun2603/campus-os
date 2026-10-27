import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class ConfirmAiProposal {
  @ApiPropertyOptional({
    example: 'Checked against the sheet; the read is right.',
    description: 'Optional, kept with the decision.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectAiProposal {
  @ApiProperty({
    example: 'The model misread question 4; I will enter the mark myself.',
    description: 'Required. It is the training signal, and the answer to "why did the school ignore this".',
  })
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}

/** What confirming wrote. */
export class AiProposalApplied {
  @ApiProperty({ example: 'exam_mark', description: 'The kind of row the proposal became.' })
  entityType!: string;

  @ApiProperty({ format: 'uuid' })
  entityId!: string;

  @ApiProperty({ example: 'Mathematics (Term 1): 34 of 40 for Asha Menon, from a confirmed answer-sheet read' })
  summary!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'What the owning module’s screen needs to show the result.',
  })
  detail!: Record<string, unknown>;
}

export class AiProposalDecision {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['risk', 'paper', 'ocr', 'route', 'nudge', 'practice'] })
  kind!: string;

  @ApiProperty({ enum: ['proposed', 'accepted', 'rejected', 'superseded'] })
  status!: string;

  @ApiProperty({ example: 'exam_paper' })
  entityType!: string;

  @ApiProperty({ format: 'uuid' })
  entityId!: string;

  @ApiProperty({ example: 'fake/deterministic-1' })
  model!: string;

  @ApiProperty({ type: String, nullable: true, description: 'The named person who confirmed it.' })
  confirmedBy!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  confirmedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  rejectedBy!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  rejectedAt!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'The decider’s note or reason.' })
  reason!: string | null;

  @ApiProperty({
    format: 'date-time',
    description: 'After this a proposal can no longer be confirmed, only rejected. Per kind (0104).',
  })
  expiresAt!: string;

  @ApiProperty({ type: AiProposalApplied, nullable: true })
  applied!: AiProposalApplied | null;

  @ApiProperty({
    description:
      'True when this answer is a retried confirm: the proposal was already confirmed by the same ' +
      'person, and nothing was written again.',
  })
  replayed!: boolean;
}
