'use client';

import { motion, useScroll, useTransform } from 'framer-motion';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '../../ui/button.tsx';
import { EASE, WordsUp } from '../../ui/motion.tsx';
import { BusSide, Skyline } from './art.tsx';
import { useCalm } from './bits.tsx';

/**
 * Sunrise, and the 7:10 itself rising over the town like the sun. The town's
 * ground is the map's ground: scroll, and the road on it turns down into the
 * route. The bus drives left to that corner as the hero leaves.
 */
export function Hero({ talk }: { talk: string }) {
  const ref = useRef<HTMLElement>(null);
  const reduce = useCalm();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  const busX = useTransform(scrollYProgress, [0, 1], [0, -640]);
  const numeralY = useTransform(scrollYProgress, [0, 1], [0, 120]);

  return (
    <section
      ref={ref}
      aria-labelledby="transport-title"
      className="relative flex h-dvh min-h-[720px] flex-col overflow-hidden text-white"
      style={{
        background:
          'linear-gradient(to bottom, var(--n0) 0%, var(--n2) 30%, var(--hero-to) 52%, color-mix(in oklab, var(--cta) 62%, var(--hero-to)) 76%, var(--cta) 100%)',
      }}
    >
      {/* The sun, behind the numerals. */}
      <motion.div
        aria-hidden="true"
        className="rv absolute bottom-[16%] right-[-10%] aspect-square w-[64vw] rounded-full lg:bottom-[-2%] lg:right-[10%] lg:w-[44vw]"
        style={{ background: 'radial-gradient(circle, var(--cta) 0 48%, color-mix(in oklab, var(--cta) 40%, transparent) 62%, transparent 72%)' }}
        initial={{ opacity: 0, y: 90 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1.8, ease: EASE }}
      />

      {/* 7:10, rising. */}
      <motion.p
        aria-hidden="true"
        className="sign-type tabular absolute bottom-[19vh] right-[-2vw] select-none text-[46vw] text-[var(--cream)] lg:bottom-[calc(14vw-1vh)] lg:right-[3vw] lg:text-[27vw]"
        style={reduce ? undefined : { y: numeralY }}
      >
        <motion.span className="rv block" initial={{ opacity: 0, y: 120 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.4, ease: EASE, delay: 0.15 }}>
          7:10
        </motion.span>
      </motion.p>

      {/* The town: wide on a laptop, closer on a phone. */}
      <svg aria-hidden="true" className="absolute inset-x-0 bottom-0 hidden w-full lg:block" viewBox="0 0 1600 440" preserveAspectRatio="xMinYMax meet">
        <Skyline />
        <motion.g style={reduce ? undefined : { x: busX }}>
          <motion.g className="rv" initial={{ x: 520, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 1.6, ease: EASE, delay: 0.2 }}>
            <g transform="translate(1090 333) scale(.92)">
              <BusSide />
            </g>
          </motion.g>
        </motion.g>
      </svg>
      <svg aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[34vh] w-full lg:hidden" viewBox="640 90 660 350" preserveAspectRatio="xMidYMax slice">
        <Skyline />
        <motion.g className="rv" initial={{ x: 300, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 1.4, ease: EASE, delay: 0.2 }}>
          <g transform="translate(990 333) scale(.92)">
            <BusSide />
          </g>
        </motion.g>
      </svg>

      <div className="page-wrap relative z-10 pt-[84px] lg:pt-[112px]">
        <div className="max-w-[720px]">
          <p className="inline-flex items-center gap-2.5 font-mono text-[12px] font-medium tracking-[0.04em] text-white/90 lg:text-[13px]">
            <span className="sign-small grid h-7 min-w-9 place-items-center rounded-[6px] bg-cta px-1.5 text-[17px] text-cta-foreground">14</span>
            Transport, morning run
          </p>
          <h1 id="transport-title" className="sign-type mt-3 text-[clamp(2.7rem,5.6vw,5.4rem)] lg:mt-5">
            <WordsUp immediate text="Every parent knows where the 7:10 is." />
          </h1>
          <p className="mt-3 max-w-[32rem] text-[16px] leading-snug text-white/90 lg:mt-5 lg:text-[20px]">
            The crew’s phone is the tracker. There is no box to fit in the bus. Parents see the minutes to their stop, and the school sees every route on the road.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2.5 lg:mt-7 lg:gap-3">
            <Button asChild size="lg" className="h-12 px-5 text-[15px] lg:h-14 lg:px-7 lg:text-[17px]">
              <a href={talk}>
                Talk to us about Transport <ArrowUpRight />
              </a>
            </Button>
            <Button asChild variant="glass" size="lg" className="hidden h-14 sm:inline-flex">
              <a href="#route-14">
                Ride the route <ArrowDown />
              </a>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
