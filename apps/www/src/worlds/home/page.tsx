import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { Shell } from '../../chrome/shell.tsx';
import { PRODUCTS } from '../../products.ts';
import { siteName, talkHref } from '../../site.ts';
import { Button } from '../../ui/button.tsx';
import { Link } from '../../ui/link.ts';
import { Reveal, WordsUp } from '../../ui/motion.tsx';
import { BusMoment, Close, FeeMoment, LessonMoment, ProposalMoment, RegisterMoment, ShopMoment, VacancyMoment } from './moments.tsx';
import { Day } from './sky.tsx';
import { Switchboard } from './switchboard.tsx';

const NO_SCRIPT_SKY = Array.from({ length: 10 }, (_, i) => `[data-stop='${i}']{background:var(--sky-${i})}`).join('');

const dotOf = (key: string) => PRODUCTS.find((p) => p.key === key)!.dot;

/** The umbrella page: one scroll through one day at one school. */
export function HomeWorld() {
  const name = siteName();
  const talk = talkHref();
  const lime = 'var(--ais-color-accent-lime)';
  return (
    <Shell world="home" onDark ctaHref={talk}>
      <noscript>
        <style dangerouslySetInnerHTML={{ __html: NO_SCRIPT_SKY }} />
      </noscript>
      <Day>
        <section data-stop="0" className="flex min-h-[100svh] flex-col justify-end pb-[clamp(7rem,27vh,15rem)] pt-[min(49vw,70vh)] text-white sm:pt-[min(44vw,66vh)]">
          <div className="page-wrap grid items-end gap-6 lg:grid-cols-[1.5fr_1fr]">
            <h1 className="font-display text-[clamp(2.25rem,4.5vw,4.5rem)] font-extrabold leading-[1] tracking-[-0.035em]">
              <WordsUp immediate text="A school is awake before the sun." />{' '}
              <span className="font-serif font-normal italic tracking-[-0.015em]">
                <WordsUp immediate delay={0.3} text={`So is ${name}.`} />
              </span>
            </h1>
            <Reveal delay={0.4}>
              <p className="max-w-[44ch] text-[17px] leading-snug text-white">ERP, Learn, Transport, Vendor and Careers, each at its hour. Sold alone or together.</p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button asChild size="lg">
                  <a href="#the-day">
                    Start the day <ArrowDown />
                  </a>
                </Button>
              </div>
            </Reveal>
          </div>
        </section>

        <BusMoment dot={dotOf('transport')} />
        <RegisterMoment dot={lime} />
        <FeeMoment dot={lime} />
        <ProposalMoment dot={lime} />
        <LessonMoment dot={dotOf('learn')} />
        <ShopMoment dot={dotOf('vendor')} />
        <VacancyMoment dot={dotOf('careers')} />
        <Switchboard />

        <Close>
          <Reveal delay={0.1}>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <a href={talk}>
                  Talk to us <ArrowUpRight />
                </a>
              </Button>
              <ul className="flex flex-wrap items-center gap-1">
                {PRODUCTS.map((p) => (
                  <li key={p.key}>
                    <Link href={p.href} className="inline-flex min-h-11 items-center rounded-full px-3.5 text-[15px] font-semibold text-white underline-offset-4 hover:underline">
                      {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </Close>
      </Day>
    </Shell>
  );
}
