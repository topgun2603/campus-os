'use client';

/**
 * How a signed-in candidate fits a job (S4-PUB-38): the quiet mark on a job
 * card and the "Your fit" panel on the job page. The board and the job page
 * stay public, server-rendered and cached; the fit is worked out here in the
 * browser from the candidate's own profile, and nothing new is sent to the
 * API.
 *
 * The layout says whether someone is signed in (it already reads the session
 * for the header), so a signed-out visitor never asks for a profile and sees
 * exactly the page they saw before. A signed-in visitor's read is the same
 * `['me']` query the profile uses, so it is fetched once. A failed read shows
 * nothing at all rather than an error on a public page.
 */
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ArrowRight, Check, CircleAlert, UserRound } from 'lucide-react';
import { createContext, useContext, type ReactNode } from 'react';
import { fitLabel, jobFit, normaliseCandidate, profileIsBare, type Candidate, type FitJob, type JobFit } from '../careers-api.ts';
import { getJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { Skeleton } from '../ui/skeleton.tsx';

const SignedIn = createContext(false);

/** Says, to every card and job page below it, whether someone is signed in. */
export function SignedInProvider({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  return <SignedIn.Provider value={signedIn}>{children}</SignedIn.Provider>;
}

/**
 * The signed-in candidate, read quietly: nothing while signed out (no
 * request is made), nothing while it loads or if it fails, and never a
 * redirect. `pending` is true only for someone signed in whose profile has
 * not arrived yet, so a slot can be held for them and for nobody else.
 */
function useQuietMe(): { candidate: Candidate | null; pending: boolean } {
  const query = useQuery({ queryKey: ['me'], queryFn: () => getJson<Candidate>('/api/careers/me'), staleTime: 30_000 });
  const outcome = query.data;
  return { candidate: outcome?.ok ? normaliseCandidate(outcome.data) : null, pending: query.isPending };
}

const fadeIn = { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.25 } } as const;

/**
 * The mark on a job card, in the footer row between the salary and the
 * arrow, where it takes no room from anything else. Words and an icon, never
 * colour alone. Nothing for a signed-out visitor, a failed read or a bare
 * profile.
 */
export function FitMark({ job }: { job: FitJob }) {
  // Signed out: no hook, no request, no markup.
  return useContext(SignedIn) ? <SignedInMark job={job} /> : null;
}

function SignedInMark({ job }: { job: FitJob }) {
  const { candidate } = useQuietMe();
  if (!candidate || profileIsBare(candidate)) return <span className="min-w-0 flex-1" aria-hidden="true" />;
  const fit = jobFit(candidate, job);
  const label = fitLabel(fit);
  const Icon = fit.level === 'strong' ? Check : fit.level === 'good' ? Check : CircleAlert;
  return (
    <span className="min-w-0 flex-1 text-right">
      <motion.span
        {...fadeIn}
        title={label}
        className={cn('inline-flex max-w-full items-center gap-1 text-xs font-semibold', fit.level === 'strong' ? 'text-success' : fit.level === 'good' ? 'text-foreground/75' : 'text-muted-foreground')}
      >
        <Icon className="size-3.5 flex-none" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </motion.span>
    </span>
  );
}

const HEADLINE: Record<JobFit['level'], string> = {
  strong: 'Strong fit',
  good: 'Good fit',
  partial: 'Some requirements missing',
};

/**
 * "Your fit", on the job page: the level, what meets the job and what is
 * missing, in words, with a link to fix it on the profile. A signed-out
 * visitor gets one small link to sign in (`quiet` leaves even that out, for
 * the second copy of the panel that phones show).
 */
export function FitPanel({ job, slug, quiet = false, className }: { job: FitJob; slug: string; quiet?: boolean; className?: string }) {
  if (useContext(SignedIn)) return <SignedInPanel job={job} slug={slug} className={className} />;
  if (quiet) return null;
  return (
    <p className={cn('text-center text-sm', className)}>
      <a href={`/sign-in?next=${encodeURIComponent(`/jobs/${slug}`)}`} className="font-semibold text-primary underline-offset-4 hover:underline">
        Sign in to see how you fit
      </a>
    </p>
  );
}

function SignedInPanel({ job, slug, className }: { job: FitJob; slug: string; className: string | undefined }) {
  const { candidate, pending } = useQuietMe();
  // The slot is held for someone signed in while the profile loads; if the read fails it simply goes.
  if (pending) return <Skeleton className={cn('h-28 rounded-card', className)} />;
  if (!candidate) return null;
  if (profileIsBare(candidate)) {
    return (
      <motion.div {...fadeIn} className={cn('rounded-card border bg-card p-4 shadow-soft', className)}>
        <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-primary">Your fit</h2>
        <a href="/me" className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-foreground underline-offset-4 hover:underline">
          <UserRound className="size-4 text-primary" aria-hidden="true" /> Complete your profile to see how you fit
        </a>
      </motion.div>
    );
  }
  const fit = jobFit(candidate, job);
  const fix = fit.missing[0];
  return (
    <motion.section {...fadeIn} aria-labelledby={`fit-${slug}`} className={cn('rounded-card border bg-card p-4 shadow-soft', className)}>
      <h2 id={`fit-${slug}`} className="text-xs font-bold uppercase tracking-[0.16em] text-primary">
        Your fit
      </h2>
      <p className={cn('mt-1.5 flex items-center gap-1.5 text-[15px] font-bold', fit.level === 'strong' ? 'text-success' : 'text-foreground')}>
        {fit.level === 'partial' ? <CircleAlert className="size-4 flex-none" aria-hidden="true" /> : <Check className="size-4 flex-none" aria-hidden="true" />}
        {HEADLINE[fit.level]}
      </p>
      {fit.met.length > 0 || fit.missing.length > 0 ? (
        <ul className="mt-3 space-y-1.5 text-sm">
          {fit.met.map((p) => (
            <li key={p.key} className="flex items-start gap-2 text-foreground/85">
              <Check className="mt-0.5 size-4 flex-none text-success" aria-hidden="true" />
              <span>
                <span className="sr-only">Meets: </span>
                {p.text}
              </span>
            </li>
          ))}
          {fit.missing.map((p) => (
            <li key={p.key} className="flex items-start gap-2 font-medium text-foreground">
              <CircleAlert className="mt-0.5 size-4 flex-none text-muted-foreground" aria-hidden="true" />
              <span>
                <span className="sr-only">Missing: </span>
                {p.text}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {fix ? (
        <a href={`/me#profile-${fix.section}`} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary underline-offset-4 hover:underline">
          Add it to your profile <ArrowRight className="size-3.5" aria-hidden="true" />
        </a>
      ) : null}
    </motion.section>
  );
}
