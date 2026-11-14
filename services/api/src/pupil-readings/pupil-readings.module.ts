import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { ConsentModule } from '../consent/consent.module';
import { PupilReadingsController } from './pupil-readings.controller';
import { PupilReadingsService } from './pupil-readings.service';
import { ReadingApprovalApplier } from './reading-approval.applier';
import { ReadingSelfController } from './reading-self.controller';
import { ReadingSelfService } from './reading-self.service';
import { ReadingReviewController } from './reading-review.controller';
import { ReadingReviewService } from './reading-review.service';

/**
 * The AI reading of a pupil (S4-AI-11): the profile's card, Read again, and
 * the nightly run's activities (workflows/pupil-readings.*). And a teacher's
 * approval of each before a family sees it (S4-WEB-96): the review queue,
 * approve, edit then approve, drop, a class at once - and the 'reading'
 * kind's applier on the confirm path. And a family's own read of the
 * approved ones, for the parent app (S4-MOB-30).
 */
@Module({
  imports: [AiModule, ConsentModule],
  controllers: [PupilReadingsController, ReadingReviewController, ReadingSelfController],
  providers: [PupilReadingsService, ReadingReviewService, ReadingApprovalApplier, ReadingSelfService],
  exports: [PupilReadingsService],
})
export class PupilReadingsModule {}
