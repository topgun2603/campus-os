import { AssignmentInboxService } from './assignment-inbox.service';
import { AssignmentInboxController, NetworkAssignmentsController } from './assignments.controller';
import { Module } from '@nestjs/common';
import { LearningModule } from '../learning/learning.module';
import { OpenLearningModule } from '../open/open.module';
import { PlatformPermissionGuard } from '../platform/platform-permission';
import { BrandsModule } from '../market/brands.module';
import { PlatformGuard } from '../platform/platform.guard';
import { PaymentsModule } from '../payments/payments.module';
import { CommissionInvoicesPlatformController, CommissionInvoiceSweepService } from './commission-invoices.controller';
import { CommissionRatesController } from './commission-rates.controller';
import { CommissionRatesService } from './commission-rates.service';
import { CourseReportController, MarketModerationController } from './moderation.controller';
import { ModerationService } from './moderation.service';
import { NetworkPlaybackService } from './network-playback.service';
import { CreatorDoubtsController, PlatformDoubtsController, PurchaseDoubtsController } from './doubts.controller';
import { DoubtsService } from './doubts.service';
import { NetworkPreviewService } from './network-preview.service';
import { NetworkRefundService } from './network-refund.service';
import { NetworkReviewService } from './network-review.service';
import { NetworkStoreService } from './network-store.service';
import {
  NetworkListingController,
  NetworkPreviewController,
  NetworkRefundDisputeController,
  NetworkReviewController,
  NetworkStoreController,
} from './network.controller';

/**
 * The network catalogue (S3-API-16, ADR-0014): a school offers a course to
 * learners with no school, we review it, and an open learner buys it from the
 * school - and, under S3-API-51, gets their money back.
 *
 * LearningModule for PurchasesService: a network sale is a course order in
 * the seller's tenant, opened and refunded by the same code as every other.
 * OpenLearning for the open tenant and its guard. PlatformGuard and
 * PlatformPermissionGuard are provided here rather than imported, because
 * PlatformModule does not export them and they need nothing but the database
 * and the (global) permission service.
 */
@Module({
  imports: [LearningModule, OpenLearningModule, PaymentsModule],
  providers: [
    CommissionInvoiceSweepService,
    NetworkReviewService,
    ModerationService,
    NetworkStoreService,
    NetworkPlaybackService,
    AssignmentInboxService,
    DoubtsService,
    NetworkPreviewService,
    NetworkRefundService,
    CommissionRatesService,
    PlatformGuard,
    PlatformPermissionGuard,
  ],
  exports: [
    CommissionInvoiceSweepService,
    NetworkReviewService,
    ModerationService,
    NetworkStoreService,
    NetworkPlaybackService,
    AssignmentInboxService,
    DoubtsService,
    NetworkPreviewService,
    NetworkRefundService,
    CommissionRatesService,
    PlatformGuard,
    PlatformPermissionGuard,
    LearningModule,
    OpenLearningModule,
    PaymentsModule,
  ],
})
export class NetworkModule {}

/**
 * Listing a course on the network and marking what its learners hand in.
 *
 * Shared by both APIs (S4-API-30): a school lists its course from the console,
 * a creator lists theirs from the creator studio, and both mark submissions.
 */
@Module({
  imports: [NetworkModule],
  controllers: [NetworkListingController, AssignmentInboxController],
})
export class NetworkSharedRoutesModule {}

/**
 * The open learner's store, playback, refunds, doubts and reports, and the
 * platform's review, moderation and commission desks over them. LMS routes:
 * learn-api serves them, and the school api stops once LMS_ON_LEARN_API is set.
 */
@Module({
  // BrandsModule: the open store scopes a white-label app's catalogue (S4-API-40).
  imports: [NetworkModule, BrandsModule],
  controllers: [
    NetworkReviewController,
    NetworkPreviewController,
    NetworkRefundDisputeController,
    NetworkStoreController,
    CourseReportController,
    MarketModerationController,
    CommissionRatesController,
    CommissionInvoicesPlatformController,
    NetworkAssignmentsController,
    PurchaseDoubtsController,
    CreatorDoubtsController,
    PlatformDoubtsController,
  ],
})
export class NetworkLmsRoutesModule {}
