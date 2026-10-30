'use client';

/**
 * Doubts in the player (S4-PUB-21): under the lesson, this lesson's doubts or
 * the whole course's - waiting, answered, mine; searched; sorted - as a feed
 * on the data-table kit, and "Ask a doubt" about this lesson or the course.
 * A doubt opens its thread in a dialog. The filters live in the address under
 * "d.", so they do not meet the player's own.
 */
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MessageCircleQuestion, MessagesSquare, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { postJson } from '../auth/client.ts';
import { DataList } from '../data/data-list.tsx';
import type { ListSpec } from '../data/list-state.ts';
import { SearchBox } from '../data/table-parts.tsx';
import { tableStrings } from '../data/table-strings.ts';
import type { ListControls } from '../data/use-list.ts';
import type { Locale } from '../i18n.ts';
import { cn } from '../lib/cn.ts';
import { monogram } from '../market.ts';
import { Button } from '../ui/button.tsx';
import { Checkbox } from '../ui/checkbox.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert } from '../ui/form.tsx';
import { Input, Textarea } from '../ui/input.tsx';
import { Spinner } from '../ui/motion.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { MAX_DOUBT_BODY, MAX_DOUBT_TITLE, type DoubtPage, type DoubtSummary, type DoubtThread } from './model.ts';
import { doubtStrings, type DoubtStrings } from './strings.ts';
import { ThreadDialog } from './thread.tsx';

export const DOUBTS_SPEC: ListSpec = {
  prefix: 'd.',
  pageSizes: [10],
  defaultPageSize: 10,
  defaultSort: { id: 'lastActivityAt', desc: true },
  sorts: {
    lastActivityAt: { asc: 'active', desc: 'active' },
    createdAt: { asc: 'oldest', desc: 'newest' },
    commentCount: { asc: 'most_comments', desc: 'most_comments' },
  },
  filters: ['lessonId', 'answered', 'mine'],
  single: ['lessonId', 'answered', 'mine'],
};

const SORTS = {
  active: { id: 'lastActivityAt', desc: true },
  newest: { id: 'createdAt', desc: true },
  most: { id: 'commentCount', desc: true },
} as const;
type SortKey = keyof typeof SORTS;

const chip = (on: boolean) =>
  cn(
    'inline-flex h-9 items-center gap-1.5 rounded-button border px-3.5 text-sm font-semibold transition-colors',
    on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card hover:border-primary/40 hover:bg-accent',
  );

function Head({ s, c, lesson, first, onAsk }: { s: DoubtStrings; c: ListControls; lesson: { id: string; title: string } | null; first: DoubtPage | undefined; onAsk: () => void }) {
  const picked = c.state.filters['lessonId']?.[0];
  const course = !picked || !lesson;
  // "This lesson" follows the learner to the next lesson.
  useEffect(() => {
    if (picked && lesson && picked !== lesson.id) c.setFilter('lessonId', [lesson.id]);
  }, [picked, lesson, c]);
  const answered = c.state.filters['answered']?.[0];
  const mine = c.state.filters['mine']?.[0] === 'true';
  const sortKey: SortKey = c.state.sort?.id === 'createdAt' ? 'newest' : c.state.sort?.id === 'commentCount' ? 'most' : 'active';
  const t = tableStrings;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {lesson ? (
          <div role="radiogroup" aria-label={s.title} className="inline-flex rounded-button border bg-muted/60 p-1">
            {(['course', 'lesson'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={(k === 'course') === course}
                onClick={() => c.setFilter('lessonId', k === 'course' || !lesson ? [] : [lesson.id])}
                data-scope={k}
                className={cn(
                  'rounded-[calc(var(--radius-button)-4px)] px-3.5 py-1.5 text-sm font-semibold transition-colors',
                  (k === 'course') === course ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {k === 'lesson' ? s.thisLesson : s.wholeCourse}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <Button variant="cta" onClick={onAsk} data-action="ask">
          <Plus aria-hidden="true" />
          {s.ask}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={c.typed} onChange={c.setTyped} placeholder={s.search} t={t} />
        <button type="button" className={chip(answered === 'false')} aria-pressed={answered === 'false'} onClick={() => c.setFilter('answered', answered === 'false' ? [] : ['false'])}>
          {s.waiting}
          {first ? <span className="tabular-nums opacity-70">{first.facets.unanswered}</span> : null}
        </button>
        <button type="button" className={chip(answered === 'true')} aria-pressed={answered === 'true'} onClick={() => c.setFilter('answered', answered === 'true' ? [] : ['true'])}>
          <CheckCircle2 className="size-4" aria-hidden="true" />
          {s.answered}
          {first ? <span className="tabular-nums opacity-70">{first.facets.answered}</span> : null}
        </button>
        <button type="button" className={chip(mine)} aria-pressed={mine} onClick={() => c.setFilter('mine', mine ? [] : ['true'])}>
          {s.mine}
        </button>
        <Select value={sortKey} onValueChange={(v) => c.setSort(SORTS[v as SortKey])}>
          <SelectTrigger aria-label={s.sortLabel} className="ml-auto h-9 min-w-[10rem]" data-part="doubt-sort">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="active">{s.sortActive}</SelectItem>
            <SelectItem value="newest">{s.sortNewest}</SelectItem>
            <SelectItem value="most">{s.sortMost}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

export function DoubtCard({ d, s, onOpen }: { d: DoubtSummary; s: DoubtStrings; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-doubt={d.id}
      className="group grid w-full gap-2 rounded-card border bg-card p-4 text-left shadow-soft transition-[border-color,box-shadow] hover:border-primary/30 hover:shadow-card sm:p-5"
    >
      <span className="flex items-start gap-3">
        <span className="grid size-9 flex-none place-items-center rounded-full bg-secondary text-xs font-extrabold text-secondary-foreground" aria-hidden="true">
          {monogram(d.authorName)}
        </span>
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="font-bold leading-snug group-hover:text-primary">{d.title}</span>
          <span className="line-clamp-2 text-sm text-muted-foreground">{d.body.replace(/\$+/g, '')}</span>
        </span>
        {d.answered ? (
          <span className="inline-flex flex-none items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs font-bold text-secondary-foreground">
            <CheckCircle2 className="size-3.5" aria-hidden="true" /> {s.answered}
          </span>
        ) : null}
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-12 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground/75">{d.mine ? s.you : d.authorName}</span>
        <span>{s.when(d.lastActivityAt)}</span>
        <span className="inline-flex items-center gap-1">
          <MessagesSquare className="size-3.5" aria-hidden="true" />
          {s.comments(d.commentCount)}
        </span>
        {d.lessonTitle ? <span className="rounded-full bg-muted px-2 py-0.5 font-semibold">{s.about(d.lessonTitle)}</span> : null}
        {d.status === 'hidden' ? <span className="rounded-full bg-destructive/10 px-2 py-0.5 font-bold text-destructive">{s.hiddenBadge}</span> : null}
      </span>
    </button>
  );
}

const newKey = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);

function AskDialog({
  s,
  purchaseId,
  lesson,
  onClose,
  onAsked,
}: {
  s: DoubtStrings;
  purchaseId: string;
  lesson: { id: string; title: string } | null;
  onClose: () => void;
  onAsked: (t: DoubtThread) => void;
}) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [onLesson, setOnLesson] = useState(Boolean(lesson));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newKey());
  const titleBad = title.trim().length < 3;
  const bodyBad = !body.trim();

  const post = async () => {
    setTried(true);
    if (titleBad || bodyBad) return;
    setBusy(true);
    setError(null);
    const out = await postJson<{ thread: DoubtThread }>(`/api/learning/purchases/${purchaseId}/doubts`, {
      title,
      body,
      ...(onLesson && lesson ? { lessonId: lesson.id } : {}),
      idempotencyKey: key.current,
    });
    setBusy(false);
    if (!out.ok) return setError(out.error === 'offline' ? s.offline : s.failed);
    onAsked(out.data.thread);
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={s.askTitle}
      description={s.askBody}
      closeLabel={s.close}
      className="sm:max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {s.cancel}
          </Button>
          <Button variant="cta" onClick={() => void post()} disabled={busy} data-action="post-doubt">
            {busy ? <Spinner className="[&_svg]:size-4" /> : <MessageCircleQuestion aria-hidden="true" />}
            {s.post}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 py-1">
        <label className="grid gap-1.5">
          <span className="text-sm font-bold">{s.fieldTitle}</span>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={MAX_DOUBT_TITLE} placeholder={s.fieldTitlePlaceholder} aria-invalid={(tried && titleBad) || undefined} data-field="doubt-title" />
          {tried && titleBad ? <span className="text-xs font-semibold text-destructive">{s.titleShort}</span> : null}
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-bold">{s.fieldBody}</span>
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={6} maxLength={MAX_DOUBT_BODY} placeholder={s.fieldBodyPlaceholder} aria-invalid={(tried && bodyBad) || undefined} className="resize-y" data-field="doubt-body" />
          <span className="flex justify-between text-xs text-muted-foreground">
            <span className={cn(tried && bodyBad && 'font-semibold text-destructive')}>{tried && bodyBad ? s.bodyRequired : ''}</span>
            <span className="tabular-nums">
              {body.length}/{MAX_DOUBT_BODY}
            </span>
          </span>
        </label>
        {lesson ? (
          <label className="flex items-center gap-2.5 rounded-[14px] bg-muted/60 px-3.5 py-3 text-sm font-semibold">
            <Checkbox checked={onLesson} onCheckedChange={(v) => setOnLesson(v === true)} />
            {s.aboutLesson(lesson.title)}
          </label>
        ) : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
      </div>
    </Dialog>
  );
}

export function PlayerDoubts({ purchaseId, lesson, locale }: { purchaseId: string; lesson: { id: string; title: string } | null; locale: Locale }) {
  const s = doubtStrings(locale);
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const url = `/api/learning/purchases/${purchaseId}/doubts`;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['feed', 'player-doubts'] });

  return (
    <section className="mt-10 max-w-3xl border-t pt-8" aria-labelledby="doubts-h" data-part="doubts">
      <h2 id="doubts-h" className="flex items-center gap-2 text-xl font-extrabold tracking-tight">
        <MessageCircleQuestion className="size-5 text-primary" aria-hidden="true" />
        {s.title}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{s.body}</p>
      <div className="mt-5">
        <DataList<DoubtSummary, DoubtPage>
          id="player-doubts"
          url={url}
          spec={DOUBTS_SPEC}
          label={s.title}
          itemKey={(d) => d.id}
          item={(d) => <DoubtCard d={d} s={s} onOpen={() => setOpen(d.id)} />}
          head={(c, first) => <Head s={s} c={c} lesson={lesson} first={first} onAsk={() => setAsking(true)} />}
          empty={{
            title: s.emptyTitle,
            body: lesson ? s.emptyLesson : s.emptyCourse,
            action: (
              <Button variant="cta" size="sm" onClick={() => setAsking(true)}>
                <Plus aria-hidden="true" />
                {s.ask}
              </Button>
            ),
          }}
          t={{ more: s.more, shownOf: s.shownOf, filteredTitle: s.filteredTitle, filteredBody: s.filteredBody, reset: s.showAll }}
        />
      </div>
      {asking ? (
        <AskDialog
          s={s}
          purchaseId={purchaseId}
          lesson={lesson}
          onClose={() => setAsking(false)}
          onAsked={(t) => {
            setAsking(false);
            refresh();
            setOpen(t.id);
          }}
        />
      ) : null}
      {open ? <ThreadDialog endpoint={`${url}/${open}`} s={s} canReport onClose={() => setOpen(null)} onChanged={refresh} /> : null}
    </section>
  );
}
