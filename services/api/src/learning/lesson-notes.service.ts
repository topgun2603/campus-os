import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { AiGatewayClient } from '../ai/ai-gateway.client';
import type { GatewayProposal, LessonNotesRequest } from '../ai/ai-gateway.client';
import { DatabaseService } from '../database/database.service';
import { LibraryService } from './library.service';
import type {
  GenerateLessonNotes,
  LessonDraftEvidence,
  LessonNotesAndQuiz,
  LessonNotesDraft,
  LessonQuizDraft,
} from './lesson-notes.dto';

/**
 * POST /v1/learning/content/:id/notes-quiz - notes and a quiz from a lesson's
 * content, unconfirmed. S4-AI-07.
 *
 * The API's half is reading: the lesson, in the caller's school and in what
 * they may see (LibraryService.get - another school's lesson, and one they
 * may not see, are both 404), its subject, and the content: the text the
 * teacher sent, or the lesson's own transcript. The AI service does the rest
 * - the add-on and its cap, Claude, the schema - and files two proposals.
 * Nothing here writes. Asking again supersedes the undecided notes and quiz
 * before it, so a teacher who asks twice leaves one pair to decide.
 *
 * CONSENT. A lesson's content is teaching material: the teacher's words, a
 * handout, a recording's transcript. It is not a pupil's data, so ADR 0018's
 * consent record is not consulted, as it is not for paper drafting (ADR
 * 0016). The prompt tells the model to leave out anything that names a pupil.
 */
@Injectable()
export class LessonNotesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly library: LibraryService,
    private readonly gateway: AiGatewayClient,
  ) {}

  async generate(
    tenantId: string,
    userId: string,
    lessonId: string,
    body: GenerateLessonNotes,
  ): Promise<LessonNotesAndQuiz> {
    const lesson = await this.library.get(tenantId, userId, lessonId);
    if (!lesson.subjectId) {
      throw new UnprocessableEntityException(
        'This lesson has no subject. Give it one first: the quiz’s questions are filed in that subject’s bank.',
      );
    }
    const subjectId = lesson.subjectId;

    const ask = await this.db.withTenant(tenantId, async (client) => {
      const { rows: subject } = await client.query<{ name: string }>('SELECT name FROM subject WHERE id = $1', [
        subjectId,
      ]);
      if (!subject[0]) {
        throw new UnprocessableEntityException('This lesson’s subject is no longer there. Give it another.');
      }

      let content = body.text ?? '';
      if (body.source === 'transcript') {
        const { rows } = await client.query<{ text: string | null }>(
          `SELECT coalesce(
                    (SELECT v.transcript_text FROM content_video v WHERE v.content_item_id = $1),
                    (SELECT string_agg(c.body, E'\n' ORDER BY c.starts_at_ms)
                       FROM content_transcript_cue c WHERE c.content_item_id = $1)) AS text`,
          [lessonId],
        );
        content = rows[0]?.text ?? '';
        if (!content.trim()) {
          throw new UnprocessableEntityException(
            'This lesson has no transcript yet. Paste the lesson’s text instead: nothing here ' +
              'transcribes audio.',
          );
        }
      }
      if (!content.trim()) {
        throw new UnprocessableEntityException(
          'There is no content to make notes from. Paste the lesson’s text or a document’s text.',
        );
      }

      const { rows: earlier } = await client.query<{ id: string; kind: string }>(
        `SELECT DISTINCT ON (kind) id, kind FROM ai_proposal
          WHERE kind IN ('notes', 'quiz') AND entity_type = 'content_item' AND entity_id = $1
            AND status = 'proposed'
          ORDER BY kind, created_at DESC`,
        [lessonId],
      );
      const earlierOf = (kind: string): string | undefined => earlier.find((p) => p.kind === kind)?.id;

      const request: LessonNotesRequest = {
        tenantId,
        branchId: lesson.branchId ?? null,
        lessonId,
        subjectId,
        subjectName: subject[0].name,
        lessonTitle: lesson.title.slice(0, 300),
        language: lesson.language,
        source: body.source,
        ...(body.source === 'document' && body.documentName ? { documentName: body.documentName } : {}),
        content: content.slice(0, 200_000),
        chapters: body.chapters ?? [],
        questionCount: body.questionCount ?? 10,
        questionTypes: body.questionTypes ?? ['mcq'],
        requestedBy: userId,
        ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}),
        ...(earlierOf('notes') ? { supersedesNotes: earlierOf('notes') } : {}),
        ...(earlierOf('quiz') ? { supersedesQuiz: earlierOf('quiz') } : {}),
      };
      return request;
    });

    const { notes, quiz, replayed } = await this.gateway.lessonNotes(ask);
    return { lessonId, replayed, notes: notesView(notes), quiz: quizView(quiz), confirmRequired: true };
  }
}

function base(p: GatewayProposal): {
  proposalId: string;
  status: string;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  evidence: LessonDraftEvidence[];
} {
  return {
    proposalId: p.id,
    status: p.status,
    model: p.model,
    inputTokens: p.inputTokens ?? null,
    outputTokens: p.outputTokens ?? null,
    costUsd: p.costUsd ?? null,
    evidence: p.evidence.map((e) => ({ signal: e.signal, detail: e.detail })),
  };
}

function notesView(p: GatewayProposal): LessonNotesDraft {
  const payload = p.payload as Partial<
    Pick<LessonNotesDraft, 'title' | 'summary' | 'sections' | 'keyTerms'>
  >;
  return {
    ...base(p),
    title: payload.title ?? '',
    summary: payload.summary ?? '',
    sections: payload.sections ?? [],
    keyTerms: payload.keyTerms ?? [],
  };
}

function quizView(p: GatewayProposal): LessonQuizDraft {
  const payload = p.payload as Partial<Pick<LessonQuizDraft, 'subjectId' | 'questions'>>;
  return { ...base(p), subjectId: payload.subjectId ?? '', questions: payload.questions ?? [] };
}
