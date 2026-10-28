/**
 * The creator studio's screens (S4-PUB-05): the shell with its sidebar, the
 * dashboard, the KYC status, the profile, and every state a studio screen can
 * be in - loading, offline, error, and no permission (a learner account, or
 * an account with no studio).
 *
 * Pure: they draw what they are given, so the tests render each state with
 * react-dom/server. The client half (src/studio/app.tsx) fetches and chooses.
 */
import {
  ArrowRight,
  BadgeCheck,
  BookOpen,
  CalendarDays,
  Check,
  CircleAlert,
  CircleUserRound,
  Clock3,
  ExternalLink,
  FilePenLine,
  Hourglass,
  ImageUp,
  Landmark,
  LayoutDashboard,
  LockKeyhole,
  MapPin,
  PauseCircle,
  PenLine,
  ReceiptIndianRupee,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
  UserRound,
  WifiOff,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { SignOutButton } from '../auth/flows.tsx';
import { cn } from '../lib/cn.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Reveal } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import type { KycState, StageStatus, StudioKyc, StudioProfile } from './kyc.ts';
import { kycStages, maskPhone } from './kyc.ts';
import type { StudioStrings } from './strings.ts';
import { STUDIO_SIGN_IN, TEACH_SIGN_UP } from './teach.tsx';

export type StudioPage = 'dashboard' | 'kyc' | 'profile';

// ------------------------------------------------------------------ shell

const NAV: { page: StudioPage | null; key: 'navDashboard' | 'navCourses' | 'navPayouts' | 'navSales' | 'navProfile'; href: string | null; Icon: LucideIcon }[] = [
  { page: 'dashboard', key: 'navDashboard', href: '/studio', Icon: LayoutDashboard },
  { page: null, key: 'navCourses', href: null, Icon: BookOpen },
  { page: 'kyc', key: 'navPayouts', href: '/studio/kyc', Icon: Landmark },
  { page: null, key: 'navSales', href: null, Icon: ReceiptIndianRupee },
  { page: 'profile', key: 'navProfile', href: '/studio/profile', Icon: UserRound },
];

/**
 * The studio's frame: a sidebar on a wide screen, a row of tabs on a phone,
 * and the page beside or below. Courses and sales are shown, marked "soon",
 * so the studio's shape does not change under the creator later.
 */
export function StudioShell({ s, page, name, children }: { s: StudioStrings; page: StudioPage; name: string; children: ReactNode }) {
  return (
    <div className="page-wrap pt-5 sm:pt-8 lg:pt-10" data-studio={page}>
      <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-10">
        <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <div className="hidden items-center gap-3 px-2 pb-6 lg:flex">
            <span className="flex size-11 flex-none items-center justify-center rounded-[14px] bg-primary text-lg font-extrabold text-primary-foreground shadow-soft" aria-hidden="true">
              {name.trim().charAt(0).toUpperCase() || <CircleUserRound className="size-6" />}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-primary">{s.studio}</p>
              <p className="truncate font-bold">{name ? s.studioOf(name) : s.studio}</p>
            </div>
          </div>
          <nav aria-label={s.studio}>
            <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 lg:flex-col lg:gap-1 lg:overflow-visible [&::-webkit-scrollbar]:hidden">
              {NAV.map(({ page: p, key, href, Icon }) => {
                const current = p === page;
                const label = s[key];
                const inner = (
                  <>
                    <Icon className="size-[18px] flex-none" aria-hidden="true" />
                    <span className="whitespace-nowrap">{label}</span>
                    {href ? null : (
                      <Badge variant="outline" className="ml-auto px-2 py-0 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {s.soon}
                      </Badge>
                    )}
                  </>
                );
                const base = 'flex h-11 items-center gap-3 rounded-button px-4 text-[15px] font-semibold transition-colors lg:rounded-[14px]';
                return (
                  <li key={key} className="flex-none">
                    {href ? (
                      <a
                        href={href}
                        aria-current={current ? 'page' : undefined}
                        className={cn(
                          base,
                          current
                            ? 'bg-primary text-primary-foreground shadow-soft'
                            : 'border bg-card text-foreground hover:border-primary/30 hover:bg-accent hover:text-accent-foreground lg:border-transparent lg:bg-transparent',
                        )}
                      >
                        {inner}
                      </a>
                    ) : (
                      <span aria-disabled="true" className={cn(base, 'cursor-default border border-dashed text-muted-foreground lg:border-transparent')}>
                        {inner}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
          <a
            href="/"
            className="mt-6 hidden items-center gap-2 rounded-[14px] px-4 py-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground lg:flex"
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            {s.viewMarketplace}
          </a>
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}

function PageHead({ title, body, aside }: { title: ReactNode; body?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4 sm:mb-9">
      <div className="min-w-0">
        <h1 className="text-balance text-[28px] font-extrabold leading-tight tracking-tight sm:text-[34px]">{title}</h1>
        {body ? <p className="mt-2 max-w-2xl text-pretty text-muted-foreground sm:text-[17px]">{body}</p> : null}
      </div>
      {aside}
    </header>
  );
}

// -------------------------------------------------------------- KYC badge

const STATE_LOOK: Record<KycState, { Icon: LucideIcon; badge: string; tile: string }> = {
  draft: { Icon: FilePenLine, badge: 'border-border bg-muted text-foreground', tile: 'bg-muted text-foreground/70' },
  submitted: { Icon: Hourglass, badge: 'border-transparent bg-highlight text-highlight-foreground', tile: 'bg-highlight text-highlight-foreground' },
  needs_info: { Icon: CircleAlert, badge: 'border-transparent bg-cta text-cta-foreground', tile: 'bg-cta text-cta-foreground' },
  rejected: { Icon: XCircle, badge: 'border-destructive/25 bg-destructive/10 text-destructive', tile: 'bg-destructive/10 text-destructive' },
  active: { Icon: BadgeCheck, badge: 'border-transparent bg-primary text-primary-foreground', tile: 'bg-primary text-primary-foreground' },
  suspended: { Icon: PauseCircle, badge: 'border-destructive/25 bg-destructive/10 text-destructive', tile: 'bg-destructive/10 text-destructive' },
};

export function KycBadge({ s, state, className }: { s: StudioStrings; state: KycState; className?: string }) {
  const { Icon, badge } = STATE_LOOK[state];
  return (
    <Badge data-kyc-state={state} className={cn('px-3 py-1 text-[13px] font-bold', badge, className)}>
      <Icon aria-hidden="true" />
      {s.state[state]}
    </Badge>
  );
}

// -------------------------------------------------------------- dashboard

function CapabilityCard({ ok, Icon, title, body, tone }: { ok: boolean; Icon: LucideIcon; title: string; body: string; tone: 'green' | 'wait' }) {
  return (
    <div
      className={cn(
        'relative isolate flex h-full gap-4 overflow-hidden rounded-card border p-6',
        tone === 'green' ? 'border-primary/20 bg-secondary' : 'bg-card shadow-soft',
      )}
    >
      <span
        className={cn(
          'flex size-12 flex-none items-center justify-center rounded-[16px]',
          tone === 'green' ? 'bg-primary text-primary-foreground shadow-soft' : 'bg-highlight text-highlight-foreground',
        )}
      >
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className={cn('flex items-center gap-2 text-lg font-extrabold tracking-tight', tone === 'green' && 'text-secondary-foreground')}>
          {title}
          {ok ? <Check className="size-5 text-primary" strokeWidth={3} aria-hidden="true" /> : null}
        </p>
        <p className={cn('mt-1 text-pretty text-[15px] leading-relaxed', tone === 'green' ? 'text-secondary-foreground/85' : 'text-muted-foreground')}>{body}</p>
      </div>
    </div>
  );
}

function ChecklistRow({ done, current, Icon, title, body, action }: { done: boolean; current: boolean; Icon: LucideIcon; title: string; body: string; action?: ReactNode }) {
  return (
    <li className={cn('flex flex-wrap items-center gap-4 rounded-[20px] border p-4 sm:flex-nowrap sm:p-5', current ? 'border-primary/30 bg-secondary/50' : 'bg-card')}>
      <span
        className={cn(
          'flex size-11 flex-none items-center justify-center rounded-full border-2',
          done ? 'border-primary bg-primary text-primary-foreground' : current ? 'border-primary text-primary' : 'border-border text-muted-foreground',
        )}
        aria-hidden="true"
      >
        {done ? <Check className="size-5" strokeWidth={3} /> : <Icon className="size-5" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('font-bold', done && 'text-muted-foreground line-through decoration-primary/40')}>{title}</p>
        <p className="text-sm text-muted-foreground">{body}</p>
      </div>
      {action ? <div className="w-full sm:w-auto">{action}</div> : null}
    </li>
  );
}

function EmptyPanel({ Icon, title, body, heading, id }: { Icon: LucideIcon; title: string; body: string; heading: string; id: string }) {
  return (
    <section aria-labelledby={id} className="flex h-full flex-col rounded-card border bg-card p-6 shadow-soft">
      <h2 id={id} className="text-sm font-bold uppercase tracking-[0.1em] text-muted-foreground">
        {heading}
      </h2>
      <div data-state="empty" className="mt-4 flex flex-1 flex-col items-center justify-center rounded-[20px] border border-dashed bg-muted/50 px-6 py-10 text-center">
        <span className="mb-4 flex size-14 items-center justify-center rounded-[18px] bg-secondary text-secondary-foreground">
          <Icon className="size-7" aria-hidden="true" />
        </span>
        <p className="text-lg font-extrabold tracking-tight">{title}</p>
        <p className="mt-1.5 max-w-xs text-pretty text-sm leading-relaxed text-muted-foreground">{body}</p>
      </div>
    </section>
  );
}

export function DashboardView({ s, profile, kyc }: { s: StudioStrings; profile: StudioProfile; kyc: StudioKyc }) {
  const active = kyc.state === 'active';
  const kycDone = active;
  const done = 1 + (kycDone ? 1 : 0);
  const kycAction =
    kyc.state === 'draft' ? s.startKyc : kyc.state === 'needs_info' ? s.continueKyc : s.viewKyc;
  return (
    <div data-view="dashboard">
      <PageHead title={s.hello(profile.displayName)} body={s.dashboardBody} aside={<KycBadge s={s} state={kyc.state} />} />

      <Reveal>
        <div className="grid gap-4 md:grid-cols-2">
          <CapabilityCard ok Icon={PenLine} title={s.canAuthorTitle} body={s.canAuthorBody} tone="green" />
          <CapabilityCard
            ok={active}
            Icon={active ? BadgeCheck : LockKeyhole}
            title={active ? s.canSellActiveTitle : s.canSellTitle}
            body={active ? s.canSellBodyActive : s.canSellBodyWaiting}
            tone={active ? 'green' : 'wait'}
          />
        </div>
      </Reveal>

      <Reveal delay={0.05}>
        <section aria-labelledby="setup-h" className="mt-6 rounded-card border bg-card p-6 shadow-soft sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="setup-h" className="text-xl font-extrabold tracking-tight">
              {s.setupTitle}
            </h2>
            <span className="text-sm font-semibold tabular-nums text-muted-foreground">{s.setupProgress(done, 3)}</span>
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={3} aria-valuenow={done} aria-label={s.setupTitle}>
            <div className="h-full rounded-full bg-primary" style={{ width: `${(done / 3) * 100}%` }} />
          </div>
          <ol className="mt-6 grid gap-3">
            <ChecklistRow
              done
              current={false}
              Icon={UserRound}
              title={s.setupProfile}
              body={s.setupProfileBody}
              action={
                <Button asChild variant="ghost" size="sm" className="w-full sm:w-auto">
                  <a href="/studio/profile">{s.open}</a>
                </Button>
              }
            />
            <ChecklistRow
              done={kycDone}
              current={!kycDone}
              Icon={ShieldCheck}
              title={s.setupKyc}
              body={kyc.state === 'draft' ? s.setupKycBody : s.stateBody[kyc.state] ?? s.setupKycBody}
              action={
                <Button asChild variant={kycDone ? 'ghost' : 'default'} size="sm" className="w-full sm:w-auto">
                  <a href="/studio/kyc">
                    {kycAction}
                    {kycDone ? null : <ArrowRight aria-hidden="true" />}
                  </a>
                </Button>
              }
            />
            <ChecklistRow done={false} current={false} Icon={BookOpen} title={s.setupCourse} body={s.setupCourseBody} />
          </ol>
        </section>
      </Reveal>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <EmptyPanel id="courses-h" heading={s.coursesTitle} Icon={BookOpen} title={s.coursesEmptyTitle} body={s.coursesEmptyBody} />
        <EmptyPanel id="sales-h" heading={s.salesTitle} Icon={ReceiptIndianRupee} title={s.salesEmptyTitle} body={s.salesEmptyBody} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------- KYC status

const stageLook: Record<StageStatus, { dot: string; Icon: LucideIcon | null; text: string }> = {
  done: { dot: 'border-primary bg-primary text-primary-foreground', Icon: Check, text: 'text-foreground' },
  current: { dot: 'border-primary bg-card text-primary ring-4 ring-primary/15', Icon: Clock3, text: 'text-foreground' },
  waiting: { dot: 'border-border bg-card text-muted-foreground', Icon: null, text: 'text-muted-foreground' },
  blocked: { dot: 'border-cta bg-cta text-cta-foreground ring-4 ring-cta/25', Icon: TriangleAlert, text: 'text-foreground' },
};

/** Where the KYC stands: details sent, bank verified, approved, on sale. */
export function KycTracker({ s, kyc }: { s: StudioStrings; kyc: StudioKyc }) {
  const stages = kycStages(kyc);
  return (
    <ol className="grid gap-0 sm:grid-cols-4" aria-label={s.kycStatus}>
      {stages.map((stage, i) => {
        const look = stageLook[stage.status];
        const next = stages[i + 1];
        const lineDone = stage.status === 'done' && next !== undefined;
        return (
          <li key={stage.key} data-stage={stage.key} data-status={stage.status} className="relative flex gap-4 pb-6 last:pb-0 sm:flex-col sm:items-center sm:gap-3 sm:pb-0 sm:text-center">
            {next ? (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute left-[19px] top-10 h-[calc(100%-2.5rem)] w-0.5 sm:left-[calc(50%+1.5rem)] sm:top-[19px] sm:h-0.5 sm:w-[calc(100%-3rem)]',
                  lineDone ? 'bg-primary' : 'bg-border',
                )}
              />
            ) : null}
            <span className={cn('relative z-10 flex size-10 flex-none items-center justify-center rounded-full border-2 text-sm font-extrabold', look.dot)}>
              {look.Icon ? <look.Icon className="size-[18px]" strokeWidth={2.6} aria-hidden="true" /> : <span className="tabular-nums">{i + 1}</span>}
            </span>
            <span className="min-w-0 pt-1.5 sm:pt-0">
              <span className={cn('block font-bold', look.text)}>{s.stage[stage.key]}</span>
              <span className="block text-[13px] text-muted-foreground">{s.stageStatus[stage.status]}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const dateOf = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
};

/** The masked facts the API keeps. Never the full PAN or account number - the API has neither. */
export function OnFile({ s, kyc }: { s: StudioStrings; kyc: StudioKyc }) {
  const rows: [string, string | null, boolean][] = [
    [s.legalNameOnFile, kyc.legalName, false],
    [s.panOnFile, kyc.panMasked, true],
    [s.accountOnFile, kyc.bankAccountLast4 ? `•••• •••• ${kyc.bankAccountLast4}` : null, true],
    [s.ifscOnFile, kyc.bankIfsc, true],
    [kyc.state === 'active' ? s.activeSince : s.submittedOn, dateOf(kyc.state === 'active' ? kyc.activatedAt : kyc.submittedAt), false],
  ];
  const shown = rows.filter(([, v]) => v);
  if (shown.length === 0) return null;
  return (
    <section aria-labelledby="onfile-h" className="rounded-card border bg-card p-6 shadow-soft sm:p-7">
      <h2 id="onfile-h" className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
        <LockKeyhole className="size-[18px] text-primary" aria-hidden="true" />
        {s.onFile}
      </h2>
      <dl className="mt-4 divide-y">
        {shown.map(([label, value, mono]) => (
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className={cn('font-semibold', mono && 'font-mono tracking-wider')}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The status card at the top of the KYC page: the state, what it means, the platform's reason. */
export function KycStatusCard({ s, kyc }: { s: StudioStrings; kyc: StudioKyc }) {
  const { Icon, tile } = STATE_LOOK[kyc.state];
  const reasonState = kyc.state === 'needs_info' || kyc.state === 'rejected' || kyc.state === 'suspended';
  return (
    <section aria-labelledby="kyc-state-h" data-kyc={kyc.state} className="rounded-card border bg-card p-6 shadow-card sm:p-8">
      <div className="flex flex-wrap items-start gap-5">
        <span className={cn('flex size-14 flex-none items-center justify-center rounded-[18px]', tile)}>
          <Icon className="size-7" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">{s.kycStatus}</p>
          <h2 id="kyc-state-h" className="mt-1 text-2xl font-extrabold tracking-tight">
            {s.state[kyc.state]}
          </h2>
          <p className="mt-1.5 max-w-2xl text-pretty leading-relaxed text-muted-foreground">{s.stateBody[kyc.state]}</p>
        </div>
      </div>

      {reasonState && kyc.reason ? (
        <div
          role="note"
          className={cn(
            'mt-6 rounded-[20px] border px-5 py-4',
            kyc.state === 'needs_info' ? 'border-cta/60 bg-cta/15' : 'border-destructive/25 bg-destructive/[0.06]',
          )}
        >
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-foreground/70">{s.reasonFromPlatform}</p>
          <p className="mt-1.5 whitespace-pre-line text-pretty font-medium leading-relaxed" data-reason>
            {kyc.reason}
          </p>
          {kyc.state === 'rejected' ? <p className="mt-3 text-sm text-muted-foreground">{s.rejectedHelp}</p> : null}
          {kyc.state === 'suspended' ? <p className="mt-3 text-sm text-muted-foreground">{s.suspendedHelp}</p> : null}
        </div>
      ) : null}

      {kyc.state === 'submitted' && kyc.routeError ? (
        <div role="note" className="mt-6 rounded-[20px] border border-cta/60 bg-cta/15 px-5 py-4">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-foreground/70">{s.routeSaid}</p>
          <p className="mt-1.5 text-pretty font-medium leading-relaxed" data-route-error>
            {kyc.routeError}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">{s.routeRetry}</p>
        </div>
      ) : null}

      <div className="mt-8 border-t pt-7">
        <KycTracker s={s} kyc={kyc} />
      </div>
    </section>
  );
}

/** Beside the form: why the studio asks, and what it keeps. */
export function KycWhy({ s }: { s: StudioStrings }) {
  return (
    <aside className="rounded-card bg-muted p-6 sm:p-7">
      <span className="flex size-12 items-center justify-center rounded-[16px] bg-primary text-primary-foreground shadow-soft">
        <ShieldCheck className="size-6" aria-hidden="true" />
      </span>
      <h2 className="mt-5 text-lg font-extrabold tracking-tight">{s.teachKycTitle}</h2>
      <p className="mt-2 text-pretty text-[15px] leading-relaxed text-muted-foreground">{s.teachKycBody}</p>
      <ul className="mt-5 grid gap-2.5 text-sm font-semibold">
        {[s.canAuthorTitle, s.canSellTitle].map((line) => (
          <li key={line} className="flex items-center gap-2.5">
            <span className="flex size-5 flex-none items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Check className="size-3" strokeWidth={3.5} aria-hidden="true" />
            </span>
            {line}
          </li>
        ))}
      </ul>
    </aside>
  );
}

// ---------------------------------------------------------------- profile

export function ProfileView({ s, profile }: { s: StudioStrings; profile: StudioProfile }) {
  const rows: { Icon: LucideIcon; label: string; value: string; hint?: string }[] = [
    { Icon: UserRound, label: s.displayName, value: profile.displayName, hint: s.displayNameHint },
    { Icon: ShieldCheck, label: s.legalNameProfile, value: profile.legalName, hint: s.legalNameProfileHint },
    { Icon: MapPin, label: s.stateLabel, value: profile.stateName },
    { Icon: Smartphone, label: s.mobile, value: maskPhone(profile.phone) },
    { Icon: CalendarDays, label: s.memberSince, value: dateOf(profile.createdAt) ?? '' },
  ];
  return (
    <div data-view="profile">
      <PageHead title={s.profileTitle} body={s.profileBody} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Reveal>
          <section className="overflow-hidden rounded-card border bg-card shadow-soft">
            <div className="cover-0 relative h-28 sm:h-32" aria-hidden="true">
              <svg className="absolute inset-0 size-full" viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice">
                <circle cx="360" cy="10" r="70" fill="rgba(255,255,255,0.10)" />
                <path d="M0 96 Q100 60 200 90 T400 80" stroke="rgba(255,255,255,0.18)" strokeWidth="2" fill="none" />
              </svg>
            </div>
            <div className="px-6 pb-6 sm:px-8 sm:pb-8">
              <span className="-mt-10 flex size-20 items-center justify-center rounded-[24px] border-4 border-card bg-primary text-3xl font-extrabold text-primary-foreground shadow-card" aria-hidden="true">
                {profile.displayName.charAt(0).toUpperCase()}
              </span>
              <h2 className="mt-4 text-2xl font-extrabold tracking-tight">{profile.displayName}</h2>
              <dl className="mt-5 divide-y">
                {rows
                  .filter((r) => r.value)
                  .map(({ Icon, label, value, hint }) => (
                    <div key={label} className="flex gap-4 py-4">
                      <Icon className="mt-0.5 size-5 flex-none text-primary" aria-hidden="true" />
                      <div className="min-w-0">
                        <dt className="text-sm text-muted-foreground">{label}</dt>
                        <dd className="mt-0.5 font-semibold">{value}</dd>
                        {hint ? <p className="mt-1 text-[13px] text-muted-foreground">{hint}</p> : null}
                      </div>
                    </div>
                  ))}
              </dl>
            </div>
          </section>
        </Reveal>
        <Reveal delay={0.06}>
          <section aria-labelledby="bio-h" className="flex h-full flex-col items-center justify-center rounded-card border border-dashed bg-muted/50 p-8 text-center">
            <span className="mb-4 flex size-16 items-center justify-center rounded-[22px] bg-secondary text-secondary-foreground">
              <ImageUp className="size-8" aria-hidden="true" />
            </span>
            <h2 id="bio-h" className="text-lg font-extrabold tracking-tight">
              {s.bioTitle}
            </h2>
            <p className="mt-2 max-w-xs text-pretty text-sm leading-relaxed text-muted-foreground">{s.bioBody}</p>
          </section>
        </Reveal>
      </div>
    </div>
  );
}

export function KycPageHead({ s, state }: { s: StudioStrings; state: KycState }) {
  return <PageHead title={s.kycTitle} body={s.kycBody} aside={<KycBadge s={s} state={state} />} />;
}

// ------------------------------------------------------------------ states

export type StudioStateKind = 'error' | 'offline' | 'learner' | 'noStudio' | 'busy';

/** The studio's non-happy screens, in the marketplace's one shape. */
export function StudioState({ s, kind, onRetry }: { s: StudioStrings; kind: StudioStateKind; onRetry?: (() => void) | undefined }) {
  const map: Record<StudioStateKind, { title: string; body: string; Glyph: LucideIcon; warn: boolean }> = {
    error: { title: s.errorTitle, body: s.errorBody, Glyph: TriangleAlert, warn: true },
    busy: { title: s.errorTitle, body: s.err['busy'] ?? s.errorBody, Glyph: TriangleAlert, warn: true },
    offline: { title: s.offlineTitle, body: s.offlineBody, Glyph: WifiOff, warn: false },
    learner: { title: s.learnerTitle, body: s.learnerBody, Glyph: LockKeyhole, warn: false },
    noStudio: { title: s.noStudioTitle, body: s.noStudioBody, Glyph: LockKeyhole, warn: false },
  };
  const v = map[kind];
  const role = v.warn ? 'alert' : 'status';
  const state = kind === 'learner' || kind === 'noStudio' ? 'noPermission' : kind;
  return (
    <div role={role} data-state={state} className="mx-auto flex w-full max-w-2xl flex-col items-center rounded-card border border-dashed bg-muted/60 px-6 py-12 text-center sm:px-12 sm:py-16">
      <span className={cn('mb-6 flex size-16 items-center justify-center rounded-[22px]', v.warn ? 'bg-highlight text-highlight-foreground' : 'bg-secondary text-secondary-foreground')}>
        <v.Glyph className="size-7" aria-hidden="true" />
      </span>
      <h1 className="text-balance text-2xl font-extrabold tracking-tight">{v.title}</h1>
      <p className="mt-2.5 max-w-md text-pretty text-muted-foreground">{v.body}</p>
      {kind === 'error' || kind === 'busy' || kind === 'offline' ? (
        onRetry ? (
          <Button className="mt-8" onClick={onRetry}>
            {s.retry}
          </Button>
        ) : null
      ) : null}
      {kind === 'learner' ? (
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <SignOutButton label={s.switchToStudio} variant="default" to={LEARNER_TO_STUDIO} className="h-11 px-5 text-[15px]" />
          <Button asChild variant="outline">
            <a href="/">{s.viewMarketplace}</a>
          </Button>
        </div>
      ) : null}
      {kind === 'noStudio' ? (
        <Button asChild variant="cta" className="mt-8">
          <a href={TEACH_SIGN_UP}>{s.teachInstead}</a>
        </Button>
      ) : null}
    </div>
  );
}

/** The learner's way to the studio: sign out of this account and into the teacher one, same number. */
export const LEARNER_TO_STUDIO = STUDIO_SIGN_IN;

// --------------------------------------------------------------- skeletons

/** The loading state: the same blocks each page fills, so nothing shifts when data lands. */
export function StudioSkeleton({ s, page }: { s: StudioStrings; page: StudioPage }) {
  return (
    <div aria-busy="true" aria-live="polite" data-state="loading">
      <span className="sr-only">{s.loading}</span>
      <div aria-hidden="true">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4 sm:mb-9">
          <div className="min-w-0 flex-1">
            <Skeleton className="h-9" width="46%" />
            <Skeleton className="mt-3 h-4" width="64%" />
          </div>
          {page === 'profile' ? null : <Skeleton className="h-8 w-40 rounded-button" />}
        </div>
        {page === 'dashboard' ? (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <Skeleton className="h-[116px] w-full rounded-card" />
              <Skeleton className="h-[116px] w-full rounded-card" />
            </div>
            <Skeleton className="mt-6 h-[360px] w-full rounded-card" />
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              <Skeleton className="h-[300px] w-full rounded-card" />
              <Skeleton className="h-[300px] w-full rounded-card" />
            </div>
          </>
        ) : page === 'kyc' ? (
          <>
            <Skeleton className="h-[300px] w-full rounded-card" />
            <Skeleton className="mt-6 h-[420px] w-full rounded-card" />
          </>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Skeleton className="h-[520px] w-full rounded-card" />
            <Skeleton className="h-[260px] w-full rounded-card" />
          </div>
        )}
      </div>
    </div>
  );
}
