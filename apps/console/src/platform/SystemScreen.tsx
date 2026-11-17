import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, Skeleton, Textarea } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon } from '../shell/icons.js';
import type { IconName } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { AlertsBanner, DatabasePanel, HistoryPanel, JobsPanel, VitalsPanel, WorkPanel, type HealthHistory } from './HealthPanels.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Integrations (S4-PLT-16) and system health (S4-PLT-18), one read, two
 * pages on the rail: what the deployment is connected to, and how it is
 * doing right now.
 *
 * A key is never set here (owner, 2026-11-02, S4-PLT-23): it is the server's,
 * and rotating one is a deployment. What the console may do is say which key is
 * in use, test it, pause WhatsApp or SMS, and keep a note.
 */
export type SystemStatus = components['schemas']['SystemStatus'];
export type Integration = components['schemas']['IntegrationStatus'];
export type IntegrationChange = components['schemas']['ChangeIntegration'];

export class IntegrationError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `integration ${status}`);
  }
}

export interface SystemSource {
  status(): Promise<SystemStatus>;
  /** The history of every check over a range (S4-PLT-24). */
  history?(from: string, to: string): Promise<HealthHistory>;
  /** Checks down for five minutes or more: the platform bell. */
  alerts?(): Promise<number>;
  test?(key: string): Promise<Integration>;
  change?(key: string, body: IntegrationChange): Promise<Integration>;
}

async function integrationCall(run: () => Promise<{ data?: Integration; error?: unknown; response: Response }>): Promise<Integration> {
  let result;
  try {
    result = await run();
  } catch {
    throw new IntegrationError(0);
  }
  if (!result.response.ok || !result.data) {
    const said = (result.error as { message?: unknown } | undefined)?.message;
    throw new IntegrationError(result.response.status, typeof said === 'string' ? said : undefined);
  }
  return result.data;
}

export function apiSystemSource(client: ApiClient): SystemSource {
  return {
    async status() {
      let result;
      try {
        result = await client.GET('/v1/platform/system');
      } catch {
        throw Object.assign(new Error('offline'), { status: 0 });
      }
      if (!result.response.ok || !result.data) throw Object.assign(new Error('refused'), { status: result.response.status });
      return result.data;
    },
    async history(from, to) {
      let result;
      try {
        result = await client.GET('/v1/platform/system/history', { params: { query: { from, to } } });
      } catch {
        throw Object.assign(new Error('offline'), { status: 0 });
      }
      if (!result.response.ok || !result.data) throw Object.assign(new Error('refused'), { status: result.response.status });
      return result.data;
    },
    async alerts() {
      const result = await client.GET('/v1/platform/system/alerts');
      if (!result.response.ok || !result.data) throw Object.assign(new Error('refused'), { status: result.response.status });
      return result.data.count;
    },
    test: (key) => integrationCall(() => client.POST('/v1/platform/integrations/{key}/test', { params: { path: { key } } })),
    change: (key, body) => integrationCall(() => client.PUT('/v1/platform/integrations/{key}', { params: { path: { key } }, body })),
  };
}

const INTEGRATION_ICON: Record<string, IconName> = {
  razorpay: 'fees',
  firebase: 'consent',
  sms: 'support',
  whatsapp: 'community',
  video: 'shorts',
  storage: 'library',
  claude: 'sparkle',
  email: 'invoices',
};
const HEALTH_ICON: Record<string, IconName> = {
  database: 'ledger',
  ai: 'sparkle',
  api: 'health',
  cache: 'transport',
  jobs: 'calendar',
  backups: 'certificates',
  errors: 'risk',
};

const INTEGRATION_LOOK = {
  connected: { pill: 'bg-[#DCFCE7] text-[#15803D]', dot: 'bg-[#16A34A]', tile: 'from-[#22C55E] to-[#15803D]' },
  log_only: { pill: 'bg-[#FEF3C7] text-[#92400E]', dot: 'bg-[#D97706]', tile: 'from-[#F59E0B] to-[#C2410C]' },
  not_set: { pill: 'bg-muted text-muted-foreground', dot: 'bg-[#94A3B8]', tile: 'from-[#94A3B8] to-[#475569]' },
} as const;
const HEALTH_LOOK = {
  ok: INTEGRATION_LOOK.connected,
  warn: INTEGRATION_LOOK.log_only,
  down: { pill: 'bg-[#FFE4E6] text-[#BE123C]', dot: 'bg-[#E11D48]', tile: 'from-[#F43F5E] to-[#BE123C]' },
  unknown: INTEGRATION_LOOK.not_set,
} as const;

export function SystemScreen({ source, section }: { source: SystemSource; section: 'integrations' | 'health' }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const s = t.platformSystem;
  const [data, setData] = useState<SystemStatus | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source
      .status()
      .then((d) => {
        if (mine === token.current) setData(d);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure((error as { status?: number }).status ?? 0);
      });
  }, [source]);
  useEffect(() => load(), [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: s.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? s.offline : s.failed, wrote: 'nothing', traceId: `system-${failure}`, onRetry: load }
        : data === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  const integrations = section === 'integrations';
  const items = data ? (integrations ? data.integrations : data.health) : [];
  const history = useMemo(() => (source.history ? (from: string, to: string) => source.history!(from, to) : null), [source]);
  const replace = (next: Integration) =>
    setData((d) => (d ? { ...d, integrations: d.integrations.map((i) => (i.key === next.key ? next : i)) } : d));
  const good = data
    ? integrations
      ? data.integrations.filter((i) => i.state === 'connected').length
      : data.health.filter((h) => h.state === 'ok').length
    : 0;

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen={`system-${section}`}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{integrations ? s.integrationsTitle : s.healthTitle}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{integrations ? s.integrationsLead : s.healthLead}</p>
        </span>
        <Button variant="secondary" data-part="refresh" onClick={load}>
          {s.refresh}
        </Button>
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true" data-skeleton="system">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Card key={i} pad="default">
                <Skeleton style={{ width: '60%', height: 22 }} />
              </Card>
            ))}
          </div>
        }
      >
        {data ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            {integrations ? null : <AlertsBanner alerts={data.alerts} locale={locale} />}
            <section
              className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#0B1E4A] via-[#0D2A6B] to-[#1D4ED8] p-6 text-white"
              data-part="system-band"
            >
              <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-white/10" />
              <span className="relative flex flex-col gap-1">
                <span className="text-[30px] font-extrabold leading-none">
                  {integrations ? s.summary(good, items.length) : s.healthSummary(good, items.length)}
                </span>
                <span className="text-body text-white/75">{s.environment(data.environment, data.version)}</span>
              </span>
              <span className="relative text-meta text-white/70">
                {s.checkedAt(new Date(data.checkedAt).toLocaleTimeString(intlTag(locale), { hour: '2-digit', minute: '2-digit', second: '2-digit' }))}
              </span>
            </section>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {integrations
                ? data.integrations.map((i) => <IntegrationCard key={i.key} item={i} source={source} locale={locale} onChanged={replace} />)
                : data.health.map((h) => {
                    const look = HEALTH_LOOK[h.state];
                    return (
                      <article key={h.key} className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-check={h.key}>
                        <header className="flex items-center gap-3">
                          <span aria-hidden="true" className={cn('flex size-11 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-5', look.tile)}>
                            <Icon name={HEALTH_ICON[h.key] ?? 'settings'} />
                          </span>
                          <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                            <span className="text-[16px] font-bold text-foreground">{h.name}</span>
                            {h.ms !== null ? <span className="text-meta tabular-nums text-muted-foreground">{h.ms} ms</span> : null}
                          </span>
                        </header>
                        <span className={cn('inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-meta font-bold', look.pill)} data-part="state">
                          <span aria-hidden="true" className={cn('size-1.5 rounded-full', look.dot)} />
                          {s.check[h.state]}
                        </span>
                        <span className="text-body text-foreground">{h.detail}</span>
                      </article>
                    );
                  })}
            </div>
            {integrations ? null : (
              <>
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                  <div className="xl:col-span-2">
                    <VitalsPanel vitals={data.vitals} locale={locale} />
                  </div>
                  <DatabasePanel database={data.database} />
                </div>
                <WorkPanel work={data.work} />
                <JobsPanel jobs={data.jobs} now={Date.parse(data.checkedAt)} />
                {history ? <HistoryPanel load={history} locale={locale} /> : null}
              </>
            )}
            {integrations ? (
              <p className="m-0 flex items-start gap-2 rounded-2xl bg-muted/60 p-4 text-meta text-muted-foreground" data-part="secrets-note">
                <span aria-hidden="true" className="mt-0.5 [&_svg]:size-4">
                  <Icon name="privacy" />
                </span>
                {s.secretsNote}
              </p>
            ) : null}
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

const PAUSED_LOOK = { pill: 'bg-[#FFE4E6] text-[#BE123C]', dot: 'bg-[#E11D48]', tile: 'from-[#F43F5E] to-[#BE123C]' } as const;

function IntegrationCard({
  item,
  source,
  locale,
  onChanged,
}: {
  item: Integration;
  source: SystemSource;
  locale: string;
  onChanged: (next: Integration) => void;
}) {
  const s = useStrings().platformSystem;
  const [busy, setBusy] = useState<'test' | 'pause' | 'note' | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const look = item.paused ? PAUSED_LOOK : INTEGRATION_LOOK[item.state];
  const tag = intlTag(locale);
  const day = (iso: string) => new Date(iso).toLocaleDateString(tag, { day: 'numeric', month: 'short', year: 'numeric' });
  const moment = (iso: string) =>
    new Date(iso).toLocaleString(tag, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  const run = async (what: 'test' | 'pause' | 'note', call: () => Promise<Integration> | undefined) => {
    setBusy(what);
    setRefused(null);
    try {
      const next = await call();
      if (next) onChanged(next);
      if (what === 'note') setNoteDraft(null);
    } catch (error) {
      const e = error as IntegrationError;
      setRefused(e.status === 0 ? s.changeOffline : e.status === 403 ? s.mayNotChange : e.said ?? s.changeFailed);
    } finally {
      setBusy(null);
    }
  };

  return (
    <article
      className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
      data-integration={item.key}
      data-paused={item.paused || undefined}
    >
      <header className="flex items-center gap-3">
        <span aria-hidden="true" className={cn('flex size-11 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-5', look.tile)}>
          <Icon name={INTEGRATION_ICON[item.key] ?? 'settings'} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[16px] font-bold text-foreground">{item.name}</span>
          <span className="text-meta text-muted-foreground">{item.purpose}</span>
        </span>
      </header>
      <span className={cn('inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-meta font-bold', look.pill)} data-part="state">
        <span aria-hidden="true" className={cn('size-1.5 rounded-full', look.dot)} />
        {item.paused ? s.paused : s.integration[item.state]}
      </span>
      <span className="text-body text-foreground">{item.paused ? s.pausedDetail : item.detail}</span>

      {item.identity ? (
        <div className="flex flex-col gap-1 rounded-2xl bg-muted/60 px-4 py-3 text-meta" data-part="identity">
          <span className="flex min-w-0 gap-3">
            <span className="text-muted-foreground">{s.inUse}</span>
            <span className="truncate font-mono font-semibold text-foreground">{item.identity}</span>
          </span>
          <span className="text-muted-foreground" data-part="rotated">
            {item.rotatedAt ? s.rotated(day(item.rotatedAt)) : s.rotationUnknown}
          </span>
        </div>
      ) : null}

      {item.testable || item.lastTest ? (
        <div className="flex flex-col gap-1 text-meta" data-part="last-test">
          {item.lastTest ? (
            <>
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold',
                    item.lastTest.ok ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#FFE4E6] text-[#BE123C]',
                  )}
                  data-part="test-result"
                >
                  {item.lastTest.ok ? s.working : s.failing}
                </span>
                <span className="text-muted-foreground">{s.lastTest(moment(item.lastTest.at), item.lastTest.by)}</span>
              </span>
              <span className="text-foreground">{item.lastTest.detail}</span>
            </>
          ) : (
            <span className="text-muted-foreground">{s.neverTested}</span>
          )}
        </div>
      ) : null}

      <div className="flex flex-col gap-1 border-t border-border pt-3" data-part="note">
        <span className="text-meta font-semibold text-muted-foreground">{s.note}</span>
        {noteDraft === null ? (
          <span className={cn('text-body', item.note ? 'text-foreground' : 'text-muted-foreground')} data-part="note-text">
            {item.note || s.noNote}
          </span>
        ) : (
          <Textarea
            data-field="note"
            rows={2}
            maxLength={500}
            value={noteDraft}
            placeholder={s.notePlaceholder}
            onChange={(e) => setNoteDraft(e.currentTarget.value)}
          />
        )}
      </div>

      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}

      {source.change || source.test ? (
        <div className="mt-auto flex flex-wrap gap-2">
          {noteDraft === null ? (
            <>
              {item.testable && source.test ? (
                <Button size="sm" data-part="test" disabled={busy !== null} onClick={() => void run('test', () => source.test?.(item.key))}>
                  {busy === 'test' ? s.testing : s.test}
                </Button>
              ) : null}
              {item.pausable && source.change ? (
                <Button
                  size="sm"
                  variant={item.paused ? 'default' : 'destructive'}
                  data-part={item.paused ? 'resume' : 'pause'}
                  title={s.pauseHint}
                  disabled={busy !== null}
                  onClick={() => void run('pause', () => source.change?.(item.key, { paused: !item.paused }))}
                >
                  {busy === 'pause' ? s.pausing : item.paused ? s.resume : s.pause}
                </Button>
              ) : null}
              {source.change ? (
                <Button size="sm" variant="secondary" data-part="edit-note" disabled={busy !== null} onClick={() => setNoteDraft(item.note)}>
                  {s.editNote}
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <Button
                size="sm"
                data-part="save-note"
                disabled={busy !== null}
                onClick={() => void run('note', () => source.change?.(item.key, { note: noteDraft }))}
              >
                {busy === 'note' ? s.pausing : s.saveNote}
              </Button>
              <Button size="sm" variant="secondary" data-part="cancel-note" disabled={busy !== null} onClick={() => setNoteDraft(null)}>
                {s.cancel}
              </Button>
            </>
          )}
        </div>
      ) : null}
    </article>
  );
}
