'use client';

import { motion, useMotionValue, useSpring, useTransform, type MotionValue } from 'framer-motion';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { Button } from '../../ui/button.tsx';
import { Reveal, WordsUp } from '../../ui/motion.tsx';
import { leafCloud, Leaves, Mango } from './art.tsx';

/**
 * A shelf that looks back: the covers all turn toward the pointer, the way
 * sunflowers follow the sun. Colour comes from the six cover palettes.
 */

const COVERS: readonly { subject: string; lang?: string; title: ReactNode; meta: string; art: ReactNode }[] = [
  { subject: 'Maths', title: 'Fractions, with rotis', meta: 'Class 5, CBSE', art: <Rotis /> },
  { subject: 'Science', title: 'Photosynthesis', meta: 'Class 7, ICSE', art: <LeafArt /> },
  { subject: 'Tamil', lang: 'ta', title: 'தமிழ் இலக்கணம்', meta: 'Tamil grammar, Class 6', art: <Zha /> },
  { subject: 'English', title: 'Spoken English', meta: 'For any age', art: <Bubbles /> },
  { subject: 'Maths', title: 'Trigonometry', meta: 'Class 10, CBSE', art: <Shadow /> },
  { subject: 'Hindi', lang: 'hi', title: 'हिन्दी व्याकरण', meta: 'Hindi grammar, Class 8', art: <Sandhi /> },
];

/** The order the palettes run in, so neighbours never blur together on the yellow. */
const PALETTE = [0, 5, 4, 2, 3, 1];

export function Shelf({ learn }: { learn: string }) {
  const px = useMotionValue(Number.NaN);
  const rail = useRef<HTMLDivElement>(null);
  const nudge = (d: number) => rail.current?.scrollBy({ left: d * 340, behavior: 'smooth' });

  return (
    <section
      className="relative z-10 bg-cta pb-16 pt-32 text-cta-foreground lg:pb-24 lg:pt-36"
      onPointerMove={(e) => px.set(e.clientX)}
      onPointerLeave={() => px.set(Number.NaN)}
    >
      <Bough />
      <div className="page-wrap flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <h2 className="learn-big text-[clamp(3rem,10.5vw,8.4rem)] text-ink">
          <WordsUp text="A shelf that" /> <em className="font-serif font-normal italic"><WordsUp text="looks back." /></em>
        </h2>
        <Reveal className="max-w-[24em]">
          <p className="text-[16px] font-medium leading-snug text-ink lg:text-[19px]">
            Every course gets a face of its own, for boards, entrance exams, languages and the skills in between.
          </p>
          <p className="mt-2 text-[13px] text-ink/80">These six show the look. The courses on Learn are the teachers' own.</p>
        </Reveal>
      </div>

      <div className="relative mt-8 lg:mt-12">
        <div
          ref={rail}
          tabIndex={0}
          role="group"
          aria-label="Six sample course covers. Scroll sideways to see them all."
          className="learn-noscrollbar relative z-10 flex snap-x snap-mandatory gap-5 overflow-x-auto px-[max(1rem,calc((100vw-1320px)/2+2rem))] pb-[22px] pt-8 [perspective:1400px] focus-visible:outline-none lg:gap-7"
        >
          {COVERS.map((c, i) => (
            <Cover key={i} i={i} cover={c} px={px} />
          ))}
          <span aria-hidden="true" className="w-1 shrink-0" />
        </div>
        {/* The plank. */}
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[26px] bg-ink">
          <div className="h-[7px] bg-primary" />
        </div>
      </div>

      <div className="page-wrap mt-7 flex flex-wrap items-center justify-between gap-4">
        <Button asChild variant="ink" size="lg">
          <a href={learn}>
            See the real shelf <ArrowRight />
          </a>
        </Button>
        <div className="flex gap-2">
          <button type="button" aria-label="Earlier covers" onClick={() => nudge(-1)} className="grid size-12 place-items-center rounded-full border-2 border-ink text-ink transition-colors hover:bg-ink hover:text-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ink/40">
            <ArrowLeft className="size-5" />
          </button>
          <button type="button" aria-label="Later covers" onClick={() => nudge(1)} className="grid size-12 place-items-center rounded-full border-2 border-ink text-ink transition-colors hover:bg-ink hover:text-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ink/40">
            <ArrowRight className="size-5" />
          </button>
        </div>
      </div>
    </section>
  );
}

/**
 * The bough the tree's climb ends on. It lies across the seam between the climb
 * and the shelf, so the trunk never stops at a ruled line, whatever the screen.
 */
const BOUGH_LEAVES = [
  ...leafCloud(-900, 70, 620, 44, 120, 71, [0, 1, 2, 3, 4], 1.1),
  ...leafCloud(0, 62, 620, 50, 130, 72, [0, 1, 2, 3, 4], 1.1),
  ...leafCloud(900, 70, 620, 44, 120, 73, [0, 1, 2, 3, 4], 1.1),
];

function Bough() {
  return (
    <svg aria-hidden="true" viewBox="-1500 0 3000 170" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-x-0 -top-[70px] h-[170px] w-full overflow-visible">
      <path d="M-1500 58C-900 90-500 30 0 62S900 92 1500 54V96C900 128 500 74 0 102S-900 132-1500 96Z" fill="var(--ink)" />
      <Leaves items={BOUGH_LEAVES} />
      {[-1180, -760, -330, 130, 520, 960, 1300].map((x, i) => (
        <Mango key={x} x={x} y={72 - (i % 2) * 14} s={0.9} stem={16} />
      ))}
    </svg>
  );
}

function Cover({ i, cover, px }: { i: number; cover: (typeof COVERS)[number]; px: MotionValue<number> }) {
  const ref = useRef<HTMLDivElement>(null);
  const rest = (i - 2.5) * -2.4;
  const lean = useTransform(px, (x) => {
    const el = ref.current;
    if (!el || Number.isNaN(x)) return rest;
    const box = el.getBoundingClientRect();
    const d = (x - (box.left + box.width / 2)) / 620;
    return Math.max(-1, Math.min(1, d)) * 30;
  });
  const rotateY = useSpring(lean, { stiffness: 90, damping: 13 });
  const palette = PALETTE[i]!;
  return (
    <motion.div
      ref={ref}
      style={{ rotateY, transformOrigin: '50% 100%' }}
      whileHover={{ y: -12 }}
      transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      className="relative h-[388px] w-[272px] shrink-0 snap-center overflow-hidden rounded-[8px_22px_22px_8px] shadow-[0_26px_40px_-18px_rgb(0_40_20/0.65)] lg:h-[456px] lg:w-[318px]"
    >
      <div className="absolute inset-0" style={{ background: `linear-gradient(155deg, var(--cover${palette}-from), var(--cover${palette}-to))` }} />
      <div aria-hidden="true" className="absolute inset-0">
        {cover.art}
      </div>
      {/* The book's spine catches the light. */}
      <div aria-hidden="true" className="absolute inset-y-0 left-0 w-3 bg-black/15" />
      <div aria-hidden="true" className="absolute inset-y-0 left-3 w-px bg-white/25" />
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 via-black/35 to-transparent p-5 pl-7 pt-16 text-white">
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em]">{cover.subject}</p>
        <h3 lang={cover.lang} className="mt-1 font-display text-[30px] font-bold leading-[1.02] tracking-[-0.03em] lg:text-[36px]">
          {cover.title}
        </h3>
        <p className="mt-1.5 text-[14px] font-medium">{cover.meta}</p>
      </div>
    </motion.div>
  );
}

const WHITE = 'white';

function Rotis() {
  return (
    <svg viewBox="0 0 320 460" className="size-full" preserveAspectRatio="xMidYMin slice">
      <circle cx={168} cy={140} r={108} fill="var(--highlight)" stroke={WHITE} strokeWidth={3} />
      <path d="M168 32V248M168 140 74 194M168 140 262 194" stroke="var(--cover0-to)" strokeWidth={4} />
      <path d="M168 140V32A108 108 0 0 1 262 194Z" fill="var(--cta)" />
      {[[120, 90], [214, 96], [120, 180], [206, 176], [160, 214], [90, 138]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={7} fill="var(--cover1-to)" opacity={0.65} />
      ))}
      <text x={232} y={300} fontSize={74} fontWeight={800} fill={WHITE} className="font-display" textAnchor="middle" opacity={0.95}>⅓</text>
    </svg>
  );
}

function LeafArt() {
  return (
    <svg viewBox="0 0 320 460" className="size-full" preserveAspectRatio="xMidYMin slice">
      <circle cx={262} cy={58} r={48} fill="var(--cta)" />
      {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((a) => (
        <path key={a} d="M0-58V-78" stroke="var(--cta)" strokeWidth={5} strokeLinecap="round" transform={`translate(262 58) rotate(${a})`} />
      ))}
      <path d="M44 280C40 160 120 60 232 92 256 200 170 304 44 280Z" fill="var(--cover3-from)" stroke={WHITE} strokeWidth={3} />
      <path d="M44 280C94 214 150 150 232 92M92 226 86 150M130 180 124 112M92 226 170 236M130 180 204 176" fill="none" stroke={WHITE} strokeWidth={3} strokeLinecap="round" />
      <text x={50} y={92} fontSize={22} fontWeight={600} fill={WHITE} className="font-mono">CO₂</text>
    </svg>
  );
}

function Zha() {
  return (
    <svg viewBox="0 0 320 460" className="size-full" preserveAspectRatio="xMidYMin slice">
      <text x={168} y={246} lang="ta" textAnchor="middle" fontSize={232} fontWeight={700} fill={WHITE} className="font-display">ழ</text>
      <text x={52} y={70} lang="ta" fontSize={44} fontWeight={700} fill="var(--cta)" className="font-display">ல</text>
      <text x={262} y={82} lang="ta" fontSize={44} fontWeight={700} fill="var(--highlight)" className="font-display">ள</text>
    </svg>
  );
}

function Bubbles() {
  return (
    <svg viewBox="0 0 320 460" className="size-full" preserveAspectRatio="xMidYMin slice">
      <g className="font-display" fontWeight={700}>
        <path d="M36 40H238Q262 40 262 64V118Q262 142 238 142H96L60 178 66 142H36Q22 142 22 118V64Q22 40 36 40Z" fill={WHITE} />
        <text x={40} y={102} fontSize={32} fill="var(--cover2-to)">com-fta-ble</text>
        <path d="M112 186H284Q304 186 304 206V246Q304 268 284 268H262L268 298 234 268H112Q92 268 92 246V206Q92 186 112 186Z" fill="var(--cta)" />
        <text x={112} y={238} fontSize={27} fill="var(--cta-foreground)">three beats!</text>
      </g>
    </svg>
  );
}

function Shadow() {
  return (
    <svg viewBox="0 0 320 460" className="size-full" preserveAspectRatio="xMidYMin slice">
      <circle cx={60} cy={60} r={32} fill="var(--cta)" />
      <path d="M60 60 240 270" stroke="var(--cta)" strokeWidth={3} strokeDasharray="8 8" />
      <path d="M216 60H254V270H216Z" fill={WHITE} />
      <path d="M216 90H254M216 120H254M216 150H254M216 180H254M216 210H254M216 240H254" stroke="var(--cover5-to)" strokeWidth={3} />
      <path d="M120 270H320" stroke={WHITE} strokeWidth={4} />
      <path d="M216 270H120L216 158Z" fill="var(--highlight)" fillOpacity={0.45} />
      <text x={148} y={258} fontSize={24} fontWeight={700} fill={WHITE} className="font-serif" fontStyle="italic">θ</text>
    </svg>
  );
}

function Sandhi() {
  return (
    <svg viewBox="0 0 320 460" className="size-full" preserveAspectRatio="xMidYMin slice">
      <g className="font-display" textAnchor="middle" fontWeight={700} lang="hi">
        <text x={168} y={210} fontSize={196} fill="var(--ink)" opacity={0.92}>क</text>
        <text x={58} y={90} fontSize={54} fill={WHITE}>अ</text>
        <text x={274} y={110} fontSize={54} fill={WHITE}>ख</text>
      </g>
    </svg>
  );
}
