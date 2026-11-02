import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableWrapper,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { SupportError } from '../platform/support.source.js';
import type { SchoolSupportSource, Ticket, TicketStatus, TicketSummary } from '../platform/support.source.js';

/**
 * The school's support desk, /support (S4-PLT-02): raise a ticket with the
 * platform and follow the thread. The rows are the school's own under row
 * level security; the `support` cell decides who may write. A 403 is drawn as
 * no-permission, a closed ticket takes no reply, and offline is its own state.
 */
export interface SchoolSupportScreenProps {
  source: SchoolSupportSource;
}

const TONE: Record<TicketStatus, 'pending' | 'selected' | 'highRisk' | 'skipped'> = {
  open: 'pending',
  in_progress: 'selected',
  waiting_on_school: 'highRisk',
  closed: 'skipped',
};

export function statusLabel(t: Strings, status: TicketStatus): string {
  const s = t.schoolSupport.status;
  return status === 'open'
    ? s.open
    : status === 'in_progress'
      ? s.inProgress
      : status === 'waiting_on_school'
        ? s.waitingOnSchool
        : s.closed;
}

export const when = (iso: string): string => iso.slice(0, 16).replace('T', ' ');

export function SchoolSupportScreen({ source }: SchoolSupportScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [tickets, setTickets] = useState<TicketSummary[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [raising, setRaising] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setTickets(null);
    source
      .list()
      .then((items) => {
        if (mine === token.current) setTickets(items);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof SupportError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  const status = schoolSupportStatus({
    t,
    tickets,
    failure,
    roles: user.roles,
    onRetry: load,
    onRaise: () => setRaising(true),
  });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-screen="school-support">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h1 className="ais-type-page-title m-0">{t.schoolSupport.title}</h1>
          <p className="ais-type-body m-0 text-muted-foreground">{t.schoolSupport.lead}</p>
        </div>
        {tickets && tickets.length > 0 ? (
          <Button size="sm" data-part="raise" onClick={() => setRaising(true)}>
            {t.schoolSupport.raise}
          </Button>
        ) : null}
      </header>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="support-message">
          {message}
        </p>
      ) : null}

      <AnimatePresence initial={false}>
        {raising ? (
          <motion.div
            key="raise"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <RaiseForm
              t={t}
              source={source}
              onCancel={() => setRaising(false)}
              onRaised={(ticket) => {
                setRaising(false);
                setMessage(t.schoolSupport.raised);
                setTickets((list) => [ticket, ...(list ?? [])]);
                setOpen(ticket.id);
              }}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-2" aria-hidden="true" data-skeleton="school-support">
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton width="30%" height={18} />
              <Skeleton width="100%" height={120} />
            </Card>
          </div>
        }
      >
        {tickets ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--ais-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <TableWrapper>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.schoolSupport.colNumber}</TableHead>
                    <TableHead>{t.schoolSupport.colSubject}</TableHead>
                    <TableHead>{t.schoolSupport.colStatus}</TableHead>
                    <TableHead>{t.schoolSupport.colUpdated}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tickets.map((ticket) => (
                    <TableRow key={ticket.id} data-ticket={ticket.id}>
                      <TableCell className="tabular-nums">#{ticket.number}</TableCell>
                      <TableCell>
                        <button
                          type="button"
                          className="bg-transparent p-0 text-left text-foreground underline"
                          aria-expanded={open === ticket.id}
                          data-part="open-ticket"
                          onClick={() => setOpen(open === ticket.id ? null : ticket.id)}
                        >
                          {ticket.subject}
                        </button>
                      </TableCell>
                      <TableCell>
                        <Badge tone={TONE[ticket.status]}>{statusLabel(t, ticket.status)}</Badge>
                      </TableCell>
                      <TableCell className="tabular-nums">{when(ticket.lastActivityAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableWrapper>
            <AnimatePresence initial={false} mode="wait">
              {open ? (
                <motion.div
                  key={open}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <Thread
                    id={open}
                    t={t}
                    source={source}
                    onReplied={(ticket) => {
                      setMessage(t.schoolSupport.replied);
                      setTickets((list) => (list ?? []).map((x) => (x.id === ticket.id ? ticket : x)));
                    }}
                    onClosedElsewhere={() => {
                      setMessage(t.schoolSupport.closedConflict);
                      load();
                    }}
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

function RaiseForm({
  t,
  source,
  onCancel,
  onRaised,
}: {
  t: Strings;
  source: SchoolSupportSource;
  onCancel: () => void;
  onRaised: (ticket: Ticket) => void;
}) {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<'billing' | 'bug' | 'how_to' | 'data' | 'other'>('other');
  const [priority, setPriority] = useState<'low' | 'normal' | 'urgent'>('normal');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const c = t.schoolSupport.category;
  const categories: [typeof category, string][] = [
    ['billing', c.billing],
    ['bug', c.bug],
    ['how_to', c.howTo],
    ['data', c.data],
    ['other', c.other],
  ];
  const p = t.schoolSupport.priority;
  const priorities: [typeof priority, string][] = [
    ['low', p.low],
    ['normal', p.normal],
    ['urgent', p.urgent],
  ];

  const submit = async () => {
    if (subject.trim() === '' || body.trim() === '') {
      setRefused(t.schoolSupport.sendFailed);
      return;
    }
    if (isOffline()) {
      setRefused(t.schoolSupport.offline);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      onRaised(await source.raise({ subject: subject.trim(), body: body.trim(), category, priority }));
    } catch {
      setRefused(t.schoolSupport.sendFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card pad="default" className="flex flex-col gap-3" data-part="raise-form">
      <CardTitle>{t.schoolSupport.raise}</CardTitle>
      <Field label={t.schoolSupport.subjectLabel}>
        <Input value={subject} maxLength={200} data-field="subject" onChange={(e) => setSubject(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1 text-body">
          {t.schoolSupport.categoryLabel}
          <select value={category} data-field="category" onChange={(e) => setCategory(e.target.value as typeof category)}>
            {categories.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-body">
          {t.schoolSupport.priorityLabel}
          <select value={priority} data-field="priority" onChange={(e) => setPriority(e.target.value as typeof priority)}>
            {priorities.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Field label={t.schoolSupport.bodyLabel}>
        <Textarea rows={4} maxLength={5000} value={body} data-field="body" onChange={(e) => setBody(e.target.value)} />
      </Field>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t.schoolSupport.cancel}
        </Button>
        <Button size="sm" disabled={busy} data-part="send" onClick={() => void submit()}>
          {t.schoolSupport.send}
        </Button>
      </span>
    </Card>
  );
}

function Thread({
  id,
  t,
  source,
  onReplied,
  onClosedElsewhere,
}: {
  id: string;
  t: Strings;
  source: SchoolSupportSource;
  onReplied: (ticket: Ticket) => void;
  onClosedElsewhere: () => void;
}) {
  const [ticket, setTicket] = useState<Ticket | null | 'failed'>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setTicket(null);
    source
      .get(id)
      .then((value) => live && setTicket(value))
      .catch(() => live && setTicket('failed'));
    return () => {
      live = false;
    };
  }, [id, source]);

  if (ticket === null) return <Skeleton width="100%" height={96} />;
  if (ticket === 'failed') {
    return (
      <p className="m-0 text-body text-destructive" role="alert" data-part="thread-failed">
        {t.schoolSupport.threadFailed}
      </p>
    );
  }

  const send = async () => {
    if (reply.trim() === '') return;
    if (isOffline()) {
      setRefused(t.schoolSupport.offline);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const next = await source.reply(ticket.id, reply.trim());
      setTicket(next);
      setReply('');
      onReplied(next);
    } catch (error) {
      if (error instanceof SupportError && error.status === 409) onClosedElsewhere();
      else setRefused(t.schoolSupport.sendFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card pad="default" className="flex flex-col gap-3" data-part="thread" data-ticket={ticket.id}>
      <CardTitle>
        {t.schoolSupport.ticketTitle(ticket.number)}: {ticket.subject}
      </CardTitle>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {ticket.messages.map((m) => (
          <li key={m.id} data-side={m.side} className="flex flex-col gap-0.5">
            <span className="text-meta text-muted-foreground">
              {m.side === 'school' ? t.schoolSupport.fromSchool : t.schoolSupport.fromSupport} · {m.author} · {when(m.createdAt)}
            </span>
            <span className="whitespace-pre-wrap text-body">{m.body}</span>
          </li>
        ))}
      </ol>
      {ticket.status === 'closed' ? (
        <>
          <p className="m-0 text-meta text-muted-foreground" data-part="closed-note">
            {t.schoolSupport.closedNote}
          </p>
          <Rating ticket={ticket} source={source} onRated={setTicket} />
        </>
      ) : (
        <>
          <Field label={t.schoolSupport.replyLabel}>
            <Textarea rows={3} maxLength={5000} value={reply} data-field="reply" onChange={(e) => setReply(e.target.value)} />
          </Field>
          {refused ? (
            <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
              {refused}
            </p>
          ) : null}
          <span className="flex justify-end">
            <Button size="sm" disabled={busy || reply.trim() === ''} data-part="reply" onClick={() => void send()}>
              {t.schoolSupport.replySend}
            </Button>
          </span>
        </>
      )}
    </Card>
  );
}

export function schoolSupportStatus({
  t,
  tickets,
  failure,
  roles,
  onRetry,
  onRaise,
}: {
  t: Strings;
  tickets: TicketSummary[] | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
  onRaise: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.schoolSupport.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.schoolSupport.offline : t.schoolSupport.failed,
      wrote: 'nothing',
      traceId: `school-support-${failure}`,
      onRetry,
    };
  }
  if (tickets === null) return { kind: 'loading' };
  if (tickets.length === 0) {
    return { kind: 'empty', what: t.schoolSupport.emptyWhat, action: t.schoolSupport.emptyAction, onAction: onRaise } as ScreenStatus;
  }
  return { kind: 'ready' };
}

/**
 * How the help was, 1 to 5, on a closed ticket - once (S4-PLT-33). It is what
 * the platform's support report counts as satisfaction, so it is asked only
 * when the help is over, and a second answer is not taken.
 */
function Rating({ ticket, source, onRated }: { ticket: Ticket; source: SchoolSupportSource; onRated: (t: Ticket) => void }) {
  const t = useStrings();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!source.rate) return null;
  if (ticket.rating !== null && ticket.rating !== undefined) {
    return (
      <p className="m-0 text-meta font-semibold text-[#15803D]" data-part="rated">
        {t.schoolSupport.rated(ticket.rating, ticket.ratingComment ?? '')}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-muted/50 p-3" data-part="rate">
      <span className="text-body font-semibold text-foreground">{t.schoolSupport.rateTitle}</span>
      <span className="flex gap-1" role="radiogroup" aria-label={t.schoolSupport.rateTitle}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={stars === n}
            aria-label={t.schoolSupport.rateStar(n)}
            data-star={n}
            className={cn('text-[24px] leading-none', n <= stars ? 'text-[#F59E0B]' : 'text-[#CBD5E1] hover:text-[#FCD34D]')}
            onClick={() => setStars(n)}
          >
            ★
          </button>
        ))}
      </span>
      <Textarea rows={2} maxLength={1000} placeholder={t.schoolSupport.rateComment} value={comment} data-field="rate-comment" onChange={(e) => setComment(e.target.value)} />
      {failed ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="rate-failed">
          {t.schoolSupport.rateFailed}
        </p>
      ) : null}
      <span>
        <Button
          size="sm"
          data-part="send-rating"
          disabled={busy || stars === 0}
          onClick={async () => {
            setBusy(true);
            setFailed(false);
            try {
              onRated(await source.rate!(ticket.id, stars, comment));
            } catch {
              setFailed(true);
            } finally {
              setBusy(false);
            }
          }}
        >
          {t.schoolSupport.rateSend}
        </Button>
      </span>
    </div>
  );
}
