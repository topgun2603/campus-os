import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import { OpenFamilyController, OpenSignupController } from './open.controller';
import { OpenLearningGuard } from './open.guard';
import { OpenLearningService } from './open.service';
import { OpenTenant } from './open-tenant';

/**
 * Open learning: families and learners with no school (S3-API-09).
 *
 * Only adults sign up here (ADR-0020 section 4 as amended by META-73): a
 * parent adds their children inside their own account, and a child never has
 * a sign-up path of their own.
 *
 * They live in one platform-owned tenant seeded by migration 0042, so every
 * row they write is isolated from every school by the same row level security
 * that isolates schools from each other.
 *
 * The throttler is configured here as well as in admissions, at the same
 * limits, because these are the other public routes that write. It is the
 * same in-memory, per-process store, with the same caveat.
 */
@Module({
  imports: [AuthModule, ThrottlerModule.forRoot([{ ttl: ENQUIRY_WINDOW_MS, limit: ENQUIRY_LIMIT }])],
  providers: [OpenLearningService, OpenTenant, OpenLearningGuard],
  exports: [OpenLearningService, OpenTenant, OpenLearningGuard, AuthModule],
})
export class OpenLearningModule {}

/**
 * The sign-up and family routes, apart from the providers above (S4-API-30).
 *
 * Half the codebase imports OpenLearningModule for the open tenant and its
 * guard. If the routes lived there, every importer would register them, and
 * the school api could never stop serving them once learn-api does.
 */
@Module({
  imports: [OpenLearningModule],
  controllers: [OpenSignupController, OpenFamilyController],
})
export class OpenLearningRoutesModule {}
