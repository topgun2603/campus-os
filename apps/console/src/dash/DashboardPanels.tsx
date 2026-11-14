import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bell,
  CalendarCheck,
  CalendarDays,
  CalendarOff,
  CircleCheck,
  GraduationCap,
  Megaphone,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  BarChart,
  Button,
  Card,
  CardTitle,
  ChartCard,
  ChartCardSkeleton,
  EventList,
  FunnelChart,
  ListCard,
  NoticeList,
  RingGauge,
  Skeleton,
  tintSolid,
  tintWash,
} from '../ui/index.js';
import type { Notice, Segment, Tint, UpcomingEvent } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { GoLink, useGo } from '../lib/go.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useModules } from '../shell/modules-context.js';
import { useTenant } from '../shell/tenant-context.js';
import { ApprovalsQueue } from '../approvals/ApprovalsQueue.js';
import type { ApprovalSource } from '../approvals/approvals.source.js';
import {
  PanelError,
  type CollectionSummary,
  type LeaveRequest,
  type MyNotice,
  type PanelSource,
  type PayrollRun,
  type Pipeline,
  type SchoolEvent,
} from './panels.source.js';

/**
 * The dashboard's cards beyond the KPI tiles (S4-WEB-26).
 *
 * Every number on them comes from an endpoint that exists; none is computed to
 * look good. A card whose data is refused (403) is not drawn at all - it is the
 * server that decides what this person may see, and the module list that spares
 * them a request they would be refused. A card whose read failed says it is
 * unavailable and offers a retry. A metric nothing measures yet is a KPI tile
 * saying which item will build it (the summary's `unavailable`), never a zero.
 */

const level = (mods: ReturnType<typeof useModules>, key: string): 'R' | 'W' | 'A' | null => {
  // No provider (a test rendering the screen alone): show everything and let
  // the server refuse, which is what the nav rail does too.
  if (!mods) return 'A';
  const found = mods.modules.find((m) => m.key === key)?.level;
  return found === 'R' || found === 'W' || found === 'A' ? found : null;
};

/** The levels at or above `min`. */
const RANK = { R: 1, W: 2, A: 3 } as const;
export function holds(
  mods: ReturnType<typeof useModules>,
  key: string,
  min: 'R' | 'W' | 'A',
): boolean {
  const have = level(mods, key);
  return have !== null && RANK[have] >= RANK[min];
}

type Panel<T> =
  | { kind: 'loading' }
  | { kind: 'ready'; data: T }
  | { kind: 'refused' }
  | { kind: 'failed' };

/** One read, with its own five states. `enabled` false never asks. */
function usePanel<T>(read: () => Promise<T>, enabled: boolean): [Panel<T>, () => void] {
  const [state, setState] = useState<Panel<T>>({ kind: 'loading' });
  const run = useCallback(() => {
    if (!enabled) return;
    setState({ kind: 'loading' });
    read().then(
      (data) => setState({ kind: 'ready', data }),
      (error: unknown) =>
        setState({ kind: error instanceof PanelError && error.status === 403 ? 'refused' : 'failed' }),
    );
    // `read` is rebuilt every render by the callers; the source is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
  useEffect(run, [run]);
  return [state, run];
}

function Unavailable({ onRetry }: { onRetry: () => void }) {
  const t = useStrings();
  return (
    <div
      className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-inner border border-dashed border-border p-4 text-center"
      role="status"
      data-state="error"
    >
      <span className="text-meta text-muted-foreground">{t.dash.panelUnavailable}</span>
      <Button variant="secondary" size="xs" onClick={onRetry}>
        <RefreshCw />
        {t.dash.panelRetry}
      </Button>
    </div>
  );
}

// ----------------------------------------------------------------- welcome

/**
 * The welcome strip: who, where, and which day of which year.
 *
 * One card, short. The date is the dashboard's "as at": a screen of numbers
 * with no date on it is a screen somebody screenshots and reads next week.
 */
export function WelcomeStrip({ date }: { date: string }) {
  const t = useStrings();
  const { user, school, branch, term } = useTenant();
  const locale = useLanguage()?.locale === 'hi' ? 'hi-IN' : 'en-IN';
  const parsed = new Date(`${date}T00:00:00Z`);
  const valid = !Number.isNaN(parsed.getTime());
  const weekday = valid ? new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(parsed) : t.dash.today;
  const day = valid
    ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(parsed)
    : '';

  return (
    <Card className="flex flex-wrap items-center gap-[var(--cos-space-base)]" data-part="welcome">
      <Avatar name={user.name} size="lg" />
      <div className="flex min-w-0 flex-1 flex-col">
        <h1 className="m-0 truncate text-page-title font-extrabold tracking-page-title">
          {t.dash.welcomeName(user.name)}
        </h1>
        <p className="m-0 truncate text-meta text-muted-foreground">
          {school.name}
          {branch ? ` · ${branch.name}` : ''}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Chip tint="blue" icon={<CalendarDays />}>
          {day ? `${weekday}, ${day}` : weekday}
        </Chip>
        {term ? (
          <Chip tint="purple" icon={<GraduationCap />}>
            {t.dash.yearLabel(term.academicYear)}
          </Chip>
        ) : null}
      </div>
    </Card>
  );
}

function Chip({ tint, icon, children }: { tint: Tint; icon: ReactNode; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-pill px-3 py-1.5 text-meta font-semibold [&_svg]:size-4',
        tintWash({ tint }),
      )}
    >
      {icon}
      {children}
    </span>
  );
}

// ------------------------------------------------------------- waiting on you

function WaitRow({
  icon,
  tint,
  title,
  meta,
  badge,
  to,
}: {
  icon: ReactNode;
  tint: Tint;
  title: string;
  meta: string;
  badge: string;
  to: string;
}) {
  const t = useStrings();
  const go = useGo();
  return (
    <motion.li
      initial={{ y: 4 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-wrap items-center gap-3 rounded-inner border border-border bg-card p-3"
    >
      <span
        aria-hidden="true"
        className={cn('flex size-10 shrink-0 items-center justify-center rounded-inner [&_svg]:size-5', tintSolid({ tint }))}
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-row-title font-semibold">{title}</span>
        <span className="truncate text-meta text-muted-foreground">{meta}</span>
      </span>
      <Badge tone="pending">{badge}</Badge>
      <Button variant="secondary" size="xs" onClick={() => go(to)}>
        {t.dash.review}
        <ArrowRight />
      </Button>
    </motion.li>
  );
}

const periodLabel = (iso: string, locale: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
};

const dayRange = (a: string, b: string, locale: string) => {
  const f = (iso: string) =>
    new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  return a === b ? f(a) : `${f(a)} - ${f(b)}`;
};

/**
 * Every approval this person can decide, in one card.
 *
 * The approval queue (`/v1/approvals?waitingOnMe=true`) covers fee concessions
 * and the other requests the approvals table holds, decided in place. Leave and
 * payroll are decided on the staff screen and are not rows in that table, so
 * they are read from their own endpoints and listed beside it, each linking to
 * its screen. Certificates are issued directly and have no pending state in the
 * contract, so there is nothing of theirs to wait on.
 */
export function WaitingOnYou({
  approvals,
  panels,
  className,
}: {
  approvals: ApprovalSource;
  panels: PanelSource;
  className?: string | undefined;
}) {
  const t = useStrings();
  const mods = useModules();
  const locale = useLanguage()?.locale === 'hi' ? 'hi-IN' : 'en-IN';
  const canDecideHr = holds(mods, 'staff_hr_payroll', 'A');
  const [leave] = usePanel<LeaveRequest[]>(() => panels.pendingLeave(), canDecideHr);
  const [payroll] = usePanel<PayrollRun[]>(() => panels.draftPayroll(), canDecideHr);
  const [count, setCount] = useState<number | null>(null);
  const onCount = useCallback((n: number | null) => setCount(n), []);

  const leaveRows = leave.kind === 'ready' ? leave.data : [];
  const payrollRows = payroll.kind === 'ready' ? payroll.data : [];
  const extra = leaveRows.length + payrollRows.length;
  const total = (count ?? 0) + extra;
  const settled =
    count !== null && (!canDecideHr || (leave.kind !== 'loading' && payroll.kind !== 'loading'));

  return (
    <Card className={cn('flex min-w-0 flex-col gap-[var(--cos-space-base)]', className)} data-part="waiting">
      <header className="flex items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <span className="flex text-primary [&_svg]:size-[18px]" aria-hidden="true">
            <Bell />
          </span>
          {t.approvals.title}
        </CardTitle>
        {total > 0 ? <Badge tone="pending">{t.approvals.counted(total)}</Badge> : null}
      </header>

      {canDecideHr && (leave.kind === 'loading' || payroll.kind === 'loading') ? (
        <Skeleton className="h-16 w-full rounded-inner" aria-hidden="true" />
      ) : null}

      {extra > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" data-part="waiting-rows">
          {leaveRows.map((l) => (
            <WaitRow
              key={l.id}
              icon={<CalendarOff />}
              tint="rose"
              title={t.dash.waitingLeave(l.staffName, l.days)}
              meta={`${t.dash.waitingLeaveKind} · ${l.leaveType} · ${dayRange(l.startsOn, l.endsOn, locale)}`}
              badge={t.dash.badgePending}
              to="/staff"
            />
          ))}
          {payrollRows.map((p) => (
            <WaitRow
              key={p.id}
              icon={<Wallet />}
              tint="teal"
              title={t.dash.waitingPayroll(periodLabel(p.period, locale))}
              meta={`${t.dash.waitingPayrollKind} · ${p.payslips}`}
              badge={t.dash.badgeDraft}
              to="/staff"
            />
          ))}
        </ul>
      ) : null}

      <ApprovalsQueue source={approvals} bare onCount={onCount} />

      {settled && total === 0 ? (
        <div className="flex items-center gap-3 rounded-inner bg-[var(--cos-tint-green-bg)] p-3 text-[var(--cos-tint-green-ink)]" data-state="empty">
          <CircleCheck className="size-5 shrink-0" aria-hidden="true" />
          <span className="text-body font-semibold">{t.dash.waitingClear}</span>
        </div>
      ) : null}
    </Card>
  );
}

// -------------------------------------------------------------------- charts

/** Attendance over the last school days, from the summary the page already read. */
export function AttendanceCard({
  points,
  className,
}: {
  points: readonly { date: string; present: number; marked: number; rate: number }[];
  className?: string | undefined;
}) {
  const t = useStrings();
  const locale = useLanguage()?.locale === 'hi' ? 'hi-IN' : 'en-IN';
  const label = (iso: string) =>
    new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  return (
    <ChartCard
      title={t.dash.attendanceTitle(points.length)}
      className={className}
      action={<GoLink to="/attendance">{t.dash.openAll}</GoLink>}
    >
      {points.length === 0 ? (
        <p className="m-0 flex min-h-40 items-center justify-center rounded-inner border border-dashed border-border p-4 text-center text-meta text-muted-foreground">
          {t.dash.noRegisters}
        </p>
      ) : (
        <BarChart
          categories={points.map((p) => label(p.date))}
          series={[{ label: t.dash.attendanceSeries, tint: 'blue', values: points.map((p) => Math.round(p.rate)) }]}
          height={170}
        />
      )}
    </ChartCard>
  );
}

/** Billed, collected and outstanding for the year, from the invoices summary. */
export function FeeCard({ panels, className }: { panels: PanelSource; className?: string | undefined }) {
  const t = useStrings();
  const mods = useModules();
  const allowed = holds(mods, 'invoicing_payments', 'R');
  const [state, retry] = usePanel<CollectionSummary>(() => panels.collection(), allowed);
  if (!allowed || state.kind === 'refused') return null;
  if (state.kind === 'loading') return <ChartCardSkeleton height={150} />;

  const rows: { label: string; display: string; tint: Tint }[] =
    state.kind === 'ready'
      ? [
          { label: t.dash.feeCollected, display: state.data.collected.display, tint: 'green' },
          { label: t.dash.feeOutstanding, display: state.data.outstanding.display, tint: 'amber' },
          { label: t.dash.feeBilled, display: state.data.billed.display, tint: 'blue' },
        ]
      : [];

  return (
    <ChartCard title={t.dash.feeTitle} className={className} action={<GoLink to="/invoices">{t.dash.openAll}</GoLink>}>
      {state.kind === 'failed' ? (
        <Unavailable onRetry={retry} />
      ) : (
        <>
          <RingGauge
            part={state.data.collected.paise}
            whole={state.data.billed.paise}
            label={t.dash.feeCollected}
            tint="green"
          >
            <ul className="m-0 flex min-w-36 flex-1 list-none flex-col gap-2 p-0">
              {rows.map((r) => (
                <li key={r.label} className="flex items-center gap-2 text-meta">
                  <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-[3px]', tintSolid({ tint: r.tint }))} />
                  <span className="flex-1 text-muted-foreground">{r.label}</span>
                  <span className="font-bold tabular-nums">{r.display}</span>
                </li>
              ))}
            </ul>
          </RingGauge>
          <p className="m-0 border-t border-border pt-2 text-meta text-muted-foreground">
            {state.data.academicYear} · {t.dash.feeInvoices(state.data.invoices)}
          </p>
        </>
      )}
    </ChartCard>
  );
}

const FUNNEL_TINTS: Tint[] = ['blue', 'teal', 'green', 'amber', 'purple', 'rose'];

/** The admissions funnel, from the pipeline counts. */
export function AdmissionsCard({ panels, className }: { panels: PanelSource; className?: string | undefined }) {
  const t = useStrings();
  const mods = useModules();
  const allowed = holds(mods, 'student_records', 'W');
  const [state, retry] = usePanel<Pipeline>(() => panels.pipeline(), allowed);
  if (!allowed || state.kind === 'refused') return null;
  if (state.kind === 'loading') return <ChartCardSkeleton height={150} />;

  const stages: Segment[] =
    state.kind === 'ready'
      ? [...state.data.stages]
          .sort((a, b) => a.ordinal - b.ordinal)
          .filter((s) => s.stage !== 'waitlisted' && s.stage !== 'rejected' && s.stage !== 'withdrawn')
          .map((s, i) => ({ label: s.label, value: s.count, tint: FUNNEL_TINTS[i % FUNNEL_TINTS.length] ?? 'blue' }))
      : [];

  return (
    <ChartCard title={t.dash.admissionsTitle} className={className} action={<GoLink to="/admissions">{t.dash.openAll}</GoLink>}>
      {state.kind === 'failed' ? (
        <Unavailable onRetry={retry} />
      ) : state.data.total === 0 ? (
        <p className="m-0 flex min-h-32 items-center justify-center rounded-inner border border-dashed border-border p-4 text-center text-meta text-muted-foreground">
          {t.dash.admissionsNone}
        </p>
      ) : (
        <FunnelChart stages={stages} conversionLabel={t.dash.admissionsConversion} />
      )}
    </ChartCard>
  );
}

// --------------------------------------------------------------------- lists

const clock = (hhmm: string | null | undefined, locale: string): string | undefined => {
  if (!hhmm) return undefined;
  const [h, m] = hhmm.split(':').map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) return undefined;
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, 0, 1, h, m)),
  );
};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const EVENT_TINTS: Tint[] = ['rose', 'blue', 'amber', 'green'];

/** The next published events, from school_event. */
export function EventsCard({ panels, today, className }: { panels: PanelSource; today: string; className?: string | undefined }) {
  const t = useStrings();
  const mods = useModules();
  const locale = useLanguage()?.locale === 'hi' ? 'hi-IN' : 'en-IN';
  const allowed = holds(mods, 'events', 'R');
  const [state, retry] = usePanel<SchoolEvent[]>(() => panels.events(today, addDays(today, 120)), allowed);
  const items = useMemo<UpcomingEvent[]>(() => {
    if (state.kind !== 'ready') return [];
    return state.data
      .filter((e) => e.status === 'published' && e.endsOn >= today)
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn))
      .slice(0, 4)
      .map((e, i) => ({
        id: e.id,
        title: e.title,
        meta: e.location ?? undefined,
        date: `${e.startsOn}T00:00:00`,
        time: clock(e.startsAt, locale),
        tint: EVENT_TINTS[i % EVENT_TINTS.length] ?? 'blue',
      }));
  }, [state, today, locale]);
  if (!allowed || state.kind === 'refused') return null;
  if (state.kind === 'loading') return <ChartCardSkeleton height={150} />;

  return (
    <ListCard
      title={t.dash.eventsTitle}
      icon={<CalendarCheck />}
      className={className}
      footer={<GoLink to="/calendar">{t.dash.viewAll}</GoLink>}
    >
      {state.kind === 'failed' ? <Unavailable onRetry={retry} /> : <EventList items={items} />}
    </ListCard>
  );
}

const NOTICE_TINTS: Tint[] = ['rose', 'blue', 'green', 'amber'];

/** In-app notices addressed to this person. */
export function NoticesCard({ panels, className }: { panels: PanelSource; className?: string | undefined }) {
  const t = useStrings();
  const [state, retry] = usePanel<MyNotice[]>(() => panels.notices(), true);
  if (state.kind === 'refused') return null;
  if (state.kind === 'loading') return <ChartCardSkeleton height={120} />;
  const items: Notice[] =
    state.kind === 'ready'
      ? state.data.slice(0, 3).map((n, i) => ({
          id: n.id,
          title: n.title,
          body: n.body ?? undefined,
          date: n.createdAt,
          tint: NOTICE_TINTS[i % NOTICE_TINTS.length] ?? 'blue',
          isNew: !n.readAt,
        }))
      : [];
  return (
    <ListCard title={t.dash.noticesTitle} icon={<Megaphone />} className={className}>
      {state.kind === 'failed' ? <Unavailable onRetry={retry} /> : <NoticeList items={items} />}
    </ListCard>
  );
}
