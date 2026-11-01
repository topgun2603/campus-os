import type { StopView } from './transport.source.js';

/**
 * The arithmetic behind the live map (S4-WEB-02): no React here, so every
 * rule is testable on its own.
 *
 * The map is drawn from the route's own stops, not from a street map. Stops
 * are typed in as points (ADR-0019), so the route's shape, its geofences and
 * the bus are all the screen needs to say where the bus is against its stops,
 * and no tile vendor sees where a school's children wait.
 */

/** A school bus's governed top speed. Faster than this is a signal, not a number. */
export const SPEED_LIMIT_KMH = 40;
/** How long after the first pickup time a route with no trip is called late. */
const LATE_START_WINDOW_MIN = 60;

export interface Point {
  lat: number;
  lng: number;
}

export interface Projected {
  x: number;
  y: number;
}

export interface Projection {
  at(point: Point): Projected;
  /** Metres to drawing units at this map's scale. */
  metres(m: number): number;
}

const EARTH_M = 6371008.8;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle metres between two points, the same haversine as 0148's geo_distance_m. */
export function distanceM(a: Point, b: Point): number {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(h));
}

/**
 * Fits points into a width by height box with padding, keeping a metre a
 * metre in both directions (longitude shrinks by the cosine of latitude).
 * One point, or none, is centred at a scale where 1 km fills the box.
 */
export function project(points: readonly Point[], width: number, height: number, pad: number): Projection {
  const live = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const midLat = live.length ? live.reduce((s, p) => s + p.lat, 0) / live.length : 0;
  const k = Math.cos(rad(midLat));
  // Plane metres, x east and y north.
  const plane = (p: Point) => ({ x: rad(p.lng) * EARTH_M * k, y: rad(p.lat) * EARTH_M });
  const flat = live.map(plane);
  const minX = Math.min(...flat.map((p) => p.x));
  const maxX = Math.max(...flat.map((p) => p.x));
  const minY = Math.min(...flat.map((p) => p.y));
  const maxY = Math.max(...flat.map((p) => p.y));
  const spanX = flat.length > 1 ? maxX - minX : 0;
  const spanY = flat.length > 1 ? maxY - minY : 0;
  const innerW = Math.max(1, width - 2 * pad);
  const innerH = Math.max(1, height - 2 * pad);
  const span = Math.max(spanX / innerW, spanY / innerH);
  const scale = span > 0 ? 1 / span : innerW / 1000;
  const cx = flat.length ? (minX + maxX) / 2 : 0;
  const cy = flat.length ? (minY + maxY) / 2 : 0;
  return {
    at(point) {
      const p = plane(point);
      return { x: width / 2 + (p.x - cx) * scale, y: height / 2 - (p.y - cy) * scale };
    },
    metres: (m) => m * scale,
  };
}

/** A route's stops in the order the bus calls at them. */
export function stopsInOrder(stops: readonly StopView[]): StopView[] {
  return [...stops].sort((a, b) => a.seq - b.seq);
}

export type StopState = 'passed' | 'here' | 'next' | 'ahead';

/**
 * Where the bus is against its stops.
 *
 * Not "the nearest stop": a bus just past a stop is nearer it than the next
 * one, and would be told it has not got there yet. Instead the bus is placed
 * on the leg between two stops it is closest to. Every stop before that leg
 * is passed; the leg's end is next, or "here" when the bus is inside a stop's
 * geofence. Short of the first stop, nothing is passed. With no position,
 * nothing is passed and nothing is next.
 */
export function stopStates(stops: readonly StopView[], bus: Point | null): StopState[] {
  const ordered = stopsInOrder(stops);
  if (!bus || !ordered.length) return ordered.map(() => 'ahead');
  const inside = (i: number) => {
    const stop = ordered[i];
    return !!stop && distanceM(bus, stop) <= stop.radiusM;
  };
  const mark = (passedBefore: number, current: number, state: 'here' | 'next'): StopState[] =>
    ordered.map((_, i) => (i < passedBefore ? 'passed' : i === current ? state : 'ahead'));

  if (ordered.length === 1) return [inside(0) ? 'here' : 'next'];

  // Local plane in metres around the bus: fine at a route's scale.
  const k = Math.cos(rad(bus.lat));
  const plane = (p: Point) => ({ x: rad(p.lng - bus.lng) * EARTH_M * k, y: rad(p.lat - bus.lat) * EARTH_M });
  let leg = 0;
  let along = 0;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < ordered.length - 1; i++) {
    const a = plane(ordered[i] as Point);
    const b = plane(ordered[i + 1] as Point);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    // The bus is the origin of this plane.
    const t = len2 > 0 ? Math.min(1, Math.max(0, (-a.x * dx - a.y * dy) / len2)) : 0;
    const d = Math.hypot(a.x + t * dx, a.y + t * dy);
    if (d < best) {
      best = d;
      leg = i;
      along = t;
    }
  }
  if (inside(leg) && along < 0.5) return mark(leg, leg, 'here');
  if (inside(leg + 1)) return mark(leg + 1, leg + 1, 'here');
  if (leg === 0 && along === 0) return mark(0, 0, 'next');
  return mark(leg + 1, leg + 1, 'next');
}

export type Signal =
  | { kind: 'stale'; seconds: number }
  | { kind: 'overspeed'; kmh: number }
  | { kind: 'lateStart'; minutes: number };

/** The minutes past midnight in the school's day (Asia/Kolkata). */
export function schoolMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

const minutesOf = (hhmm: string | null | undefined): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * What the transport desk should look at now, from what the live view already
 * says. The signals that need history - a stop overrun, a child never dropped -
 * are S4-TRA-04's.
 */
export function signals(
  live: { trip: unknown; position: { speedKmh: number | null; recordedAt: string; stale: boolean } | null },
  stops: readonly StopView[],
  now: Date,
): Signal[] {
  const out: Signal[] = [];
  if (live.trip && live.position) {
    if (live.position.stale) {
      out.push({ kind: 'stale', seconds: Math.max(0, Math.round((now.getTime() - Date.parse(live.position.recordedAt)) / 1000)) });
    }
    if (live.position.speedKmh !== null && live.position.speedKmh > SPEED_LIMIT_KMH) {
      out.push({ kind: 'overspeed', kmh: Math.round(live.position.speedKmh) });
    }
  }
  if (!live.trip) {
    const first = stopsInOrder(stops)
      .map((s) => minutesOf(s.pickupAt))
      .find((m): m is number => m !== null);
    const late = first === undefined ? null : schoolMinutes(now) - first;
    if (late !== null && late > 0 && late <= LATE_START_WINDOW_MIN) out.push({ kind: 'lateStart', minutes: late });
  }
  return out;
}

/** Whole seconds since an instant, never negative (a phone clock a little ahead reads as now). */
export function secondsSince(iso: string, now: Date): number {
  return Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 1000));
}

/** Which of the six route covers a route wears: by its place in the list, so neighbours differ. */
export function coverOf(index: number): number {
  return ((index % 6) + 6) % 6;
}
