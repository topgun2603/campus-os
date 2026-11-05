import { Outlet, createRootRoute, createRoute, redirect, useNavigate, useParams } from '@tanstack/react-router';
import { AppShell } from '../shell/AppShell.js';
import { ModuleBoundary } from '../shell/ModuleBoundary.js';
import { NAV } from '../shell/nav.js';
import { page } from './chunks.js';
import { apiAnnouncementsSource, setBannerSource } from '../platform/announcements.source.js';
import { apiMyNpsSource, setNpsPromptSource } from '../platform/NpsPrompt.js';
import { api } from '../auth/session.js';
import { NoPermissionState } from '../ui/screen.js';
import { useModules } from '../shell/modules-context.js';
import { useTenant } from '../shell/tenant-context.js';
import { useHealthAlerts, useWaitingOnMe } from '../shell/alerts.js';
import { apiApprovalSource } from '../approvals/approvals.source.js';

/*
 * Every screen, from the chunk of the plug-in module it belongs to (ADR-0029,
 * S4-WEB-34). Nothing here may import a screen or its source directly: anything
 * this file imports is in the bundle of every school.
 */
const DashboardPage = page('dashboard', 'DashboardPage');
const StudentsPage = page('administrative', 'StudentsPage');
const StudentProfilePage = page('administrative', 'StudentProfilePage');
const AdmissionsPage = page('administrative', 'AdmissionsPage');
const StaffPage = page('administrative', 'StaffPage');
const CertificatesPage = page('administrative', 'CertificatesPage');
const AuditPage = page('administrative', 'AuditPage');
const RolesPage = page('administrative', 'RolesPage');
const SettingsPage = page('administrative', 'SettingsPage');
const AcademicPage = page('administrative', 'AcademicPage');
const CampusesPage = page('administrative', 'CampusesPage');
const MyModulesPage = page('administrative', 'MyModulesPage');
const AddonPage = page('administrative', 'AddonPage');
const ConsentPage = page('administrative', 'ConsentPage');
const AlumniPage = page('administrative', 'AlumniPage');
const SupportPage = page('administrative', 'SupportPage');
const SchoolRequestsPage = page('administrative', 'SchoolRequestsPage');
const BenchmarkPage = page('administrative', 'BenchmarkPage');
const PromotePage = page('administrative', 'PromotePage');
const AttendancePage = page('academics', 'AttendancePage');
const CalendarPage = page('academics', 'CalendarPage');
const TimetablePage = page('academics', 'TimetablePage');
const TimetableCreatePage = page('academics', 'TimetableCreatePage');
const AppraisalPage = page('academics', 'AppraisalPage');
const ExamStudioPage = page('examinations', 'ExamStudioPage');
const AnswerSheetsPage = page('examinations', 'AnswerSheetsPage');
const InvoicesPage = page('accounts', 'InvoicesPage');
const FeesPage = page('accounts', 'FeesPage');
const FeeRiskPage = page('accounts', 'FeeRiskPage');
const GstPage = page('accounts', 'GstPage');
const GroupFinancePage = page('accounts', 'GroupFinancePage');
const LibraryPage = page('library', 'LibraryPage');
const FacilitiesPage = page('hostel', 'FacilitiesPage');
const EventsPage = page('events', 'EventsPage');
const LmsPage = page('learning', 'LmsPage');
const DoubtsPage = page('learning', 'DoubtsPage');
const CoursesPage = page('learning', 'CoursesPage');
const AuthoringPage = page('learning', 'AuthoringPage');
const LessonPlayerPage = page('learning', 'LessonPlayerPage');
const TransportPage = page('transport', 'TransportPage');
const TransportLivePage = page('transport', 'TransportLivePage');
const Gallery = page('gallery', 'Gallery');
const OpsPage = page('platform', 'OpsPage');
const ReviewsPage = page('platform', 'ReviewsPage');
const ShortsReviewPage = page('platform', 'ShortsReviewPage');
const CommunityPage = page('platform', 'CommunityPage');
const ReportedPage = page('platform', 'ReportedPage');
const PayoutsPage = page('platform', 'PayoutsPage');
const BrandsPage = page('platform', 'BrandsPage');
const SellersPage = page('platform', 'SellersPage');
const VendorReviewPage = page('platform', 'VendorReviewPage');
const MarketplacePage = page('platform', 'MarketplacePage');
const DisputesPage = page('platform', 'DisputesPage');
const CreatorsPage = page('platform', 'CreatorsPage');
const CreatorProfilePage = page('platform', 'CreatorProfilePage');
const ReviewPreviewPage = page('platform', 'ReviewPreviewPage');
const CommissionPage = page('platform', 'CommissionPage');
const TenantsPage = page('platform', 'TenantsPage');
const SchoolPage = page('platform', 'SchoolPage');
const PlatformHomePage = page('platform', 'PlatformHomePage');
const PlatformAuditPage = page('platform', 'PlatformAuditPage');
const PlatformTeamPage = page('platform', 'PlatformTeamPage');
const AnnouncementsPage = page('platform', 'AnnouncementsPage');
const IntegrationsPage = page('platform', 'IntegrationsPage');
const BillingPage = page('platform', 'BillingPage');
const FlagsPage = page('platform', 'FlagsPage');
const PlatformRequestsPage = page('platform', 'PlatformRequestsPage');
const SupportTimesPage = page('platform', 'SupportTimesPage');
const OverduePage = page('platform', 'OverduePage');
const FindPersonPage = page('platform', 'FindPersonPage');
const MessageUsagePage = page('platform', 'MessageUsagePage');
const ImportCentrePage = page('platform', 'ImportCentrePage');
const RolloverPage = page('platform', 'RolloverPage');
const RenewalsPage = page('platform', 'RenewalsPage');
const LeadsPage = page('platform', 'LeadsPage');
const QuotesPage = page('platform', 'QuotesPage');
const TemplatesPage = page('platform', 'TemplatesPage');
const NpsPage = page('platform', 'NpsPage');
const OnboardingPage = page('platform', 'OnboardingPage');
const AppVersionsPage = page('platform', 'AppVersionsPage');
const SystemHealthPage = page('platform', 'SystemHealthPage');
const PlatformPlansPage = page('platform', 'PlatformPlansPage');
const PlatformAddonPage = page('platform', 'PlatformAddonPage');
const ClaudeUsagePage = page('platform', 'ClaudeUsagePage');
const SupportDeskPage = page('platform', 'SupportDeskPage');
const AdoptionPage = page('platform', 'AdoptionPage');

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
const MODULE_OF: Record<string, string> = Object.fromEntries(
  NAV.flatMap((g) => g.items.map((i) => [i.to, i.module] as const)),
);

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
    <AppShell alerts={{ count, to: down ? '/platform/system' : '/' }}>
      <ModuleBoundary>
        <Outlet />
      </ModuleBoundary>
    </AppShell>
  );
}

/** The bell's source: the same endpoint the dashboard's approval queue reads. */
const shellApprovals = apiApprovalSource(api);
// Asked only of a platform operator, so the screen it lives beside stays in their chunk.
const shellHealthAlerts = (): Promise<number> =>
  import('../platform/SystemScreen.js').then(({ apiSystemSource }) => apiSystemSource(api).alerts!());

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
      <h1 className="ais-type-page-title">{title}</h1>
      <p className="ais-type-body">
        This screen is not built yet. It arrives with <code className="notbuilt-item">{item}</code>.
      </p>
      <p className="ais-type-meta">
        <code className="notbuilt-item">node scripts/backlog.mjs show {item}</code>
      </p>
    </div>
  );
}

function NotFound() {
  return (
    <div className="notbuilt">
      <h1 className="ais-type-page-title">No such page</h1>
      <p className="ais-type-body">
        Nothing in this console answers to that address. The nav rail lists everything there is.
      </p>
    </div>
  );
}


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
      <StudentsPage />
    </Gated>
  ),
});

/**
 * A student's profile.
 *
 * The row click-through has to land somewhere, and the 360° profile is
 * S4-WEB-01 - it needs the risk model that does not exist. So the link is real
 * and the screen says so, rather than the row being un-clickable or the link
 * being a 404 that reads like a bug in the list.
 */
const studentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/students/$studentId',
  component: StudentProfile,
});

function StudentProfile() {
  const { studentId } = useParams({ from: '/students/$studentId' });
  return <StudentProfilePage studentId={studentId} />;
}

/**
 * Money.
 *
 * Under /invoices and not /fees, because the two are different questions
 * behind different permission modules: this reads invoicing_payments -
 * what has been billed, paid and settled - and fee structure is what the
 * school decided to charge in the first place.
 */

const invoicesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invoices',
  component: () => (
    <Gated path="/invoices">
      <InvoicesPage />
    </Gated>
  ),
});


const admissionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admissions',
  validateSearch: (search: Record<string, unknown>): { application?: string } =>
    typeof search['application'] === 'string' && search['application'] !== ''
      ? { application: search['application'] }
      : {},
  component: () => (
    <Gated path="/admissions">
      <AdmissionsPage />
    </Gated>
  ),
});


const staffRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/staff',
  component: () => (
    <Gated path="/staff">
      <StaffPage />
    </Gated>
  ),
});

const certificatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/certificates',
  component: () => (
    <Gated path="/certificates">
      <CertificatesPage />
    </Gated>
  ),
});

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => (
    <Gated path="/">
      <DashboardPage />
    </Gated>
  ),
});

const attendanceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/attendance',
  component: () => (
    <Gated path="/attendance">
      <AttendancePage />
    </Gated>
  ),
});

const auditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/governance',
  component: () => (
    <Gated path="/governance">
      <AuditPage />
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
      <RolesPage />
    </Gated>
  ),
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: () => (
    <Gated path="/settings">
      <SettingsPage />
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
      <AcademicPage />
    </Gated>
  ),
});

/** The school calendar: attendance, as the register it decides is. Everyone on a campus reads it; the API says who writes. */
const calendarRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/calendar',
  component: () => (
    <Gated path="/calendar">
      <CalendarPage />
    </Gated>
  ),
});

/**
 * Events and the calendar (S4-WEB-05): `events` R reads, W writes and publishes to the apps.
 * Holidays and closures on the same grid are the school calendar's, under attendance.
 */
const eventsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/events',
  component: () => (
    <Gated path="/events">
      <EventsPage />
    </Gated>
  ),
});

/** Library and inventory (S4-WEB-03): `library` R searches and reads, W issues and returns. */
const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library',
  component: () => (
    <Gated path="/library">
      <LibraryPage />
    </Gated>
  ),
});

/** Teacher appraisal (S4-WEB-07): evidence from the ERP, five competencies, self-review and acknowledgement. The API decides whose cycle a person may see. */
const appraisalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/appraisal',
  component: () => (
    <Gated path="/appraisal">
      <AppraisalPage />
    </Gated>
  ),
});

/** Group benchmarking (S4-GRP-01): campuses side by side by metric. group_benchmarking R; the API decides which campuses. */
const groupBenchmarkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/group/benchmark',
  component: () => (
    <Gated path="/group/benchmark">
      <BenchmarkPage />
    </Gated>
  ),
});

/** Consolidated finance (S4-GRP-02): the group P&L by campus and month. group_finance R; the API decides which campuses. */
const groupFinanceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/group/finance',
  component: () => (
    <Gated path="/group/finance">
      <GroupFinancePage />
    </Gated>
  ),
});

/** Fee-default risk (S4-WEB-10): a model's reminders to review. invoicing_payments W confirms or rejects each; a parent never reaches it. */
const promoteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/promote',
  component: () => (
    <Gated path="/promote">
      <PromotePage />
    </Gated>
  ),
});

const feeRiskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fee-risk',
  component: () => (
    <Gated path="/fee-risk">
      <FeeRiskPage />
    </Gated>
  ),
});

/** Consent evidence (S4-WEB-11): the gap list, a pupil's history, record a grant or a withdrawal. `consent` R reads, W records. */
const consentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/consent',
  component: () => (
    <Gated path="/consent">
      <ConsentPage />
    </Gated>
  ),
});

/** Facilities & hostel (S4-WEB-04): `hostel` for the bed grid, `facilities` for jobs and spaces; the screen draws the tabs a person's cells allow. */
const facilitiesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/facilities',
  component: () => (
    <Gated path="/facilities">
      <FacilitiesPage />
    </Gated>
  ),
});

/** Transport (S4-WEB-13): the `transport` module; routes, stops, vehicles, crew, pupil assignments and today's manifest. */
const transportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/transport',
  component: () => (
    <Gated path="/transport">
      <TransportPage />
    </Gated>
  ),
});

/* Live tracking (S4-WEB-02): the same `transport` cell, so it is gated as /transport is. */

const transportLiveRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/transport/live',
  component: () => (
    <Gated path="/transport">
      <TransportLivePage />
    </Gated>
  ),
});

/** Alumni & donations (S4-WEB-06): `alumni` for the register and give-back, `donations` (money) for campaigns, donations and 80G receipts; the screen draws the tabs a person's cells allow. */
const alumniRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/alumni',
  component: () => (
    <Gated path="/alumni">
      <AlumniPage />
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
        <TimetablePage campus={campus} onCreate={(branchId) => void navigate({ to: '/timetable/create', search: { campus: branchId } })} />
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
        <TimetableCreatePage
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
      <AddonPage />
    </Gated>
  ),
});

/** The platform's Claude add-on switch per school (S4-WEB-12): `platform_ai_addon`. */
const platformAddonRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/claude-addon',
  component: () => (
    <Gated path="/platform/claude-addon">
      <PlatformAddonPage />
    </Gated>
  ),
});

/** Claude usage and insights across the schools (owner, 2026-11-01): `platform_ai_addon`. */
const claudeUsageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/claude-usage',
  component: () => (
    <Gated path="/platform/claude-usage">
      <ClaudeUsagePage />
    </Gated>
  ),
});

/** The school's support desk (S4-PLT-02): the school's own `support` cell. */
const supportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/support',
  component: () => (
    <Gated path="/support">
      <SupportPage />
    </Gated>
  ),
});

/** The platform's support desk (S4-PLT-02): `platform_support`. */
const platformSupportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/support',
  component: () => (
    <Gated path="/platform/support">
      <SupportDeskPage />
    </Gated>
  ),
});

/** Adoption health and the sandbox reset (S4-PLT-02): `platform_tenants` reads, the API checks the reset's own cell. */
const platformAdoptionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/adoption',
  component: () => (
    <Gated path="/platform/adoption">
      <AdoptionPage />
    </Gated>
  ),
});

/** The GSTIN invoices are issued under: invoicing_payments, as the API's GET is. */
// A school's campuses (owner, 2026-11-02): add, rename, close, reopen.
function Campuses() {
  return (
    <Gated path="/settings/campuses">
      <CampusesPage />
    </Gated>
  );
}
const campusesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/campuses',
  component: Campuses,
});

/** The school's own modules, read-only, and asking for one (S4-PLT-09): `support`. */
const myModulesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/modules',
  component: () => (
    <Gated path="/settings/modules">
      <MyModulesPage />
    </Gated>
  ),
});

const gstRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/gst',
  component: () => (
    <Gated path="/settings/gst">
      <GstPage />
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

const feesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fees',
  component: () => (
    <Gated path="/fees">
      <FeesPage />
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

const opsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform',
  component: () => <OpsPage />,
});

/**
 * The course review queue (S3-WEB-14).
 *
 * Beside the ops console and for the same people: not a school's screen, so not
 * in the rail and not gated by a module. A school user reaching it is refused
 * by the API, and the screen says so.
 */

/** The shorts queue (S4-WEB-21, ADR-0024), on the market_moderation cell. */
const shortsReviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/shorts',
  component: () => <ShortsReviewPage />,
});


/** The marketplace's numbers (S4-WEB-16), on the marketplace_analytics cell. */
const marketplaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/marketplace',
  component: () => <MarketplacePage />,
});

/** Reviews and reported doubts (S4-WEB-23), on the market_moderation cell. */
const communityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/community',
  component: () => <CommunityPage />,
});


/** Reported courses (S4-WEB-17), on the market_moderation cell. */
const reportedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/reported',
  component: () => <ReportedPage />,
});

/** Creators' payout lines and statements (S4-WEB-17), on the creator_payouts cell. */
const payoutsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/payouts',
  component: () => <PayoutsPage />,
});

/** The vendor super admin panel (S4-PLT-51, ADR-0032), on the marketplace_vendors cell. */
const sellersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/sellers',
  component: () => <SellersPage />,
});

/** The KYC and bank-change queues (S4-MKT-04), on the marketplace_vendors cell. */
const vendorReviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/vendors',
  component: () => <VendorReviewPage />,
});

/** White-label brands (S4-PLT-08), on the white_label cell. */
const brandsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/brands',
  component: () => <BrandsPage />,
});


const reviewsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/reviews',
  component: () => <ReviewsPage />,
});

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
  return (
    <Gated path="/platform/creators">
      <CreatorsPage />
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
  return (
    <Gated path="/platform/creators">
      <CreatorProfilePage creatorId={creatorId} />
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
  return <ReviewPreviewPage reviewId={reviewId} />;
}

/**
 * The network commission rate (S2-PAY-16).
 *
 * Beside the review queue, for the same reason it is not in the rail: the API
 * answers who may, from the platform's network_commission cell, and the
 * screen says so when it refuses.
 */

const commissionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/commission',
  component: () => <CommissionPage />,
});

/**
 * Network refund disputes (S3-WEB-16). The API answers who may decide, from the
 * platform's network_disputes cell, and the screen says so when it refuses.
 */

const disputesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/disputes',
  component: () => <DisputesPage />,
});

/**
 * Schools, plans and MRR (S4-PLT-01): the handoff's /platform/tenants. Like
 * the commission rate it is not in the rail; the API answers who may, from
 * the platform's platform_tenants cell, and the screen says so when it refuses.
 */

const tenantsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/tenants',
  component: () => <TenantsPage />,
});

// One school, for the platform (S4-PLT-11): reached from its card on Schools.
function SchoolDetail() {
  const { schoolId } = useParams({ from: '/platform/schools/$schoolId' });
  return (
    <Gated path="/platform/tenants">
      <SchoolPage schoolId={schoolId} />
    </Gated>
  );
}

// The platform home (S4-PLT-13).
function PlatformHome() {
  return (
    <Gated path="/platform/home">
      <PlatformHomePage />
    </Gated>
  );
}

const platformHomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/home',
  component: PlatformHome,
});

// The platform's audit trail (S4-PLT-14).
function PlatformAudit() {
  return (
    <Gated path="/platform/audit">
      <PlatformAuditPage />
    </Gated>
  );
}

const platformAuditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/audit',
  component: PlatformAudit,
});

// Announcements (S4-PLT-17): the platform writes them; every console's banner reads them.
setBannerSource(apiAnnouncementsSource(api));
const announcementsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/announcements',
  component: () => (
    <Gated path="/platform/announcements">
      <AnnouncementsPage />
    </Gated>
  ),
});

// Integrations and system health (S4-PLT-16, S4-PLT-18): one read, two pages.
const integrationsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/integrations',
  component: () => (
    <Gated path="/platform/integrations">
      <IntegrationsPage />
    </Gated>
  ),
});
const systemHealthRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/system',
  component: () => (
    <Gated path="/platform/system">
      <SystemHealthPage />
    </Gated>
  ),
});

// App versions and the minimum build (S4-PLT-25).
const appVersionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/apps',
  component: () => (
    <Gated path="/platform/apps">
      <AppVersionsPage />
    </Gated>
  ),
});

// New schools' setup checklist (S4-PLT-26).
const onboardingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/onboarding',
  component: () => (
    <Gated path="/platform/onboarding">
      <OnboardingPage />
    </Gated>
  ),
});

// Renewals and trial ends (S4-PLT-27).
const renewalsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/renewals',
  component: () => (
    <Gated path="/platform/renewals">
      <RenewalsPage />
    </Gated>
  ),
});

// The sales pipeline (S4-PLT-37).
const leadsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/sales',
  component: () => (
    <Gated path="/platform/sales">
      <LeadsPage />
    </Gated>
  ),
});

// The quote builder (S4-PLT-36): products, modules and students, priced and printed.
const quotesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/quotes',
  component: () => (
    <Gated path="/platform/quotes">
      <QuotesPage />
    </Gated>
  ),
});

// Board templates and state holidays (S4-PLT-38).
const templatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/templates',
  component: () => (
    <Gated path="/platform/templates">
      <TemplatesPage />
    </Gated>
  ),
});

// NPS (S4-PLT-41): the platform's view, and the quarter's question in every
// school console, which the API asks only of whoever holds support W.
setNpsPromptSource(apiMyNpsSource(api));
const npsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/nps',
  component: () => (
    <Gated path="/platform/nps">
      <NpsPage />
    </Gated>
  ),
});

// Every school moving to the next academic year (S4-PLT-28).
const rolloverRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/rollover',
  component: () => (
    <Gated path="/platform/rollover">
      <RolloverPage />
    </Gated>
  ),
});

// A school's students, staff and parents from its spreadsheets (S4-PLT-29).
const importCentreRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/imports',
  component: () => (
    <Gated path="/platform/imports">
      <ImportCentrePage />
    </Gated>
  ),
});

// Texts and WhatsApp per school against the plan allowance (S4-PLT-30).
const messageUsageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/messages',
  component: () => (
    <Gated path="/platform/messages">
      <MessageUsagePage />
    </Gated>
  ),
});

// Which school holds this phone or email (S4-PLT-31).
const findPersonRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/find',
  component: () => (
    <Gated path="/platform/find">
      <FindPersonPage />
    </Gated>
  ),
});

// Overdue platform invoices and their follow-up (S4-PLT-32).
const overdueRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/overdue',
  component: () => (
    <Gated path="/platform/overdue">
      <OverduePage />
    </Gated>
  ),
});

// Support response times and satisfaction (S4-PLT-33).
const supportTimesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/support-times',
  component: () => (
    <Gated path="/platform/support-times">
      <SupportTimesPage />
    </Gated>
  ),
});

// Parents' DPDP data requests (S4-PLT-20): the platform watches, the school answers.
const platformRequestsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/data-requests',
  component: () => (
    <Gated path="/platform/data-requests">
      <PlatformRequestsPage />
    </Gated>
  ),
});
const schoolRequestsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/data-requests',
  component: () => (
    <Gated path="/data-requests">
      <SchoolRequestsPage />
    </Gated>
  ),
});

// Feature flags per school (S4-PLT-19).
const flagsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/flags',
  component: () => (
    <Gated path="/platform/flags">
      <FlagsPage />
    </Gated>
  ),
});

// The platform's billing (S4-PLT-21).
const billingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/billing',
  component: () => (
    <Gated path="/platform/billing">
      <BillingPage />
    </Gated>
  ),
});

// The platform team (S4-PLT-15).
const platformTeamRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/team',
  component: () => (
    <Gated path="/platform/team">
      <PlatformTeamPage />
    </Gated>
  ),
});

const schoolPageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/schools/$schoolId',
  component: SchoolDetail,
});

// The plans, on a page of their own (owner, 2026-11-01).
const platformPlansRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform/plans',
  component: () => <PlatformPlansPage />,
});

/**
 * Smart LMS: the content library and the classroom channel (S3-WEB-03).
 *
 * This said S3-WEB-04 while it was a placeholder, which is the lesson player -
 * a screen this one leads into rather than this one.
 */

const lmsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lms',
  component: () => (
    <Gated path="/lms">
      <LmsPage />
    </Gated>
  ),
});

/** Doubts and study groups, over the same chat API as the classroom channel (S3-WEB-05). */
const doubtsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lms/doubts',
  component: () => (
    <Gated path="/lms/doubts">
      <DoubtsPage />
    </Gated>
  ),
});

/** Courses and their moderated discussions (S3-WEB-08). */

const coursesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lms/courses',
  component: () => (
    <Gated path="/lms/courses">
      <CoursesPage />
    </Gated>
  ),
});

/**
 * The lesson player (S3-WEB-04). Gated as the rest of /lms/courses is: it is
 * the same smart_lms cell, and the playback link is signed by the API.
 * `?lesson=` opens one chapter on arrival.
 */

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
  return (
    <Gated path="/lms/courses">
      <LessonPlayerPage courseId={courseId} lesson={lesson} />
    </Gated>
  );
}

/**
 * Course authoring (S3-WEB-06): sections, lessons, price and review.
 *
 * `?course=` opens one course on arrival, which is what the Courses screen's
 * "Edit this course" link points at.
 */

const authorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lms/author',
  validateSearch: (search: Record<string, unknown>): { course?: string } =>
    typeof search['course'] === 'string' && search['course'] !== '' ? { course: search['course'] } : {},
  component: AuthorCourses,
});


function AuthorCourses() {
  const { course } = authorRoute.useSearch();
  return (
    <Gated path="/lms/author">
      <AuthoringPage course={course} />
    </Gated>
  );
}

/**
 * AI Exam Studio (S3-WEB-02), at the handoff's own address.
 *
 * `?paper=` opens one paper on arrival, which is what a link from the HOD's
 * sign-off queue needs to point at.
 */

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
      <ExamStudioPage paper={paper} />
    </Gated>
  );
}

/**
 * Answer-sheet scans and the review queue (S4-WEB-18). Reached from the studio's
 * marks step rather than the rail, with the paper in the address. Gated inside the
 * screen: it needs exams_grading W, which the rail's R-level entry does not say.
 */

const answerSheetsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/exams/scans',
  validateSearch: (search: Record<string, unknown>): { paper?: string } =>
    typeof search['paper'] === 'string' && search['paper'] !== '' ? { paper: search['paper'] } : {},
  component: AnswerSheets,
});

function AnswerSheets() {
  const { paper } = answerSheetsRoute.useSearch();
  return <AnswerSheetsPage paper={paper} />;
}

/**
 * /exams was the rail's address while the screen was a placeholder, and it is
 * the one somebody types. It goes to the studio rather than to a 404.
 */
const examsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/exams',
  beforeLoad: () => {
    // TanStack's redirect is a thrown value by design: the router catches it before anything renders.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw redirect({ to: '/exams/studio' });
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
  facilitiesRoute,
  transportRoute,
  transportLiveRoute,
  consentRoute,
  feeRiskRoute,
  promoteRoute,
  groupBenchmarkRoute,
  groupFinanceRoute,
  appraisalRoute,
  alumniRoute,
  timetableRoute,
  timetableCreateRoute,
  examsRoute,
  answerSheetsRoute,
  examStudioRoute,
  galleryRoute,
]);

