import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformController, SupportSessionsController } from './platform.controller';
import { PlatformGuard } from './platform.guard';
import { PlatformService } from './platform.service';

/**
 * `AuthModule` for `TokensService`: opening a school mints an access
 * token for it, and the signing key has one home.
 */
@Module({
  imports: [AuthModule],
  controllers: [PlatformController, SupportSessionsController],
  providers: [PlatformService, PlatformGuard],
  exports: [PlatformService],
})
export class PlatformModule {}
