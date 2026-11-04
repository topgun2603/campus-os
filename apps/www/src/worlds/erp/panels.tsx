'use client';

import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion';
import { Check, CloudOff, Copy, Eye, Lock, Pause, Pencil, Play, RotateCcw, ShieldCheck, Unplug, Wifi, X } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Phone } from '../../ui/devices.tsx';
import { EASE } from '../../ui/motion.tsx';

/** Whether the classroom's phone has signal: the card sets it, the drawn teacher shows it. */
export const SignalContext = createContext<{ online: boolean; setOnline: (on: boolean) => void }>({ online: false, setOnline: () => {} });

const press = 'outline-none transition-[filter,background-color] focus-visible:ring-[3px] focus-visible:ring-ink/50';
const CTA = `inline-flex h-12 items-center gap-2 rounded-full bg-cta px-6 font-semibold text-cta-foreground hover:brightness-105 disabled:opacity-60 ${press}`;
const GHOST = `inline-flex h-12 items-center gap-2 rounded-full border border-ink/25 px-6 font-semibold text-ink hover:bg-ink/5 ${press}`;
const TINY = 'font-mono text-[11px] uppercase tracking-[0.1em] text-[var(--ais-color-text-muted)]';

const DEMO = 'A demonstration. Nothing here is saved.';

/* ---------- Front office ---------- */

const STAGES = ['Enquiry', 'Applied', 'Enrolled'];

export function AdmissionsDesk() {
  const [at, setAt] = useState(0);
  const done = at === STAGES.length - 1;
  return (
    <div className="rounded-2xl bg-[var(--sch-wall-warm)] p-4 sm:p-5">
      <div className="relative rounded-md bg-white p-5 shadow-[0_18px_30px_-24px_var(--ink)]">
        <p className={TINY}>Application, sample</p>
        <p className="mt-1 font-display text-2xl font-bold tracking-[-0.02em] text-ink">Zoya Mirza, seeking Class 3</p>
        <p className="text-[15px] text-[var(--ais-color-text-secondary)]">Guardian: Mrs. Nasreen Mirza</p>
        <ol className="mt-4 flex items-center gap-1.5" aria-label="Stage">
          {STAGES.map((s, i) => (
            <li key={s} aria-current={i === at ? 'step' : undefined} className={cn('flex-1 rounded-md py-2 text-center text-sm font-semibold transition-colors', i <= at ? 'bg-ink text-white' : 'bg-ink/10 text-ink')}>
              {s}
            </li>
          ))}
        </ol>
        <AnimatePresence>
          {done ? (
            <motion.p
              initial={{ opacity: 0, scale: 1.5, rotate: -14 }}
              animate={{ opacity: 1, scale: 1, rotate: -7 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.28, ease: EASE }}
              className="absolute right-4 top-4 rounded-md border-[3px] border-[var(--sch-terra)] px-2.5 py-1 font-mono text-xs font-bold uppercase tracking-[0.08em] text-[var(--sch-terra)]"
            >
              On the roster, 3-A
            </motion.p>
          ) : null}
        </AnimatePresence>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {done ? (
          <button type="button" className={GHOST} onClick={() => setAt(0)}>
            <RotateCcw className="size-4" /> Next family
          </button>
        ) : (
          <button type="button" className={CTA} onClick={() => setAt(at + 1)}>
            <Check className="size-5" /> {at === 0 ? 'Take the application' : 'Enrol her'}
          </button>
        )}
        <p className="text-sm text-[var(--ais-color-text-secondary)]">{DEMO}</p>
      </div>
    </div>
  );
}

/* ---------- Accounts window ---------- */

export function ReceiptBook() {
  const [paid, setPaid] = useState<number | null>(null);
  const due = 18450;
  const rs = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  return (
    <div className="grid gap-4 sm:grid-cols-[1fr_1.15fr]">
      <div className="flex flex-col rounded-2xl bg-[var(--ais-module-finance-bg)] p-5 text-ink">
        <p className={TINY}>Kavya Reddy, 5-B, Term 2</p>
        <p className="mt-1 font-display text-[2.75rem] font-extrabold leading-none tracking-[-0.04em] tabular">{rs(due)}</p>
        <p className="mb-4 mt-1 text-[15px]">due. Her father pays from any UPI app.</p>
        <div className="mt-auto flex flex-wrap gap-2">
          <button type="button" className={CTA} onClick={() => setPaid(5000)}>
            Pay ₹5,000
          </button>
          <button type="button" className={GHOST} onClick={() => setPaid(due)}>
            Pay it all
          </button>
        </div>
      </div>
      <div className="relative min-h-[236px] rounded-2xl border-2 border-dashed border-ink/25 bg-white p-5" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          {paid === null ? (
            <motion.p key="none" exit={{ opacity: 0 }} className="grid h-full min-h-[190px] place-items-center text-center font-serif text-2xl italic text-[var(--ais-color-text-secondary)]">
              The receipt prints here.
            </motion.p>
          ) : (
            <motion.div key={paid} initial={{ opacity: 0, y: -18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: EASE }}>
              <p className={TINY}>Receipt, posted to the ledger</p>
              <table className="mt-2 w-full font-mono text-[13px] text-ink">
                <caption className="sr-only">Double entry for this payment</caption>
                <tbody>
                  <tr className="border-b border-ink/15">
                    <th scope="row" className="py-1.5 text-left font-normal">Dr Payment gateway</th>
                    <td className="py-1.5 text-right tabular">{rs(paid)}</td>
                  </tr>
                  <tr className="border-b border-ink/15">
                    <th scope="row" className="py-1.5 text-left font-normal">Cr Fees receivable</th>
                    <td className="py-1.5 text-right tabular">{rs(paid)}</td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-1.5 text-left font-semibold">Still due</th>
                    <td className="py-1.5 text-right font-semibold tabular">{rs(due - paid)}</td>
                  </tr>
                </tbody>
              </table>
              <p className="mt-3 text-sm leading-snug text-[var(--ais-color-text-secondary)]">At settlement it reaches the school's own account. It never rests with us. {DEMO}</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ---------- Class 5-B, no signal ---------- */

const PUPILS = [
  { roll: 5, name: 'Aarti Sawant' },
  { roll: 6, name: 'Abdul Rahman' },
  { roll: 7, name: 'Aditi Rao' },
  { roll: 8, name: 'Bhavesh Patel' },
  { roll: 9, name: 'Fathima Noor' },
  { roll: 10, name: 'Gurpreet Singh' },
  { roll: 11, name: 'Jaya Pillai' },
];
const keyFor = (roll: number) => `5B-1104-${String(roll).padStart(2, '0')}`;
const SEED = [7, 8, 9];

export function OfflineClass() {
  const reduce = useReducedMotion();
  const { online, setOnline } = useContext(SignalContext);
  const [queued, setQueued] = useState<number[]>(SEED);
  const [saved, setSaved] = useState<number[]>([]);
  const [ignored, setIgnored] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const tap = (roll: number) => {
    if (saved.includes(roll) || queued.includes(roll)) return;
    if (online) setSaved((s) => [...s, roll]);
    else setQueued((q) => [...q, roll]);
  };
  const signalBack = () => {
    setOnline(true);
    setIgnored(0);
    if (!queued.length) return;
    setSyncing(true);
    const order = [...queued];
    order.forEach((roll, i) => {
      window.setTimeout(
        () => {
          setQueued((q) => q.filter((r) => r !== roll));
          setSaved((s) => [...s, roll]);
          if (i === order.length - 1) setSyncing(false);
        },
        reduce ? 0 : 420 * (i + 1),
      );
    });
  };
  const reset = () => {
    setOnline(false);
    setQueued(SEED);
    setSaved([]);
    setIgnored(0);
  };

  return (
    <div className="grid items-start gap-4 sm:grid-cols-[230px_1fr]">
      <Phone className="mx-auto w-[230px]">
        <div className="flex h-full flex-col pt-8 text-ink">
          <div className={cn('mx-2.5 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold transition-colors', online ? 'bg-[var(--ais-module-exams-bg)] text-[var(--ais-color-semantic-success)]' : 'bg-[var(--sch-sari-1)] text-white')}>
            {online ? <Wifi aria-hidden="true" className="size-3.5" /> : <CloudOff aria-hidden="true" className="size-3.5" />}
            {online ? 'Back online' : 'No signal. Keep marking.'}
          </div>
          <p className="px-3.5 pt-2 font-display text-lg font-bold tracking-[-0.02em]">Class 5-B</p>
          <ul className="mt-1 flex-1 px-1.5">
            {PUPILS.map((p) => {
              const isSaved = saved.includes(p.roll);
              const isQueued = queued.includes(p.roll);
              return (
                <li key={p.roll}>
                  <button type="button" onClick={() => tap(p.roll)} aria-pressed={isSaved || isQueued} className="flex min-h-11 w-full items-center gap-1.5 border-b border-ink/10 px-2 text-left text-[13px] font-medium outline-none hover:bg-ink/5 focus-visible:ring-2 focus-visible:ring-ink">
                    <span className="flex-1 truncate">{p.name}</span>
                    {isSaved ? (
                      <span className="grid size-5 place-items-center rounded-full bg-[var(--ais-color-semantic-success)] text-white">
                        <Check className="size-3" strokeWidth={3} />
                        <span className="sr-only">saved</span>
                      </span>
                    ) : isQueued ? (
                      <span className="rounded-full bg-cta px-1.5 py-0.5 text-[10px] font-bold text-cta-foreground">Queued</span>
                    ) : (
                      <span aria-hidden="true" className="size-5 rounded-full border-2 border-ink/20" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </Phone>
      <div className="space-y-3">
        <div className="rounded-2xl bg-[var(--sch-wall-warm)] p-3.5">
          <p className={TINY}>Waiting on the phone</p>
          <ul className="mt-2 min-h-[64px] space-y-1 font-mono text-[13px] text-ink" aria-live="polite">
            <AnimatePresence initial={false}>
              {queued.map((r) => (
                <motion.li key={r} layout initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 60 }} transition={{ duration: 0.3 }} className="rounded-md bg-white px-2.5 py-1 tabular">
                  {keyFor(r)}
                </motion.li>
              ))}
            </AnimatePresence>
            {!queued.length ? <li className="font-sans text-sm">Empty. It has all gone across.</li> : null}
          </ul>
        </div>
        <div className="rounded-2xl bg-[var(--ais-module-exams-bg)] p-3.5">
          <p className={TINY}>School's record</p>
          <ul className="mt-2 min-h-[64px] space-y-1 font-mono text-[13px] text-ink" aria-live="polite">
            <AnimatePresence initial={false}>
              {saved.map((r) => (
                <motion.li key={r} layout initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3 }} className="flex justify-between rounded-md bg-white px-2.5 py-1 tabular">
                  {keyFor(r)} <Check aria-hidden="true" className="size-4 text-[var(--ais-color-semantic-success)]" strokeWidth={3} />
                </motion.li>
              ))}
            </AnimatePresence>
            {!saved.length ? <li className="font-sans text-sm">Waiting for the phone.</li> : null}
          </ul>
          {ignored ? <p className="mt-2 rounded-md bg-white px-2.5 py-1.5 text-sm font-semibold text-ink">Sent again: {ignored} already here, 0 duplicates.</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {!online ? (
            <button type="button" className={CTA} onClick={signalBack}>
              <Wifi className="size-5" /> Bring the signal back
            </button>
          ) : (
            <>
              <button type="button" className={CTA} disabled={syncing} onClick={() => setIgnored(saved.length)}>
                Send the batch again
              </button>
              <button type="button" className={GHOST} onClick={reset}>
                <RotateCcw className="size-4" /> Start again
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- Staff room ---------- */

const COVERS = [
  { name: 'Mr. Farhan Ali', why: 'Free period 3, teaches Science' },
  { name: 'Mrs. Rekha Bose', why: 'Free period 3, under her hours' },
  { name: 'Mr. Joseph Thomas', why: 'Free, but already at his cap' },
];

export function CoverStrip() {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <div className="rounded-2xl bg-[var(--ais-module-exams-bg)] p-4">
      <p className="font-display text-lg font-bold leading-tight tracking-[-0.015em] text-ink">Ms. Anita Verma's leave is approved. 8-C, period 3 needs a cover.</p>
      <ul className="mt-3 space-y-1.5">
        {COVERS.map((c, i) => (
          <li key={c.name}>
            <button type="button" aria-pressed={picked === c.name} onClick={() => setPicked(c.name)} className={cn('flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left text-ink outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ink', picked === c.name ? 'bg-cta text-cta-foreground' : 'bg-white hover:bg-white/70')}>
              <span className="font-mono text-sm font-bold">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold leading-tight">{c.name}</span>
                <span className="block text-[13px] leading-tight opacity-80">{c.why}</span>
              </span>
              {picked === c.name ? <Check aria-hidden="true" className="size-4" strokeWidth={3} /> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Level = 'N' | 'R' | 'W' | 'A';
type ModuleKey = 'students' | 'attendance' | 'exams' | 'fees' | 'payroll';
type Scope = 'Own class' | 'Branch' | 'Whole school';
type RoleDraft = { levels: Record<ModuleKey, Level>; scope: Scope; medical: boolean; counsellor: boolean };

const MODULES: { key: ModuleKey; name: string }[] = [
  { key: 'students', name: 'Student records' },
  { key: 'attendance', name: 'Attendance' },
  { key: 'exams', name: 'Exams and marks' },
  { key: 'fees', name: 'Fees' },
  { key: 'payroll', name: 'Payroll' },
];
const PRESETS: Record<'Teacher' | 'Accountant', RoleDraft & { person: string }> = {
  Teacher: { person: 'Ms. Anita Verma', levels: { students: 'R', attendance: 'W', exams: 'W', fees: 'R', payroll: 'N' }, scope: 'Own class', medical: true, counsellor: false },
  Accountant: { person: 'Mr. Suresh Nair', levels: { students: 'R', attendance: 'N', exams: 'N', fees: 'A', payroll: 'W' }, scope: 'Branch', medical: false, counsellor: false },
};
const LEVELS: { key: Level; word: string }[] = [
  { key: 'N', word: 'None' },
  { key: 'R', word: 'Read' },
  { key: 'W', word: 'Write' },
  { key: 'A', word: 'Approve' },
];
const SCOPE_LINE: Record<Scope, string> = { 'Own class': 'Class 5-B only', Branch: 'Every class at this branch', 'Whole school': 'Every branch' };

function Field({ label, value, level }: { label: string; value: string; level: Level }) {
  const hidden = level === 'N';
  const Icon = level === 'R' ? Eye : level === 'W' ? Pencil : level === 'A' ? ShieldCheck : Lock;
  const word = { N: 'Hidden', R: 'Read', W: 'Edit', A: 'Approve' }[level];
  return (
    <div className="flex min-h-[44px] items-center gap-3 border-b border-ink/10 py-1">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase leading-tight tracking-[0.05em] text-[var(--ais-color-text-muted)]">{label}</p>
        {hidden ? <span role="img" aria-label="Hidden" className="mt-0.5 block h-4 w-32 max-w-full rounded bg-ink/20" /> : <p className={cn('truncate text-[15px] font-medium leading-tight text-ink', level !== 'R' && 'underline decoration-dashed decoration-ink/40 underline-offset-4')}>{value}</p>}
      </div>
      <p className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold', hidden ? 'bg-ink/10 text-ink' : level === 'R' ? 'bg-[var(--ais-module-operations-bg)] text-ink' : 'bg-ink text-white')}>
        <Icon aria-hidden="true" className="size-3" /> {word}
      </p>
    </div>
  );
}

export function RoleDesigner() {
  const [base, setBase] = useState<'Teacher' | 'Accountant'>('Teacher');
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const shown = draft ?? PRESETS[base];
  const editing = draft !== null;
  const pick = (r: 'Teacher' | 'Accountant') => {
    setBase(r);
    setDraft(null);
  };
  const change = (patch: Partial<RoleDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const medical: Level = shown.levels.students === 'N' || shown.medical ? 'N' : shown.levels.students;
  const counsellor: Level = shown.levels.students === 'N' || shown.counsellor ? 'N' : shown.levels.students;
  return (
    <div className="rounded-2xl bg-[var(--sch-wall-warm)] p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        {(['Teacher', 'Accountant'] as const).map((r) => (
          <button key={r} type="button" aria-pressed={base === r} onClick={() => pick(r)} className={cn('min-h-11 rounded-full px-4 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ink', base === r ? 'bg-ink text-white' : 'text-ink hover:bg-ink/10')}>
            {r}
          </button>
        ))}
        {editing ? (
          <button type="button" onClick={() => setDraft(null)} className="ml-auto min-h-11 rounded-full px-4 text-sm font-semibold text-ink outline-none hover:bg-ink/10 focus-visible:ring-2 focus-visible:ring-ink">
            Back to the preset
          </button>
        ) : (
          <button type="button" onClick={() => setDraft({ ...PRESETS[base], levels: { ...PRESETS[base].levels } })} className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-full bg-cta px-4 text-sm font-semibold text-cta-foreground outline-none hover:brightness-105 focus-visible:ring-2 focus-visible:ring-ink">
            <Copy className="size-4" /> Clone it, and tighten
          </button>
        )}
      </div>
      <p aria-live="polite" className="mt-2 font-serif text-[1.75rem] italic leading-none text-ink">
        {editing ? `${base}, your school's copy` : `${base}, our preset`}
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-collapse text-sm text-ink">
          <caption className="sr-only">Permission levels for each module</caption>
          <thead>
            <tr className={TINY}>
              <th scope="col" className="py-1 text-left font-normal">Module</th>
              {LEVELS.map((l) => (
                <th key={l.key} scope="col" className="w-11 py-1 text-center text-[10px] font-normal normal-case tracking-normal sm:w-[58px] sm:text-[11px]">{l.word}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MODULES.map((m) => (
              <tr key={m.key} className="border-t border-ink/15">
                <th scope="row" className="pr-1 text-left text-[13px] font-semibold leading-tight sm:text-[14px]">{m.name}</th>
                {LEVELS.map((l) => {
                  const on = shown.levels[m.key] === l.key;
                  return (
                    <td key={l.key} className="text-center">
                      <button type="button" disabled={!editing} aria-pressed={on} aria-label={`${m.name}: ${l.word}`} onClick={() => setDraft((d) => (d ? { ...d, levels: { ...d.levels, [m.key]: l.key } } : d))} className={cn('mx-auto grid size-11 place-items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ink', editing ? 'cursor-pointer hover:bg-ink/10' : 'cursor-not-allowed')}>
                        <span className={cn('size-[18px] rounded-full border-2 transition-colors', on ? 'border-ink bg-ink' : 'border-ink/35 bg-white')} />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-5 border-t border-ink/15 pt-1 text-ink">
        <div className="flex flex-wrap" role="group" aria-label="Reach">
          {(['Own class', 'Branch', 'Whole school'] as Scope[]).map((s) => (
            <button key={s} type="button" aria-pressed={shown.scope === s} disabled={!editing} onClick={() => change({ scope: s })} className={cn('min-h-11 rounded-lg px-2.5 text-[13px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ink', shown.scope === s ? 'bg-ink/15' : '', editing ? 'hover:bg-ink/10' : 'cursor-not-allowed')}>
              {s}
            </button>
          ))}
        </div>
        {(
          [
            ['medical', 'Hide medical notes'],
            ['counsellor', 'Hide counsellor notes'],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className={cn('flex min-h-11 items-center gap-2 text-[13px] font-semibold', editing ? 'cursor-pointer' : 'cursor-not-allowed')}>
            <input type="checkbox" disabled={!editing} checked={shown[k]} onChange={(e) => change({ [k]: e.target.checked })} className="size-[18px] accent-[var(--sch-navy)]" />
            {label}
          </label>
        ))}
      </div>
      <div className="mt-3 rounded-xl bg-white p-3.5 shadow-[0_18px_30px_-24px_var(--ink)]">
        <p className={TINY}>What {PRESETS[base].person} sees. Reach: {SCOPE_LINE[shown.scope]}</p>
        <p className="mt-1 border-b-2 border-ink pb-1.5 font-display text-xl font-bold tracking-[-0.02em] text-ink">Diya Menon, 5-B</p>
        <Field label="Attendance this term" value="94 of 98 days" level={shown.levels.attendance} />
        <Field label="Unit test 2, Maths" value="44 out of 50" level={shown.levels.exams} />
        <Field label="Fees due" value="₹6,200, Term 2" level={shown.levels.fees} />
        <Field label="Medical notes" value="Mild asthma, carries an inhaler" level={medical} />
        <Field label="Counsellor notes" value="Weekly check-in, Fridays" level={counsellor} />
      </div>
      <p className="mt-3 text-sm leading-relaxed text-ink">Nothing here is saved. In the product a change asks you why, and that sentence goes in the audit trail beside your name.</p>
    </div>
  );
}

/* ---------- Exam hall ---------- */

const SCRIPT = [
  { name: 'Meera Joshi', mark: 42 },
  { name: 'Omkar Kulkarni', mark: 37 },
  { name: 'Shreya Ghosh', mark: 46 },
  { name: 'Tanvi Shetty', mark: 39 },
];

export function MarkSheet() {
  const [step, setStep] = useState(0);
  const labels = ['Draft', 'With the HOD', 'Final'];
  return (
    <div className="rounded-2xl bg-[var(--ais-module-exams-bg)] p-4 sm:p-5">
      <div className="rounded-xl bg-white p-4 text-ink">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-ink pb-2">
          <p className="font-display text-xl font-bold tracking-[-0.02em]">8-C, Science, Unit test 2</p>
          <p aria-live="polite" className={cn('rounded-full px-3 py-0.5 text-sm font-bold', step === 2 ? 'bg-ink text-white' : 'bg-[var(--sch-wall-warm)]')}>{labels[step]}</p>
        </div>
        <ul>
          {SCRIPT.map((s) => (
            <li key={s.name} className="flex min-h-10 items-center justify-between border-b border-ink/10 text-[15px]">
              {s.name}
              <span className="font-mono font-semibold tabular">
                {s.mark}<span className="text-[var(--ais-color-text-muted)]"> / 50</span>
                {step === 2 ? <Lock aria-label="Locked" className="ml-2 inline size-3.5" /> : null}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {step === 0 ? (
          <button type="button" className={CTA} onClick={() => setStep(1)}>Send to the HOD</button>
        ) : step === 1 ? (
          <button type="button" className={CTA} onClick={() => setStep(2)}>Sign off, as the HOD</button>
        ) : (
          <button type="button" className={GHOST} onClick={() => setStep(0)}><RotateCcw className="size-4" /> Put it back</button>
        )}
        <p className="text-sm text-ink">{DEMO}</p>
      </div>
    </div>
  );
}

/* ---------- Principal's desk ---------- */

const REASONS = [
  ['Two bills past due', 34],
  ['Paid late last term', 22],
  ['Last reminder unopened', 12],
] as const;

type Verdict = 'open' | 'approved' | 'rejected';

export function ProposalDesk() {
  const [which, setWhich] = useState<'marks' | 'fees'>('fees');
  const [verdict, setVerdict] = useState<Verdict>('open');
  const pick = (c: 'marks' | 'fees') => {
    setWhich(c);
    setVerdict('open');
  };
  const said = which === 'marks' ? 'Q4 reads as correct, with one spelling slip. Give it 3 out of 4?' : 'Remind Mr. Patel on WhatsApp at 18:30?';
  const counts = [
    ['Proposal', 1],
    [which === 'marks' ? 'Marks changed' : 'Reminders sent', verdict === 'approved' ? 1 : 0],
    ['Audit entries', verdict === 'open' ? 0 : 1],
  ] as const;
  return (
    <div className="relative mt-9 rounded-2xl bg-[var(--sch-ochre)] p-3 pt-9">
      {/* A file cover, tab and all. */}
      <div role="tablist" aria-label="Choose a file" className="absolute left-3 top-0 flex -translate-y-1/2 gap-1.5">
        {(
          [
            ['fees', 'Fee reminder'],
            ['marks', 'Exam mark'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={which === k} onClick={() => pick(k)} className={cn('min-h-11 rounded-t-xl rounded-b-sm px-4 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ink', which === k ? 'bg-ink text-white' : 'bg-white text-ink hover:bg-white/80')}>
            {label}
          </button>
        ))}
      </div>
      <div className="rounded-lg bg-white p-4 text-ink sm:p-5">
        {which === 'fees' ? (
          <>
            <p className={TINY}>Risk score, Bhavesh Patel, 3-A</p>
            <ul className="mt-1.5">
              {REASONS.map(([why, pts]) => (
                <li key={why} className="flex items-center justify-between border-b border-ink/15 py-1.5 text-[15px]">
                  {why} <span className="font-mono font-semibold tabular">+{pts}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 flex justify-between text-[15px] font-semibold">
              The score is only the sum of these <span className="font-mono tabular">68</span>
            </p>
          </>
        ) : (
          <div className="erp-ruled rounded-md p-3 [--rule:32px]">
            <p className={TINY}>Scan, 8-C Science, Tanvi Shetty</p>
            <p className="font-serif text-[1.3rem] italic leading-[32px] text-[var(--ais-brand-transport-deep)]">
              Light bends when it goes from water into air. This is called <span className="rounded-[3px] px-1 outline-2 outline-offset-1 outline-dashed outline-[var(--ais-color-semantic-warning)]">refraxion</span>.
            </p>
            <p className="text-sm leading-[32px] text-[var(--ais-color-semantic-warning)]"><b>Flagged:</b> unsure of the circled word. Check the page.</p>
          </div>
        )}
        <div className="mt-3 flex items-start gap-2.5 border-t border-ink/10 pt-3">
          <span className="mt-1 rounded-sm bg-cta px-1.5 py-0.5 font-mono text-[11px] font-bold text-cta-foreground">AI</span>
          <p className="font-display text-[1.375rem] font-semibold leading-tight tracking-[-0.02em]">{said}</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2.5">
          {verdict === 'open' ? (
            <>
              <button type="button" className={CTA} onClick={() => setVerdict('approved')}><Check className="size-5" /> Approve</button>
              <button type="button" className={GHOST} onClick={() => setVerdict('rejected')}><X className="size-5" /> Reject</button>
            </>
          ) : (
            <button type="button" className={GHOST} onClick={() => setVerdict('open')}><RotateCcw className="size-4" /> Put it back</button>
          )}
        </div>
      </div>
      <div className="grid gap-4 p-3 pt-4 text-ink sm:grid-cols-[1.1fr_1.2fr]">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.1em]">What has moved so far</p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={verdict} aria-live="polite" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }} className="mt-0.5 font-serif text-[2.25rem] italic leading-[1]">
              {verdict === 'open' ? 'Nothing.' : verdict === 'approved' ? 'One thing. You moved it.' : 'Still nothing.'}
            </motion.p>
          </AnimatePresence>
        </div>
        <dl className="grid grid-cols-3 gap-2">
          {counts.map(([label, n]) => (
            <div key={label} className="flex flex-col-reverse justify-end">
              <dt className="text-[12px] font-medium leading-tight">{label}</dt>
              <dd className="font-display text-[2.5rem] font-extrabold leading-none tracking-[-0.04em] tabular">{n}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/* ---------- Record room ---------- */

type Row = { id: number; at: string; who: string; did: string; why: string; failed?: boolean };

const ENTRIES: Omit<Row, 'id' | 'at'>[] = [
  { who: 'A. Verma, teacher', did: 'Marked register, 5-B: 38 present', why: 'First period' },
  { who: 'S. Nair, accounts', did: 'Fee concession, B. Patel: ₹0 to ₹2,000', why: 'Sibling, per policy' },
  { who: 'R. Bose, HOD', did: 'Signed off marks, 8-C Science', why: 'Moderated' },
  { who: 'J. Thomas, teacher', did: 'Opened medical notes: masked in this log', why: 'Sick room' },
  { who: 'Principal', did: 'Tightened role, Fees: Read to None', why: 'Only the office needs it' },
  { who: 'F. Ali, teacher', did: 'Confirmed AI reading, Q4: blank to 3 / 4', why: 'Checked against the page' },
  { who: 'Front office', did: 'Advanced applicant, Z. Mirza', why: 'Papers received' },
];
const FAILED: Omit<Row, 'id' | 'at'> = { who: 'S. Nair, accounts', did: 'Fee waiver, O. Kulkarni', why: 'Audit write failed, so it never happened', failed: true };
const clock = (n: number) => {
  const m = 9 * 60 + 12 + n * 7;
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const KEEP = 6;

export function RegisterBook() {
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const visible = useInView(box, { margin: '-10% 0px' });
  const [paused, setPaused] = useState(false);
  const [count, setCount] = useState(KEEP);
  const [failNext, setFailNext] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => ENTRIES.slice(0, KEEP).map((e, i) => ({ ...e, id: i, at: clock(i) })));

  const advance = () => {
    const n = count;
    const entry = failNext ? FAILED : ENTRIES[n % ENTRIES.length]!;
    setRows((r) => [...r.slice(-(KEEP - 1)), { ...entry, id: n, at: clock(n) }]);
    setCount(n + 1);
    if (failNext) setFailNext(false);
  };
  useEffect(() => {
    if (reduce || paused || !visible) return;
    const id = window.setTimeout(advance, failNext ? 700 : 2800);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce, paused, visible, count, failNext]);

  return (
    <div ref={box}>
      {/* The book: a cloth spine down its left edge, and a page. */}
      <div className="flex overflow-hidden rounded-xl shadow-[0_24px_40px_-26px_var(--ink)] ring-1 ring-ink/15">
        <div aria-hidden="true" className="w-4 shrink-0 bg-[var(--sch-terra)] sm:w-7" />
        <div className="erp-ruled min-w-0 flex-1 [--rule:58px]">
          <ul aria-label="A running audit trail, newest at the bottom" className="overflow-hidden" style={{ height: `calc(var(--rule) * ${KEEP})` }}>
            <AnimatePresence initial={false} mode="popLayout">
              {rows.map((r) => (
                <motion.li key={r.id} layout initial={{ opacity: 0, y: 26 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -26 }} transition={{ duration: 0.45, ease: EASE }} className={cn('grid h-[var(--rule)] grid-cols-[3rem_minmax(0,1fr)] content-center gap-x-3 px-3 text-[13px] leading-[1.25] sm:grid-cols-[3.25rem_minmax(0,1.7fr)_minmax(0,1fr)] sm:items-center sm:text-[14px]', r.failed ? 'bg-[color-mix(in_oklab,var(--ais-color-semantic-danger)_12%,white)] text-[var(--ais-color-semantic-danger)]' : 'text-ink')}>
                  <span className="row-span-2 font-mono text-xs tabular sm:row-span-1">{r.at}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] opacity-80">{r.who}</span>
                    <span className={cn('block truncate font-semibold', r.failed && 'line-through')}>{r.did}</span>
                  </span>
                  <span className="col-start-2 truncate font-serif text-[15px] italic sm:col-start-auto sm:text-[1.05rem]">{r.why}</span>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setFailNext(true)} disabled={failNext} className={cn(CTA)}>
          <Unplug className="size-4" /> {failNext ? 'Pulling the wire...' : 'Make the next audit write fail'}
        </button>
        {reduce ? (
          <button type="button" className={GHOST} onClick={advance}>Next entry</button>
        ) : (
          <button type="button" aria-label={paused ? 'Play the register' : 'Pause the register'} onClick={() => setPaused(!paused)} className={`grid size-12 place-items-center rounded-full border border-ink/25 text-ink hover:bg-ink/5 ${press}`}>
            {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
          </button>
        )}
        <p className="text-sm text-[var(--ais-color-text-secondary)]">Sample entries.</p>
      </div>
    </div>
  );
}

/* ---------- A room's card ---------- */

export function RoomCard({ plate, title, accent, body, next, children }: { plate: string; title: string; accent: string; body: string; next?: { href: string; label: string }; children: ReactNode }) {
  return (
    <div className="rounded-[26px] bg-[var(--sch-card)] p-5 shadow-[0_50px_90px_-50px_var(--ink),0_0_0_1px_color-mix(in_oklab,var(--ink)_8%,transparent)] sm:p-7">
      <p className="inline-block rounded-[4px] bg-[var(--sch-flag-navy)] px-2.5 py-1 text-xs font-bold uppercase tracking-[0.08em] text-white">{plate}</p>
      <h2 className="mt-3 font-display text-[clamp(2rem,3.5vw,3.25rem)] font-extrabold leading-[0.98] tracking-[-0.04em] text-ink">
        {title} <span className="block font-serif font-normal italic tracking-[-0.015em] text-[var(--sch-terra)]">{accent}</span>
      </h2>
      <p className="mb-5 mt-3 text-[17px] leading-relaxed text-ink">{body}</p>
      {children}
      {next ? (
        <a href={next.href} className="mt-5 inline-flex min-h-11 items-center gap-1.5 rounded-full text-[15px] font-semibold text-ink underline decoration-ink/30 underline-offset-4 outline-none hover:decoration-ink focus-visible:ring-2 focus-visible:ring-ink">
          Next: {next.label} <span aria-hidden="true">→</span>
        </a>
      ) : null}
    </div>
  );
}
