'use client';

import { AnimatePresence, motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import { ArrowRight, Play } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '../../ui/button.tsx';
import { leafCloud, Leaves, Mango } from './art.tsx';
import { useCalm } from '../../ui/motion.tsx';

/** Each mango on the tree is a question a child might really ask. */
const QUESTIONS = [
  { x: 214, y: 452, subject: 'Class 5 Maths', q: 'Why is ½ + ⅓ not ⅖?' },
  { x: 372, y: 540, subject: 'Class 7 Science', q: 'Where does a leaf get its lunch?' },
  { x: 548, y: 356, subject: 'Tamil grammar', q: 'Why is ழ so hard to say?' },
  { x: 672, y: 528, subject: 'Spoken English', q: 'Why does comfortable have only three beats?' },
  { x: 826, y: 446, subject: 'Class 8 Science', q: 'Why does a ship float when a nail sinks?' },
  { x: 410, y: 268, subject: 'Class 10 Maths', q: 'Can a shadow tell you how tall a tower is?' },
] as const;

const BLOBS = [
  [500, 214, 268, 150],
  [262, 310, 214, 142],
  [742, 312, 220, 142],
  [142, 438, 124, 84],
  [864, 436, 122, 84],
  [396, 432, 208, 100],
  [628, 430, 208, 100],
] as const;

export function Hero({ learn }: { learn: string }) {
  const reduce = useCalm();
  const [active, setActive] = useState(0);
  const [touched, setTouched] = useState(false);

  // The tag walks through the questions until someone reaches for a mango.
  useEffect(() => {
    if (touched || reduce) return;
    const t = setInterval(() => setActive((a) => (a + 1) % QUESTIONS.length), 3600);
    return () => clearInterval(t);
  }, [touched, reduce]);

  const px = useMotionValue(0);
  const near = useSpring(useTransform(px, [-0.5, 0.5], [-16, 16]), { stiffness: 60, damping: 18 });
  const far = useSpring(useTransform(px, [-0.5, 0.5], [7, -7]), { stiffness: 60, damping: 18 });

  const { mass, back, front } = useMemo(
    () => ({
      mass: BLOBS,
      back: BLOBS.flatMap(([x, y, rx, ry], i) => leafCloud(x, y, rx * 1.05, ry * 1.08, 70, 11 + i, [0, 0, 1, 1, 2], 1.25)),
      front: BLOBS.flatMap(([x, y, rx, ry], i) => leafCloud(x + 6, y - 10, rx * 0.98, ry * 0.92, 56, 91 + i, [1, 2, 2, 3, 4], 1.2)),
    }),
    [],
  );

  const q = QUESTIONS[active]!;

  return (
    <section
      className="grain relative flex min-h-[100svh] flex-col overflow-hidden bg-hero-from"
      onPointerMove={(e) => px.set(e.clientX / window.innerWidth - 0.5)}
    >
      {/* The art: sun, then tree. It sits in the section's own lower right. */}
      <div
        className="absolute bottom-[-2svh] left-1/2 aspect-square w-[118vw] max-w-[640px] -translate-x-1/2 lg:bottom-[-3svh] lg:left-auto lg:right-[-4vw] lg:w-[min(94svh,56vw)] lg:max-w-none lg:translate-x-0"
      >
        <SunRays reduce={!!reduce} />
        <motion.div
          aria-hidden="true"
          className="absolute left-[8%] top-[6%] aspect-square w-[84%] rounded-full bg-cta"
          initial={false}
          style={{ x: far }}
        />
        <svg
          viewBox="0 0 1000 1000"
          className="absolute inset-0 size-full overflow-visible"
          role="group"
          aria-label="A mango tree in front of a huge golden sun. Each mango holds a question a child might ask."
        >
          <path
            d="M424 1010C452 900 470 800 462 716 456 650 424 596 366 546L338 516 386 496C436 532 474 572 490 610 498 548 486 488 464 424L510 410C534 482 544 546 532 612 562 566 612 522 668 488L700 524C634 574 594 626 568 696 548 776 570 900 606 1010Z"
            fill="var(--ink)"
          />
          <g fill="none" stroke="var(--ink)" strokeLinecap="round">
            <path d="M372 540C310 500 250 470 170 452" strokeWidth={16} />
            <path d="M676 500C740 470 800 456 860 448" strokeWidth={16} />
            <path d="M486 420C474 360 462 320 420 270" strokeWidth={14} />
            <path d="M500 420C520 360 548 320 580 270" strokeWidth={14} />
          </g>
          <motion.g style={{ x: far }}>
            {mass.map(([x, y, rx, ry], i) => (
              <ellipse key={i} cx={x} cy={y} rx={rx * 0.86} ry={ry * 0.8} fill="var(--ink)" />
            ))}
            <Leaves items={back} />
          </motion.g>
          <motion.g style={{ x: near }}>
            <motion.g
              animate={reduce ? undefined : { rotate: [-0.7, 0.7, -0.7] }}
              transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformOrigin: '500px 620px', transformBox: 'view-box' }}
            >
              <Leaves items={front} />
              {QUESTIONS.map((m, i) => (
                <MangoButton
                  key={m.q}
                  x={m.x}
                  y={m.y}
                  on={i === active}
                  label={`${m.subject}: ${m.q}`}
                  onPick={() => {
                    setTouched(true);
                    setActive(i);
                  }}
                />
              ))}
            </motion.g>
          </motion.g>
        </svg>

        {/* The paper tag: what the chosen mango is asking. */}
        <div
          aria-live="polite"
          className="pointer-events-none absolute bottom-[19%] left-1/2 z-10 w-[min(74%,340px)] -translate-x-1/2 lg:bottom-[15%] lg:left-[64%] lg:w-[320px]"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={q.q}
              initial={{ opacity: 0, y: -14, rotate: -5 }}
              animate={{ opacity: 1, y: 0, rotate: -1.5 }}
              exit={{ opacity: 0, y: 10, rotate: 3 }}
              transition={{ type: 'spring', stiffness: 240, damping: 15 }}
              style={{ transformOrigin: '50% 0%' }}
              className="learn-lift rounded-[18px] bg-card px-4 py-3 text-ink lg:rounded-[22px] lg:px-5 lg:py-4"
            >
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-primary">{q.subject}</p>
              <p className="mt-1 font-serif text-[21px] italic leading-[1.12] lg:text-[27px]">{q.q}</p>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* The ground, in front of the tree's foot. */}
      <svg aria-hidden="true" viewBox="0 0 1440 150" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-[11svh] w-full lg:h-[13svh]">
        <path d="M0 80C210 26 390 28 640 70 880 110 1130 40 1440 58V150H0Z" fill="var(--ink)" />
        <path d="M0 122C200 92 420 90 720 118 980 140 1210 104 1440 112V150H0Z" fill="var(--background)" />
      </svg>

      <div className="page-wrap relative z-20 pb-[46svh] pt-[84px] sm:pt-[104px] lg:pb-[17svh] lg:pt-[max(104px,13svh)]">
        <h1 className="learn-big max-w-[6em] text-[clamp(2.95rem,13.4vw,4.4rem)] text-white lg:text-[clamp(4.2rem,7.6vw,7.6rem)]">
          Every subject starts with a small{' '}
          <em className="whitespace-nowrap font-serif font-normal italic tracking-[-0.02em] text-cta">why.</em>
        </h1>
        <p className="mt-3 max-w-[27em] text-[15px] leading-snug text-white/90 lg:mt-7 lg:text-[20px] lg:leading-[1.4]">
          Courses, Shorts and real practice from teachers who know the syllabus.
          <span className="hidden sm:inline"> You add your child and you pay. They just get to wonder.</span>
        </p>
        <div className="mt-4 flex flex-wrap gap-2.5 lg:mt-8 lg:gap-3">
          <Button asChild size="lg" className="h-12 px-5 text-[15px] lg:h-14 lg:px-7 lg:text-[17px]">
            <a href={learn}>
              Browse courses <ArrowRight />
            </a>
          </Button>
          <Button asChild variant="glass" size="lg" className="h-12 px-5 text-[15px] lg:h-14 lg:px-7 lg:text-[17px]">
            <a href={`${learn}/shorts`}>
              <Play /> Watch Shorts
            </a>
          </Button>
        </div>
      </div>
    </section>
  );
}

/** A mango is a real button, with a 44px target whatever the scale of the drawing. */
function MangoButton({ x, y, on, label, onPick }: { x: number; y: number; on: boolean; label: string; onPick: () => void }) {
  return (
    <motion.g
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={on}
      className="cursor-pointer outline-none [&:focus-visible_circle]:stroke-white"
      onClick={onPick}
      onPointerEnter={onPick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPick();
        }
      }}
      animate={{ scale: on ? 1.2 : 1, rotate: on ? [0, 7, -5, 2, 0] : 0 }}
      transition={{ duration: 0.7 }}
      style={{ transformOrigin: `${x}px ${y}px`, transformBox: 'view-box' }}
    >
      <circle cx={x} cy={y + 46} r={44} fill="transparent" stroke="transparent" strokeWidth={3} />
      <Mango x={x} y={y} s={1.12} />
    </motion.g>
  );
}

function SunRays({ reduce }: { reduce: boolean }) {
  const rays = Array.from({ length: 24 }, (_, i) => i * 15);
  return (
    <motion.svg
      aria-hidden="true"
      viewBox="-500 -500 1000 1000"
      className="absolute left-[-16%] top-[-18%] w-[132%]"
      animate={reduce ? undefined : { rotate: 360 }}
      transition={{ duration: 140, ease: 'linear', repeat: Infinity }}
    >
      {rays.map((a, i) => (
        <path
          key={a}
          transform={`rotate(${a})`}
          d={i % 2 ? 'M-12-352 0-420 12-352Z' : 'M-20-352 0-462 20-352Z'}
          fill="var(--cta)"
        />
      ))}
    </motion.svg>
  );
}
