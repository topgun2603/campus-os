import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  InkPanel,
  KpiCard,
  Screen,
  SkeletonKpi,
  type ScreenStatus,
} from '../components/index.js';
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
    <div className="dash">
      <header className="dash-head">
        <h1 className="ais-type-page-title">{school.name}</h1>
        <p className="dash-asof ais-type-body">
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
          <div className="dash-kpis">
            <SkeletonKpi />
            <SkeletonKpi />
            <SkeletonKpi />
          </div>
        }
      >
        {data ? (
          <>
            <div className="dash-kpis">
              {data.kpis.map((k: Kpi) => (
                <KpiCard
                  key={k.key}
                  label={k.label}
                  value={k.value}
                  note={k.note}
                  {...(k.delta ? { delta: k.delta } : {})}
                  {...(k.deltaTone ? { deltaTone: k.deltaTone } : {})}
                />
              ))}
              {data.unavailable.map((panel: Missing) => (
                <MissingCard key={panel.key} panel={panel} />
              ))}
            </div>

            <AttendanceChart points={data.attendance} />
          </>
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
export function MissingCard({ panel }: { panel: Missing }) {
  const t = useStrings();
  const why =
    panel.reason === 'no_permission'
      ? t.dash.notYours
      : panel.reason === 'module_off'
        ? t.dash.notBought
        : t.dash.notBuilt(panel.item ?? 'no item');

  return (
    <article className="kpi dash-missing" data-reason={panel.reason}>
      <span className="kpi-label ais-type-section-label">{panel.label}</span>
      <span className="dash-missing-why ais-type-body">{why}</span>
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
        <span className="ais-type-body">{t.dash.noRegisters}</span>
      </InkPanel>
    );
  }

  return (
    <section className="dash-chart" aria-label={t.dash.attendanceTitle(points.length)}>
      <h2 className="ais-type-section-label dash-chart-title">
        {t.dash.attendanceTitle(points.length)}
      </h2>
      <div className="dash-bars">
        {points.map((point) => (
          <motion.div
            key={point.date}
            className="dash-bar"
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
      <div className="dash-axis ais-type-meta">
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
