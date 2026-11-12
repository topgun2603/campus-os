import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Input, Label, Select } from '../ui/index.js';
import { GoLink } from '../lib/go.js';
import { FormDialog } from '../ui/form-dialog.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import {
  daysUntil,
  inOrder,
  isFull,
  crewChoices,
  manifestCount,
  needingAttention,
  nextSeq,
  papersInOrder,
  seatsLeft,
  stopFromForm,
  worstPaper,
} from './transport.js';
import type { PaperTone, StopFields } from './transport.js';
import { TransportError } from './transport.source.js';
import type {
  CrewDuty,
  CrewMember,
  CrewView,
  Manifest,
  RouteView,
  StaffMember,
  StudentSummary,
  TransportSnapshot,
  TransportSource,
  VehicleKind,
  VehicleView,
} from './transport.source.js';
import { DateInput } from '../ui/index.js';
import { PreTripTab } from './PreTripTab.js';
import { RequestsTab } from './RequestsTab.js';
import { PapersTab, VehicleLogTab } from './ComplianceTabs.js';

/**
 * /transport: routes with ordered stops, the fleet and its papers, crew, and
 * today's manifest (S4-WEB-13). The console's half of S4-TRA-01.
 *
 * One module, `transport`. R reads; W adds, assigns and changes - a grant,
 * never a role name. The screen offers the controls the level allows and shows
 * whatever the API still refuses, in the API's words: a full vehicle, a pupil
 * already on a route.
 *
 * Not here: live position, which is /transport/live (S4-WEB-02, linked from
 * the header), and the parent's view. A stop is a point and a circular
 * geofence typed in as numbers (ADR-0019).
 */
const MODULE = 'transport';
const SEARCH_DELAY_MS = 250;
const ease = [0.22, 1, 0.36, 1] as const;

type Tab = 'routes' | 'vehicles' | 'crew' | 'manifest' | 'preTrip' | 'requests' | 'papers' | 'fleetLog';
const TABS: readonly Tab[] = ['routes', 'vehicles', 'crew', 'manifest', 'preTrip', 'requests', 'papers', 'fleetLog'];


export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** What to say about a refused or failed write. The API's sentence wins; it names the mistake. */
export function writeFailure(t: Strings, error: unknown): string {
  if (error instanceof TransportError) {
    if (error.status === 0) return t.transport.offlineWrite;
    if (error.said) return error.said;
  }
  return t.transport.actionFailed;
}

/** Which of the five states the screen is in. Offline is the banner above, not a state. */
export function screenStatus({
  t,
  loaded,
  empty,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  loaded: boolean;
  empty: boolean;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) return { kind: 'noPermission', module: t.transport.module, roles: [...roles], onRefused: () => undefined };
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.transport.offline : t.transport.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!loaded) return { kind: 'loading' };
  if (empty) {
    return { kind: 'empty', what: t.transport.emptyRoutes, action: t.transport.refresh, onAction: onRetry, note: t.transport.emptyRoutesLead };
  }
  return { kind: 'ready' };
}

function useLevel(): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === MODULE)?.level ?? null;
}

function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

/** Tracks the browser's connection, and calls back when it returns. */
function useOnline(onBack: () => void): boolean {
  const [offline, setOffline] = useState(isOffline);
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const up = () => {
      setOffline(false);
      back.current();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, []);
  return offline;
}

/** One read: loading, loaded, failed, and a quiet re-read after a change. */
function useSection<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const token = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const read = useCallback((quiet: boolean) => {
    const mine = ++token.current;
    if (!quiet) {
      setFailure(null);
      setData(null);
    }
    return loader
      .current()
      .then((next) => {
        if (mine !== token.current) return;
        setData(next);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current || quiet) return;
        setFailure(error instanceof TransportError ? error.status : 0);
      });
  }, []);
  useEffect(() => {
    void read(false);
    return () => {
      token.current += 1;
    };
  }, [read]);
  return { data, failure, loadedAt, reload: () => void read(false), refresh: () => void read(true) };
}

function ErrorLine({ id, message }: { id: string; message: string | null }) {
  return message ? (
    <p role="alert" className="m-0 text-body text-destructive" data-part={id}>
      {message}
    </p>
  ) : null;
}

function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <Card pad="default" className="flex flex-col gap-3">
      <Skeleton width="30%" height={18} />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={48} />
      ))}
    </Card>
  );
}

const TONE: Record<PaperTone, 'paid' | 'pending' | 'highRisk'> = { ok: 'paid', due_soon: 'pending', expired: 'highRisk' };

// ================================================================ screen

export function TransportScreen({ source }: { source: TransportSource }) {
  const t = useStrings();
  const modules = useModules();
  const { user } = useTenant();
  const level = useLevel();
  // Decided before anything is read: a person without the cell never asks for a route.
  if (modules && level === null) {
    return (
      <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="transport">
        <Header />
        <Screen
          status={{ kind: 'noPermission', module: t.transport.module, roles: [...user.roles], onRefused: () => undefined }}
          skeleton={null}
        >
          {null}
        </Screen>
      </div>
    );
  }
  return <TransportBody source={source} write={level === undefined || level === 'W' || level === 'A'} />;
}

function TransportBody({ source, write }: { source: TransportSource; write: boolean }) {
  const t = useStrings();
  const { user } = useTenant();

  const section = useSection<TransportSnapshot>(() => source.overview());
  const offline = useOnline(() => {
    if (section.failure !== null) section.reload();
  });
  const [tab, setTab] = useState<Tab>('routes');
  const [notice, setNotice] = useState<string | null>(null);
  const [routeId, setRouteId] = useState<string | null>(null);
  const [addedCrew, setAddedCrew] = useState<CrewView[]>([]);

  const data = section.data;
  const can = write && !offline;
  const changed = (message: string) => {
    setNotice(message);
    section.refresh();
  };
  const status = screenStatus({
    t,
    loaded: data !== null,
    empty: data !== null && data.routes.length === 0 && data.vehicles.length === 0 && !can,
    failure: section.failure,
    offline,
    roles: user.roles,
    onRetry: section.reload,
  });
  const selected = data ? (data.routes.find((r) => r.id === routeId) ?? data.routes[0] ?? null) : null;

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="transport">
      <Header />
      <Screen
        status={status}
        {...(offline && data && section.loadedAt ? { offline: { since: section.loadedAt } } : {})}
        skeleton={
          <div className="flex flex-col gap-[var(--cos-space-base)]" data-part="skeleton">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Card key={i} pad="default" className="flex flex-col gap-2">
                  <Skeleton width="50%" height={12} />
                  <Skeleton width="40%" height={26} />
                </Card>
              ))}
            </div>
            <CardSkeleton rows={4} />
          </div>
        }
      >
        {data ? (
          <div className="flex flex-col gap-[var(--cos-space-base)]">
            {!write ? (
              <p
                className="m-0 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
                data-part="read-only"
              >
                {t.transport.readOnly}
              </p>
            ) : offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {t.transport.offlineWrite}
              </p>
            ) : null}
            <p className="m-0 text-meta text-muted-foreground" data-part="child-safety">
              {t.transport.childSafety}
            </p>
            <Stats data={data} />
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t.transport.title}>
              {TABS.map((id) => (
                <Button
                  key={id}
                  size="sm"
                  variant={tab === id ? 'default' : 'secondary'}
                  role="tab"
                  aria-selected={tab === id}
                  data-tab={id}
                  onClick={() => setTab(id)}
                >
                  {t.transport.tabs[id]}
                </Button>
              ))}
            </div>
            <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
              {notice}
            </p>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={tab}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease }}
              >
                {tab === 'routes' ? (
                  <RoutesTab
                    source={source}
                    data={data}
                    selected={selected}
                    onSelect={setRouteId}
                    can={can}
                    onChanged={changed}
                  />
                ) : tab === 'vehicles' ? (
                  <VehiclesTab source={source} vehicles={data.vehicles} can={can} onChanged={changed} />
                ) : tab === 'crew' ? (
                  <CrewTab
                    source={source}
                    routes={data.routes}
                    addedCrew={addedCrew}
                    can={can}
                    onAdded={(crew) => {
                      setAddedCrew((list) => [...list.filter((c) => c.id !== crew.id), crew]);
                      changed(t.transport.crew.added(crew.name));
                    }}
                  />
                ) : tab === 'preTrip' ? (
                  <PreTripTab source={source} can={can} onChanged={changed} />
                ) : tab === 'requests' ? (
                  <RequestsTab source={source} can={can} onChanged={changed} />
                ) : tab === 'papers' ? (
                  <PapersTab source={source} can={can} onChanged={changed} />
                ) : tab === 'fleetLog' ? (
                  <VehicleLogTab source={source} vehicles={data.vehicles} can={can} onChanged={changed} />
                ) : (
                  <ManifestTab
                    source={source}
                    routes={data.routes}
                    can={can}
                    initial={selected?.id ?? null}
                    onChanged={changed}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

function Header() {
  const t = useStrings();
  return (
    <header className="flex min-w-0 flex-wrap items-start gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.transport.title}</h1>
        <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.transport.lead}</p>
      </div>
      <GoLink
        to="/transport/live"
        className="transport-look inline-flex h-10 items-center gap-2 rounded-[var(--tr-radius-button)] bg-[var(--tr-cta)] px-4 text-body font-bold text-[var(--tr-on-cta)] no-underline shadow-[var(--tr-shadow)]"
        data-part="open-live"
      >
        <span aria-hidden="true" className="size-2 rounded-full bg-[var(--tr-on-cta)]" />
        {t.transportLive.openLive}
      </GoLink>
    </header>
  );
}

function Stats({ data }: { data: TransportSnapshot }) {
  const t = useStrings();
  const cells = [
    { key: 'routes', label: t.transport.stats.routes, value: data.routes.length, danger: false },
    { key: 'vehicles', label: t.transport.stats.vehicles, value: data.vehicles.length, danger: false },
    { key: 'riders', label: t.transport.stats.riders, value: data.routes.reduce((n, r) => n + r.riders, 0), danger: false },
    { key: 'attention', label: t.transport.stats.attention, value: needingAttention(data.vehicles), danger: true },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-part="stats">
      {cells.map((c) => (
        <Card key={c.key} pad="default" className="flex flex-col gap-1" data-stat={c.key}>
          <span className="text-meta text-muted-foreground">{c.label}</span>
          <span className={c.danger && c.value > 0 ? 'text-page-title font-extrabold text-destructive' : 'text-page-title font-extrabold'} data-part="value">
            {c.value.toLocaleString('en-IN')}
          </span>
        </Card>
      ))}
    </div>
  );
}

/** A box that finds people as they are typed, and hands back the one chosen. */
function Finder<T extends { id: string }>({
  id,
  label,
  search,
  chosen,
  onChoose,
  describe,
  none,
  onError,
}: {
  id: string;
  label: string;
  search: (q: string) => Promise<T[]>;
  chosen: T | null;
  onChoose: (value: T | null) => void;
  describe: (value: T) => { name: string; detail: string };
  none: string;
  onError: (error: unknown) => void;
}) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<T[] | null>(null);
  const mounted = useMounted();
  const searchRef = useRef(search);
  searchRef.current = search;
  const errorRef = useRef(onError);
  errorRef.current = onError;

  useEffect(() => {
    if (chosen || q.trim().length < 2) {
      setFound(null);
      return undefined;
    }
    const timer = setTimeout(() => {
      searchRef
        .current(q.trim())
        .then((rows) => {
          if (mounted.current) setFound(rows);
        })
        .catch((e: unknown) => {
          if (mounted.current) {
            setFound([]);
            errorRef.current(e);
          }
        });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [q, chosen, mounted]);

  return (
    <div className="flex flex-col gap-1.5" data-finder={id}>
      <Label htmlFor={`finder-${id}`}>{label}</Label>
      <Input
        id={`finder-${id}`}
        value={chosen ? describe(chosen).name : q}
        autoComplete="off"
        readOnly={chosen !== null}
        onChange={(e) => setQ(e.target.value)}
      />
      {chosen ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="chosen">
          {describe(chosen).detail}{' '}
          <button
            type="button"
            className="underline"
            onClick={() => {
              onChoose(null);
              setQ('');
            }}
          >
            ×
          </button>
        </p>
      ) : found && found.length === 0 ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="no-match">
          {none}
        </p>
      ) : found ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0" data-part="matches">
          {found.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className="w-full rounded-inner border border-border px-3 py-2 text-left text-body"
                data-match={row.id}
                onClick={() => onChoose(row)}
              >
                {describe(row).name} <span className="text-meta text-muted-foreground">{describe(row).detail}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function CampusSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const t = useStrings();
  const { branches } = useTenant();
  return (
    <Field id={id} label={t.transport.campus}>
      <Select
        id={id}
        label={t.transport.campus}
        value={value}
        onChange={onChange}
        options={branches.map((b) => ({ value: b.id, label: b.name }))}
      />
    </Field>
  );
}

// ================================================================ routes

function RoutesTab({
  source,
  data,
  selected,
  onSelect,
  can,
  onChanged,
}: {
  source: TransportSource;
  data: TransportSnapshot;
  selected: RouteView | null;
  onSelect: (id: string) => void;
  can: boolean;
  onChanged: (message: string) => void;
}) {
  const t = useStrings();
  const [adding, setAdding] = useState(false);
  return (
    <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-[minmax(240px,1fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-col gap-3" data-panel="route-list">
        {data.routes.length === 0 ? (
          <Card pad="default" data-part="no-routes">
            <CardTitle>{t.transport.emptyRoutes}</CardTitle>
            <CardDescription>{t.transport.emptyRoutesLead}</CardDescription>
          </Card>
        ) : (
          data.routes.map((route, index) => (
            <motion.div
              key={route.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: Math.min(index, 6) * 0.03, ease }}
            >
              <button
                type="button"
                className={`w-full rounded-card border bg-card p-3 text-left ${selected?.id === route.id ? 'border-[var(--cos-pill-selected-ink)]' : 'border-border'}`}
                data-route={route.id}
                aria-pressed={selected?.id === route.id}
                onClick={() => onSelect(route.id)}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-body font-semibold">
                    {route.code} · {route.name}
                  </span>
                  {isFull(route) ? <Badge tone="highRisk" data-part="full">{t.transport.routes.full}</Badge> : null}
                </span>
                <span className="text-meta text-muted-foreground">
                  {t.transport.routes.riders(route.riders, route.vehicle?.capacity ?? null)}
                </span>
              </button>
            </motion.div>
          ))
        )}
        {can ? (
          <Card pad="default" className="flex flex-col gap-3" data-panel="new-route">
            <Button size="sm" variant="secondary" data-action="route-open" onClick={() => setAdding(true)}>
              {t.transport.routes.add}
            </Button>
            <FormDialog
              open={adding}
              onClose={() => setAdding(false)}
              name="route"
              width={720}
              title={t.transport.routes.add}
              description={t.formDialogs.transportRoute}
            >
              <RouteForm
                source={source}
                data={data}
                onDone={(code) => {
                  setAdding(false);
                  onChanged(t.transport.routes.added(code));
                }}
                onCancel={() => setAdding(false)}
              />
            </FormDialog>
          </Card>
        ) : null}
      </div>
      <div className="min-w-0">
        {selected ? (
          <RouteDetail
            key={selected.id}
            source={source}
            route={selected}
            vehicles={data.vehicles}
            can={can}
            onChanged={onChanged}
          />
        ) : null}
      </div>
    </div>
  );
}

function RouteForm({
  source,
  data,
  onDone,
  onCancel,
}: {
  source: TransportSource;
  data: TransportSnapshot;
  onDone: (code: string) => void;
  onCancel: () => void;
}) {
  const t = useStrings();
  const { branches, branch } = useTenant();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [branchId, setBranchId] = useState(branch?.id ?? branches[0]?.id ?? '');
  const [vehicleId, setVehicleId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  const submit = () => {
    if (busy || !code.trim() || !name.trim() || !branchId) return;
    setBusy(true);
    setError(null);
    source
      .addRoute({ branchId, code: code.trim(), name: name.trim(), ...(vehicleId ? { vehicleId } : {}) })
      .then((route) => onDone(route.code))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return (
    <form
      className="flex flex-col gap-3"
      data-form="route"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Field id="route-code" label={t.transport.routes.code}>
        <Input id="route-code" value={code} maxLength={20} autoComplete="off" onChange={(e) => setCode(e.target.value)} />
      </Field>
      <Field id="route-name" label={t.transport.routes.name}>
        <Input id="route-name" value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </Field>
      <CampusSelect id="route-campus" value={branchId} onChange={setBranchId} />
      <Field id="route-vehicle" label={t.transport.routes.vehicle}>
        <Select
          id="route-vehicle"
          label={t.transport.routes.vehicle}
          value={vehicleId}
          onChange={setVehicleId}
          placeholder={t.transport.routes.noVehicle}
          clearable
          options={data.vehicles
            .filter((v) => v.branchId === branchId && v.status === 'active')
            .map((v) => ({ value: v.id, label: `${v.registrationNo} · ${t.transport.vehicles.seats(v.capacity)}` }))}
        />
      </Field>
      <ErrorLine id="route-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !code.trim() || !name.trim()} data-action="route-save">
          {busy ? t.transport.saving : t.transport.routes.add}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-action="route-cancel">
          {t.transport.cancel}
        </Button>
      </div>
    </form>
  );
}

function RouteDetail({
  source,
  route,
  vehicles,
  can,
  onChanged,
}: {
  source: TransportSource;
  route: RouteView;
  vehicles: VehicleView[];
  can: boolean;
  onChanged: (message: string) => void;
}) {
  const t = useStrings();
  const mounted = useMounted();
  const [error, setError] = useState<{ status: number | null; message: string } | null>(null);
  // The pickers' choices come from the crew list (S4-API-20), not from whoever is already on a route.
  const [listed, setListed] = useState<CrewMember[]>([]);
  useEffect(() => {
    if (!can) return;
    let live = true;
    source
      .crew(route.branchId)
      .then((items) => {
        if (live) setListed(items);
      })
      .catch((e: unknown) => {
        if (live) setError({ status: e instanceof TransportError ? e.status : null, message: writeFailure(t, e) });
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t only words an error
  }, [source, route.branchId, can]);
  const crew = crewChoices(listed, route);
  const [busy, setBusy] = useState(false);
  const left = seatsLeft(route);
  const stops = inOrder(route.stops);

  const change = (patch: { vehicleId?: string | null; driverId?: string | null; attendantId?: string | null }) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    source
      .updateRoute(route.id, patch)
      .then(() => onChanged(t.transport.routes.changed))
      .catch((e: unknown) => {
        if (mounted.current) setError({ status: e instanceof TransportError ? e.status : null, message: writeFailure(t, e) });
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  const sameCampus = vehicles.filter((v) => v.branchId === route.branchId && v.status === 'active');

  return (
    <Card pad="default" className="flex flex-col gap-4" data-panel="route" data-route-id={route.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>
          {route.code} · {route.name}
        </CardTitle>
        <div className="flex gap-2">
          {route.status === 'retired' ? <Badge tone="skipped">{t.transport.routes.retired}</Badge> : null}
          {isFull(route) ? (
            <Badge tone="highRisk" data-part="full">
              {t.transport.routes.full}
            </Badge>
          ) : left !== null ? (
            <Badge tone="paid" data-part="seats-left">
              {t.transport.routes.seatsLeft(left)}
            </Badge>
          ) : null}
        </div>
      </div>

      <section className="flex flex-col gap-3" data-part="crew-panel">
        <h3 className="m-0 text-body font-semibold">{t.transport.routes.crewHeading}</h3>
        {route.warnings.length > 0 ? (
          <div className="flex flex-wrap gap-2" data-part="route-warnings">
            {route.warnings.map((warning) => (
              <Badge key={warning} tone="highRisk" data-warning={warning}>
                {t.transport.routes.warnings[warning]}
              </Badge>
            ))}
          </div>
        ) : null}
        <div className="grid gap-3 md:grid-cols-3">
          <Field id="rt-vehicle" label={t.transport.routes.vehicle}>
            <Select
              id="rt-vehicle"
              label={t.transport.routes.vehicle}
              disabled={!can || busy}
              value={route.vehicle?.id ?? ''}
              onChange={(v) => change({ vehicleId: v || null })}
              placeholder={t.transport.routes.noVehicle}
              clearable
              options={sameCampus.map((v) => ({ value: v.id, label: `${v.registrationNo} · ${t.transport.vehicles.seats(v.capacity)}` }))}
            />
          </Field>
          <Field id="rt-driver" label={t.transport.routes.driver}>
            <Select
              id="rt-driver"
              label={t.transport.routes.driver}
              disabled={!can || busy}
              value={route.driver?.id ?? ''}
              onChange={(v) => change({ driverId: v || null })}
              placeholder={t.transport.routes.unassigned}
              clearable
              options={crew.drivers.map((c) => ({ value: c.id, label: c.name }))}
            />
          </Field>
          <Field id="rt-attendant" label={t.transport.routes.attendant}>
            <Select
              id="rt-attendant"
              label={t.transport.routes.attendant}
              disabled={!can || busy}
              value={route.attendant?.id ?? ''}
              onChange={(v) => change({ attendantId: v || null })}
              placeholder={t.transport.routes.unassigned}
              clearable
              options={crew.attendants.map((c) => ({ value: c.id, label: c.name }))}
            />
          </Field>
        </div>
        {error ? <Refusal error={error} part="route-error" /> : null}
      </section>

      <section className="flex flex-col gap-2" data-part="stops">
        <h3 className="m-0 text-body font-semibold">{t.transport.routes.stopsHeading}</h3>
        {stops.length === 0 ? (
          <p className="m-0 text-body text-muted-foreground" data-part="no-stops">
            {t.transport.routes.noStops}
          </p>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {stops.map((stop) => (
              <motion.li
                key={stop.id}
                layout
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease }}
                className="flex flex-wrap items-center justify-between gap-2 rounded-inner border border-border px-3 py-2"
                data-stop={stop.id}
                data-seq={stop.seq}
              >
                <span className="text-body">
                  <span className="font-semibold">{stop.seq}.</span> {stop.name}
                </span>
                <span className="text-meta text-muted-foreground">
                  {stop.lat}, {stop.lng} · {t.transport.routes.geofence(stop.radiusM)}
                  {stop.pickupAt ? ` · ${stop.pickupAt}` : ''}
                  {stop.dropAt ? ` · ${stop.dropAt}` : ''}
                </span>
              </motion.li>
            ))}
          </ol>
        )}
        {can ? <StopForm source={source} route={route} onAdded={(name) => onChanged(t.transport.routes.stopAdded(name))} /> : null}
      </section>

      {can && stops.length > 0 ? <AssignPanel source={source} route={route} onAssigned={onChanged} /> : null}
    </Card>
  );
}

/** A refusal in the API's own words; a 409 is drawn as a refusal rather than as a fault. */
function Refusal({ error, part }: { error: { status: number | null; message: string }; part: string }) {
  const t = useStrings();
  if (error.status !== 409) return <ErrorLine id={part} message={error.message} />;
  return (
    <div
      role="alert"
      className="flex flex-col gap-1 rounded-inner border border-destructive bg-[var(--cos-pill-high-risk-bg)] px-3 py-2"
      data-part="capacity-refusal"
    >
      <strong className="text-body text-destructive">{t.transport.routes.refused}</strong>
      <span className="text-body text-foreground" data-part="refusal-said">
        {error.message}
      </span>
    </div>
  );
}

const BLANK_STOP: StopFields = { seq: '', name: '', lat: '', lng: '', radiusM: '100', pickupAt: '', dropAt: '' };

function StopForm({ source, route, onAdded }: { source: TransportSource; route: RouteView; onAdded: (name: string) => void }) {
  const t = useStrings();
  const mounted = useMounted();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<StopFields>({ ...BLANK_STOP, seq: String(nextSeq(route.stops)) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof StopFields) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  if (!open) {
    return (
      <div>
        <Button size="sm" variant="secondary" data-action="stop-open" onClick={() => setOpen(true)}>
          {t.transport.routes.addStop}
        </Button>
      </div>
    );
  }

  const submit = () => {
    if (busy) return;
    const result = stopFromForm(form);
    if ('problem' in result) {
      setError(t.transport.routes.stopProblems[result.problem]);
      return;
    }
    setBusy(true);
    setError(null);
    source
      .addStop(route.id, result.stop)
      .then((stop) => {
        if (!mounted.current) return;
        setOpen(false);
        setForm({ ...BLANK_STOP, seq: String(nextSeq([...route.stops, stop])) });
        onAdded(stop.name);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-inner border border-border p-3"
      data-form="stop"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="m-0 text-meta text-muted-foreground">{t.transport.routes.numberEntry}</p>
      <div className="grid gap-3 md:grid-cols-3">
        <Field id="stop-name" label={t.transport.routes.stopName}>
          <Input id="stop-name" value={form.name} maxLength={120} autoComplete="off" onChange={set('name')} />
        </Field>
        <Field id="stop-seq" label={t.transport.routes.stopPlace}>
          <Input id="stop-seq" inputMode="numeric" value={form.seq} onChange={set('seq')} />
        </Field>
        <Field id="stop-radius" label={t.transport.routes.radius}>
          <Input id="stop-radius" inputMode="numeric" value={form.radiusM} onChange={set('radiusM')} />
        </Field>
        <Field id="stop-lat" label={t.transport.routes.lat}>
          <Input id="stop-lat" inputMode="decimal" value={form.lat} onChange={set('lat')} />
        </Field>
        <Field id="stop-lng" label={t.transport.routes.lng}>
          <Input id="stop-lng" inputMode="decimal" value={form.lng} onChange={set('lng')} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="stop-pickup" label={t.transport.routes.pickupAt}>
            <Input id="stop-pickup" placeholder="07:10" value={form.pickupAt} onChange={set('pickupAt')} />
          </Field>
          <Field id="stop-drop" label={t.transport.routes.dropAt}>
            <Input id="stop-drop" placeholder="15:40" value={form.dropAt} onChange={set('dropAt')} />
          </Field>
        </div>
      </div>
      <ErrorLine id="stop-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy} data-action="stop-save">
          {busy ? t.transport.saving : t.transport.routes.addStop}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)} data-action="stop-cancel">
          {t.transport.cancel}
        </Button>
      </div>
    </form>
  );
}

function AssignPanel({
  source,
  route,
  onAssigned,
}: {
  source: TransportSource;
  route: RouteView;
  onAssigned: (message: string) => void;
}) {
  const t = useStrings();
  const mounted = useMounted();
  const stops = inOrder(route.stops);
  const [pupil, setPupil] = useState<StudentSummary | null>(null);
  const [stopId, setStopId] = useState(stops[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ status: number | null; message: string } | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const submit = () => {
    if (!pupil || !stopId || busy) return;
    setBusy(true);
    setError(null);
    const stop = stops.find((s) => s.id === stopId);
    source
      .assign(stopId, pupil.id)
      .then(() => {
        if (mounted.current) setPupil(null);
        onAssigned(t.transport.routes.assigned(pupil.fullName, stop?.name ?? ''));
      })
      .catch((e: unknown) => {
        if (mounted.current) setError({ status: e instanceof TransportError ? e.status : null, message: writeFailure(t, e) });
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className="flex flex-col gap-3"
      data-form="assign"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3 className="m-0 text-body font-semibold">{t.transport.routes.assignHeading}</h3>
      <Finder<StudentSummary>
        id="pupil"
        label={t.transport.routes.findPupil}
        search={(q) => source.pupils(q)}
        chosen={pupil}
        onChoose={setPupil}
        describe={(p) => ({ name: p.fullName, detail: [p.admissionNo, p.className].filter(Boolean).join(' · ') })}
        none={t.transport.routes.noPupil}
        onError={(e) => setSearchError(writeFailure(t, e))}
      />
      <ErrorLine id="search-error" message={searchError} />
      <Field id="assign-stop" label={t.transport.routes.stopChoice}>
        <Select
          id="assign-stop"
          label={t.transport.routes.stopChoice}
          value={stopId}
          onChange={setStopId}
          options={stops.map((s) => ({ value: s.id, label: `${s.seq}. ${s.name}` }))}
        />
      </Field>
      {isFull(route) ? (
        <p className="m-0 text-meta text-destructive" data-part="full-note">
          {t.transport.routes.full}: {t.transport.routes.riders(route.riders, route.vehicle?.capacity ?? null)}
        </p>
      ) : null}
      {error ? <Refusal error={error} part="assign-error" /> : null}
      <div>
        <Button type="submit" size="sm" disabled={busy || !pupil || !stopId} data-action="assign">
          {busy ? t.transport.saving : t.transport.routes.assign}
        </Button>
      </div>
    </form>
  );
}

// ============================================================== vehicles

function VehiclesTab({
  source,
  vehicles,
  can,
  onChanged,
}: {
  source: TransportSource;
  vehicles: VehicleView[];
  can: boolean;
  onChanged: (message: string) => void;
}) {
  const t = useStrings();
  const [adding, setAdding] = useState(false);
  const attention = needingAttention(vehicles);
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      {attention > 0 ? (
        <p
          role="status"
          className="m-0 rounded-inner border border-destructive bg-[var(--cos-pill-high-risk-bg)] px-3 py-2 text-body text-destructive"
          data-part="attention"
        >
          {t.transport.vehicles.attention(attention)}
        </p>
      ) : null}
      {vehicles.length === 0 ? (
        <Card pad="default" data-part="no-vehicles">
          <CardTitle>{t.transport.vehicles.empty}</CardTitle>
          <CardDescription>{t.transport.vehicles.emptyLead}</CardDescription>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {vehicles.map((v, index) => (
            <motion.div
              key={v.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: Math.min(index, 6) * 0.03, ease }}
            >
              <VehicleCard vehicle={v} />
            </motion.div>
          ))}
        </div>
      )}
      {can ? (
        <Card pad="default" className="flex flex-col gap-3" data-panel="new-vehicle">
          <Button size="sm" variant="secondary" data-action="vehicle-open" onClick={() => setAdding(true)}>
            {t.transport.vehicles.add}
          </Button>
          <FormDialog
            open={adding}
            onClose={() => setAdding(false)}
            name="vehicle"
            width={640}
            title={t.transport.vehicles.add}
            description={t.formDialogs.transportVehicle}
          >
            <VehicleForm
              source={source}
              onDone={(reg) => {
                setAdding(false);
                onChanged(t.transport.vehicles.added(reg));
              }}
              onCancel={() => setAdding(false)}
            />
          </FormDialog>
        </Card>
      ) : null}
    </div>
  );
}

function VehicleCard({ vehicle }: { vehicle: VehicleView }) {
  const t = useStrings();
  const worst = worstPaper(vehicle);
  return (
    <Card
      pad="default"
      className={`flex flex-col gap-2 ${worst === 'expired' ? 'border-destructive' : worst === 'due_soon' ? 'border-[var(--cos-pill-pending-ink)]' : ''}`}
      data-vehicle={vehicle.id}
      data-state={worst}
    >
      <div className="flex items-center justify-between gap-2">
        <CardTitle>{vehicle.registrationNo}</CardTitle>
        <span className="text-meta text-muted-foreground">
          {t.transport.vehicles.kinds[vehicle.kind]} · {t.transport.vehicles.seats(vehicle.capacity)}
        </span>
      </div>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {papersInOrder(vehicle.papers).map((p) => {
          const days = daysUntil(p.expiresOn);
          return (
            <li
              key={p.paper}
              className="flex flex-wrap items-center justify-between gap-2 text-body"
              data-paper={p.paper}
              data-state={p.state}
            >
              <span>{t.transport.vehicles.papers[p.paper]}</span>
              <span className="flex items-center gap-2">
                <span className="text-meta text-muted-foreground">
                  {p.expiresOn}
                  {days !== null && p.state !== 'ok' ? ` · ${days < 0 ? t.transport.vehicles.daysOver(-days) : t.transport.vehicles.daysLeft(days)}` : ''}
                </span>
                <Badge tone={TONE[p.state]}>
                  {p.state === 'expired' ? t.transport.vehicles.expired : p.state === 'due_soon' ? t.transport.vehicles.dueSoon : t.transport.vehicles.ok}
                </Badge>
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function VehicleForm({ source, onDone, onCancel }: { source: TransportSource; onDone: (reg: string) => void; onCancel: () => void }) {
  const t = useStrings();
  const { branches, branch } = useTenant();
  const mounted = useMounted();
  const [branchId, setBranchId] = useState(branch?.id ?? branches[0]?.id ?? '');
  const [reg, setReg] = useState('');
  const [kind, setKind] = useState<VehicleKind>('bus');
  const [capacity, setCapacity] = useState('40');
  const [fitness, setFitness] = useState('');
  const [permit, setPermit] = useState('');
  const [insurance, setInsurance] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seats = Number(capacity);
  const ready = reg.trim().length >= 4 && Number.isInteger(seats) && seats >= 1 && seats <= 120 && fitness && permit && insurance;

  const submit = () => {
    if (busy || !ready) return;
    setBusy(true);
    setError(null);
    source
      .addVehicle({
        branchId,
        registrationNo: reg.trim(),
        kind,
        capacity: seats,
        fitnessExpiresOn: fitness,
        permitExpiresOn: permit,
        insuranceExpiresOn: insurance,
      })
      .then((v) => onDone(v.registrationNo))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return (
    <form
      className="flex flex-col gap-3"
      data-form="vehicle"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Field id="veh-reg" label={t.transport.vehicles.registration}>
          <Input id="veh-reg" value={reg} maxLength={30} autoComplete="off" onChange={(e) => setReg(e.target.value)} />
        </Field>
        <CampusSelect id="veh-campus" value={branchId} onChange={setBranchId} />
        <Field id="veh-kind" label={t.transport.vehicles.kind}>
          <Select
            id="veh-kind"
            label={t.transport.vehicles.kind}
            value={kind}
            onChange={(v) => setKind(v as VehicleKind)}
            options={(['bus', 'van', 'car'] as const).map((k) => ({ value: k, label: t.transport.vehicles.kinds[k] }))}
          />
        </Field>
        <Field id="veh-capacity" label={t.transport.vehicles.capacity}>
          <Input id="veh-capacity" inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
        </Field>
        <Field id="veh-fitness" label={t.transport.vehicles.papers.fitness}>
          <DateInput id="veh-fitness" value={fitness} onChange={(v) => setFitness(v)} />
        </Field>
        <Field id="veh-permit" label={t.transport.vehicles.papers.permit}>
          <DateInput id="veh-permit" value={permit} onChange={(v) => setPermit(v)} />
        </Field>
        <Field id="veh-insurance" label={t.transport.vehicles.papers.insurance}>
          <DateInput id="veh-insurance" value={insurance} onChange={(v) => setInsurance(v)} />
        </Field>
      </div>
      <ErrorLine id="vehicle-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !ready} data-action="vehicle-save">
          {busy ? t.transport.saving : t.transport.vehicles.add}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-action="vehicle-cancel">
          {t.transport.cancel}
        </Button>
      </div>
    </form>
  );
}

// ================================================================== crew

function CrewTab({
  source,
  routes,
  addedCrew,
  can,
  onAdded,
}: {
  source: TransportSource;
  routes: RouteView[];
  addedCrew: CrewView[];
  can: boolean;
  onAdded: (crew: CrewView) => void;
}) {
  const t = useStrings();
  const [adding, setAdding] = useState(false);
  const rows: { id: string; name: string; duty: CrewDuty; routes: string[]; licence: string | null }[] = [];
  const upsert = (id: string, name: string, duty: CrewDuty, code: string | null, licence: string | null) => {
    const row = rows.find((r) => r.id === id);
    if (row) {
      if (code && !row.routes.includes(code)) row.routes.push(code);
      return;
    }
    rows.push({ id, name, duty, routes: code ? [code] : [], licence });
  };
  for (const c of addedCrew) upsert(c.id, c.name, c.duty, null, c.licenceExpiresOn);
  for (const r of routes) {
    if (r.driver) upsert(r.driver.id, r.driver.name, 'driver', r.code, null);
    if (r.attendant) upsert(r.attendant.id, r.attendant.name, 'attendant', r.code, null);
  }
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      <p className="m-0 text-body text-muted-foreground">{t.transport.crew.lead}</p>
      {rows.length === 0 ? (
        <Card pad="default" data-part="no-crew">
          <CardDescription>{t.transport.crew.none}</CardDescription>
        </Card>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" data-part="crew-list">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-inner border border-border px-3 py-2" data-crew={r.id}>
              <span className="text-body font-semibold">{r.name}</span>
              <span className="text-meta text-muted-foreground">
                {t.transport.crew.duties[r.duty]}
                {r.routes.length ? ` · ${r.routes.map((c) => t.transport.crew.onRoute(c)).join(', ')}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {can ? (
        <Card pad="default" className="flex flex-col gap-3" data-panel="new-crew">
          <Button size="sm" variant="secondary" data-action="crew-open" onClick={() => setAdding(true)}>
            {t.transport.crew.add}
          </Button>
          <FormDialog
            open={adding}
            onClose={() => setAdding(false)}
            name="crew"
            width={640}
            title={t.transport.crew.add}
            description={t.formDialogs.transportCrew}
          >
            <CrewForm
              source={source}
              onDone={(crew) => {
                setAdding(false);
                onAdded(crew);
              }}
              onCancel={() => setAdding(false)}
            />
          </FormDialog>
        </Card>
      ) : null}
    </div>
  );
}

function CrewForm({ source, onDone, onCancel }: { source: TransportSource; onDone: (crew: CrewView) => void; onCancel: () => void }) {
  const t = useStrings();
  const mounted = useMounted();
  const [staff, setStaff] = useState<StaffMember | null>(null);
  const [duty, setDuty] = useState<CrewDuty>('driver');
  const [licenceNo, setLicenceNo] = useState('');
  const [licenceExpiresOn, setLicenceExpiresOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = staff !== null && (duty === 'attendant' || (licenceNo.trim().length >= 4 && licenceExpiresOn));

  const submit = () => {
    if (!staff || busy || !ready) return;
    setBusy(true);
    setError(null);
    source
      .addCrew({
        staffId: staff.id,
        duty,
        ...(duty === 'driver' ? { licenceNo: licenceNo.trim(), licenceExpiresOn } : {}),
      })
      .then(onDone)
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return (
    <form
      className="flex flex-col gap-3"
      data-form="crew"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Finder<StaffMember>
        id="staff"
        label={t.transport.crew.findStaff}
        search={(q) => source.staff(q)}
        chosen={staff}
        onChoose={setStaff}
        describe={(s) => ({ name: s.fullName, detail: [s.employeeNo, s.designation].filter(Boolean).join(' · ') })}
        none={t.transport.crew.noStaff}
        onError={(e) => setError(writeFailure(t, e))}
      />
      <Field id="crew-duty" label={t.transport.crew.duty}>
        <Select
          id="crew-duty"
          label={t.transport.crew.duty}
          value={duty}
          onChange={(v) => setDuty(v as CrewDuty)}
          options={(['driver', 'attendant'] as const).map((d) => ({ value: d, label: t.transport.crew.duties[d] }))}
        />
      </Field>
      {duty === 'driver' ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Field id="crew-licence" label={t.transport.crew.licenceNo}>
            <Input id="crew-licence" value={licenceNo} maxLength={30} autoComplete="off" onChange={(e) => setLicenceNo(e.target.value)} />
          </Field>
          <Field id="crew-licence-expiry" label={t.transport.crew.licenceExpiresOn}>
            <DateInput id="crew-licence-expiry" value={licenceExpiresOn} onChange={(v) => setLicenceExpiresOn(v)} />
          </Field>
        </div>
      ) : null}
      <ErrorLine id="crew-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !ready} data-action="crew-save">
          {busy ? t.transport.saving : t.transport.crew.add}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-action="crew-cancel">
          {t.transport.cancel}
        </Button>
      </div>
    </form>
  );
}

// ============================================================== manifest

function ManifestTab({
  source,
  routes,
  can,
  initial,
  onChanged,
}: {
  source: TransportSource;
  routes: RouteView[];
  can: boolean;
  initial: string | null;
  onChanged: (message: string) => void;
}) {
  const t = useStrings();
  const [routeId, setRouteId] = useState<string | null>(initial);
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      <Field id="manifest-route" label={t.transport.manifest.pick}>
        <Select
          id="manifest-route"
          label={t.transport.manifest.pick}
          value={routeId ?? ''}
          onChange={(v) => setRouteId(v || null)}
          placeholder="—"
          clearable
          options={routes.map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` }))}
        />
      </Field>
      {routeId ? (
        <ManifestPanel key={routeId} source={source} routeId={routeId} can={can} onChanged={onChanged} />
      ) : (
        <Card pad="default" data-part="manifest-empty">
          <CardTitle>{t.transport.manifest.empty}</CardTitle>
          <CardDescription>{t.transport.manifest.emptyLead}</CardDescription>
        </Card>
      )}
    </div>
  );
}

function ManifestPanel({
  source,
  routeId,
  can,
  onChanged,
}: {
  source: TransportSource;
  routeId: string;
  can: boolean;
  onChanged: (message: string) => void;
}) {
  const t = useStrings();
  const { user } = useTenant();
  const mounted = useMounted();
  const section = useSection<Manifest>(() => source.manifest(routeId));
  const offline = useOnline(() => {
    if (section.failure !== null) section.reload();
  });
  const [error, setError] = useState<string | null>(null);
  const manifest = section.data;

  const status: ScreenStatus =
    section.failure !== null
      ? section.failure === 403
        ? { kind: 'noPermission', module: t.transport.module, roles: [...user.roles], onRefused: () => undefined }
        : {
            kind: 'error',
            what: offline || section.failure === 0 ? t.transport.offline : t.transport.failed,
            wrote: 'nothing',
            traceId: `web_${Date.now().toString(36)}`,
            onRetry: section.reload,
          }
      : manifest === null
        ? { kind: 'loading' }
        : { kind: 'ready' };

  const remove = (studentId: string, name: string) => {
    setError(null);
    source
      .unassign(studentId)
      .then(() => {
        section.refresh();
        onChanged(t.transport.manifest.removed(name));
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      });
  };

  return (
    <Screen
      status={status}
      skeleton={<CardSkeleton rows={3} />}
      {...(offline && manifest && section.loadedAt ? { offline: { since: section.loadedAt } } : {})}
    >
      {manifest ? (
        <div className="flex flex-col gap-3" data-panel="manifest">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="m-0 text-body font-semibold">
              {manifest.code} · {manifest.name}
            </h2>
            <span className="text-meta text-muted-foreground" data-part="service-date">
              {t.transport.manifest.today(manifest.serviceDate)} · {t.transport.manifest.pupils(manifestCount(manifest.stops))}
            </span>
          </div>
          <ErrorLine id="manifest-error" message={error} />
          {inOrder(manifest.stops).map((stop) => (
            <Card key={stop.id} pad="default" className="flex flex-col gap-2" data-manifest-stop={stop.id} data-seq={stop.seq}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>
                  {stop.seq}. {stop.name}
                </CardTitle>
                <span className="text-meta text-muted-foreground">
                  {stop.pickupAt ?? ''}
                  {stop.dropAt ? ` · ${stop.dropAt}` : ''}
                </span>
              </div>
              {stop.pupils.length === 0 ? (
                <p className="m-0 text-body text-muted-foreground">{t.transport.manifest.noPupils}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {stop.pupils.map((p) => {
                    const outside = manifest.events.some(
                      (ev) => ev.studentId === p.studentId && ev.stopId === stop.id && ev.insideGeofence === false,
                    );
                    return (
                      <li key={p.studentId} className="flex flex-wrap items-center justify-between gap-2 text-body" data-pupil={p.studentId}>
                        <span>
                          {p.name}
                          {p.label ? <span className="text-meta text-muted-foreground"> · {p.label}</span> : null}
                        </span>
                        <span className="flex items-center gap-2">
                          {outside ? (
                            <Badge tone="pending" data-part="outside">
                              {t.transport.manifest.outside}
                            </Badge>
                          ) : null}
                          <Badge tone={p.lastToday === 'none' ? 'skipped' : p.lastToday === 'board' ? 'selected' : 'paid'}>
                            {t.transport.manifest.state[p.lastToday]}
                          </Badge>
                          {p.notRiding !== 'none' ? (
                            <Badge tone="pending" data-part="not-riding">
                              {t.transport.manifest.notRiding[p.notRiding]}
                            </Badge>
                          ) : null}
                          {can ? (
                            <Button size="sm" variant="ghost" data-action="unassign" onClick={() => remove(p.studentId, p.name)}>
                              {t.transport.manifest.remove}
                            </Button>
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          ))}
        </div>
      ) : null}
    </Screen>
  );
}
