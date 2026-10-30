import { Module } from '@nestjs/common';
import { AcademicModule } from './academic/academic.module';
import { AiModule } from './ai/ai.module';
import { AiAddonModule } from './ai-addon/ai-addon.module';
import { SupportModule } from './support/support.module';
import { AdmissionsModule } from './admissions/admissions.module';
import { AppAccessModule } from './app-access/app-access.module';
import { ApprovalsModule } from './approvals/approvals.module';
import { AuthModule } from './auth/auth.module';
import { AttendanceModule } from './attendance/attendance.module';
import { CalendarModule } from './calendar/calendar.module';
import { LibraryModule } from './library/library.module';
import { FacilitiesModule } from './facilities/facilities.module';
import { AppraisalModule } from './appraisal/appraisal.module';
import { EventsModule } from './events/events.module';
import { AuditModule } from './audit/audit.module';
import { AuthzModule } from './authz/authz.module';
import { CertificatesModule } from './certificates/certificates.module';
import { ChatModule } from './chat/chat.module';
import { ClassesModule } from './classes/classes.module';
import { CreatorModule } from './creator/creator.module';
import { ShortsModule } from './shorts/shorts.module';
import { ConsentModule } from './consent/consent.module';
import { AlumniModule } from './alumni/alumni.module';
import { DashModule } from './dash/dash.module';
import { DatabaseModule } from './database/database.module';
import { ExamsModule } from './exams/exams.module';
import { ExportModule } from './export/export.module';
import { FeesModule } from './fees/fees.module';
import { FinanceModule } from './finance/finance.module';
import { FeeRiskModule } from './fee-risk/fee-risk.module';
import { GroupModule } from './group/group.module';
import { HealthModule } from './health/health.module';
import { LearningModule } from './learning/learning.module';
import { LinksModule } from './links/links.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { MarketModule } from './market/market.module';
import { NetworkModule } from './network/network.module';
import { MeModule } from './me/me.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OpenLearningModule } from './open/open.module';
import { PaymentsModule } from './payments/payments.module';
import { PlatformModule } from './platform/platform.module';
import { ReleasesModule } from './releases/releases.module';
import { RolesModule } from './roles/roles.module';
import { RosterModule } from './roster/roster.module';
import { SettingsModule } from './settings/settings.module';
import { SmsModule } from './sms/sms.module';
import { StaffModule } from './staff/staff.module';
import { StorageModule } from './storage/storage.module';
import { StudentsModule } from './students/students.module';
import { SyncModule } from './sync/sync.module';
import { TimetableModule } from './timetable/timetable.module';
import { TaxModule } from './tax/tax.module';
import { TransportModule } from './transport/transport.module';
import { WorkflowsModule } from './workflows/workflows.module';

/**
 * The composition root. Feature modules are registered here and nowhere else,
 * so the shape of the service is readable from one file.
 *
 * DatabaseModule is global: every feature needs it. What it does not offer is
 * an unscoped query method, so there is no path from a feature module to the
 * database that has not named a tenant.
 *
 * AuthModule registers a global guard, so every route needs a token unless it
 * is marked @Public(). It also installs the middleware that turns a verified
 * token into the request's tenant context - the thing every query downstream
 * is scoped by.
 */
@Module({
  imports: [
    DatabaseModule,
    // Before AuthModule: the forced-upgrade gate answers ahead of sign-in.
    ReleasesModule,
    AuthModule,
    AuthzModule,
    AcademicModule,
    // Deciding a model's proposals: the only path that commits AI output (S4-AI-02).
    AiModule,
    AdmissionsModule,
    AppAccessModule,
    ApprovalsModule,
    AttendanceModule,
    CalendarModule,
    LibraryModule,
    FacilitiesModule,
    // Routes, stops with geofences, vehicles, crew and boardings (S4-TRA-01).
    TransportModule,
    AppraisalModule,
    EventsModule,
    // The paid Claude add-on: switched on by the platform, chosen by the school (S4-API-03).
    AiAddonModule,
    SupportModule,
    AuditModule,
    CertificatesModule,
    ChatModule,
    ClassesModule,
    // Consent evidence the school supplies, and the check processing asks of it (S4-API-06).
    ConsentModule,
    // The opt-in alumni register, campaigns, donations and 80G receipts (S4-API-10).
    AlumniModule,
    DashModule,
    ExamsModule,
    ExportModule,
    FeesModule,
    // The group console: campuses compared, aggregates only (S4-API-12).
    GroupModule,
    FinanceModule,
    // Fee-default risk: a model proposes reminders, the office confirms them (S4-AI-06).
    FeeRiskModule,
    HealthModule,
    LearningModule,
    LinksModule,
    // The network catalogue: open learners buy a school's course (S3-API-16).
    NetworkModule,
    // The marketplace catalogue, readable signed out (S4-API-17).
    MarketModule,
    MeModule,
    NotificationsModule,
    OpenLearningModule,
    CreatorModule,
    ShortsModule,
    PaymentsModule,
    MarketplaceModule,
    PlatformModule,
    RolesModule,
    RosterModule,
    SettingsModule,
    SmsModule,
    StaffModule,
    StorageModule,
    StudentsModule,
    SyncModule,
    TimetableModule,
    TaxModule,
    WorkflowsModule,
  ],
})
export class AppModule {}


