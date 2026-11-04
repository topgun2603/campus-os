import { ArrowUpRight, LogIn } from 'lucide-react';
import { Shell } from '../../chrome/shell.tsx';
import { portals, talkHref } from '../../site.ts';
import { Button } from '../../ui/button.tsx';
import { Reveal } from '../../ui/motion.tsx';
import { Corridor } from './doors.tsx';
import { SchoolWalk } from './walk.tsx';

const CLAUSES = [
  ['Your school only.', "Every row carries its school and its branch. A query that forgets to filter gets nothing back, never another school's children."],
  ['AI proposes, a person commits.', 'There is no path from a model to marks, money or a student record.'],
  ['Roles are yours.', 'We ship presets. You clone them and tighten them, module by module and field by field.'],
  ['The phone keeps working.', 'Attendance, homework and chat queue on the phone when the signal drops, and sending them twice is safe.'],
  ['Fees are not ours to hold.', "Money goes to the school's account at settlement. It never rests with the platform."],
  ['Everything is written down.', 'Each change writes its audit entry in the same transaction. If that fails, the change does not happen.'],
];

/** The ERP page: a school with its front wall off, one room to a module. */
export function ErpWorld() {
  const talk = talkHref('School ERP');
  const signIn = portals().console;
  return (
    <Shell world="erp" onDark={false} ctaHref={talk}>
      <SchoolWalk talk={talk} signIn={signIn} />
      <Corridor />

      {/* The notice board at the end of the corridor. */}
      <section className="bg-[var(--sch-wall)] pb-[clamp(4rem,10vh,7rem)] pt-[clamp(3rem,7vh,5rem)]">
        <div className="page-wrap">
          <div className="rounded-[10px] bg-[var(--sch-wood)] p-3 shadow-[0_40px_70px_-44px_var(--ink)] sm:p-4">
            <div className="rounded-[4px] bg-[var(--sch-board)] p-4 sm:p-10">
              <Reveal>
                <div className="relative mx-auto max-w-[980px] rotate-[-0.5deg] bg-white px-5 py-8 text-ink shadow-[0_24px_40px_-24px_black] sm:px-11 sm:py-11">
                  <span aria-hidden="true" className="absolute left-1/2 top-2 size-4 -translate-x-1/2 rounded-full bg-[var(--sch-sari-1)] shadow-[0_2px_3px_rgb(0_0_0/0.4)]" />
                  <p className="font-mono text-xs uppercase tracking-[0.16em]">Circular, for the attention of the Principal</p>
                  <h2 className="mt-3 border-b-2 border-ink pb-5 font-display text-[clamp(2.25rem,5vw,4.5rem)] font-extrabold leading-[0.96] tracking-[-0.045em]">
                    Six things we <span className="block font-serif font-normal italic tracking-[-0.02em] text-[var(--sch-terra)]">will not trade away.</span>
                  </h2>
                  <ol>
                    {CLAUSES.map(([head, body], i) => (
                      <li key={head} className="grid gap-x-6 border-b border-ink/15 py-3.5 sm:grid-cols-[2.5rem_minmax(0,16rem)_1fr]">
                        <span className="font-serif text-2xl italic">{i + 1}.</span>
                        <p className="font-display text-lg font-bold leading-tight tracking-[-0.015em]">{head}</p>
                        <p className="mt-1 text-[15px] leading-relaxed text-[var(--ais-color-text-secondary)] sm:mt-0">{body}</p>
                      </li>
                    ))}
                  </ol>
                  <div className="mt-7 flex flex-wrap items-center justify-between gap-5">
                    <p className="max-w-[28ch] font-serif text-[clamp(1.6rem,2.8vw,2.25rem)] italic leading-[1.05]">Bring us your registers. We will show you your school in it.</p>
                    <div className="flex flex-wrap gap-3">
                      <Button asChild size="lg">
                        <a href={talk}>
                          Talk to us <ArrowUpRight />
                        </a>
                      </Button>
                      <Button asChild size="lg" variant="outline">
                        <a href={signIn}>
                          <LogIn /> Sign in
                        </a>
                      </Button>
                    </div>
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </div>
      </section>
    </Shell>
  );
}
