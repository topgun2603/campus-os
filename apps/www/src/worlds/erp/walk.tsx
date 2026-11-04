'use client';

import { motion, useMotionValue, useMotionValueEvent, useScroll } from 'framer-motion';
import { ArrowUpRight, LogIn } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button } from '../../ui/button.tsx';
import { AccountsRoom, ClassroomRoom, ExamRoom, OfficeRoom, PrincipalRoom, RecordsRoom, ROOM_RECT, SchoolArt, StaffRoom, type RoomKey } from './art.tsx';
import { AdmissionsDesk, CoverStrip, MarkSheet, OfflineClass, ProposalDesk, ReceiptBook, RegisterBook, RoleDesigner, RoomCard, SignalContext } from './panels.tsx';
import { useCalm } from '../../ui/motion.tsx';

/**
 * The page's one idea: a school with its front wall off. On a wide screen the
 * drawing stays put and a camera moves through it as the cards scroll past. The
 * camera is measured from where each `[data-stop]` really is, and holds while a
 * room is being read. On a phone each room is its own cropped picture and card.
 */
type Side = 'L' | 'R';

const TOUR: { k: RoomKey; side: Side; does: string; Art: ComponentType<{ online?: boolean }> }[] = [
  { k: 'office', side: 'L', does: 'Admissions', Art: OfficeRoom },
  { k: 'accounts', side: 'R', does: 'Fees and receipts', Art: AccountsRoom },
  { k: 'classroom', side: 'L', does: 'Attendance and homework', Art: ClassroomRoom },
  { k: 'staff', side: 'R', does: 'Timetable, covers and roles', Art: StaffRoom },
  { k: 'exams', side: 'L', does: 'Exams and marks', Art: ExamRoom },
  { k: 'principal', side: 'R', does: 'Approvals and AI proposals', Art: PrincipalRoom },
  { k: 'records', side: 'R', does: 'The audit trail', Art: RecordsRoom },
];

const hrefOf = (k: RoomKey) => `#room-${k}`;

type Cam = { x: number; y: number; s: number };

function wideCam(W: number, H: number): Cam {
  // The building fills the screen under the headline: ground at the bottom edge.
  const s = Math.min(W / 1600, (H - 200) / (1000 - 142));
  return { s, x: (W - 1600 * s) / 2, y: H - 1000 * s };
}

function roomCam(k: RoomKey, side: Side, W: number, H: number): Cam {
  const r = ROOM_RECT[k];
  const left = side === 'L' ? 20 : W * 0.53;
  const right = side === 'L' ? W * 0.47 : W - 20;
  const top = 84;
  const bottom = H - 20;
  const s = Math.min((right - left) / (r.w + 16), (bottom - top) / (r.h + 16));
  return { s, x: (left + right) / 2 - (r.x + r.w / 2) * s, y: (top + bottom) / 2 - (r.y + r.h / 2) * s };
}

export function SchoolWalk({ talk, signIn, cards }: { talk: string; signIn: string; cards?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const spans = useRef<[number, number][]>([]);
  const cams = useRef<Cam[]>([]);
  const reduce = useCalm();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const scale = useMotionValue(1);
  const [wide, setWide] = useState(true);
  const [online, setOnline] = useState(false);
  const { scrollY } = useScroll();

  const place = useCallback(
    (at: number) => {
      const s = spans.current;
      const c = cams.current;
      if (s.length < 2 || c.length !== s.length) return;
      let t = s.length - 1;
      for (let i = 0; i < s.length; i++) {
        const [from, to] = s[i]!;
        if (at < from) {
          const before = i === 0 ? from : s[i - 1]![1];
          t = i === 0 ? 0 : i - 1 + (at - before) / Math.max(1, from - before);
          break;
        }
        if (at <= to) {
          t = i;
          break;
        }
      }
      if (reduce) t = Math.round(t);
      const i = Math.min(Math.floor(t), c.length - 2);
      const f = t - i;
      const eased = f * f * (3 - 2 * f);
      const a = c[i]!;
      const b = c[i + 1]!;
      const mix = (p: number, q: number) => p + (q - p) * eased;
      scale.set(a.s * Math.pow(b.s / a.s, eased));
      x.set(mix(a.x, b.x));
      y.set(mix(a.y, b.y));
      setWide(t < 0.25 || t > c.length - 1.25);
    },
    [reduce, scale, x, y],
  );

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      if (!stage.current || stage.current.offsetParent === null) return; // the phone has no camera
      const W = window.innerWidth;
      const H = window.innerHeight;
      const sections = [...el.querySelectorAll<HTMLElement>('[data-stop]')];
      spans.current = sections.map((section) => {
        const box = section.getBoundingClientRect();
        const top = box.top + window.scrollY;
        const from = top - H * 0.18;
        const to = top + box.height - H * 0.82;
        return from <= to ? [from, to] : [(from + to) / 2, (from + to) / 2];
      });
      if (spans.current[0]) spans.current[0] = [0, Math.max(0, spans.current[0][1])];
      cams.current = [wideCam(W, H), ...TOUR.map((t) => roomCam(t.k, t.side, W, H)), wideCam(W, H)];
      place(window.scrollY);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [place]);

  useMotionValueEvent(scrollY, 'change', place);

  const go = (k: RoomKey) => (e: React.MouseEvent) => {
    e.preventDefault();
    const target = document.getElementById(`room-${k}`);
    if (!target) return;
    const top = target.getBoundingClientRect().top + window.scrollY;
    const offset = Math.max(0, (target.offsetHeight - window.innerHeight) / 2);
    window.scrollTo({ top: top + offset, behavior: reduce ? 'auto' : 'smooth' });
    target.focus({ preventScroll: true });
  };

  const signal = useMemo(() => ({ online, setOnline }), [online]);

  return (
    <SignalContext.Provider value={signal}>
      <div ref={root} className="relative isolate bg-[var(--sch-paper)] lg:bg-[var(--sch-sky)]">
        {/* The drawing that stays, on a wide screen. */}
        <div aria-hidden={false} className="pointer-events-none absolute inset-0 z-0 hidden overflow-clip lg:block">
        <div ref={stage} className="sticky top-0 h-[100vh] overflow-hidden">
          <motion.div className="absolute left-0 top-0 h-[1000px] w-[1600px]" style={{ x, y, scale, originX: 0, originY: 0 }}>
            <svg viewBox="0 0 1600 1000" width="1600" height="1000" className="overflow-visible" role="img" aria-label="An Indian school drawn with its front wall removed: seven rooms on two floors with people at work, a neem tree, a flag and a morning assembly in the courtyard.">
              <SchoolArt online={online} prefix="stage" />
            </svg>
            <nav aria-label="Rooms of the school" className={cn(wide ? 'pointer-events-auto' : 'invisible')}>
              {TOUR.map((t) => {
                const r = ROOM_RECT[t.k];
                return (
                  <a
                    key={t.k}
                    href={hrefOf(t.k)}
                    onClick={go(t.k)}
                    aria-label={`${r.name}: ${t.does}`}
                    className="group absolute rounded-sm transition-colors hover:bg-white/15 focus-visible:bg-white/15 focus-visible:[outline:5px_solid_var(--sch-flag-navy)] focus-visible:[outline-offset:-5px]"
                    style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
                  >
                    <span className="absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-cta px-3.5 py-1.5 text-[15px] font-bold text-cta-foreground opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                      {t.does}
                    </span>
                  </a>
                );
              })}
            </nav>
          </motion.div>
        </div>
        </div>

        <div className="relative z-10 lg:pointer-events-none [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
          {/* First paint: the building and a headline. */}
          <section data-stop="0" className="relative lg:h-[100vh]">
            <div className="page-wrap pb-4 pt-[5.25rem] lg:pt-[4.75rem]">
              <h1 className="font-display text-[clamp(3rem,min(8vw,14vh),8.25rem)] font-extrabold leading-[0.92] tracking-[-0.05em] text-ink">
                Every room. <span className="block font-serif lg:inline font-normal italic tracking-[-0.02em] text-[var(--sch-terra)]">One record.</span>
              </h1>
              <p className="mt-3 max-w-[40ch] text-[17px] leading-snug text-ink lg:hidden">The School ERP, room by room. Tap a room, or keep going.</p>
            </div>
            {/* The phone's own view of the building. */}
            <div className="overflow-hidden lg:hidden">
              <svg viewBox="170 130 860 870" className="block w-full" aria-hidden="true">
                <SchoolArt online={online} prefix="phone" />
              </svg>
            </div>
            <nav aria-label="Rooms of the school, as a list" className="page-wrap flex flex-wrap gap-2 py-4 lg:hidden">
              {TOUR.map((t) => (
                <a key={t.k} href={hrefOf(t.k)} className="inline-flex min-h-11 items-center rounded-full bg-[var(--sch-wall-warm)] px-4 text-sm font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-ink">
                  {ROOM_RECT[t.k].name}
                </a>
              ))}
            </nav>
            <div className="page-wrap pb-6 lg:absolute lg:inset-x-0 lg:bottom-5 lg:pb-0">
              <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3 rounded-[22px] bg-white/95 p-2.5 pl-5 text-ink shadow-[0_24px_40px_-24px_var(--ink)] lg:mx-auto lg:w-max lg:rounded-full">
                <p className="hidden text-[15px] font-medium lg:block">School ERP, from admissions to payroll. Press a room, or scroll.</p>
                <div className="flex flex-wrap gap-2">
                  <Button asChild>
                    <a href={talk}>
                      Talk to us <ArrowUpRight />
                    </a>
                  </Button>
                  <Button asChild variant="outline">
                    <a href={signIn}>
                      <LogIn /> Sign in
                    </a>
                  </Button>
                </div>
              </div>
            </div>
          </section>

          {TOUR.map((t, i) => {
            const r = ROOM_RECT[t.k];
            return (
              <section key={t.k} id={`room-${t.k}`} tabIndex={-1} data-stop={i + 1} className="outline-none lg:flex lg:min-h-[122vh] lg:items-center lg:py-[9vh]">
                <div className={cn('page-wrap flex', t.side === 'L' ? 'lg:justify-end' : 'lg:justify-start')}>
                  <div className="w-full pb-8 lg:pointer-events-auto lg:w-[50%] lg:pb-0">
                    {/* The room itself, on a phone. */}
                    <svg viewBox={`${r.x} ${r.y} ${r.w} ${r.h}`} className="mb-[-14px] block w-full rounded-t-[22px] lg:hidden" role="img" aria-label={`Drawing of the ${r.name.toLowerCase()}`}>
                      <t.Art online={online} />
                    </svg>
                    {CARD[t.k](i < TOUR.length - 1 ? { href: hrefOf(TOUR[i + 1]!.k), label: ROOM_RECT[TOUR[i + 1]!.k].name } : undefined)}
                  </div>
                </div>
              </section>
            );
          })}

          {/* Back out: the whole building again. */}
          <section data-stop={TOUR.length + 1} className="lg:h-[100vh]">
            <div className="page-wrap pb-8 pt-4 lg:pt-[4.75rem]">
              <h2 className="font-display text-[clamp(2.5rem,min(6.4vw,11vh),6.75rem)] font-extrabold leading-[0.94] tracking-[-0.045em] text-ink">
                That is the school. <span className="font-serif font-normal italic tracking-[-0.02em] text-[var(--sch-terra)]">Down the corridor, the rest.</span>
              </h2>
            </div>
          </section>
          {cards}
        </div>
      </div>
    </SignalContext.Provider>
  );
}

type Next = { href: string; label: string } | undefined;

const CARD: Record<RoomKey, (next: Next) => ReactNode> = {
  office: (next) => (
    <RoomCard next={next} plate="Front office" title="A family walks in." accent="They stay on one file." body="An enquiry at the counter or from your website becomes an application, then a child on the roster. Nobody types the name twice.">
      <AdmissionsDesk />
    </RoomCard>
  ),
  accounts: (next) => (
    <RoomCard next={next} plate="Accounts window" title="No queue on fee day." accent="Every rupee has two sides." body="Parents pay part or all of a bill from their phone. Under each receipt sits a double entry the auditor can follow.">
      <ReceiptBook />
    </RoomCard>
  ),
  classroom: (next) => (
    <RoomCard next={next} plate="Class 5-B" title="The signal stops at the back block." accent="The register does not." body="Attendance and homework wait on the teacher's phone, each with a key of its own. Tap a name. Bring the signal back. Then send the batch twice, because phones do.">
      <OfflineClass />
    </RoomCard>
  ),
  staff: (next) => (
    <RoomCard next={next} plate="Staff room" title="Who covers period 3?" accent="And who may see what?" body="The solver builds the timetable under hour caps you can edit, and a leave approved raises the covers it needs. Roles are written by your school, field by field. Try cloning one.">
      <div className="space-y-4">
        <CoverStrip />
        <RoleDesigner />
      </div>
    </RoomCard>
  ),
  exams: (next) => (
    <RoomCard next={next} plate="Exam hall" title="Marks go up the stairs." accent="Then they stop moving." body="Claude can draft a paper for a teacher to lock, swap and confirm. Marks go to the head of department, and only a sign-off makes them final.">
      <MarkSheet />
    </RoomCard>
  ),
  principal: (next) => (
    <RoomCard next={next} plate="Principal's desk" title="AI proposes." accent="You commit." body="It notices a family falling behind, or reads an answer sheet, and shows its working. Then it waits on your desk. There is no path from a model to marks, money or a child's record.">
      <ProposalDesk />
    </RoomCard>
  ),
  records: () => (
    <RoomCard plate="Record room" title="Who changed what, and why." accent="All of it, in one book." body="The entry and the change go in together, in one transaction, so there is no such thing as a change with no entry. Masked fields stay masked, even in the log.">
      <RegisterBook />
    </RoomCard>
  ),
};
