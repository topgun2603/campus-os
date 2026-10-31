import { Module } from '@nestjs/common';
import { OpenLearningModule } from '../open/open.module';
import { MarketAnalyticsController } from './analytics.controller';
import { MarketAnalyticsService } from './analytics.service';
import { PlatformBrandsController, PublicBrandController } from './brands.controller';
import { BrandsService, dnsTxtLookup, TXT_LOOKUP } from './brands.service';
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
  controllers: [
    MarketController,
    PurchaseReviewController,
    CreatorReviewsController,
    PlatformReviewsController,
    MarketAnalyticsController,
    PlatformBrandsController,
    PublicBrandController,
  ],
  // The TXT lookup is the real resolver here; a test overrides the provider.
  providers: [
    MarketService,
    ReviewsService,
    MarketAnalyticsService,
    BrandsService,
    { provide: TXT_LOOKUP, useFactory: dnsTxtLookup },
  ],
})
export class MarketModule {}
