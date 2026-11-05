import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ExportModule } from '../export/export.module';
import { ImpersonationController, ImpersonationPolicyController } from './impersonation.controller';
import { ImpersonationService } from './impersonation.service';
import { PlatformController, SupportSessionsController } from './platform.controller';
import { PlatformGuard } from './platform.guard';
import { PlatformPermissionGuard } from './platform-permission';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';
import { ModuleSwitchesService } from './module-switches.service';
import { MyModulesController, MyModulesService } from './my-modules.controller';
import { ProductsController } from './products.controller';
import { QuotesController, QuotesService } from './quotes';
import { ProductsService } from './products.service';
import { PlatformService } from './platform.service';
import { SchoolsController } from './schools.controller';
import { SchoolsService } from './schools.service';
import { TeamController, TeamService } from './team';
import { SecurityController, SecurityService } from './security';
import { AnnouncementsController, AnnouncementsService, LiveAnnouncementsController } from './announcements';
import { SupportModule } from '../support/support.module';
import { StudentsModule } from '../students/students.module';
import { StaffModule } from '../staff/staff.module';
import { AppAccessModule } from '../app-access/app-access.module';
import { HealthService } from './health';
import { SupportTimesController, SupportTimesService } from './support-times';
import { DunningController, DunningService } from './dunning';
import { PeopleController, PeopleService } from './people';
import { MessagesController, MessagesService } from './messages';
import { ImportsController, ImportsService } from './imports';
import { RolloverController, RolloverService } from './rollover';
import { RestoresController, RestoresService } from './restores';
import { RenewalsController, RenewalsService } from './renewals';
import { SalesController, SalesService } from './sales';
import { TemplatesController, TemplatesService } from './templates';
import { MyNpsController, NpsService, PlatformNpsController } from './nps';
import { OnboardingController, OnboardingService } from './onboarding';
import { IntegrationsController, IntegrationsService } from './integrations';
import { SystemController, SystemService } from './system';
import { BillingController, BillingService } from './billing';
import { FlagsController, FlagsService, MyFlagsController } from './flags';
import {
  DataRequestsService,
  MyDataRequestsController,
  PlatformDataRequestsController,
  SchoolDataRequestsController,
} from './data-requests';

/**
 * `AuthModule` for `TokensService`: opening a school mints an access
 * token for it, and the signing key has one home.
 *
 * `PlansController` (S4-API-07) is guarded by a permission row, not by the
 * operator role; the guard needs only the database and the (global)
 * permission service.
 */
@Module({
  imports: [AuthModule, ExportModule, SupportModule, StudentsModule, StaffModule, AppAccessModule],
  controllers: [
    PlatformController,
    SupportSessionsController,
    PlansController,
    ProductsController,
    MyModulesController,
    QuotesController,
    ImpersonationController,
    ImpersonationPolicyController,
    SchoolsController,
    TeamController,
    SecurityController,
    AnnouncementsController,
    LiveAnnouncementsController,
    SystemController,
    IntegrationsController,
    SupportTimesController,
    DunningController,
    PeopleController,
    MessagesController,
    ImportsController,
    RolloverController, RestoresController,
    RenewalsController,
    SalesController,
    TemplatesController,
    MyNpsController,
    PlatformNpsController,
    OnboardingController,
    BillingController,
    FlagsController,
    MyFlagsController,
    MyDataRequestsController,
    SchoolDataRequestsController,
    PlatformDataRequestsController,
  ],
  providers: [SecurityService, PlatformService, PlatformGuard, PlatformPermissionGuard, PlansService, ProductsService, ModuleSwitchesService, MyModulesService, QuotesService, ImpersonationService, SchoolsService, TeamService, AnnouncementsService, SystemService, HealthService, SupportTimesService, DunningService, PeopleService, MessagesService, ImportsService, RolloverService, RestoresService, RenewalsService, SalesService, TemplatesService, NpsService, OnboardingService, IntegrationsService, BillingService, FlagsService, DataRequestsService],
  exports: [PlatformService],
})
export class PlatformModule {}
