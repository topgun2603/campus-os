import { Outlet, createRootRoute, createRoute, useParams } from '@tanstack/react-router';
import { AppShell } from '../shell/AppShell.js';
import { NAV } from '../shell/nav.js';
import { Gallery } from '../Gallery.js';
import { StudentsScreen } from '../students/StudentsScreen.js';
import { apiStudentSource } from '../students/students.source.js';
import { api } from '../auth/session.js';
import { InkPanel } from '../components/index.js';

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
  '/': { title: 'Dashboard', item: 'S1-WEB-05' },
  '/attendance': { title: 'Attendance', item: 'S1-WEB-07' },
  '/exams': { title: 'Exams', item: 'S3-WEB-02' },
  '/lms': { title: 'Learning', item: 'S3-WEB-04' },
  '/fees': { title: 'Fee structure', item: 'S2-WEB-01' },
  '/invoices': { title: 'Invoices', item: 'S2-WEB-02' },
  '/transport': { title: 'Transport', item: 'S4-WEB-03' },
  '/governance': { title: 'Roles & audit', item: 'S1-WEB-08' },
};

/** Every path the rail can reach, so a link that goes nowhere is a test failure. */
export const NAV_PATHS: readonly string[] = NAV.flatMap((g) => g.items.map((i) => i.to));

export const rootRoute = createRootRoute({
  component: Shell,
  notFoundComponent: () => <NotFound />,
});

function Shell() {
  return (
    <AppShell awaiting={{ Exams: 3, Invoices: 12 }} context={<ContextColumn />}>
      <Outlet />
    </AppShell>
  );
}

function ContextColumn() {
  return (
    <InkPanel kind="platform" title="Console" action="Gallery →">
      <p className="ais-type-body" style={{ margin: 0 }}>
        Two screens exist so far. The rest of the rail says which item builds it.
      </p>
    </InkPanel>
  );
}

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

// The real one. The development roll went with dev-fixture.ts in S1-WEB-04:
// there is a token now, so there is nothing left for it to stand in for.
const source = apiStudentSource(api);

const studentsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/students',
  component: () => <StudentsScreen source={source} />,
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
  return (
    <div className="notbuilt">
      <h1 className="ais-type-page-title">Student profile</h1>
      <p className="ais-type-body">
        The 360° profile — risk with its reasons, the mastery heatmap, next actions — is{' '}
        <code className="notbuilt-item">S4-WEB-01</code>, and it waits on the risk model in{' '}
        <code className="notbuilt-item">S4-AI-03</code>.
      </p>
      <p className="ais-type-meta">
        Student <code className="notbuilt-item">{studentId}</code>
      </p>
    </div>
  );
}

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
    component: () => <NotBuilt title={title} item={item} />,
  }),
);

export const routeTree = rootRoute.addChildren([
  ...placeholderRoutes,
  studentsRoute,
  studentRoute,
  galleryRoute,
]);
