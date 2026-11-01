import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@ai-school/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, Skeleton } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon } from '../shell/icons.js';
import type { IconName } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';

/**
 * Integrations (S4-PLT-16) and system health (S4-PLT-18), one read, two
 * pages on the rail: what the deployment is connected to, and how it is
 * doing right now. Nothing here changes anything: a key is the server's
 * setting, and changing one is a deployment.
 */
export type SystemStatus = components['schemas']['SystemStatus'];

export interface SystemSource {
  status(): Promise<SystemStatus>;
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
  const good = data
    ? integrations
      ? data.integrations.filter((i) => i.state === 'connected').length
      : data.health.filter((h) => h.state === 'ok').length
    : 0;

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen={`system-${section}`}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="ais-type-page-title m-0">{integrations ? s.integrationsTitle : s.healthTitle}</h1>
          <p className="ais-type-body m-0 max-w-3xl text-muted-foreground">{integrations ? s.integrationsLead : s.healthLead}</p>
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
                {s.checkedAt(new Date(data.checkedAt).toLocaleTimeString(locale === 'hi' ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }))}
              </span>
            </section>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {integrations
                ? data.integrations.map((i) => {
                    const look = INTEGRATION_LOOK[i.state];
                    return (
                      <article key={i.key} className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-integration={i.key}>
                        <header className="flex items-center gap-3">
                          <span aria-hidden="true" className={cn('flex size-11 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-5', look.tile)}>
                            <Icon name={INTEGRATION_ICON[i.key] ?? 'settings'} />
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="text-[16px] font-bold text-foreground">{i.name}</span>
                            <span className="text-meta text-muted-foreground">{i.purpose}</span>
                          </span>
                        </header>
                        <span className={cn('inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-meta font-bold', look.pill)} data-part="state">
                          <span aria-hidden="true" className={cn('size-1.5 rounded-full', look.dot)} />
                          {s.integration[i.state]}
                        </span>
                        <span className="text-body text-foreground">{i.detail}</span>
                      </article>
                    );
                  })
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
            {integrations ? <p className="m-0 text-meta text-muted-foreground">{s.secretsNote}</p> : null}
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}
