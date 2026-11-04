'use client';

import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { Check, Lock, Play } from 'lucide-react';
import { useRef } from 'react';
import { Reveal } from '../../ui/motion.tsx';

/**
 * Grown-ups hold the keys. Three cards stack as you scroll, and a key on the
 * ring turns gold for each. Children never sign up; here that is a feature.
 */
export function Keys() {
  const section = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: section, offset: ['start 30%', 'end 85%'] });

  return (
    <section className="relative bg-background py-16 lg:py-28">
      <div ref={section} className="page-wrap relative grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="lg:sticky lg:top-[100px] lg:self-start">
          <h2 className="learn-big text-[clamp(3.4rem,6.4vw,5.9rem)] text-ink">
            <span className="whitespace-nowrap">Grown-ups</span> <span className="block font-serif font-normal italic tracking-[-0.02em] text-primary">hold the keys.</span>
          </h2>
          <p className="mt-5 max-w-[24em] text-[17px] leading-snug text-ink/85 lg:text-[20px]">
            Children never sign up and never pay, on the website or in the app. A grown-up does both, and the child simply learns.
          </p>
          <KeyRing progress={scrollYProgress} finished={!!reduce} />
        </div>

        <div className="grid gap-[9vh]">
          <StepCard
            top={96}
            n="1"
            title="You add your child."
            body="From your own account, with your consent. They learn under you, with no account of their own and no phone number to give."
            className="bg-hero-from text-white"
            bodyClass="text-white/90"
          >
            <AddChildMock />
          </StepCard>
          <StepCard
            top={116}
            n="2"
            title="You pay."
            body="Pick who the course is for and pay through Razorpay by UPI, card or netbanking. The invoice is in your name. If it is not right, ask for a refund from My learning."
            className="bg-cta text-cta-foreground"
            bodyClass="text-cta-foreground"
          >
            <PayMock />
          </StepCard>
          <StepCard
            top={136}
            n="3"
            title="They learn."
            body="Each child gets a shelf of their own under your account. You can see what they are learning, and switch to your own courses any time."
            className="border-[3px] border-ink bg-card text-ink"
            bodyClass="text-ink/85"
          >
            <ShelfMock />
          </StepCard>
        </div>
      </div>
    </section>
  );
}

function StepCard({
  top,
  n,
  title,
  body,
  className,
  bodyClass,
  children,
}: {
  top: number;
  n: string;
  title: string;
  body: string;
  className: string;
  bodyClass: string;
  children: React.ReactNode;
}) {
  return (
    <article
      className={`learn-lift grid gap-6 rounded-[32px] p-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)] sm:p-7 lg:sticky lg:min-h-[440px] lg:items-center lg:gap-8 lg:p-9 ${className}`}
      style={{ top }}
    >
      <div>
        <p aria-hidden="true" className="font-serif text-[64px] italic leading-none lg:text-[92px]">
          {n}
        </p>
        <h3 className="learn-big mt-1 text-[38px] lg:text-[52px]">{title}</h3>
        <p className={`mt-3 text-[15px] leading-snug lg:text-[17px] ${bodyClass}`}>{body}</p>
      </div>
      {children}
    </article>
  );
}

function MockShell({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div role="img" aria-label={label} className="rounded-[22px] bg-card p-4 text-ink shadow-[0_18px_40px_-20px_rgb(0_0_0/0.5)] lg:p-5">
      {children}
    </div>
  );
}

function AddChildMock() {
  return (
    <MockShell label="The Add your child form: a name, a class, and the parent's consent.">
      <p className="font-display text-[20px] font-bold tracking-[-0.02em]">Add your child</p>
      <p className="mt-0.5 text-[13px] leading-snug text-ink/80">They will learn under your account.</p>
      <p className="mt-3 text-[12px] font-semibold">Child's name</p>
      <p className="mt-1 rounded-[12px] border border-ink/20 px-3 py-2 text-[14px]">Aarav</p>
      <p className="mt-2.5 text-[12px] font-semibold">Class</p>
      <p className="mt-1 rounded-[12px] border border-ink/20 px-3 py-2 text-[14px]">Class 5</p>
      <div className="mt-3 flex items-start gap-2.5 rounded-[12px] bg-mint p-2.5">
        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-[6px] bg-primary text-white">
          <Check className="size-3.5" />
        </span>
        <span className="text-[13px] font-medium leading-snug text-mint-ink">I agree, as this child's parent or guardian.</span>
      </div>
      <p className="mt-3 rounded-full bg-cta py-2.5 text-center text-[14px] font-bold text-cta-foreground">Add child</p>
    </MockShell>
  );
}

function PayMock() {
  return (
    <MockShell label="Checkout: buying a sample course for Aarav, with the total beside the pay button.">
      <p className="text-[13px] font-semibold">Who is this course for?</p>
      <div className="mt-2 grid grid-cols-2 gap-2 text-[14px] font-semibold">
        <span className="rounded-[12px] border border-ink/20 py-2 text-center">You</span>
        <span className="rounded-[12px] bg-primary py-2 text-center text-white">Aarav</span>
      </div>
      <dl className="mt-3 grid gap-1.5 border-t border-ink/10 pt-3 text-[14px]">
        <div className="flex justify-between gap-3">
          <dt className="min-w-0 truncate">Fractions, with rotis</dt>
          <dd className="font-mono">₹799.00</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>GST (18%)</dt>
          <dd className="font-mono">₹143.82</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-ink/10 pt-2 font-bold">
          <dt>Total</dt>
          <dd className="font-mono">₹942.82</dd>
        </div>
      </dl>
      <p className="mt-3 flex items-center justify-center gap-2 rounded-full bg-ink py-2.5 text-[14px] font-bold text-white">
        <Lock className="size-4" /> Pay now
      </p>
      <p className="mt-2 text-center text-[12px] text-ink/80">A sample. Each teacher sets their own price.</p>
    </MockShell>
  );
}

function ShelfMock() {
  return (
    <div role="img" aria-label="My learning with a switch between You, Aarav and Diya, and Aarav's course to continue." className="rounded-[22px] bg-mint p-4 text-ink lg:p-5">
      <p className="font-display text-[20px] font-bold tracking-[-0.02em]">My learning</p>
      <div className="mt-2 flex gap-1.5 text-[13px] font-semibold">
        <span className="rounded-full bg-card px-3 py-1.5">You</span>
        <span className="rounded-full bg-primary px-3 py-1.5 text-white">Aarav</span>
        <span className="rounded-full bg-card px-3 py-1.5">Diya</span>
      </div>
      <div className="mt-3 overflow-hidden rounded-[18px] p-3.5 text-white" style={{ background: 'linear-gradient(135deg, var(--cover0-from), var(--cover0-to))' }}>
        <p className="text-[12px] font-semibold">Continue</p>
        <p className="mt-0.5 font-display text-[20px] font-bold leading-tight tracking-[-0.02em]">Fractions, with rotis</p>
        <div className="mt-2.5 flex items-center gap-2.5">
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/30">
            <span className="block h-full w-[46%] rounded-full bg-cta" />
          </span>
          <span className="grid size-9 place-items-center rounded-full bg-cta text-cta-foreground">
            <Play className="size-4 fill-current" />
          </span>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-3 rounded-[14px] bg-card p-2.5">
        <span className="size-10 shrink-0 rounded-[10px]" style={{ background: 'linear-gradient(135deg, var(--cover5-from), var(--cover5-to))' }} />
        <span className="min-w-0 truncate text-[14px] font-semibold">Spoken English</span>
      </div>
    </div>
  );
}

function KeyRing({ progress, finished }: { progress: MotionValue<number>; finished: boolean }) {
  return (
    <svg viewBox="0 0 420 230" className="mt-7 hidden w-full max-w-[420px] overflow-visible lg:block" role="img" aria-label="A ring of three keys. Each turns gold as a grown-up's step is done.">
      <circle cx={92} cy={70} r={46} fill="none" stroke="var(--ink)" strokeWidth={7} />
      <KeyShape label="Add" rotate={-4} y={20} progress={progress} at={[0.02, 0.2]} finished={finished} />
      <KeyShape label="Pay" rotate={14} y={72} progress={progress} at={[0.34, 0.52]} finished={finished} />
      <KeyShape label="Learn" rotate={32} y={118} progress={progress} at={[0.68, 0.86]} finished={finished} />
    </svg>
  );
}

function KeyShape({ label, rotate, y, progress, at, finished }: { label: string; rotate: number; y: number; progress: MotionValue<number>; at: [number, number]; finished: boolean }) {
  const opacity = useTransform(progress, at, finished ? [1, 1] : [0, 1]);
  const shape = 'M0-28A28 28 0 1 1 0 28 28 28 0 1 1 0-28ZM24-13H262V30H244V13H228V36H210V13H24Z';
  return (
    <g transform={`translate(112 ${y}) rotate(${rotate - 8})`}>
      <g transform="translate(24 0)">
        <path d={shape} fillRule="evenodd" fill="var(--mint)" stroke="var(--ink)" strokeWidth={3} strokeLinejoin="round" />
        <motion.path d={shape} fillRule="evenodd" fill="var(--cta)" stroke="var(--ink)" strokeWidth={3} strokeLinejoin="round" style={{ opacity }} />
        <circle r={13} fill="var(--background)" stroke="var(--ink)" strokeWidth={3} />
        <text x={40} y={6} fontSize={17} fontWeight={700} fill="var(--ink)" className="font-display">
          {label}
        </text>
      </g>
    </g>
  );
}
