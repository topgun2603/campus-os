import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdmissionsController, PublicAdmissionsController } from './admissions.controller';
import { AdmissionsService } from './admissions.service';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from './enquiry-limit';

/**
 * The throttler is configured here rather than globally.
 *
 * Exactly one endpoint in this API is reachable without a token, and it is
 * the only one that needs rate limiting by address. A global limit would
 * also throttle a school's own staff - a registrar working through a
 * morning's applications makes far more requests than any parent - and the
 * failure would look like the product being slow.
 *
 * The store is in-memory, which is honest about what it is: it limits per
 * process, so two Fargate tasks each allow five. That is fine at
 * api_desired_count 1 and is the thing to revisit when there are several -
 * the shared store is Redis, which compose.yaml already runs.
 */
@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: ENQUIRY_WINDOW_MS, limit: ENQUIRY_LIMIT }])],
  controllers: [AdmissionsController, PublicAdmissionsController],
  providers: [AdmissionsService],
  exports: [AdmissionsService],
})
export class AdmissionsModule {}
