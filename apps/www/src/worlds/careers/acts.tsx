'use client';

import { motion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { useCalm } from './calm.ts';
import { ArrowRight } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '../../ui/button.tsx';
import { Reveal } from '../../ui/motion.tsx';

/** One word of a sentence, which lights as the page passes it. */
function Lit({ word, p, from, to, ember }: { word: string; p: MotionValue<number>; from: number; to: number; ember: boolean }) {
  const opacity = useTransform(p, [from, to], [0.16, 1]);
  return (
    <motion.span style={{ opacity }} className={ember ? 'italic text-cta' : undefined}>
      {word}{' '}
    </motion.span>
  );
}

const LINE = 'A network for teachers and school staff. Nobody else is in the room.';
const EMBER = new Set(['Nobody', 'else', 'is', 'in', 'the', 'room.']);

/** The one sentence between the stage and the board. */
export function Line() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useCalm();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start 78%', 'end 62%'] });
  const words = LINE.split(' ');
  return (
    <section ref={ref} className="careers-night">
      <div className="page-wrap flex min-h-[86vh] items-center py-24">
        <div>
          <h2 className="max-w-[17ch] font-serif text-[clamp(2.9rem,7.6vw,7.25rem)] font-normal leading-[1] tracking-[-0.02em]">
            {reduce
              ? LINE
              : words.map((w, i) => (
                  <Lit key={i} word={w} p={p} from={i / words.length} to={(i + 1.4) / words.length} ember={EMBER.has(w) && i > 6} />
                ))}
          </h2>
          <p className="mt-8 max-w-md text-[17px] leading-relaxed text-white/75">
            Students and graduates are not on it, so children’s data never is. Only schools holding the Careers product post a role.
          </p>
        </div>
      </div>
    </section>
  );
}

export function Curtain({ portal }: { portal: string }) {
  return (
    <section className="careers-night relative isolate overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 -z-10 h-[70%]"
        style={{ background: 'radial-gradient(50% 100% at 50% 100%, color-mix(in oklab, var(--cta) 26%, transparent), transparent 75%)' }}
      />
      <div className="page-wrap flex min-h-[88vh] flex-col items-center justify-center py-24 text-center">
        <Reveal>
          <h2 className="font-serif text-[clamp(3.5rem,11vw,11rem)] font-normal leading-[0.94] tracking-[-0.025em]">
            The chalk is new.
            <br />
            <span className="italic text-cta">The room is yours.</span>
          </h2>
        </Reveal>
        <Reveal delay={0.15} className="mt-10 flex flex-col items-center gap-4">
          <Button asChild size="lg">
            <a href={portal}>
              Walk in <ArrowRight />
            </a>
          </Button>
          <p className="max-w-sm font-mono text-[12px] leading-relaxed text-white/70">The portal is in preview, on demo data, until the live network opens.</p>
        </Reveal>
      </div>
    </section>
  );
}
