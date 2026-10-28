import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import { ConsentNotifier, LoggingConsentNotifier } from './consent-notifier';
import { MinorConsentService } from './minor-consent.service';
import { MinorConsentSweep } from './minor-consent.sweep';
import {
  MinorConsentController,
  MyParentalConsentController,
  OpenFamilyController,
  OpenSignupController,
} from './open.controller';
import { OpenLearningGuard } from './open.guard';
import { OpenLearningService } from './open.service';
import { OpenTenant } from './open-tenant';

/**
 * Open learning: families and learners with no school (S3-API-09), and
 * learners under 18 who sign up themselves with a parent's consent (S4-API-15).
 *
 * They live in one platform-owned tenant seeded by migration 0042, so every
 * row they write is isolated from every school by the same row level security
 * that isolates schools from each other.
 *
 * The throttler is configured here as well as in admissions, at the same
 * limits, because these are the other public routes that write. It is the
 * same in-memory, per-process store, with the same caveat.
 *
 * ConsentNotifier is bound to the logging implementation, which refuses to run
 * in production, as OtpSender is: the parent's SMS needs a DLT template and
 * arrives with the SMS provider (S2-OPS-03).
 */
@Module({
  imports: [AuthModule, ThrottlerModule.forRoot([{ ttl: ENQUIRY_WINDOW_MS, limit: ENQUIRY_LIMIT }])],
  controllers: [
    OpenSignupController,
    MinorConsentController,
    MyParentalConsentController,
    OpenFamilyController,
  ],
  providers: [
    OpenLearningService,
    OpenTenant,
    OpenLearningGuard,
    MinorConsentService,
    MinorConsentSweep,
    { provide: ConsentNotifier, useClass: LoggingConsentNotifier },
  ],
  exports: [OpenTenant, OpenLearningGuard, MinorConsentService, MinorConsentSweep],
})
export class OpenLearningModule {}
