import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { ConsentModule } from '../consent/consent.module';
import { PupilReadingsController } from './pupil-readings.controller';
import { PupilReadingsService } from './pupil-readings.service';

/**
 * The AI reading of a pupil (S4-AI-11): the profile's card, Read again, and
 * the nightly run's activities (workflows/pupil-readings.*).
 */
@Module({
  imports: [AiModule, ConsentModule],
  controllers: [PupilReadingsController],
  providers: [PupilReadingsService],
  exports: [PupilReadingsService],
})
export class PupilReadingsModule {}
