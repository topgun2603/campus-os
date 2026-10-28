import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** At most this many characters of content: about 50,000 tokens. */
export const LESSON_CONTENT_MAX = 200_000;

/**
 * Ask for notes and a quiz from a lesson's content. S4-AI-07.
 *
 * The content is one of three things: text the teacher typed, the text of a
 * document they hold (the console reads it out of the file), or the lesson's
 * own transcript - which the API reads, and which must already exist. Nothing
 * here turns audio into text.
 */
export class GenerateLessonNotes {
  @ApiProperty({
    enum: ['text', 'document', 'transcript'],
    description: 'Where the content comes from. transcript reads the lesson’s own captions or generated transcript.',
  })
  @IsIn(['text', 'document', 'transcript'])
  source!: 'text' | 'document' | 'transcript';

  @ApiPropertyOptional({
    description: 'The content, for text and document. Ignored for transcript. Blank is refused.',
    maxLength: LESSON_CONTENT_MAX,
  })
  @IsOptional()
  @IsString()
  @MaxLength(LESSON_CONTENT_MAX)
  text?: string;

  @ApiPropertyOptional({ example: 'Chapter 4 handout.pdf', description: 'The document the text came from.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  documentName?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['Quadratic Equations'],
    description:
      'The chapters notes and questions may be filed under. Empty: the model names them, and the ' +
      'quiz uses the notes’ chapters.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  chapters?: string[];

  @ApiPropertyOptional({ minimum: 1, maximum: 30, default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  questionCount?: number;

  @ApiPropertyOptional({ type: [String], enum: ['mcq', 'short'], default: ['mcq'] })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(2)
  @IsIn(['mcq', 'short'], { each: true })
  questionTypes?: ('mcq' | 'short')[];

  @ApiPropertyOptional({
    example: 'lesson-notes-01J9Z6',
    description: 'Makes a retried request answer with what was filed instead of paying again.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Matches(/^[A-Za-z0-9._:-]+$/)
  idempotencyKey?: string;
}

export class LessonDraftEvidence {
  @ApiProperty({ example: 'lesson_content' }) signal!: string;
  @ApiProperty() detail!: string;
}

export class LessonNotesSection {
  @ApiProperty({ example: 'Quadratic Equations' }) chapter!: string;
  @ApiProperty() heading!: string;
  @ApiProperty({ type: [String] }) points!: string[];
}

export class LessonNotesKeyTerm {
  @ApiProperty() term!: string;
  @ApiProperty() meaning!: string;
}

export class LessonQuizQuestion {
  @ApiProperty({ example: 'Quadratic Equations' }) chapter!: string;
  @ApiProperty({ enum: ['mcq', 'short'] }) questionType!: string;
  @ApiProperty({ enum: ['easy', 'medium', 'hard'] }) difficulty!: string;
  @ApiProperty({ example: 1 }) marks!: number;
  @ApiProperty() prompt!: string;
  @ApiProperty({ type: [String], description: 'Empty for a short answer.' }) options!: string[];
  @ApiProperty({ description: 'The correct option’s text, or a model answer.' }) answer!: string;
  @ApiProperty() explanation!: string;
}

/** One proposal, as the screen shows it. Nothing is committed. */
class LessonDraftBase {
  @ApiProperty({ format: 'uuid' }) proposalId!: string;
  @ApiProperty({ example: 'proposed' }) status!: string;
  @ApiProperty({ example: 'anthropic/claude-haiku-5-5' }) model!: string;
  @ApiProperty({ type: Number, nullable: true }) inputTokens!: number | null;
  @ApiProperty({ type: Number, nullable: true }) outputTokens!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'List price of the model call, US dollars.' })
  costUsd!: number | null;
  @ApiProperty({ type: [LessonDraftEvidence] }) evidence!: LessonDraftEvidence[];
}

export class LessonNotesDraft extends LessonDraftBase {
  @ApiProperty() title!: string;
  @ApiProperty() summary!: string;
  @ApiProperty({ type: [LessonNotesSection] }) sections!: LessonNotesSection[];
  @ApiProperty({ type: [LessonNotesKeyTerm] }) keyTerms!: LessonNotesKeyTerm[];
}

export class LessonQuizDraft extends LessonDraftBase {
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ type: [LessonQuizQuestion] }) questions!: LessonQuizQuestion[];
}

/**
 * Notes and a quiz from one lesson, unconfirmed. Two proposals.
 *
 * Confirm each through PATCH /v1/ai/proposals/{proposalId}/confirm. The notes
 * (smart_lms W) join the library pending the school's review; the quiz
 * (exams_grading W, reaching the subject) files its questions in the bank as
 * drafts, each approved on its own before any paper can use it.
 */
export class LessonNotesAndQuiz {
  @ApiProperty({ format: 'uuid' }) lessonId!: string;
  @ApiProperty({ description: 'True when an idempotency key matched what is already on file.' })
  replayed!: boolean;
  @ApiProperty({ type: LessonNotesDraft }) notes!: LessonNotesDraft;
  @ApiProperty({ type: LessonQuizDraft }) quiz!: LessonQuizDraft;
  @ApiProperty({ enum: [true], description: 'Always true: nothing is committed until a person confirms.' })
  confirmRequired!: true;
}
