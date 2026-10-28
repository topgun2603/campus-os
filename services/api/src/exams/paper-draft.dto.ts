import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/**
 * Ask for a drafted paper. S4-AI-04.
 *
 * Nothing to send but, optionally, an idempotency key: the blueprint, the
 * locked questions and the subject are the paper's, read by the API, and the
 * model is the school's add-on choice, read by the AI service. A retried
 * request with the same key answers with the draft already on file.
 */
export class GeneratePaper {
  @ApiPropertyOptional({
    example: 'paper-draft-01J9Z6',
    description: 'Makes a retried request answer with the first draft instead of paying for a second.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Matches(/^[A-Za-z0-9._:-]+$/)
  idempotencyKey?: string;
}

export class PaperDraftItem {
  @ApiProperty({ enum: ['bank', 'generated'], description: 'Drawn from the bank, or newly written by the model.' })
  source!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) bankItemId!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'The blueprint chapter it fills.' })
  chapter!: string | null;
  @ApiProperty({ enum: ['easy', 'medium', 'hard'] }) difficulty!: string;
  @ApiProperty({ enum: ['mcq', 'short', 'long', 'case'] }) questionType!: string;
  @ApiProperty({ example: 4 }) marks!: number;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The newly written question. Null for a bank item, whose text is in the bank.',
  })
  prompt!: string | null;
  @ApiProperty({ type: [String], nullable: true }) options!: string[] | null;
  @ApiProperty({ type: String, nullable: true }) answerKey!: string | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'How close the bank item is to the chapter, 0 to 1, where it has an embedding.',
  })
  similarity!: number | null;
}

export class PaperDraftEvidence {
  @ApiProperty({ example: 'bank_item', description: 'bank_item, bank_gap, blueprint_match or bank_skipped.' })
  signal!: string;
  @ApiProperty() detail!: string;
  @ApiProperty({ type: String, nullable: true }) entityType!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) entityId!: string | null;
  @ApiProperty({ type: Number, nullable: true }) weight!: number | null;
}

export class PaperBlueprintMatch {
  @ApiProperty({ example: 96, description: 'The prototype’s “Blueprint match: 96%”.' })
  overallPct!: number;
  @ApiProperty({ example: 98 }) difficultyPct!: number;
  @ApiProperty({ type: Number, nullable: true, example: 95 }) chapterPct!: number | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 2,
    description: 'The furthest any chapter is from its weightage, in points: “within 2%”.',
  })
  chapterWorstGapPct!: number | null;
  @ApiProperty({ example: 80 }) totalMarks!: number;
  @ApiProperty({ example: 80, description: 'The draft and the locked questions together.' })
  itemMarks!: number;
}

/**
 * A drafted paper, unconfirmed. The handoff: "Returns draft items + blueprint
 * match, unconfirmed".
 *
 * Nothing is on the paper yet. A person confirms the draft through PATCH
 * /v1/ai/proposals/{proposalId}/confirm, under that route's rules, and only
 * then do these questions replace the paper's unlocked ones.
 */
export class PaperDraft {
  @ApiProperty({ format: 'uuid' }) proposalId!: string;
  @ApiProperty({ format: 'uuid' }) paperId!: string;
  @ApiProperty({ example: 'proposed' }) status!: string;
  @ApiProperty({ example: 'anthropic/claude-sonnet-5-5', description: 'The model that wrote the new items.' })
  model!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ description: 'True when an idempotency key matched a draft already on file.' })
  replayed!: boolean;
  @ApiProperty({ type: [PaperDraftItem] }) items!: PaperDraftItem[];
  @ApiProperty({ type: PaperBlueprintMatch }) blueprintMatch!: PaperBlueprintMatch;
  @ApiProperty({ example: 22 }) fromBank!: number;
  @ApiProperty({ example: 8, description: 'Newly written: flagged for closer review.' }) generated!: number;
  @ApiProperty({ example: 5, description: 'Retired or poorly discriminating bank items left out.' })
  retiredSkipped!: number;
  @ApiProperty({ type: Number, nullable: true }) inputTokens!: number | null;
  @ApiProperty({ type: Number, nullable: true }) outputTokens!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'List price of the model call, US dollars.' })
  costUsd!: number | null;
  @ApiProperty({ type: [PaperDraftEvidence] }) evidence!: PaperDraftEvidence[];
  @ApiProperty({ enum: [true], description: 'Always true: nothing is committed until a person confirms.' })
  confirmRequired!: true;
}
