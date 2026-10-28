import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { ProposalAppliers } from '../ai/proposal-applier';
import type { Applied, DecisionContext, ProposalApplier } from '../ai/proposal-applier';
import { subjectReach } from './exam-reach';
import { ExamsService } from './exams.service';
import type { ModelQuestion } from './exams.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_HERE = 'No such proposal.';
const MAX_QUESTIONS = 30;

/**
 * A 'quiz' proposal: questions a model wrote from a lesson's content.
 * S4-AI-07; filed by the AI gateway's POST /v1/lessons/notes-quiz.
 *
 *   entity_type  'content_item', entity_id the lesson
 *   payload      { lessonId, subjectId, language, questions: [{ chapter,
 *                  questionType, difficulty, marks, prompt, options[], answer,
 *                  explanation }] }
 *
 * Confirming it is ExamsService.fileModelQuestions: every question into the
 * subject's bank as an 'ai_drafted' DRAFT naming the proposal. Not approved -
 * 0179 refuses that even from the owner - so each still needs a person who
 * signs off for the subject to approve it before a paper can draw it, and it
 * is embedded for retrieval only then.
 *
 * Decided by exams_grading W, the permission that writes the bank, and
 * reached as the bank is: a person who reaches the subject (subjectReach).
 * Out of reach reads like not there.
 */
@Injectable()
export class LessonQuizApplier implements ProposalApplier, OnModuleInit {
  readonly kind = 'quiz';
  readonly module = 'exams_grading';

  constructor(
    private readonly appliers: ProposalAppliers,
    private readonly exams: ExamsService,
  ) {}

  onModuleInit(): void {
    this.appliers.register(this);
  }

  async reach(client: PoolClient, context: DecisionContext): Promise<void> {
    const { proposal, userId } = context;
    if (proposal.entityType !== 'content_item') {
      throw new UnprocessableEntityException('A quiz is about a lesson. Reject it instead.');
    }
    const subjectId = proposal.payload['subjectId'];
    if (typeof subjectId !== 'string' || !UUID.test(subjectId)) throw new NotFoundException(NOT_HERE);
    const reach = await subjectReach(client, userId, subjectId);
    if (!reach?.reaches) throw new NotFoundException(NOT_HERE);
  }

  async stale(client: PoolClient, context: DecisionContext): Promise<string | null> {
    const { rows } = await client.query('SELECT 1 FROM subject WHERE id = $1', [
      context.proposal.payload['subjectId'],
    ]);
    return rows[0] ? null : 'The subject is no longer there.';
  }

  async apply(client: PoolClient, audit: AuditRecorder, context: DecisionContext): Promise<Applied> {
    const { proposal } = context;
    const quiz = readQuiz(proposal.payload, proposal.entityId);
    const filed = await this.exams.fileModelQuestions(
      client,
      audit,
      proposal.id,
      quiz.subjectId,
      quiz.medium,
      quiz.questions,
    );
    return {
      entityType: 'question_bank_item',
      entityId: filed.itemIds[0]!,
      summary: `${filed.itemIds.length} question(s) filed in the bank as drafts, each to be approved before use`,
      detail: {
        lessonId: proposal.entityId,
        subjectId: quiz.subjectId,
        itemIds: filed.itemIds,
        reviewState: 'draft',
      },
    };
  }
}

/**
 * The payload as bank questions, or a 422 the person can act on: reject it.
 *
 * The gateway validated this before filing it; the bank's owner validates it
 * again against the bank's own rules (0033's CHECKs), because the row is the
 * model's.
 */
function readQuiz(
  payload: Record<string, unknown>,
  lessonId: string,
): { subjectId: string; medium: string; questions: ModelQuestion[] } {
  const bad = (why: string): never => {
    throw new UnprocessableEntityException(`${why} Reject it instead.`);
  };
  if (payload['lessonId'] !== lessonId) bad('This quiz is for another lesson.');
  const subjectId = payload['subjectId'];
  if (typeof subjectId !== 'string' || !UUID.test(subjectId)) bad('This quiz names no subject.');
  const language = typeof payload['language'] === 'string' ? payload['language'].toLowerCase() : '';
  const medium = /^[a-z]{2}/.exec(language)?.[0] ?? 'en';
  const raw = payload['questions'];
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_QUESTIONS) bad('This quiz has no questions.');

  const text = (value: unknown, max: number): string | null =>
    typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null;

  const questions = (raw as unknown[]).map((item): ModelQuestion => {
    const q = (item ?? {}) as Record<string, unknown>;
    const chapter = text(q['chapter'], 200) ?? bad('A question in this quiz has no chapter.');
    const questionType = q['questionType'];
    if (questionType !== 'mcq' && questionType !== 'short') bad('A question in this quiz is of no known type.');
    const difficulty = q['difficulty'];
    if (difficulty !== 'easy' && difficulty !== 'medium' && difficulty !== 'hard') {
      bad('A question in this quiz has no difficulty.');
    }
    const marks = q['marks'];
    if (typeof marks !== 'number' || !Number.isInteger(marks) || marks < 1 || marks > 10) {
      bad('A question in this quiz has no whole number of marks.');
    }
    const prompt = text(q['prompt'], 4000) ?? bad('A question in this quiz has no text.');
    const answer = text(q['answer'], 2000) ?? bad('A question in this quiz has no answer.');
    const explanation = text(q['explanation'], 4000) ?? bad('A question in this quiz has no explanation.');
    const options = q['options'];
    if (!Array.isArray(options) || options.some((o) => typeof o !== 'string')) {
      bad('A question in this quiz has malformed options.');
    }
    const opts = (options as string[]).map((o) => o.trim());
    if (questionType === 'mcq' && (opts.length < 2 || opts.length > 6 || !opts.includes(answer))) {
      bad('A multiple-choice question in this quiz does not have its answer among two to six options.');
    }
    if (questionType === 'short' && opts.length) bad('A short-answer question in this quiz has options.');
    return {
      chapter,
      questionType: questionType as ModelQuestion['questionType'],
      difficulty: difficulty as ModelQuestion['difficulty'],
      marks: marks as number,
      prompt,
      options: opts,
      answer,
      explanation,
    };
  });
  return { subjectId: subjectId as string, medium, questions };
}
