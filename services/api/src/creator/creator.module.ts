import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import { AuthModule } from '../auth/auth.module';
import { OpenLearningModule } from '../open/open.module';
import { CreatorProfileController, CreatorSignupController } from './creator.controller';
import { CreatorService } from './creator.service';

/**
 * Independent creators (S4-API-13, ADR-0020): one tenant per creator, opened
 * by a phone code. The throttler is configured here as in admissions and open
 * learning, at the same limits, for the same reason: a public route that writes.
 */
@Module({
  imports: [
    AuthModule,
    OpenLearningModule,
    ThrottlerModule.forRoot([{ ttl: ENQUIRY_WINDOW_MS, limit: ENQUIRY_LIMIT }]),
  ],
  controllers: [CreatorSignupController, CreatorProfileController],
  providers: [CreatorService],
})
export class CreatorModule {}
