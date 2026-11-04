'use client';

import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  useVelocity,
  type MotionValue,
} from 'framer-motion';
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Birds, Cloud, Kite, leafCloud, Leaves, Mango, Slate } from './art.tsx';
import { AskSign, HandInSign, KeepGoingSign, ReadSign, TrySign, WatchSign } from './signs.tsx';

/**
 * The big idea: you climb the tree. Scrolling down pushes the world down, so
 * the page rises from the soil, past a branch for each thing a course holds,
 * into the sun. The tree grows just ahead of you. Only transforms move, except
 * the branches, which draw.
 */

const STOPS: readonly { verb: string; line: string; Sign: ComponentType }[] = [
  { verb: 'Watch', line: 'Video lessons, wide or vertical, in a player that remembers where they stopped.', Sign: WatchSign },
  { verb: 'Read', line: 'Written lessons with headings, pictures and formulas. PDFs and slides to read or download.', Sign: ReadSign },
  { verb: 'Try', line: 'Quizzes with a pass mark, marked on the server. Go on, try this one.', Sign: TrySign },
  { verb: 'Hand in', line: 'Real work goes to a real teacher, who reads it and sends it back with a note.', Sign: HandInSign },
  { verb: 'Ask', line: 'Stuck? Ask right on the lesson. The teacher and other learners can answer.', Sign: AskSign },
  { verb: 'Keep going', line: 'My learning opens where they stopped, on the website and in the Learn app.', Sign: KeepGoingSign },
];

type Geo = {
  name: 'wide' | 'phone';
  H: number;
  scroll: number;
  V: number;
  base: number;
  top: number;
  stops: readonly number[];
  x: (y: number) => number;
  half: (t: number) => number;
};

const WIDE: Geo = {
  name: 'wide',
  H: 4640,
  scroll: 5000,
  V: 900,
  base: 4500,
  top: 300,
  stops: [3580, 3060, 2540, 2020, 1500, 980],
  x: (y) => 42 * Math.sin(y / 310) + 20 * Math.sin(y / 137),
  half: (t) => 74 - 62 * Math.pow(t, 0.72) + 120 * Math.pow(Math.max(0, 1 - t / 0.08), 2.4),
};

const PHONE: Geo = {
  name: 'phone',
  H: 5270,
  scroll: 5590,
  V: 812,
  base: 5150,
  top: 230,
  stops: [4060, 3420, 2780, 2140, 1500, 860],
  x: (y) => {
    const low = 30 + 8 * Math.sin(y / 210);
    if (y > 700) return low;
    const k = Math.min(1, (700 - y) / 420);
    return low + (168 - low) * (k * k * (3 - 2 * k));
  },
  half: (t) => 19 - 14 * Math.pow(t, 0.8) + 16 * Math.pow(Math.max(0, 1 - t / 0.04), 2),
};

/** Where a height on the tree reaches the growing tip, just under the top of the screen. */
const arrives = (g: Geo, y: number) => Math.max(0, Math.min(1, 1 - (y - g.V * 0.2) / (g.H - g.V)));

function trunkPath(g: Geo): string {
  const left: string[] = [];
  const right: string[] = [];
  const steps = 110;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = g.base + (g.top - g.base) * t;
    const cx = g.x(y);
    const w = g.half(t);
    const nick = Math.sin(i * 2.3) * 1.2;
    left.push(`${(cx - w + nick).toFixed(1)} ${y.toFixed(1)}`);
    right.unshift(`${(cx + w + nick * 0.6).toFixed(1)} ${y.toFixed(1)}`);
  }
  return `M${left.join('L')}L${right.join('L')}Z`;
}

export function Climb() {
  return (
    <section aria-label="What a course on Learn holds, drawn as a tree you climb">
      <noscript>
        <style>{'.lc-wrap{height:auto!important}.lc-stage{position:static!important;height:auto!important}'}</style>
      </noscript>
      <div className="hidden lg:block">
        <Scene g={WIDE} />
      </div>
      <div className="lg:hidden">
        <Scene g={PHONE} />
      </div>
    </section>
  );
}

function Scene({ g }: { g: Geo }) {
  const reduceRaw = useReducedMotion();
  const [finished, setFinished] = useState(false);
  useEffect(() => setFinished(!!reduceRaw), [reduceRaw]);

  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: wrap, offset: ['start start', 'end end'] });
  const whole = useMotionValue(1);
  const p = finished ? whole : scrollYProgress;

  const view = useMotionValue(g.V);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const read = () => view.set(el.offsetHeight || g.V);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [g.V, view]);

  // Soil first: at the start the world's foot is on screen, at the end its crown.
  const worldY = useTransform([p, view], ([q, v]) => (finished ? 0 : -(g.H - (v as number)) * (1 - (q as number))));

  // Clouds and the kite drift at their own pace, so the sky has depth.
  const drift = useTransform(p, [0, 1], finished ? [0, 0] : [260, -160]);

  // The hanging boards swing with the speed of the climb.
  const speed = useVelocity(p);
  const swing = useSpring(
    useTransform(speed, [-0.5, 0.5], [-5, 5]),
    { stiffness: 110, damping: 7, mass: 0.7 },
  );

  // The trunk is unveiled from the ground up, always a little ahead of you.
  const reveal = useTransform([p, view], ([q, v]) =>
    finished ? 0 : Math.max(0, (g.H - (v as number)) * (1 - (q as number)) + (v as number) * 0.27),
  );
  const unreveal = useTransform(reveal, (r) => -r);
  const tipY = useTransform(reveal, (r) => Math.max(g.top, r));
  const tipX = useTransform(tipY, (y) => g.x(y));
  const tipHalf = useTransform(tipY, (y) => g.half((g.base - y) / (g.base - g.top)) + 0.5);

  const trunk = useMemo(() => trunkPath(g), [g]);
  const sky = `linear-gradient(to bottom, var(--cta) 0, var(--cta) ${g.stops[5]! + 160}px, var(--highlight) ${g.stops[3]!}px, var(--mint) ${g.stops[1]!}px, var(--background) ${g.H - 700}px)`;
  const wide = g.name === 'wide';
  const svgProps = wide
    ? { viewBox: `-1400 0 2800 ${g.H}`, width: 2800, style: { marginLeft: -1400, left: '50%' } }
    : { viewBox: `0 0 1000 ${g.H}`, width: 1000, style: { left: 0 } };

  return (
    <div ref={wrap} className="lc-wrap relative" style={{ height: finished ? 'auto' : g.scroll }}>
      <div
        ref={stage}
        className="lc-stage relative overflow-hidden"
        style={finished ? { height: g.H } : { position: 'sticky', top: 0, height: '100svh' }}
      >
        <motion.div className="rv absolute inset-x-0 top-0" style={{ height: g.H, y: worldY, background: sky }}>
          {/* The sky: rings of sun, clouds, a kite. */}
          <svg aria-hidden="true" height={g.H} className="pointer-events-none absolute top-0 overflow-visible" {...svgProps}>
            <Sun g={g} />
          </svg>
          <motion.svg aria-hidden="true" height={g.H} className="pointer-events-none absolute top-0 overflow-visible" {...svgProps} style={{ ...svgProps.style, y: drift }}>
            <Sky g={g} />
          </motion.svg>

          {/* The branches and their leaves. */}
          <svg aria-hidden="true" height={g.H} className="pointer-events-none absolute top-0 overflow-visible" {...svgProps}>
            {g.stops.map((y, i) => (
              <Bough key={y} g={g} y={y} i={i} p={p} />
            ))}
          </svg>

          {/* The trunk, unveiled by two opposite moves so nothing but a transform runs. */}
          <motion.div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden" style={{ height: g.H, y: reveal }}>
            <motion.div className="relative" style={{ height: g.H, y: unreveal }}>
              <svg height={g.H} className="absolute top-0" {...svgProps}>
                <path d={trunk} fill="var(--ink)" />
                <Bark g={g} />
              </svg>
            </motion.div>
          </motion.div>

          {/* The growing tip that stays just above you. */}
          <svg aria-hidden="true" height={g.H} className="pointer-events-none absolute top-0 overflow-visible" {...svgProps}>
            <motion.g style={{ x: tipX, y: tipY }}>
              <motion.path d="M-1 8C-1-30-.5-70-.12-112H.12C.5-70 1-30 1 8Z" fill="var(--ink)" style={{ scaleX: tipHalf, transformOrigin: '0px 0px', transformBox: 'view-box' }} />
              <g transform="translate(0 -106)">
                <Sprig wide={wide} />
              </g>
            </motion.g>
            <Crown g={g} p={p} />
            <Ground g={g} />
            {wide ? <UpArrow y={g.H} /> : null}
          </svg>

          <Intro g={g} />

          {STOPS.map((stop, i) => (
            <Stop key={stop.verb} g={g} i={i} stop={stop} p={p} swing={swing} />
          ))}
        </motion.div>
      </div>
    </div>
  );
}

function Sun({ g }: { g: Geo }) {
  const wide = g.name === 'wide';
  const cx = wide ? 0 : 190;
  const cy = wide ? -60 : -30;
  const k = wide ? 1 : 0.52;
  return (
    <g>
      {[880, 680, 480].map((r, i) => (
        <circle key={r} cx={cx} cy={cy} r={r * k} fill="white" opacity={0.14 + i * 0.05} />
      ))}
    </g>
  );
}

function Sky({ g }: { g: Geo }) {
  if (g.name === 'phone') {
    return (
      <g>
        <Cloud x={300} y={3540} s={0.62} />
        <Cloud x={70} y={3090} s={0.4} opacity={0.75} />
        <Cloud x={340} y={2540} s={0.5} opacity={0.8} />
        <Cloud x={320} y={1560} s={0.44} opacity={0.7} />
        <Birds x={250} y={1130} s={0.7} />
      </g>
    );
  }
  return (
    <g>
      <Cloud x={-560} y={3440} s={1.3} />
      <Cloud x={760} y={3220} s={1.1} opacity={0.85} />
      <Cloud x={-880} y={2880} s={1.5} opacity={0.8} />
      <Cloud x={640} y={2350} s={0.9} opacity={0.75} />
      <Kite x={-640} y={2470} s={1.05} />
      <Cloud x={-700} y={1960} s={1.1} opacity={0.65} />
      <Birds x={660} y={1740} s={1.2} />
      <Cloud x={820} y={1400} s={1.2} opacity={0.5} />
      <Birds x={-720} y={1240} />
    </g>
  );
}

function Bark({ g }: { g: Geo }) {
  const lines = useMemo(() => {
    const out: string[] = [];
    const wide = g.name === 'wide';
    const count = wide ? 34 : 26;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const y = g.base + (g.top - g.base) * t;
      const cx = g.x(y);
      const w = g.half(t);
      const off = Math.sin(i * 2.7) * w * 0.55;
      const len = wide ? 54 : 34;
      out.push(`M${(cx + off).toFixed(1)} ${y.toFixed(1)}q${(Math.cos(i) * 5).toFixed(1)} ${(-len / 2).toFixed(1)} ${(Math.sin(i) * 3).toFixed(1)} ${(-len).toFixed(1)}`);
    }
    return out;
  }, [g]);
  return (
    <g fill="none" stroke="var(--primary)" strokeWidth={g.name === 'wide' ? 3.5 : 2} strokeLinecap="round">
      {lines.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </g>
  );
}

function Sprig({ wide }: { wide: boolean }) {
  const s = wide ? 1.1 : 0.7;
  return (
    <g transform={`scale(${s})`}>
      <path d="M0 12C0 0 0-8 0-24" fill="none" stroke="var(--ink)" strokeWidth={wide ? 7 : 6} strokeLinecap="round" />
      <path d="M0 0C7-9 22-13 38-8 46-5 53-2 60 0 53 3 46 6 38 8 22 13 7 9 0 0Z" transform="translate(0 -22) rotate(-38)" fill="var(--hero-to)" />
      <path d="M0 0C7-9 22-13 38-8 46-5 53-2 60 0 53 3 46 6 38 8 22 13 7 9 0 0Z" transform="translate(0 -22) rotate(-142)" fill="var(--primary)" />
      <path d="M0 0C7-9 22-13 38-8 46-5 53-2 60 0 53 3 46 6 38 8 22 13 7 9 0 0Z" transform="translate(0 -22) rotate(-92)" fill="color-mix(in oklab, var(--hero-to) 66%, var(--cta))" />
    </g>
  );
}

function Bough({ g, y, i, p }: { g: Geo; y: number; i: number; p: MotionValue<number> }) {
  const start = arrives(g, y);
  const stretch = g.name === 'wide' ? 0.095 : 0.075;
  const pathLength = useTransform(p, [start, start + stretch], [0, 1]);
  const shown = useTransform(p, [start, start + 0.004], [0, 1]);
  const fork = useTransform(p, [start + stretch * 0.45, start + stretch * 1.1], [0, 1]);
  const scale = useTransform(p, [start + stretch * 0.5, start + stretch * 1.2], [0.2, 1]);
  const opacity = useTransform(p, [start + stretch * 0.5, start + stretch * 0.8], [0, 1]);
  const rx = g.x(y);
  const s = i % 2 === 0 ? 1 : -1;

  const art = useMemo(() => {
    if (g.name === 'phone') {
      return {
        main: `M${rx} ${y}C${rx + 60} ${y + 4} ${rx + 130} ${y - 26} ${rx + 306} ${y - 34}`,
        forked: `M${rx + 120} ${y - 18}C${rx + 150} ${y - 44} ${rx + 176} ${y - 70} ${rx + 214} ${y - 96}`,
        width: 12,
        leaves: [...leafCloud(rx + 226, y - 92, 116, 54, 44, 300 + i, [0, 1, 2, 3, 4], 0.78), ...leafCloud(rx + 290, y - 38, 62, 32, 18, 340 + i, [1, 2, 3, 4], 0.7)],
        mangoes: [
          { x: rx + 300, y: y - 34, s: 0.62, stem: 16 },
          { x: rx + 190, y: y - 26, s: 0.52, stem: 12 },
        ],
      };
    }
    const X = (n: number) => s * n;
    return {
      main: `M${rx} ${y}C${X(160)} ${y + 8} ${X(320)} ${y - 58} ${X(610)} ${y - 66}`,
      forked: `M${X(310)} ${y - 44}C${X(370)} ${y - 80} ${X(430)} ${y - 110} ${X(500)} ${y - 150}`,
      twig: `M${rx} ${y - 54}C${X(-80)} ${y - 84} ${X(-170)} ${y - 118} ${X(-250)} ${y - 176}`,
      width: 22,
      leaves: [
        ...leafCloud(X(460), y - 122, 200, 66, 84, 200 + i, [0, 1, 2, 3, 4], 1.1),
        ...leafCloud(X(640), y - 88, 110, 60, 40, 240 + i, [1, 2, 3, 4], 1.1),
        ...leafCloud(X(-250), y - 186, 104, 50, 34, 270 + i, [0, 1, 2, 3, 4], 1.02),
      ],
      mangoes: [
        { x: X(620), y: y - 66, s: 1.05, stem: 24 },
        { x: X(676), y: y - 90, s: 0.86, stem: 22 },
        { x: X(-246), y: y - 172, s: 0.9, stem: 22 },
      ],
    };
  }, [g, rx, s, y, i]);

  return (
    <g>
      <motion.path d={art.main} fill="none" stroke="var(--ink)" strokeWidth={art.width} strokeLinecap="round" style={{ pathLength, opacity: shown }} />
      <motion.path d={art.forked} fill="none" stroke="var(--ink)" strokeWidth={art.width * 0.55} strokeLinecap="round" style={{ pathLength: fork, opacity: shown }} />
      {'twig' in art && art.twig ? (
        <motion.path d={art.twig} fill="none" stroke="var(--ink)" strokeWidth={art.width * 0.55} strokeLinecap="round" style={{ pathLength: fork, opacity: shown }} />
      ) : null}
      <motion.g style={{ scale, opacity }}>
        <Leaves items={art.leaves} />
      </motion.g>
      <motion.g style={{ scale, opacity }}>
        {art.mangoes.map((m) => (
          <Mango key={`${m.x}-${m.y}`} {...m} />
        ))}
      </motion.g>
    </g>
  );
}

function Crown({ g, p }: { g: Geo; p: MotionValue<number> }) {
  const wide = g.name === 'wide';
  const start = arrives(g, 800);
  const scale = useTransform(p, [start, start + 0.13], [0.82, 1]);
  const art = useMemo(() => {
    const blobs = wide
      ? ([
          [0, 260, 420, 190],
          [-400, 400, 320, 180],
          [400, 400, 320, 180],
          [-700, 540, 240, 130],
          [700, 540, 240, 130],
          [-180, 560, 300, 130],
          [220, 560, 300, 130],
        ] as const)
      : ([
          [170, 190, 170, 110],
          [60, 320, 130, 90],
          [290, 320, 130, 90],
          [170, 410, 170, 70],
        ] as const);
    const k = wide ? 1 : 0.8;
    const n = wide ? 1 : 0.42;
    return {
      blobs,
      back: blobs.flatMap(([x, y, rx, ry], i) => leafCloud(x, y, rx, ry, Math.round(150 * n), 400 + i, [0, 0, 1, 1, 2], 1.3 * k)),
      front: blobs.flatMap(([x, y, rx, ry], i) => leafCloud(x, y - 14, rx * 0.95, ry * 0.92, Math.round(120 * n), 500 + i, [1, 2, 2, 3, 4], 1.26 * k)),
      mangoes: wide
        ? [
            [-600, 520], [-430, 340], [-270, 500], [-120, 240], [60, 450], [190, 200], [330, 500], [500, 340], [640, 520], [-20, 620],
            [-500, 590], [420, 610],
          ]
        : [
            [60, 340], [130, 210], [230, 280], [300, 370], [160, 430],
          ],
    };
  }, [wide]);

  return (
    <motion.g style={{ scale, transformBox: 'fill-box', transformOrigin: '50% 100%' }}>
      {wide ? (
        <g fill="none" stroke="var(--ink)" strokeLinecap="round">
          <path d="M-8 860C-100 720-260 620-620 560" strokeWidth={26} />
          <path d="M-8 860C110 720 260 620 620 560" strokeWidth={26} />
          <path d="M-14 700C-40 560-60 420-40 260" strokeWidth={20} />
          <path d="M-20 640C60 520 180 400 300 340" strokeWidth={18} />
          <path d="M-30 660C-120 520-230 420-340 360" strokeWidth={18} />
        </g>
      ) : (
        <g fill="none" stroke="var(--ink)" strokeLinecap="round">
          <path d="M168 500C120 440 80 400 40 350" strokeWidth={10} />
          <path d="M168 480C220 430 260 400 310 350" strokeWidth={10} />
        </g>
      )}
      {art.blobs.map(([x, y, rx, ry], i) => (
        <ellipse key={i} cx={x} cy={y} rx={rx * 0.84} ry={ry * 0.76} fill="var(--ink)" />
      ))}
      <Leaves items={art.back} />
      <Leaves items={art.front} />
      {art.mangoes.map(([x, y]) => (
        <Mango key={`${x}-${y}`} x={x!} y={y!} s={wide ? 1.14 : 0.72} stem={wide ? 22 : 16} />
      ))}
    </motion.g>
  );
}

function Ground({ g }: { g: Geo }) {
  const wide = g.name === 'wide';
  const H = g.H;
  if (!wide) {
    return (
      <g>
        <path d={`M-600 ${H - 170}C-100 ${H - 240} 150 ${H - 210} 420 ${H - 150}S900 ${H - 200} 1600 ${H - 170}V${H}H-600Z`} fill="var(--hero-to)" />
        <path d={`M-600 ${H - 110}C-100 ${H - 160} 200 ${H - 120} 500 ${H - 100}S1000 ${H - 130} 1600 ${H - 100}V${H}H-600Z`} fill="var(--primary)" />
        <path d={`M-600 ${H - 50}C0 ${H - 80} 300 ${H - 50} 700 ${H - 60}S1200 ${H - 70} 1600 ${H - 50}V${H}H-600Z`} fill="var(--ink)" />
        <Slate x={174} y={H - 112} s={0.72} />
      </g>
    );
  }
  return (
    <g>
      <path d={`M-4000 ${H - 310}C-1000 ${H - 330} -700 ${H - 420} -320 ${H - 360}S400 ${H - 250} 800 ${H - 340}S1400 ${H - 330} 4000 ${H - 310}V${H}H-4000Z`} fill="var(--hero-to)" />
      <path d={`M-4000 ${H - 220}C-1200 ${H - 240} -500 ${H - 260} -100 ${H - 210}S800 ${H - 190} 4000 ${H - 240}V${H}H-4000Z`} fill="var(--primary)" />
      <path d={`M-4000 ${H - 110}C-900 ${H - 130} -300 ${H - 140} 200 ${H - 110}S1000 ${H - 120} 4000 ${H - 110}V${H}H-4000Z`} fill="var(--ink)" />
      <Slate x={250} y={H - 196} s={1.2} />
    </g>
  );
}

/** Pencilled beside the trunk: the one thing the visitor has to be told. */
function UpArrow({ y }: { y: number }) {
  return (
    <g fill="none" stroke="var(--ink)" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
      <path d={`M300 ${y - 440}C420 ${y - 480} 420 ${y - 600} 300 ${y - 690}`} strokeDasharray="2 15" />
      <path d={`M298 ${y - 646}L292 ${y - 696}L342 ${y - 690}`} />
    </g>
  );
}

function Intro({ g }: { g: Geo }) {
  const wide = g.name === 'wide';
  return (
    <div
      className="absolute"
      style={wide ? { top: g.H - 790, left: 'max(32px, calc(50% - 640px))', width: 'min(600px, calc(50% - 110px))' } : { top: g.H - 700, left: 60, right: 14 }}
    >
      <h2 className="learn-big text-ink" style={{ fontSize: wide ? 'clamp(3.2rem, 5.4vw, 5.1rem)' : '3.1rem' }}>
        Keep scrolling. <span className="block font-serif font-normal italic tracking-[-0.02em] text-primary">You are going up.</span>
      </h2>
      <p className="mt-3 max-w-[26em] text-[15px] leading-snug text-ink/85 lg:mt-5 lg:text-[19px]">
        This tree is a course on Learn. Every branch is something your child gets to do.
      </p>
    </div>
  );
}

function Stop({
  g,
  i,
  stop,
  p,
  swing,
}: {
  g: Geo;
  i: number;
  stop: (typeof STOPS)[number];
  p: MotionValue<number>;
  swing: MotionValue<number>;
}) {
  const y = g.stops[i]!;
  const wide = g.name === 'wide';
  const s = i % 2 === 0 ? 1 : -1;
  const start = arrives(g, y);
  const opacity = useTransform(p, [start - 0.02, start + 0.025], [0, 1]);
  const lift = useTransform(p, [start - 0.02, start + 0.04], [-30, 0]);
  const { Sign, verb, line } = stop;

  const copy: ReactNode = (
    <>
      <h3 className="learn-big text-ink" style={{ fontSize: wide ? 'clamp(4.2rem, 8vw, 7.4rem)' : '3.5rem' }}>
        {verb}
      </h3>
      <p className="mt-2 max-w-[24em] text-[15px] leading-snug text-ink/85 lg:mt-3 lg:text-[19px] lg:leading-[1.35]">{line}</p>
    </>
  );

  const board = (
    <motion.div className="rv relative" style={{ rotate: swing, transformOrigin: '50% -80px', opacity, y: lift }}>
      {/* Two ropes: the branch rises as it leaves the trunk, so the outer rope is the long one. */}
      <span aria-hidden="true" className="absolute left-[12%] w-[3px] rounded-full bg-ink" style={{ top: wide ? (s > 0 ? -36 : -84) : -50, height: wide ? (s > 0 ? 38 : 86) : 52 }} />
      <span aria-hidden="true" className="absolute right-[12%] w-[3px] rounded-full bg-ink" style={{ top: wide ? (s > 0 ? -84 : -36) : -84, height: wide ? (s > 0 ? 86 : 38) : 86 }} />
      <div className="learn-lift rounded-[26px] border-[3px] border-ink bg-card p-3.5 lg:p-4">
        <Sign />
      </div>
    </motion.div>
  );

  if (wide) {
    return (
      <>
        <motion.div
          className="rv absolute"
          style={{
            opacity,
            top: y + 18,
            width: 'min(480px, calc(50vw - 130px))',
            ...(s > 0 ? { right: 'calc(50% + 110px)', textAlign: 'right' as const } : { left: 'calc(50% + 110px)' }),
          }}
        >
          <div className={s > 0 ? 'flex flex-col items-end' : ''}>{copy}</div>
        </motion.div>
        <div
          className="absolute"
          style={{
            top: y + 22,
            width: 'min(420px, calc(50vw - 140px))',
            ...(s > 0 ? { left: 'calc(50% + 120px)' } : { right: 'calc(50% + 120px)' }),
          }}
        >
          {board}
        </div>
      </>
    );
  }
  return (
    // The board hangs straight from the branch, and the words sit under it, so no rope crosses them.
    <div className="absolute flex max-w-[340px] flex-col-reverse" style={{ top: y + 4, left: 66, right: 14 }}>
      <motion.div className="rv mt-3" style={{ opacity }}>
        {copy}
      </motion.div>
      <div className="mt-[44px]">{board}</div>
    </div>
  );
}
