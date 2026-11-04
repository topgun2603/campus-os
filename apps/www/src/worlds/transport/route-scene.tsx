'use client';

import { AnimatePresence, motion, useMotionValueEvent, useScroll, useSpring, useTransform, type MotionValue } from 'framer-motion';
import { Check } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Phone } from '../../ui/devices.tsx';
import { AutoRickshaw, BanyanArt, BusTop, GateArt, MapGround, OverheadTankArt, railAngle, SchoolArt, StopDot, StopPlate, TeaStallArt, TempleTankArt } from './art.tsx';
import { useCalm } from './bits.tsx';
import { BusAnswer, ParentScreen } from './parent-phone.tsx';
import { BEATS, CHILD_STOP, RAIL, ROUTE_CODE, ROUTE_D, shareAt, STOPS, timeText, viewAt, WAITS, type View } from './route.ts';

const useIsoLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Re-renders only when something on screen would read differently. */
function useRouteView(progress: MotionValue<number>, finished: boolean): View {
  const [view, setView] = useState<View>(() => viewAt(finished ? 1 : 0));
  const last = useRef(JSON.stringify(view));
  const update = useCallback((p: number) => {
    const next = viewAt(p);
    const key = JSON.stringify(next);
    if (key !== last.current) {
      last.current = key;
      setView(next);
    }
  }, []);
  useIsoLayout(() => {
    update(finished ? 1 : progress.get());
  }, [finished, progress, update]);
  useMotionValueEvent(progress, 'change', (p) => {
    if (!finished) update(p);
  });
  return view;
}

const gateAngle = (p: number) => {
  const w = WAITS[2]!;
  const down = 0;
  const up = -62;
  if (p < w.from - 0.02 || p > w.to + 0.01) return up;
  if (p < w.from) return up + ((p - (w.from - 0.02)) / 0.02) * (down - up);
  if (p > w.to - 0.01) return down + ((p - (w.to - 0.01)) / 0.02) * (up - down);
  return down;
};

/** How far along the rail the train is, in map units from the far right. */
const trainAt = (p: number) => {
  const w = WAITS[2]!;
  const t = (p - w.from) / (w.to - w.from);
  return Math.max(0, Math.min(1, t)) * 3100;
};

function Train() {
  const coach = (x: number, key: number) => (
    <g key={key} transform={`translate(${x} 0)`}>
      <rect x="0" y="-13" width="118" height="26" rx="4" fill="var(--cover0-from)" />
      <rect x="0" y="-13" width="118" height="5" fill="var(--cream)" />
      {[10, 34, 58, 82].map((wx) => (
        <rect key={wx} x={wx} y="-4" width="16" height="12" rx="1.5" fill="var(--cta)" opacity=".9" />
      ))}
    </g>
  );
  return (
    <g>
      <path d="M44 13V-8C44 -11 40 -13 36 -13H4V13Z" fill="var(--rose)" />
      <rect x="16" y="-8" width="20" height="10" rx="2" fill="var(--n0)" />
      {[0, 1, 2, 3, 4, 5].map((i) => coach(-118 - i * 124, i))}
    </g>
  );
}

function Stamp() {
  return (
    <span className="sign-small grid h-10 min-w-12 place-items-center rounded-[8px] bg-cta px-2 text-[26px] text-cta-foreground">{ROUTE_CODE}</span>
  );
}

/* ------------------------------------------------- the laptop: the map */

function DesktopScene({ reduce }: { reduce: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const roadRef = useRef<SVGPathElement>(null);
  const busRef = useRef<SVGGElement>(null);
  const flagRef = useRef<SVGGElement>(null);
  const trainRef = useRef<SVGGElement>(null);
  const armRef = useRef<SVGGElement | null>(null);

  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const smooth = useSpring(scrollYProgress, { stiffness: 110, damping: 28, restDelta: 0.0004 });
  const draw = useTransform(smooth, (p) => shareAt(p));
  const view = useRouteView(smooth, reduce);

  const place = useCallback((p: number) => {
    const road = roadRef.current;
    const bus = busRef.current;
    if (!road || !bus) return;
    const total = road.getTotalLength();
    const at = shareAt(p) * total;
    const here = road.getPointAtLength(at);
    const ahead = road.getPointAtLength(Math.min(total, at + 4));
    const back = road.getPointAtLength(Math.max(0, at - 4));
    const angle = (Math.atan2(ahead.y - back.y, ahead.x - back.x) * 180) / Math.PI;
    bus.setAttribute('transform', `translate(${here.x.toFixed(1)} ${here.y.toFixed(1)}) rotate(${angle.toFixed(1)})`);
    flagRef.current?.setAttribute('transform', `translate(${here.x.toFixed(1)} ${here.y.toFixed(1)})`);
    trainRef.current?.setAttribute('transform', `translate(${RAIL.from[0]} ${RAIL.from[1]}) rotate(${railAngle}) translate(${trainAt(p).toFixed(1)} 0)`);
    const gate = armRef.current;
    if (gate) gate.setAttribute('transform', `translate(0 -34) rotate(${gateAngle(p).toFixed(1)})`);
  }, []);

  useIsoLayout(() => place(reduce ? 1 : smooth.get()), [place, reduce, smooth]);
  useMotionValueEvent(smooth, 'change', (p) => {
    if (!reduce) place(p);
  });

  const beat = BEATS[view.beat]!;
  const signal = STOPS[5]!;
  const childPlate = view.reached <= CHILD_STOP && view.beat !== CHILD_STOP;

  return (
    <div ref={ref} className={reduce ? 'relative hidden xl:block' : 'relative hidden h-[820vh] xl:block'}>
      <div className="sticky top-0 h-dvh overflow-hidden" style={{ background: 'var(--n0)' }}>
        <svg
          role="img"
          aria-label="An illustrated map of an Indian neighbourhood at dawn. Route 14 runs from the auto stand past a tea stall, over a railway crossing, round a temple tank and a big banyan, past the overhead tank and on to the school gate. An orange bus follows it as you scroll."
          viewBox="0 -30 1600 1000"
          preserveAspectRatio="xMinYMin slice"
          className="absolute inset-0 size-full"
        >
          <MapGround />

          {/* The patch with no signal, behind the overhead tank. */}
          <motion.g animate={{ opacity: view.stale ? 1 : 0 }} initial={false}>
            <circle cx={signal.at[0]} cy={signal.at[1] - 20} r="128" fill="var(--n0)" opacity=".62" />
            <circle cx={signal.at[0]} cy={signal.at[1] - 20} r="128" fill="none" stroke="var(--highlight)" strokeWidth="2" strokeDasharray="4 10" />
          </motion.g>

          {/* The road not yet taken, then the road taken. */}
          <path id="route-14-line" ref={roadRef} d={ROUTE_D} fill="none" stroke="var(--cream)" strokeOpacity=".55" strokeWidth="3" strokeDasharray="2 12" strokeLinecap="round" />
          <motion.path d={ROUTE_D} fill="none" stroke="var(--cta)" strokeOpacity=".26" strokeWidth="26" strokeLinecap="round" style={{ pathLength: reduce ? 1 : draw }} />
          <motion.path d={ROUTE_D} fill="none" stroke="var(--cta)" strokeWidth="9" strokeLinecap="round" style={{ pathLength: reduce ? 1 : draw }} />

          {/* The train crosses, the gate holds the bus. */}
          <g ref={trainRef}>
            <Train />
          </g>
          <g transform={`translate(${RAIL.crossing[0] - 32} ${RAIL.crossing[1] - 6})`}>
            <GateArt
              arm={62}
              signalRed={view.gateDown}
              armRef={(el) => {
                armRef.current = el;
              }}
            />
          </g>

          {STOPS.map((_, i) => (
            <StopDot key={i} i={i} passed={view.reached > i} here={view.reached === i + 1} />
          ))}
          <AnimatePresence initial={false}>
            <StopPlate key={view.beat} i={view.beat} passed={view.reached > view.beat} mine={view.beat === CHILD_STOP} />
            {childPlate ? <StopPlate key="child" i={CHILD_STOP} passed={false} mine /> : null}
          </AnimatePresence>

          <g ref={busRef}>
            <BusTop />
          </g>
          <g ref={flagRef}>
            <g transform="translate(0 -34)">
              <path d="M-19 -14H19V10H5L0 17L-5 10H-19Z" fill="var(--n0)" stroke="var(--cta)" strokeWidth="2" />
              <text y="4" textAnchor="middle" fontSize="17" fontWeight="800" fill="var(--cta)" style={{ fontFamily: 'var(--font-display)' }}>
                {ROUTE_CODE}
              </text>
            </g>
          </g>
        </svg>

        {/* One calm column: words on some stops, the parent's phone on others. Never both. */}
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-[56vw] right-0"
          style={{ background: 'linear-gradient(to right, transparent 0, var(--n0) 7vw)' }}
        />
        <div className="absolute inset-y-0 left-[60vw] right-0 grid place-items-center pb-6 pt-[84px] text-white">
          <AnimatePresence mode="wait" initial={false}>
            {beat.phone ? (
              <motion.div key="phone" className="flex flex-col items-center" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={{ duration: 0.35 }}>
                <div className="mb-5 w-[min(30vw,400px)] text-center">
                  <h3 className="sign-type text-[clamp(30px,2.9vw,42px)] text-cta">{beat.title}</h3>
                  <p className="mt-2 hidden text-[17px] leading-snug text-white/90 [@media(min-height:800px)]:block">{beat.short}</p>
                </div>
                <Phone
                  className="h-[min(calc(100dvh-180px),640px)] w-auto [@media(min-height:800px)]:h-[min(calc(100dvh-260px),640px)]"
                  label="A parent's Bus tab, following the route as you scroll: minutes to the stop, then the child on the bus, then dropped."
                >
                  <ParentScreen view={view} />
                </Phone>
              </motion.div>
            ) : (
              <motion.div key={`words${view.beat}`} className="w-[min(30vw,440px)]" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={{ duration: 0.35 }}>
                <div className="flex items-center gap-3">
                  <Stamp />
                  <p className="font-mono text-[13px] leading-tight text-white/85">
                    Morning run
                    <br />
                    To school
                  </p>
                </div>
                <p className="sign-type tabular mt-6 text-[clamp(104px,11vw,168px)] text-white" aria-hidden="true">
                  {view.clock}
                </p>
                <h3 className="sign-type mt-6 text-[clamp(34px,3.3vw,48px)] text-cta">{beat.title}</h3>
                <p className="mt-4 text-[clamp(17px,1.4vw,20px)] leading-snug text-white/90">{beat.body}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------- a phone: a strip of stops */

const VIGNETTES: readonly { box: string; art: ReactNode }[] = [
  {
    box: '-140 -60 280 90',
    art: (
      <>
        <AutoRickshaw x={-92} y={4} />
        <AutoRickshaw x={-30} y={8} />
        <AutoRickshaw x={38} y={4} />
        <AutoRickshaw x={100} y={8} flip />
      </>
    ),
  },
  { box: '-100 -68 200 110', art: <TeaStallArt /> },
  {
    box: '-120 -96 240 124',
    art: (
      <g>
        <rect x="-160" y="6" width="320" height="16" fill="var(--n1)" />
        <rect x="-160" y="9" width="320" height="2" fill="var(--stone)" />
        <rect x="-160" y="17" width="320" height="2" fill="var(--stone)" />
        <GateArt armAngle={0} />
      </g>
    ),
  },
  { box: '-84 -94 240 164', art: <TempleTankArt /> },
  { box: '-104 -92 208 160', art: <BanyanArt /> },
  { box: '-60 -66 120 126', art: <OverheadTankArt /> },
  { box: '-120 -130 240 158', art: <SchoolArt /> },
];

function PhoneStrip({ reduce }: { reduce: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 62%', 'end 62%'] });
  const smooth = useSpring(scrollYProgress, { stiffness: 140, damping: 30, restDelta: 0.0005 });
  const n = STOPS.length;
  const p = useTransform(
    smooth,
    STOPS.flatMap((_, i) => [i / n + 0.02, (i + 1) / n - 0.02]),
    WAITS.flatMap((w) => [w.from + 0.001, w.to - 0.001]),
  );
  const view = useRouteView(p, reduce);

  return (
    <div className="relative pb-10 xl:hidden" style={{ background: 'var(--n0)' }}>
      <div className="sticky top-0 z-20 px-4 pb-3 pt-[80px] sm:mx-auto sm:max-w-[560px]" style={{ background: 'linear-gradient(to bottom, var(--n0) 88%, transparent)' }}>
        <div className="flex items-center justify-between px-1 pb-2 text-white">
          <span className="flex items-center gap-2 text-[13px] font-medium">
            <span className="sign-small grid h-7 min-w-9 place-items-center rounded-[6px] bg-cta px-1.5 text-[17px] text-cta-foreground">{ROUTE_CODE}</span>
            A parent’s Bus tab
          </span>
          <span className="sign-small tabular text-[30px]">{view.clock}</span>
        </div>
        <BusAnswer view={view} compact />
      </div>

      <div ref={ref} className="relative mt-8 sm:mx-auto sm:max-w-[560px]">
        {/* The road, running down the left, and the bus staying with the reader. */}
        <div aria-hidden="true" className="absolute inset-y-0 left-4 w-10 rounded-full" style={{ background: 'var(--road)' }}>
          <div className="road-paint absolute inset-y-0 left-1/2 w-[3px] -translate-x-1/2 opacity-60" />
          <motion.div className="absolute inset-x-[13px] top-0 h-full origin-top rounded-full bg-cta" style={reduce ? undefined : { scaleY: scrollYProgress }} />
          <div className="sticky top-[62dvh] z-10 h-0">
            <svg viewBox="-20 -40 40 80" className="absolute -left-1 -top-[46px] h-[92px] w-12">
              <g transform="rotate(90)">
                <BusTop />
              </g>
            </svg>
          </div>
        </div>

        <ol className="space-y-5 pl-[72px] pr-4">
          {STOPS.map((s, i) => {
            const passed = view.reached > i;
            const v = VIGNETTES[i]!;
            return (
              <li key={s.name} className="flex min-h-[86dvh] flex-col justify-center" style={{ paddingTop: i === 0 ? '22dvh' : undefined }}>
                <article>
                  <p className={passed ? 'inline-flex items-center gap-2 rounded-[8px] bg-cta px-3 py-1.5 text-cta-foreground' : 'road-sign inline-flex items-center gap-2 rounded-[8px] px-3 py-1.5'}>
                    {passed ? <Check className="size-4" strokeWidth={3} aria-hidden="true" /> : null}
                    <span className="font-display text-[15px] font-bold">{s.name}</span>
                    <span className="tabular font-mono text-[12px]">{timeText(s.clock)}</span>
                  </p>
                  <svg aria-hidden="true" viewBox={v.box} className="mt-4 h-auto max-h-[28dvh] w-full">
                    {v.art}
                  </svg>
                  <h3 className="sign-small mt-3 text-[34px] text-white">{BEATS[i]!.title}</h3>
                  <p className="mt-2 text-[16px] leading-snug text-white/90">{BEATS[i]!.body}</p>
                </article>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

export function RouteScene() {
  const reduce = useCalm();
  return (
    <section id="route-14" aria-label="Route 14, from the auto stand to the school gate">
      <h2 className="sr-only">Ride route 14 with one parent’s phone</h2>
      <ol className={reduce ? 'hidden xl:block page-wrap space-y-2 py-8 text-white' : 'sr-only'} style={reduce ? { background: 'var(--n0)' } : undefined}>
        {STOPS.map((s, i) => (
          <li key={s.name}>
            {timeText(s.clock)}, {s.name}. {BEATS[i]!.title} {BEATS[i]!.body}
          </li>
        ))}
      </ol>
      <DesktopScene reduce={reduce} />
      <PhoneStrip reduce={reduce} />
    </section>
  );
}

