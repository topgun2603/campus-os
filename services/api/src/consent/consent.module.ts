import { Module } from '@nestjs/common';
import { ConsentController } from './consent.controller';
import { AnswerSheetRetentionModule } from '../exams/answer-sheet-retention';
import { PupilConsentService } from './consent.service';

/**
 * Consent evidence (S4-API-06, ADR-0018): the school records what its pupils'
 * guardians agreed to, and processing that needs consent asks
 * PupilConsentService.require before it runs. A withdrawal of consent to AI
 * reading purges that pupil's scanned answer sheets at once (S4-API-20).
 */
@Module({
  imports: [AnswerSheetRetentionModule],
  controllers: [ConsentController],
  providers: [PupilConsentService],
  exports: [PupilConsentService],
})
export class ConsentModule {}
