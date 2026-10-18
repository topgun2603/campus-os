import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Banknote,
  CalendarCheck,
  CircleDot,
  ClipboardList,
  Clock,
  FileText,
  Megaphone,
  SlidersHorizontal,
  TriangleAlert,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { Button, InkPanel, SectionLabel } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { KpiTile, Panel, PanelEmpty, QuickAction, TodayCard, WelcomeHero } from './DashboardParts.js';
import { Screen, SkeletonKpi, type ScreenStatus } from '../components/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { api } from '../auth/session.js';
import { ApprovalsQueue } from '../approvals/ApprovalsQueue.js';
import { apiApprovalSource } from '../approvals/approvals.source.js';
import type { ApprovalSource } from '../approvals/approvals.source.js';
import type { components } from '@ai-school/api-client';

export type DashSummary = components['schemas']['DashSummary'];
type Kpi = components['schemas']['Kpi'];
type Point = components['schemas']['AttendancePoint'];
type Missing = components['schemas']['UnavailablePanel'];

/**
 * The dashboard.
 *
 * The design system draws four KPIs and an attendance-versus-fees chart. One
 * KPI and half the chart exist; the API says so panel by panel rather than
 * leaving this screen to guess, and this screen draws what it is told rather
 * than deciding for itself which numbers are real.
 *
 * The missing panels are drawn as cards that say what they are and which item
 * builds them. That is the same choice the routes made for unbuilt screens,
 * for the same reason: a dashboard with three fewer cards looks finished, and
 * one with three zeros is read as three facts.
 */
export function DashboardScreen({
  load = fetchSummary,
  approvals = defaultApprovals,
}: {
  load?: () => Promise<DashSummary>;
  /** The approval queue's own source. Separate, because it fails separately. */
  approvals?: ApprovalSource;
}) {
  const { user, school } = useTenant();
  const t = useStrings();
  const [data, setData] = useState<DashSummary | null>(null);
  const [failure, setFailure] = useState<number | null>(null);

  const run = useCallback(() => {
    setFailure(null);
    load()
      .then(setData)
      .catch((error: unknown) => {
        setData(null);
        setFailure(error instanceof DashError ? error.status : 0);
      });
  }, [load]);

  useEffect(run, [run]);

  const status: ScreenStatus = !failure
    ? data
      ? { kind: 'ready' }
      : { kind: 'loading' }
    : failure === 403
      ? {
          kind: 'noPermission',
          // The rail's own word for this screen, so a refusal names the thing
          // the person clicked rather than an internal module key.
          module: (t.nav.items['Dashboard'] ?? 'Dashboard').toLowerCase(),
          roles: [...user.roles],
          onRefused: () => undefined,
        }
      : {
          kind: 'error',
          what: t.dash.failed,
          wrote: 'nothing',
          traceId: `web_${Date.now().toString(36)}`,
          onRetry: run,
        };

  return (
    <div className="flex flex-col gap-[var(--ais-space-section)]">
      {/*
        The banner and the date, side by side.

        The date card is not decoration: the whole dashboard is "as at" a day,
        and a screen of numbers with no date on it is a screen somebody will
        screenshot and read again next week. It renders before the summary
        arrives, saying simply "Today" until the server says which day it
        answered for - a blank heading while loading looks like the console
        lost the school.
      */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <WelcomeHero eyebrow={t.dash.welcomeBack} title={school.name} tagline={t.dash.tagline} />
        <TodayCard
          weekday={data ? partOfDate(data.asOf, { weekday: 'long' }) : t.dash.today}
          date={data ? partOfDate(data.asOf, { day: 'numeric', month: 'short', year: 'numeric' }) : t.dash.today}
          quote={t.dash.quote}
          icon={<CalendarCheck className="size-5" />}
        />
      </div>

      {/*
        Outside the Screen, deliberately.

        A failed summary replaces the body with an error state, and that must
        not take the decisions with it: the KPIs failing to load is no reason
        to hide a fee waiver that has been waiting since Friday. The queue
        loads, fails and empties on its own.
      */}
      <ApprovalsQueue source={approvals} />

      <Screen
        status={status}
        /*
          The skeleton is the tile row it stands in for: the same grid, so
          the tiles land in the boxes that were waiting for them rather than
          the row reflowing from three placeholders into five tiles.
        */
        skeleton={
          <div className={KPI_GRID}>
            {Array.from({ length: 5 }, (_, i) => (
              <SkeletonKpi key={i} />
            ))}
          </div>
        }
      >
        {data ? (
          <div className="flex flex-col gap-5">
            {/*
              Five tiles: what exists, then what does not.

              The unavailable ones are drawn rather than left out, and they say
              which item builds them. A dashboard with three fewer cards looks
              finished; one with three zeros is read as three facts.
            */}
            <div className={KPI_GRID}>
              {data.kpis.map((k: Kpi, index: number) => (
                <KpiTile
                  key={k.key}
                  label={k.label}
                  value={k.value}
                  note={k.note}
                  delta={k.delta}
                  deltaTone={k.deltaTone}
                  icon={<Users className="size-5" />}
                  tint={KPI_TINTS[index % KPI_TINTS.length] ?? 'academics'}
                />
              ))}
              {data.unavailable.map((panel: Missing) => (
                <KpiTile
                  key={panel.key}
                  label={panel.label}
                  // A dash, not a zero. Zero is a number somebody will act on.
                  value="–"
                  note={reasonFor(t, panel)}
                  icon={MISSING_ICONS[panel.key] ?? <Users className="size-5" />}
                  tint={MISSING_TINTS[panel.key] ?? 'operations'}
                  muted
                />
              ))}
            </div>

            <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <div className="flex flex-col gap-5">
                <Panel
                  title={t.dash.liveAttendance}
                  icon={<CircleDot className="size-4" />}
                  action={
                    <a
                      className="inline-flex items-center gap-1 text-meta font-semibold text-[var(--ais-color-accent-indigo)] hover:underline"
                      href="/attendance"
                    >
                      {t.dash.markAttendance}
                      <ArrowRight className="size-3.5" />
                    </a>
                  }
                >
                  {data.attendance.length > 0 ? (
                    <AttendanceChart points={data.attendance} />
                  ) : (
                    <PanelEmpty
                      icon={<ClipboardList className="size-5" />}
                      title={t.dash.noRegisters}
                      lead={t.dash.noRegistersLead}
                      action={
                        <Button
                          onClick={() => {
                            window.location.href = '/attendance';
                          }}
                        >
                          {t.dash.markAttendance}
                        </Button>
                      }
                    />
                  )}
                </Panel>

                <Panel title={t.dash.recentActivity} icon={<Clock className="size-4" />}>
                  {/*
                    The audit trail is the source for this, and it is a screen
                    of its own (S1-WEB-08). Until this panel reads from it, an
                    empty state that says so beats a list of invented rows.
                  */}
                  <PanelEmpty
                    icon={<FileText className="size-5" />}
                    title={t.dash.noActivity}
                    lead={t.dash.noActivityLead}
                  />
                </Panel>
              </div>

              <div className="flex flex-col gap-5">
                <Panel title={t.dash.quickActions} icon={<Zap className="size-4" />}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <QuickAction
                      title={t.dash.addStudent}
                      why={t.dash.addStudentWhy}
                      icon={<UserPlus className="size-4" />}
                      tint="academics"
                      onClick={() => {
                        window.location.href = '/students';
                      }}
                    />
                    <QuickAction
                      title={t.dash.addStaff}
                      why={t.dash.addStaffWhy}
                      icon={<Users className="size-4" />}
                      tint="exams"
                      onClick={() => {
                        window.location.href = '/staff';
                      }}
                    />
                    <QuickAction
                      title={t.dash.generateReport}
                      why={t.dash.generateReportWhy}
                      icon={<FileText className="size-4" />}
                      tint="operations"
                      onClick={() => {
                        window.location.href = '/governance';
                      }}
                    />
                    <QuickAction
                      title={t.dash.schoolSettings}
                      why={t.dash.schoolSettingsWhy}
                      icon={<SlidersHorizontal className="size-4" />}
                      tint="finance"
                      onClick={() => {
                        window.location.href = '/settings';
                      }}
                    />
                  </div>
                </Panel>

                <Panel title={t.dash.announcements} icon={<Megaphone className="size-4" />}>
                  <PanelEmpty
                    icon={<Megaphone className="size-5" />}
                    title={t.dash.noAnnouncements}
                    lead={t.dash.noAnnouncementsLead}
                  />
                </Panel>
              </div>
            </div>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

/**
 * A panel with nothing behind it.
 *
 * Three reasons and three different sentences. "Nobody has built this yet" is
 * a fact about us; "your role does not include it" is a fact about them; "your
 * school has not bought it" is a fact about their school. Collapsing them into
 * one grey card would send every reader to the wrong person.
 */
/**
 * Which tint each KPI wears.
 *
 * By position for the real ones and by key for the unavailable ones, because
 * the first list grows as items ship and the second shrinks - so keying both
 * would mean editing this table every time a panel arrives.
 */
const KPI_TINTS = ['academics', 'exams', 'finance', 'operations'] as const;

/** The row of tiles, shared by the tiles and the skeleton that precedes them. */
const KPI_GRID = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-5';

/**
 * A piece of the as-at date, in the reader's own locale.
 *
 * `asOf` is an ISO date - no time and no zone - so it is parsed as UTC and
 * formatted as UTC. Letting the browser apply a local zone would show a school
 * in IST the previous day for the first five and a half hours of every
 * morning, which is exactly the window when somebody checks the dashboard
 * before assembly.
 */
function partOfDate(iso: string, options: Intl.DateTimeFormatOptions): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(date);
}

const MISSING_ICONS: Record<string, React.ReactElement> = {
  attendance_today: <CalendarCheck className="size-5" />,
  fees_collected: <Banknote className="size-5" />,
  staff_on_leave: <Users className="size-5" />,
  at_risk_students: <TriangleAlert className="size-5" />,
};

const MISSING_TINTS: Record<string, 'academics' | 'exams' | 'finance' | 'operations' | 'danger'> = {
  attendance_today: 'exams',
  fees_collected: 'finance',
  staff_on_leave: 'operations',
  at_risk_students: 'danger',
};

/**
 * Why a panel is empty, in the words that send the reader to the right person.
 *
 * Three reasons and three different sentences. "Nobody has built this yet" is
 * a fact about us; "your role does not include it" is a fact about them; "your
 * school has not bought it" is a fact about their school. Collapsing them into
 * one grey card would send every reader to the wrong person.
 */
function reasonFor(t: Strings, panel: Missing): string {
  if (panel.reason === 'no_permission') return t.dash.notYours;
  if (panel.reason === 'module_off') return t.dash.notBought;
  return t.dash.notBuilt(panel.item ?? 'no item');
}

export function MissingCard({ panel }: { panel: Missing }) {
  const t = useStrings();
  const why =
    panel.reason === 'no_permission'
      ? t.dash.notYours
      : panel.reason === 'module_off'
        ? t.dash.notBought
        : t.dash.notBuilt(panel.item ?? 'no item');

  return (
    /*
     * A missing panel is a card, not a gap: the same size and border as a real
     * one, so the grid does not reflow when the data arrives. Dashed and
     * unfilled, so it does not pass for one.
     */
    <article
      className="flex min-w-0 flex-col gap-[var(--ais-space-tight)] rounded-card border border-dashed border-border bg-transparent p-[var(--ais-space-loose)]"
      data-reason={panel.reason}
    >
      <SectionLabel className="font-mono">{panel.label}</SectionLabel>
      <span className="text-body font-medium text-[var(--ais-color-text-faint)]">{why}</span>
    </article>
  );
}

/**
 * Attendance over the last school days.
 *
 * Hand-drawn bars rather than a charting library: fourteen values with a fixed
 * range do not need one, and the smallest chart library is larger than this
 * whole screen. Every bar is labelled, so the chart is readable without
 * hovering - which is how it will be read on a phone.
 */
export function AttendanceChart({ points }: { points: readonly Point[] }) {
  const t = useStrings();
  if (points.length === 0) {
    return (
      <InkPanel kind="live" title={t.register.title}>
        <span className="text-body font-medium">{t.dash.noRegisters}</span>
      </InkPanel>
    );
  }

  return (
    // Flat, inside a panel that already has the frame and the lift - a
    // second shadow would read as a card floating in a card.
    <section
      className="flex flex-col gap-[var(--ais-space-tight)] rounded-card border border-border bg-card p-[var(--ais-space-loose)]"
      aria-label={t.dash.attendanceTitle(points.length)}
    >
      <h2 className="m-0 font-mono text-label font-bold uppercase tracking-label text-[var(--ais-color-text-faint)]">
        {t.dash.attendanceTitle(points.length)}
      </h2>
      <div className="flex h-35 items-end gap-1.5">
        {points.map((point) => (
          <motion.div
            key={point.date}
            className={cn(
              'relative min-w-1.5 flex-1 rounded-t-chip rounded-b-xs',
              /*
               * Under 90% is worth seeing without reading the number. Not
               * red: a single quiet day is not an emergency, and colouring
               * it as one every winter teaches people to ignore the colour.
               *
               * A comparison, not the three attribute selectors this was:
               * they matched a rate starting with 6, 7 or 8, which left a
               * genuinely bad day at 45% in the ordinary indigo.
               */
              point.rate < 90 ? 'bg-warning' : 'bg-primary',
            )}
            title={`${point.date}: ${point.present} of ${point.marked}`}
            initial={{ height: 0 }}
            animate={{ height: `${Math.max(2, point.rate)}%` }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            // The number is on the bar, not in a tooltip: a tooltip is a fact
            // hidden behind a gesture that does not exist on a phone.
            data-rate={point.rate}
          >
            <span className="sr-only">{`${point.date}: ${point.rate}% of ${point.marked} marked`}</span>
          </motion.div>
        ))}
      </div>
      <div className="flex justify-between text-meta font-medium text-[var(--ais-color-text-faint)]">
        <span>{points[0]?.date}</span>
        <span>{points.at(-1)?.date}</span>
      </div>
    </section>
  );
}

export class DashError extends Error {
  constructor(readonly status: number) {
    super(`GET /v1/dash/summary returned ${status}`);
    this.name = 'DashError';
  }
}

const defaultApprovals = apiApprovalSource(api);

async function fetchSummary(): Promise<DashSummary> {
  const { data, error, response } = await api.GET('/v1/dash/summary', {});
  const status = response.status;
  if (error || !data) throw new DashError(status);
  return data;
}
