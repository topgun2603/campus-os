'use client';

import { motion, useMotionValue, useMotionValueEvent, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { useCalm } from '../../ui/motion.tsx';

/**
 * The page's one big idea: a sky that stays put while the day scrolls over it.
 *
 * `t` runs 0..9 across the ten stops. It is measured from where each
 * `[data-stop]` section really is on this screen, so 12:40's yellow arrives with
 * the 12:40 section on a phone and on a wide monitor alike, and it holds still
 * while a section is being read. Reduced motion snaps to the nearest stop.
 */
const MINUTES = [330, 400, 535, 760, 890, 990, 1150, 1260, 1360, 1770];
const IDX = MINUTES.map((_, i) => i);

const hhmm = (minutes: number) => {
  const m = Math.round(minutes) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

function minutesAt(t: number) {
  const i = Math.min(Math.floor(t), MINUTES.length - 2);
  return MINUTES[i]! + (MINUTES[i + 1]! - MINUTES[i]!) * (t - i);
}

export function Day({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const spans = useRef<[number, number][]>([]);
  const reduce = useCalm();
  const t = useMotionValue(0);
  const { scrollY } = useScroll();

  const place = useCallback(
    (y: number) => {
      const s = spans.current;
      if (s.length < 2) return;
      let value = s.length - 1;
      for (let i = 0; i < s.length; i++) {
        const [from, to] = s[i]!;
        if (y < from) {
          const before = i === 0 ? from : s[i - 1]![1];
          value = i === 0 ? 0 : i - 1 + (y - before) / Math.max(1, from - before);
          break;
        }
        if (y <= to) {
          value = i;
          break;
        }
      }
      t.set(reduce ? Math.round(value) : value);
    },
    [t, reduce],
  );

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const vh = window.innerHeight;
      const sections = [...el.querySelectorAll<HTMLElement>('[data-stop]')];
      spans.current = sections.map((section) => {
        const box = section.getBoundingClientRect();
        const top = box.top + window.scrollY;
        const from = top - vh * 0.22;
        const to = top + box.height - vh * 0.78;
        return from <= to ? [from, to] : [(from + to) / 2, (from + to) / 2];
      });
      // The first stop holds from the very top of the page.
      if (spans.current[0]) spans.current[0] = [0, Math.max(0, spans.current[0][1])];
      place(window.scrollY);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [place]);

  useMotionValueEvent(scrollY, 'change', place);

  return (
    <div ref={root} className="relative isolate">
      <Sky t={t} reduce={!!reduce} />
      <div className="relative z-10">{children}</div>
    </div>
  );
}

function Layer({ t, i }: { t: MotionValue<number>; i: number }) {
  const opacity = useTransform(t, [i - 1, i], [0, 1]);
  return <motion.div className="absolute inset-0" style={{ background: `var(--sky-${i})`, opacity: i === 0 ? 1 : opacity }} />;
}

const STARS = Array.from({ length: 70 }, (_, i) => ({
  x: (i * 137.5) % 100,
  y: ((i * 61.8) % 70) + 1,
  r: i % 7 === 0 ? 1.6 : i % 3 === 0 ? 1.1 : 0.7,
}));

function Sky({ t, reduce }: { t: MotionValue<number>; reduce: boolean }) {
  const stars = useTransform(t, IDX, [0.95, 0.15, 0, 0, 0, 0, 0.2, 0.9, 1, 0.8]);
  const rain = useTransform(t, [3.2, 3.8, 4.2, 4.7], [0, 1, 1, 0]);
  const sunX = useTransform(t, IDX, [14, 54, 36, 50, 62, 60, 90, 96, 96, 14].map((v) => `${v}vw`));
  const sunY = useTransform(t, IDX, [84, 76, 22, 6, 12, 40, 76, 120, 120, 84].map((v) => `${v}vh`));
  const sunScale = useTransform(t, IDX, [0.9, 1.2, 1, 2.4, 1.2, 2, 1.25, 1, 1, 0.9]);
  const sunOpacity = useTransform(t, IDX, [0.75, 1, 1, 1, 0.12, 1, 0.9, 0, 0, 0.75]);
  const moon = useTransform(t, [6.2, 7, 8.4, 8.9], [0, 1, 1, 0]);
  const windows = useTransform(t, IDX, [1, 0.45, 0, 0, 0.5, 0.15, 0.85, 0.1, 0.06, 1]);
  const office = useTransform(t, [6, 6.8, 7.9, 8.4], [0, 1, 1, 0]);
  const landOpacity = useTransform(t, IDX, [1, 1, 0.26, 0.16, 0.55, 0.6, 1, 1, 1, 1]);
  const landY = useTransform(t, IDX, [0, 0, 44, 70, 30, 30, 0, 0, 0, 0]);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-clip">
      <div className="sticky top-0 h-[100lvh] overflow-hidden">
      {IDX.map((i) => (
        <Layer key={i} t={t} i={i} />
      ))}

      <motion.svg className="absolute inset-0 size-full" style={{ opacity: stars }}>
        {STARS.map((s, i) => (
          <circle key={i} cx={`${s.x}%`} cy={`${s.y}%`} r={s.r} fill="white" opacity={i % 5 === 0 ? 0.95 : 0.6} />
        ))}
      </motion.svg>

      <motion.div className="absolute left-0 top-0" style={{ x: sunX, y: sunY, opacity: sunOpacity }}>
        <motion.div className="-ml-[8vmin] -mt-[8vmin] size-[16vmin] rounded-full" style={{ scale: sunScale, background: 'radial-gradient(circle, color-mix(in oklab, var(--home-sun) 30%, white) 0 54%, rgb(255 255 255 / 0.34) 56%, rgb(255 255 255 / 0) 72%)' }} />
      </motion.div>

      <motion.svg viewBox="0 0 100 100" className="absolute right-[12%] top-[14%] size-[11vmin]" style={{ opacity: moon }}>
        <path d="M62 8a44 44 0 1 0 30 76A38 38 0 0 1 62 8Z" fill="color-mix(in oklab, var(--home-sun) 22%, white)" />
      </motion.svg>

      <Clock t={t} />

      <motion.div className="absolute inset-0" style={{ opacity: rain }}>
        <svg viewBox="0 0 1440 260" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-[34%] w-full">
          <path
            d="M0 0h1440v150c-60 34-132 38-190 10-46 40-138 46-196 8-58 44-158 42-214 2-54 40-150 40-204 0-62 42-150 38-208-4-60 36-138 40-214 8-70 34-152 30-214-4Z"
            fill="color-mix(in oklab, var(--ais-color-text-primary) 62%, var(--ais-color-surface-ink))"
            opacity=".82"
          />
        </svg>
        <motion.div
          className="home-rain absolute -inset-x-20 -top-[240px] bottom-0"
          animate={reduce ? undefined : { y: [0, 240], x: [0, -56] }}
          transition={{ duration: 0.55, ease: 'linear', repeat: Infinity }}
        />
      </motion.div>

      <motion.div className="absolute inset-x-0 bottom-0" style={{ opacity: landOpacity, y: landY }}>
        <Horizon windows={windows} office={office} />
      </motion.div>
    </div>
    </div>
  );
}

function Clock({ t }: { t: MotionValue<number> }) {
  const lightRef = useRef<HTMLSpanElement>(null);
  const darkRef = useRef<HTMLSpanElement>(null);
  const light = useTransform(t, [0, 0.55, 1, 2, 3, 4, 5, 6, 7, 8, 8.6, 9], [1, 0.3, 0.2, 0, 0, 0.17, 0.2, 0.2, 0.17, 0.1, 0.1, 1]);
  const dark = useTransform(t, [0, 1, 2, 3, 4, 9], [0, 0, 0.13, 0.06, 0, 0]);
  const y = useTransform(t, [0, 0.6, 8.6, 9], ['0vh', '6vh', '6vh', '0vh']);
  const scale = useTransform(t, [8.6, 9], [1, 0.74]);

  useMotionValueEvent(t, 'change', (value) => {
    const text = hhmm(minutesAt(value));
    if (lightRef.current && lightRef.current.textContent !== text) lightRef.current.textContent = text;
    if (darkRef.current && darkRef.current.textContent !== text) darkRef.current.textContent = text;
  });

  const face = 'absolute left-1/2 top-[9vh] -translate-x-1/2 whitespace-nowrap font-display font-extrabold leading-[0.9] tracking-[-0.055em] tabular text-[min(36vw,58vh)] sm:top-[8vh]';

  return (
    <motion.div className="absolute inset-0 origin-top" style={{ y, scale }}>
      <motion.span ref={lightRef} className={`${face} text-white`} style={{ opacity: light }}>
        05:30
      </motion.span>
      <motion.span ref={darkRef} className={`${face} text-ink`} style={{ opacity: dark }}>
        05:30
      </motion.span>
    </motion.div>
  );
}

/** The school itself, seen from across the road: it stays all day, and its lights come on. */
function Horizon({ windows, office }: { windows: MotionValue<number>; office: MotionValue<number> }) {
  const lit = [
    [612, 118], [650, 118], [688, 118], [752, 118], [790, 118], [828, 118],
    [612, 158], [650, 158], [688, 158], [752, 158], [790, 158], [828, 158],
    [1010, 148], [1044, 148], [1078, 148],
  ] as const;
  return (
    <svg viewBox="0 0 1440 240" preserveAspectRatio="xMidYMax slice" className="block h-[clamp(120px,25vh,240px)] w-full">
      <g fill="var(--home-sil)">
        {/* compound wall and road */}
        <path d="M0 214h1440v26H0z" />
        <path d="M0 196h540v18H0zM900 196h540v18H900z" />
        {/* main block */}
        <path d="M590 196V104h130V84l30-24 30 24v20h110v92z" />
        <path d="M750 60V22" stroke="var(--home-sil)" strokeWidth="3" />
        <path d="M751 22l26 8-26 8z" />
        {/* wing */}
        <path d="M990 196v-66h112v66z" />
        <path d="M980 134l66-20 66 20z" />
        {/* water tank on legs */}
        <path d="M424 118h62v30h-62zM430 148l-8 48h6l10-48zM478 148l10 48h6l-8-48zM452 148h6v48h-6z" />
        {/* neem tree */}
        <path d="M220 196c2-20 2-34 0-52h14c-2 18-2 32 0 52z" />
        <path d="M152 138c-26-6-30-44-2-54 2-30 44-44 66-22 22-20 62-10 66 20 30 6 32 46 4 56-14 18-44 18-58 6-20 14-60 12-76-6z" />
        {/* coconut palms */}
        <path d="M1240 196c-4-46 4-90 14-122l6 2c-10 34-16 76-12 120z" />
        <path d="M1256 76c-14-16-34-20-52-10 16-2 34 2 48 16-18-4-36 4-46 22 14-12 32-16 50-10-8 8-12 20-10 34 6-14 12-24 20-30 10 8 16 18 18 32 4-16 0-30-10-40 18 0 32 8 44 22-6-20-22-32-42-34 16-10 34-10 50 0-14-16-36-20-54-8 6-10 16-16 28-18-16-4-32 4-44 24z" />
        <path d="M1340 196c-2-30 2-58 10-82l5 1c-8 24-11 52-9 81z" />
        <path d="M1352 116c-10-12-24-14-38-8 12 0 24 2 34 12-14-2-26 4-32 16 10-8 22-10 34-6-4 6-8 14-6 24 4-10 8-16 14-20 6 6 10 12 12 22 2-12 0-20-8-28 12 0 22 6 30 16-4-14-16-22-30-24 12-6 24-6 36 0-10-12-26-14-38-6 4-6 10-10 20-12-12-2-22 2-28 14z" />
        {/* far buildings */}
        <path d="M0 196v-34h52v-22h70v56zM1120 196v-28h60v28z" opacity=".72" />
      </g>
      <motion.g style={{ opacity: windows }} fill="var(--home-sun)">
        {lit.map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width={x > 1000 ? 16 : 20} height="22" rx="1.5" />
        ))}
      </motion.g>
      {/* The principal's office, the last light on at 21:00. */}
      <motion.rect x={752} y={118} width="20" height="22" rx="1.5" fill="var(--home-sun)" style={{ opacity: office }} />
    </svg>
  );
}
