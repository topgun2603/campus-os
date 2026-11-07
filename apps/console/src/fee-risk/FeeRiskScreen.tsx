import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Label, Textarea } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { expired, pointsOf, reachable, unreachable } from './fee-risk.js';
import { FeeRiskError } from './fee-risk.source.js';
import type { FeeRiskItem, FeeRiskList, FeeRiskRun, FeeRiskSource } from './fee-risk.source.js';

/**
 * /fee-risk: which overdue bills a model thinks are most likely to stay unpaid,
 * why, and who to remind how - and a person's yes or no on each (S4-WEB-10).
 * The console's half of S4-AI-06.
 *
 * The model proposes and a person commits. Nothing is sent until a reminder is
 * confirmed; confirming queues the ordinary fee reminder through the outbox.
 * Each proposal is decided on its own, so there is no "confirm all": the API
 * audits one decision at a time and so does the person.
 *
 * A score is never drawn without the reasons that add up to it. The API sends
 * no protected attribute and none is shown. Visible to `invoicing_payments` W
 * only; a parent never reaches it.
 */
const MODULE = 'invoicing_payments';
const ease = [0.22, 1, 0.36, 1] as const;

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** The strongest level held on invoicing_payments; undefined with no modules context, null without the module. */
export function useFeeRiskLevel(): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === MODULE)?.level ?? null;
}

/** Whether a level may decide reminders. Without a modules context everything shows, as the other screens do. */
export function mayDecide(level: string | null | undefined): boolean {
  return level === undefined || level === 'W' || level === 'A';
}

/** The plain-language reason a decision or a run did not go through. The API's sentence is kept beside it. */
export function failure(t: Strings, error: unknown): { heading: string; said: string; kind: 'stale' | 'expired' | 'unreachable' | 'other' } {
  if (error instanceof FeeRiskError) {
    if (error.status === 0) return { heading: t.feeRisk.offlineWrite, said: '', kind: 'other' };
    if (error.status === 409) return { heading: t.feeRisk.stale, said: '', kind: 'stale' };
    if (error.status === 410) return { heading: t.feeRisk.expired, said: '', kind: 'expired' };
    if (error.status === 422) return { heading: t.feeRisk.nobodyReachable, said: error.said, kind: 'unreachable' };
    if (error.status === 403) return { heading: t.feeRisk.notAllowed, said: '', kind: 'other' };
    if (error.status === 503) return { heading: t.feeRisk.serviceDown, said: '', kind: 'other' };
    if (error.said) return { heading: t.feeRisk.actionFailed, said: error.said, kind: 'other' };
  }
  return { heading: t.feeRisk.actionFailed, said: '', kind: 'other' };
}

/** Which of the five states the screen is in. Offline is the banner above, not a state; empty is a ready list with no cards. */
export function feeRiskStatus({
  t,
  list,
  status,
  offline,
  roles,
  allowed,
  onRetry,
  onRun,
}: {
  t: Strings;
  list: FeeRiskList | null;
  status: number | null;
  offline: boolean;
  roles: readonly string[];
  allowed: boolean;
  onRetry: () => void;
  onRun?: () => void;
}): ScreenStatus {
  if (!allowed || status === 403) {
    return { kind: 'noPermission', module: t.feeRisk.module, roles: [...roles], onRefused: () => undefined };
  }
  if (status !== null) {
    return {
      kind: 'error',
      what: offline || status === 0 ? t.feeRisk.offline : t.feeRisk.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!list) return { kind: 'loading' };
  if (list.items.length === 0) {
    return { kind: 'empty', what: t.feeRisk.empty, action: t.feeRisk.run, onAction: onRun };
  }
  return { kind: 'ready' };
}

function when(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
function day(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function FeeRiskScreen({ source }: { source: FeeRiskSource }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const level = useFeeRiskLevel();
  const allowed = mayDecide(level);

  const [list, setList] = useState<FeeRiskList | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [running, setRunning] = useState(false);
  const [ran, setRan] = useState<FeeRiskRun | null>(null);
  const [problem, setProblem] = useState<{ heading: string; said: string } | null>(null);
  const [notice, setNotice] = useState('');
  const token = useRef(0);

  const read = useCallback(
    (quiet: boolean) => {
      const mine = ++token.current;
      if (!quiet) {
        setStatus(null);
        setList(null);
      }
      return source
        .list()
        .then((next) => {
          if (mine !== token.current) return;
          setList(next);
          setLoadedAt(new Date());
        })
        .catch((error: unknown) => {
          if (mine !== token.current || quiet) return;
          setStatus(error instanceof FeeRiskError ? error.status : 0);
          setOffline(isOffline());
        });
    },
    [source],
  );
  const load = useCallback(() => {
    if (allowed) void read(false);
  }, [read, allowed]);
  useEffect(load, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const back = () => {
      setOffline(false);
      if (status !== null) load();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', back);
    };
  }, [status, load]);

  const runPass = async () => {
    setRunning(true);
    setProblem(null);
    setNotice('');
    try {
      const result = await source.run();
      setRan(result);
      await read(true);
    } catch (error) {
      const f = failure(t, error);
      setProblem({ heading: f.heading, said: f.said });
    } finally {
      setRunning(false);
    }
  };

  const decided = (id: string, message: string) => {
    setNotice(message);
    setList((cur) => (cur ? { items: cur.items.filter((i) => i.proposalId !== id) } : cur));
  };

  const screen = feeRiskStatus({ t, list, status, offline, roles: user.roles, allowed, onRetry: load, onRun: () => void runPass() });
  const write = allowed && !offline;

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="fee-risk">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.feeRisk.title}</h1>
          <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.feeRisk.lead}</p>
        </div>
        {allowed ? (
          <Button onClick={() => void runPass()} disabled={running || offline} data-action="run">
            {running ? t.feeRisk.running : t.feeRisk.run}
          </Button>
        ) : null}
      </header>

      {allowed && (ran || problem || notice) ? (
        <div className="flex flex-col gap-1" role="status" aria-live="polite" data-part="notices">
          {ran ? (
            <p className="m-0 text-body text-muted-foreground" data-part="run-result">
              {t.feeRisk.runResult(ran.asked, ran.proposed, ran.replayed, ran.limit)}
            </p>
          ) : null}
          {notice ? (
            <p className="m-0 text-body text-foreground" data-part="notice">
              {notice}
            </p>
          ) : null}
          {problem ? (
            <p className="m-0 text-body text-foreground" role="alert" data-part="run-problem">
              {problem.heading} {problem.said}
            </p>
          ) : null}
        </div>
      ) : null}

      <Screen
        status={screen}
        {...(offline && list && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<FeeRiskSkeleton />}
      >
        {list ? (
          <div className="flex flex-col gap-[var(--cos-space-base)]">
            {offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {t.feeRisk.offlineWrite}
              </p>
            ) : null}
            <p className="m-0 text-body text-muted-foreground" data-part="count">
              {t.feeRisk.count(list.items.length)}
            </p>
            <ul className="m-0 flex list-none flex-col gap-[var(--cos-space-base)] p-0" data-part="nudges">
              <AnimatePresence initial={false}>
                {list.items.map((item, index) => (
                  <motion.li
                    key={item.proposalId}
                    layout="position"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease, delay: Math.min(index, 8) * 0.03 } }}
                    exit={{ opacity: 0, height: 0, transition: { duration: 0.18, ease } }}
                    data-nudge={item.proposalId}
                  >
                    <NudgeCard
                      item={item}
                      t={t}
                      locale={locale}
                      write={write}
                      source={source}
                      onDecided={decided}
                      onRefresh={() => void read(true)}
                    />
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

const BAND_TONE = { low: 'paid', medium: 'pending', high: 'highRisk' } as const;

function NudgeCard({
  item,
  t,
  locale,
  write,
  source,
  onDecided,
  onRefresh,
}: {
  item: FeeRiskItem;
  t: Strings;
  locale: string;
  write: boolean;
  source: FeeRiskSource;
  onDecided: (id: string, message: string) => void;
  onRefresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [problem, setProblem] = useState<{ heading: string; said: string; kind: string } | null>(null);
  const [lapsed, setLapsed] = useState(() => expired(item));

  const nobody = unreachable(item);
  const confirmable = !lapsed && !nobody && problem?.kind !== 'stale';
  const stale = problem?.kind === 'stale';

  const confirm = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await source.confirm(item.proposalId);
      onDecided(item.proposalId, t.feeRisk.confirmed(item.studentName));
    } catch (error) {
      const f = failure(t, error);
      if (f.kind === 'expired') setLapsed(true);
      setProblem(f);
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if (reason.trim() === '') {
      setBlocked(true);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await source.reject(item.proposalId, reason.trim());
      onDecided(item.proposalId, t.feeRisk.rejected(item.studentName));
    } catch (error) {
      setProblem(failure(t, error));
    } finally {
      setBusy(false);
    }
  };

  const reasonId = `reject-${item.proposalId}`;
  const total = item.reasons.reduce((sum, r) => sum + (r.weight ?? 0), 0);

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle>{item.studentName}</CardTitle>
          <CardDescription>
            {t.feeRisk.invoice(item.invoiceNumber)} · {t.feeRisk.due(day(item.dueOn, locale))}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2" data-part="score">
          <Badge tone={BAND_TONE[item.band]} data-part="band">
            {t.feeRisk.bands[item.band]}
          </Badge>
          <span className="text-section-title font-extrabold" data-part="score-value">
            {t.feeRisk.score(item.score)}
          </span>
        </div>
      </div>

      <section aria-label={t.feeRisk.reasonsHeading} data-part="reasons">
        <h3 className="m-0 mb-1 text-body font-semibold">{t.feeRisk.reasonsHeading}</h3>
        {item.reasons.length === 0 ? (
          <p className="m-0 text-body text-muted-foreground" data-part="no-reasons">
            {t.feeRisk.noReasons}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {item.reasons.map((r, i) => (
              <li key={`${r.signal}-${i}`} className="flex gap-2 text-body" data-reason={r.signal}>
                <span className="min-w-[4.5rem] font-semibold tabular-nums">{t.feeRisk.points(pointsOf(r.weight))}</span>
                <span>{r.detail}</span>
              </li>
            ))}
            <li className="flex gap-2 border-t border-border pt-1 text-body font-semibold" data-part="reasons-total">
              <span className="min-w-[4.5rem] tabular-nums">{t.feeRisk.points(pointsOf(total))}</span>
              <span>{t.feeRisk.total}</span>
            </li>
          </ul>
        )}
      </section>

      <section aria-label={t.feeRisk.recipientsHeading} data-part="recipients">
        <h3 className="m-0 mb-1 text-body font-semibold">{t.feeRisk.recipientsHeading}</h3>
        {nobody ? (
          <p className="m-0 text-body text-foreground" data-part="unreachable">
            {t.feeRisk.nobodyReachable}
          </p>
        ) : null}
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {item.recipients.map((r) => (
            <li key={r.userId} className="text-body" data-recipient={r.userId} data-channel={r.channel ?? 'none'}>
              <span className="font-semibold">{r.name ?? t.feeRisk.guardian}</span>
              {': '}
              {r.channel ? t.feeRisk.channels[r.channel] : t.feeRisk.optedOut}
              <span className="text-muted-foreground"> - {r.why}</span>
            </li>
          ))}
        </ul>
        {!nobody && reachable(item.recipients).length > 0 ? (
          <p className="m-0 mt-1 text-meta text-muted-foreground" data-part="send-after">
            {item.sendAfter ? t.feeRisk.sendAfter(when(item.sendAfter, locale)) : t.feeRisk.sendAnytime}
          </p>
        ) : null}
      </section>

      <p className="m-0 text-meta text-muted-foreground" data-part="expiry">
        {lapsed ? t.feeRisk.expired : t.feeRisk.expiresOn(day(item.expiresAt, locale))}
      </p>

      {problem ? (
        <div className="flex flex-col gap-2" role="alert" data-part="problem" data-kind={problem.kind}>
          <p className="m-0 text-body text-foreground">
            {problem.heading} {problem.said}
          </p>
          {stale ? (
            <div>
              <Button size="sm" variant="secondary" onClick={onRefresh} data-action="refresh">
                {t.feeRisk.refresh}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {write && !stale ? (
        rejecting ? (
          <div className="flex flex-col gap-2" data-part="reject-form">
            <Label htmlFor={reasonId}>{t.feeRisk.rejectReason}</Label>
            <Textarea
              id={reasonId}
              value={reason}
              maxLength={500}
              rows={2}
              onChange={(e) => {
                setReason(e.target.value);
                setBlocked(false);
              }}
              aria-invalid={blocked}
              aria-describedby={blocked ? `${reasonId}-why` : undefined}
            />
            {blocked ? (
              <p id={`${reasonId}-why`} className="m-0 text-meta text-foreground" role="alert" data-part="reason-required">
                {t.feeRisk.reasonRequired}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void reject()} disabled={busy} data-action="reject-send">
                {busy ? t.feeRisk.saving : t.feeRisk.rejectSend}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setRejecting(false);
                  setBlocked(false);
                }}
                data-action="reject-cancel"
              >
                {t.feeRisk.cancel}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2" data-part="actions">
            {confirmable ? (
              <p className="m-0 text-meta text-muted-foreground" data-part="nothing-sent">
                {t.feeRisk.nothingSent}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {confirmable ? (
                <Button size="sm" onClick={() => void confirm()} disabled={busy} data-action="confirm">
                  {busy ? t.feeRisk.saving : t.feeRisk.confirm}
                </Button>
              ) : null}
              <Button size="sm" variant="secondary" onClick={() => setRejecting(true)} disabled={busy} data-action="reject">
                {t.feeRisk.reject}
              </Button>
            </div>
          </div>
        )
      ) : null}
    </Card>
  );
}

function FeeRiskSkeleton() {
  const t = useStrings();
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" role="status" aria-label={t.feeRisk.loading}>
      {[0, 1, 2].map((i) => (
        <Card key={i} pad="default" className="flex flex-col gap-3">
          <Skeleton width="40%" height={20} />
          <Skeleton height={14} />
          <Skeleton height={14} />
          <Skeleton height={14} />
          <Skeleton width="30%" height={32} />
        </Card>
      ))}
    </div>
  );
}
