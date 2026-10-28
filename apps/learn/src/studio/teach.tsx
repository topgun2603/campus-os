/**
 * "Teach on Learn": the public page that turns a teacher into a creator
 * (S4-PUB-05). A server component - complete HTML before any script - with
 * motion from the client wrappers. Signed in as a teacher, the calls to
 * action open the studio instead of asking them to sign up again.
 */
import {
  ArrowRight,
  BadgeCheck,
  BadgeIndianRupee,
  BookOpenCheck,
  Check,
  CircleUserRound,
  GraduationCap,
  Landmark,
  Languages,
  LockKeyhole,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Who } from '../auth/session.ts';
import { cn } from '../lib/cn.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Reveal, StaggerGrid, StaggerItem } from '../ui/motion.tsx';
import type { StudioStrings } from './strings.ts';

const band = 'relative isolate overflow-hidden bg-linear-to-br from-hero-from to-hero-to text-on-hero [--ring:var(--cta)]';

export const TEACH_SIGN_UP = '/sign-up?as=teacher&next=%2Fstudio';
export const STUDIO_SIGN_IN = '/sign-in?as=teacher&next=%2Fstudio';

function Glow() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
      <div className="absolute -right-40 -top-48 size-[36rem] rounded-full bg-cta/12 blur-3xl" />
      <div className="absolute -bottom-56 -left-24 size-[32rem] rounded-full bg-white/[0.06]" />
      <svg className="absolute inset-0 size-full opacity-[0.07]">
        <defs>
          <pattern id="teach-dots" width="22" height="22" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.4" fill="white" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#teach-dots)" />
      </svg>
    </div>
  );
}

function Ctas({ s, who, tone }: { s: StudioStrings; who: Who | null; tone: 'hero' | 'band' }) {
  if (who?.kind === 'teacher') {
    return (
      <Button asChild variant="cta" size="lg" className="h-13 px-8 text-[17px]">
        <a href="/studio">
          {s.teachOpenStudio}
          <ArrowRight aria-hidden="true" />
        </a>
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-3 min-[460px]:flex-row min-[460px]:items-center">
      <Button asChild variant="cta" size="lg" className="h-13 px-8 text-[17px]">
        <a href={TEACH_SIGN_UP}>
          {s.teachStart}
          <ArrowRight aria-hidden="true" />
        </a>
      </Button>
      <Button
        asChild
        variant="outline"
        size="lg"
        className={cn('h-13 px-7 text-[16px]', tone === 'hero' || tone === 'band' ? 'border-white/30 bg-white/10 text-on-hero hover:border-white/50 hover:bg-white/15 hover:text-on-hero' : '')}
      >
        <a href={STUDIO_SIGN_IN}>{s.teachSignIn}</a>
      </Button>
    </div>
  );
}

/** The studio as a teacher will see it, drawn small. Decoration: every number is a placeholder shape, not data. */
function HeroArt() {
  return (
    <Reveal delay={0.12} className="relative mx-auto hidden w-full max-w-[500px] lg:block">
      <div aria-hidden="true" className="relative">
        <div className="rounded-[30px] bg-card p-3 text-foreground shadow-[0_40px_80px_-24px_rgb(0_0_0/0.5)]">
          <div className="flex items-center gap-2 px-2 pb-3 pt-1">
            <span className="size-2.5 rounded-full bg-border" />
            <span className="size-2.5 rounded-full bg-border" />
            <span className="size-2.5 rounded-full bg-border" />
            <span className="ml-3 h-2.5 w-32 rounded-full bg-muted" />
          </div>
          <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3">
            <div className="space-y-2 rounded-[20px] bg-muted p-3">
              <span className="block h-7 rounded-[10px] bg-primary/90" />
              <span className="block h-7 rounded-[10px] bg-card" />
              <span className="block h-7 rounded-[10px] bg-card" />
              <span className="block h-7 rounded-[10px] bg-card" />
            </div>
            <div className="space-y-3">
              <div className="cover-0 relative aspect-[16/9] overflow-hidden rounded-[20px] p-4 text-white">
                <span className="block h-3 w-24 rounded-full bg-white/35" />
                <span className="mt-2 block h-5 w-40 rounded-full bg-white/70" />
                <span className="absolute bottom-4 right-4 flex size-11 items-center justify-center rounded-full bg-cta text-cta-foreground shadow-lg">
                  <BookOpenCheck className="size-5" />
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[0.62, 0.44, 0.78].map((h, i) => (
                  <div key={i} className="flex h-20 items-end rounded-[16px] bg-muted p-2">
                    <span className="block w-full rounded-[8px] bg-primary/80" style={{ height: `${h * 100}%` }} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="absolute -left-10 top-[46%] flex items-center gap-3 rounded-[20px] bg-card px-4 py-3 text-foreground shadow-[0_24px_48px_-16px_rgb(0_0_0/0.45)]">
          <span className="flex size-10 items-center justify-center rounded-[14px] bg-secondary text-secondary-foreground">
            <BadgeCheck className="size-5" />
          </span>
          <span className="space-y-1.5">
            <span className="block h-2.5 w-24 rounded-full bg-foreground/80" />
            <span className="block h-2 w-16 rounded-full bg-primary/50" />
          </span>
        </div>
        <div className="absolute -bottom-6 -right-6 flex items-center gap-3 rounded-[20px] bg-cta px-4 py-3 text-cta-foreground shadow-[0_24px_48px_-16px_rgb(0_0_0/0.45)]">
          <BadgeIndianRupee className="size-6" />
          <span className="space-y-1.5">
            <span className="block h-2.5 w-20 rounded-full bg-cta-foreground/70" />
            <span className="block h-2 w-12 rounded-full bg-cta-foreground/40" />
          </span>
        </div>
      </div>
    </Reveal>
  );
}

function Section({ id, kicker, title, body, children, className }: { id: string; kicker?: string; title: string; body?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn('page-wrap pt-16 sm:pt-24', className)}>
      <Reveal className="mx-auto mb-10 max-w-2xl text-center sm:mb-14">
        {kicker ? <p className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-primary">{kicker}</p> : null}
        <h2 id={id} className="text-balance text-[28px] font-extrabold leading-tight tracking-tight sm:text-[38px]">
          {title}
        </h2>
        {body ? <p className="mt-4 text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">{body}</p> : null}
      </Reveal>
      {children}
    </section>
  );
}

export function TeachLanding({ s, who }: { s: StudioStrings; who: Who | null }) {
  const steps: { Icon: LucideIcon; title: string; body: string }[] = [
    { Icon: CircleUserRound, title: s.teachStep1Title, body: s.teachStep1Body },
    { Icon: Landmark, title: s.teachStep2Title, body: s.teachStep2Body },
    { Icon: BookOpenCheck, title: s.teachStep3Title, body: s.teachStep3Body },
  ];
  const reasons: { Icon: LucideIcon; title: string; body: string }[] = [
    { Icon: Languages, title: s.teachWhy1Title, body: s.teachWhy1Body },
    { Icon: ReceiptText, title: s.teachWhy2Title, body: s.teachWhy2Body },
    { Icon: BadgeIndianRupee, title: s.teachWhy3Title, body: s.teachWhy3Body },
    { Icon: Users, title: s.teachWhy4Title, body: s.teachWhy4Body },
  ];
  const faqs = [
    [s.teachFaq1Q, s.teachFaq1A],
    [s.teachFaq2Q, s.teachFaq2A],
    [s.teachFaq3Q, s.teachFaq3A],
    [s.teachFaq4Q, s.teachFaq4A],
  ] as const;
  const trust = [s.teachTrust1, s.teachTrust2, s.teachTrust3];

  return (
    <div data-page="teach">
      <section className={band}>
        <Glow />
        <div className="page-wrap grid items-center gap-12 pb-20 pt-12 sm:pb-24 sm:pt-16 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-16 lg:pb-28 lg:pt-20">
          <Reveal className="min-w-0">
            <Badge variant="onHero" className="mb-6 px-3 py-1 text-[13px]">
              <GraduationCap aria-hidden="true" /> {s.teachKicker}
            </Badge>
            <h1 className="text-balance text-[36px] font-extrabold leading-[1.06] tracking-tight sm:text-5xl lg:text-[60px]">{s.teachTitle}</h1>
            <p className="mt-6 max-w-xl text-pretty text-base leading-relaxed text-white/85 sm:text-lg">{s.teachBody}</p>
            <div className="mt-9">
              <Ctas s={s} who={who} tone="hero" />
            </div>
            <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-white/90">
              {trust.map((text) => (
                <li key={text} className="flex items-center gap-2">
                  <span className="flex size-5 items-center justify-center rounded-full bg-cta text-cta-foreground">
                    <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </Reveal>
          <HeroArt />
        </div>
      </section>

      <Section id="how-h" kicker={s.teachKicker} title={s.teachHowTitle} body={s.teachHowBody}>
        <StaggerGrid as="ul" className="relative grid gap-5 md:grid-cols-3">
          {steps.map(({ Icon, title, body }, i) => (
            <StaggerItem key={title} className="min-w-0">
              <div className="relative h-full rounded-card border bg-card p-7 shadow-soft">
                <div className="flex items-center justify-between">
                  <span className="flex size-13 items-center justify-center rounded-[18px] bg-secondary text-secondary-foreground">
                    <Icon className="size-6" aria-hidden="true" />
                  </span>
                  <span className="text-5xl font-extrabold tabular-nums text-primary/12" aria-hidden="true">
                    {i + 1}
                  </span>
                </div>
                <h3 className="mt-6 text-xl font-bold tracking-tight">{title}</h3>
                <p className="mt-2 text-pretty leading-relaxed text-muted-foreground">{body}</p>
              </div>
            </StaggerItem>
          ))}
        </StaggerGrid>
      </Section>

      <Section id="why-h" title={s.teachWhyTitle}>
        <StaggerGrid as="ul" className="grid gap-5 sm:grid-cols-2">
          {reasons.map(({ Icon, title, body }) => (
            <StaggerItem key={title} className="min-w-0">
              <div className="flex h-full gap-5 rounded-card bg-muted p-6 sm:p-7">
                <span className="flex size-12 flex-none items-center justify-center rounded-[16px] bg-primary text-primary-foreground shadow-soft">
                  <Icon className="size-6" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold tracking-tight">{title}</h3>
                  <p className="mt-1.5 text-pretty leading-relaxed text-muted-foreground">{body}</p>
                </div>
              </div>
            </StaggerItem>
          ))}
        </StaggerGrid>
      </Section>

      <section aria-labelledby="kyc-h" className="page-wrap pt-16 sm:pt-24">
        <Reveal>
          <div className="grid items-center gap-8 overflow-hidden rounded-[32px] border bg-card p-7 shadow-card sm:p-10 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-12 lg:p-12">
            <div className="relative mx-auto flex size-28 items-center justify-center rounded-[32px] bg-secondary text-secondary-foreground sm:size-32">
              <ShieldCheck className="size-14 sm:size-16" strokeWidth={1.6} aria-hidden="true" />
              <span className="absolute -bottom-2 -right-2 flex size-11 items-center justify-center rounded-[14px] bg-cta text-cta-foreground shadow-soft">
                <LockKeyhole className="size-5" aria-hidden="true" />
              </span>
            </div>
            <div className="min-w-0 text-center lg:text-left">
              <h2 id="kyc-h" className="text-balance text-2xl font-extrabold tracking-tight sm:text-[30px]">
                {s.teachKycTitle}
              </h2>
              <p className="mt-3 text-pretty leading-relaxed text-muted-foreground sm:text-lg">{s.teachKycBody}</p>
              <div className="mt-6 flex flex-wrap justify-center gap-2.5 lg:justify-start">
                <Badge variant="outline" className="px-3 py-1 text-sm font-mono tracking-wider">XXXXXX234F</Badge>
                <Badge variant="outline" className="px-3 py-1 text-sm font-mono tracking-wider">•••• 6789</Badge>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      <Section id="faq-h" title={s.teachFaqTitle}>
        <div className="mx-auto grid max-w-3xl gap-3">
          {faqs.map(([q, a], i) => (
            <details key={q} className="group rounded-[22px] border bg-card px-6 py-5 shadow-soft open:border-primary/30" open={i === 0}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-bold tracking-tight [&::-webkit-details-marker]:hidden">
                {q}
                <span className="flex size-8 flex-none items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors group-open:bg-primary group-open:text-primary-foreground">
                  <ArrowRight className="size-4 rotate-90 group-open:-rotate-90" aria-hidden="true" />
                </span>
              </summary>
              <p className="mt-3 text-pretty leading-relaxed text-muted-foreground">{a}</p>
            </details>
          ))}
        </div>
      </Section>

      <section aria-labelledby="cta-h" className="page-wrap pt-16 sm:pt-24">
        <Reveal>
          <div className={cn(band, 'rounded-[32px] px-6 py-12 text-center sm:px-12 sm:py-16')}>
            <Glow />
            <Sparkles className="mx-auto mb-5 size-8 text-cta" aria-hidden="true" />
            <h2 id="cta-h" className="mx-auto max-w-2xl text-balance text-[28px] font-extrabold leading-tight tracking-tight sm:text-[40px]">
              {s.teachCtaTitle}
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-pretty text-white/85 sm:text-lg">{s.teachCtaBody}</p>
            <div className="mt-8 flex justify-center">
              <Ctas s={s} who={who} tone="band" />
            </div>
          </div>
        </Reveal>
      </section>
    </div>
  );
}
