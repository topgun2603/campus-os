'use client';

import { motion } from 'framer-motion';
import { useState } from 'react';
import { cn } from '../../lib/cn.ts';
import { Browser } from '../../ui/devices.tsx';
import { Reveal } from '../../ui/motion.tsx';
import { Milestone } from './bits.tsx';

type Signal = { title: string; lead: string };
type DeskRoute = {
  code: string;
  cover: 0 | 1 | 2 | 3;
  name: string;
  state: 'live' | 'stale' | 'waiting';
  strip: string;
  heard: string;
  driver: string;
  attendant: string;
  riders: string;
  stops: { name: string; time: string; x: number; y: number; r: number; label: readonly [number, number, 'start' | 'middle' | 'end'] }[];
  /** The bus is on the leg after this stop. */
  passed: number;
  signals: Signal[];
};

/** The console's real screen and real words, with invented routes and people. */
const ROUTES: readonly DeskRoute[] = [
  {
    code: '14',
    cover: 1,
    name: 'Nehru Nagar',
    state: 'live',
    strip: 'To school · started 7:10 · 24 km/h',
    heard: 'updated 4 s ago',
    driver: 'Ramesh Yadav',
    attendant: 'Anita Devi',
    riders: '31 of 40 seats taken',
    stops: [
      { name: 'Auto Stand', time: '7:10', x: 70, y: 90, r: 22, label: [-16, -32, 'start'] },
      { name: 'Tea Stall', time: '7:16', x: 240, y: 150, r: 18, label: [0, 38, 'middle'] },
      { name: 'Railway Gate 4', time: '7:21', x: 410, y: 90, r: 20, label: [0, -32, 'middle'] },
      { name: 'Temple Tank', time: '7:27', x: 560, y: 240, r: 26, label: [34, 6, 'start'] },
      { name: 'Big Banyan', time: '7:34', x: 370, y: 330, r: 20, label: [0, 44, 'middle'] },
      { name: 'School Gate', time: '7:52', x: 130, y: 368, r: 30, label: [0, 50, 'middle'] },
    ],
    passed: 2,
    signals: [],
  },
  {
    code: '7',
    cover: 2,
    name: 'Lake Road',
    state: 'live',
    strip: 'To school · started 7:05 · 46 km/h',
    heard: 'updated 2 s ago',
    driver: 'Harpreet Singh',
    attendant: 'Lakshmi Nair',
    riders: '38 of 40 seats taken',
    stops: [
      { name: 'Lake Road', time: '7:05', x: 60, y: 340, r: 20, label: [-20, 44, 'start'] },
      { name: 'Clock Tower', time: '7:13', x: 200, y: 220, r: 22, label: [0, -34, 'middle'] },
      { name: 'Ration Shop', time: '7:20', x: 360, y: 285, r: 18, label: [0, 40, 'middle'] },
      { name: 'Post Office', time: '7:29', x: 480, y: 140, r: 22, label: [14, 40, 'start'] },
      { name: 'School Gate', time: '7:44', x: 640, y: 80, r: 30, label: [0, 50, 'middle'] },
    ],
    passed: 1,
    signals: [{ title: '46 km/h', lead: 'Faster than a school bus’s 40 km/h.' }],
  },
  {
    code: '22',
    cover: 0,
    name: 'Station Side',
    state: 'stale',
    strip: 'To school · started 7:15',
    heard: 'updated 3 min ago',
    driver: 'Joseph Mathew',
    attendant: 'Fatima Begum',
    riders: '27 of 32 seats taken',
    stops: [
      { name: 'Station Road', time: '7:15', x: 640, y: 360, r: 24, label: [40, 46, 'end'] },
      { name: 'Masjid Corner', time: '7:22', x: 470, y: 270, r: 20, label: [0, -32, 'middle'] },
      { name: 'Flyover End', time: '7:30', x: 300, y: 320, r: 22, label: [0, 44, 'middle'] },
      { name: 'Market', time: '7:37', x: 170, y: 170, r: 22, label: [24, -4, 'start'] },
      { name: 'School Gate', time: '7:50', x: 70, y: 80, r: 30, label: [40, 4, 'start'] },
    ],
    passed: 2,
    signals: [{ title: 'No position for 3 min', lead: 'The phone may be out of signal. Its positions arrive when it is back.' }],
  },
  {
    code: '31',
    cover: 3,
    name: 'Old Town',
    state: 'waiting',
    strip: 'Not on the road',
    heard: '',
    driver: 'Suresh Pillai',
    attendant: 'Rekha Sharma',
    riders: '19 of 24 seats taken',
    stops: [
      { name: 'Fort Gate', time: '7:20', x: 90, y: 140, r: 20, label: [0, 44, 'middle'] },
      { name: 'Hanuman Mandir', time: '7:28', x: 260, y: 80, r: 20, label: [0, -32, 'middle'] },
      { name: 'Bus Depot', time: '7:36', x: 420, y: 190, r: 24, label: [28, -14, 'start'] },
      { name: 'School Gate', time: '7:55', x: 600, y: 340, r: 30, label: [40, 50, 'end'] },
    ],
    passed: -1,
    signals: [{ title: 'Not started, 6 min past the first pickup', lead: 'The crew has not pressed Start trip.' }],
  },
];

const cover = (n: number) => `linear-gradient(135deg, var(--cover${n}-from), var(--cover${n}-to))`;

function DrawnMap({ route }: { route: DeskRoute }) {
  const pts = route.stops;
  const line = pts.map((s) => `${s.x},${s.y}`).join(' ');
  const a = pts[Math.max(route.passed, 0)]!;
  const b = pts[Math.min(route.passed + 1, pts.length - 1)]!;
  const midX = a.x + (b.x - a.x) * 0.55;
  const midY = a.y + (b.y - a.y) * 0.55;
  const showBus = route.passed >= 0;
  const travelled = route.passed >= 0 ? pts.slice(0, route.passed + 1).map((s) => `${s.x},${s.y}`).join(' ') : '';
  return (
    <svg
      viewBox="0 0 720 440"
      className="block h-auto w-full"
      role="img"
      aria-label={`Route ${route.code} on its own stops, with the bus where its crew's phone last reported it`}
    >
      <defs>
        <pattern id="desk-grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M40 0H0V40" fill="none" stroke="var(--mint-ink)" strokeOpacity=".08" />
        </pattern>
      </defs>
      <rect width="720" height="440" fill="url(#desk-grid)" />
      {pts.map((s) => (
        <circle key={`f${s.name}`} cx={s.x} cy={s.y} r={s.r} fill="var(--primary)" fillOpacity=".09" />
      ))}
      <polyline points={line} fill="none" stroke="var(--primary)" strokeOpacity=".4" strokeWidth="5" strokeDasharray="2 12" strokeLinecap="round" />
      {showBus ? (
        <motion.polyline
          key={route.code}
          points={`${travelled} ${midX},${midY}`}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1 }}
        />
      ) : null}
      {pts.map((s, i) => {
        const passed = i <= route.passed;
        const next = i === route.passed + 1;
        return (
          <g key={s.name}>
            <circle cx={s.x} cy={s.y} r={next ? 10 : 8} fill={passed ? 'var(--primary)' : 'var(--card)'} stroke={next ? 'var(--cta)' : 'var(--primary)'} strokeWidth="4" />
            <text className="max-sm:hidden" x={s.x + s.label[0]} y={s.y + s.label[1]} textAnchor={s.label[2]} fontSize="15" fontWeight="700" fill="var(--ink)" paintOrder="stroke" stroke="var(--mint)" strokeWidth="5">
              {s.name}
            </text>
          </g>
        );
      })}
      {showBus ? (
        <motion.g key={`bus${route.code}`} initial={{ x: a.x, y: a.y }} animate={{ x: midX, y: midY }} transition={{ duration: 1 }}>
          {route.state === 'live' ? (
            <motion.circle r={18} fill="var(--cta)" initial={{ opacity: 0.35, scale: 1 }} animate={{ opacity: 0, scale: 2.1 }} transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }} />
          ) : null}
          <circle r={17} fill={route.state === 'stale' ? 'color-mix(in oklab, var(--ink) 40%, white)' : 'var(--cta)'} stroke="var(--card)" strokeWidth="4" />
          <g transform="translate(-8 -8)" stroke={route.state === 'stale' ? 'white' : 'var(--cta-foreground)'} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <rect x="1.5" y="1" width="13" height="11" rx="2.5" />
            <path d="M1.5 7h13" />
            <circle cx="4.5" cy="14" r="1.2" />
            <circle cx="11.5" cy="14" r="1.2" />
          </g>
        </motion.g>
      ) : null}
    </svg>
  );
}

function Console() {
  const [code, setCode] = useState('14');
  const route = ROUTES.find((r) => r.code === code)!;
  return (
    <Browser address="console / transport / live" className="rounded-[26px]">
      <div className="bg-background">
        <div className="bg-gradient-to-br from-hero-from to-hero-to px-4 pb-5 pt-4 text-white sm:px-7 sm:pb-6 sm:pt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h3 className="sign-small text-[28px] sm:text-[36px]">Live tracking</h3>
            <p className="text-[14px] text-white/85">Where every bus is right now, against its own stops.</p>
          </div>
          <div role="group" aria-label="Routes" className="mt-4 flex gap-2 overflow-x-auto pb-1">
            {ROUTES.map((r) => (
              <button
                key={r.code}
                type="button"
                aria-pressed={r.code === code}
                onClick={() => setCode(r.code)}
                className={cn('flex min-h-11 flex-none items-center gap-2.5 rounded-[14px] px-3 py-2 text-left text-white ring-white transition-shadow', r.code === code ? 'ring-[3px]' : 'ring-0')}
                style={{ background: cover(r.cover) }}
              >
                <span className="sign-small text-[24px]">{r.code}</span>
                <span className="text-[12.5px] font-semibold leading-tight">
                  {r.name}
                  <br />
                  <span className="font-normal opacity-90">{r.state === 'waiting' ? 'Not started' : r.state === 'stale' ? 'No position' : r.signals.length ? r.signals[0]!.title : 'Live'}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="overflow-hidden rounded-[20px] bg-card shadow-[0_10px_28px_-16px_rgb(14_35_80/0.35)]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
              <span className={cn('rounded-full px-2.5 py-1 text-[12px] font-bold', route.state === 'waiting' ? 'bg-black/[0.06] text-ink' : route.state === 'stale' ? 'bg-highlight text-highlight-ink' : 'bg-mint text-mint-ink')}>
                {route.state === 'waiting' ? 'Not on the road' : route.state === 'stale' ? 'Last heard' : 'Live'}
              </span>
              <span className="tabular text-[13px] text-ink">{route.state === 'waiting' ? 'The bus appears here when its crew presses Start trip.' : route.strip}</span>
              {route.heard ? <span className="tabular ml-auto text-[12px] text-ink/70">{route.heard}</span> : null}
            </div>
            <div className="bg-mint">
              <DrawnMap route={route} />
            </div>
          </div>

          <div className="flex flex-col gap-3.5">
            <div className="grid grid-cols-2 gap-3 rounded-[20px] bg-card p-4 shadow-[0_10px_28px_-16px_rgb(14_35_80/0.35)]">
              <p className="text-[12px] text-ink/70">
                Driver
                <br />
                <span className="text-[14px] font-semibold text-ink">{route.driver}</span>
              </p>
              <p className="text-[12px] text-ink/70">
                Attendant
                <br />
                <span className="text-[14px] font-semibold text-ink">{route.attendant}</span>
              </p>
              <p className="col-span-2 text-[12px] text-ink/70">
                Seats
                <br />
                <span className="text-[14px] font-semibold text-ink">{route.riders}</span>
              </p>
            </div>
            <div className="rounded-[20px] p-4 text-white" style={{ background: 'var(--n0)' }}>
              <h4 className="sign-small text-[20px]">Signals</h4>
              {route.signals.length === 0 ? (
                <p className="mt-2 text-[14px] leading-snug text-white/85">Nothing needs you on this route right now.</p>
              ) : (
                route.signals.map((s) => (
                  <motion.div key={s.title} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-2 rounded-[14px] bg-white/[0.09] p-3">
                    <p className="text-[15px] font-bold text-[var(--highlight)]">{s.title}</p>
                    <p className="mt-0.5 text-[13px] leading-snug text-white/85">{s.lead}</p>
                  </motion.div>
                ))
              )}
              <p className="mt-3 flex items-start gap-2 border-t border-white/15 pt-3 text-[13px] leading-snug text-white/85">
                <span className="rounded-[5px] bg-cta px-1.5 py-0.5 font-mono text-[11px] font-semibold text-cta-foreground">Coming</span>
                A child boarded but never dropped, and unplanned stops.
              </p>
            </div>
            <div className="flex-1 rounded-[20px] bg-card p-4 shadow-[0_10px_28px_-16px_rgb(14_35_80/0.35)]">
              <h4 className="sign-small text-[20px]">Stops</h4>
              <ol className="mt-2 space-y-1">
                {route.stops.slice(0, 5).map((s, i) => {
                  const said = i <= route.passed ? 'Passed' : i === route.passed + 1 ? 'Next' : `pickup ${s.time}`;
                  return (
                    <li key={s.name} className="flex items-center gap-2 text-[13px]">
                      <span className={cn('size-2.5 rounded-full', i <= route.passed ? 'bg-primary' : i === route.passed + 1 ? 'bg-cta' : 'bg-ink/20')} aria-hidden="true" />
                      <span className="flex-1 truncate font-medium">{s.name}</span>
                      <span className="tabular text-[12px] text-ink/70">{said}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        </div>
      </div>
    </Browser>
  );
}

export function DeskSection() {
  return (
    <section aria-labelledby="the-desk" className="bg-background text-ink">
      <div className="page-wrap py-24 lg:py-40">
        <div>
          <Reveal>
            <Milestone cap="14" label="Desk" />
            <h2 id="the-desk" className="sign-type mt-5 text-[clamp(3.4rem,10.4vw,11rem)]">
              The school’s <span className="font-serif font-normal italic tracking-[-0.02em]">desk.</span>
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="mt-5 max-w-[46rem] text-[18px] leading-snug lg:ml-auto lg:text-[21px]">
              Whoever answers the phone in the office sees each route on its own stops. The map is drawn from the stops the school entered, with no street tiles, so no map company sees where children wait. Press a route.
            </p>
          </Reveal>
        </div>
        <Reveal className="mt-10 lg:mt-14">
          <Console />
        </Reveal>

        {/* What sits behind the map. */}
        <div className="mt-14 grid gap-5 lg:mt-20 lg:grid-cols-12">
          <Reveal className="lg:col-span-4">
            <h3 className="sign-type text-[clamp(2rem,3.2vw,3rem)]">And behind the map, the run itself.</h3>
            <p className="mt-3 text-[17px] leading-snug">
              Routes with their stops in order. Vehicles and their papers. Crew put on routes. Each child on a stop. Today’s manifest. Who can see or change each of these follows the school’s own permissions.
            </p>
          </Reveal>
          <Reveal delay={0.05} className="lg:col-span-5">
            <div className="h-full rounded-[24px] bg-card p-5 shadow-[0_18px_40px_-26px_rgb(14_35_80/0.5)]">
              <div className="flex items-center justify-between gap-3">
                <p className="rounded-[6px] border-2 border-ink bg-white px-2.5 py-1 font-mono text-[15px] font-bold tracking-[0.04em]">KA 05 MN 4821</p>
                <p className="text-[13px] text-ink/70">40 seats · Route 14</p>
              </div>
              <ul className="mt-4 divide-y divide-ink/10 text-[15px]">
                <li className="flex items-center justify-between py-2.5">
                  <span>Fitness</span>
                  <span className="tabular rounded-full bg-highlight px-2.5 py-1 text-[13px] font-semibold text-highlight-ink">18 Nov 2026, within 30 days</span>
                </li>
                <li className="flex items-center justify-between py-2.5">
                  <span>Permit</span>
                  <span className="tabular text-[14px] text-ink/80">3 Mar 2027</span>
                </li>
                <li className="flex items-center justify-between py-2.5">
                  <span>Insurance</span>
                  <span className="tabular rounded-full bg-[var(--cover4-from)] px-2.5 py-1 text-[13px] font-semibold text-white">28 Oct 2026, past</span>
                </li>
              </ul>
            </div>
          </Reveal>
          <Reveal delay={0.1} className="lg:col-span-3">
            <div className="flex h-full flex-col justify-between rounded-[24px] p-5 text-white" style={{ background: 'linear-gradient(145deg, var(--cover1-from), var(--cover1-to))' }}>
              <p className="text-[14px] leading-snug">Put Aarav Menon on Route 14, and the school is told the moment seats run out:</p>
              <p className="sign-small mt-6 text-[30px]">“The route’s vehicle is full.”</p>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
