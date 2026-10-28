import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { AiGatewayClient } from '../ai/ai-gateway.client';
import type { GatewayProposal, PaperDraftRequest } from '../ai/ai-gateway.client';
import { DatabaseService } from '../database/database.service';
import { paperReach, reachesPaper } from './exam-reach';
import { loadPaper, NOT_PERMITTED_EXAM } from './paper-context';
import type { GeneratePaper, PaperBlueprintMatch, PaperDraft, PaperDraftItem } from './paper-draft.dto';

/**
 * POST /v1/exams/papers/:id/generate - "Returns draft items + blueprint match,
 * unconfirmed". S4-AI-04.
 *
 * The API's half of drafting is reading: the paper, its blueprint, its locked
 * questions, in the caller's school and reach. The AI service does the rest -
 * the add-on, the bank, Claude - and files one ai_proposal of kind 'paper'.
 * Nothing here writes: no question reaches the paper until somebody confirms
 * the proposal (PaperDraftApplier). Asking again supersedes the undecided
 * draft before it, so a teacher who redraws does not leave a queue of drafts
 * for the HOD to wade through.
 */
@Injectable()
export class PaperGenerationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly gateway: AiGatewayClient,
  ) {}

  async generate(tenantId: string, userId: string, paperId: string, body: GeneratePaper): Promise<PaperDraft> {
    const ask = await this.db.withTenant(tenantId, async (client) => {
      const paper = await loadPaper(client, paperId);
      const reach = await paperReach(client, userId, paper);
      if (!reachesPaper(reach)) throw new ForbiddenException(NOT_PERMITTED_EXAM);
      if (paper.status !== 'draft') {
        throw new ConflictException(`This paper is ${paper.status}. Only a draft paper is redrawn.`);
      }

      const { rows: blueprint } = await client.query<{
        easy_pct: number;
        medium_pct: number;
        hard_pct: number;
        chapter_weightage: Record<string, number>;
        question_types: string[];
      }>(
        'SELECT easy_pct, medium_pct, hard_pct, chapter_weightage, question_types FROM exam_paper WHERE id = $1',
        [paper.id],
      );
      const { rows: items } = await client.query<{
        id: string;
        marks: number;
        locked: boolean;
        bank_item_id: string | null;
        chapter: string | null;
        difficulty: string | null;
      }>(
        `SELECT i.id, i.marks, i.locked, i.bank_item_id, q.chapter, q.difficulty
           FROM exam_paper_item i
           LEFT JOIN question_bank_item q ON q.id = i.bank_item_id
          WHERE i.paper_id = $1`,
        [paper.id],
      );
      const { rows: earlier } = await client.query<{ id: string }>(
        `SELECT id FROM ai_proposal
          WHERE kind = 'paper' AND entity_type = 'exam_paper' AND entity_id = $1 AND status = 'proposed'
          ORDER BY created_at DESC LIMIT 1`,
        [paper.id],
      );

      const bp = blueprint[0];
      if (!bp) throw new ForbiddenException(NOT_PERMITTED_EXAM);
      const request: PaperDraftRequest = {
        tenantId,
        branchId: paper.branchId,
        paperId: paper.id,
        subjectId: paper.subjectId,
        subjectName: paper.subjectName,
        blueprint: {
          totalMarks: paper.totalMarks,
          easyPct: bp.easy_pct,
          mediumPct: bp.medium_pct,
          hardPct: bp.hard_pct,
          chapterWeightage: Object.fromEntries(
            Object.entries(bp.chapter_weightage).map(([k, v]) => [k, Number(v)]),
          ),
          questionTypes: bp.question_types,
        },
        locked: items
          .filter((i) => i.locked)
          .map((i) => ({
            itemId: i.id,
            marks: i.marks,
            bankItemId: i.bank_item_id,
            chapter: i.chapter,
            difficulty: i.difficulty,
          })),
        itemIds: items.map((i) => i.id),
        requestedBy: userId,
        ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}),
        // On a replayed key the insert does nothing and supersedes nothing:
        // the gateway answers with the draft already on file.
        ...(earlier[0] ? { supersedes: earlier[0].id } : {}),
      };
      return request;
    });

    const { proposal, replayed } = await this.gateway.draftPaper(ask);
    return view(proposal, replayed);
  }
}

function view(p: GatewayProposal, replayed: boolean): PaperDraft {
  const payload = p.payload as {
    items?: Record<string, unknown>[];
    blueprintMatch?: Record<string, unknown>;
    fromBank?: number;
    generated?: number;
    retiredSkipped?: number;
  };
  const match = payload.blueprintMatch ?? {};
  const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);
  const blueprintMatch: PaperBlueprintMatch = {
    overallPct: num(match['overallPct']) ?? 0,
    difficultyPct: num(match['difficultyPct']) ?? 0,
    chapterPct: num(match['chapterPct']),
    chapterWorstGapPct: num(match['chapterWorstGapPct']),
    totalMarks: num(match['totalMarks']) ?? 0,
    itemMarks: num(match['itemMarks']) ?? 0,
  };
  const items: PaperDraftItem[] = (payload.items ?? []).map((i) => ({
    source: String(i['source']),
    bankItemId: typeof i['bankItemId'] === 'string' ? i['bankItemId'] : null,
    chapter: typeof i['chapter'] === 'string' ? i['chapter'] : null,
    difficulty: String(i['difficulty']),
    questionType: String(i['questionType']),
    marks: Number(i['marks']),
    prompt: typeof i['prompt'] === 'string' ? i['prompt'] : null,
    options: Array.isArray(i['options']) ? (i['options'] as string[]) : null,
    answerKey: typeof i['answerKey'] === 'string' ? i['answerKey'] : null,
    similarity: num(i['similarity']),
  }));
  return {
    proposalId: p.id,
    paperId: p.entityId,
    status: p.status,
    model: p.model,
    createdAt: p.createdAt,
    replayed,
    items,
    blueprintMatch,
    fromBank: payload.fromBank ?? 0,
    generated: payload.generated ?? 0,
    retiredSkipped: payload.retiredSkipped ?? 0,
    inputTokens: p.inputTokens ?? null,
    outputTokens: p.outputTokens ?? null,
    costUsd: p.costUsd ?? null,
    evidence: p.evidence.map((e) => ({
      signal: e.signal,
      detail: e.detail,
      entityType: e.entityType ?? null,
      entityId: e.entityId ?? null,
      weight: e.weight ?? null,
    })),
    confirmRequired: true,
  };
}
