'use client';

import { motion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { useCalm } from './calm.ts';
import { ArrowUpRight } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '../../ui/button.tsx';

/**
 * The second half, for schools. None of it is built yet: the console's posting
 * form and pipeline are S4-WEB-50 on top of S4-API-49, so the whole act wears
 * "Coming". One word on the stage at a time, in the pipeline's own order.
 */
const CUES = [
  { word: 'Post', say: 'Write a role once. It is published while your school holds the Careers product.' },
  { word: 'Applied', say: 'The people who applied, with their profile and resume.' },
  { word: 'Shortlisted', say: 'You see a candidate only through an application to your own posting.' },
  { word: 'Interview', say: 'Move them along a board. Every move on the record.' },
  { word: 'Offer', say: 'They see where they stand at the same moment you do.' },
  { word: 'Hired', say: 'A person in a classroom. That was always the point.' },
];

function Cue({ i, p, word, say }: { i: number; p: MotionValue<number>; word: string; say: string }) {
  const span = 1 / CUES.length;
  const a = i * span;
  const b = a + span;
  const first = i === 0;
  const last = i === CUES.length - 1;
  const opacity = useTransform(p, [a, a + span * 0.2, b - span * 0.2, b], [first ? 1 : 0, 1, 1, last ? 1 : 0]);
  const y = useTransform(p, [a, a + span * 0.25, b - span * 0.25, b], [first ? 0 : 36, 0, 0, last ? 0 : -36]);
  return (
    <motion.div className={`absolute inset-0 grid place-content-center text-center ${first ? '' : 'rv'}`} style={{ opacity, y }}>
      <p className={`font-serif text-[clamp(4.25rem,17vw,17rem)] font-normal leading-none tracking-[-0.03em] ${last ? 'italic text-cta' : ''}`}>{word}</p>
      <p className="mx-auto mt-5 max-w-md px-4 text-[17px] leading-relaxed text-white/80">{say}</p>
    </motion.div>
  );
}

export function Wings({ portal }: { portal: string }) {
  const ref = useRef<HTMLElement>(null);
  const reduce = useCalm();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const beam = useTransform(p, [0, 1], [-5, 5]);

  const head = (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-center">
      <h2 className="font-mono text-[13px] uppercase tracking-[0.14em] text-white/85">For schools: post a role, see who applied</h2>
      <span className="bg-cta px-2.5 py-1 font-mono text-[12px] font-bold uppercase tracking-[0.12em] text-cta-foreground">Coming</span>
    </div>
  );

  if (reduce) {
    return (
      <section className="careers-night py-24" aria-label="For schools, coming">
        <div className="page-wrap">
          {head}
          <ol className="mx-auto mt-10 max-w-xl space-y-8 text-center">
            {CUES.map((c) => (
              <li key={c.word}>
                <p className="font-serif text-[64px] leading-none">{c.word}</p>
                <p className="mt-2 text-[17px] text-white/80">{c.say}</p>
              </li>
            ))}
          </ol>
          <More portal={portal} />
        </div>
      </section>
    );
  }

  return (
    <>
      <section ref={ref} className="careers-night relative h-[420vh]" aria-label="For schools, coming">
        <div className="sticky top-0 flex h-dvh flex-col overflow-hidden pb-10 pt-24">
          {/* The same light, now on one word at a time. */}
          <motion.div aria-hidden="true" className="careers-beam pointer-events-none absolute -top-6 left-1/2 -ml-[320px] h-[86vh] w-[640px] origin-top opacity-60" style={{ rotate: beam }} />
          <div className="page-wrap relative">{head}</div>
          <div className="relative flex-1">
            {CUES.map((c, i) => (
              <Cue key={c.word} i={i} p={p} word={c.word} say={c.say} />
            ))}
          </div>
        </div>
      </section>
      <div className="careers-night pb-20">
        <div className="page-wrap">
          <More portal={portal} />
        </div>
      </div>
    </>
  );
}

function More({ portal }: { portal: string }) {
  return (
    <div className="mt-10 flex flex-col items-center gap-4 text-center">
      <p className="max-w-lg text-[17px] leading-relaxed text-white/80">
        A school’s posting form and applicant board are coming to the console. Today you can walk through the candidate’s side of the portal, on demo data.
      </p>
      <Button asChild variant="glass" size="lg">
        <a href={portal}>
          See what candidates see <ArrowUpRight />
        </a>
      </Button>
    </div>
  );
}
