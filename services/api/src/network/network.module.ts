import { Module } from '@nestjs/common';
import { LearningModule } from '../learning/learning.module';
import { OpenLearningModule } from '../open/open.module';
import { PlatformGuard } from '../platform/platform.guard';
import { NetworkPlaybackService } from './network-playback.service';
import { NetworkReviewService } from './network-review.service';
import { NetworkStoreService } from './network-store.service';
import {
  NetworkListingController,
  NetworkReviewController,
  NetworkStoreController,
} from './network.controller';

/**
 * The network catalogue (S3-API-16, ADR-0014): a school offers a course to
 * learners with no school, we review it, and an open learner buys it from the
 * school.
 *
 * LearningModule for PurchasesService: a network sale is a course order in
 * the seller's tenant, opened by the same code as every other. OpenLearning
 * for the open tenant and its guard. PlatformGuard is provided here rather
 * than imported, because PlatformModule does not export it and needs nothing
 * but the database.
 */
@Module({
  imports: [LearningModule, OpenLearningModule],
  controllers: [NetworkListingController, NetworkReviewController, NetworkStoreController],
  providers: [NetworkReviewService, NetworkStoreService, NetworkPlaybackService, PlatformGuard],
})
export class NetworkModule {}
