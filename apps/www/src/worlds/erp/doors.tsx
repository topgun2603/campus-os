'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { cn } from '../../lib/cn.ts';

/** The rest of the ERP: a school corridor. Each door is a module; two are not built yet. */
type Door = { name: string; line: string; paint: string; coming?: boolean };

const DOORS: Door[] = [
  { name: 'Student records', paint: 'terra', line: 'One record for each child, with fields a role can be kept from.' },
  { name: 'Homework', paint: 'dado', line: 'Set it, hand it in, mark it. It queues on a phone with no signal.' },
  { name: 'Messages', paint: 'safe', line: 'Chat with quiet hours, and no private line between an adult and a child who are not linked.' },
  { name: 'Library', paint: 'ochre', line: 'Search, issue, return and overdue fines, for pupils and for staff.' },
  { name: 'Hostel', paint: 'sari-2', line: 'A bed grid for allotment, maintenance tickets and bookable spaces.' },
  { name: 'Payroll', paint: 'terra', line: 'The staff register, payroll runs and leave approvals.' },
  { name: 'Appraisal', paint: 'dado', line: 'Evidence from the ERP itself, five competencies, locked when final.' },
  { name: 'Certificates', paint: 'safe', line: 'Pick the type and the child, preview, issue with a number.' },
  { name: 'Events', paint: 'ochre', line: 'Draft, publish to an audience, cancel, and a calendar feed.' },
  { name: 'Alumni', paint: 'sari-2', line: 'An opt-in register, campaigns, and 80G receipts with no gaps.' },
  { name: 'Group view', paint: 'terra', line: 'Attendance, fees and marks by branch, with small groups kept out of the numbers.' },
  { name: 'Exam Studio', paint: 'dado', line: 'Claude drafts a paper. A teacher locks, swaps and confirms it.' },
  { name: 'Sports', paint: 'steel-dark', coming: true, line: 'Coming. Teams, fixtures and achievements are not built yet.' },
  { name: 'Stock', paint: 'steel-dark', coming: true, line: 'Coming. Purchases, issue and reorder alerts are not built yet.' },
];

export function Corridor() {
  const [open, setOpen] = useState('Library');
  const door = DOORS.find((d) => d.name === open)!;
  return (
    <section className="relative overflow-hidden bg-[var(--sch-wall)] pt-16 lg:pt-20">
      <div className="page-wrap">
        <div className="mb-8 min-h-[92px] max-w-[760px]" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={door.name} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              <p className="font-serif text-[clamp(2.25rem,4.4vw,4rem)] italic leading-none text-[var(--sch-terra)]">{door.name}</p>
              <p className="mt-2 text-xl leading-snug text-ink">{door.line}</p>
            </motion.div>
          </AnimatePresence>
        </div>
        <ul className="relative z-10 grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-5 lg:grid-cols-7 lg:gap-x-5">
          {DOORS.map((d) => {
            const on = d.name === open;
            return (
              <li key={d.name}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setOpen(d.name)}
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse') setOpen(d.name);
                  }}
                  className="group block w-full rounded-t-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ink"
                >
                  <span className="relative block aspect-[5/8] rounded-t-md bg-[var(--sch-wood-dark)] p-1 [perspective:800px]">
                    <span className="absolute inset-1 rounded-t-sm bg-[color-mix(in_oklab,var(--sch-sun)_72%,white)]" />
                    <motion.span
                      className={cn('absolute inset-1 flex origin-left flex-col gap-1.5 rounded-t-sm p-2', d.coming && 'border-2 border-dashed border-white/70')}
                      style={{ background: `var(--sch-${d.paint})` }}
                      initial={false}
                      animate={{ rotateY: on ? -58 : 0 }}
                      transition={{ duration: 0.45 }}
                    >
                      <span className="flex-[1.4] rounded-[2px] bg-black/10" />
                      <span className="flex-[1] rounded-[2px] bg-black/10" />
                      <span aria-hidden="true" className="absolute right-1.5 top-1/2 size-2 rounded-full bg-[var(--sch-brass)]" />
                    </motion.span>
                  </span>
                  <span className="relative z-10 mt-1.5 block text-center text-[13px] font-semibold leading-tight text-ink sm:text-sm">{d.name}</span>
                  {d.coming ? <span className="block text-center font-mono text-[11px] font-semibold uppercase text-[var(--sch-terra)]">Coming</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div aria-hidden="true" className="mt-6 h-10 bg-[var(--sch-oxide)]" />
    </section>
  );
}
