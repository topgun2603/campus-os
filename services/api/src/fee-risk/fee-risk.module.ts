import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { FeeNudgeApplier } from './fee-nudge.applier';
import { FeeRiskController } from './fee-risk.controller';
import { FeeRiskService } from './fee-risk.service';

/**
 * Fee-default risk and the nudge a model recommends (S4-AI-06).
 *
 * AiModule for the AI service client and the applier registry: a confirmed
 * nudge is queued through the notification outbox (global) by FeeNudgeApplier,
 * in the confirm route's transaction.
 */
@Module({
  imports: [AiModule],
  controllers: [FeeRiskController],
  providers: [FeeRiskService, FeeNudgeApplier],
})
export class FeeRiskModule {}
