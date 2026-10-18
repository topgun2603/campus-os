import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarCheck,
  ClipboardList,
  GraduationCap,
  IndianRupee,
  TriangleAlert,
  UserMinus,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Screen, SkeletonKpi, type ScreenStatus } from '../components/index.js';
import { Card, SectionLabel, StatTile, type StatTint } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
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
      <header>
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{school.name}</h1>
        <p className="mt-1 mb-0 text-body text-muted-foreground">
          {data ? t.dash.asAt(data.asOf) : t.dash.today}
        </p>
      </header>

      {/*
        Outside the Screen, deliberately.

        A failed summary replaces the body with an error state, and that
        must not take the decisions with it: the KPIs failing to load is no
        reason to hide a fee waiver that has been waiting since Friday. The
        queue loads, fails and empties on its own.

        First on the page, above the numbers, because it is the only thing
        here that somebody has to do something about. Attendance at 94.2%
        can wait until after the waiver that has been sitting since Friday.
      */}
      <ApprovalsQueue source={approvals} />

      <Screen
        status={status}
        skeleton={
          <div className={KPI_GRID}>
            <SkeletonKpi />
            <SkeletonKpi />
            <SkeletonKpi />
          </div>
        }
      >
        {data ? (
          <div className="flex flex-col gap-[var(--ais-space-section)]">
            <div className={KPI_GRID}>
              {data.kpis.map((k: Kpi) => (
                <StatTile
                  key={k.key}
                  label={k.label}
                  value={k.value}
                  note={k.note}
                  icon={faceOf(k.key).icon}
                  tint={faceOf(k.key).tint}
                  {...(k.delta ? { delta: k.delta } : {})}
                  // StatTile knows two directions, not three: a delta is
                  // either the bad one or it is not. "neutral" and "good"
                  // are both "not bad", and the tile tints accordingly.
                  {...(k.deltaTone ? { deltaTone: k.deltaTone === 'bad' ? 'down' : 'up' } : {})}
                />
              ))}
              {data.unavailable.map((panel: Missing) => (
                <MissingCard key={panel.key} panel={panel} />
              ))}
            </div>

            <AttendanceChart points={data.attendance} />
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

/**
 * The KPI grid, shared by the skeleton and the answer.
 *
 * One string rather than two copies, because the skeleton's whole job is to
 * occupy the shape the data will take and two grids drift apart silently.
 */
const KPI_GRID =
  'grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-[var(--ais-space-base)]';

/**
 * The icon and tint a KPI wears.
 *
 * `StatTile` asks for both, so they have to be decided somewhere, and the
 * server sends a key rather than a picture - it has no opinion about how a
 * number looks and should not acquire one. The tints are the module tints the
 * rail already uses for the same subjects, so a number is the colour of the
 * section it came from.
 */
const FACES: Record<string, { icon: ReactNode; tint: StatTint }> = {
  attendance_today: { icon: <CalendarCheck />, tint: 'academics' },
  students_enrolled: { icon: <GraduationCap />, tint: 'academics' },
  registers_unmarked: { icon: <ClipboardList />, tint: 'operations' },
  fees_collected: { icon: <IndianRupee />, tint: 'finance' },
  staff_on_leave: { icon: <UserMinus />, tint: 'operations' },
  at_risk_students: { icon: <TriangleAlert />, tint: 'danger' },
};

function faceOf(key: string): { icon: ReactNode; tint: StatTint } {
  // A key this console has not met yet still draws: a KPI the API adds
  // tomorrow is a number without a picture, not a crash.
  return FACES[key] ?? { icon: <ClipboardList />, tint: 'operations' };
}

/**
 * A panel with nothing behind it.
 *
 * Three reasons and three different sentences. "Nobody has built this yet" is
 * a fact about us; "your role does not include it" is a fact about them; "your
 * school has not bought it" is a fact about their school. Collapsing them into
 * one grey card would send every reader to the wrong person.
 *
 * Dashed and unfilled rather than a StatTile with a dash in it: the tile is
 * the shape of a number, and giving an absent panel the same weight as a real
 * one is how three empty cards start reading as three facts. It keeps the
 * tile's footprint so the grid does not reflow when the data arrives.
 */
export function MissingCard({ panel }: { panel: Missing }) {
  const t = useStrings();
  const why =
    panel.reason === 'no_permission'
      ? t.dash.notYours
      : panel.reason === 'module_off'
        ? t.dash.notBought
        : t.dash.notBuilt(panel.item ?? 'no item');

  return (
    <Card
      pad="sm"
      className="flex flex-col gap-2 border-dashed bg-transparent shadow-none"
      data-reason={panel.reason}
    >
      <SectionLabel>{panel.label}</SectionLabel>
      <span className="text-body text-[var(--ais-color-text-faint)]">{why}</span>
    </Card>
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
      <Card surface="ink" className="flex flex-col gap-[var(--ais-space-base)]">
        <SectionLabel onInk>{t.register.title} · LIVE</SectionLabel>
        <span className="text-body">{t.dash.noRegisters}</span>
      </Card>
    );
  }

  return (
    <Card
      className="flex flex-col gap-[var(--ais-space-tight)]"
      aria-label={t.dash.attendanceTitle(points.length)}
      role="group"
    >
      <h2 className="m-0 text-label font-bold uppercase tracking-label text-[var(--ais-color-text-faint)]">
        {t.dash.attendanceTitle(points.length)}
      </h2>
      <div className="flex h-35 items-end gap-1.5">
        {points.map((point) => (
          <motion.div
            key={point.date}
            className={[
              'relative min-w-1.5 flex-1 rounded-t-chip',
              /*
               * Under 90% is worth seeing without reading the number. Not
               * red: a single quiet day is not an emergency, and colouring
               * it as one every winter teaches people to ignore the colour.
               */
              point.rate < 90 ? 'bg-warning' : 'bg-primary',
            ].join(' ')}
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
      <div className="flex justify-between text-meta text-[var(--ais-color-text-faint)]">
        <span>{points[0]?.date}</span>
        <span>{points.at(-1)?.date}</span>
      </div>
    </Card>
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
