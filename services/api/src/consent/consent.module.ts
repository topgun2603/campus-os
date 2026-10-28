import { Module } from '@nestjs/common';
import { ConsentController } from './consent.controller';
import { PupilConsentService } from './consent.service';

/**
 * Consent evidence (S4-API-06, ADR-0018): the school records what its pupils'
 * guardians agreed to, and processing that needs consent asks
 * PupilConsentService.require before it runs.
 */
@Module({
  controllers: [ConsentController],
  providers: [PupilConsentService],
  exports: [PupilConsentService],
})
export class ConsentModule {}
