import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { CircleCheck, Eye, Hourglass, Lock, MessageSquareText, Pencil, Plus, RotateCcw, Send, Trash2, UserCheck } from 'lucide-react';
import { Badge, Button, Card, DataTable, DatePicker, DialogDescription, DialogHeader, DialogTitle, Field, FilterPills, Input, SearchBox, Skeleton, Textarea, usePaged, withinDays, type Column } from '../ui/index.js';
import { FormDialog, FormFrame, NativeSelect } from './FormDialog.js';
import { cn } from '../lib/cn.js';
import { useArriving } from '../lib/arriving.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { refusedPicture, statusLabel, when } from '../support/SchoolSupportScreen.js';
import { dropClass, ImageComposerView, MessageImages, useImageComposer } from '../support/attachments.js';
import { SupportError } from './support.source.js';
import type { PlatformSupportSource, PlatformTicket, QueuedTicket, SavedReply, SupportQueue, TicketStatus } from './support.source.js';

/**
 * The platform's support desk, /platform/support (S4-PLT-02): every school's
 * tickets, open work first. Assign, reply, close - each audited in the
 * school's own trail by the API. Gated by `platform_support`: R reads, W
 * assigns and replies, A closes; a 403 is drawn as no-permission, and a
 * ticket closed in the meantime reloads rather than retrying.
 */
export interface SupportDeskScreenProps {
  source: PlatformSupportSource;
}

const TONE: Record<TicketStatus, 'pending' | 'selected' | 'highRisk' | 'skipped'> = {
  open: 'pending',
  in_progress: 'selected',
  waiting_on_school: 'highRisk',
  closed: 'skipped',
};

type Filter = 'all' | TicketStatus;
const FILTERS: Filter[] = ['all', 'open', 'in_progress', 'waiting_on_school', 'closed'];

export function visibleTickets(items: readonly QueuedTicket[], filter: Filter): QueuedTicket[] {
  return filter === 'all' ? [...items] : items.filter((i) => i.status === filter);
}

type PriorityFilter = 'any' | 'urgent' | 'normal' | 'low';
type AssigneeFilter = 'any' | 'mine' | 'none';
const PRIORITY_PILL: Record<'urgent' | 'normal' | 'low', string> = {
  urgent: 'bg-[#FFE4E6] text-[#BE123C]',
  normal: 'bg-[#E0EAFF] text-[#1D4ED8]',
  low: 'bg-muted text-muted-foreground',
};

/**
 * The tickets the desk's filters leave (S4-WEB-48): status, priority, whose,
 * a search over school, number and subject, and the day raised (India),
 * inclusive.
 */
export function deskTickets(
  items: readonly QueuedTicket[],
  f: { filter: Filter; priority: PriorityFilter; assignee: AssigneeFilter; search: string; from: string; to: string; me: string; lateOnly?: ReadonlySet<string> | null },
): QueuedTicket[] {
  const q = f.search.trim().toLowerCase().replace(/^#/, '');
  return visibleTickets(items, f.filter).filter(
    (i) =>
      (f.priority === 'any' || i.priority === f.priority) &&
      (f.assignee === 'any' || (f.assignee === 'mine' ? i.assignedToId === f.me : !i.assignedToId)) &&
      (!q || i.schoolName.toLowerCase().includes(q) || i.subject.toLowerCase().includes(q) || String(i.number) === q) &&
      withinDays(i.createdAt, f.from, f.to) &&
      (!f.lateOnly || f.lateOnly.has(i.id)),
  );
}

/** "2 h 20 m" for minutes past a target. */
const over = (minutes: number) => (minutes < 60 ? `${minutes} m` : minutes < 1440 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 1440)} d`);

export function SupportDeskScreen({ source }: SupportDeskScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [queue, setQueue] = useState<SupportQueue | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [priority, setPriority] = useState<PriorityFilter>('any');
  const [assignee, setAssignee] = useState<AssigneeFilter>('any');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const locale = useLanguage()?.locale ?? 'en';
  const [late, setLate] = useState<Map<string, { breach: 'no_reply' | 'not_resolved'; minutesOver: number }>>(new Map());
  const [lateOnly, setLateOnly] = useState(false);
  const [showReplies, setShowReplies] = useState(false);
  const [chosen, setChosen] = useState<QueuedTicket | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    source.late?.().then(
      (rows) => mine === token.current && setLate(new Map(rows.map((b) => [b.ticketId, b]))),
      () => undefined,
    );
    setFailure(null);
    setQueue(null);
    source
      .queue()
      .then((q) => {
        if (mine === token.current) setQueue(q);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof SupportError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  // `/platform/support?ticket=<id>` - from a notice in the bell - opens that ticket once the queue is in (S4-WEB-70).
  const arriving = useArriving('ticket');
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!arriving || !queue || opened.current === arriving) return;
    const found = queue.items.find((item) => item.id === arriving);
    if (found) {
      opened.current = arriving;
      setChosen(found);
    }
  }, [arriving, queue]);

  const status = supportDeskStatus({ t, queue, failure, roles: user.roles, onRetry: load });
  const filterName = (f: Filter): string => (f === 'all' ? t.supportDesk.filterAll : statusLabel(t, f));
  const matching = useMemo(
    () =>
      queue
        ? deskTickets(queue.items, { filter, priority, assignee, search, from, to, me: user.id, lateOnly: lateOnly ? new Set(late.keys()) : null })
        : [],
    [queue, filter, priority, assignee, search, from, to, user.id, lateOnly, late],
  );
  const { shown, pager, reset } = usePaged(matching);
  // A new filter starts from the first page.
  useEffect(() => reset(), [filter, priority, assignee, search, from, to, lateOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const columns = useMemo<Column<QueuedTicket>[]>(
    () => [
      { id: 'school', header: t.supportDesk.colSchool, cell: ({ row }) => <span className="font-semibold text-foreground">{row.original.schoolName}</span> },
      { id: 'number', header: t.supportDesk.colNumber, cell: ({ row }) => <span className="tabular-nums">#{row.original.number}</span> },
      { id: 'subject', header: t.supportDesk.colSubject, cell: ({ row }) => row.original.subject },
      {
        id: 'priority',
        header: t.supportDesk.colPriority,
        cell: ({ row }) => (
          <span className={cn('rounded-full px-2 py-0.5 text-meta font-semibold', PRIORITY_PILL[row.original.priority])} data-part="priority">
            {t.supportDesk.priorities[row.original.priority]}
          </span>
        ),
      },
      {
        id: 'status',
        header: t.supportDesk.colStatus,
        cell: ({ row }) => {
          const l = late.get(row.original.id);
          return (
            <span className="flex flex-col items-start gap-1">
              <Badge tone={TONE[row.original.status]}>{statusLabel(t, row.original.status)}</Badge>
              {l ? (
                <span className="whitespace-nowrap rounded-full bg-[#BE123C] px-2 py-0.5 text-meta font-bold text-white" data-part="late" title={l.breach === 'no_reply' ? t.supportDesk.lateNoReply(over(l.minutesOver)) : t.supportDesk.lateUnresolved(over(l.minutesOver))}>
                  {t.supportDesk.late} · {over(l.minutesOver)}
                </span>
              ) : null}
            </span>
          );
        },
      },
      { id: 'assigned', header: t.supportDesk.colAssigned, cell: ({ row }) => row.original.assignedTo ?? t.supportDesk.unassigned },
      { id: 'raised', header: t.supportDesk.colRaised, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{when(row.original.createdAt)}</span> },
      { id: 'updated', header: t.supportDesk.colUpdated, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{when(row.original.lastActivityAt)}</span> },
      {
        id: 'view',
        header: () => <span className="sr-only">{t.supportDesk.open}</span>,
        cell: ({ row }) => (
          <Button
            size="sm"
            variant="secondary"
            data-part="open"
            onClick={() => setChosen(row.original)}
          >
            <Eye aria-hidden="true" className="size-4" />
            {t.supportDesk.open}
          </Button>
        ),
      },
    ],
    [t, late],
  );

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="support-desk">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.supportDesk.title}</h1>
        <p className="cos-type-body m-0 text-muted-foreground">{t.supportDesk.lead}</p>
        {queue ? (
          <p className="m-0 text-meta tabular-nums text-muted-foreground" data-part="counts">
            {t.supportDesk.counts(queue.counts.open, queue.counts.inProgress, queue.counts.waitingOnSchool)}
          </p>
        ) : null}
      </header>

      {source.replies ? (
        <span className="flex justify-end">
          <Button size="sm" variant="secondary" aria-pressed={showReplies} data-part="toggle-replies" onClick={() => setShowReplies(!showReplies)}>
            <MessageSquareText aria-hidden="true" className="size-4" />
            {t.supportDesk.manageReplies}
          </Button>
        </span>
      ) : null}
      <FormDialog open={showReplies} onClose={() => setShowReplies(false)} name="saved-replies" width={760}>
        <RepliesManager source={source} t={t} />
      </FormDialog>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="desk-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-2" aria-hidden="true" data-skeleton="support-desk">
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton style={{ width: '30%', height: 18 }} />
              <Skeleton style={{ width: '100%', height: 140 }} />
            </Card>
          </div>
        }
      >
        {queue ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--cos-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-3" data-part="desk-toolbar">
              <div className="flex flex-wrap items-center gap-2">
                <SearchBox value={search} onChange={setSearch} label={t.supportDesk.listSearch} />
                <span className="flex items-center gap-2" data-part="day-range">
                  <DatePicker className="w-40" label={t.supportDesk.raisedFrom} placeholder={t.supportDesk.raisedFrom} locale={locale} value={from} onChange={(d) => { setFrom(d); if (to && d > to) setTo(''); }} />
                  <DatePicker className="w-40" label={t.supportDesk.raisedTo} placeholder={t.supportDesk.raisedTo} locale={locale} value={to} {...(from ? { min: from } : {})} onChange={setTo} />
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <FilterPills label={t.supportDesk.colStatus} value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ key: f, label: filterName(f) }))} />
                <FilterPills
                  label={t.supportDesk.colPriority}
                  attr="data-priority-filter"
                  value={priority}
                  onChange={setPriority}
                  options={(['any', 'urgent', 'normal', 'low'] as const).map((p) => ({ key: p, label: p === 'any' ? t.supportDesk.priorityAll : t.supportDesk.priorities[p] }))}
                />
                <button
                  type="button"
                  aria-pressed={lateOnly}
                  data-part="late-only"
                  className={cn('rounded-full border px-3 py-1 text-meta font-semibold', lateOnly ? 'border-[#BE123C] bg-[#BE123C] text-white' : 'border-border bg-card text-[#BE123C]')}
                  onClick={() => setLateOnly(!lateOnly)}
                >
                  {t.supportDesk.lateOnly} {late.size ? `· ${late.size}` : ''}
                </button>
                <FilterPills
                  label={t.supportDesk.colAssigned}
                  attr="data-assignee-filter"
                  value={assignee}
                  onChange={setAssignee}
                  options={(['any', 'mine', 'none'] as const).map((a) => ({
                    key: a,
                    label: a === 'any' ? t.supportDesk.assigneeAny : a === 'mine' ? t.supportDesk.assigneeMine : t.supportDesk.assigneeNone,
                  }))}
                />
              </div>
            </div>
            {matching.length === 0 ? (
              <p className="m-0 rounded-[20px] border border-dashed border-border p-6 text-center text-muted-foreground" data-part="no-match">
                {t.supportDesk.listNoMatch}
              </p>
            ) : (
              <DataTable label={t.supportDesk.title} columns={columns} data={shown} pager={pager} rowData={(r) => ({ 'data-ticket': r.id, 'data-status': r.status })} />
            )}

            {/* A ticket opens over the desk, never under the list (S4-PLT-65). */}
            <FormDialog open={chosen !== null} onClose={() => setChosen(null)} name="ticket" width={920}>
              {chosen ? (
                <Detail
                  key={chosen.id}
                  summary={chosen}
                  t={t}
                  source={source}
                  onDone={(said, reload) => {
                    setMessage(said);
                    if (reload) {
                      setChosen(null);
                      load();
                    }
                  }}
                  onChanged={(next) =>
                    setQueue((q) =>
                      q
                        ? {
                            ...q,
                            items: q.items.map((i) =>
                              i.id === next.id
                                ? { ...i, status: next.status, assignedTo: next.assignedTo, lastActivityAt: next.lastActivityAt }
                                : i,
                            ),
                          }
                        : q,
                    )
                  }
                />
              ) : null}
            </FormDialog>
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function Detail({
  summary,
  t,
  source,
  onDone,
  onChanged,
}: {
  summary: QueuedTicket;
  t: Strings;
  source: PlatformSupportSource;
  onDone: (message: string, reload: boolean) => void;
  onChanged: (ticket: PlatformTicket) => void;
}) {
  const [ticket, setTicket] = useState<PlatformTicket | null | 'failed'>(null);
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [reopenWhy, setReopenWhy] = useState('');
  const [replies, setReplies] = useState<SavedReply[] | null>(null);
  const images = useImageComposer();
  const loadImage = useCallback(
    (attachmentId: string) => source.attachment!(summary.schoolId, summary.id, attachmentId),
    [source, summary.schoolId, summary.id],
  );
  const [operators, setOperators] = useState<{ id: string; name: string }[] | null>(null);
  useEffect(() => {
    source.replies?.().then(setReplies, () => setReplies([]));
    source.operators?.().then(setOperators, () => setOperators([]));
  }, [source]);

  useEffect(() => {
    let live = true;
    setTicket(null);
    source
      .get(summary.schoolId, summary.id)
      .then((value) => live && setTicket(value))
      .catch(() => live && setTicket('failed'));
    return () => {
      live = false;
    };
  }, [summary.id, summary.schoolId, source]);

  if (ticket === null || ticket === 'failed') {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-part="thread-pending">
        <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
          <DialogTitle className="text-[20px] font-extrabold tracking-tight">
            {summary.schoolName} · #{summary.number}: {summary.subject}
          </DialogTitle>
          <DialogDescription>{t.supportDesk.lead}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 p-6">
          {ticket === null ? (
            <Skeleton style={{ width: '100%', height: 120 }} />
          ) : (
            <p className="m-0 text-body text-destructive" role="alert" data-part="thread-failed">
              {t.supportDesk.threadFailed}
            </p>
          )}
        </div>
      </div>
    );
  }

  const act = async (run: () => Promise<PlatformTicket>, said: string) => {
    if (isOffline()) {
      setRefused(t.supportDesk.offline);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const next = await run();
      setTicket(next);
      onChanged(next);
      onDone(said, false);
    } catch (error) {
      if (error instanceof SupportError && error.status === 409) onDone(t.supportDesk.closedConflict, true);
      else setRefused(refusedPicture(error) ? t.supportImages.refused : t.supportDesk.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  const closed = ticket.status === 'closed';
  const sd = t.supportDesk;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-part="thread" data-ticket={ticket.id}>
      <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
        <DialogTitle className="text-[20px] font-extrabold tracking-tight">
          {ticket.schoolName} · #{ticket.number}: {ticket.subject}
        </DialogTitle>
        <DialogDescription asChild>
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={TONE[ticket.status]}>{statusLabel(t, ticket.status)}</Badge>
            {ticket.assignedTo ? <span className="text-meta text-muted-foreground">{sd.assignedTo(ticket.assignedTo)}</span> : null}
          </span>
        </DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
      {source.setPriority && !closed ? (
        <span className="flex flex-wrap items-center gap-2 text-meta" data-part="priority-set">
          <span className="font-semibold text-muted-foreground">{sd.priorityLabel}</span>
          {(['urgent', 'normal', 'low'] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={ticket.priority === p}
              data-set-priority={p}
              disabled={busy}
              className={cn('rounded-full border px-3 py-1 font-semibold', ticket.priority === p ? 'border-transparent ' + PRIORITY_PILL[p] : 'border-border bg-card text-muted-foreground')}
              onClick={() => ticket.priority !== p && void act(() => source.setPriority!(ticket.schoolId, ticket.id, p), sd.priorityChanged)}
            >
              {sd.priorities[p]}
            </button>
          ))}
        </span>
      ) : null}
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {ticket.messages.map((m) => (
          <li
            key={m.id}
            data-side={m.side}
            data-internal={m.internal || undefined}
            className={cn('flex flex-col gap-0.5', m.internal ? 'rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2' : '')}
          >
            <span className="flex items-center gap-1.5 text-meta text-muted-foreground">
              {m.internal ? <Lock aria-hidden="true" className="size-3.5 text-[#B45309]" /> : null}
              {m.author} · {when(m.createdAt)}
              {m.internal ? <span className="font-semibold text-[#B45309]">· {sd.internalTag}</span> : null}
            </span>
            <span className="whitespace-pre-wrap text-body">{m.body}</span>
            <MessageImages attachments={m.attachments ?? []} load={source.attachment ? loadImage : undefined} />
          </li>
        ))}
      </ol>
      {closed ? (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-meta text-muted-foreground" data-part="closed-note">
            {sd.closed(ticket.closedBy ?? '')}
          </p>
          {source.reopen ? (
            <div className="flex flex-col gap-2 rounded-2xl bg-muted/50 p-3" data-part="reopen-form">
              <Field label={sd.reopenReason}>
                <Textarea rows={2} maxLength={1000} value={reopenWhy} data-field="reopen-reason" onChange={(e) => setReopenWhy(e.target.value)} />
              </Field>
              <span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  data-part="reopen"
                  onClick={() => {
                    if (reopenWhy.trim().length < 8) return setRefused(sd.reopenNeedsReason);
                    void act(async () => {
                      const next = await source.reopen!(ticket.schoolId, ticket.id, reopenWhy.trim());
                      setReopenWhy('');
                      return next;
                    }, sd.reopened);
                  }}
                >
                  <RotateCcw aria-hidden="true" className="size-4" />
                  {sd.reopen}
                </Button>
              </span>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {source.replies ? (
            <span className="flex flex-wrap items-center gap-2" data-part="saved-replies">
              <MessageSquareText aria-hidden="true" className="size-4 text-muted-foreground" />
              {replies && replies.length ? (
                <NativeSelect
                  className="w-72"
                  label={sd.savedReplies}
                  placeholder={sd.savedReplies}
                  value=""
                  onChange={(id) => {
                    const r = replies.find((x) => x.id === id);
                    if (r) setReply((cur) => (cur.trim() ? `${cur.trim()}\n\n${r.body}` : r.body));
                  }}
                  options={replies.map((r) => ({ value: r.id, label: r.title }))}
                />
              ) : (
                <span className="text-meta text-muted-foreground">{sd.noSavedReplies}</span>
              )}
            </span>
          ) : null}
          <div className={dropClass(images)} data-part="drop-zone" {...images.bind}>
            <Field label={sd.replyLabel}>
              <Textarea rows={3} maxLength={5000} value={reply} data-field="reply" onChange={(e) => setReply(e.target.value)} />
            </Field>
            <ImageComposerView composer={images} />
          </div>
          <Field label={sd.closeNoteLabel}>
            <Textarea rows={2} maxLength={5000} value={note} data-field="note" onChange={(e) => setNote(e.target.value)} />
          </Field>
        </>
      )}
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-4">
        <span className="min-w-0 flex-1">
          {refused ? (
            <p className="m-0 text-meta font-medium text-destructive" role="alert" data-part="refused">
              {refused}
            </p>
          ) : null}
        </span>
        {closed ? null : (
          <span className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              data-part="assign"
              onClick={() => void act(() => source.assign(ticket.schoolId, ticket.id), sd.assigned)}
            >
              <UserCheck aria-hidden="true" className="size-4" />
              {sd.assignToMe}
            </Button>
            {source.assignTo && operators && operators.length ? (
              <NativeSelect
                className="w-48"
                label={sd.assignTo}
                placeholder={sd.assignTo}
                value=""
                onChange={(id) => {
                  const who = operators.find((o) => o.id === id);
                  if (who) void act(() => source.assignTo!(ticket.schoolId, ticket.id, id), sd.assignedTo(who.name));
                }}
                options={operators.map((o) => ({ value: o.id, label: o.name }))}
              />
            ) : null}
            {source.waiting && ticket.status !== 'waiting_on_school' ? (
              <Button size="sm" variant="secondary" disabled={busy} data-part="waiting" onClick={() => void act(() => source.waiting!(ticket.schoolId, ticket.id), sd.markedWaiting)}>
                <Hourglass aria-hidden="true" className="size-4" />
                {sd.markWaiting}
              </Button>
            ) : null}
            {source.note ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || reply.trim() === '' || images.files.length > 0}
                data-part="add-note"
                onClick={() =>
                  void act(async () => {
                    const next = await source.note!(ticket.schoolId, ticket.id, reply.trim());
                    setReply('');
                    return next;
                  }, sd.noteAdded)
                }
              >
                <Lock aria-hidden="true" className="size-4" />
                {sd.addNote}
              </Button>
            ) : null}
            <Button
              size="sm"
              disabled={busy || reply.trim() === ''}
              data-part="reply"
              onClick={() =>
                void act(async () => {
                  const next = await source.reply(ticket.schoolId, ticket.id, reply.trim(), images.files);
                  setReply('');
                  images.clear();
                  return next;
                }, sd.replySend)
              }
            >
              <Send aria-hidden="true" className="size-4" />
              {sd.replySend}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              data-part="close"
              onClick={() => void act(() => source.close(ticket.schoolId, ticket.id, note), sd.closeTicket)}
            >
              <CircleCheck aria-hidden="true" className="size-4" />
              {sd.closeTicket}
            </Button>
          </span>
        )}
      </footer>
    </div>
  );
}

/** The desk's saved replies: answers it gives often, kept, edited and deleted here (S4-PLT-35). */
function RepliesManager({ source, t }: { source: PlatformSupportSource; t: Strings }) {
  const sd = t.supportDesk;
  const [list, setList] = useState<SavedReply[] | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; title: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    source.replies?.().then(setList, () => setList([]));
  }, [source]);
  const run = async (call: () => Promise<SavedReply[]>) => {
    setBusy(true);
    setRefused(null);
    try {
      setList(await call());
      setEditing(null);
    } catch {
      setRefused(sd.actionFailed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-part="replies-manager">
      <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
        <DialogTitle className="text-[20px] font-extrabold tracking-tight">{sd.repliesTitle}</DialogTitle>
        <DialogDescription>{sd.repliesLead}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-6">
        {list === null ? (
          <Skeleton style={{ width: '100%', height: 40 }} />
        ) : list.length === 0 ? (
          <p className="m-0 text-meta text-muted-foreground">{sd.noSavedReplies}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {list.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-3 rounded-2xl bg-muted/40 px-3 py-2" data-reply={r.id}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold text-foreground">{r.title}</span>
                  <span className="line-clamp-2 text-meta text-muted-foreground">{r.body}</span>
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" data-part="edit-reply" onClick={() => setEditing({ id: r.id, title: r.title, body: r.body })}>
                    <Pencil aria-hidden="true" className="size-4" />
                    {sd.editReply}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} data-part="delete-reply" onClick={() => void run(() => source.deleteReply!(r.id))}>
                    <Trash2 aria-hidden="true" className="size-4" />
                    {sd.deleteReply}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-4">
        <span className="min-w-0 flex-1">
          {refused && !editing ? (
            <p className="m-0 text-meta font-medium text-destructive" role="alert">
              {refused}
            </p>
          ) : null}
        </span>
        <Button data-part="new-reply" onClick={() => setEditing({ id: null, title: '', body: '' })}>
          <Plus aria-hidden="true" className="size-4" />
          {sd.newReply}
        </Button>
      </footer>
      <FormDialog open={editing !== null} onClose={() => setEditing(null)} name="reply-form" width={560}>
        {editing ? (
          <FormFrame
            form="reply-form"
            attrs={{ 'data-part': 'reply-form' }}
            title={sd.newReply}
            description={sd.repliesLead}
            refused={refused}
            actions={
              <Button
                disabled={busy || editing.title.trim().length < 2 || editing.body.trim().length < 2}
                className="font-bold"
                data-part="save-reply"
                onClick={() => void run(() => source.saveReply!(editing.id, editing.title.trim(), editing.body.trim()))}
              >
                {sd.saveReply}
              </Button>
            }
          >
            <Field label={sd.replyTitle}>
              <Input maxLength={80} value={editing.title} data-field="reply-title" onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            </Field>
            <Field label={sd.replyBody}>
              <Textarea rows={4} maxLength={5000} value={editing.body} data-field="reply-body" onChange={(e) => setEditing({ ...editing, body: e.target.value })} />
            </Field>
          </FormFrame>
        ) : null}
      </FormDialog>
    </div>
  );
}

export function supportDeskStatus({
  t,
  queue,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  queue: SupportQueue | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.supportDesk.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.supportDesk.offline : t.supportDesk.failed,
      wrote: 'nothing',
      traceId: `support-desk-${failure}`,
      onRetry,
    };
  }
  if (queue === null) return { kind: 'loading' };
  if (queue.items.length === 0) {
    return { kind: 'empty', what: t.supportDesk.emptyWhat, action: t.supportDesk.emptyAction, onAction: onRetry };
  }
  return { kind: 'ready' };
}
