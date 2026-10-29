'use client';

/**
 * "Rate this course" in the player (S4-PUB-20): a button in the top bar that
 * shows the learner's own stars once they have rated, and a dialog to rate,
 * change the words, or take the review down. Read and written through this
 * site's routes on the learner's purchase; the API keeps one per purchase.
 *
 * A refunded purchase cannot be rated, so the button is not drawn for one
 * that has no review; one that has keeps it, to read what was said.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareQuote, Star, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { postJson } from '../auth/client.ts';
import { fetchPage } from '../data/use-list.ts';
import type { Locale } from '../i18n.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert } from '../ui/form.tsx';
import { Textarea } from '../ui/input.tsx';
import { Spinner } from '../ui/motion.tsx';
import { MAX_REVIEW_CHARS, type MyReview, type OwnReview } from './model.ts';
import { StarPicker } from './stars.tsx';
import { reviewStrings } from './strings.ts';

export function RateCourse({ purchaseId, locale }: { purchaseId: string; locale: Locale }) {
  const s = reviewStrings(locale);
  const key = ['my-review', purchaseId];
  const qc = useQueryClient();
  const mine = useQuery<MyReview>({
    queryKey: key,
    queryFn: ({ signal }) => fetchPage<MyReview>(`/api/learning/purchases/${purchaseId}/review`, new URLSearchParams(), signal),
    staleTime: 60_000,
    retry: 1,
  });
  const [open, setOpen] = useState(false);
  const review = mine.data?.review ?? null;
  if (!mine.data || (!mine.data.mayReview && !review)) return null;

  return (
    <>
      <Button
        variant={review ? 'outline' : 'cta'}
        size="sm"
        onClick={() => setOpen(true)}
        data-action="rate"
        className={cn(review && 'gap-1.5')}
      >
        {review ? (
          <>
            <span className="font-extrabold tabular-nums">{review.stars}</span>
            <Star className="text-cta" fill="currentColor" strokeWidth={0} aria-hidden="true" />
            <span className="max-sm:sr-only">{s.yourRating}</span>
          </>
        ) : (
          <>
            <Star fill="currentColor" strokeWidth={0} aria-hidden="true" />
            <span className="max-sm:sr-only">{s.rate}</span>
          </>
        )}
      </Button>
      {open ? (
        <RateDialog
          s={s}
          purchaseId={purchaseId}
          mine={mine.data}
          onClose={() => setOpen(false)}
          onSaved={(r) => qc.setQueryData<MyReview>(key, (m) => (m ? { ...m, review: r } : m))}
        />
      ) : null}
    </>
  );
}

function RateDialog({
  s,
  purchaseId,
  mine,
  onClose,
  onSaved,
}: {
  s: ReturnType<typeof reviewStrings>;
  purchaseId: string;
  mine: MyReview;
  onClose: () => void;
  onSaved: (r: OwnReview | null) => void;
}) {
  const had = mine.review;
  const [stars, setStars] = useState(had?.stars ?? 0);
  const [words, setWords] = useState(had?.body ?? '');
  const [tried, setTried] = useState(false);
  const [state, setState] = useState<'idle' | 'saving' | 'removing' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);
  const busy = state === 'saving' || state === 'removing';

  useEffect(() => {
    if (state !== 'saved') return;
    const t = setTimeout(onClose, 1400);
    return () => clearTimeout(t);
  }, [state, onClose]);

  const failure = (e: string) => (e === 'offline' ? s.offline : e === 'refunded' ? s.refunded : s.failed);

  const save = async () => {
    setTried(true);
    if (!stars || words.length > MAX_REVIEW_CHARS) return;
    setState('saving');
    setError(null);
    const out = await postJson<{ review: OwnReview }>(`/api/learning/purchases/${purchaseId}/review`, { stars, body: words.trim() || null });
    if (!out.ok) {
      setState('idle');
      setError(failure(out.error));
      return;
    }
    onSaved(out.data.review);
    setState('saved');
  };

  const remove = async () => {
    setState('removing');
    setError(null);
    const out = await postJson(`/api/learning/purchases/${purchaseId}/review/remove`, {});
    if (!out.ok) {
      setState('idle');
      setError(failure(out.error));
      return;
    }
    onSaved(null);
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={had ? s.editRating : s.rateTitle}
      description={s.rateBody}
      closeLabel={s.close}
      className="sm:max-w-lg"
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          {had ? (
            <Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => void remove()} disabled={busy} data-action="remove-review">
              {state === 'removing' ? <Spinner className="[&_svg]:size-4" /> : <Trash2 aria-hidden="true" />}
              {s.remove}
            </Button>
          ) : null}
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {s.cancel}
          </Button>
          <Button variant="cta" onClick={() => void save()} disabled={busy || state === 'saved' || !mine.mayReview} data-action="save-review">
            {state === 'saving' ? <Spinner className="[&_svg]:size-4" /> : null}
            {had ? s.update : s.save}
          </Button>
        </div>
      }
    >
      <div className="grid gap-5">
        <p className="text-center text-sm font-semibold text-muted-foreground">{mine.courseTitle}</p>
        <StarPicker value={stars} onChange={setStars} label={s.yourRating} names={s.starNames} disabled={busy || !mine.mayReview} />
        {tried && !stars ? <p className="-mt-3 text-center text-sm font-semibold text-destructive">{s.pickStars}</p> : null}
        <label className="grid gap-1.5">
          <span className="flex items-center gap-1.5 text-sm font-bold">
            <MessageSquareQuote className="size-4 text-primary" aria-hidden="true" />
            {s.wordsLabel}
          </span>
          <Textarea
            value={words}
            onChange={(e) => setWords(e.target.value)}
            rows={4}
            maxLength={MAX_REVIEW_CHARS}
            placeholder={s.wordsPlaceholder}
            disabled={busy || !mine.mayReview}
            className="resize-y"
            data-field="review-words"
          />
          <span className="text-right text-xs tabular-nums text-muted-foreground">
            {words.length}/{MAX_REVIEW_CHARS}
          </span>
        </label>
        {had?.status === 'hidden' ? <Alert tone="offline">{s.hiddenNote}</Alert> : null}
        {!mine.mayReview ? <Alert tone="info">{s.refunded}</Alert> : null}
        {had?.reply ? (
          <div className="grid gap-1 border-l-[3px] border-primary/40 bg-muted/50 py-2.5 pl-4 pr-3">
            <p className="text-sm font-bold">{s.replyNote}</p>
            <p className="whitespace-pre-line text-sm text-foreground/85">{had.reply.body}</p>
          </div>
        ) : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {state === 'saved' ? <Alert tone="success">{s.saved}</Alert> : null}
      </div>
    </Dialog>
  );
}
