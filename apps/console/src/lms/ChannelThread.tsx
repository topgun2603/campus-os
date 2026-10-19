import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Archive, Clock, Eye, Send, ShieldOff, UserRoundSearch } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Button, Input, Textarea } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import {
  LmsError,
  LmsWriteError,
  type ChatChannelDetail,
  type ChatMessage,
  type LmsSource,
} from './lms.source.js';
import { isOffline } from './LibraryPanel.js';

/**
 * One conversation: its messages, what may be done to them, and the composer.
 *
 * Shared by the classroom channel on /lms and the doubts screen, so the rules
 * that make a school's chat a school's chat are drawn in one place:
 *
 *   **A withdrawn message is a tombstone, not a hole.** The API keeps the body
 *   and says whether this reader's role may see it; the thread draws the
 *   reason either way, and the text only when it was sent.
 *
 *   **A held message is said to be held.** Quiet hours keep a message to a
 *   child's or a parent's channel until morning, and only the sender and the
 *   people accountable for the channel see it until then - so it is drawn
 *   with the time it goes out, rather than as though it had been delivered.
 *
 *   **A send survives the network.** The idempotency key is minted once, when
 *   the message is written, and kept across every retry, so a send that went
 *   out on a corridor's last bar of signal and came back on the next is one
 *   message and not two. Offline, it waits on this device and is counted.
 *
 *   **Who may post is the database's answer.** The composer is closed for a
 *   group still waiting for a teacher, an archived conversation and an
 *   observer's seat, because each of those is a refusal the table would give -
 *   but anything else is attempted, and the server's sentence is shown.
 */

/** A send not yet acknowledged by the server. */
export interface Outgoing {
  key: string;
  body: string;
  clientTs: string;
  replyToMessageId?: string | undefined;
  state: 'sending' | 'queued' | 'failed';
  said?: string | undefined;
}

/** Why the composer is closed, or null when it is open. */
export type Closed = 'pendingModerator' | 'archived' | 'observer' | null;

export function composerClosed(channel: Pick<ChatChannelDetail, 'status' | 'myRole'>): Closed {
  if (channel.status === 'pending_moderator') return 'pendingModerator';
  if (channel.status === 'archived') return 'archived';
  if (channel.myRole === 'observer') return 'observer';
  return null;
}

/** The feed arrives newest first; a thread reads oldest first. */
export function inReadingOrder(messages: readonly ChatMessage[]): ChatMessage[] {
  return [...messages].sort((a, b) =>
    a.receivedAt === b.receivedAt ? a.id.localeCompare(b.id) : a.receivedAt < b.receivedAt ? -1 : 1,
  );
}

/** What a message is, as the thread draws it. */
export function faceOf(message: ChatMessage): 'withdrawn' | 'held' | 'plain' {
  if (message.withdrawn) return 'withdrawn';
  if (message.held) return 'held';
  return 'plain';
}

/** "14:32", in the reader's own clock. */
export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** A key for a send, minted once and kept across retries. */
export function mintKey(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return `web-${c.randomUUID()}`;
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ChannelThread({
  source,
  channel,
  userId,
  moderates,
  onSent,
}: {
  source: LmsSource;
  channel: ChatChannelDetail;
  /** The signed-in person, for "mine". */
  userId: string;
  /** Whether this reader may take somebody else's message down here. */
  moderates: boolean;
  /** A send landed, so a list beside this can refresh its counts. */
  onSent?: (() => void) | undefined;
}) {
  const t = useStrings();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [withheld, setWithheld] = useState<string[]>([]);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setMessages(null);
    source
      .feed(channel.id)
      .then((feed) => {
        if (mine !== token.current) return;
        const ordered = inReadingOrder(feed.messages);
        setMessages(ordered);
        setWithheld(feed.withheldFields);
        setLoadedAt(new Date());
        // How far this person has read, recorded like every other mutation.
        // Fire and forget: a watermark that failed to move is not worth a
        // state on the screen, and the next open moves it.
        const last = ordered[ordered.length - 1];
        if (last && channel.unreadCount > 0) void source.markRead(channel.id, last.id).catch(() => undefined);
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setFailure(error instanceof LmsError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source, channel.id, channel.unreadCount]);

  useEffect(() => {
    setWithdrawing(null);
    load();
  }, [load]);

  // A replay answers with the message that already landed, so this is keyed
  // by its id and a retry never draws it twice.
  const landed = useCallback(
    (message: ChatMessage) => {
      setMessages((list) => (list && !list.some((m) => m.id === message.id) ? [...list, message] : list));
      onSent?.();
    },
    [onSent],
  );
  const { outbox, send, retry, offline: sendOffline } = useOutbox(source, channel.id, landed);

  // Back online: the thread is read again if it was what failed. The queue
  // replays itself, in useOutbox.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const back = () => {
      setOffline(false);
      if (failure !== null) load();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', back);
    };
  }, [failure, load]);

  // The newest message is at the bottom, and that is where a thread opens and
  // where it follows a send to.
  const scroller = useRef<HTMLDivElement>(null);
  const count = (messages?.length ?? 0) + outbox.length;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  const status = threadStatus({ t, messages, failure, offline, onRetry: load });
  const shownOffline = offline || sendOffline;
  const queued = outbox.filter((o) => o.state === 'queued').length;
  const closed = composerClosed(channel);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[var(--ais-space-base)]" data-thread={channel.id}>
      <div ref={scroller} className="max-h-[460px] min-h-0 flex-1 overflow-y-auto pr-1">
      <Screen
        status={status}
        {...(shownOffline && loadedAt ? { offline: { since: loadedAt, queued } } : {})}
        skeleton={<ThreadSkeleton />}
      >
        {messages ? (
          <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label={channel.name} data-part="feed">
            {messages.length === 0 && outbox.length === 0 ? (
              <li className="py-6 text-center text-meta text-muted-foreground" data-part="no-messages">
                {t.lms.noMessages}
              </li>
            ) : null}
            <AnimatePresence initial={false}>
              {messages.map((message) => (
                <motion.li
                  key={message.id}
                  layout="position"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                >
                  <MessageBubble
                    message={message}
                    mine={message.authorUserId === userId}
                    withheld={withheld}
                    t={t}
                    {...(!message.withdrawn && (message.authorUserId === userId || moderates)
                      ? { onWithdraw: () => setWithdrawing(message.id) }
                      : {})}
                  />
                  {withdrawing === message.id ? (
                    <WithdrawForm
                      t={t}
                      onCancel={() => setWithdrawing(null)}
                      onConfirm={(reason) =>
                        source.withdraw(message.id, reason).then((record) => {
                          setMessages((list) => list?.map((m) => (m.id === record.id ? record : m)) ?? list);
                          setWithdrawing(null);
                        })
                      }
                    />
                  ) : null}
                </motion.li>
              ))}
              {outbox.map((item) => (
                <motion.li key={item.key} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
                  <PendingBubble item={item} t={t} onRetry={() => retry(item)} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
        ) : null}
      </Screen>
      </div>

      {closed ? (
        <ClosedNote closed={closed} t={t} />
      ) : (
        <Composer t={t} placeholder={t.lms.placeholder(channel.name)} onSend={send} quick={t.lms.quick} />
      )}
    </div>
  );
}

/**
 * Sends that have not been acknowledged yet, for one conversation.
 *
 * The key is minted when the message is written and kept across every retry,
 * so a send that reached the server on a corridor's last bar of signal and
 * came back on the next is one message. Status 0 - the request never reached
 * the server - queues it on this device; coming back online sends the queue,
 * each with the key it was written with. Anything else is the server
 * refusing, and its sentence is kept to show beside the words.
 */
export function useOutbox(
  source: LmsSource,
  channelId: string,
  onLanded: (message: ChatMessage) => void,
): {
  outbox: Outgoing[];
  send: (body: string, replyToMessageId?: string) => void;
  retry: (item: Outgoing) => void;
  offline: boolean;
} {
  const [outbox, setOutbox] = useState<Outgoing[]>([]);
  const [offline, setOffline] = useState(false);

  useEffect(() => setOutbox([]), [channelId]);

  const deliver = useCallback(
    (item: Outgoing) => {
      setOutbox((box) => box.map((o) => (o.key === item.key ? { ...o, state: 'sending', said: undefined } : o)));
      source
        .send(channelId, {
          body: item.body,
          idempotencyKey: item.key,
          clientTs: item.clientTs,
          replyToMessageId: item.replyToMessageId,
        })
        .then((result) => {
          setOutbox((box) => box.filter((o) => o.key !== item.key));
          onLanded(result.message);
        })
        .catch((error: unknown) => {
          const status = error instanceof LmsError ? error.status : 0;
          setOutbox((box) =>
            box.map((o) =>
              o.key === item.key
                ? status === 0
                  ? { ...o, state: 'queued' }
                  : { ...o, state: 'failed', said: error instanceof LmsWriteError ? error.said : '' }
                : o,
            ),
          );
          if (status === 0) setOffline(true);
        });
    },
    [source, channelId, onLanded],
  );

  const outboxRef = useRef(outbox);
  outboxRef.current = outbox;
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const back = () => {
      setOffline(false);
      outboxRef.current.filter((o) => o.state === 'queued').forEach(deliver);
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', back);
    };
  }, [deliver]);

  const send = useCallback(
    (body: string, replyToMessageId?: string) => {
      const item: Outgoing = {
        key: mintKey(),
        body,
        clientTs: new Date().toISOString(),
        replyToMessageId,
        state: isOffline() ? 'queued' : 'sending',
      };
      setOutbox((box) => [...box, item]);
      if (item.state === 'queued') {
        setOffline(true);
        return;
      }
      deliver(item);
    },
    [deliver],
  );

  return { outbox, send, retry: deliver, offline };
}

const BUBBLE = 'max-w-[82%] rounded-card px-3 py-2';

/** One message, in whichever of its three faces it is. */
export function MessageBubble({
  message,
  mine,
  withheld,
  t,
  onWithdraw,
  badge,
}: {
  message: ChatMessage;
  mine: boolean;
  withheld: readonly string[];
  t: Strings;
  onWithdraw?: (() => void) | undefined;
  /** "Teacher", beside the name, where a screen knows it. */
  badge?: string | undefined;
}) {
  const face = faceOf(message);
  return (
    <div
      className={cn('group flex flex-col gap-1', mine ? 'items-end' : 'items-start')}
      data-message={message.id}
      data-face={face}
      data-mine={mine ? 'true' : 'false'}
    >
      <span className="flex items-center gap-2 px-1 text-meta text-muted-foreground">
        <span className="font-semibold text-foreground">{mine ? t.lms.you : message.authorLabel}</span>
        {badge ? <span className="font-semibold text-primary">{badge}</span> : null}
        <time dateTime={message.receivedAt}>{clock(message.receivedAt)}</time>
        {onWithdraw ? (
          <button
            type="button"
            onClick={onWithdraw}
            data-part="withdraw"
            className="cursor-pointer border-0 bg-transparent p-0 text-meta font-semibold text-muted-foreground underline-offset-2 opacity-0 transition-opacity hover:text-destructive hover:underline focus-visible:opacity-100 group-hover:opacity-100"
          >
            {t.lms.withdraw}
          </button>
        ) : null}
      </span>

      {face === 'withdrawn' ? (
        <div className={cn(BUBBLE, 'border border-dashed border-border-strong bg-background')} data-part="tombstone">
          <span className="flex items-center gap-1.5 text-meta font-semibold text-muted-foreground">
            <ShieldOff aria-hidden="true" className="size-3.5" />
            {t.lms.withdrawn(message.withdrawnReason ?? '')}
          </span>
          {message.body !== undefined ? (
            <p className="m-0 mt-1 text-meta text-muted-foreground">
              {t.lms.withdrawnText} <span className="line-through">{message.body}</span>
            </p>
          ) : withheld.includes('withdrawnBody') ? (
            <p className="m-0 mt-1 text-meta text-muted-foreground">{t.lms.withdrawnHidden}</p>
          ) : null}
        </div>
      ) : (
        <div
          className={cn(
            BUBBLE,
            mine ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground',
            face === 'held' && 'opacity-80',
          )}
        >
          <p className="m-0 whitespace-pre-wrap text-body">{message.body}</p>
        </div>
      )}

      {face === 'held' ? (
        <span className="flex items-center gap-1 px-1 text-meta text-[var(--ais-pill-pending-ink)]" data-part="held">
          <Clock aria-hidden="true" className="size-3.5" />
          {t.lms.held(message.deliverAfter ? clock(message.deliverAfter) : '')}
        </span>
      ) : null}
    </div>
  );
}

/** A send the server has not acknowledged: sending, queued on this device, or refused. */
export function PendingBubble({ item, t, onRetry }: { item: Outgoing; t: Strings; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-end gap-1" data-outgoing={item.state}>
      <div className={cn(BUBBLE, 'bg-primary text-primary-foreground opacity-70')}>
        <p className="m-0 whitespace-pre-wrap text-body">{item.body}</p>
      </div>
      <span
        className={cn('px-1 text-meta', item.state === 'failed' ? 'text-destructive' : 'text-muted-foreground')}
        role={item.state === 'failed' ? 'alert' : undefined}
      >
        {item.state === 'sending'
          ? t.lms.sending
          : item.state === 'queued'
            ? t.lms.queued
            : item.said
              ? t.lms.notSent(item.said)
              : t.lms.notSentPlain}
        {item.state === 'failed' ? (
          <Button variant="link" size="sm" className="ml-1 h-auto px-0" onClick={onRetry}>
            {t.states.retry}
          </Button>
        ) : null}
      </span>
    </div>
  );
}

/** Taking a message back needs a reason; the database refuses one without. */
export function WithdrawForm({
  t,
  onCancel,
  onConfirm,
}: {
  t: Strings;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<unknown>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  return (
    <form
      className="mt-2 flex flex-col gap-2 rounded-inner border border-border bg-background p-3"
      data-part="withdraw-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!reason.trim()) return;
        setBusy(true);
        setSaid(null);
        onConfirm(reason.trim()).catch((error: unknown) => {
          setBusy(false);
          setSaid(error instanceof LmsWriteError && error.said ? error.said : t.lms.notSentPlain);
        });
      }}
    >
      <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
        {t.lms.withdrawReason}
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t.lms.withdrawPlaceholder}
          maxLength={280}
        />
      </label>
      {said ? (
        <p className="m-0 text-meta text-destructive" role="alert">
          {said}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t.lms.cancel}
        </Button>
        <Button type="submit" variant="destructive" size="sm" disabled={busy || !reason.trim()}>
          {t.lms.withdrawConfirm}
        </Button>
      </span>
    </form>
  );
}

/** Writing a message. Enter sends; shift-enter is a new line. */
export function Composer({
  t,
  placeholder,
  onSend,
  quick,
  above,
}: {
  t: Strings;
  placeholder: string;
  onSend: (body: string) => void;
  quick?: readonly string[] | undefined;
  /** A line above the box: "Replying to Aarav". */
  above?: React.ReactNode;
}) {
  const [draft, setDraft] = useState('');
  const submit = () => {
    const body = draft.trim();
    if (!body) return;
    onSend(body);
    setDraft('');
  };
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-[var(--ais-space-base)]" data-part="composer">
      {quick?.length ? (
        <div className="flex flex-wrap gap-1.5">
          {quick.map((line) => (
            <button
              key={line}
              type="button"
              onClick={() => onSend(line)}
              className="cursor-pointer rounded-pill border border-border bg-background px-3 py-1 text-meta font-semibold text-foreground transition-colors hover:bg-muted"
            >
              {line}
            </button>
          ))}
        </div>
      ) : null}
      {above}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t.lms.messageLabel}</span>
          <Textarea
            rows={2}
            value={draft}
            maxLength={4000}
            placeholder={placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            className="min-h-0 resize-none"
          />
        </label>
        <Button type="submit" disabled={!draft.trim()}>
          <Send />
          {t.lms.send}
        </Button>
      </form>
    </div>
  );
}

const CLOSED_ICON = { pendingModerator: UserRoundSearch, archived: Archive, observer: Eye } as const;

function ClosedNote({ closed, t }: { closed: Exclude<Closed, null>; t: Strings }) {
  const Icon = CLOSED_ICON[closed];
  return (
    <p
      className="m-0 flex items-start gap-2 rounded-inner border border-border bg-background p-3 text-meta text-muted-foreground"
      data-part="closed"
      data-closed={closed}
    >
      <Icon aria-hidden="true" className="mt-px size-4 shrink-0" />
      {t.lms[closed]}
    </p>
  );
}

/** The thread it stands in for: alternating bubbles of uneven width. */
export function ThreadSkeleton({ count = 5 }: { count?: number }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-hidden="true" data-skeleton="thread">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className={cn('flex flex-col gap-1', i % 2 ? 'items-end' : 'items-start')}>
          <Skeleton width={96} height={10} />
          <span className={cn(BUBBLE, 'w-[62%]', i % 2 ? 'bg-primary/10' : 'bg-muted')}>
            <Skeleton width={`${86 - (i % 3) * 14}%`} height={13} />
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Which of the five states the thread is in. */
export function threadStatus({
  t,
  messages,
  failure,
  offline,
  onRetry,
}: {
  t: Strings;
  messages: ChatMessage[] | null;
  failure: number | null;
  offline: boolean;
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.lms.channelOffline : t.lms.channelFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!messages) return { kind: 'loading' };
  return { kind: 'ready' };
}
