import { Module } from '@nestjs/common';
import { PlatformPermissionGuard } from '../platform/platform-permission';
import { AdoptionService } from './adoption.service';
import { SandboxService } from './sandbox.service';
import { PlatformHealthController, PlatformSupportController, SchoolSupportController } from './support.controller';
import { SupportService } from './support.service';

/**
 * The support desk, adoption health and sandbox reset (S4-API-22). The school
 * raises tickets under its own `support` cell; the platform triages them,
 * reads adoption health and resets flagged sandbox schools under its own
 * cells. Nothing here names a role.
 */
@Module({
  controllers: [SchoolSupportController, PlatformSupportController, PlatformHealthController],
  providers: [SupportService, AdoptionService, SandboxService, PlatformPermissionGuard],
  // Renewals read adoption to judge risk (S4-PLT-27); a school asking for a
  // module raises a ticket (S4-API-42).
  exports: [AdoptionService, SupportService],
})
export class SupportModule {}
