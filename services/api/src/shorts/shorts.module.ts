import { Module } from '@nestjs/common';
import { LearningModule } from '../learning/learning.module';
import { BrandsModule } from '../market/brands.module';
import { OpenLearningModule } from '../open/open.module';
import { ShortsController } from './shorts.controller';
import { ShortReportController, ShortsFeedController, ShortsReviewController } from './shorts-market.controller';
import { ShortsMarketService } from './shorts-market.service';
import { VideoModule } from '../video/video.module';
import { ShortsService } from './shorts.service';

/** Shorts (ADR-0024): a creator's free vertical clips, on the lesson video pipeline. */
@Module({
  imports: [LearningModule, OpenLearningModule, VideoModule, BrandsModule],
  controllers: [ShortsController, ShortsReviewController, ShortsFeedController, ShortReportController],
  providers: [ShortsService, ShortsMarketService],
  exports: [ShortsService],
})
export class ShortsModule {}
