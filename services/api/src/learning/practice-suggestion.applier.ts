import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { ProposalAppliers } from '../ai/proposal-applier';
import type { Applied, DecisionContext, ProposalApplier } from '../ai/proposal-applier';
import { PracticeService } from './practice.service';

/**
 * A 'practice' proposal (0074): a practice set suggested for one pupil.
 *
 * Decided by smart_lms W - authoring content for the class - and, inside
 * PracticeService, exams_grading R, because the questions carry answer keys.
 * Reached as the pupil is, through the decider's smart_lms grants.
 *
 * Never stale: confirming writes a new set and overwrites nothing, and the
 * questions are checked against the bank again as it is applied - a question
 * retired since the model chose it refuses the whole suggestion.
 */
@Injectable()
export class PracticeSuggestionApplier implements ProposalApplier, OnModuleInit {
  readonly kind = 'practice';
  readonly module = 'smart_lms';

  constructor(
    private readonly appliers: ProposalAppliers,
    private readonly practice: PracticeService,
  ) {}

  onModuleInit(): void {
    this.appliers.register(this);
  }

  reach(client: PoolClient, context: DecisionContext): Promise<void> {
    return this.practice.suggestionReach(context.tenantId, context.userId, client, context.proposal);
  }

  stale(): Promise<string | null> {
    return Promise.resolve(null);
  }

  apply(client: PoolClient, audit: AuditRecorder, context: DecisionContext): Promise<Applied> {
    return this.practice.applySuggestion(client, audit, context.userId, context.proposal);
  }
}
