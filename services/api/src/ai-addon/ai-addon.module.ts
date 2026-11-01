import { Module } from '@nestjs/common';
import { PlatformPermissionGuard } from '../platform/platform-permission';
import { PlatformAiAddonController, PlatformAiUsageController, SchoolAiAddonController } from './ai-addon.controller';
import { AiAddonService } from './ai-addon.service';

/**
 * The paid Claude add-on (S4-API-03): the platform switches it on, the school
 * chooses the model and the cap. The gateway enforces it (ADR 0016); the gate
 * (app_tenant_has_module, 0135) keeps the school's routes closed until it is on.
 */
@Module({
  controllers: [SchoolAiAddonController, PlatformAiAddonController, PlatformAiUsageController],
  providers: [AiAddonService, PlatformPermissionGuard],
})
export class AiAddonModule {}
