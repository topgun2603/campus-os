'use client';

import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button } from '../../ui/button.tsx';
import { Browser } from '../../ui/devices.tsx';
import { Reveal, Stagger, StaggerItem, WordsUp } from '../../ui/motion.tsx';
import { leafCloud, Leaves, Mango } from './art.tsx';

const GROW = [
  { title: 'Open your studio', body: 'Your mobile number, your name and your state. It is free to start.' },
  { title: 'Build your course', body: 'Video, written lessons, PDFs, quizzes and assignments, plus Shorts.' },
  { title: 'Verify PAN and bank', body: 'Selling opens once your payout account is active in your name.' },
  { title: 'Get reviewed, then paid', body: 'Each sale is split at the payment partner and settled to your bank.' },
] as const;

/** Teachers: the same tree, from the other side. They plant their own. */
export function Teach({ learn }: { learn: string }) {
  return (
    <section className="relative overflow-hidden bg-mint pt-16 text-ink lg:pt-28">
      <div className="page-wrap grid items-center gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,7fr)]">
        <div>
          <h2 className="learn-big text-[clamp(3.2rem,7.6vw,6.8rem)] text-ink">
            <WordsUp text="Know your subject?" /> <em className="block font-serif font-normal italic tracking-[-0.02em] text-primary"><WordsUp text="Plant your own tree." /></em>
          </h2>
          <Reveal>
            <p className="mt-5 max-w-[27em] text-[17px] leading-snug lg:text-[20px]">
              Record your lessons once and sell them to families across India. No school needed. Your own studio, your own courses, your own payouts.
            </p>
            <Button asChild variant="primary" size="lg" className="mt-7">
              <a href={`${learn}/teach`}>
                Start teaching <ArrowRight />
              </a>
            </Button>
          </Reveal>
        </div>
        <Reveal>
          <Browser address="Your studio" label="A teacher's studio with a sample sales statement: three courses, what each sold and what was settled.">
            <div className="p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-display text-[22px] font-bold tracking-[-0.02em]">Sales, this month</p>
                <span className="rounded-full bg-highlight px-3 py-1 text-[12px] font-semibold text-highlight-ink">Sample figures</span>
              </div>
              <div className="mt-4 overflow-hidden rounded-[16px] border border-ink/10 text-[13px] sm:text-[14px]">
                <div className="grid grid-cols-[minmax(0,1fr)_56px_92px] gap-2 bg-mint px-3 py-2 font-semibold text-mint-ink sm:grid-cols-[minmax(0,1fr)_72px_120px] sm:px-4">
                  <span>Course</span>
                  <span className="text-right">Sold</span>
                  <span className="text-right">Settled</span>
                </div>
                {[
                  ['Trigonometry, Class 10', '34', '₹21,420'],
                  ['Physics numericals, Class 12', '19', '₹17,955'],
                  ['Board exam revision', '12', '₹4,680'],
                ].map(([course, sold, paid]) => (
                  <div key={course} className="grid grid-cols-[minmax(0,1fr)_56px_92px] gap-2 border-t border-ink/10 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_72px_120px] sm:px-4">
                    <span className="truncate font-medium">{course}</span>
                    <span className="text-right font-mono">{sold}</span>
                    <span className="text-right font-mono">{paid}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[13px] leading-snug text-ink/85">
                The platform fee on each course is in your studio before you sell. A change never touches a sale already made.
              </p>
            </div>
          </Browser>
        </Reveal>
      </div>

      {/* Four stages of one tree, standing on the same ground. */}
      <div className="relative mt-14 lg:mt-20">
        <Stagger className="page-wrap relative z-10 grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4 lg:gap-x-8">
          {GROW.map((g, i) => (
            <StaggerItem key={g.title} className="flex flex-col">
              <div className="flex h-[150px] items-end lg:h-[230px]">
                <Sapling stage={i} />
              </div>
              <div className="h-[6px] rounded-full bg-ink" />
              <h3 className="mt-3 font-display text-[19px] font-bold leading-tight tracking-[-0.02em] lg:text-[24px]">{g.title}</h3>
              <p className="mt-1 text-[14px] leading-snug text-ink/85 lg:text-[16px]">{g.body}</p>
            </StaggerItem>
          ))}
        </Stagger>
        <div aria-hidden="true" className="mt-10 h-5 bg-ink lg:mt-14" />
      </div>
    </section>
  );
}

function Sapling({ stage }: { stage: number }) {
  const art = useMemo(
    () =>
      [
        leafCloud(0, 0, 0, 0, 0, 1),
        leafCloud(0, -54, 24, 14, 7, 2, [2, 3, 4], 0.56),
        leafCloud(0, -112, 62, 44, 34, 3, [1, 2, 3, 4], 0.72),
        leafCloud(0, -156, 104, 66, 86, 4, [0, 1, 2, 3, 4], 0.86),
      ][stage]!,
    [stage],
  );
  return (
    <svg viewBox="-130 -240 260 240" className="h-full w-auto overflow-visible" aria-hidden="true">
      {stage === 0 ? <ellipse cx={0} cy={-11} rx={13} ry={9} fill="var(--cover1-to)" stroke="var(--ink)" strokeWidth={3} /> : null}
      {stage === 1 ? <path d="M0 0C0-20 0-36 0-52" stroke="var(--ink)" strokeWidth={6} strokeLinecap="round" fill="none" /> : null}
      {stage === 2 ? <path d="M-7 0C-4-40-3-70-2-112H3C4-70 5-40 8 0Z" fill="var(--ink)" /> : null}
      {stage === 3 ? (
        <>
          <path d="M-15 0C-8-50-8-100-5-158H6C8-100 9-50 16 0Z" fill="var(--ink)" />
          <path d="M-4-90C-30-112-50-124-76-136M4-104C30-122 50-132 76-142" stroke="var(--ink)" strokeWidth={7} strokeLinecap="round" fill="none" />
        </>
      ) : null}
      <Leaves items={art} />
      {stage === 3 ? (
        <>
          <Mango x={-64} y={-128} s={0.56} stem={12} />
          <Mango x={22} y={-102} s={0.62} stem={12} />
          <Mango x={72} y={-138} s={0.52} stem={12} />
        </>
      ) : null}
    </svg>
  );
}

const BRANDS: readonly { name: string; vars: CSSProperties }[] = [
  { name: 'Forest', vars: {} },
  {
    name: 'River',
    vars: {
      '--primary': 'var(--cover2-to)',
      '--hero-to': 'var(--cover2-from)',
      '--ink': 'color-mix(in oklab, var(--cover2-to) 58%, black)',
      '--cta': 'var(--highlight)',
    } as CSSProperties,
  },
  {
    name: 'Plum',
    vars: {
      '--primary': 'var(--cover5-to)',
      '--hero-to': 'var(--cover5-from)',
      '--ink': 'color-mix(in oklab, var(--cover5-to) 58%, black)',
      '--cta': 'color-mix(in oklab, var(--cta) 80%, var(--cover4-from))',
    } as CSSProperties,
  },
];

/** Schools and coaching centres: the same tree in their own colours. It really repaints. */
export function OwnColours({ talk }: { talk: string }) {
  const [at, setAt] = useState(0);
  const leaves = useMemo(
    () => [
      ...leafCloud(0, -170, 118, 74, 90, 41, [0, 1, 2, 3, 4], 0.88),
      ...leafCloud(-74, -116, 60, 40, 26, 42, [0, 1, 2, 3], 0.82),
      ...leafCloud(76, -116, 60, 40, 26, 43, [0, 1, 2, 3], 0.82),
    ],
    [],
  );
  const brand = BRANDS[at]!;
  return (
    <section className="bg-background py-14 lg:py-24">
      <div className="page-wrap grid items-center gap-x-12 gap-y-6 lg:grid-cols-[1fr_auto]">
        <div>
          <p className="font-mono text-[12px] font-medium uppercase tracking-[0.12em] text-primary">For schools and coaching centres</p>
          <h2 className="learn-big mt-3 text-[clamp(2.4rem,5.4vw,4.8rem)] text-ink">Your name on the same tree.</h2>
          <p className="mt-4 max-w-[34em] text-[16px] leading-snug text-ink/85 lg:text-[19px]">
            Learn can wear your brand, your colours and your own web address, with a Learn app built under your name. Your courses, your families.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <div role="group" aria-label="Try a colour" className="flex gap-1.5">
              {BRANDS.map((b, i) => (
                <button
                  key={b.name}
                  type="button"
                  aria-pressed={at === i}
                  onClick={() => setAt(i)}
                  className={cn(
                    'h-11 rounded-full border-2 px-4 text-[14px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    at === i ? 'border-ink bg-ink text-white' : 'border-ink/25 bg-card text-ink hover:border-ink',
                  )}
                >
                  {b.name}
                </button>
              ))}
            </div>
            <Button asChild variant="outline" size="default" className="h-11">
              <a href={talk}>
                Talk to us <ArrowRight />
              </a>
            </Button>
          </div>
        </div>
        <motion.div key={brand.name} initial={{ scale: 0.97 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 16 }} style={brand.vars} className="mx-auto">
          <svg viewBox="-170 -280 340 290" className="h-[220px] w-auto overflow-visible lg:h-[300px]" role="img" aria-label={`The tree repainted in ${brand.name} colours.`}>
            <circle cx={0} cy={-140} r={138} fill="var(--cta)" />
            <path d="M-18 6C-8-50-8-100-6-170H7C9-100 9-50 20 6Z" fill="var(--ink)" />
            <path d="M-4-96C-30-112-52-120-82-128M4-104C30-118 52-126 82-132" stroke="var(--ink)" strokeWidth={8} strokeLinecap="round" fill="none" />
            <Leaves items={leaves} />
            <Mango x={-78} y={-126} s={0.68} stem={14} />
            <Mango x={-8} y={-96} s={0.68} stem={14} />
            <Mango x={84} y={-130} s={0.68} stem={14} />
            <path d="M-170 6H170" stroke="var(--ink)" strokeWidth={6} strokeLinecap="round" />
          </svg>
        </motion.div>
      </div>
    </section>
  );
}

const EVENING_TREE = [
  ...leafCloud(0, -236, 170, 96, 130, 61, [0, 0, 0, 1], 1.15),
  ...leafCloud(-110, -176, 84, 48, 36, 62, [0, 0, 1], 1.05),
  ...leafCloud(112, -180, 84, 48, 36, 63, [0, 0, 1], 1.05),
];

/** Evening on the same tree: the sun from the top of the page, going down. */
export function Evening({ learn }: { learn: string }) {
  return (
    <section className="grain relative isolate overflow-hidden bg-hero-from pb-[52vw] pt-24 text-center text-white lg:pb-[27vw] lg:pt-32">
      <div className="page-wrap relative z-10">
        <h2 className="learn-big mx-auto max-w-[9em] text-[clamp(3.4rem,10.4vw,9.4rem)]">
          <WordsUp text="Plant the first" /> <em className="font-serif font-normal italic text-cta"><WordsUp text="question." /></em>
        </h2>
        <Reveal className="mt-7 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg">
            <a href={`${learn}/sign-up`}>
              Join free and add your child <ArrowRight />
            </a>
          </Button>
          <Button asChild variant="glass" size="lg">
            <a href={learn}>Browse courses</a>
          </Button>
        </Reveal>
      </div>
      <div aria-hidden="true" className="absolute bottom-[-46vw] left-1/2 aspect-square w-[92vw] -translate-x-1/2 rounded-full bg-cta lg:bottom-[-38vw] lg:w-[64vw]" />
      <svg aria-hidden="true" viewBox="0 0 1440 220" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-[11vw] w-full">
        <path d="M0 120C240 40 460 60 720 120 980 170 1220 80 1440 110V220H0Z" fill="var(--ink)" />
      </svg>
      <svg aria-hidden="true" viewBox="-200 -340 400 350" className="absolute bottom-[3vw] left-[calc(50%-34vw)] w-[44vw] overflow-visible lg:left-[calc(50%-29vw)] lg:w-[22vw]">
        <path d="M-22 10C-10-60-10-130-7-220H8C10-130 10-60 24 10Z" fill="var(--ink)" />
        <path d="M-4-120C-40-146-70-160-110-172M4-136C40-156 70-170 112-178" stroke="var(--ink)" strokeWidth={10} strokeLinecap="round" fill="none" />
        <Leaves items={EVENING_TREE} />
        <Mango x={-96} y={-168} s={0.8} stem={14} />
        <Mango x={18} y={-132} s={0.8} stem={14} />
        <Mango x={108} y={-172} s={0.8} stem={14} />
      </svg>
    </section>
  );
}
