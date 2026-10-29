'use client';

/**
 * The studio's Reviews page (S4-PUB-20): every review of the creator's
 * courses in one table - search, stars, waiting for a reply, dates; sorted by
 * rating or date; paged by the server - and a reply, posted in public under
 * the review on the course page. Built on the data-table kit (S4-PUB-19).
 *
 * The three tiles above read the counts the API sends with the page, so they
 * follow the filters: narrowed to one course by search, they are that
 * course's average and its waiting replies.
 */
import { useQueryClient } from '@tanstack/react-query';
import { EyeOff, MessageSquareReply, MessagesSquare, PenLine, Send, Star } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { postJson } from '../auth/client.ts';
import { DataTable, type Column } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
import { cn } from '../lib/cn.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert } from '../ui/form.tsx';
import { Textarea } from '../ui/input.tsx';
import { Spinner } from '../ui/motion.tsx';
import { averageOf, MAX_REVIEW_CHARS, type CreatorReview, type CreatorReviewPage } from './model.ts';
import { Stars } from './stars.tsx';
import { studioReviewStrings } from './studio-strings.ts';

const t = studioReviewStrings;

export const REVIEWS_SPEC: ListSpec = {
  pageSizes: [10, 20, 50, 100],
  defaultPageSize: 20,
  defaultSort: { id: 'createdAt', desc: true },
  sorts: { createdAt: { asc: 'oldest', desc: 'newest' }, stars: { asc: 'lowest', desc: 'highest' } },
  filters: ['stars', 'replied', 'from', 'to'],
  single: ['replied', 'from', 'to'],
};

const day = (iso: string, short = false): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  // In the table, this year's dates drop the year: "29 Oct".
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(short && sameYear ? {} : { year: 'numeric' }), timeZone: 'Asia/Kolkata' });
};

function ReplyState({ r }: { r: CreatorReview }) {
  if (r.status === 'hidden')
    return (
      <Badge variant="outline" className="gap-1 border-destructive/30 px-2 py-0.5 text-[12px] font-bold text-destructive">
        <EyeOff className="size-3" aria-hidden="true" /> {t.hidden}
      </Badge>
    );
  return r.reply ? (
    <Badge className="bg-secondary px-2 py-0.5 text-[12px] font-bold text-secondary-foreground">{t.replied}</Badge>
  ) : (
    <Badge variant="outline" className="border-cta/50 bg-cta/10 px-2 py-0.5 text-[12px] font-bold text-foreground">
      {t.waiting}
    </Badge>
  );
}

export function ReviewsApp() {
  const [open, setOpen] = useState<CreatorReview | null>(null);

  const columns: Column<CreatorReview>[] = [
    {
      id: 'course',
      header: t.course,
      accessorFn: (r) => r.courseTitle,
      enableHiding: false,
      className: 'min-w-[150px] max-w-[210px]',
      cell: (c) => <span className="line-clamp-2 text-sm font-semibold leading-snug">{c.row.original.courseTitle}</span>,
    },
    {
      id: 'stars',
      header: t.rating,
      accessorFn: (r) => r.stars,
      className: 'w-[112px]',
      cell: (c) => <Stars value={c.row.original.stars} label={t.starsLabel(c.row.original.stars)} />,
    },
    {
      id: 'body',
      header: t.review,
      accessorFn: (r) => r.body,
      className: 'min-w-[220px]',
      cell: (c) => {
        const r = c.row.original;
        return (
          <span className="grid gap-1">
            <span className={cn('line-clamp-2 max-w-[440px] text-[15px]', r.body ? 'text-foreground/85' : 'italic text-muted-foreground')}>{r.body ?? t.noWords}</span>
            <span className="text-xs text-muted-foreground">
              {r.reviewerName}
              {r.editedAt ? ` · ${t.edited}` : ''}
            </span>
          </span>
        );
      },
    },
    { id: 'learner', header: t.learner, accessorFn: (r) => r.reviewerName, hiddenByDefault: true, cell: (c) => c.row.original.reviewerName },
    { id: 'reply', header: t.reply, accessorFn: (r) => Boolean(r.reply), cell: (c) => <ReplyState r={c.row.original} /> },
    {
      id: 'createdAt',
      header: t.written,
      accessorFn: (r) => r.createdAt,
      className: 'whitespace-nowrap',
      cell: (c) => <span className="tabular-nums text-muted-foreground">{day(c.row.original.createdAt, true)}</span>,
    },
    {
      id: 'actions',
      header: '',
      enableHiding: false,
      className: 'w-[1%] text-right',
      cell: (c) => {
        const r = c.row.original;
        return (
          <Button
            size="sm"
            variant={r.reply ? 'ghost' : 'outline'}
            onClick={(e) => {
              e.stopPropagation();
              setOpen(r);
            }}
            aria-label={r.reply ? t.editReply : t.replyAction}
            title={r.reply ? t.editReply : t.replyAction}
            data-action="reply"
            className="px-2.5 2xl:px-4"
          >
            {r.reply ? <PenLine aria-hidden="true" /> : <MessageSquareReply aria-hidden="true" />}
            <span className="hidden 2xl:inline">{r.reply ? t.editReply : t.replyAction}</span>
          </Button>
        );
      },
    },
  ];

  return (
    <div data-view="reviews">
      <header className="mb-6 sm:mb-8">
        <h1 className="text-balance text-[28px] font-extrabold leading-tight tracking-tight sm:text-[34px]">{t.title}</h1>
        <p className="mt-2 max-w-2xl text-pretty text-muted-foreground sm:text-[17px]">{t.body}</p>
      </header>
      <DataTable<CreatorReview, CreatorReviewPage>
        id="studio-reviews"
        url="/api/studio/reviews"
        label={t.title}
        spec={REVIEWS_SPEC}
        columns={columns}
        rowId={(r) => r.id}
        onRow={setOpen}
        searchPlaceholder={t.search}
        dates
        facets={[
          {
            name: 'stars',
            title: t.rating,
            options: [5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: t.starsOption(n), icon: <Star fill="currentColor" strokeWidth={0} className="text-cta" /> })),
            counts: (p) => Object.fromEntries(p.facets.stars.map((n, i) => [String(i + 1), n])),
          },
          {
            name: 'replied',
            title: t.reply,
            options: [
              { value: 'false', label: t.waiting },
              { value: 'true', label: t.replied },
            ],
            counts: (p) => ({ false: p.facets.unreplied, true: p.facets.replied }),
          },
        ]}
        above={(p) => <Tiles page={p} />}
        empty={{ title: t.emptyTitle, body: t.emptyBody }}
        signInHref="/sign-in?as=teacher&next=%2Fstudio%2Freviews"
        card={(r) => (
          <div className="grid gap-2">
            <div className="flex items-start justify-between gap-3">
              <p className="font-semibold leading-snug">{r.courseTitle}</p>
              <ReplyState r={r} />
            </div>
            <Stars value={r.stars} label={t.starsLabel(r.stars)} />
            <p className={cn('line-clamp-3 text-sm', r.body ? 'text-foreground/85' : 'italic text-muted-foreground')}>{r.body ?? t.noWords}</p>
            <p className="text-xs text-muted-foreground">
              {r.reviewerName} · {day(r.createdAt)}
            </p>
          </div>
        )}
      />
      {open ? <ReplyDialog review={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function Tile({ icon, label, value, hint, tone }: { icon: ReactNode; label: string; value: ReactNode; hint: string; tone: string }) {
  return (
    <div className="flex items-center gap-4 rounded-card border bg-card p-5 shadow-soft">
      <span className={cn('grid size-12 flex-none place-items-center rounded-[16px] [&_svg]:size-6', tone)} aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-muted-foreground">{label}</p>
        <p className="text-2xl font-extrabold tabular-nums tracking-tight">{value}</p>
        <p className="truncate text-xs text-muted-foreground">{hint}</p>
      </div>
    </div>
  );
}

function Tiles({ page }: { page: CreatorReviewPage | undefined }) {
  const stars = page?.facets.stars ?? [0, 0, 0, 0, 0];
  const count = stars.reduce((a, b) => a + b, 0);
  const avg = averageOf(stars);
  return (
    <div className="grid gap-4 sm:grid-cols-3" data-part="tiles">
      <Tile
        icon={<Star fill="currentColor" strokeWidth={0} />}
        tone="bg-cta/20 text-[color-mix(in_srgb,var(--cta)_70%,black)]"
        label={t.average}
        value={
          <span className="flex items-center gap-2">
            {avg === null ? '–' : avg.toFixed(1)}
            {avg !== null ? <Stars value={avg} size="xs" /> : null}
          </span>
        }
        hint={t.averageHint}
      />
      <Tile icon={<MessagesSquare />} tone="bg-secondary text-secondary-foreground" label={t.total} value={page ? count.toLocaleString('en-IN') : '–'} hint={t.totalHint} />
      <Tile
        icon={<MessageSquareReply />}
        tone="bg-accent text-primary"
        label={t.waitingTile}
        value={page ? page.facets.unreplied.toLocaleString('en-IN') : '–'}
        hint={t.waitingHint}
      />
    </div>
  );
}

function ReplyDialog({ review: r, onClose }: { review: CreatorReview; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState(r.reply?.body ?? '');
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'sending' } | { kind: 'failed'; message: string }>({ kind: 'idle' });
  const [tried, setTried] = useState(false);
  const empty = !text.trim();

  const send = async () => {
    setTried(true);
    if (empty || text.length > MAX_REVIEW_CHARS) return;
    setState({ kind: 'sending' });
    const out = await postJson<{ review: CreatorReview }>(`/api/studio/reviews/${r.id}/reply`, { body: text });
    if (!out.ok) {
      setState({ kind: 'failed', message: out.error === 'offline' ? t.offline : t.failed });
      return;
    }
    await qc.invalidateQueries({ queryKey: ['list', 'studio-reviews'] });
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={r.reply ? t.editReplyTitle : t.replyTitle}
      description={t.replyPublic}
      closeLabel={t.close}
      className="sm:max-w-xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button onClick={() => void send()} disabled={state.kind === 'sending'} data-action="send-reply">
            {state.kind === 'sending' ? <Spinner className="[&_svg]:size-4" /> : <Send aria-hidden="true" />}
            {r.reply ? t.saveReply : t.postReply}
          </Button>
        </div>
      }
    >
      <div className="grid gap-4">
        <figure className="grid gap-2 rounded-[18px] bg-muted/60 p-4">
          <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-semibold">{r.courseTitle}</span>
            <Stars value={r.stars} label={t.starsLabel(r.stars)} />
          </figcaption>
          <blockquote className={cn('text-[15px]', r.body ? 'text-foreground/90' : 'italic text-muted-foreground')}>{r.body ?? t.noWords}</blockquote>
          <p className="text-xs text-muted-foreground">
            {r.reviewerName} · {day(r.createdAt)}
            {r.status === 'hidden' ? <span className="font-semibold text-destructive"> · {t.hiddenNote}</span> : null}
          </p>
        </figure>
        <label className="grid gap-1.5">
          <span className="text-sm font-bold">{t.yourReply}</span>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            maxLength={MAX_REVIEW_CHARS}
            placeholder={t.replyPlaceholder}
            className={cn('resize-y', tried && empty && 'border-destructive')}
            data-field="reply"
          />
          <span className="flex justify-between text-xs text-muted-foreground">
            <span className={cn(tried && empty && 'font-semibold text-destructive')}>{tried && empty ? t.replyRequired : t.replyHint}</span>
            <span className="tabular-nums">
              {text.length}/{MAX_REVIEW_CHARS}
            </span>
          </span>
        </label>
        {state.kind === 'failed' ? (
          <Alert tone="error">{state.message}</Alert>
        ) : null}
      </div>
    </Dialog>
  );
}
