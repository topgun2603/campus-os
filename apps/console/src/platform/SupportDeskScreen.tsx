import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { CircleCheck, Eye, Send, UserCheck } from 'lucide-react';
import { Badge, Button, Card, CardTitle, DataTable, DatePicker, Field, FilterPills, SearchBox, Skeleton, Textarea, usePaged, withinDays, type Column } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { statusLabel, when } from '../support/SchoolSupportScreen.js';
import { SupportError } from './support.source.js';
import type { PlatformSupportSource, PlatformTicket, QueuedTicket, SupportQueue, TicketStatus } from './support.source.js';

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
  f: { filter: Filter; priority: PriorityFilter; assignee: AssigneeFilter; search: string; from: string; to: string; me: string },
): QueuedTicket[] {
  const q = f.search.trim().toLowerCase().replace(/^#/, '');
  return visibleTickets(items, f.filter).filter(
    (i) =>
      (f.priority === 'any' || i.priority === f.priority) &&
      (f.assignee === 'any' || (f.assignee === 'mine' ? i.assignedToId === f.me : !i.assignedToId)) &&
      (!q || i.schoolName.toLowerCase().includes(q) || i.subject.toLowerCase().includes(q) || String(i.number) === q) &&
      withinDays(i.createdAt, f.from, f.to),
  );
}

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
  const [chosen, setChosen] = useState<QueuedTicket | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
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

  const status = supportDeskStatus({ t, queue, failure, roles: user.roles, onRetry: load });
  const filterName = (f: Filter): string => (f === 'all' ? t.supportDesk.filterAll : statusLabel(t, f));
  const matching = useMemo(
    () => (queue ? deskTickets(queue.items, { filter, priority, assignee, search, from, to, me: user.id }) : []),
    [queue, filter, priority, assignee, search, from, to, user.id],
  );
  const { shown, pager, reset } = usePaged(matching);
  // A new filter starts from the first page.
  useEffect(() => reset(), [filter, priority, assignee, search, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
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
      { id: 'status', header: t.supportDesk.colStatus, cell: ({ row }) => <Badge tone={TONE[row.original.status]}>{statusLabel(t, row.original.status)}</Badge> },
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
            aria-pressed={chosen?.id === row.original.id}
            data-part="open"
            onClick={() => setChosen(chosen?.id === row.original.id ? null : row.original)}
          >
            <Eye aria-hidden="true" className="size-4" />
            {t.supportDesk.open}
          </Button>
        ),
      },
    ],
    [t, chosen],
  );

  return (
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-screen="support-desk">
      <header className="flex flex-col gap-1">
        <h1 className="ais-type-page-title m-0">{t.supportDesk.title}</h1>
        <p className="ais-type-body m-0 text-muted-foreground">{t.supportDesk.lead}</p>
        {queue ? (
          <p className="m-0 text-meta tabular-nums text-muted-foreground" data-part="counts">
            {t.supportDesk.counts(queue.counts.open, queue.counts.inProgress, queue.counts.waitingOnSchool)}
          </p>
        ) : null}
      </header>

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
            className="flex min-w-0 flex-col gap-[var(--ais-space-base)]"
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

            <AnimatePresence initial={false} mode="wait">
              {chosen ? (
                <motion.div
                  key={chosen.id}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <Detail
                    summary={chosen}
                    t={t}
                    source={source}
                    onDone={(said, reload) => {
                      setMessage(said);
                      if (reload) load();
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
                </motion.div>
              ) : null}
            </AnimatePresence>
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

  if (ticket === null) return <Skeleton style={{ width: '100%', height: 120 }} />;
  if (ticket === 'failed') {
    return (
      <p className="m-0 text-body text-destructive" role="alert" data-part="thread-failed">
        {t.supportDesk.threadFailed}
      </p>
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
      else setRefused(t.supportDesk.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  const closed = ticket.status === 'closed';
  return (
    <Card pad="default" className="flex flex-col gap-3" data-part="thread" data-ticket={ticket.id}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <CardTitle>
          {ticket.schoolName} · #{ticket.number}: {ticket.subject}
        </CardTitle>
        <Badge tone={TONE[ticket.status]}>{statusLabel(t, ticket.status)}</Badge>
      </header>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {ticket.messages.map((m) => (
          <li key={m.id} data-side={m.side} className="flex flex-col gap-0.5">
            <span className="text-meta text-muted-foreground">
              {m.author} · {when(m.createdAt)}
            </span>
            <span className="whitespace-pre-wrap text-body">{m.body}</span>
          </li>
        ))}
      </ol>
      {closed ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="closed-note">
          {t.supportDesk.closed(ticket.closedBy ?? '')}
        </p>
      ) : (
        <>
          <Field label={t.supportDesk.replyLabel}>
            <Textarea rows={3} maxLength={5000} value={reply} data-field="reply" onChange={(e) => setReply(e.target.value)} />
          </Field>
          <Field label={t.supportDesk.closeNoteLabel}>
            <Textarea rows={2} maxLength={5000} value={note} data-field="note" onChange={(e) => setNote(e.target.value)} />
          </Field>
          {refused ? (
            <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
              {refused}
            </p>
          ) : null}
          <span className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              data-part="assign"
              onClick={() => void act(() => source.assign(ticket.schoolId, ticket.id), t.supportDesk.assigned)}
            >
              <UserCheck aria-hidden="true" className="size-4" />
              {t.supportDesk.assignToMe}
            </Button>
            <Button
              size="sm"
              disabled={busy || reply.trim() === ''}
              data-part="reply"
              onClick={() =>
                void act(async () => {
                  const next = await source.reply(ticket.schoolId, ticket.id, reply.trim());
                  setReply('');
                  return next;
                }, t.supportDesk.replySend)
              }
            >
              <Send aria-hidden="true" className="size-4" />
              {t.supportDesk.replySend}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              data-part="close"
              onClick={() => void act(() => source.close(ticket.schoolId, ticket.id, note), t.supportDesk.closeTicket)}
            >
              <CircleCheck aria-hidden="true" className="size-4" />
              {t.supportDesk.closeTicket}
            </Button>
          </span>
        </>
      )}
    </Card>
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
