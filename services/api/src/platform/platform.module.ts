import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformController, SupportSessionsController } from './platform.controller';
import { PlatformGuard } from './platform.guard';
import { PlatformPermissionGuard } from './platform-permission';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';
import { PlatformService } from './platform.service';

/**
 * `AuthModule` for `TokensService`: opening a school mints an access
 * token for it, and the signing key has one home.
 *
 * `PlansController` (S4-API-07) is guarded by a permission row, not by the
 * operator role; the guard needs only the database and the (global)
 * permission service.
 */
@Module({
  imports: [AuthModule],
  controllers: [PlatformController, SupportSessionsController, PlansController],
  providers: [PlatformService, PlatformGuard, PlatformPermissionGuard, PlansService],
  exports: [PlatformService],
})
export class PlatformModule {}
