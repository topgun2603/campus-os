import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { AuthzModule } from './authz/authz.module';
import { CreatorModule } from './creator/creator.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { LearningSharedRoutesModule } from './learning/learning.module';
import { FamilyLinksRoutesModule } from './links/links.module';
import { MarketModule } from './market/market.module';
import { MeModule } from './me/me.module';
import { NetworkLmsRoutesModule, NetworkSharedRoutesModule } from './network/network.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OpenLearningRoutesModule } from './open/open.module';
import { CreatorMoneyRoutesModule } from './payments/payments.module';
import { ReleasesModule } from './releases/releases.module';
import { ShortsModule } from './shorts/shorts.module';
import { StorageModule } from './storage/storage.module';

/**
 * The LMS routes: what moves from the school api to learn-api (ADR-0025).
 *
 * The marketplace catalogue and its reviews, open learning sign-up and the
 * family, a creator's account, shorts, the network store with its playback,
 * doubts and refunds, the platform's review, moderation and commission desks
 * over all of it, a creator's KYC and payouts, and a family claiming a
 * school's link code.
 *
 * One list, read by both roots: learn-api always registers it, the school api
 * registers it until LMS_ON_LEARN_API is set. A route added to the LMS is
 * added here and lands on both sides of the move without anyone remembering.
 */
export const LMS_ROUTES = [
  FamilyLinksRoutesModule,
  NetworkLmsRoutesModule,
  MarketModule,
  OpenLearningRoutesModule,
  CreatorModule,
  ShortsModule,
  CreatorMoneyRoutesModule,
];

/**
 * learn-api's root: the LMS as its own service, from the same codebase
 * (S4-API-30, ADR-0025).
 *
 * The same database, the same identity and the same payments as the school
 * api - those are the shared core, and they come in as the same modules. What
 * is not here is the school: no attendance, fees, exams, timetable, chat or
 * staff, so an LMS release cannot take them down and a school route answers
 * 404 here.
 *
 * Shared routes, served by both:
 *
 *   - sign-in, /healthz and the forced-upgrade gate, which answers ahead of
 *     sign-in exactly as it does on the school api
 *   - /me/context, which is how any signed-in person learns which tenant they
 *     are in
 *   - course authoring, the network listing, marking submissions and
 *     redeeming a playback grant, which a school teacher does on the school
 *     api and a creator does here
 *
 * Razorpay's and Mux's webhooks are not here. Each provider delivers to one
 * URL, the school api already receives them, and what they update is a row
 * both services read.
 */
@Module({
  imports: [
    DatabaseModule,
    // Before AuthModule, as on the school api: the gate answers ahead of sign-in.
    ReleasesModule,
    AuthModule,
    AuthzModule,
    HealthModule,
    StorageModule,
    NotificationsModule,
    MeModule,
    LearningSharedRoutesModule,
    NetworkSharedRoutesModule,
    ...LMS_ROUTES,
  ],
})
export class LearnAppModule {}
