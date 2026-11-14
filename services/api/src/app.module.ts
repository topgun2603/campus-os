import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { AcademicModule } from './academic/academic.module';
import { AiModule, AiRoutesModule } from './ai/ai.module';
import { AiAddonModule } from './ai-addon/ai-addon.module';
import { CareersModule } from './careers/careers.module';
import { CampusesModule } from './campuses/campuses';
import { SupportModule } from './support/support.module';
import { AdmissionsModule } from './admissions/admissions.module';
import { AppAccessModule } from './app-access/app-access.module';
import { ApprovalsModule } from './approvals/approvals.module';
import { AuthModule } from './auth/auth.module';
import { AttendanceModule } from './attendance/attendance.module';
import { CalendarModule } from './calendar/calendar.module';
import { InventoryModule } from './inventory/inventory.module';
import { LibraryModule } from './library/library.module';
import { FacilitiesModule } from './facilities/facilities.module';
import { AppraisalModule } from './appraisal/appraisal.module';
import { EventsModule } from './events/events.module';
import { AuditModule } from './audit/audit.module';
import { AuthzModule } from './authz/authz.module';
import { CertificatesModule } from './certificates/certificates.module';
import { ChatModule, ChatRoutesModule } from './chat/chat.module';
import { ClassesModule } from './classes/classes.module';
import { PromotionsModule } from './promotions/promotions.module';
import { ConsentModule } from './consent/consent.module';
import { AwardsModule } from './awards/awards.module';
import { PupilReadingsModule } from './pupil-readings/pupil-readings.module';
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
import { LearningModule, LearningRoutesModule, LearningSharedRoutesModule } from './learning/learning.module';
import { LinksModule, SchoolLinksRoutesModule } from './links/links.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { NetworkModule, NetworkSharedRoutesModule } from './network/network.module';
import { MeModule } from './me/me.module';
import { NotificationsModule, NotificationsRoutesModule } from './notifications/notifications.module';
import { OpenLearningModule } from './open/open.module';
import { PaymentsModule, PaymentsRoutesModule } from './payments/payments.module';
import { PeopleModule } from './people/people.module';
import { PlatformModule } from './platform/platform.module';
import { ReleasesModule } from './releases/releases.module';
import { RolesModule } from './roles/roles.module';
import { SettingsModule } from './settings/settings.module';
import { SmsModule, SmsRoutesModule } from './sms/sms.module';
import { StaffModule } from './staff/staff.module';
import { StorageModule } from './storage/storage.module';
import { StudentsModule } from './students/students.module';
import { SyncModule } from './sync/sync.module';
import { TimetableModule } from './timetable/timetable.module';
import { TaxModule } from './tax/tax.module';
import { TransportModule } from './transport/transport.module';
import { WorkflowsModule } from './workflows/workflows.module';
import { LMS_ROUTES } from './learn-app.module';
import { lmsOnLearnApi } from './surface';

/**
 * The composition root. Feature modules are registered here and nowhere else,
 * so the shape of the service is readable from one file. learn-api has its
 * own, learn-app.module.ts, and the LMS routes both of them can serve are one
 * list there (S4-API-30).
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
const SCHOOL_IMPORTS = (lmsMoved: boolean) => [
  DatabaseModule,
  // Before AuthModule: the forced-upgrade gate answers ahead of sign-in.
  ReleasesModule,
  AuthModule,
  AuthzModule,
  AcademicModule,
  // Deciding a model's proposals: the only path that commits AI output (S4-AI-02).
  AiModule,
  AiRoutesModule,
  AdmissionsModule,
  AppAccessModule,
  ApprovalsModule,
  AttendanceModule,
  CalendarModule,
  InventoryModule,
  LibraryModule,
  FacilitiesModule,
  // Routes, stops with geofences, vehicles, crew and boardings (S4-TRA-01).
  TransportModule,
  AppraisalModule,
  EventsModule,
  // The paid Claude add-on: switched on by the platform, chosen by the school (S4-API-03).
  AiAddonModule,
  // The careers network: the public board, candidates, and a school's postings (S4-API-49).
  CareersModule,
  CampusesModule,
  SupportModule,
  AuditModule,
  CertificatesModule,
  ChatModule,
  ChatRoutesModule,
  ClassesModule,
  // Moving a whole class into next year (S4-WEB-46).
  PromotionsModule,
  // Consent evidence the school supplies, and the check processing asks of it (S4-API-06).
  ConsentModule,
  // A pupil's awards and achievements, on their record (S4-API-98).
  AwardsModule,
  // An AI reading of each pupil, a draft until a teacher approves it (S4-AI-11).
  PupilReadingsModule,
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
  LearningRoutesModule,
  // Authoring and playback: served by learn-api too, and never moved (S4-API-30).
  LearningSharedRoutesModule,
  LinksModule,
  SchoolLinksRoutesModule,
  // The network catalogue: open learners buy a school's course (S3-API-16).
  NetworkModule,
  NetworkSharedRoutesModule,
  MeModule,
  NotificationsModule,
  NotificationsRoutesModule,
  OpenLearningModule,
  PaymentsModule,
  PaymentsRoutesModule,
  PeopleModule,
  MarketplaceModule,
  PlatformModule,
  RolesModule,
  SettingsModule,
  SmsModule,
  SmsRoutesModule,
  StaffModule,
  StorageModule,
  StudentsModule,
  SyncModule,
  TimetableModule,
  TaxModule,
  WorkflowsModule,
  // The LMS: marketplace, open learning, creators, shorts, the network store
  // with its playback and refunds, and creator money (ADR-0025). Here until
  // learn-api serves them; then LMS_ON_LEARN_API turns them off here.
  ...(lmsMoved ? [] : LMS_ROUTES),
];

/**
 * The school api's root.
 *
 * Everything that boots the school api - main.ts, the Temporal worker, the
 * tests that build a context - uses this class, and it reads LMS_ON_LEARN_API
 * from the environment when it is first imported. The flag exists so both
 * services can run through the move: learn-api first, the clients pointed at
 * it, then the flag, and only then are the LMS routes gone from here.
 */
@Module({ imports: SCHOOL_IMPORTS(lmsOnLearnApi()) })
export class AppModule {
  /**
   * The same root with the flag decided by the caller rather than by whatever
   * the process environment held at import: a test proving both sides of the
   * move in one process, and the contract emitter, which must not describe
   * someone's local shell.
   */
  static register(env: NodeJS.ProcessEnv): DynamicModule {
    return { module: ConfiguredAppModule, imports: SCHOOL_IMPORTS(lmsOnLearnApi(env)) };
  }
}

/** The class `AppModule.register()` hangs its imports on: empty by design. */
@Module({})
class ConfiguredAppModule {}
