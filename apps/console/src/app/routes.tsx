import { Outlet, createRootRoute, createRoute, redirect, useNavigate, useParams } from '@tanstack/react-router';
import { AppShell } from '../shell/AppShell.js';
import { NAV, reachableNav } from '../shell/nav.js';
import { Gallery } from '../Gallery.js';
import { StudentsScreen } from '../students/StudentsScreen.js';
import { apiGuardianSource } from '../students/guardians.source.js';
import { FeeStructureScreen } from '../fees/FeeStructureScreen.js';
import { apiFeesSource } from '../fees/fees.source.js';
import { CommissionScreen } from '../platform/CommissionScreen.js';
import { SellersScreen, apiSellersSource } from '../platform/SellersScreen.js';
import { apiCommissionSource } from '../platform/commission.source.js';
import { OpsScreen } from '../platform/OpsScreen.js';
import { PlatformTenantsScreen } from '../platform/PlatformTenantsScreen.js';
import { apiPlansSource } from '../platform/plans.source.js';
import { apiProductsSource } from '../platform/products.source.js';
import { apiMyModulesSource } from '../platform/modules.source.js';
import { ModulesScreen } from '../settings/ModulesScreen.js';
import { apiImpersonationSource } from '../platform/impersonation.source.js';
import { apiPlatformSource } from '../platform/platform.source.js';
import { DisputesScreen } from '../platform/DisputesScreen.js';
import { apiDisputeSource } from '../platform/disputes.source.js';
import { CreatorProfileScreen, CreatorsScreen } from '../platform/CreatorsScreen.js';
import { apiCreatorKycSource } from '../platform/creators.source.js';
import { ReviewsScreen } from '../platform/ReviewsScreen.js';
import { apiReviewSource } from '../platform/reviews.source.js';
import { ShortsReviewScreen } from '../platform/ShortsReviewScreen.js';
import { apiShortsSource } from '../platform/shorts.source.js';
import { CommunityScreen } from '../platform/CommunityScreen.js';
import { apiCommunitySource } from '../platform/community.source.js';
import { ReportedCoursesScreen } from '../platform/ReportedCoursesScreen.js';
import { apiModerationSource } from '../platform/moderation.source.js';
import { CareersOversightScreen } from '../platform/CareersOversightScreen.js';
import { apiOversightSource } from '../platform/careers-oversight.source.js';
import { CreatorPayoutsScreen } from '../platform/CreatorPayoutsScreen.js';
import { apiPayoutsSource } from '../platform/payouts.source.js';
import { BrandsScreen } from '../platform/BrandsScreen.js';
import { apiBrandsSource } from '../platform/brands.source.js';
import { MarketplaceScreen } from '../platform/MarketplaceScreen.js';
import { VendorReviewScreen, apiVendorReviewSource } from '../platform/VendorReviewScreen.js';
import { apiMarketplaceSource } from '../platform/marketplace.source.js';
import { apiPreviewPlayerSource } from '../platform/preview.source.js';
import { useStrings } from '../i18n/context.js';
import { useEffect, useMemo } from 'react';
import { apiNetworkSource } from '../lms/network.source.js';
import { apiSalesSource } from '../lms/sales.source.js';
import { FeeRiskScreen } from '../fee-risk/FeeRiskScreen.js';
import { PromoteScreen } from '../promote/PromoteScreen.js';
import { apiPromoteSource } from '../promote/promote.source.js';
import { CareersScreen } from '../careers/CareersScreen.js';
import { apiCareersSource } from '../careers/careers.source.js';
import { apiFeeRiskSource } from '../fee-risk/fee-risk.source.js';
import { BenchmarkScreen } from '../group/BenchmarkScreen.js';
import { apiBenchmarkSource } from '../group/benchmark.source.js';
import { GroupFinanceScreen } from '../group/GroupFinanceScreen.js';
import { apiGroupFinanceSource } from '../group/finance.source.js';
import { FinanceScreen } from '../finance/FinanceScreen.js';
import { apiFinanceSource } from '../finance/finance.source.js';
import { AdmissionsScreen } from '../admissions/AdmissionsScreen.js';
import { apiAdmissionsSource } from '../admissions/admissions.source.js';
import { StaffScreen } from '../staff/StaffScreen.js';
import { apiStaffSource } from '../staff/staff.source.js';
import { CertificatesScreen } from '../certificates/CertificatesScreen.js';
import { apiCertificateSource } from '../certificates/certificates.source.js';
import { DashboardScreen } from '../dash/DashboardScreen.js';
import { AttendanceScreen } from '../attendance/AttendanceScreen.js';
import { AuditScreen } from '../audit/AuditScreen.js';
import { PermissionDesigner } from '../roles/PermissionDesigner.js';
import { PeopleScreen } from '../roles/PeopleScreen.js';
import { apiPeopleSource, platformSchoolPeopleSource } from '../roles/people.source.js';
import { platformSchoolRolesSource } from '../platform/school-roles.source.js';
import { SettingsScreen } from '../settings/SettingsScreen.js';
import { apiSettingsSource } from '../settings/settings.source.js';
import { EventsScreen } from '../events/EventsScreen.js';
import { apiEventsSource } from '../events/events.source.js';
import { LibraryScreen } from '../library/LibraryScreen.js';
import { apiLibrarySource } from '../library/library.source.js';
import { apiLibraryReportsSource } from '../library/library-reports.source.js';
import { InventoryScreen } from '../inventory/InventoryScreen.js';
import { apiInventorySource } from '../inventory/inventory.source.js';
import { apiKitSource } from '../inventory/kits.source.js';
import { StudentProfileScreen } from '../students/profile/StudentProfileScreen.js';
import { apiProfileSource } from '../students/profile/profile.source.js';
import { apiAiReadingSource } from '../students/profile/ai-reading.source.js';
import { AiReadingCard } from '../students/profile/AiReadingCard.js';
import { ReadingReviewScreen } from '../readings/ReadingReviewScreen.js';
import { apiReadingReviewSource } from '../readings/reading-review.source.js';
import { isTab } from '../students/profile/ProfileTabs.js';
import type { ProfileTab } from '../students/profile/ProfileTabs.js';
import { TransportScreen } from '../transport/TransportScreen.js';
import { apiTransportSource } from '../transport/transport.source.js';
import { TransportLiveScreen } from '../transport/TransportLiveScreen.js';
import { apiLiveSource } from '../transport/live.source.js';
import { FacilitiesScreen } from '../facilities/FacilitiesScreen.js';
import { apiFacilitiesSource } from '../facilities/facilities.source.js';
import { ConsentScreen } from '../consent/ConsentScreen.js';
import { apiConsentSource } from '../consent/consent.source.js';
import { AppraisalScreen } from '../appraisal/AppraisalScreen.js';
import { apiAppraisalSource } from '../appraisal/appraisal.source.js';
import { AlumniScreen } from '../alumni/AlumniScreen.js';
import { apiAlumniSource } from '../alumni/alumni.source.js';
import { TimetableScreen } from '../timetable/TimetableScreen.js';
import { apiTimetableSource } from '../timetable/timetable.source.js';
import { CreatorScreen } from '../timetable/CreatorScreen.js';
import { apiCreatorSource } from '../timetable/creator.source.js';
import { GstScreen } from '../settings/GstScreen.js';
import { apiGstSource } from '../settings/gst.source.js';
import { AddonScreen } from '../settings/AddonScreen.js';
import { apiAddonSource, apiPlatformAddonSource } from '../settings/addon.source.js';
import { PlatformAddonScreen } from '../platform/PlatformAddonScreen.js';
import { ClaudeUsageScreen } from '../platform/ClaudeUsageScreen.js';
import { apiClaudeUsageSource } from '../platform/usage.source.js';
import { apiSchoolsSource } from '../platform/schools.source.js';
import { SchoolDetailScreen } from '../platform/SchoolDetailScreen.js';
import { CampusesScreen, apiCampusesSource, apiSchoolCampusesSource } from '../settings/CampusesPanel.js';
import { PlatformHomeScreen } from '../platform/PlatformHomeScreen.js';
import { PlatformAuditScreen } from '../platform/PlatformAuditScreen.js';
import { PlatformTeamScreen } from '../platform/PlatformTeamScreen.js';
import { apiTeamSource } from '../platform/team.source.js';
import { apiAnnouncementsSource, setBannerSource } from '../platform/announcements.source.js';
import { PlatformAnnouncementsScreen } from '../platform/PlatformAnnouncementsScreen.js';
import { SystemScreen, apiSystemSource } from '../platform/SystemScreen.js';
import { BillingScreen, apiBillingSource } from '../platform/BillingScreen.js';
import { FlagsScreen, apiFlagsSource } from '../platform/FlagsScreen.js';
import { AppVersionsScreen, apiAppVersionsSource } from '../platform/AppVersionsScreen.js';
import { OnboardingScreen, apiOnboardingSource } from '../platform/OnboardingScreen.js';
import { RenewalsScreen, apiRenewalsSource } from '../platform/RenewalsScreen.js';
import { SalesPipelineScreen, apiLeadsSource } from '../platform/LeadsScreen.js';
import { QuoteBuilderScreen } from '../platform/QuoteBuilderScreen.js';
import { apiQuotesSource } from '../platform/quotes.source.js';
import { TemplatesScreen, apiTemplatesSource } from '../platform/TemplatesScreen.js';
import { NpsScreen, apiMyNpsSource, apiNpsSource, setNpsPromptSource } from '../platform/NpsScreen.js';
import { RolloverScreen, apiRolloverSource } from '../platform/RolloverScreen.js';
import { ImportCentreScreen, apiImportSource } from '../platform/ImportCentreScreen.js';
import { MessagesScreen, apiMessagesSource } from '../platform/MessagesScreen.js';
import { FindPersonScreen, apiFindSource } from '../platform/FindPersonScreen.js';
import { OverdueScreen, apiOverdueSource } from '../platform/OverdueScreen.js';
import { SupportTimesScreen, apiSupportTimesSource } from '../platform/SupportTimesScreen.js';
import { DataRequestsScreen, apiPlatformRequestsSource, apiSchoolRequestsSource } from '../platform/DataRequestsScreen.js';
import { authedFetch } from '../auth/session.js';
import { apiNoticeSource } from '../shell/notices.source.js';
import { apiNoticeStream } from '../shell/notices.stream.js';
import { SchoolSupportScreen } from '../support/SchoolSupportScreen.js';
import { SupportDeskScreen } from '../platform/SupportDeskScreen.js';
import { AdoptionScreen } from '../platform/AdoptionScreen.js';
import { apiAdoptionSource, apiPlatformSupportSource, apiSchoolSupportSource } from '../platform/support.source.js';
import { AcademicScreen } from '../settings/AcademicScreen.js';
import { apiAcademicSource } from '../settings/academic.source.js';
import { apiStudentSource } from '../students/students.source.js';
import { LmsScreen } from '../lms/LmsScreen.js';
import { DoubtsScreen } from '../lms/DoubtsScreen.js';
import { apiLmsSource } from '../lms/lms.source.js';
import { CoursesScreen } from '../lms/CoursesScreen.js';
import { apiCoursesSource } from '../lms/courses.source.js';
import { CourseAuthoringScreen } from '../lms/CourseAuthoringScreen.js';
import { apiAuthoringSource } from '../lms/authoring.source.js';
import { ExamStudioScreen } from '../exams/ExamStudioScreen.js';
import { apiExamsSource } from '../exams/exams.source.js';
import { ExamPlannerScreen } from '../exams/ExamPlannerScreen.js';
import { apiPlannerSource } from '../exams/planner.source.js';
import { MarkEntryScreen } from '../exams/MarkEntryScreen.js';
import { apiMarkSource } from '../exams/marks.source.js';
import { AssessmentSchemesScreen } from '../exams/AssessmentSchemesScreen.js';
import { apiAssessmentSource } from '../exams/assessment.source.js';
import { InternalAssessmentScreen } from '../exams/InternalAssessmentScreen.js';
import { apiInternalSource } from '../exams/internal.source.js';
import { AnswerSheetScreen } from '../answer-sheets/AnswerSheetScreen.js';
import { apiSheetsSource } from '../answer-sheets/sheets.source.js';
import { PlayerScreen } from '../lms/PlayerScreen.js';
import { apiPlayerSource } from '../lms/player.source.js';
import { useGo } from '../lib/go.js';
import { api, baseUrl, ensureSession, enterSupport } from '../auth/session.js';
import { NoPermissionState } from '../ui/index.js';
import { useModules } from '../shell/modules-context.js';
import { useTenant } from '../shell/tenant-context.js';
import { useHealthAlerts, useWaitingOnMe } from '../shell/alerts.js';
import { apiApprovalSource } from '../approvals/approvals.source.js';

/**
 * Where the nav rail's links go.
 *
 * The rail has rendered real hrefs since S1-WEB-01 and nothing caught them:
 * every link was a full page load back to the same screen. There are eleven of
 * them and two screens, so most of these routes say plainly that the screen is
 * not built and name the item that will build it. That is worth more than a
 * 404 to the only two people who will ever see it, and it is the truth - an
 * empty page that renders successfully is the one thing a half-built console
 * must not do, because it is indistinguishable from a screen whose data
 * failed to arrive.
 */
const NOT_BUILT: Record<string, { title: string; item: string }> = {
  /*
   * Both of these pointed at the wrong item.
   *
   * Fee structure claimed S2-WEB-01, which is the finance screen -
   * collection, who owes what, where the money is. Those are a different
   * question and a different permission module: invoicing_payments is what
   * has been billed and paid, fee_structure is what the school decided to
   * charge. Nothing had an item at all, so META-21 filed S2-WEB-07.
   *
   * Invoices claimed S2-WEB-02, which is the admissions pipeline. The
   * finance screen is the one that belongs there, and it is built - see
   * invoicesRoute below.
   */
  // Transport was the last placeholder here; S4-WEB-13 built it (transportRoute below).
};

/**
 * Every path the rail can reach, so a link that goes nowhere is a test failure.
 *
 * Re-exported rather than recomputed: the rail derives its exact-match rule
 * from the same list, and two copies of it would eventually disagree about
 * which paths exist.
 */
export { NAV_PATHS } from '../shell/nav.js';

/** The module each path reads, from the same table the rail is built from. */
const MODULE_OF: Record<string, string> = {
  ...Object.fromEntries(NAV.flatMap((g) => g.items.map((i) => [i.to, i.module] as const))),
  // The AI Studio is reached from the planner rather than the rail, and reads the same module.
  '/exams/studio': 'exams_grading',
  '/exams/marks': 'exams_grading',
  '/settings/assessment': 'exams_grading',
  '/exams/internal': 'exams_grading',
};

/** The second module that also opens a path, where there is one (Facilities & hostel). */
const ALSO_MODULE_OF: Record<string, string> = Object.fromEntries(
  NAV.flatMap((g) => g.items.flatMap((i) => (i.alsoModule ? [[i.to, i.alsoModule] as const] : []))),
);

/**
 * Hiding a section from the rail is not the same as closing it.
 *
 * S1-WEB-09 stops the rail offering what somebody cannot open; this stops the
 * address bar doing it instead. A link pasted into a group chat, a bookmark
 * kept after a role changed, a browser restoring yesterday's tabs - all three
 * arrive at a path the rail no longer shows.
 *
 * The API refuses these calls anyway, so this is not the security boundary; it
 * is the difference between a screen that says why and a screen full of
 * failed requests.
 */
function Gated({ path, children }: { path: string; children: React.ReactNode }) {
  const modules = useModules();
  const { user } = useTenant();
  const module = MODULE_OF[path];

  // Nobody has said which modules this person reaches - a test, or a context
  // that failed to load. Everything shows, as it did before this existed.
  if (!modules || !module) return <>{children}</>;
  const also = ALSO_MODULE_OF[path];
  if (modules.modules.some((m) => m.key === module || (also !== undefined && m.key === also))) return <>{children}</>;

  return (
    <NoPermissionState
      module={module.replaceAll('_', ' ')}
      roles={[...user.roles]}
      onRefused={() => {
        // The API records the refusal when a call is actually made. Nothing is
        // called here, so there is nothing to record: this is the console
        // declining to ask a question it already knows the answer to.
      }}
    />
  );
}

export const rootRoute = createRootRoute({
  component: Shell,
  notFoundComponent: () => <NotFound />,
});

/**
 * No context column here, deliberately.
 *
 * The column is real - `layout.contextColumn` reserves 280-330px of it for
 * live, AI or approval content, and AppShell takes it as an optional prop. What
 * was wrong was the root supplying one for every screen: a records table has no
 * telemetry, no AI output and no approvals, and was giving up a third of a
 * column to say so. A screen that has something to put there passes its own.
 */
function Shell() {
  /*
   * No `awaiting` badges on the rail, and that is deliberate (S4-WEB-20).
   * This passed `{ Exams: 3, Invoices: 12 }` - two numbers nobody counted, on
   * every screen for every school - since the rail was first drawn. The API
   * has no per-section count yet, so the rail makes no claim; the one real
   * count, approvals waiting on this person, is the bell's.
   */
  const waiting = useWaitingOnMe(shellApprovals);
  // A platform operator's bell also counts checks down for five minutes (S4-PLT-24).
  const modules = useModules();
  const operator = modules?.modules.some((m) => m.key === 'platform_tenants') ?? false;
  const down = useHealthAlerts(operator ? shellHealthAlerts : null);
  const count = down === null ? waiting : (waiting ?? 0) + down;
  return (
    <AppShell alerts={{ count, to: down ? '/platform/system' : '/', health: down }} notices={shellNotices}>
      <Outlet />
    </AppShell>
  );
}

/** One source per page load: a fresh one per render re-runs a screen's load effect forever (S4-WEB-28). */
const inlineSettingsSource = apiSettingsSource(api);
const inlineAcademicSource = apiAcademicSource(api);
const inlineAppraisalSource = apiAppraisalSource(api);
const inlineBenchmarkSource = apiBenchmarkSource(api);
const inlineGroupFinanceSource = apiGroupFinanceSource(api);
const inlineFeeRiskSource = apiFeeRiskSource(api);
const inlinePromoteSource = apiPromoteSource(api);
const inlineCareersSource = apiCareersSource(api);
const inlineConsentSource = apiConsentSource(api);
const inlineFacilitiesSource = apiFacilitiesSource(api);
const inlineTransportSource = apiTransportSource(api);
const inlineAlumniSource = apiAlumniSource(api);
const inlineAddonSource = apiAddonSource(api);
const inlinePlatformAddonSource = apiPlatformAddonSource(api);
const claudeUsageSource = apiClaudeUsageSource(api);
const schoolsSource = apiSchoolsSource(api, (path) => authedFetch(path));
const inlineSchoolSupportSource = apiSchoolSupportSource(api);
const inlineAdoptionSource = apiAdoptionSource(api);
const inlineGstSource = apiGstSource(api);
const inlineLibrarySource = apiLibrarySource(api);
const inlineLibraryReportsSource = apiLibraryReportsSource(api);
const inlineInventorySource = apiInventorySource(api);
const inlineKitSource = apiKitSource(api);

/** The bell's source: the same endpoint the dashboard's approval queue reads. */
const shellApprovals = apiApprovalSource(api);
const shellNotices = apiNoticeSource(
  api,
  apiNoticeStream(baseUrl(), async () => (await ensureSession())?.accessToken ?? null),
);
const shellHealth = apiSystemSource(api);
const shellHealthAlerts = (): Promise<number> => shellHealth.alerts!();

/**
 * A screen that has not been built.
 *
 * Named rather than blank, and it names the backlog item, because this console
 * is developed by one person and the registry is the only memory the project
 * has. A placeholder that says "coming soon" says nothing anybody can act on.
 */
export function NotBuilt({ title, item }: { title: string; item: string }) {
  return (
    <div className="notbuilt">
      <h1 className="cos-type-page-title">{title}</h1>
      <p className="cos-type-body">
        This screen is not built yet. It arrives with <code className="notbuilt-item">{item}</code>.
      </p>
      <p className="cos-type-meta">
        <code className="notbuilt-item">node scripts/backlog.mjs show {item}</code>
      </p>
    </div>
  );
}

function NotFound() {
  return (
    <div className="notbuilt">
      <h1 className="cos-type-page-title">No such page</h1>
      <p className="cos-type-body">
        Nothing in this console answers to that address. The nav rail lists everything there is.
      </p>
    </div>
  );
}

// The real one. The development roll went with dev-fixture.ts in S1-WEB-04:
// there is a token now, so there is nothing left for it to stand in for.
const source = apiStudentSource(api);
// Guardians' app logins, on the profile and as the roster's bulk action (S3-API-13).
const guardians = apiGuardianSource(api);

/*
 * Both of these take a search parameter now, and that is the whole of
 * S2-WEB-15 on the router's side.
 *
 * A link between two screens is only a link if the destination can be
 * arrived at. Until now neither screen read the URL at all, so "open this
 * child on the roster" had nowhere to point and the admissions record could
 * only ever print the number for somebody to retype into a search box.
 *
 * `validateSearch` rather than reading location.search by hand: TanStack
 * gives the parameter a type, keeps it through navigation, and drops a
 * malformed one instead of handing a screen a value it never expected.
 */
const studentsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/students',
  validateSearch: (search: Record<string, unknown>): { q?: string } =>
    typeof search['q'] === 'string' && search['q'] !== '' ? { q: search['q'] } : {},
  component: () => (
    <Gated path="/students">
      <StudentsScreen source={source} guardians={guardians} />
    </Gated>
  ),
});

/**
 * A student's profile (S4-WEB-94).
 *
 * A header and a tab per part of the child's school life, each part reading
 * its own endpoint and drawing its own states - so the page is the same for
 * everybody and the server decides how much of it each reader sees. The tab
 * is in the address, so a reload or the back button lands on the same part.
 */
const studentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/students/$studentId',
  validateSearch: (search: Record<string, unknown>): { tab?: ProfileTab } =>
    isTab(search['tab']) && search['tab'] !== 'overview' ? { tab: search['tab'] } : {},
  component: StudentProfile,
});

function StudentProfile() {
  const { studentId } = useParams({ from: '/students/$studentId' });
  const { tab } = studentRoute.useSearch();
  const navigate = useNavigate();
  return (
    <StudentProfileScreen
      studentId={studentId}
      source={profileSource}
      students={source}
      guardians={guardians}
      kits={inlineKitSource}
      lookups={inlineSettingsSource}
      tab={tab ?? 'overview'}
      aiReading={
        AI_READING_SHOWN ? <AiReadingCard studentId={studentId} source={aiReadingSource} /> : undefined
      }
      onTab={(next) =>
        void navigate({
          to: '/students/$studentId',
          params: { studentId },
          search: next === 'overview' ? {} : { tab: next },
        })
      }
    />
  );
}

/**
 * Money.
 *
 * Under /invoices and not /fees, because the two are different questions
 * behind different permission modules: this reads invoicing_payments -
 * what has been billed, paid and settled - and fee structure is what the
 * school decided to charge in the first place.
 */
const finance = apiFinanceSource(api);

const invoicesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invoices',
  component: () => (
    <Gated path="/invoices">
      <FinanceScreen source={finance} />
    </Gated>
  ),
});

const admissions = apiAdmissionsSource(api);

const admissionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admissions',
  validateSearch: (search: Record<string, unknown>): { application?: string } =>
    typeof search['application'] === 'string' && search['application'] !== ''
      ? { application: search['application'] }
      : {},
  component: () => (
    <Gated path="/admissions">
      <AdmissionsScreen source={admissions} />
    </Gated>
  ),
});

const hr = apiStaffSource(api);

const staffRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/staff',
  component: () => (
    <Gated path="/staff">
      <StaffScreen source={hr} />
    </Gated>
  ),
});

/*
 * The document is fetched by hand because it is HTML, so the source needs
 * the base URL and the session's own token reader - `ensureSession`, not a
 * second idea of what signed in means.
 */
const certificates = apiCertificateSource(api, baseUrl(), async () => {
  const session = await ensureSession();
  return session?.accessToken ?? null;
});

/** The profile's reads; consent and certificates through the sources those screens already use. */
const profileSource = apiProfileSource(api, {
  consent: inlineConsentSource,
  certificates,
  photoUrl: (id) => source.photoUrl(id),
  fetch: (path, init) => authedFetch(path, init),
});

/**
 * The AI reading under the profile's header (S4-AI-11) is set aside for now
 * (S4-WEB-157): the owner is taking the AI features later, and until then the
 * card only said the add-on was off. Set this to true to bring it back; the
 * profile draws nothing in its place while it is false.
 */
export const AI_READING_SHOWN: boolean = false;
/** The AI reading under the profile's header (S4-AI-11). */
const aiReadingSource = apiAiReadingSource(api);
/** AI readings to review (S4-WEB-96): exams_grading W approves, edits or drops a draft before a family sees it. */
const readingReviewSource = apiReadingReviewSource(api);

const certificatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/certificates',
  component: () => (
    <Gated path="/certificates">
      <CertificatesScreen source={certificates} students={source} />
    </Gated>
  ),
});

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => <Landing />,
});

/**
 * Where signing in lands.
 *
 * The school dashboard, for whoever can open it. Somebody who cannot was shown
 * its no-permission state as the first thing after signing in - the platform
 * team, whose console has no school dashboard at all (owner, 2026-11-12). So
 * they go to their own home, and anybody else to the first screen the rail
 * offers them. Only somebody who can open nothing meets the refusal.
 */
export function landingFor(reach: ReadonlySet<string> | null): string | null {
  if (!reach || reach.has(MODULE_OF['/']!)) return null;
  if (reach.has('platform_tenants')) return '/platform/home';
  const first = reachableNav(reach)
    .flatMap((group) => group.items)
    .find((item) => item.to !== '/');
  return first?.to ?? null;
}

function Landing() {
  const modules = useModules();
  const navigate = useNavigate();
  const reach = useMemo(() => (modules ? new Set(modules.modules.map((m) => m.key)) : null), [modules]);
  const elsewhere = landingFor(reach);
  useEffect(() => {
    if (elsewhere) void navigate({ to: elsewhere, replace: true });
  }, [elsewhere, navigate]);
  if (elsewhere) return null;
  return (
    <Gated path="/">
      <DashboardScreen />
    </Gated>
  );
}

const attendanceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/attendance',
  component: () => (
    <Gated path="/attendance">
      <AttendanceScreen />
    </Gated>
  ),
});

const auditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/governance',
  component: () => (
    <Gated path="/governance">
      <AuditScreen />
    </Gated>
  ),
});

const rolesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/governance/roles',
  component: () => (
    // The same module as the trail it sits beside: roles and audit are one
    // section of the product, and a school setting them apart would be setting
    // apart two halves of the same question.
    <Gated path="/governance">
      <PermissionDesigner />
    </Gated>
  ),
});

// People and access (S4-WEB-61): who has a login and which roles they hold.
const peopleSource = apiPeopleSource((path, init) => authedFetch(path, init), api);
const peopleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/governance/people',
  component: () => (
    <Gated path="/governance">
      <PeopleScreen source={peopleSource} />
    </Gated>
  ),
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: () => (
    <Gated path="/settings">
      <SettingsScreen source={inlineSettingsSource} />
    </Gated>
  ),
});

/**
 * Academic settings: a route of its own, not a tab.
 *
 * Gated on student_records rather than on roles_audit, which is what the rail
 * says and what the API's GET says. Reading the shape of the school is open to
 * everybody who works here; authoring it needs roles_audit at W, and the screen
 * checks that for itself and draws read-only without it. Gating the route on
 * the write would shut a class teacher out of a page they may perfectly well
 * look at - and `Gated` is not the security boundary anyway, the API is.
 */
const academicRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/academic',
  component: () => (
    <Gated path="/settings/academic">
      <AcademicScreen source={inlineAcademicSource} />
    </Gated>
  ),
});

/**
 * The school calendar (S4-WEB-90): events (S4-WEB-05) and the holidays,
 * closures and exam days that decide attendance (S3-WEB-11), on one page.
 * `events` R reads the events and W writes and publishes them; the holidays
 * are written under attendance. Either module opens it.
 */
const calendarRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/calendar',
  component: () => (
    <Gated path="/calendar">
      <EventsScreen source={apiEventsSource(api)} />
    </Gated>
  ),
});

/** /events was the events page's own address until the two became one. It goes to the calendar rather than to a 404. */
const eventsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/events',
  beforeLoad: () => {
    // TanStack's redirect is a thrown value by design: the router catches it before anything renders.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw redirect({ to: '/calendar' });
  },
});

/** Library and inventory (S4-WEB-03): `library` R searches and reads, W issues and returns. */
const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library',
  component: () => (
    <Gated path="/library">
      <LibraryScreen source={inlineLibrarySource} reports={inlineLibraryReportsSource} />
    </Gated>
  ),
});

/** Inventory (S4-WEB-36): `inventory` R reads stock and the ledger, W receives, issues and returns, A writes off and corrects. */
const inventoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/inventory',
  component: () => (
    <Gated path="/inventory">
      <InventoryScreen source={inlineInventorySource} kits={inlineKitSource} />
    </Gated>
  ),
});

/** Teacher appraisal (S4-WEB-07): evidence from the ERP, five competencies, self-review and acknowledgement. The API decides whose cycle a person may see. */
const appraisalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/appraisal',
  component: () => (
    <Gated path="/appraisal">
      <AppraisalScreen source={inlineAppraisalSource} />
    </Gated>
  ),
});

/** Group benchmarking (S4-GRP-01): campuses side by side by metric. group_benchmarking R; the API decides which campuses. */
const groupBenchmarkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/group/benchmark',
  component: () => (
    <Gated path="/group/benchmark">
      <BenchmarkScreen source={inlineBenchmarkSource} />
    </Gated>
  ),
});

/** Consolidated finance (S4-GRP-02): the group P&L by campus and month. group_finance R; the API decides which campuses. */
const groupFinanceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/group/finance',
  component: () => (
    <Gated path="/group/finance">
      <GroupFinanceScreen source={inlineGroupFinanceSource} />
    </Gated>
  ),
});

/** Fee-default risk (S4-WEB-10): a model's reminders to review. invoicing_payments W confirms or rejects each; a parent never reaches it. */
const promoteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/promote',
  component: () => (
    <Gated path="/promote">
      <PromoteScreen source={inlinePromoteSource} />
    </Gated>
  ),
});

/** Careers (S4-WEB-50): a school's postings and its applicants' pipeline. careers R reads; W posts and moves. */
const careersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/careers',
  component: () => (
    <Gated path="/careers">
      <CareersScreen source={inlineCareersSource} />
    </Gated>
  ),
});

const readingReviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ai-readings',
  component: () => (
    <Gated path="/ai-readings">
      <ReadingReviewScreen source={readingReviewSource} />
    </Gated>
  ),
});

const feeRiskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fee-risk',
  component: () => (
    <Gated path="/fee-risk">
      <FeeRiskScreen source={inlineFeeRiskSource} />
    </Gated>
  ),
});

/** Consent evidence (S4-WEB-11): the gap list, a pupil's history, record a grant or a withdrawal. `consent` R reads, W records. */
const consentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/consent',
  component: () => (
    <Gated path="/consent">
      <ConsentScreen source={inlineConsentSource} />
    </Gated>
  ),
});

/** Facilities & hostel (S4-WEB-04): `hostel` for the bed grid, `facilities` for jobs and spaces; the screen draws the tabs a person's cells allow. */
const facilitiesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/facilities',
  component: () => (
    <Gated path="/facilities">
      <FacilitiesScreen source={inlineFacilitiesSource} />
    </Gated>
  ),
});

/** Transport (S4-WEB-13): the `transport` module; routes, stops, vehicles, crew, pupil assignments and today's manifest. */
const transportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/transport',
  component: () => (
    <Gated path="/transport">
      <TransportScreen source={inlineTransportSource} />
    </Gated>
  ),
});

/*
 * Live tracking (S4-WEB-02): the same `transport` cell, so it is gated as
 * /transport is. The stream is read by hand (the browser's EventSource cannot
 * send the token), so the source takes the base URL and the session's token.
 */
const transportLive = apiLiveSource(api, baseUrl(), async () => (await ensureSession())?.accessToken ?? null);

const transportLiveRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/transport/live',
  component: () => (
    <Gated path="/transport">
      <TransportLiveScreen source={transportLive} />
    </Gated>
  ),
});

/** Alumni & donations (S4-WEB-06): `alumni` for the register and give-back, `donations` (money) for campaigns, donations and 80G receipts; the screen draws the tabs a person's cells allow. */
const alumniRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/alumni',
  component: () => (
    <Gated path="/alumni">
      <AlumniScreen source={inlineAlumniSource} />
    </Gated>
  ),
});

/**
 * The timetable: student_records reads the grid; writing, re-solving and covers are roles_audit.
 * The screen reads both levels from the person's grants, and the API refuses the rest.
 */
const timetableRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/timetable',
  validateSearch: (search: Record<string, unknown>): { campus?: string } =>
    typeof search['campus'] === 'string' ? { campus: search['campus'] } : {},
  component: function TimetableRoute() {
    const navigate = useNavigate();
    const { campus } = timetableRoute.useSearch();
    return (
      <Gated path="/timetable">
        <TimetableScreen source={apiTimetableSource(api)} campus={campus} onCreate={(branchId) => void navigate({ to: '/timetable/create', search: { campus: branchId } })} />
      </Gated>
    );
  },
});

/** The timetable creator (S4-WEB-51): the same two cells as the grid, behind the same gate. */
const timetableCreateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/timetable/create',
  validateSearch: (search: Record<string, unknown>): { campus?: string } =>
    typeof search['campus'] === 'string' ? { campus: search['campus'] } : {},
  component: function TimetableCreateRoute() {
    const navigate = useNavigate();
    const { campus } = timetableCreateRoute.useSearch();
    return (
      <Gated path="/timetable">
        <CreatorScreen
          source={apiCreatorSource(api)}
          campus={campus}
          onBack={(branchId) => void navigate({ to: '/timetable', search: { campus: branchId } })}
          onPublished={(branchId) => void navigate({ to: '/timetable', search: { campus: branchId } })}
        />
      </Gated>
    );
  },
});

/** The school's Claude add-on (S4-WEB-12): `claude_addon`; off (not bought) is drawn as ask-the-platform. */
const claudeAddonRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/claude',
  component: () => (
    <Gated path="/settings/claude">
      <AddonScreen source={inlineAddonSource} />
    </Gated>
  ),
});

/** The platform's Claude add-on switch per school (S4-WEB-12): `platform_ai_addon`. */
const platformAddonRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/claude-addon',
  component: () => (
    <Gated path="/platform/claude-addon">
      <PlatformAddonWithLink />
    </Gated>
  ),
});

function PlatformAddonWithLink() {
  const navigate = useNavigate();
  return (
    <PlatformAddonScreen
      source={inlinePlatformAddonSource}
      onSeeUsage={() => void navigate({ to: '/platform/claude-usage' })}
    />
  );
}

/** Claude usage and insights across the schools (owner, 2026-11-01): `platform_ai_addon`. */
const claudeUsageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/claude-usage',
  component: () => (
    <Gated path="/platform/claude-usage">
      <ClaudeUsageScreen source={claudeUsageSource} />
    </Gated>
  ),
});

/** The school's support desk (S4-PLT-02): the school's own `support` cell. */
const supportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/support',
  component: () => (
    <Gated path="/support">
      <SchoolSupportScreen source={inlineSchoolSupportSource} />
    </Gated>
  ),
});

/** The platform's support desk (S4-PLT-02): `platform_support`. */
const platformSupportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/support',
  component: () => (
    <Gated path="/platform/support">
      <SupportDeskScreen source={apiPlatformSupportSource(api)} />
    </Gated>
  ),
});

/** Adoption health and the sandbox reset (S4-PLT-02): `platform_tenants` reads, the API checks the reset's own cell. */
const platformAdoptionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/adoption',
  component: () => (
    <Gated path="/platform/adoption">
      <AdoptionScreen source={inlineAdoptionSource} />
    </Gated>
  ),
});

/** The GSTIN invoices are issued under: invoicing_payments, as the API's GET is. */
// A school's campuses (owner, 2026-11-02): add, rename, close, reopen.
const campusesSource = apiCampusesSource(api);
function Campuses() {
  const modules = useModules();
  return (
    <Gated path="/settings/campuses">
      <CampusesScreen source={campusesSource} onChanged={() => modules?.reload?.()} />
    </Gated>
  );
}
const campusesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/campuses',
  component: Campuses,
});

/** The school's own modules, read-only, and asking for one (S4-PLT-09): `support`. */
const myModulesSource = apiMyModulesSource(api);
const myModulesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/modules',
  component: () => (
    <Gated path="/settings/modules">
      <ModulesScreen source={myModulesSource} />
    </Gated>
  ),
});

const gstRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/gst',
  component: () => (
    <Gated path="/settings/gst">
      <GstScreen source={inlineGstSource} />
    </Gated>
  ),
});

/**
 * What the school decided to charge.
 *
 * Its own path and its own module. `/invoices` reads
 * `invoicing_payments` - what has been billed, paid and settled - and
 * this reads `fee_structure`, which is the decision that comes before
 * any of that.
 */
const fees = apiFeesSource(api);

const feesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fees',
  component: () => (
    <Gated path="/fees">
      <FeeStructureScreen source={fees} />
    </Gated>
  ),
});

/**
 * The ops console.
 *
 * Not in the nav rail and not gated by a module: it is not a school's
 * screen, and a school user reaching it is refused by the API rather
 * than hidden from by the rail. Operators know the address.
 */
const platform = apiPlatformSource(api);

const opsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform',
  component: () => <Ops />,
});

/**
 * The course review queue (S3-WEB-14).
 *
 * Beside the ops console and for the same people: not a school's screen, so not
 * in the rail and not gated by a module. A school user reaching it is refused
 * by the API, and the screen says so.
 */
const reviewSource = apiReviewSource(api);
const shortsSource = apiShortsSource(api);

/** The shorts queue (S4-WEB-21, ADR-0024), on the market_moderation cell. */
const shortsReviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/shorts',
  component: () => <ShortsReviewScreen source={shortsSource} />,
});

const communitySource = apiCommunitySource(api);
const marketplaceSource = apiMarketplaceSource(api);

/** The marketplace's numbers (S4-WEB-16), on the marketplace_analytics cell. */
const marketplaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/marketplace',
  component: () => <MarketplaceScreen source={marketplaceSource} />,
});

/** Reviews and reported doubts (S4-WEB-23), on the market_moderation cell. */
const communityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/community',
  component: () => <CommunityScreen source={communitySource} />,
});

const moderationSource = apiModerationSource(api);
const payoutsSource = apiPayoutsSource(api);

/** Reported courses (S4-WEB-17), on the market_moderation cell. */
const reportedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/reported',
  component: () => <ReportedCoursesScreen source={moderationSource} />,
});

const oversightSource = apiOversightSource(api);

/** Careers network oversight (S4-PLT-04), on the careers_moderation cell (S4-API-54). */
const careersOversightRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/careers',
  component: () => <CareersOversightScreen source={oversightSource} />,
});

/** Creators' payout lines and statements (S4-WEB-17), on the creator_payouts cell. */
const payoutsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/payouts',
  component: () => <CreatorPayoutsScreen source={payoutsSource} />,
});

/** The vendor super admin panel (S4-PLT-51, ADR-0032), on the marketplace_vendors cell. */
const sellersSource = apiSellersSource(api);
const sellersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/sellers',
  component: () => <SellersScreen source={sellersSource} />,
});

/** The KYC and bank-change queues (S4-MKT-04), on the marketplace_vendors cell. */
const vendorReviewSource = apiVendorReviewSource(api);
const vendorReviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/vendors',
  component: () => <VendorReviewScreen source={vendorReviewSource} />,
});

/** White-label brands (S4-PLT-08), on the white_label cell. */
const brandsSource = apiBrandsSource(api);
/** A customer opened from the brand form is put on a plan (S4-PLT-52). */
const brandPlans = () => plansSource.plans().then((list) => list.items);
const brandsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/brands',
  component: () => <BrandsScreen source={brandsSource} schools={schoolsSource} plans={brandPlans} />,
});

const creatorKycSource = apiCreatorKycSource(api);

const reviewsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/reviews',
  component: () => <Reviews />,
});

function Reviews() {
  const go = useGo();
  return (
    <ReviewsScreen
      source={reviewSource}
      kyc={creatorKycSource}
      onCreator={(entry) => go(`/platform/creators/${entry.id}`)}
      onPreview={(_preview, review) => {
        // The reviewer's preview (S3-API-53), not a support session: the
        // console stays the platform's, and the learner's player opens on the
        // course under review, fed by the preview and nothing else.
        go(`/platform/reviews/${review.id}/preview`);
      }}
    />
  );
}

/**
 * Creators and their KYC (S4-WEB-14): the platform's creator_kyc cell. The
 * list reads every state; a profile is one queue entry, with that creator's
 * courses from the review queue beside it.
 */
const creatorsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/creators',
  component: () => <Creators />,
});

function Creators() {
  const go = useGo();
  return (
    <Gated path="/platform/creators">
      <CreatorsScreen source={creatorKycSource} onOpen={(creator) => go(`/platform/creators/${creator.id}`)} />
    </Gated>
  );
}

const creatorProfileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/creators/$creatorId',
  component: CreatorProfile,
});

function CreatorProfile() {
  const { creatorId } = creatorProfileRoute.useParams();
  const go = useGo();
  return (
    <Gated path="/platform/creators">
      <CreatorProfileScreen
        source={creatorKycSource}
        id={creatorId}
        reviews={reviewSource}
        onBack={() => go('/platform/creators')}
        onOpenReviews={() => go('/platform/reviews')}
      />
    </Gated>
  );
}

/**
 * The lesson player over a reviewer's preview (S3-API-53). The review id names
 * the course; the API decides whether a live preview of it is this reviewer's.
 */
const reviewPreviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/reviews/$reviewId/preview',
  component: ReviewPreview,
});

function ReviewPreview() {
  const { reviewId } = reviewPreviewRoute.useParams();
  const go = useGo();
  const t = useStrings();
  const source = useMemo(() => apiPreviewPlayerSource(api, reviewId), [reviewId]);
  return (
    <PlayerScreen
      source={source}
      courseId={reviewId}
      lead={t.reviews.previewPlayerLead}
      backLabel={t.reviews.previewBack}
      module={t.reviews.module}
      explain={(status) =>
        status === 410 ? t.reviews.previewEnded : status === 409 ? t.reviews.previewClosed : undefined
      }
      resolveUrl={(path) => (path.startsWith('/') ? `${baseUrl()}${path}` : path)}
      onBack={() => go('/platform/reviews')}
    />
  );
}

/**
 * The network commission rate (S2-PAY-16).
 *
 * Beside the review queue, for the same reason it is not in the rail: the API
 * answers who may, from the platform's network_commission cell, and the
 * screen says so when it refuses.
 */
const commissionSource = apiCommissionSource(api);

const commissionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/commission',
  component: () => <CommissionScreen source={commissionSource} />,
});

/**
 * Network refund disputes (S3-WEB-16). The API answers who may decide, from the
 * platform's network_disputes cell, and the screen says so when it refuses.
 */
const disputeSource = apiDisputeSource(api);

const disputesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/disputes',
  component: () => <DisputesScreen source={disputeSource} />,
});

/**
 * Schools, plans and MRR (S4-PLT-01): the handoff's /platform/tenants. Like
 * the commission rate it is not in the rail; the API answers who may, from
 * the platform's platform_tenants cell, and the screen says so when it refuses.
 */
const plansSource = apiPlansSource(api);
// Products sold to schools, on the same page (S4-PLT-07).
const productsSource = apiProductsSource(api);
// A school's modules as tiles, from the same page (S4-PLT-09).
// Acting as one user of a school, from the same screen (S4-PLT-03).
const actingSource = apiImpersonationSource(api);

function Tenants() {
  const modules = useModules();
  const navigate = useNavigate();
  return (
    <PlatformTenantsScreen
      section="schools"
      source={plansSource}
      schools={schoolsSource}
      onViewSchool={(schoolId) => void navigate({ to: '/platform/schools/$schoolId', params: { schoolId } })}
      acting={actingSource}
      onActing={(session) => {
        // As a support session does: the token is held in memory and the
        // context re-read, so the console becomes that person's, with the band.
        enterSupport({
          accessToken: session.accessToken,
          expiresIn: session.expiresIn,
          tenantSlug: session.schoolId,
        });
        modules?.reload?.();
      }}
    />
  );
}

const tenantsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/tenants',
  component: Tenants,
});

// One school, for the platform (S4-PLT-11): reached from its card on Schools.
function SchoolPage() {
  const { schoolId } = useParams({ from: '/platform/schools/$schoolId' });
  const navigate = useNavigate();
  // One source per school, not per render: the panel reloads when its source changes.
  const campuses = useMemo(() => apiSchoolCampusesSource(api, schoolId), [schoolId]);
  const people = useMemo(() => platformSchoolPeopleSource((path, init) => authedFetch(path, init), schoolId), [schoolId]);
  const roles = useMemo(() => platformSchoolRolesSource((path, init) => authedFetch(path, init), schoolId), [schoolId]);
  return (
    <Gated path="/platform/tenants">
      <SchoolDetailScreen
        schoolId={schoolId}
        campuses={campuses}
        people={people}
        roles={roles}
        schools={schoolsSource}
        plans={plansSource}
        products={productsSource}
        addon={inlinePlatformAddonSource}
        onBack={() => void navigate({ to: '/platform/tenants' })}
        onManagePlans={() => void navigate({ to: '/platform/tenants' })}
        onManageClaude={() => void navigate({ to: '/platform/claude-addon' })}
      />
    </Gated>
  );
}

// The platform home (S4-PLT-13).
function PlatformHome() {
  const navigate = useNavigate();
  return (
    <Gated path="/platform/home">
      <PlatformHomeScreen
        plans={plansSource}
        schools={schoolsSource}
        usage={claudeUsageSource}
        support={apiPlatformSupportSource(api)}
        security={securityAlertsSource}
        onGo={(path) => void navigate({ to: path })}
      />
    </Gated>
  );
}

const securityAlertsSource = {
  async alerts() {
    const { data, response } = await api.GET('/v1/platform/security/alerts');
    if (!response.ok || !data) throw new Error(`alerts ${response.status}`);
    return data.items;
  },
};

const platformHomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/home',
  component: PlatformHome,
});

// The platform's audit trail (S4-PLT-14).
function PlatformAudit() {
  const navigate = useNavigate();
  return (
    <Gated path="/platform/audit">
      <PlatformAuditScreen
        schools={schoolsSource}
        onSchool={(schoolId) => void navigate({ to: '/platform/schools/$schoolId', params: { schoolId } })}
      />
    </Gated>
  );
}

const platformAuditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/audit',
  component: PlatformAudit,
});

// Announcements (S4-PLT-17): the platform writes them; every console's banner reads them.
const announcementsSource = apiAnnouncementsSource(api);
setBannerSource(announcementsSource);
const announcementsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/announcements',
  component: () => (
    <Gated path="/platform/announcements">
      <PlatformAnnouncementsScreen source={announcementsSource} />
    </Gated>
  ),
});

// Integrations and system health (S4-PLT-16, S4-PLT-18): one read, two pages.
const systemSource = apiSystemSource(api);
const integrationsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/integrations',
  component: () => (
    <Gated path="/platform/integrations">
      <SystemScreen source={systemSource} section="integrations" />
    </Gated>
  ),
});
const systemHealthRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/system',
  component: () => (
    <Gated path="/platform/system">
      <SystemScreen source={systemSource} section="health" />
    </Gated>
  ),
});

// App versions and the minimum build (S4-PLT-25).
const appVersionsSource = apiAppVersionsSource(api);
const appVersionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/apps',
  component: () => (
    <Gated path="/platform/apps">
      <AppVersionsScreen source={appVersionsSource} />
    </Gated>
  ),
});

// New schools' setup checklist (S4-PLT-26).
const onboardingSource = apiOnboardingSource(api);
const onboardingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/onboarding',
  component: () => (
    <Gated path="/platform/onboarding">
      <OnboardingScreen source={onboardingSource} />
    </Gated>
  ),
});

// Renewals and trial ends (S4-PLT-27).
const renewalsSource = apiRenewalsSource(api);
const renewalsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/renewals',
  component: () => (
    <Gated path="/platform/renewals">
      <RenewalsScreen source={renewalsSource} />
    </Gated>
  ),
});

// The sales pipeline (S4-PLT-37). A lead's trial opens a school with the
// Schools page's own form, so it takes that source and the plans.
const leadsSource = apiLeadsSource(api);
const salesPlans = () => plansSource.plans().then((list) => list.items);
const leadsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/sales',
  component: () => (
    <Gated path="/platform/sales">
      <SalesPipelineScreen source={leadsSource} schools={schoolsSource} plans={salesPlans} />
    </Gated>
  ),
});

// The quote builder (S4-PLT-36): products, modules and students, priced and printed.
const quotesSource = apiQuotesSource(api);
const quotesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/quotes',
  component: () => (
    <Gated path="/platform/quotes">
      <QuoteBuilderScreen source={quotesSource} />
    </Gated>
  ),
});

// Board templates and state holidays (S4-PLT-38).
const templatesSource = apiTemplatesSource(api);
const templatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/templates',
  component: () => (
    <Gated path="/platform/templates">
      <TemplatesScreen source={templatesSource} />
    </Gated>
  ),
});

// NPS (S4-PLT-41): the platform's view, and the quarter's question in every
// school console, which the API asks only of whoever holds support W.
setNpsPromptSource(apiMyNpsSource(api));
const npsSource = apiNpsSource(api);
const npsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/nps',
  component: () => (
    <Gated path="/platform/nps">
      <NpsScreen source={npsSource} />
    </Gated>
  ),
});

// Every school moving to the next academic year (S4-PLT-28).
const rolloverSource = apiRolloverSource(api);
const rolloverRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/rollover',
  component: () => (
    <Gated path="/platform/rollover">
      <RolloverScreen source={rolloverSource} />
    </Gated>
  ),
});

// A school's students, staff and parents from its spreadsheets (S4-PLT-29).
const importSource = apiImportSource(api);
const importCentreRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/imports',
  component: () => (
    <Gated path="/platform/imports">
      <ImportCentreScreen source={importSource} />
    </Gated>
  ),
});

// Texts and WhatsApp per school against the plan allowance (S4-PLT-30).
const messagesSource = apiMessagesSource(api);
const messageUsageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/messages',
  component: () => (
    <Gated path="/platform/messages">
      <MessagesScreen source={messagesSource} />
    </Gated>
  ),
});

// Which school holds this phone or email (S4-PLT-31).
const findSource = apiFindSource(api);
const findPersonRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/find',
  component: () => (
    <Gated path="/platform/find">
      <FindPersonScreen source={findSource} />
    </Gated>
  ),
});

// Overdue platform invoices and their follow-up (S4-PLT-32).
const overdueSource = apiOverdueSource(api);
const overdueRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/overdue',
  component: () => (
    <Gated path="/platform/overdue">
      <OverdueScreen source={overdueSource} />
    </Gated>
  ),
});

// Support response times and satisfaction (S4-PLT-33).
const supportTimesSource = apiSupportTimesSource(api);
const supportTimesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/support-times',
  component: () => (
    <Gated path="/platform/support-times">
      <SupportTimesScreen source={supportTimesSource} />
    </Gated>
  ),
});

// Parents' DPDP data requests (S4-PLT-20): the platform watches, the school answers.
const platformRequestsSource = apiPlatformRequestsSource(api);
const schoolRequestsSource = apiSchoolRequestsSource(api);
const platformRequestsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/data-requests',
  component: () => (
    <Gated path="/platform/data-requests">
      <DataRequestsScreen source={platformRequestsSource} seat="platform" />
    </Gated>
  ),
});
const schoolRequestsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/data-requests',
  component: () => (
    <Gated path="/data-requests">
      <DataRequestsScreen source={schoolRequestsSource} seat="school" />
    </Gated>
  ),
});

// Feature flags per school (S4-PLT-19).
const flagsSource = apiFlagsSource(api);
const flagsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/flags',
  component: () => (
    <Gated path="/platform/flags">
      <FlagsScreen source={flagsSource} />
    </Gated>
  ),
});

// The platform's billing (S4-PLT-21).
const billingSource = apiBillingSource(api, (path) => authedFetch(path));
const billingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/billing',
  component: () => (
    <Gated path="/platform/billing">
      <BillingScreen source={billingSource} />
    </Gated>
  ),
});

// The platform team (S4-PLT-15).
const platformTeamSource = apiTeamSource(api);
const platformTeamRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/team',
  component: () => (
    <Gated path="/platform/team">
      <PlatformTeamScreen source={platformTeamSource} />
    </Gated>
  ),
});

const schoolPageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/schools/$schoolId',
  component: SchoolPage,
});

// The plans, on a page of their own (owner, 2026-11-01).
const platformPlansRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/plans',
  component: () => <PlatformTenantsScreen section="plans" source={plansSource} />,
});

function Ops() {
  const modules = useModules();
  return (
    <OpsScreen
      source={platform}
      onOpened={(session) => {
        /*
         * The console becomes the school's from here.
         *
         * The support token is held in memory and `/v1/me/context` is
         * read again, which returns that school and the operator's
         * name - so the band appears, the rail is the school's, and
         * every screen below is theirs.
         */
        enterSupport({
          accessToken: session.accessToken,
          expiresIn: session.expiresIn,
          tenantSlug: session.schoolId,
        });
        modules?.reload?.();
      }}
    />
  );
}

/**
 * Smart LMS: the content library and the classroom channel (S3-WEB-03).
 *
 * This said S3-WEB-04 while it was a placeholder, which is the lesson player -
 * a screen this one leads into rather than this one.
 */
const lms = apiLmsSource(api);

const lmsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lms',
  component: () => (
    <Gated path="/lms">
      <LmsScreen source={lms} />
    </Gated>
  ),
});

/** Doubts and study groups, over the same chat API as the classroom channel (S3-WEB-05). */
const doubtsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lms/doubts',
  component: () => (
    <Gated path="/lms/doubts">
      <DoubtsScreen source={lms} />
    </Gated>
  ),
});

/** Courses and their moderated discussions (S3-WEB-08). */
const courses = apiCoursesSource(api);

const coursesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lms/courses',
  component: () => (
    <Gated path="/lms/courses">
      <CoursesScreen source={courses} />
    </Gated>
  ),
});

/**
 * The lesson player (S3-WEB-04). Gated as the rest of /lms/courses is: it is
 * the same smart_lms cell, and the playback link is signed by the API.
 * `?lesson=` opens one chapter on arrival.
 */
const player = apiPlayerSource(api);

const playerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lms/courses/$courseId/play',
  validateSearch: (search: Record<string, unknown>): { lesson?: string } =>
    typeof search['lesson'] === 'string' && search['lesson'] !== '' ? { lesson: search['lesson'] } : {},
  component: LessonPlayer,
});

function LessonPlayer() {
  const { courseId } = playerRoute.useParams();
  const { lesson } = playerRoute.useSearch();
  const go = useGo();
  return (
    <Gated path="/lms/courses">
      <PlayerScreen
        source={player}
        courseId={courseId}
        initialLessonId={lesson}
        // The API hands back a path on its own host; the console may be served from another.
        resolveUrl={(path) => (path.startsWith('/') ? `${baseUrl()}${path}` : path)}
        onBack={() => go('/lms/courses')}
      />
    </Gated>
  );
}

/**
 * Course authoring (S3-WEB-06): sections, lessons, price and review.
 *
 * `?course=` opens one course on arrival, which is what the Courses screen's
 * "Edit this course" link points at.
 */
const authoring = apiAuthoringSource(api);

const authorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lms/author',
  validateSearch: (search: Record<string, unknown>): { course?: string } =>
    typeof search['course'] === 'string' && search['course'] !== '' ? { course: search['course'] } : {},
  component: AuthorCourses,
});

const networkSource = apiNetworkSource(api);
const salesSource = apiSalesSource(api);

function AuthorCourses() {
  const { course } = authorRoute.useSearch();
  return (
    <Gated path="/lms/author">
      <CourseAuthoringScreen source={authoring} network={networkSource} sales={salesSource} initialCourseId={course} />
    </Gated>
  );
}

/**
 * AI Exam Studio (S3-WEB-02), at the handoff's own address.
 *
 * `?paper=` opens one paper on arrival, which is what a link from the HOD's
 * sign-off queue needs to point at.
 */
const exams = apiExamsSource(api);

const planner = apiPlannerSource(api);

const examPlannerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/exams/planner',
  component: ExamPlanner,
});

function ExamPlanner() {
  return (
    <Gated path="/exams/planner">
      <ExamPlannerScreen source={planner} />
    </Gated>
  );
}

/**
 * Mark entry (S4-WEB-103), reached from a class on the planner: `?exam=` is the
 * class's exam, `paper` and `section` open on a subject and section.
 */
const marks = apiMarkSource(api);

const examMarksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/exams/marks',
  validateSearch: (search: Record<string, unknown>): { exam?: string; paper?: string; section?: string } => {
    const pick = (k: string) => (typeof search[k] === 'string' && search[k] !== '' ? (search[k] as string) : undefined);
    const exam = pick('exam');
    const paper = pick('paper');
    const section = pick('section');
    return { ...(exam ? { exam } : {}), ...(paper ? { paper } : {}), ...(section ? { section } : {}) };
  },
  component: ExamMarks,
});

function ExamMarks() {
  const { exam, paper, section } = examMarksRoute.useSearch();
  return (
    <Gated path="/exams/marks">
      <MarkEntryScreen source={marks} examId={exam} initialPaperId={paper} initialSectionId={section} />
    </Gated>
  );
}

/**
 * Assessment scheme settings (S4-WEB-104): how a term's marks are put together
 * per class. Reached from Settings -> Academic and from the exam planner; it
 * reads the exams_grading module, and only A edits.
 */
const assessmentSource = apiAssessmentSource(api);

const assessmentSchemesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/assessment',
  component: () => (
    <Gated path="/settings/assessment">
      <AssessmentSchemesScreen source={assessmentSource} />
    </Gated>
  ),
});

/**
 * Internal assessment (S4-WEB-105): attendance and homework marks worked out
 * from the registers, confirmed or overridden by the teacher, and published to
 * parents. `section`, `subject` and `term` open it on a sheet.
 */
const internalSource = apiInternalSource(api);

const examInternalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/exams/internal',
  validateSearch: (search: Record<string, unknown>): { section?: string; subject?: string; term?: string } => {
    const pick = (k: string) => (typeof search[k] === 'string' && search[k] !== '' ? (search[k] as string) : undefined);
    const section = pick('section');
    const subject = pick('subject');
    const term = pick('term');
    return { ...(section ? { section } : {}), ...(subject ? { subject } : {}), ...(term ? { term } : {}) };
  },
  component: ExamInternal,
});

function ExamInternal() {
  const { section, subject, term } = examInternalRoute.useSearch();
  return (
    <Gated path="/exams/internal">
      <InternalAssessmentScreen source={internalSource} initialSection={section} initialSubject={subject} initialTerm={term} />
    </Gated>
  );
}

const examStudioRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/exams/studio',
  validateSearch: (search: Record<string, unknown>): { paper?: string } =>
    typeof search['paper'] === 'string' && search['paper'] !== '' ? { paper: search['paper'] } : {},
  component: ExamStudio,
});

function ExamStudio() {
  const { paper } = examStudioRoute.useSearch();
  return (
    <Gated path="/exams/studio">
      <ExamStudioScreen source={exams} initialPaperId={paper} />
    </Gated>
  );
}

/**
 * Answer-sheet scans and the review queue (S4-WEB-18). Reached from the studio's
 * marks step rather than the rail, with the paper in the address. Gated inside the
 * screen: it needs exams_grading W, which the rail's R-level entry does not say.
 */
const sheets = apiSheetsSource(api);

const answerSheetsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/exams/scans',
  validateSearch: (search: Record<string, unknown>): { paper?: string } =>
    typeof search['paper'] === 'string' && search['paper'] !== '' ? { paper: search['paper'] } : {},
  component: AnswerSheets,
});

function AnswerSheets() {
  const { paper } = answerSheetsRoute.useSearch();
  return <AnswerSheetScreen source={sheets} initialPaperId={paper} />;
}

/**
 * /exams was the rail's address while the screen was a placeholder, and it is
 * the one somebody types. It goes to the planner rather than to a 404.
 */
const examsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/exams',
  beforeLoad: () => {
    // TanStack's redirect is a thrown value by design: the router catches it before anything renders.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw redirect({ to: '/exams/planner' });
  },
});

const galleryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/gallery',
  // Not in the nav rail: it is a development page, not a section of the
  // product. It stays reachable because looking at the parts together is how
  // you notice that two of them do not sit well side by side.
  component: () => <Gallery />,
});

const placeholderRoutes = Object.entries(NOT_BUILT).map(([path, { title, item }]) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    component: () => (
      <Gated path={path}>
        <NotBuilt title={title} item={item} />
      </Gated>
    ),
  }),
);

export const routeTree = rootRoute.addChildren([
  ...placeholderRoutes,
  dashboardRoute,
  admissionsRoute,
  staffRoute,
  certificatesRoute,
  invoicesRoute,
  feesRoute,
  opsRoute,
  reviewsRoute,
  shortsReviewRoute,
  communityRoute,
  reportedRoute,
  careersOversightRoute,
  payoutsRoute,
  brandsRoute,
  sellersRoute,
  vendorReviewRoute,
  marketplaceRoute,
  disputesRoute,
  creatorsRoute,
  creatorProfileRoute,
  reviewPreviewRoute,
  commissionRoute,
  tenantsRoute,
  schoolPageRoute,
  platformHomeRoute,
  platformAuditRoute,
  platformTeamRoute,
  announcementsRoute,
  integrationsRoute,
  billingRoute,
  flagsRoute,
  platformRequestsRoute,
  supportTimesRoute,
  overdueRoute,
  findPersonRoute,
  messageUsageRoute,
  importCentreRoute,
  rolloverRoute,
  renewalsRoute,
  leadsRoute,
  quotesRoute,
  templatesRoute,
  npsRoute,
  onboardingRoute,
  appVersionsRoute,
  schoolRequestsRoute,
  systemHealthRoute,
  platformPlansRoute,
  attendanceRoute,
  auditRoute,
  rolesRoute,
  peopleRoute,
  studentsRoute,
  studentRoute,
  settingsRoute,
  academicRoute,
  lmsRoute,
  doubtsRoute,
  coursesRoute,
  authorRoute,
  playerRoute,
  gstRoute,
  campusesRoute,
  myModulesRoute,
  claudeAddonRoute,
  platformAddonRoute,
  claudeUsageRoute,
  supportRoute,
  platformSupportRoute,
  platformAdoptionRoute,
  calendarRoute,
  eventsRoute,
  libraryRoute,
  inventoryRoute,
  facilitiesRoute,
  transportRoute,
  transportLiveRoute,
  consentRoute,
  feeRiskRoute,
  readingReviewRoute,
  promoteRoute,
  careersRoute,
  groupBenchmarkRoute,
  groupFinanceRoute,
  appraisalRoute,
  alumniRoute,
  timetableRoute,
  timetableCreateRoute,
  examsRoute,
  answerSheetsRoute,
  examPlannerRoute,
  examMarksRoute,
  assessmentSchemesRoute,
  examInternalRoute,
  examStudioRoute,
  galleryRoute,
]);

