'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Bus, Home, LogIn, LogOut, MapPin } from 'lucide-react';
import { CHILD, CHILD_FULL, CHILD_STOP, ROUTE_CODE, STOPS, timeText, type View } from './route.ts';

const STOP = STOPS[CHILD_STOP]!;
const SCHOOL = STOPS[STOPS.length - 1]!;

/** The Bus tab's one answer, in its own words. */
function answer(view: View): { big: string; line?: string } {
  switch (view.moment) {
    case 'notRunning':
      return { big: 'The bus is not on the road', line: `Pickup at ${STOP.name}, ${timeText(STOP.clock)}` };
    case 'coming':
      return { big: view.minutes === 1 ? '1 min' : `${view.minutes} min`, line: `to ${STOP.name}` };
    case 'arriving':
      return { big: `At ${STOP.name} now` };
    case 'onBus':
      return { big: `${CHILD} is on the bus`, line: `Boarded at ${STOP.name}, ${timeText(STOP.clock)}` };
    case 'dropped':
      return { big: `${CHILD} was dropped`, line: `At ${SCHOOL.name}, ${timeText(SCHOOL.clock)}` };
  }
}

/** The blue band that leads the tab. On a phone it is the whole sticky card. */
export function BusAnswer({ view, compact = false }: { view: View; compact?: boolean }) {
  const a = answer(view);
  const running = view.moment !== 'notRunning' && view.moment !== 'dropped';
  const details = [view.moment === 'coming' ? `${view.km} km away` : null, running && !view.stale ? `${view.speed} km/h` : null, running ? `Updated ${view.heard}` : null].filter(Boolean).join(' · ');
  const hugeNumber = view.moment === 'coming';
  return (
    <div className={compact ? 'rounded-[22px] bg-gradient-to-br from-hero-from to-hero-to p-4 text-white shadow-[0_18px_40px_-16px_rgb(0_0_0/0.7)] ring-1 ring-white/15' : 'rounded-[20px] bg-gradient-to-br from-hero-from to-hero-to p-3.5 text-white'}>
      <div className="flex items-center gap-1.5">
        <Bus className={running ? 'size-4 text-cta' : 'size-4 text-white'} aria-hidden="true" />
        <span className="flex-1 text-[12px] font-semibold">Route {ROUTE_CODE}</span>
        {running && !view.stale ? (
          <motion.span aria-hidden="true" className="size-2 rounded-full bg-[var(--ais-color-semantic-live)]" animate={{ opacity: [1, 0.35, 1] }} transition={{ duration: 1.6, repeat: Infinity }} />
        ) : null}
      </div>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div key={view.moment} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.35 }}>
          <p className={hugeNumber ? 'sign-type tabular mt-3 text-[64px]' : 'sign-small mt-3 text-[28px] leading-[1.04]'}>{a.big}</p>
          {a.line ? <p className="mt-1 text-[13px] leading-snug text-white/90">{a.line}</p> : null}
        </motion.div>
      </AnimatePresence>
      {details ? <p className="tabular mt-2 text-[11px] text-white/85">{details}</p> : null}
      {view.stale ? <p className="mt-2 rounded-[10px] bg-highlight p-2 text-[11px] font-medium leading-snug text-highlight-ink">No position for a few minutes. The crew’s phone may be out of signal.</p> : null}
    </div>
  );
}

function Event({ kind, stop, time }: { kind: 'board' | 'drop'; stop: string; time: string }) {
  return (
    <motion.li className="flex items-center gap-2" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }}>
      {kind === 'board' ? <LogIn className="size-4 text-[var(--ais-color-semantic-success)]" aria-hidden="true" /> : <LogOut className="size-4 text-primary" aria-hidden="true" />}
      <span className="flex-1 text-[12px] leading-tight text-ink">{kind === 'board' ? 'Boarded' : 'Dropped'} at {stop}</span>
      <span className="tabular text-[11px] text-ink/70">{time}</span>
    </motion.li>
  );
}

/** The parent's Bus tab, which is all a Transport-only parent has beside Home. */
export function ParentScreen({ view }: { view: View }) {
  return (
    <div className="flex h-full flex-col bg-background pt-8 text-ink">
      <div className="px-3.5">
        <p className="sign-small text-[24px]">Bus</p>
        <p className="mt-0.5 text-[12px] text-ink/70">{CHILD_FULL}</p>
      </div>
      <div className="mt-2.5 flex flex-1 flex-col gap-2.5 overflow-hidden px-2.5">
        <BusAnswer view={view} />
        <div className="flex items-center gap-2.5 rounded-[18px] bg-card p-2.5 shadow-[0_6px_16px_-10px_rgb(14_35_80/0.35)]">
          <span className="grid size-8 place-items-center rounded-[10px] bg-mint text-mint-ink">
            <MapPin className="size-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[13px] font-semibold leading-tight">{STOP.name}</p>
            <p className="tabular text-[11px] text-ink/70">Pickup {timeText(STOP.clock)} · Drop 3:40</p>
          </div>
        </div>
        <div className="rounded-[18px] bg-card p-3 shadow-[0_6px_16px_-10px_rgb(14_35_80/0.35)]">
          <p className="text-[13px] font-bold">Today</p>
          {view.boarded ? (
            <ul className="mt-2 space-y-2">
              <Event kind="board" stop={STOP.name} time={timeText(STOP.clock)} />
              {view.dropped ? <Event kind="drop" stop={SCHOOL.name} time={timeText(SCHOOL.clock)} /> : null}
            </ul>
          ) : (
            <p className="mt-1 text-[12px] text-ink/70">No boardings yet today.</p>
          )}
        </div>
      </div>
      <div className="flex border-t border-ink/10 bg-card px-6 pb-3 pt-2">
        <span className="flex flex-1 flex-col items-center gap-0.5 text-[10px] text-ink/70">
          <Home className="size-[18px]" aria-hidden="true" /> Home
        </span>
        <span className="flex flex-1 flex-col items-center gap-0.5 text-[10px] font-bold text-primary">
          <Bus className="size-[18px]" aria-hidden="true" /> Bus
        </span>
      </div>
    </div>
  );
}
