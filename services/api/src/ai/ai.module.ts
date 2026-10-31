import { Module } from '@nestjs/common';
import { AiGatewayClient } from './ai-gateway.client';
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
 *
 * AiGatewayClient is how a module asks the AI service to propose something
 * (exams, for a drafted paper; fee-risk, for a fee reminder). Asking files a proposal; it decides nothing.
 */
@Module({
  providers: [AiProposalsService, ProposalAppliers, AiGatewayClient],
  exports: [AiProposalsService, ProposalAppliers, AiGatewayClient],
})
export class AiModule {}

/** Deciding a proposal. A school route; apart from AiModule so importers do not register it (S4-API-30). */
@Module({
  imports: [AiModule],
  controllers: [AiProposalsController],
})
export class AiRoutesModule {}
