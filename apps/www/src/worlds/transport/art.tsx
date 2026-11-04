'use client';

import { motion } from 'framer-motion';
import { memo } from 'react';
import { RAIL, ROUTE_D, ROUTE_SAMPLES, STOPS, type Pt } from './route.ts';

/**
 * The neighbourhood, drawn. Every colour is a palette variable from world.css.
 * Landmarks are drawn around their own origin, so the desktop map places them
 * in the street and the phone strip shows the same one large in its own frame.
 */

const v = (name: string) => `var(--${name})`;

/* ------------------------------------------------------------- landmarks */

export function AutoRickshaw({ x = 0, y = 0, flip = false }: { x?: number; y?: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}>
      <path d="M-24 -4V-22C-24 -33 -12 -38 2 -38C14 -38 22 -31 24 -20L25 -4Z" fill={v('n0')} stroke={v('cream')} strokeOpacity=".35" />
      <path d="M-26 -14H12L20 -19C24 -14 26 -9 26 -2H-26Z" fill={v('cta')} />
      <path d="M-26 -14H12L14 -9H-26Z" fill={v('cover5-from')} />
      <path d="M-20 -32H-3V-16H-20Z M2 -33C9 -33 15 -29 18 -20L13 -16H2Z" fill={v('n2')} />
      <circle cx="-16" cy="1" r="5.5" fill={v('n0')} stroke={v('cream')} strokeWidth="1.4" />
      <circle cx="20" cy="1" r="5.5" fill={v('n0')} stroke={v('cream')} strokeWidth="1.4" />
      <circle cx="26" cy="-8" r="1.8" fill={v('cream')} />
    </g>
  );
}

export function AutoStandArt() {
  return (
    <g>
      <rect x="-8" y="-58" width="4" height="64" fill={v('cream')} />
      <rect x="-48" y="-82" width="88" height="26" rx="4" fill={v('cover5-from')} stroke="white" strokeWidth="1.5" />
      <text x="-4" y="-64" textAnchor="middle" fontSize="13" fontWeight="800" fill="white" style={{ fontFamily: 'var(--font-display)' }}>
        AUTO STAND
      </text>
      <AutoRickshaw x={-92} y={4} />
      <AutoRickshaw x={-30} y={8} />
      <AutoRickshaw x={38} y={4} />
    </g>
  );
}

export function TeaStallArt({ steam = true }: { steam?: boolean }) {
  return (
    <g>
      <rect x="-50" y="-30" width="4" height="46" fill={v('cream')} />
      <rect x="46" y="-30" width="4" height="46" fill={v('cream')} />
      <rect x="-46" y="-8" width="92" height="24" rx="2" fill={v('brick')} />
      <rect x="-46" y="-8" width="92" height="5" fill={v('cream')} />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <path key={i} d={`M${-60 + i * 17.2} -46h17.2l-3 17h-17.2z`} fill={i % 2 ? v('cream') : v('cta')} />
      ))}
      <rect x="-62" y="-48" width="124" height="3" fill={v('cta')} />
      {/* The kettle and the glasses. */}
      <path d="M-30 -8V-20C-30 -25 -14 -25 -14 -20V-8Z" fill={v('stone')} />
      <path d="M-14 -18L-7 -24" stroke={v('stone')} strokeWidth="3" />
      <path d="M-26 -25C-26 -30 -18 -30 -18 -25" fill="none" stroke={v('stone')} strokeWidth="2" />
      {[8, 18, 28].map((x) => (
        <rect key={x} x={x} y="-16" width="6" height="8" rx="1" fill={v('highlight')} />
      ))}
      <rect x="-40" y="24" width="50" height="4" rx="2" fill={v('stone')} />
      <rect x="-36" y="28" width="3" height="8" fill={v('stone')} />
      <rect x="3" y="28" width="3" height="8" fill={v('stone')} />
      {steam
        ? [-24, -18].map((x, i) => (
            <motion.path
              key={x}
              d={`M${x} -32C${x - 6} -40 ${x + 6} -46 ${x} -56`}
              fill="none"
              stroke={v('cream')}
              strokeWidth="2.4"
              strokeLinecap="round"
              animate={{ opacity: [0, 0.75, 0], y: [4, -6, -14] }}
              transition={{ duration: 3.2, delay: i * 1.3, repeat: Infinity, ease: 'easeOut' }}
            />
          ))
        : null}
    </g>
  );
}

/** The arm is passed in, so the map can lower it as the train comes. */
export function GateArt({ armRef, armAngle = -62, signalRed = true, arm = 112 }: { armRef?: (el: SVGGElement | null) => void; armAngle?: number; signalRed?: boolean; arm?: number }) {
  return (
    <g>
      <rect x="-4" y="-34" width="8" height="46" rx="2" fill={v('stone')} />
      <circle cx="0" cy="-34" r="8" fill={v('n0')} stroke={v('stone')} strokeWidth="2" />
      <g ref={armRef} transform={`translate(0 -34) rotate(${armAngle})`}>
        <rect x="-22" y="-4" width="20" height="8" fill={v('stone')} />
        <rect x="0" y="-3.5" width={arm} height="7" rx="2" fill="white" />
        {[8, 36, 64, 92].filter((x) => x + 14 <= arm).map((x) => (
          <rect key={x} x={x} y="-3.5" width="14" height="7" fill={v('rose')} />
        ))}
      </g>
      {/* The signal mast. */}
      <rect x="-40" y="-60" width="4" height="72" fill={v('stone')} />
      <rect x="-48" y="-82" width="20" height="30" rx="5" fill={v('n0')} stroke={v('stone')} strokeWidth="1.5" />
      <circle cx="-38" cy="-74" r="5" fill={signalRed ? v('rose') : v('n2')} />
      <circle cx="-38" cy="-61" r="5" fill={signalRed ? v('n2') : v('cover5-from')} />
    </g>
  );
}

export function TempleTankArt() {
  return (
    <g>
      {/* The stepped tank, seen from above. */}
      <rect x="-66" y="-58" width="132" height="116" rx="3" fill={v('stone')} />
      {[9, 18, 27].map((n, i) => (
        <rect key={n} x={-66 + n} y={-58 + n} width={132 - n * 2} height={116 - n * 2} fill="none" stroke={v('n3')} strokeOpacity={0.55 - i * 0.1} strokeWidth="1.5" />
      ))}
      <rect x="-30" y="-22" width="60" height="44" fill={v('water')} />
      <path d="M-24 -10h16M4 -14h20M-18 10h26M12 6h12" stroke={v('water-light')} strokeWidth="1.5" strokeLinecap="round" />
      {/* The small mandapa in the water. */}
      <rect x="-7" y="-7" width="14" height="14" fill={v('cream')} />
      <path d="M-10 -7L0 -16L10 -7Z" fill={v('brick')} />
      {/* The gopuram behind it. */}
      <g transform="translate(-94 8)">
        {[0, 1, 2, 3, 4].map((i) => {
          const w = 52 - i * 9;
          return (
            <g key={i}>
              <rect x={-w / 2} y={-14 - i * 15} width={w} height={15} fill={i % 2 ? v('highlight') : v('stone')} />
              {[-1, 0, 1].map((k) => (
                <rect key={k} x={k * (w / 3.6) - 1.5} y={-11 - i * 15} width="3" height="8" fill={v('brick')} />
              ))}
            </g>
          );
        })}
        <path d="M-12 -74H12L9 -84H-9Z" fill={v('cta')} />
        <circle cy="-88" r="3.5" fill={v('highlight')} />
        <rect x="-30" y="1" width="60" height="9" fill={v('stone')} />
        <rect x="-8" y="-12" width="16" height="22" rx="8" fill={v('n1')} />
      </g>
    </g>
  );
}

export function BanyanArt() {
  return (
    <g>
      {/* The stone seat around the trunk, the roots hanging over it. */}
      <ellipse cx="0" cy="48" rx="56" ry="13" fill={v('stone')} />
      <ellipse cx="0" cy="44" rx="56" ry="13" fill={v('highlight')} />
      <path d="M-11 44C-9 16 -12 -4 -14 -18H14C12 -4 9 16 11 44Z" fill={v('brick')} />
      {[-60, -42, -26, 26, 44, 62].map((x, i) => (
        <path key={x} d={`M${x} -14C${x + 3} 8 ${x - 3} ${22 + (i % 2) * 8} ${x} ${40 - (i % 3) * 6}`} stroke={v('brick')} strokeWidth="2.4" fill="none" />
      ))}
      {[
        [-52, -30, 34],
        [-20, -50, 38],
        [26, -46, 36],
        [58, -24, 30],
        [0, -22, 42],
        [-34, -12, 24],
        [36, -8, 24],
      ].map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill={i % 2 ? v('leaf') : v('leaf-light')} />
      ))}
      {[
        [-40, -42, 10],
        [10, -62, 11],
        [46, -36, 9],
      ].map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill={v('cover5-from')} opacity=".55" />
      ))}
    </g>
  );
}

export function OverheadTankArt() {
  return (
    <g>
      <path d="M-20 54L-13 -18M20 54L13 -18M-16 22H16M-18 38H18M-14 4H14M-17 22L15 4M17 22L-15 4M-18 38L16 22M18 38L-16 22" stroke={v('stone')} strokeWidth="3" fill="none" />
      <path d="M-34 -48H34V-20C34 -12 -34 -12 -34 -20Z" fill={v('stone')} />
      <ellipse cy="-48" rx="34" ry="8" fill={v('highlight')} />
      <path d="M-34 -36H34" stroke={v('n3')} strokeOpacity=".5" strokeWidth="2" />
    </g>
  );
}

export function SchoolArt() {
  return (
    <g>
      <rect x="-104" y="-40" width="208" height="62" rx="3" fill={v('stone')} />
      <rect x="-104" y="-46" width="208" height="8" fill={v('brick')} />
      <rect x="-30" y="-68" width="60" height="90" rx="3" fill={v('highlight')} />
      <path d="M-36 -68L0 -90L36 -68Z" fill={v('brick')} />
      {[-90, -68, 42, 64, 86].flatMap((x) =>
        [-28, -4].map((y) => <rect key={`${x}${y}`} x={x} y={y} width="13" height="15" fill={v('cta')} />),
      )}
      <rect x="-12" y="-6" width="24" height="28" rx="12" fill={v('n1')} />
      <text x="0" y="-50" textAnchor="middle" fontSize="11" fontWeight="800" fill={v('n0')} style={{ fontFamily: 'var(--font-display)' }}>
        SCHOOL
      </text>
      {/* The flag. */}
      <rect x="-2" y="-124" width="2.5" height="36" fill={v('cream')} />
      <rect x="0.5" y="-124" width="24" height="5.5" fill={v('cta')} />
      <rect x="0.5" y="-118.5" width="24" height="5.5" fill="white" />
      <rect x="0.5" y="-113" width="24" height="5.5" fill={v('cover5-from')} />
      <circle cx="12.5" cy="-115.8" r="2" fill={v('cover0-from')} />
    </g>
  );
}

function Palm({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-2 0C0 -14 -1 -28 3 -42L6 -42C3 -28 4 -14 3 0Z" fill={v('brick')} />
      {[-150, -115, -70, -30, 10, 180].map((a) => (
        <path key={a} d="M0 0C10 -7 24 -7 34 3C22 0 12 1 0 0Z" fill={v('leaf-light')} transform={`translate(4 -42) rotate(${a + 20})`} />
      ))}
    </g>
  );
}

/* ----------------------------------------------------------------- buses */

/** Seen from above, heading along +x, so it can turn with the road. */
export function BusTop() {
  return (
    <g>
      <rect x="-33" y="-13" width="66" height="26" rx="6" fill={v('asphalt')} opacity=".35" transform="translate(2 3)" />
      <rect x="-33" y="-13" width="66" height="26" rx="6" fill={v('cta')} />
      <rect x="-33" y="-13" width="66" height="26" rx="6" fill="none" stroke={v('cta-foreground')} strokeOpacity=".5" />
      <path d="M22 -11h6c3 0 4 3 4 6v10c0 3 -1 6 -4 6h-6z" fill={v('n1')} />
      <rect x="-27" y="-9" width="44" height="18" rx="3" fill={v('highlight')} opacity=".85" />
      <rect x="-19" y="-5" width="10" height="10" rx="1.5" fill={v('cta')} />
      <rect x="1" y="-5" width="10" height="10" rx="1.5" fill={v('cta')} />
      <rect x="31" y="-11" width="3" height="4" rx="1" fill="white" />
      <rect x="31" y="7" width="3" height="4" rx="1" fill="white" />
    </g>
  );
}

/** Side on and facing left, as it comes round the corner in the hero. */
export function BusSide({ route = '14', windowsLit = true }: { route?: string; windowsLit?: boolean }) {
  return (
    <g>
      {/* Headlight beam on the dawn road. */}
      <defs>
        <linearGradient id="beam" x1="1" x2="0" y1="0" y2="0">
          <stop offset="0" stopColor="white" stopOpacity=".55" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M-116 6L-290 22V40L-116 14Z" fill="url(#beam)" />
      <path d="M-108 -86C-108 -96 -100 -100 -90 -100H116C126 -100 130 -94 130 -86V24H-112C-116 24 -118 20 -118 16V-30C-118 -48 -108 -60 -108 -86Z" fill={v('cta')} />
      <rect x="-108" y="-98" width="238" height="7" rx="3" fill={v('highlight')} />
      {/* Windows, and a few heads in them. */}
      <path d="M-106 -82H-74V-44H-114C-114 -56 -106 -66 -106 -82Z" fill={v('n1')} />
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} x={-64 + i * 38} y="-82" width="32" height="38" rx="3" fill={windowsLit ? v('highlight') : v('n2')} />
      ))}
      {[
        [-48, -56],
        [-10, -54],
        [66, -57],
        [104, -55],
      ].map(([x, y], i) => (
        <g key={i} fill={v('n1')}>
          <circle cx={x} cy={y} r="6.5" />
          <path d={`M${x! - 10} -44C${x! - 10} ${y! + 4} ${x! + 10} ${y! + 4} ${x! + 10} -44Z`} />
        </g>
      ))}
      {/* The band and its words. */}
      <rect x="-117" y="-38" width="247" height="26" fill={v('cta-foreground')} />
      <text x="20" y="-19.5" textAnchor="middle" fontSize="16" fontWeight="800" fill={v('cream')} letterSpacing=".06em" style={{ fontFamily: 'var(--font-display)' }}>
        ON SCHOOL DUTY
      </text>
      {/* The route board over the windscreen. */}
      <rect x="-104" y="-100" width="40" height="17" rx="2" fill={v('n0')} />
      <text x="-84" y="-87" textAnchor="middle" fontSize="13" fontWeight="800" fill={v('cta')} style={{ fontFamily: 'var(--font-mono)' }}>
        {route}
      </text>
      <rect x="-118" y="4" width="14" height="9" rx="2" fill={v('cream')} />
      <rect x="-122" y="16" width="252" height="9" rx="3" fill={v('n0')} />
      {[-70, 82].map((x) => (
        <g key={x}>
          <circle cx={x} cy="24" r="18" fill={v('n0')} />
          <circle cx={x} cy="24" r="8" fill={v('stone')} />
        </g>
      ))}
    </g>
  );
}

/* --------------------------------------------------------------- the map */

/** Small seeded generator, so server and browser scatter the same houses. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

type Line = readonly [Pt, Pt];

const LANES: readonly (Line & { 2?: never })[] = [
  [[0, 96], [1600, 96]],
  [[520, 96], [520, 236]],
  [[150, 96], [150, 300]],
  [[1040, 0], [1040, 1000]],
  [[0, 660], [1040, 660]],
  [[470, 522], [470, 1000]],
  [[724, 536], [724, 660]],
  [[858, 492], [1600, 492]],
  [[600, 824], [600, 1000]],
  [[0, 920], [1600, 920]],
  [[716, 820], [1600, 820]],
  [[1240, 96], [1240, 1000]],
  [[232, 782], [60, 920]],
];

/** Landmarks' ground: no houses here. x, y, half width, half height. */
const CLEAR: readonly [number, number, number, number][] = [
  [240, 145, 165, 74],
  [640, 164, 90, 54],
  [800, 330, 100, 90],
  [600, 440, 170, 84],
  [205, 372, 112, 88],
  [330, 720, 70, 76],
  [716, 742, 150, 84],
  [120, 620, 60, 60],
];

function distToSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

const HOUSES = (() => {
  const rnd = seeded(14);
  const out: { x: number; y: number; w: number; h: number; tone: number; lit: boolean; tank: boolean; tree: boolean }[] = [];
  const step = 50;
  for (let gy = 0; gy < 1040; gy += step) {
    for (let gx = 0; gx < 1640; gx += step) {
      const x = Math.round(gx + rnd() * 18 - 9);
      const y = Math.round(gy + rnd() * 18 - 9);
      const w = Math.round(26 + rnd() * 20);
      const h = Math.round(22 + rnd() * 18);
      const tone = rnd();
      const lit = rnd() < 0.3;
      const tank = rnd() < 0.34;
      const tree = rnd() < 0.09;
      const c: Pt = [x + w / 2, y + h / 2];
      if (CLEAR.some(([cx, cy, hw, hh]) => Math.abs(c[0] - cx) < hw && Math.abs(c[1] - cy) < hh)) continue;
      if (LANES.some(([a, b]) => distToSegment(c, a, b) < 30)) continue;
      if (distToSegment(c, RAIL.from, RAIL.to) < 34) continue;
      if (ROUTE_SAMPLES.some((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 36)) continue;
      out.push({ x, y, w, h, tone, lit, tank, tree });
    }
  }
  return out;
})();

const railAngle = (Math.atan2(RAIL.to[1] - RAIL.from[1], RAIL.to[0] - RAIL.from[0]) * 180) / Math.PI;

function StreetName({ x, y, text, angle = 0 }: { x: number; y: number; text: string; angle?: number }) {
  return (
    <text x={x} y={y} transform={angle ? `rotate(${angle} ${x} ${y})` : undefined} fontSize="11.5" fontWeight="600" letterSpacing=".16em" fill={v('cream')} opacity=".55" style={{ fontFamily: 'var(--font-mono)' }}>
      {text}
    </text>
  );
}

/** Everything that never changes: drawn once, however far the bus goes. */
export const MapGround = memo(function MapGround() {
  return (
    <g>
      <rect x="-200" y="-200" width="2000" height="1400" fill={v('n0')} />
      {/* Houses from above, with tanks on the roofs and a lit window or two. */}
      {HOUSES.map((h, i) =>
        h.tree ? (
          <circle key={i} cx={h.x + 14} cy={h.y + 14} r={15} fill={v('leaf')} />
        ) : (
          <g key={i}>
            <rect x={h.x} y={h.y} width={h.w} height={h.h} rx="1.5" fill={h.tone < 0.45 ? v('n1') : h.tone < 0.85 ? v('n2') : v('n3')} />
            {h.tank ? <circle cx={h.x + h.w - 8} cy={h.y + 8} r="3.6" fill={v('n0')} /> : null}
            {h.lit ? <rect x={h.x + 6} y={h.y + h.h - 10} width="6" height="5" fill={v('cta')} /> : null}
          </g>
        ),
      )}
      {/* The lanes. */}
      {LANES.map(([a, b], i) => (
        <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={v('lane')} strokeWidth="11" strokeLinecap="round" />
      ))}
      <StreetName x={176} y={654} text="KOVIL STREET" />

      {/* The railway, on its own ballast. */}
      <line x1={RAIL.from[0]} y1={RAIL.from[1]} x2={RAIL.to[0]} y2={RAIL.to[1]} stroke={v('n1')} strokeWidth="30" />
      <line x1={RAIL.from[0]} y1={RAIL.from[1]} x2={RAIL.to[0]} y2={RAIL.to[1]} stroke={v('stone')} strokeOpacity=".5" strokeWidth="20" strokeDasharray="3 11" />
      <g transform={`translate(${RAIL.from[0]} ${RAIL.from[1]}) rotate(${railAngle})`}>
        <line x1="0" y1="-6" x2="2100" y2="-6" stroke={v('stone')} strokeWidth="2" />
        <line x1="0" y1="6" x2="2100" y2="6" stroke={v('stone')} strokeWidth="2" />
      </g>
      {/* The road the bus takes, under its orange line. */}
      <path d={ROUTE_D} fill="none" stroke={v('asphalt')} strokeWidth="30" strokeLinecap="round" />
      <path d={ROUTE_D} fill="none" stroke={v('road')} strokeWidth="26" strokeLinecap="round" />

      <Palm x={92} y={320} s={1.2} />
      <Palm x={430} y={452} />
      <Palm x={420} y={700} s={1.1} />
      <Palm x={950} y={600} s={1.2} />
      <Palm x={560} y={720} />
      <g transform="translate(232 172)">
        <AutoStandArt />
      </g>
      <g transform="translate(640 166)">
        <TeaStallArt />
      </g>
      <g transform="translate(620 432)">
        <TempleTankArt />
      </g>
      <g transform="translate(200 366)">
        <BanyanArt />
      </g>
      <g transform="translate(330 712)">
        <OverheadTankArt />
      </g>
      <g transform="translate(716 748)">
        <SchoolArt />
      </g>
    </g>
  );
});

/** A stop on the road: a dot, ticked once the bus has been. */
export function StopDot({ i, passed, here }: { i: number; passed: boolean; here: boolean }) {
  const [x, y] = STOPS[i]!.at;
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={here ? 15 : 12} fill={passed ? v('cta') : v('n0')} stroke={v('cream')} strokeWidth="3.5" />
      {passed ? <path d="M-5.5 .5l4 4 7.5 -8.5" fill="none" stroke={v('cta-foreground')} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /> : null}
    </g>
  );
}

/** One sign at a time on the map: blue with a white keyline, orange once reached. */
export function StopPlate({ i, passed, mine }: { i: number; passed: boolean; mine: boolean }) {
  const s = STOPS[i]!;
  const nameW = s.name.length * 11 + 32;
  const w = nameW + (mine ? 112 : 0);
  return (
    <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
      <g transform={`translate(${s.plate.x} ${s.plate.y})`}>
        <rect width={w} height="44" rx="7" fill={passed ? v('cta') : v('cover0-from')} />
        <rect x="3" y="3" width={w - 6} height="38" rx="5" fill="none" stroke={passed ? v('cta-foreground') : 'white'} strokeWidth="1.8" />
        <text x="16" y="29" fontSize="20" fontWeight="700" fill={passed ? v('cta-foreground') : 'white'} style={{ fontFamily: 'var(--font-display)' }}>
          {s.name}
        </text>
        {mine ? (
          <g transform={`translate(${nameW} 9)`}>
            <rect width="100" height="26" rx="5" fill={v('highlight')} />
            <text x="50" y="18.5" textAnchor="middle" fontSize="14.5" fontWeight="700" fill={v('highlight-ink')} style={{ fontFamily: 'var(--font-sans)' }}>
              Diya’s stop
            </text>
          </g>
        ) : null}
      </g>
    </motion.g>
  );
}

/* ----------------------------------------------------------- the skyline */

function Tower({ x, w, h, tone, y = 300, lit = [] }: { x: number; w: number; h: number; tone: string; y?: number; lit?: readonly (readonly [number, number])[] }) {
  return (
    <g>
      <rect x={x} y={y - h} width={w} height={h + 200} fill={tone} />
      {lit.map(([lx, ly], i) => (
        <rect key={i} x={x + lx} y={y - h + ly} width="8" height="10" fill={v('cta')} />
      ))}
    </g>
  );
}

function RoofTank({ x, y, tone }: { x: number; y: number; tone: string }) {
  return <path d={`M${x} ${y}v-14c0 -5 18 -5 18 0v14z M${x + 2} ${y}v5M${x + 16} ${y}v5`} fill={tone} stroke={tone} strokeWidth="2" />;
}

/**
 * The town at sunrise, 1600 wide. The ground below it is the map's ground, so
 * the hero runs straight into the map with no seam. Road optional: the closing
 * band draws the same town without one.
 */
export const Skyline = memo(function Skyline({ road = true }: { road?: boolean }) {
  const far = v('n3');
  const mid = v('n2');
  const near = v('n0');
  return (
    <g>
      {/* The far town. */}
      <g opacity=".85">
        {[
          [0, 70, 90],
          [64, 90, 66],
          [146, 60, 118],
          [240, 84, 76],
          [420, 70, 104],
          [600, 96, 84],
          [716, 58, 128],
          [900, 90, 92],
          [1010, 64, 72],
          [1180, 72, 118],
          [1300, 100, 86],
          [1440, 70, 130],
          [1520, 90, 76],
        ].map(([x, w, h]) => (
          <rect key={x} x={x} y={300 - h!} width={w} height={h! + 100} fill={far} />
        ))}
      </g>
      {/* The temple's tower, on the skyline. */}
      <g transform="translate(330 300)" fill={mid}>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <rect key={i} x={-52 + i * 7} y={-24 - i * 24} width={104 - i * 14} height="25" />
        ))}
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <rect key={`w${i}`} x={-3} y={-18 - i * 24} width="6" height="12" fill={v('cta')} opacity=".7" />
        ))}
        <path d="M-12 -192H12L8 -210H-8Z" />
        <circle cy="-216" r="4" />
      </g>
      {/* The middle town: flat roofs and black tanks. */}
      <Tower x={40} w={120} h={84} tone={mid} lit={[[18, 20], [70, 44]]} />
      <RoofTank x={70} y={216} tone={near} />
      <Tower x={450} w={140} h={118} tone={mid} lit={[[20, 24], [62, 24], [104, 58], [20, 84]]} />
      <RoofTank x={480} y={182} tone={near} />
      <RoofTank x={540} y={182} tone={near} />
      <Tower x={640} w={96} h={70} tone={mid} lit={[[16, 26]]} />
      {/* A dome and its minaret. */}
      <g transform="translate(860 300)" fill={mid}>
        <rect x="-62" y="-54" width="124" height="60" />
        <path d="M-40 -54C-40 -92 -10 -100 0 -116C10 -100 40 -92 40 -54Z" />
        <rect x="74" y="-128" width="16" height="134" />
        <path d="M70 -128L82 -152L94 -128Z" />
      </g>
      <Tower x={1000} w={150} h={132} tone={mid} lit={[[22, 22], [66, 22], [110, 62], [22, 96], [66, 96]]} />
      <RoofTank x={1040} y={168} tone={near} />
      <Tower x={1230} w={120} h={78} tone={mid} lit={[[20, 28], [78, 28]]} />
      <RoofTank x={1300} y={222} tone={near} />
      <Tower x={1420} w={180} h={150} tone={mid} lit={[[30, 24], [90, 24], [138, 60], [30, 96], [90, 122]]} />

      {/* Coconut palms. */}
      <g style={{ color: 'inherit' }}>
        {[
          [196, 300, 2.5],
          [244, 300, 1.8],
          [770, 300, 2.3],
          [1176, 300, 2.7],
          [1386, 300, 2],
        ].map(([x, y, s]) => (
          <g key={x} transform={`translate(${x} ${y}) scale(${s})`} fill={near}>
            <path d="M-2 0C0 -14 -1 -28 3 -42L6 -42C3 -28 4 -14 3 0Z" />
            {[-150, -115, -70, -30, 10, 180].map((a) => (
              <path key={a} d="M0 0C10 -7 24 -7 34 3C22 0 12 1 0 0Z" transform={`translate(4 -42) rotate(${a + 20})`} />
            ))}
          </g>
        ))}
      </g>

      {/* The electric line, sagging from pole to pole, with its crows. */}
      <g fill="none" stroke={near} strokeWidth="2">
        <path d="M-20 214Q190 252 400 214T820 214T1240 214T1660 214" />
        <path d="M-20 226Q190 264 400 226T820 226T1240 226T1660 226" />
      </g>
      {[400, 820, 1240].map((x) => (
        <g key={x} fill={near}>
          <rect x={x - 3} y="204" width="6" height="110" />
          <rect x={x - 18} y="210" width="36" height="4" />
          <rect x={x - 18} y="222" width="36" height="4" />
        </g>
      ))}
      <g fill={near}>
        <path d="M584 233c4 -6 11 -6 13 -2l4 -2 -3 4c0 4 -3 5 -7 5l-5 4z" />
        <path d="M604 234c4 -6 11 -6 13 -2l4 -2 -3 4c0 4 -3 5 -7 5l-5 4z" />
        <path d="M1046 239c4 -6 11 -6 13 -2l4 -2 -3 4c0 4 -3 5 -7 5l-5 4z" />
      </g>

      {/* The ground, the same colour the map starts on. */}
      <path d="M-20 310C200 296 420 304 700 302S1300 296 1620 306V440H-20Z" fill={near} />

      {road ? (
        <g>
          <path d="M1680 366H560C430 366 330 372 330 440" fill="none" stroke={v('asphalt')} strokeWidth="30" />
          <path d="M1680 366H560C430 366 330 372 330 440" fill="none" stroke={v('road')} strokeWidth="26" />
          <path d="M1680 366H560C430 366 330 372 330 440" fill="none" stroke={v('cream')} strokeWidth="2.5" strokeDasharray="16 22" />
        </g>
      ) : null}
    </g>
  );
});

export { railAngle };
