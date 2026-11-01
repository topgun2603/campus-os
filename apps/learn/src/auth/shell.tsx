/**
 * The frame every sign-in, sign-up and account screen sits in: the form on a
 * card, and beside it on a wide screen a panel in the hero's green that says
 * what the account is for. On a phone the panel goes and the form has the
 * width to itself.
 */
import { BadgeCheck, CheckCircle2, MonitorSmartphone, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Strings } from '../i18n.ts';
import { cn } from '../lib/cn.ts';
import { Skeleton } from '../ui/skeleton.tsx';

export function AuthShell({ t, children, aside = true }: { t: Strings; children: ReactNode; aside?: boolean }) {
  return (
    <section className="page-wrap pt-4 sm:pt-10 lg:pt-14">
      <div
        className={cn(
          'mx-auto grid overflow-hidden sm:rounded-[32px] sm:border sm:bg-card sm:shadow-card',
          aside ? 'max-w-[1060px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]' : 'max-w-[620px]',
        )}
      >
        {aside ? <AuthAside t={t} /> : null}
        <div className="flex min-w-0 flex-col py-4 sm:px-10 sm:py-10 lg:px-14 lg:py-14">{children}</div>
      </div>
    </section>
  );
}

function AuthAside({ t }: { t: Strings }) {
  const points = [
    { Icon: BadgeCheck, text: t.asidePoint1 },
    { Icon: Users, text: t.asidePoint2 },
    { Icon: MonitorSmartphone, text: t.asidePoint3 },
  ];
  return (
    <aside className="relative isolate hidden flex-col justify-between overflow-hidden bg-linear-to-br from-hero-from to-hero-to p-12 text-on-hero lg:flex">
      <svg className="absolute inset-0 -z-10 size-full" viewBox="0 0 400 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <circle cx="370" cy="40" r="150" fill="rgba(255,255,255,0.07)" />
        <circle cx="20" cy="560" r="190" fill="rgba(255,255,255,0.06)" />
        <path d="M0 410 Q100 360 200 400 T400 380" stroke="rgba(255,255,255,0.14)" strokeWidth="2" fill="none" />
        <path d="M0 440 Q100 390 200 430 T400 410" stroke="rgba(255,255,255,0.08)" strokeWidth="2" fill="none" />
      </svg>
      <div>
        <h2 className="text-balance text-[32px] font-extrabold leading-[1.12] tracking-tight">{t.asideTitle}</h2>
        <ul className="mt-9 space-y-5">
          {points.map(({ Icon, text }) => (
            <li key={text} className="flex items-center gap-3.5 text-[15px] font-semibold text-white/90">
              <span className="flex size-10 flex-none items-center justify-center rounded-[14px] bg-white/12 ring-1 ring-white/15">
                <Icon className="size-5 text-cta" aria-hidden="true" />
              </span>
              {text}
            </li>
          ))}
        </ul>
      </div>
      {/* The owner's illustration of a family learning together (S4-WEB-37),
          on a white card, with the promise under it. */}
      <figure className="mt-10 overflow-hidden rounded-[24px] bg-white/10 ring-1 ring-white/15 backdrop-blur-sm">
        <div className="bg-white p-3">
          <img src="/illustrations/04_parent_student.png" alt="" width={512} height={512} className="mx-auto aspect-[4/3] w-full object-contain" />
        </div>
        <blockquote className="flex gap-3 p-5 text-pretty text-[15px] font-medium leading-relaxed text-white/90">
          <CheckCircle2 className="mt-0.5 size-5 flex-none text-cta" aria-hidden="true" />
          {t.asideQuote}
        </blockquote>
      </figure>
    </aside>
  );
}

/** A screen's heading block: a small kicker, the title, one line under it. */
export function AuthHeading({ kicker, title, body, id }: { kicker?: ReactNode; title: ReactNode; body?: ReactNode; id?: string }) {
  return (
    <header className="mb-7 sm:mb-8">
      {kicker ? <p className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-primary">{kicker}</p> : null}
      <h1 id={id} className="text-balance text-[28px] font-extrabold leading-tight tracking-tight sm:text-[32px]">
        {title}
      </h1>
      {body ? <p className="mt-2.5 text-pretty text-[15px] leading-relaxed text-muted-foreground sm:text-base">{body}</p> : null}
    </header>
  );
}

/** The loading state: the same frame and the same boxes the form fills. */
export function AuthSkeleton({ label, fields = 2, aside = true }: { label: string; fields?: number; aside?: boolean }) {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      <section className="page-wrap pt-4 sm:pt-10 lg:pt-14" aria-hidden="true">
        <div
          className={cn(
            'mx-auto grid overflow-hidden sm:rounded-[32px] sm:border sm:bg-card sm:shadow-card',
            aside ? 'max-w-[1060px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]' : 'max-w-[620px]',
          )}
        >
          {aside ? <div className="hidden min-h-[560px] bg-linear-to-br from-hero-from to-hero-to opacity-90 lg:block" /> : null}
          <div className="flex flex-col py-4 sm:px-10 sm:py-10 lg:px-14 lg:py-14">
            <Skeleton className="h-3" width="22%" />
            <Skeleton className="mt-4 h-8" width="70%" />
            <Skeleton className="mt-3 h-4" width="90%" />
            <div className="mt-9 space-y-6">
              {Array.from({ length: fields }, (_, i) => (
                <div key={i} className="space-y-2.5">
                  <Skeleton className="h-3.5" width="30%" />
                  <Skeleton className="h-12 w-full rounded-button" />
                </div>
              ))}
              <Skeleton className="h-12 w-full rounded-button" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
