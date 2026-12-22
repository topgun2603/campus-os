'use client';

/**
 * "Report this job", for a signed-in candidate: a small action at the foot of
 * a job, with the fixed reasons and an optional note. The school is never told
 * who reported; the page says so. A signed-out visitor is asked to sign in,
 * and comes back to this job. Success, "already reported" and "too many
 * reports" each have their own words.
 */
import { Flag } from 'lucide-react';
import { useId, useState } from 'react';
import { REPORT_REASONS, type ReportReason } from '../careers-api.ts';
import { postJson } from '../auth/client.ts';
import { errorText } from '../auth/sign-in.tsx';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Textarea } from '../ui/input.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { useMe } from './shared.tsx';

export const REPORT_LABEL: Record<ReportReason, string> = {
  misleading: 'Misleading: the pay, the role or the school is not as described',
  fake_job: 'Not a real job',
  asks_for_money: 'Asks for money',
  discriminatory: 'Discriminatory',
  inappropriate: 'Inappropriate',
  other: 'Something else',
};

export function ReportJob({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t pt-6" data-part="report-job">
      {open ? (
        <ReportPanel slug={slug} onCancel={() => setOpen(false)} />
      ) : (
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
          <Flag aria-hidden="true" /> Report this job
        </Button>
      )}
    </div>
  );
}

type Result = { kind: 'sent' } | { kind: 'already' } | { kind: 'busy' } | { kind: 'gone' } | { kind: 'problem'; text: string };

/** Opened on demand, so the sign-in check is only made for someone who asked to report. */
function ReportPanel({ slug, onCancel }: { slug: string; onCancel: () => void }) {
  const me = useMe();
  const online = useOnline();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const legend = useId();
  const detailsId = useId();

  if (me.isPending || !me.data) return <p className="text-sm text-muted-foreground">One moment…</p>;
  if (!me.data.ok && (me.data.error === 'expired' || me.data.error === 'forbidden')) {
    return (
      <div role="status" className="rounded-[20px] border bg-muted/60 p-5" data-part="report-sign-in">
        <p className="text-[15px] font-semibold">Sign in to report this job</p>
        <p className="mt-1 text-sm text-muted-foreground">Reports come from signed-in candidates, so Realtime Schools can stop one person sending the same report again and again.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button asChild variant="cta">
            <a href={`/sign-in?next=${encodeURIComponent(`/jobs/${slug}`)}`}>Sign in</a>
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Not now
          </Button>
        </div>
      </div>
    );
  }

  if (result?.kind === 'sent') {
    return (
      <p role="status" className="rounded-[20px] border bg-accent p-5 text-[15px] font-semibold text-accent-foreground" data-part="report-sent">
        Thank you. Realtime Schools has your report and will look at this job. The school is not told who reported it.
      </p>
    );
  }
  if (result?.kind === 'already') {
    return (
      <p role="status" className="rounded-[20px] border bg-muted/60 p-5 text-[15px] font-semibold" data-part="report-already">
        You have already reported this job. Realtime Schools has it and does not need it again.
      </p>
    );
  }

  const send = async () => {
    if (!reason) return;
    setSending(true);
    setResult(null);
    const outcome = await postJson<unknown>(`/api/careers/jobs/${slug}/report`, { reason, ...(details.trim() ? { details: details.trim() } : {}) });
    setSending(false);
    if (outcome.ok) return setResult({ kind: 'sent' });
    setResult(
      outcome.error === 'conflict'
        ? { kind: 'already' }
        : outcome.error === 'busy'
          ? { kind: 'busy' }
          : outcome.error === 'notFound'
            ? { kind: 'gone' }
            : outcome.error === 'expired'
              ? { kind: 'problem', text: 'Your session ended. Sign in again, then report this job.' }
              : { kind: 'problem', text: errorText(outcome.error) },
    );
  };

  return (
    <form
      className="rounded-[20px] border bg-card p-5"
      data-part="report-form"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <fieldset>
        <legend id={legend} className="text-[15px] font-semibold">
          What is wrong with this job?
        </legend>
        <div role="radiogroup" aria-labelledby={legend} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {REPORT_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={reason === r}
              data-reason={r}
              onClick={() => setReason(r)}
              className={cn('rounded-[16px] border px-4 py-3 text-left text-sm font-semibold transition-colors', reason === r ? 'border-primary bg-accent text-accent-foreground ring-2 ring-primary/20' : 'bg-card hover:border-primary/40')}
            >
              {REPORT_LABEL[r]}
            </button>
          ))}
        </div>
      </fieldset>
      <label htmlFor={detailsId} className="mt-5 block text-sm font-semibold">
        Tell us more (optional)
      </label>
      <Textarea id={detailsId} rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} className="mt-2" />
      <p className="mt-1.5 text-xs text-muted-foreground">The school is never told who reported a job, or that anyone did.</p>
      {result?.kind === 'busy' ? (
        <p role="alert" className="mt-4 rounded-control bg-highlight px-4 py-3 text-sm font-semibold text-highlight-foreground" data-part="report-busy">
          You have sent a lot of reports in a short while. Please wait a while and try again.
        </p>
      ) : null}
      {result?.kind === 'gone' ? (
        <p role="alert" className="mt-4 rounded-control bg-highlight px-4 py-3 text-sm font-semibold text-highlight-foreground">
          This job is no longer on the board, so it cannot be reported here.
        </p>
      ) : null}
      {result?.kind === 'problem' ? (
        <p role="alert" className="mt-4 rounded-control bg-highlight px-4 py-3 text-sm font-semibold text-highlight-foreground">
          {result.text}
        </p>
      ) : null}
      {!online ? <p className="mt-4 text-sm font-semibold text-highlight-foreground">You are offline. Send it when you are back.</p> : null}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={sending}>
          Cancel
        </Button>
        <Button type="submit" variant="cta" disabled={!reason || sending || !online}>
          {sending ? <Spinner className="size-5" /> : null}
          Send report
        </Button>
      </div>
    </form>
  );
}
