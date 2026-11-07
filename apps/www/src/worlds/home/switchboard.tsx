'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Bus, GraduationCap, IndianRupee, MessageCircle } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { cn } from '../../lib/cn.ts';
import { Link } from '../../ui/link.ts';
import { Reveal } from '../../ui/motion.tsx';

type Key = 'erp' | 'learn' | 'transport' | 'vendor' | 'careers';

const BOARD: { key: Key; name: string; href: string; color: string; note: string; uses: string[] }[] = [
  { key: 'erp', name: 'School ERP', href: '/erp', color: 'var(--cos-color-accent-lime)', note: 'Admissions to payroll', uses: ['Campuses', 'Classes and sections', 'Students', 'Guardians', 'Staff'] },
  { key: 'learn', name: 'Learn', href: '/learn', color: 'var(--home-sun)', note: 'Courses, app, marketplace', uses: ['Classes and sections', 'Students', 'Guardians'] },
  { key: 'transport', name: 'Transport', href: '/transport', color: 'var(--home-orange)', note: 'Routes, crew, live bus', uses: ['Campuses', 'Students', 'Guardians', 'Staff'] },
  { key: 'vendor', name: 'Vendor', href: '/vendor', color: 'var(--cos-brand-vendor-look-cta)', note: 'A catalogue we run', uses: ['Campuses', 'Guardians'] },
  { key: 'careers', name: 'Careers', href: '/careers', color: 'var(--home-ember)', note: 'A network we run', uses: ['Campuses', 'Staff'] },
];

const ROSTER = ['Campuses', 'Classes and sections', 'Students', 'Guardians', 'Staff'];

const TABS: { of: Key; name: string; icon: ComponentType<{ className?: string }>; line: string }[] = [
  { of: 'transport', name: 'Bus', icon: Bus, line: '6 minutes to your stop' },
  { of: 'learn', name: 'Learn', icon: GraduationCap, line: 'Fractions, carry on' },
  { of: 'erp', name: 'Fees', icon: IndianRupee, line: 'Term 2 is due in June' },
  { of: 'erp', name: 'Messages', icon: MessageCircle, line: 'Class 5-B teacher' },
];

const ROW = 92;

const list = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

function Wires({ on }: { on: Set<Key> }) {
  const h = ROW * BOARD.length;
  return (
    <svg viewBox={`0 0 200 ${h}`} preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
      {BOARD.map((p, i) => {
        const y = ROW * i + ROW / 2;
        const d = `M0 ${y} C 110 ${y}, 90 ${h / 2 + (i - 2) * 14}, 200 ${h / 2 + (i - 2) * 14}`;
        const live = on.has(p.key);
        return (
          <g key={p.key}>
            <path d={d} fill="none" stroke="white" strokeOpacity=".16" strokeWidth="2" />
            <motion.path d={d} fill="none" stroke={p.color} strokeWidth="3" initial={false} animate={{ pathLength: live ? 1 : 0, opacity: live ? 1 : 0 }} transition={{ duration: 0.55 }} />
          </g>
        );
      })}
    </svg>
  );
}

export function Switchboard() {
  const [on, setOn] = useState<Set<Key>>(new Set<Key>(['learn', 'transport']));
  const toggle = (k: Key) =>
    setOn((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const held = BOARD.filter((p) => on.has(p.key));
  const usedBy = (row: string) => held.filter((p) => p.uses.includes(row));
  const tabs = TABS.filter((t) => on.has(t.of));

  const source = on.has('erp') ? 'Kept by the ERP. Nothing to bring.' : on.size ? 'Comes free. Fill it from a spreadsheet, checked before anything is written.' : 'Comes free with any product.';

  return (
    <section data-stop="8" className="py-[clamp(6rem,16vh,11rem)] text-white">
      <div className="page-wrap">
        <Reveal>
          <p className="font-mono text-[15px] tracking-[0.08em] tabular">22:40 <span className="ml-2 font-sans tracking-normal text-white/85">The school sleeps. Its roster stays.</span></p>
          <h2 className="mt-5 max-w-[17ch] font-display text-[clamp(2.75rem,6.6vw,6.5rem)] font-extrabold leading-[0.94] tracking-[-0.04em]">
            Buy one. Buy all five. <span className="block font-serif font-normal italic tracking-[-0.02em]">One roster under them.</span>
          </h2>
          <p className="mt-6 max-w-[58ch] text-lg leading-relaxed text-white/90">Already happy with your ERP? Take Transport or Learn beside it. Flip the switches and watch the wires, and what a parent finds on their phone.</p>
        </Reveal>

        <div className="mt-12 grid gap-6 lg:grid-cols-[minmax(0,400px)_minmax(50px,1fr)_minmax(0,320px)_minmax(50px,0.5fr)_auto] lg:gap-0">
          {/* The switches */}
          <ul className="lg:h-[460px]" aria-label="Choose products">
            {BOARD.map((p) => {
              const live = on.has(p.key);
              return (
                <li key={p.key} className="flex items-center gap-3 lg:h-[92px]">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={live}
                    aria-label={p.name}
                    onClick={() => toggle(p.key)}
                    className={cn('relative h-14 w-[92px] shrink-0 rounded-2xl border-2 outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-white/70', live ? 'border-transparent' : 'border-white/30 bg-white/5')}
                    style={live ? { background: p.color } : undefined}
                  >
                    <motion.span
                      className="absolute top-1 grid size-11 place-items-center rounded-xl bg-[var(--home-sil)] font-mono text-[11px] font-bold text-white shadow-md"
                      initial={false}
                      animate={{ x: live ? 40 : 4 }}
                      transition={{ type: 'spring', stiffness: 520, damping: 34 }}
                    >
                      {live ? 'ON' : 'OFF'}
                    </motion.span>
                  </button>
                  <div className="min-w-0 flex-1 py-2.5">
                    <Link href={p.href} className="group inline-flex min-h-7 items-center gap-1 font-display text-[clamp(1.25rem,1.8vw,1.625rem)] font-bold leading-tight tracking-[-0.02em] underline-offset-4 hover:underline">
                      {p.name} <ArrowUpRight aria-hidden="true" className="size-4 opacity-70" />
                    </Link>
                    <p className="text-sm text-white/75">{p.note}</p>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="relative hidden lg:block lg:h-[460px]">
            <Wires on={on} />
          </div>

          {/* The roster */}
          <div className="flex flex-col rounded-[22px] border-2 border-white/25 bg-[color-mix(in_oklab,var(--cos-brand-careers-look-hero-from)_78%,black)] p-5 lg:h-[460px]">
            <p className="font-serif text-[2.25rem] italic leading-none">The roster</p>
            <ul className="mt-4">
              {ROSTER.map((row) => {
                const users = usedBy(row);
                return (
                  <li key={row} className="flex min-h-[46px] items-center justify-between gap-3 border-b border-white/12 text-[15px] font-medium">
                    <span className={cn('transition-colors', users.length ? 'text-white' : 'text-white/60')}>{row}</span>
                    <span className="flex gap-1" aria-hidden="true">
                      {users.map((u) => (
                        <motion.span key={u.key} initial={{ scale: 0 }} animate={{ scale: 1 }} className="size-2.5 rounded-full" style={{ background: u.color }} />
                      ))}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p aria-live="polite" className="mt-4 text-[15px] leading-snug text-white/90">
              {source}
            </p>
            <p className="mt-auto pt-3 text-sm leading-snug text-white/70">The vendor catalogue and the careers network are ours. A school plugs into them.</p>
          </div>

          <div className="relative hidden lg:block lg:h-[460px]">
            <svg viewBox="0 0 100 460" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
              <path d="M0 230H100" stroke="white" strokeOpacity=".16" strokeWidth="2" />
              <motion.path d="M0 230H100" stroke="white" strokeWidth="3" initial={false} animate={{ pathLength: tabs.length ? 1 : 0, opacity: tabs.length ? 1 : 0 }} transition={{ duration: 0.5 }} />
            </svg>
          </div>

          {/* The parent's phone */}
          <div className="mx-auto w-[236px] lg:mx-0">
            <div className="h-[460px] rounded-[34px] bg-black p-2 ring-1 ring-white/25">
              <div className="flex h-full flex-col overflow-hidden rounded-[27px] bg-[var(--cos-color-surface-paper)] text-ink">
                <p className="px-4 pb-2 pt-5 font-display text-lg font-bold tracking-[-0.02em]">Sana's parent</p>
                <div className="flex-1 space-y-2 overflow-hidden px-3">
                  <AnimatePresence initial={false}>
                    {tabs.map((t) => (
                      <motion.div key={t.name} layout initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.94 }} transition={{ duration: 0.3 }} className="rounded-xl bg-white p-3 shadow-sm">
                        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--cos-color-text-muted)]">{t.name}</p>
                        <p className="text-sm font-semibold leading-snug">{t.line}</p>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  {!tabs.length ? <p className="px-1 pt-2 text-sm text-[var(--cos-color-text-secondary)]">Nothing here yet. {on.size ? 'Vendor and Careers have their own sites.' : 'Switch a product on.'}</p> : null}
                </div>
                <ul className="flex justify-around border-t border-ink/10 bg-white px-1 py-2" aria-label="The tabs this school's parents see">
                  {tabs.map((t) => (
                    <motion.li key={t.name} layout className="flex flex-col items-center gap-0.5 text-[10px] font-semibold">
                      <t.icon className="size-5" />
                      {t.name}
                    </motion.li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>

        <p aria-live="polite" className="mt-10 max-w-[32ch] font-serif text-[clamp(1.75rem,3vw,2.75rem)] italic leading-[1.08] lg:max-w-[60ch]">
          {held.length === 0 ? 'Nothing on. The school runs as it did yesterday.' : `${list(held.map((p) => p.name))} on one roster. ${tabs.length ? `The parent's app shows ${list(tabs.map((t) => t.name))}, and nothing else.` : 'The parent app stays out of it.'}`}
        </p>
      </div>
    </section>
  );
}
