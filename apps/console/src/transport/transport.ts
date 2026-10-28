import type { ManifestStop, PaperCheck, RouteView, StopDraft, StopView, VehicleView } from './transport.source.js';

/** Stops in the order a bus meets them, whatever order the list arrived in. */
export function inOrder<T extends { seq: number }>(stops: readonly T[]): T[] {
  return [...stops].sort((a, b) => a.seq - b.seq);
}

/** The next free place along a route: one after the last, or 1 for a route with none. */
export function nextSeq(stops: readonly Pick<StopView, 'seq'>[]): number {
  return stops.reduce((max, s) => Math.max(max, s.seq), 0) + 1;
}

/** Whole days from `today` to a YYYY-MM-DD date; negative once it has passed. Null if malformed. */
export function daysUntil(date: string, today: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return null;
  const then = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((then - now) / 86_400_000);
}

export type PaperTone = 'ok' | 'due_soon' | 'expired';

/** The API checked each paper; a vehicle is as bad as its worst. */
export function worstPaper(vehicle: Pick<VehicleView, 'papers'>): PaperTone {
  if (vehicle.papers.some((p) => p.state === 'expired')) return 'expired';
  if (vehicle.papers.some((p) => p.state === 'due_soon')) return 'due_soon';
  return 'ok';
}

/** How many vehicles have a paper past its date or within 30 days. */
export function needingAttention(vehicles: readonly VehicleView[]): number {
  return vehicles.filter((v) => worstPaper(v) !== 'ok').length;
}

/** Fitness, permit and insurance, always in that order. */
const PAPER_ORDER: readonly PaperCheck['paper'][] = ['fitness', 'permit', 'insurance'];
export function papersInOrder(papers: readonly PaperCheck[]): PaperCheck[] {
  return [...papers].sort((a, b) => PAPER_ORDER.indexOf(a.paper) - PAPER_ORDER.indexOf(b.paper));
}

/** Seats left on a route's vehicle; null when it has none assigned. */
export function seatsLeft(route: Pick<RouteView, 'vehicle' | 'riders'>): number | null {
  return route.vehicle ? route.vehicle.capacity - route.riders : null;
}

/** Whether the route's vehicle has no seat left. The API is the judge; this only warns before asking. */
export function isFull(route: Pick<RouteView, 'vehicle' | 'riders'>): boolean {
  const left = seatsLeft(route);
  return left !== null && left <= 0;
}

/** Everyone the manifest lists, across its stops. */
export function manifestCount(stops: readonly Pick<ManifestStop, 'pupils'>[]): number {
  return stops.reduce((n, s) => n + s.pupils.length, 0);
}

/** A number typed into a box, or null for blank, partial or non-numeric text. */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
  return Number(trimmed);
}

export type StopProblem = 'name' | 'seq' | 'lat' | 'lng' | 'radius' | 'time';

export interface StopFields {
  seq: string;
  name: string;
  lat: string;
  lng: string;
  radiusM: string;
  pickupAt: string;
  dropAt: string;
}

/**
 * A stop from what was typed, or the first thing wrong with it. The bounds are
 * the API's (latitude +-90, longitude +-180, radius 20-1000 m, place 1-200);
 * the screen only stops asking a question it knows will be refused.
 */
export function stopFromForm(form: StopFields): { stop: StopDraft } | { problem: StopProblem } {
  const name = form.name.trim();
  if (!name || name.length > 120) return { problem: 'name' };
  const seq = parseNumber(form.seq);
  if (seq === null || !Number.isInteger(seq) || seq < 1 || seq > 200) return { problem: 'seq' };
  const lat = parseNumber(form.lat);
  if (lat === null || lat < -90 || lat > 90) return { problem: 'lat' };
  const lng = parseNumber(form.lng);
  if (lng === null || lng < -180 || lng > 180) return { problem: 'lng' };
  const radiusM = parseNumber(form.radiusM);
  if (radiusM === null || !Number.isInteger(radiusM) || radiusM < 20 || radiusM > 1000) return { problem: 'radius' };
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if ((form.pickupAt && !time.test(form.pickupAt)) || (form.dropAt && !time.test(form.dropAt))) {
    return { problem: 'time' };
  }
  return {
    stop: {
      seq,
      name,
      lat,
      lng,
      radiusM,
      ...(form.pickupAt ? { pickupAt: form.pickupAt } : {}),
      ...(form.dropAt ? { dropAt: form.dropAt } : {}),
    },
  };
}

/**
 * What the route form offers as driver and attendant: the crew the API lists
 * for this route's campus (S4-API-20), plus whoever the route already names,
 * so a current assignment never vanishes from its own picker.
 */
export function crewChoices(
  listed: readonly { id: string; name: string; duty: 'driver' | 'attendant'; branchId: string }[],
  route: Pick<RouteView, 'branchId' | 'driver' | 'attendant'>,
): { drivers: { id: string; name: string }[]; attendants: { id: string; name: string }[] } {
  const pick = (duty: 'driver' | 'attendant', current: { id: string; name: string } | null) => {
    const found = new Map<string, string>();
    for (const c of listed) if (c.duty === duty && c.branchId === route.branchId) found.set(c.id, c.name);
    if (current && !found.has(current.id)) found.set(current.id, current.name);
    return [...found].map(([id, name]) => ({ id, name }));
  };
  return { drivers: pick('driver', route.driver), attendants: pick('attendant', route.attendant) };
}
