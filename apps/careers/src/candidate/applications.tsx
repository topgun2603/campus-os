'use client';

/**
 * The candidate's applications, each as a status timeline: sent, viewed,
 * shortlisted, interview, offer - with the date each step happened and the
 * school's note. An interview gets a banner with its time; an application the
 * school has not decided can be withdrawn, after a confirmation.
 */
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ArrowRight, CalendarClock, Check, ShieldAlert, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import type { Application, ApplicationList, ApplicationStatus } from '../careers-api.ts';
import { canWithdraw, salaryText } from '../careers-api.ts';
import { errorText } from '../auth/sign-in.tsx';
import { postJson } from '../auth/client.ts';
import { STATUS_HINT, STATUS_LABEL, STATUS_PATH } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Appear, FadeIn, Spinner, StaggerGrid, StaggerItem } from '../ui/motion.tsx';
import { Band, Crest, PageWrap, StateView } from '../ui/parts.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { WithRead, longDate, shortDate, useApplications } from './shared.tsx';

const CLOSED: ApplicationStatus[] = ['not_selected', 'withdrawn', 'hired'];

const TONE: Record<ApplicationStatus, string> = {
  submitted: 'bg-muted text-foreground',
  viewed: 'bg-accent text-accent-foreground',
  shortlisted: 'bg-accent text-accent-foreground',
  interview: 'bg-highlight text-highlight-foreground',
  offered: 'bg-cta text-cta-foreground',
  hired: 'bg-cta text-cta-foreground',
  not_selected: 'bg-muted text-muted-foreground',
  withdrawn: 'bg-muted text-muted-foreground',
};

export function ApplicationsScreen() {
  const q = useApplications();
  return (
    <WithRead query={q} skeleton={<ApplicationsSkeleton />} next="/me/applications">
      {(list) => <Applications list={list} />}
    </WithRead>
  );
}

function Applications({ list }: { list: ApplicationList }) {
  const active = list.items.filter((a) => !CLOSED.includes(a.status));
  const interviews = list.items.filter((a) => a.status === 'interview').length;
  return (
    <>
      <Band className="-mt-16 pt-16">
        <PageWrap className="relative pb-12 pt-10 sm:pb-14">
          <FadeIn>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/60">Your applications</p>
            <h1 className="display mt-2 text-[38px] font-medium leading-[1.02] text-white sm:text-[56px]">
              {list.items.length === 0 ? (
                'Nothing sent yet'
              ) : (
                <>
                  {active.length} in motion<span className="text-cta">.</span>
                </>
              )}
            </h1>
          </FadeIn>
          {list.items.length > 0 ? (
            <dl className="mt-8 flex flex-wrap gap-3">
              {(
                [
                  ['Active', active.length],
                  ['Interviews', interviews],
                  ['Closed', list.items.length - active.length],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="rounded-[20px] border border-white/12 bg-white/[0.06] px-5 py-3 backdrop-blur">
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-white/55">{k}</dt>
                  <dd className="display text-[28px] font-medium leading-tight text-white tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </PageWrap>
      </Band>
      <PageWrap className="py-10 sm:py-14">
        {list.items.length === 0 ? (
          <StateView kind="empty" title="You have not applied anywhere yet" body="Find a role you like and apply in two minutes. Every reply from the school will land here." action={{ href: '/jobs', label: 'Browse jobs' }} />
        ) : (
          <StaggerGrid as="ul" className="space-y-5">
            {list.items.map((a) => (
              <StaggerItem key={a.id}>
                <ApplicationCard application={a} />
              </StaggerItem>
            ))}
          </StaggerGrid>
        )}
      </PageWrap>
    </>
  );
}

export function ApplicationCard({ application: a }: { application: Application }) {
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const withdraw = async () => {
    setBusy(true);
    setProblem(null);
    const outcome = await postJson<Application>(`/api/careers/me/applications/${a.id}/withdraw`, {});
    setBusy(false);
    if (!outcome.ok) {
      setProblem(outcome.error === 'conflict' ? 'The school has already decided on this one, so it can no longer be withdrawn.' : errorText(outcome.error));
      return;
    }
    setConfirm(false);
    client.setQueryData<{ ok: true; data: ApplicationList }>(['applications'], (old) =>
      old?.ok ? { ok: true, data: { items: old.data.items.map((x) => (x.id === a.id ? outcome.data : x)) } } : old,
    );
  };
  const closed = CLOSED.includes(a.status);
  const latest = a.timeline[a.timeline.length - 1];
  // Off the network: the job page is gone, so nothing links to it (S4-API-54).
  const removed = a.postingRemovedAt !== null;
  return (
    <article className={cn('overflow-hidden rounded-card border bg-card shadow-soft', closed && 'opacity-85')}>
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
        <Crest school={a.job.school} />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold leading-snug">
            {removed ? (
              a.job.title
            ) : (
              <a href={`/jobs/${a.job.slug}`} className="hover:text-primary">
                {a.job.title}
              </a>
            )}
          </h2>
          <p className="text-sm text-muted-foreground">
            {a.job.school.name} · {a.job.school.city} · {salaryText(a.job.salary)} a month
          </p>
        </div>
        <div className="flex items-center gap-3 sm:flex-col sm:items-end">
          <span className={cn('rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider', TONE[a.status])}>{STATUS_LABEL[a.status]}</span>
          <span className="text-xs text-muted-foreground">Sent {shortDate(a.submittedAt)}</span>
        </div>
      </div>

      {a.postingRemovedAt ? (
        <div className="mx-5 mb-2 flex items-start gap-3 rounded-[18px] border border-destructive/30 bg-destructive/5 px-4 py-3 sm:mx-6" data-part="posting-removed">
          <ShieldAlert className="mt-0.5 size-5 flex-none text-destructive" aria-hidden="true" />
          <p className="text-sm leading-relaxed">
            <span className="font-semibold">We took this job off the board on {shortDate(a.postingRemovedAt)}</span>, after a review. It no longer takes
            applications. {a.job.school.name} still has yours and may still reply, but treat any request for money or documents with care.
          </p>
        </div>
      ) : null}

      {a.interviewAt && a.status === 'interview' ? (
        <div className="mx-5 mb-2 flex items-center gap-3 rounded-[18px] bg-highlight px-4 py-3 text-highlight-foreground sm:mx-6">
          <CalendarClock className="size-5 flex-none" aria-hidden="true" />
          <p className="text-sm font-semibold">Interview {longDate(a.interviewAt)}</p>
        </div>
      ) : null}

      <div className="px-5 pb-5 pt-3 sm:px-6 sm:pb-6">
        <Timeline application={a} />
        <p className="mt-5 text-sm leading-relaxed text-muted-foreground">{latest?.note ?? STATUS_HINT[a.status]}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t bg-muted/50 px-5 py-3 sm:px-6">
        {removed ? null : (
          <Button asChild variant="ghost" size="sm">
            <a href={`/jobs/${a.job.slug}`}>
              View job <ArrowRight aria-hidden="true" />
            </a>
          </Button>
        )}
        {canWithdraw(a.status) ? (
          confirm ? (
            <span className="ml-auto flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">Withdraw this application?</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirm(false)} disabled={busy}>
                <X aria-hidden="true" /> Keep it
              </Button>
              <Button type="button" size="sm" className="bg-destructive hover:bg-destructive/90" onClick={() => void withdraw()} disabled={busy}>
                {busy ? <Spinner className="size-4" /> : <Undo2 aria-hidden="true" />} Withdraw
              </Button>
            </span>
          ) : (
            <Button type="button" variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={() => setConfirm(true)}>
              <Undo2 aria-hidden="true" /> Withdraw
            </Button>
          )
        ) : null}
      </div>
      <Appear show={problem !== null}>
        <p role="alert" className="mx-5 mb-4 rounded-control bg-highlight px-4 py-3 text-sm font-medium text-highlight-foreground sm:mx-6">
          {problem}
        </p>
      </Appear>
    </article>
  );
}

/**
 * The five steps every application walks. Done steps are filled with their
 * date; the current one glows; an application that ended early ends the line
 * with its outcome instead of the steps it never reached.
 */
function Timeline({ application: a }: { application: Application }) {
  const reached = new Map(a.timeline.map((s) => [s.status, s.at]));
  const ended = a.status === 'not_selected' || a.status === 'withdrawn';
  const lastOnPath = Math.max(...a.timeline.map((s) => STATUS_PATH.indexOf(s.status)).filter((i) => i >= 0), 0);
  const steps: { key: string; label: string; at: string | null; state: 'done' | 'current' | 'todo' | 'ended' }[] = STATUS_PATH.slice(0, ended ? lastOnPath + 1 : STATUS_PATH.length).map((s, i) => ({
    key: s,
    label: STATUS_LABEL[s],
    at: reached.get(s) ?? null,
    state: i < lastOnPath || (ended && i === lastOnPath) ? 'done' : i === lastOnPath ? 'current' : 'todo',
  }));
  if (ended) steps.push({ key: a.status, label: STATUS_LABEL[a.status], at: reached.get(a.status) ?? null, state: 'ended' });
  // Where the current dot's centre is: the first sits at the left, the last at
  // the right, the ones between at the centre of their column.
  const at = Math.max(0, steps.findIndex((s) => s.state === 'current' || s.state === 'ended'));
  const n = steps.length;
  const width = at === 0 ? '0px' : at === n - 1 ? 'calc(100% - 28px)' : `calc(${((at + 0.5) / n) * 100}% - 14px)`;
  return (
    <div className="relative">
      <div className="relative hidden sm:block" aria-hidden="true">
        <div className="absolute left-[14px] right-[14px] top-[13px] h-0.5 bg-border" />
        <motion.div
          className="absolute left-[14px] top-[13px] h-0.5 origin-left bg-primary"
          style={{ width }}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1], delay: 0.2 }}
        />
      </div>
      <ol className="grid grid-cols-1 gap-4 max-sm:!grid-cols-1 sm:gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Progress">
        {steps.map((s, i) => (
          <li key={s.key} className={cn('relative flex gap-3 max-sm:col-span-full sm:flex-col sm:gap-2', i === steps.length - 1 ? 'sm:items-end sm:text-right' : i === 0 ? '' : 'sm:items-center sm:text-center')}>
            {i < steps.length - 1 ? <span className={cn('absolute left-[13px] top-7 h-[calc(100%-4px)] w-0.5 sm:hidden', s.state === 'done' ? 'bg-primary' : 'bg-border')} aria-hidden="true" /> : null}
            <span
              className={cn(
                'relative grid size-7 flex-none place-items-center rounded-full',
                s.state === 'done' && 'bg-primary text-primary-foreground',
                s.state === 'current' && 'bg-cta text-cta-foreground shadow-glow',
                s.state === 'todo' && 'border-2 border-border bg-card',
                s.state === 'ended' && (a.status === 'withdrawn' ? 'bg-muted-foreground text-white' : 'bg-ink text-white'),
              )}
            >
              {s.state === 'done' ? <Check className="size-4" strokeWidth={3} aria-hidden="true" /> : s.state === 'ended' ? <X className="size-4" strokeWidth={3} aria-hidden="true" /> : s.state === 'current' ? <span className="size-2 rounded-full bg-cta-foreground" /> : null}
            </span>
            <span className="min-w-0">
              <span className={cn('block text-sm font-bold', s.state === 'todo' && 'text-muted-foreground')}>{s.label}</span>
              <span className="block text-xs text-muted-foreground">{s.at ? shortDate(s.at) : s.state === 'todo' ? 'Not yet' : ''}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function ApplicationsSkeleton() {
  return (
    <>
      <Band className="-mt-16 pt-16">
        <PageWrap className="space-y-4 pb-14 pt-10">
          <Skeleton className="h-3 w-32 bg-white/10" />
          <Skeleton className="h-14 w-80 bg-white/10" />
          <div className="flex gap-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[74px] w-28 rounded-[20px] bg-white/10" />
            ))}
          </div>
        </PageWrap>
      </Band>
      <PageWrap className="space-y-5 py-14">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-64 rounded-card" />
        ))}
      </PageWrap>
    </>
  );
}
