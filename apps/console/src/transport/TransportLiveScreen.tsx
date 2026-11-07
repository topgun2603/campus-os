import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { GoLink, useGo } from '../lib/go.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { coverOf, project, secondsSince, signals, SPEED_LIMIT_KMH, stopsInOrder, stopStates } from './live.js';
import type { Signal, StopState } from './live.js';
import type { LiveRoute, LiveSource, WatchState } from './live.source.js';
import { TransportError } from './transport.source.js';
import type { RouteView, StopView } from './transport.source.js';

/**
 * /transport/live: where every bus is now, against its own stops (S4-WEB-02).
 * The console's half of S4-TRA-02.
 *
 * One module, `transport`, read only: a campus grant sees its campus's routes,
 * a crew member the route they crew; the API judges both. The map is drawn
 * from the route's stops and the bus's last fix - no street tiles, so no map
 * vendor learns where children wait (see live.ts).
 *
 * Location exists only while a trip runs. Between trips the route says so and
 * shows no bus at all, not the last place it was.
 */
const MODULE = 'transport';
const MAP_W = 800;
const MAP_H = 480;
const MAP_PAD = 56;
const TICK_MS = 5_000;
const ease = [0.22, 1, 0.36, 1] as const;

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** Which of the five states the screen is in. Offline is the banner above, not a state. */
export function liveStatus({
  t,
  routes,
  failure,
  offline,
  roles,
  onRetry,
  onOpenRoutes,
}: {
  t: Strings;
  routes: readonly RouteView[] | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
  onOpenRoutes: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) return { kind: 'noPermission', module: t.transportLive.module, roles: [...roles], onRefused: () => undefined };
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.transportLive.offline : t.transportLive.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (routes === null) return { kind: 'loading' };
  if (!routes.length) {
    return { kind: 'empty', what: t.transportLive.emptyRoutes, action: t.transportLive.openRoutes, onAction: onOpenRoutes, note: t.transportLive.emptyRoutesLead };
  }
  return { kind: 'ready' };
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

// ================================================================ screen

export function TransportLiveScreen({ source }: { source: LiveSource }) {
  const t = useStrings();
  const modules = useModules();
  const { user } = useTenant();
  const level = modules ? (modules.modules.find((m) => m.key === MODULE)?.level ?? null) : undefined;
  // Decided before anything is read: a person without the cell never asks where a bus is.
  if (modules && level === null) {
    return (
      <div className="transport-look flex flex-col gap-[var(--cos-space-loose)]" data-screen="transport-live">
        <Band routes={[]} selected={null} onSelect={() => undefined} watch={null} />
        <Screen
          status={{ kind: 'noPermission', module: t.transportLive.module, roles: [...user.roles], onRefused: () => undefined }}
          skeleton={null}
        >
          {null}
        </Screen>
      </div>
    );
  }
  return <LiveBody source={source} />;
}

function LiveBody({ source }: { source: LiveSource }) {
  const t = useStrings();
  const { user } = useTenant();
  const go = useGo();

  const [routes, setRoutes] = useState<RouteView[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [routeId, setRouteId] = useState<string | null>(null);
  const [live, setLive] = useState<LiveRoute | null>(null);
  const [heardAt, setHeardAt] = useState<Date | null>(null);
  const [watch, setWatch] = useState<WatchState | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let current = true;
    setRoutes(null);
    setFailure(null);
    source.routes().then(
      (items) => {
        if (current) setRoutes(items.filter((r) => r.status === 'active'));
      },
      (error: unknown) => {
        if (current) setFailure(error instanceof TransportError ? error.status : 0);
      },
    );
    return () => {
      current = false;
    };
  }, [source, attempt]);

  const route = routes ? (routes.find((r) => r.id === routeId) ?? routes[0] ?? null) : null;

  // One stream per route on screen; a new route closes the old one first.
  useEffect(() => {
    if (!route) return undefined;
    setLive(null);
    setWatch(null);
    return source.watch(
      route.id,
      (next) => {
        setLive(next);
        setHeardAt(new Date());
      },
      setWatch,
    );
  }, [source, route?.id]);

  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), TICK_MS);
    const down = () => setOffline(true);
    const up = () => setOffline(false);
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      clearInterval(tick);
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, []);

  const status = liveStatus({
    t,
    routes,
    failure,
    offline,
    roles: user.roles,
    onRetry: () => setAttempt((n) => n + 1),
    onOpenRoutes: () => go('/transport'),
  });
  const coverIndex = route && routes ? coverOf(routes.indexOf(route)) : 0;

  return (
    <div className="transport-look flex flex-col gap-[var(--cos-space-loose)]" data-screen="transport-live">
      <Band routes={routes ?? []} selected={route?.id ?? null} onSelect={setRouteId} watch={route ? watch : null} />
      <Screen
        status={status}
        {...(offline && heardAt ? { offline: { since: heardAt } } : {})}
        skeleton={<LiveSkeleton />}
      >
        {route ? (
          <div className="grid gap-[var(--cos-space-loose)] lg:grid-cols-[minmax(0,1fr)_340px]" data-part="live">
            <div className="flex min-w-0 flex-col gap-[var(--cos-space-loose)]">
              <MapCard route={route} live={live} watch={watch} now={now} />
              <CrewRow route={route} cover={coverIndex} />
            </div>
            <aside className="flex min-w-0 flex-col gap-[var(--cos-space-loose)]">
              <Signals route={route} live={live} now={now} />
              <Timeline route={route} live={live} />
            </aside>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

// ================================================================== band

function Band({
  routes,
  selected,
  onSelect,
  watch,
}: {
  routes: readonly RouteView[];
  selected: string | null;
  onSelect: (id: string) => void;
  watch: WatchState | null;
}) {
  const t = useStrings();
  return (
    <section
      className="relative isolate overflow-hidden rounded-[var(--tr-radius)] bg-gradient-to-br from-[var(--tr-hero-from)] to-[var(--tr-hero-to)] px-6 pb-6 pt-5 text-[var(--tr-on-hero)] shadow-[var(--tr-shadow)]"
      data-part="band"
    >
      <div aria-hidden="true" className="transport-dots pointer-events-none absolute inset-0 -z-10" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-32 -z-10 size-[26rem] rounded-full bg-[var(--tr-cta)] opacity-15 blur-3xl" />
      <div className="flex flex-wrap items-center gap-3">
        <GoLink
          to="/transport"
          className="inline-flex h-9 items-center gap-1.5 rounded-[var(--tr-radius-button)] bg-white/15 px-3.5 text-meta font-bold text-[var(--tr-on-hero)] no-underline hover:bg-white/25"
          data-part="back"
        >
          <span aria-hidden="true">←</span> {t.transportLive.back}
        </GoLink>
        {watch ? <WatchPill watch={watch} /> : null}
      </div>
      <h1 className="m-0 mt-4 text-[34px] font-extrabold leading-tight tracking-tight">{t.transportLive.title}</h1>
      <p className="m-0 mt-1 max-w-[60ch] text-body text-white/85">{t.transportLive.lead}</p>
      {routes.length ? (
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label={t.transportLive.routes} data-part="route-chips">
          {routes.map((r, i) => {
            const on = r.id === selected;
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={on}
                onClick={() => onSelect(r.id)}
                className={`inline-flex min-h-11 items-center gap-2.5 rounded-[var(--tr-radius-button)] py-1.5 pl-1.5 pr-4 text-body font-bold transition-colors ${
                  on ? 'bg-white text-[var(--tr-ink)]' : 'bg-white/12 text-[var(--tr-on-hero)] hover:bg-white/20'
                }`}
                data-route={r.code}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex size-8 items-center justify-center rounded-full text-meta font-extrabold text-white"
                  style={{ backgroundImage: `var(--tr-cover${coverOf(i)})` }}
                >
                  {r.code.replace(/^R-?/i, '')}
                </span>
                {r.name}
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function WatchPill({ watch }: { watch: WatchState }) {
  const t = useStrings();
  const label = watch === 'live' ? t.transportLive.live : watch === 'reconnecting' ? t.transportLive.reconnecting : t.transportLive.refused;
  return (
    <span
      className="inline-flex items-center gap-2 rounded-[var(--tr-radius-button)] bg-black/20 px-3 py-1.5 text-meta font-bold"
      role="status"
      data-part="watch"
      data-watch={watch}
    >
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${watch === 'live' ? 'bg-[var(--cos-color-semantic-live)]' : 'bg-[var(--tr-cta)]'}`}
      />
      {label}
    </span>
  );
}

// =================================================================== map

/** A box's width in CSS pixels, so the map draws at real size and its labels stay readable on a phone. */
function useWidth(): [(el: HTMLDivElement | null) => void, number] {
  const [width, setWidth] = useState(0);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const seen = new ResizeObserver((entries) => setWidth(Math.round(entries[0]?.contentRect.width ?? 0)));
    seen.observe(el);
    return () => seen.disconnect();
  }, [el]);
  return [setEl, width];
}

function MapCard({ route, live, watch, now }: { route: RouteView; live: LiveRoute | null; watch: WatchState | null; now: Date }) {
  const t = useStrings();
  const [box, measured] = useWidth();
  const width = measured || MAP_W;
  const height = width < 560 ? Math.round(width * 1.05) : MAP_H;
  const pad = width < 560 ? 40 : MAP_PAD;
  const stops = useMemo(() => stopsInOrder(route.stops), [route.stops]);
  const bus = live?.trip && live.position ? { lat: live.position.lat, lng: live.position.lng } : null;
  const view = useMemo(
    () => project([...stops, ...(bus ? [bus] : [])], width, height, pad),
    [stops, bus?.lat, bus?.lng, width, height, pad],
  );
  const states = useMemo(() => stopStates(stops, bus), [stops, bus?.lat, bus?.lng]);
  const points = stops.map((s) => view.at(s));
  const busAt = bus ? view.at(bus) : null;
  const lastPassed = states.reduce((n, s, i) => (s === 'passed' ? i : n), -1);

  return (
    <section className="flex flex-col gap-2.5 rounded-[var(--tr-radius)] bg-card p-2.5 shadow-[var(--tr-shadow)]" data-part="map">
      <TripStrip route={route} live={live} watch={watch} now={now} />
      <div ref={box} className="relative overflow-hidden rounded-[calc(var(--tr-radius)-8px)] bg-[var(--tr-tint)]">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          className="block h-auto w-full"
          role="img"
          aria-label={t.transportLive.mapLabel(route.code)}
        >
          <defs>
            <pattern id="tr-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M40 0H0V40" fill="none" stroke="currentColor" strokeOpacity="0.07" />
            </pattern>
          </defs>
          <rect width={width} height={height} fill="url(#tr-grid)" className="text-[var(--tr-tint-ink)]" />
          {stops.map((s, i) => (
            <circle
              key={`fence-${s.id}`}
              cx={points[i]?.x}
              cy={points[i]?.y}
              r={Math.max(10, view.metres(s.radiusM))}
              fill="var(--tr-base)"
              fillOpacity="0.08"
            />
          ))}
          {points.length > 1 ? (
            <polyline
              points={points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke="var(--tr-base)"
              strokeOpacity="0.35"
              strokeWidth="5"
              strokeDasharray="2 12"
              strokeLinecap="round"
            />
          ) : null}
          {busAt && lastPassed >= 0 ? (
            <polyline
              points={[...points.slice(0, lastPassed + 1), ...(busAt ? [busAt] : [])].map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke="var(--tr-base)"
              strokeWidth="6"
              strokeLinecap="round"
              strokeLinejoin="round"
              data-part="travelled"
            />
          ) : null}
          {stops.map((s, i) => (
            <StopMark
              key={s.id}
              x={points[i]?.x ?? 0}
              y={points[i]?.y ?? 0}
              name={s.name}
              state={states[i] ?? 'ahead'}
              side={(points[i]?.x ?? 0) < width * 0.55 ? 'right' : 'left'}
            />
          ))}
          {busAt ? <BusMark x={busAt.x} y={busAt.y} stale={!!live?.position?.stale} /> : null}
        </svg>

        <MapOverlay watch={watch} />
      </div>
    </section>
  );
}

/** A stop, named beside it on the side away from the nearer edge, so no name runs off the map. */
function StopMark({ x, y, name, state, side }: { x: number; y: number; name: string; state: StopState; side: 'left' | 'right' }) {
  const fill = state === 'passed' ? 'var(--tr-base)' : 'var(--cos-color-surface-card)';
  const ring = state === 'next' || state === 'here' ? 'var(--tr-cta)' : 'var(--tr-base)';
  return (
    <g data-stop-state={state}>
      <circle cx={x} cy={y} r={state === 'next' || state === 'here' ? 10 : 8} fill={fill} stroke={ring} strokeWidth="4" />
      <text
        x={side === 'right' ? x + 16 : x - 16}
        y={y + 4.5}
        textAnchor={side === 'right' ? 'start' : 'end'}
        className="fill-[var(--cos-color-text-primary)] text-[13px] font-bold"
        paintOrder="stroke"
        stroke="var(--tr-tint)"
        strokeWidth="5"
      >
        {name}
      </text>
    </g>
  );
}

function BusMark({ x, y, stale }: { x: number; y: number; stale: boolean }) {
  const colour = stale ? 'var(--cos-color-text-faint)' : 'var(--tr-cta)';
  return (
    <motion.g initial={false} animate={{ x, y }} transition={{ duration: 1.2, ease }} data-part="bus" data-stale={stale}>
      {!stale ? (
        <motion.circle
          r={18}
          fill={colour}
          initial={{ opacity: 0.35, scale: 1 }}
          animate={{ opacity: 0, scale: 2.1 }}
          transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
        />
      ) : null}
      <circle r={17} fill={colour} stroke="var(--cos-color-surface-card)" strokeWidth="4" />
      <g transform="translate(-8 -8)" stroke="var(--tr-on-cta)" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect x="1.5" y="1" width="13" height="11" rx="2.5" />
        <path d="M1.5 7h13" />
        <circle cx="4.5" cy="14" r="1.2" />
        <circle cx="11.5" cy="14" r="1.2" />
      </g>
    </motion.g>
  );
}

/** Over the map only when the route's live view is refused; between trips the strip above says so and the stops stay in view. */
function MapOverlay({ watch }: { watch: WatchState | null }) {
  const t = useStrings();
  if (watch === 'refused') {
    return (
      <div className="absolute inset-0 flex items-center justify-center p-6" data-part="refused">
        <p className="m-0 max-w-sm rounded-[var(--tr-radius-cover)] bg-card px-5 py-4 text-center text-body font-semibold shadow-[var(--tr-shadow)]">
          {t.transportLive.refused}
        </p>
      </div>
    );
  }
  return null;
}

/** Above the map: the route and its bus, and - while a trip runs - which way, since when, how fast, how fresh. */
function TripStrip({ route, live, watch, now }: { route: RouteView; live: LiveRoute | null; watch: WatchState | null; now: Date }) {
  const t = useStrings();
  const position = live?.trip ? live.position : null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-2.5 pt-1.5" data-part={live?.trip ? 'trip' : 'route'}>
      <span className="text-card-title font-extrabold">
        {route.code} · {route.vehicle?.registrationNo ?? route.name}
      </span>
      {live?.trip ? (
        <>
          <span className="rounded-[var(--tr-radius-button)] bg-[var(--tr-tint)] px-2.5 py-0.5 text-meta font-bold text-[var(--tr-tint-ink)]">
            {live.trip.direction === 'to_school' ? t.transportLive.toSchool : t.transportLive.fromSchool}
          </span>
          <span className="text-meta text-muted-foreground">{t.transportLive.startedAt(time(live.trip.startedAt))}</span>
          <span className="ml-auto text-meta font-semibold text-muted-foreground" data-part={position ? 'fix' : 'no-fix'}>
            {position
              ? `${position.speedKmh !== null ? `${t.transportLive.speed(Math.round(position.speedKmh))} · ` : ''}${t.transportLive.updated(secondsSince(position.recordedAt, now))}`
              : t.transportLive.noFixYet}
          </span>
        </>
      ) : live ? (
        <span className="flex basis-full items-start gap-2.5 rounded-[16px] bg-[var(--tr-highlight)] px-3 py-2 text-[var(--tr-highlight-ink)] sm:ml-auto sm:basis-auto" data-part="not-running">
          <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-[var(--tr-cta)]" />
          <span className="flex flex-col">
            <span className="text-body font-extrabold">{t.transportLive.notRunning}</span>
            <span className="text-meta">{t.transportLive.notRunningLead}</span>
          </span>
        </span>
      ) : watch !== 'refused' ? (
        <span className="ml-auto flex items-center gap-2 text-meta text-muted-foreground" data-part="connecting">
          <Skeleton width={90} height={10} />
          {t.transportLive.connecting}
        </span>
      ) : null}
    </div>
  );
}

// ================================================================== crew

function CrewRow({ route, cover }: { route: RouteView; cover: number }) {
  const t = useStrings();
  const capacity = route.vehicle?.capacity ?? null;
  const share = capacity ? Math.min(100, Math.round((route.riders / capacity) * 100)) : 0;
  const person = (label: string, name: string | null | undefined, gradient: number) => (
    <div className="flex items-center gap-3 rounded-[var(--tr-radius)] bg-card p-4 shadow-[var(--tr-shadow)]" data-part="crew">
      <span
        aria-hidden="true"
        className="inline-flex size-12 shrink-0 items-center justify-center rounded-full text-body font-extrabold text-white"
        style={{ backgroundImage: `var(--tr-cover${gradient})` }}
      >
        {name ? initials(name) : '–'}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-meta text-muted-foreground">{label}</span>
        <span className={`truncate text-row-title font-extrabold ${name ? '' : 'text-muted-foreground'}`}>{name ?? t.transportLive.unassigned}</span>
      </span>
    </div>
  );
  return (
    <div className="grid gap-[var(--cos-space-base)] sm:grid-cols-3">
      {person(t.transportLive.driver, route.driver?.name, cover)}
      {person(t.transportLive.attendant, route.attendant?.name, (cover + 4) % 6)}
      <div className="flex flex-col justify-center gap-2 rounded-[var(--tr-radius)] bg-card p-4 shadow-[var(--tr-shadow)]" data-part="seats">
        <span className="text-meta text-muted-foreground">{t.transportLive.seats}</span>
        <span className="text-row-title font-extrabold">{t.transportLive.riders(route.riders, capacity)}</span>
        {capacity ? (
          <div className="h-2 overflow-hidden rounded-full bg-[var(--tr-tint)]">
            <div className="h-full rounded-full bg-[var(--tr-cta)]" style={{ width: `${share}%` }} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

// =============================================================== signals

function Signals({ route, live, now }: { route: RouteView; live: LiveRoute | null; now: Date }) {
  const t = useStrings();
  const list = live ? signals(live, route.stops, now) : [];
  const said = (s: Signal) => {
    switch (s.kind) {
      case 'stale':
        return { title: t.transportLive.stale(Math.max(1, Math.round(s.seconds / 60))), lead: t.transportLive.staleLead, tone: 'amber' };
      case 'overspeed':
        return { title: t.transportLive.overspeed(s.kmh), lead: t.transportLive.overspeedLead(SPEED_LIMIT_KMH), tone: 'red' };
      case 'lateStart':
        return { title: t.transportLive.lateStart(s.minutes), lead: t.transportLive.lateStartLead, tone: 'amber' };
    }
  };
  return (
    <section
      className="flex flex-col gap-3 rounded-[var(--tr-radius)] bg-[var(--tr-ink)] p-5 text-white shadow-[var(--tr-shadow)]"
      data-part="signals"
    >
      <div className="flex items-center gap-2">
        <h2 className="m-0 text-card-title font-extrabold">{t.transportLive.signalsTitle}</h2>
        {list.length ? (
          <span className="ml-auto rounded-[var(--tr-radius-button)] bg-[var(--cos-color-semantic-danger)] px-2.5 py-0.5 text-meta font-bold">
            {list.length}
          </span>
        ) : null}
      </div>
      {list.length ? (
        list.map((s) => {
          const { title, lead, tone } = said(s);
          return (
            <div key={s.kind} className="flex flex-col gap-1 rounded-[18px] bg-white/[0.08] p-3.5" data-signal={s.kind}>
              <span className="flex items-center gap-2 text-body font-extrabold">
                <span aria-hidden="true" className={`size-2 rounded-full ${tone === 'red' ? 'bg-[#FF8A80]' : 'bg-[#FFB45C]'}`} />
                {title}
              </span>
              <span className="text-meta text-white/80">{lead}</span>
            </div>
          );
        })
      ) : (
        <p className="m-0 rounded-[18px] bg-white/[0.08] p-3.5 text-body text-white/85" data-part="all-clear">
          {t.transportLive.allClear}
        </p>
      )}
      <p className="m-0 text-meta text-white/60">{t.transportLive.laterSignals}</p>
    </section>
  );
}

// ============================================================== timeline

function Timeline({ route, live }: { route: RouteView; live: LiveRoute | null }) {
  const t = useStrings();
  const stops = stopsInOrder(route.stops);
  const bus = live?.trip && live.position ? { lat: live.position.lat, lng: live.position.lng } : null;
  const states = stopStates(stops, bus);
  const label: Record<StopState, string | null> = { passed: t.transportLive.passed, here: t.transportLive.here, next: t.transportLive.next, ahead: null };
  return (
    <section className="flex flex-col gap-3 rounded-[var(--tr-radius)] bg-card p-5 shadow-[var(--tr-shadow)]" data-part="timeline">
      <h2 className="m-0 text-card-title font-extrabold">{t.transportLive.stopsTitle}</h2>
      <ol className="m-0 flex list-none flex-col p-0">
        {stops.map((s: StopView, i) => {
          const state = states[i] ?? 'ahead';
          const current = state === 'next' || state === 'here';
          return (
            <li key={s.id} className="flex gap-3" data-stop-state={state}>
              <span aria-hidden="true" className="flex w-5 flex-col items-center">
                <span
                  className={`mt-1 shrink-0 rounded-full ${current ? 'size-5 border-4 border-[var(--tr-highlight)] bg-[var(--tr-cta)]' : state === 'passed' ? 'size-3.5 bg-[var(--tr-base)]' : 'size-3.5 border-[3px] border-[var(--cos-color-border-strong)] bg-card'}`}
                />
                {i < stops.length - 1 ? (
                  <span className={`w-[3px] flex-1 ${state === 'passed' ? 'bg-[var(--tr-base)]' : 'bg-[var(--cos-color-border-strong)]'}`} />
                ) : null}
              </span>
              <span
                className={`mb-3 flex min-w-0 flex-1 flex-col ${current ? 'rounded-[16px] bg-[var(--tr-highlight)] px-3 py-2 text-[var(--tr-highlight-ink)]' : ''}`}
              >
                <span className="flex items-baseline gap-2">
                  <span className="truncate text-body font-bold">{s.name}</span>
                  {label[state] ? <span className="ml-auto shrink-0 text-meta font-bold">{label[state]}</span> : null}
                </span>
                <span className={`text-meta ${current ? '' : 'text-muted-foreground'}`}>
                  {s.pickupAt ? `${t.transportLive.pickup(s.pickupAt)} · ` : ''}
                  {t.transportLive.geofence(s.radiusM)}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ============================================================== skeleton

/** The ready layout in grey, so nothing moves when the routes land. */
function LiveSkeleton() {
  return (
    <div className="grid gap-[var(--cos-space-loose)] lg:grid-cols-[minmax(0,1fr)_340px]" data-part="skeleton">
      <div className="flex flex-col gap-[var(--cos-space-loose)]">
        <div className="rounded-[var(--tr-radius)] bg-card p-2.5 shadow-[var(--tr-shadow)]">
          <Skeleton height={420} />
        </div>
        <div className="grid gap-[var(--cos-space-base)] sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-[var(--tr-radius)] bg-card p-4 shadow-[var(--tr-shadow)]">
              <Skeleton width="40%" height={12} />
              <div className="mt-2">
                <Skeleton width="70%" height={18} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-[var(--cos-space-loose)]">
        <div className="rounded-[var(--tr-radius)] bg-card p-5 shadow-[var(--tr-shadow)]">
          <Skeleton width="40%" height={18} />
          <div className="mt-3 flex flex-col gap-2">
            <Skeleton height={56} />
          </div>
        </div>
        <div className="rounded-[var(--tr-radius)] bg-card p-5 shadow-[var(--tr-shadow)]">
          <Skeleton width="30%" height={18} />
          <div className="mt-3 flex flex-col gap-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} height={36} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
