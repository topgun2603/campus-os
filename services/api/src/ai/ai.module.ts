import { Module } from '@nestjs/common';
import { AiProposalsController } from './ai-proposals.controller';
import { AiProposalsService } from './ai-proposals.service';
import { ProposalAppliers } from './proposal-applier';

/**
 * The API's side of the AI boundary: deciding what a model proposed.
 *
 * The AI service (services/ai) files proposals and nothing else; this module
 * decides them and nothing else. It knows no target module: exams and
 * learning import it and register an applier for the kinds they own, so a
 * new kind is committed by the module that owns its rows, through that
 * module's own service.
 */
@Module({
  controllers: [AiProposalsController],
  providers: [AiProposalsService, ProposalAppliers],
  exports: [AiProposalsService, ProposalAppliers],
})
export class AiModule {}
