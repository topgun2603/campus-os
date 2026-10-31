import { Module } from '@nestjs/common';
import { OpenLearningModule } from '../open/open.module';
import { MarketAnalyticsController } from './analytics.controller';
import { MarketAnalyticsService } from './analytics.service';
import { MarketController } from './market.controller';
import { MarketService } from './market.service';
import { CreatorReviewsController, PlatformReviewsController, PurchaseReviewController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

/**
 * The signed-out marketplace catalogue (S4-API-17, ADR-0020): browse, search,
 * categories and the course page, readable without signing in.
 */
@Module({
  imports: [OpenLearningModule],
  controllers: [MarketController, PurchaseReviewController, CreatorReviewsController, PlatformReviewsController, MarketAnalyticsController],
  providers: [MarketService, ReviewsService, MarketAnalyticsService],
})
export class MarketModule {}
