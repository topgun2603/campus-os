import { ArrowUpRight, Bus, Home } from 'lucide-react';
import { Button } from '../../ui/button.tsx';
import { Phone } from '../../ui/devices.tsx';
import { Reveal } from '../../ui/motion.tsx';
import { BusSide, Skyline } from './art.tsx';
import { Milestone } from './bits.tsx';

/** Sold alone, and the fare with no amount on it. */
export function FareSection() {
  const lines: readonly [string, string][] = [
    ['Fare', 'Per student'],
    ['Paid by', 'The school, to us'],
    ['Families', 'Pay the school, its own way'],
    ['In the bus', 'The crew’s own phone'],
    ['Your ERP', 'Stays where it is'],
  ];
  return (
    <section aria-labelledby="sold-alone" className="relative overflow-hidden bg-gradient-to-br from-hero-from to-hero-to text-white">
      <div className="page-wrap grid items-center gap-14 py-24 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:py-40">
        <Reveal>
          <Milestone cap="14" label="Fare" />
          <h2 id="sold-alone" className="sign-type mt-5 text-[clamp(3.1rem,6vw,6rem)]">
            Already on other software? <span className="block text-cta">Keep it.</span>
          </h2>
          <p className="mt-6 max-w-[33rem] text-[19px] leading-snug text-white/90">
            Transport is sold on its own, to schools happy with what runs the rest of the school. It does not bring a fees module with it, and it does not ask you to move anything else.
          </p>
          <div className="mt-8 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-6">
            <Phone className="w-[176px] flex-none rounded-[30px] p-[6px] ring-white/25" label="A Transport-only parent's app, with two tabs: Home and Bus.">
              <div className="flex h-full flex-col bg-background pt-7 text-ink">
                <div className="flex-1 px-2">
                  <div className="h-[92px] rounded-[12px] bg-gradient-to-br from-hero-from to-hero-to p-2 text-white">
                    <p className="text-[8px] font-semibold">Route 14</p>
                    <p className="sign-small mt-1 text-[22px]">6 min</p>
                    <p className="text-[8px]">to Temple Tank</p>
                  </div>
                  <div className="mt-1.5 rounded-[10px] bg-card p-2 shadow-[0_6px_16px_-10px_rgb(14_35_80/0.35)]">
                    <p className="text-[9px] font-semibold">Temple Tank</p>
                    <p className="text-[8px] text-ink/70">Pickup 7:27 · Drop 3:40</p>
                  </div>
                  <div className="mt-1.5 rounded-[10px] bg-card p-2 shadow-[0_6px_16px_-10px_rgb(14_35_80/0.35)]">
                    <p className="text-[9px] font-bold">Today</p>
                    <p className="text-[8px] text-ink/70">No boardings yet today.</p>
                  </div>
                </div>
                <div className="flex border-t border-ink/10 bg-card py-1.5">
                  <span className="flex flex-1 flex-col items-center text-[8px] text-ink/70">
                    <Home className="size-3" aria-hidden="true" /> Home
                  </span>
                  <span className="flex flex-1 flex-col items-center text-[8px] font-bold text-primary">
                    <Bus className="size-3" aria-hidden="true" /> Bus
                  </span>
                </div>
              </div>
            </Phone>
            <p className="max-w-[17rem] text-[17px] leading-snug">
              A parent at a Transport-only school sees <strong className="font-bold">Bus, and nothing else</strong> beside Home. No tabs for things the school did not buy.
            </p>
          </div>
        </Reveal>

        {/* A conductor's ticket, with no fare printed on it. */}
        <Reveal delay={0.1} className="mx-auto w-full max-w-[420px] lg:mr-0">
          <div className="relative -rotate-[2.5deg] drop-shadow-[0_30px_34px_rgb(0_0_0/0.45)]" role="group" aria-label="How Transport is charged">
            <div className="ticket-tear relative bg-[var(--cream)] px-7 pb-10 pt-9 text-ink">
              <div className="flex items-start justify-between border-b-2 border-dashed border-ink/30 pb-4">
                <div>
                  <p className="font-mono text-[12px] font-semibold tracking-[0.08em]">SCHOOL TRANSPORT</p>
                  <p className="sign-type mt-1 text-[84px]">14</p>
                </div>
                <p className="font-mono text-[11px] leading-snug text-ink/80 [writing-mode:vertical-rl]">NOT A GPS CONTRACT</p>
              </div>
              <dl className="mt-3 divide-y divide-dashed divide-ink/25">
                {lines.map(([k, val]) => (
                  <div key={k} className="grid grid-cols-[92px_1fr] gap-3 py-2.5">
                    <dt className="pt-0.5 font-mono text-[12px] uppercase tracking-[0.04em] text-ink/75">{k}</dt>
                    <dd className="font-display text-[18px] font-bold leading-tight">{val}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-[14px] leading-snug text-ink/85">We tell you the fare when we know your school’s number of students. Ask us.</p>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/** A timetable of what is still being built: plainly not here yet. */
export function AheadSection() {
  const rows: readonly [string, string][] = [
    ['Route optimisation', 'Proposes better routes and re-routes round traffic. A person decides.'],
    ['Safety alerts and escalation', 'A child boarded but never dropped, or an unplanned stop, raised until someone answers.'],
    ['Drop-off handover', 'A young child goes only to a verified collector, or stays on the bus.'],
    ['Pre-trip check', 'The crew ticks the bus’s safety list before Start trip.'],
    ['Not riding, and stop changes', 'A parent tells the bus. The crew’s list follows, and the desk approves a new stop.'],
    ['Compliance register', 'Vehicle and crew papers reminded ahead of expiry, with a service and fuel log.'],
    ['Setup for a school on other software', 'Guardians and staff by spreadsheet, and a checklist with only what Transport needs.'],
  ];
  return (
    <section aria-labelledby="road-ahead" className="bg-highlight text-ink">
      <div aria-hidden="true" className="hazard h-5" />
      <div className="page-wrap py-24 lg:py-40">
        <div className="grid gap-10 lg:grid-cols-12">
          <Reveal className="lg:col-span-4">
            <Milestone cap="14" label="Ahead" />
            <h2 id="road-ahead" className="sign-type mt-5 text-[clamp(3rem,5.6vw,5.4rem)]">
              Road work ahead.
            </h2>
            <p className="mt-5 max-w-[24rem] text-[18px] leading-snug">
              Everything above works today. Nothing on this board does yet. We would rather you read it here than find out after you sign.
            </p>
            <p className="mt-5 max-w-[24rem] rounded-[16px] bg-card p-4 text-[15px] leading-snug">
              <strong className="font-bold">Your school’s own name on it?</strong> White label is built for Learn, and not yet for Transport. If you want it, tell us.
            </p>
          </Reveal>
          <Reveal delay={0.08} className="lg:col-span-8">
            {/* A bus-stand timetable board. */}
            <div className="overflow-hidden rounded-[18px] text-white shadow-[0_40px_60px_-36px_rgb(0_0_0/0.6)]" style={{ background: 'var(--n0)' }}>
              <div className="grid grid-cols-[1fr_auto] gap-4 border-b border-white/15 px-5 py-3 font-mono text-[12px] uppercase tracking-[0.08em] text-white/75 sm:px-6">
                <span>Next on this route</span>
                <span>Status</span>
              </div>
              <ul>
                {rows.map(([name, what]) => (
                  <li key={name} className="grid grid-cols-[1fr_auto] items-center gap-4 border-b border-white/10 px-5 py-3.5 last:border-b-0 sm:px-6">
                    <div>
                      <p className="sign-small text-[21px] leading-tight">{name}</p>
                      <p className="mt-1 text-[14px] leading-snug text-white/80">{what}</p>
                    </div>
                    <span className="rounded-[6px] bg-cta px-2.5 py-1 font-mono text-[12px] font-semibold text-cta-foreground">Coming</span>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </div>
      </div>
      <div aria-hidden="true" className="hazard h-5" />
    </section>
  );
}

/** The end of the line: dusk over the same town, and one thing to press. */
export function ClosingSection({ talk }: { talk: string }) {
  return (
    <section
      aria-labelledby="your-route"
      className="relative overflow-hidden text-white"
      style={{ background: 'linear-gradient(to bottom, var(--n0) 0%, var(--n2) 42%, var(--hero-to) 62%, color-mix(in oklab, var(--cta) 70%, var(--hero-to)) 100%)' }}
    >
      <div className="page-wrap relative z-10 pb-[52vw] pt-24 lg:pb-[29vw] lg:pt-40">
        <Reveal>
          {/* A proper signboard, on its two legs. */}
          <div className="road-sign grid w-full items-end gap-8 rounded-[20px] px-7 py-9 sm:px-12 sm:py-14 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-14">
            <div>
            <p className="font-mono text-[13px] font-medium tracking-[0.06em]">Next stop</p>
            <h2 id="your-route" className="sign-type mt-2 text-[clamp(3rem,6.6vw,7rem)]">
              Your school’s
              <br />
              first route.
            </h2>
            </div>
            <div>
            <p className="max-w-[33rem] text-[18px] leading-snug lg:text-[20px]">
              Tell us how many buses and how many students. We will walk you through a first route and give you the fare per student.
            </p>
            <Button asChild size="lg" className="mt-7">
              <a href={talk}>
                Talk to us about Transport <ArrowUpRight />
              </a>
            </Button>
            </div>
          </div>
        </Reveal>
      </div>
      <svg aria-hidden="true" className="absolute inset-x-0 bottom-0 hidden w-full lg:block" viewBox="0 0 1600 440" preserveAspectRatio="xMinYMax meet">
        <Skyline road={false} />
        <path d="M-10 372H1620" stroke="var(--road)" strokeWidth="26" />
        <path d="M-10 372H1620" stroke="var(--cream)" strokeWidth="2.5" strokeDasharray="16 22" />
        <g transform="translate(1130 334) scale(.92)">
          <BusSide />
        </g>
      </svg>
      <svg aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[46vw] w-full lg:hidden" viewBox="640 90 660 350" preserveAspectRatio="xMidYMax slice">
        <Skyline road={false} />
        <path d="M600 372H1400" stroke="var(--road)" strokeWidth="26" />
        <path d="M600 372H1400" stroke="var(--cream)" strokeWidth="2.5" strokeDasharray="16 22" />
        <g transform="translate(980 334) scale(.92)">
          <BusSide />
        </g>
      </svg>
    </section>
  );
}
