/**
 * Route 14, the sample run the whole page follows. One pure description of the
 * road, so the server and the browser draw the same thing, and so the desktop
 * map and the phone strip tell the same story from one scroll number.
 *
 * What the parent's phone says at each moment is the Bus tab's real wording and
 * real moments (coming, at the stop, on the bus, dropped), from
 * apps/mobile/lib/src/parent/bus_tab.dart. The people and places are invented.
 */

export type Pt = readonly [number, number];

export type Stop = {
  name: string;
  at: Pt;
  /** Minutes past 7:00. */
  clock: number;
  /** How much of the scroll the bus waits here. */
  dwell: number;
  /** Where its sign stands on the map, clear of the road. */
  plate: { x: number; y: number };
};

export const STOPS: readonly Stop[] = [
  { name: 'Auto Stand', at: [330, 186], clock: 10, dwell: 0.05, plate: { x: 362, y: 136 } },
  { name: 'Murugan Tea Stall', at: [640, 226], clock: 16, dwell: 0.05, plate: { x: 530, y: 258 } },
  { name: 'Railway Gate 4', at: [852, 352], clock: 21, dwell: 0.1, plate: { x: 612, y: 274 } },
  { name: 'Temple Tank', at: [580, 536], clock: 27, dwell: 0.1, plate: { x: 420, y: 570 } },
  { name: 'Big Banyan', at: [236, 452], clock: 34, dwell: 0.05, plate: { x: 200, y: 506 } },
  { name: 'Overhead Tank', at: [330, 806], clock: 41, dwell: 0.09, plate: { x: 380, y: 744 } },
  { name: 'School Gate', at: [716, 820], clock: 52, dwell: 0.09, plate: { x: 746, y: 798 } },
];

export const CHILD_STOP = 3;
export const CHILD = 'Diya';
export const CHILD_FULL = 'Diya Raghavan';
export const ROUTE_CODE = '14';
const ROUTE_KM = 9.6;

/** The rail line crosses the road just past the gate stop. */
export const RAIL = { from: [1760, 654] as Pt, to: [-160, 155] as Pt, crossing: [858, 420] as Pt };

const WAYPOINTS: readonly Pt[] = [
  [330, -40],
  [330, 90],
  STOPS[0]!.at,
  [392, 228],
  [520, 236],
  STOPS[1]!.at,
  [752, 228],
  [824, 272],
  STOPS[2]!.at,
  [858, 430],
  [824, 492],
  [724, 536],
  STOPS[3]!.at,
  [440, 522],
  [330, 478],
  STOPS[4]!.at,
  [140, 500],
  [104, 610],
  [150, 716],
  [232, 782],
  STOPS[5]!.at,
  [470, 824],
  [600, 824],
  STOPS[6]!.at,
];

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A Catmull-Rom curve through the waypoints, as cubic Beziers. */
function build() {
  const pts = WAYPOINTS;
  const beziers: [Pt, Pt, Pt, Pt][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    beziers.push([p1, [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6], p2]);
  }
  const d =
    `M${pts[0]![0]} ${pts[0]![1]}` +
    beziers.map(([, a, b, c]) => `C${r1(a[0])} ${r1(a[1])} ${r1(b[0])} ${r1(b[1])} ${r1(c[0])} ${r1(c[1])}`).join('');

  // Sampled so a stop's share of the road is known without a DOM.
  const samples: Pt[] = [];
  const lengthAtWaypoint: number[] = [0];
  let total = 0;
  let last: Pt = pts[0]!;
  for (const [a, b, c, e] of beziers) {
    for (let s = 1; s <= 28; s++) {
      const t = s / 28;
      const u = 1 - t;
      const x = u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * e[0];
      const y = u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * e[1];
      total += Math.hypot(x - last[0], y - last[1]);
      last = [x, y];
      samples.push(last);
    }
    lengthAtWaypoint.push(total);
  }
  const shares = STOPS.map((s) => {
    const i = pts.findIndex((p) => p === s.at);
    return lengthAtWaypoint[i]! / total;
  });
  return { d, samples, shares };
}

const built = build();
export const ROUTE_D = built.d;
export const ROUTE_SAMPLES = built.samples;
const SHARES = built.shares;

/** Where each stop's wait begins and ends on the scroll, 0 to 1. */
const LEAD = 0.02;
const totalDwell = STOPS.reduce((n, s) => n + s.dwell, 0);
const travelSpan = 1 - totalDwell - LEAD;
export const WAITS: readonly { from: number; to: number }[] = (() => {
  const out: { from: number; to: number }[] = [];
  let p = LEAD;
  let prev = 0;
  STOPS.forEach((s, i) => {
    p += (SHARES[i]! - prev) * travelSpan;
    prev = SHARES[i]!;
    out.push({ from: p, to: p + s.dwell });
    p += s.dwell;
  });
  return out;
})();

/** The share of the road the bus has covered at a scroll position. */
export function shareAt(p: number): number {
  if (p <= WAITS[0]!.from) return (Math.max(p, 0) / WAITS[0]!.from) * SHARES[0]!;
  for (let i = 0; i < STOPS.length; i++) {
    const w = WAITS[i]!;
    if (p <= w.to) return SHARES[i]!;
    const next = WAITS[i + 1];
    if (next && p < next.from) return SHARES[i]! + ((p - w.to) / (next.from - w.to)) * (SHARES[i + 1]! - SHARES[i]!);
  }
  return 1;
}

/** Minutes past 7:00 at a scroll position. */
function clockAt(p: number): number {
  if (p <= WAITS[0]!.from) return STOPS[0]!.clock;
  for (let i = 0; i < STOPS.length; i++) {
    const w = WAITS[i]!;
    if (p <= w.to) return STOPS[i]!.clock;
    const next = WAITS[i + 1];
    if (next && p < next.from) return STOPS[i]!.clock + ((p - w.to) / (next.from - w.to)) * (STOPS[i + 1]!.clock - STOPS[i]!.clock);
  }
  return STOPS[STOPS.length - 1]!.clock;
}

export const timeText = (minutes: number) => `7:${String(Math.floor(minutes)).padStart(2, '0')}`;

export type Moment = 'notRunning' | 'coming' | 'arriving' | 'onBus' | 'dropped';

export type View = {
  moment: Moment;
  clock: string;
  /** When the phone last heard the bus: frozen while it is out of signal. */
  heard: string;
  minutes: number;
  km: string;
  speed: number;
  stale: boolean;
  /** Stops the bus has reached, the current one included. */
  reached: number;
  /** The chapter the page is telling: one per stop. */
  beat: number;
  boarded: boolean;
  dropped: boolean;
  gateDown: boolean;
};

export function viewAt(p: number): View {
  const f = shareAt(p);
  const clock = clockAt(p);
  const reached = WAITS.filter((w) => p >= w.from - 0.002).length;
  const beat = Math.max(0, WAITS.filter((w) => p >= w.from - 0.03).length - 1);
  const child = WAITS[CHILD_STOP]!;
  const school = WAITS[WAITS.length - 1]!;
  const tank = WAITS[5]!;
  const boarded = p >= (child.from + child.to) / 2;
  const dropped = p >= (school.from + school.to) / 2;
  const waiting = WAITS.some((w) => p >= w.from && p <= w.to);
  const stale = p >= tank.from - 0.028 && p <= tank.to;
  const gate = WAITS[2]!;
  const started = p >= (WAITS[0]!.from + WAITS[0]!.to) / 2;

  let moment: Moment = 'coming';
  if (!started) moment = 'notRunning';
  else if (dropped) moment = 'dropped';
  else if (boarded) moment = 'onBus';
  else if (p >= child.from) moment = 'arriving';

  const heardClock = stale ? STOPS[4]!.clock + 2 : clock;
  return {
    moment,
    clock: timeText(clock),
    heard: timeText(heardClock),
    minutes: Math.max(1, Math.round(STOPS[CHILD_STOP]!.clock - clock)),
    km: Math.max(0.1, (SHARES[CHILD_STOP]! - f) * ROUTE_KM).toFixed(1),
    speed: waiting ? 0 : 18 + (Math.floor(f * 40) * 7) % 13,
    stale,
    reached,
    beat,
    boarded,
    dropped,
    gateDown: p >= gate.from - 0.015 && p <= gate.to + 0.005,
  };
}

/** What the page says at each stop. */
export const BEATS: readonly { title: string; body: string; phone: boolean; short?: string }[] = [
  { title: 'Start trip.', phone: false, body: 'The attendant presses one button. The phone in her hand starts sharing where the bus is. That is the whole installation.' },
  { title: 'One look, no calls.', phone: true, short: 'Minutes to her stop, and how far away the bus is.', body: 'Diya’s mother is packing tiffin. She looks once: minutes to her stop, and how far away the bus is.' },
  { title: 'Gate 4 is down.', phone: false, body: 'The bus waits for the train. Nobody rings the driver. The speed on her phone says it is standing, and the time says when it was last heard.' },
  { title: 'One tap, one child.', phone: true, short: 'The attendant taps Boarded. Her mother sees it.', body: 'The attendant taps Boarded beside Diya’s name. On her mother’s phone the answer changes to the one she wanted.' },
  { title: 'Under the big banyan.', phone: false, body: 'The school’s desk has been watching the same bus on its own stops the whole way, with no map company in the middle.' },
  { title: 'No signal here.', phone: true, short: 'The phone keeps every position and sends them when signal returns.', body: 'The phone keeps every position and sends them when signal returns. Her mother is told the phone may be out of signal, not left guessing.' },
  { title: 'Dropped. End trip.', phone: true, short: 'The bus leaves the parents’ map. Nothing is shared between trips.', body: 'The attendant taps Dropped, then End trip. The bus leaves the parents’ map. Nothing is shared between trips.' },
];
