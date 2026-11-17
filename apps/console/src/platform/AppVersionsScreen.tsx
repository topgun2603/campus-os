import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, Input, Skeleton } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { intlTag } from '../i18n/strings.js';

/**
 * App versions (owner, 2026-11-02, S4-PLT-25): which builds of each app phones
 * are on across every school, and the minimum build below which a phone is
 * sent to the store. The floor API existed with no screen; the first time a bad
 * build ships is the wrong time to be writing curl.
 *
 * Raising the floor says first how many phones it will stop, and asks again
 * before stopping any.
 */
export type AppUsage = components['schemas']['AppBuildUsage'];
export type SetFloor = components['schemas']['SetPlatformAppBuildFloor'];

export class AppVersionsError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `app versions ${status}`);
  }
}

export interface AppVersionsSource {
  usage(): Promise<AppUsage[]>;
  setFloor(flavor: string, body: SetFloor): Promise<void>;
}

const said = (error: unknown): string | undefined => {
  const m = (error as { message?: unknown } | undefined)?.message;
  return typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined;
};

export function apiAppVersionsSource(client: ApiClient): AppVersionsSource {
  return {
    async usage() {
      let result;
      try {
        result = await client.GET('/v1/platform/app-builds/usage');
      } catch {
        throw new AppVersionsError(0);
      }
      if (!result.response.ok || !result.data) throw new AppVersionsError(result.response.status);
      return result.data.items;
    },
    async setFloor(flavor, body) {
      let result;
      try {
        result = await client.PUT('/v1/platform/app-builds/{flavor}', { params: { path: { flavor } }, body });
      } catch {
        throw new AppVersionsError(0);
      }
      if (!result.response.ok) throw new AppVersionsError(result.response.status, said(result.error));
    },
  };
}

const TILE: Record<string, string> = {
  parent: 'from-[#22C55E] to-[#15803D]',
  student: 'from-[#3B82F6] to-[#1D4ED8]',
  teacher: 'from-[#F59E0B] to-[#C2410C]',
  learn: 'from-[#A855F7] to-[#7E22CE]',
};
const CURRENT = '#3B82F6';
const RETIRED = '#E11D48';

/** What raising the floor to `build` would stop, before it is set. */
export function stoppedBy(app: AppUsage, build: number): { devices: number; active: number } {
  const below = app.builds.filter((b) => b.build < build);
  return { devices: below.reduce((n, b) => n + b.devices, 0), active: below.reduce((n, b) => n + b.active7d, 0) };
}

export function AppVersionsScreen({ source }: { source: AppVersionsSource }) {
  const t = useStrings();
  const a = t.appVersions;
  const { user } = useTenant();
  const [items, setItems] = useState<AppUsage[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source.usage().then(
      (d) => {
        if (mine === token.current) setItems(d);
      },
      (error: unknown) => {
        if (mine === token.current) setFailure((error as AppVersionsError).status ?? 0);
      },
    );
  }, [source]);
  useEffect(() => load(), [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: a.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? a.offline : a.failed, wrote: 'nothing', traceId: `app-builds-${failure}`, onRetry: load }
        : items === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  const devices = items?.reduce((n, i) => n + i.devices, 0) ?? 0;
  const below = items?.reduce((n, i) => n + i.belowFloor, 0) ?? 0;

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="app-versions">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{a.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{a.lead}</p>
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2" aria-hidden="true" data-skeleton="app-versions">
            {[0, 1, 2, 3].map((i) => (
              <Card key={i} pad="default">
                <Skeleton style={{ width: '50%', height: 22 }} />
                <Skeleton style={{ width: '100%', height: 120, marginTop: 16 }} />
              </Card>
            ))}
          </div>
        }
      >
        {items ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <section className="relative flex flex-wrap items-center gap-8 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#0B1E4A] via-[#0D2A6B] to-[#1D4ED8] p-6 text-white" data-part="apps-band">
              <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-white/10" />
              <span className="relative flex flex-col">
                <span className="text-[30px] font-extrabold leading-none tabular-nums">{devices.toLocaleString('en-IN')}</span>
                <span className="text-body text-white/75">{a.devicesAll}</span>
              </span>
              <span className="relative flex flex-col">
                <span className="text-[30px] font-extrabold leading-none tabular-nums">{below.toLocaleString('en-IN')}</span>
                <span className="text-body text-white/75">{a.belowAll}</span>
              </span>
            </section>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {items.map((app) => (
                <AppCard key={app.flavor} app={app} source={source} onChanged={load} />
              ))}
            </div>
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function AppCard({ app, source, onChanged }: { app: AppUsage; source: AppVersionsSource; onChanged: () => void }) {
  const a = useStrings().appVersions;
  const locale = useLanguage()?.locale ?? 'en';
  const [draft, setDraft] = useState('');
  const [store, setStore] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const n = (v: number) => v.toLocaleString(intlTag(locale));

  const build = /^\d{1,9}$/.test(draft.trim()) ? Number(draft.trim()) : null;
  const effect = build !== null ? stoppedBy(app, build) : null;
  const shown = app.builds.slice(0, 6);
  const older = app.builds.slice(6);
  const rows = older.length
    ? [...shown, { build: -1, devices: older.reduce((s, b) => s + b.devices, 0), active7d: older.reduce((s, b) => s + b.active7d, 0), schools: 0, belowFloor: older.some((b) => b.belowFloor) }]
    : shown;
  const peak = Math.max(1, ...rows.map((r) => r.devices));

  const save = async () => {
    if (build === null) {
      setRefused(a.badBuild);
      return;
    }
    if (store.trim() && !/^https:\/\/\S+$/.test(store.trim())) {
      setRefused(a.badStore);
      return;
    }
    if (effect && effect.devices > 0 && !confirming) {
      setConfirming(true);
      setRefused(null);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      await source.setFloor(app.flavor, { minimumBuild: build, ...(store.trim() ? { storeUrl: store.trim() } : {}) });
      setDone(a.saved(a.apps[app.flavor as keyof typeof a.apps] ?? app.flavor, build));
      setDraft('');
      setStore('');
      setConfirming(false);
      onChanged();
    } catch (error) {
      const e = error as AppVersionsError;
      setRefused(e.status === 0 ? a.offline : e.status === 403 ? a.mayNotChange : e.said ?? a.failedSave);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="flex flex-col gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-app={app.flavor}>
      <header className="flex items-center gap-3">
        <span aria-hidden="true" className={cn('flex size-11 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-[18px] font-extrabold text-white', TILE[app.flavor] ?? TILE['student'])}>
          {(a.apps[app.flavor as keyof typeof a.apps] ?? app.flavor).slice(0, 1)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[16px] font-bold text-foreground">{a.apps[app.flavor as keyof typeof a.apps] ?? app.flavor}</span>
          <span className="text-meta text-muted-foreground" data-part="floor">
            {app.minimumBuild === null ? a.noFloor : a.floor(app.minimumBuild)}
          </span>
        </span>
      </header>

      <div className="grid grid-cols-3 gap-3">
        {[
          [a.devices, n(app.devices), 'devices'],
          [a.active, n(app.active7d), 'active'],
          [a.newest, app.newestBuild === null ? '-' : String(app.newestBuild), 'newest'],
        ].map(([label, value, part]) => (
          <span key={part} className="flex flex-col rounded-2xl bg-muted/60 px-4 py-3" data-part={part}>
            <span className="text-meta text-muted-foreground">{label}</span>
            <span className="text-[22px] font-extrabold tabular-nums text-foreground">{value}</span>
          </span>
        ))}
      </div>

      {app.devices === 0 ? (
        <p className="m-0 rounded-2xl bg-muted/40 p-4 text-body text-muted-foreground" data-part="no-devices">
          {a.noDevices}
        </p>
      ) : (
        <figure className="m-0 flex flex-col gap-2" data-part="builds">
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {rows.map((r) => (
              <li
                key={r.build}
                className="grid grid-cols-[72px_1fr_96px] items-center gap-3 text-meta"
                data-build={r.build}
                title={a.buildTip(r.build === -1 ? a.older : String(r.build), r.devices, r.active7d)}
              >
                <span className="font-mono font-semibold text-foreground">{r.build === -1 ? a.older : r.build}</span>
                <span className="h-3 w-full overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full"
                    style={{ width: `${Math.max(2, (r.devices / peak) * 100)}%`, background: r.belowFloor ? RETIRED : CURRENT }}
                  />
                </span>
                <span className="text-right tabular-nums text-muted-foreground">
                  {n(r.devices)}
                  {r.belowFloor ? <span className="ml-1 font-semibold text-[#BE123C]">· {a.retired}</span> : null}
                </span>
              </li>
            ))}
          </ul>
          <figcaption className="flex items-center gap-3 text-meta text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: CURRENT }} />
              {a.served}
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: RETIRED }} />
              {a.retiredLegend}
            </span>
          </figcaption>
        </figure>
      )}

      <div className="flex flex-col gap-2 border-t border-border pt-4" data-part="floor-form">
        <span className="text-meta font-semibold text-muted-foreground">{a.setTitle}</span>
        <div className="flex flex-wrap gap-2">
          <Input
            className="w-36"
            inputMode="numeric"
            placeholder={a.buildPlaceholder}
            value={draft}
            data-field="minimum-build"
            onChange={(e) => {
              setDraft(e.currentTarget.value);
              setConfirming(false);
              setDone(null);
            }}
          />
          <Input
            className="min-w-48 flex-1"
            placeholder={a.storePlaceholder}
            value={store}
            data-field="store-url"
            onChange={(e) => setStore(e.currentTarget.value)}
          />
          <Button
            variant={confirming ? 'destructive' : 'default'}
            data-part={confirming ? 'confirm-floor' : 'set-floor'}
            disabled={busy || !draft.trim()}
            onClick={() => void save()}
          >
            {busy ? a.saving : confirming && effect ? a.confirm(effect.devices) : a.set}
          </Button>
        </div>
        {effect ? (
          <span className={cn('text-meta', effect.devices > 0 ? 'text-[#9F1239]' : 'text-muted-foreground')} data-part="effect">
            {effect.devices > 0 ? a.wouldStop(effect.devices, effect.active) : a.stopsNone}
          </span>
        ) : null}
        {refused ? (
          <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
            {refused}
          </p>
        ) : null}
        {done ? (
          <p className="m-0 text-meta text-[#15803D]" role="status" data-part="saved">
            {done}
          </p>
        ) : null}
      </div>
    </article>
  );
}
