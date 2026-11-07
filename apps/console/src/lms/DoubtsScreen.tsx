import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Archive, Plus, UserRoundSearch } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Input } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { Composer, MessageBubble, PendingBubble, WithdrawForm, useOutbox } from './ChannelThread.js';
import { inReadingOrder } from './ChannelThread.js';
import { classroomChannels, markOf, moderatesChannel, useLmsLevel } from './ChannelPanel.js';
import { isOffline } from './LibraryPanel.js';
import {
  DOUBT_FILTERS,
  ago,
  allDoubts,
  countsOf,
  moderatorOf,
  partiesOf,
  type Doubt,
  type DoubtFilter,
  type Thread,
} from './doubts.js';
import {
  LmsError,
  LmsWriteError,
  type ChatChannel,
  type ChatChannelDetail,
  type ChatMessage,
  type LmsSource,
} from './lms.source.js';

/**
 * Doubts and study groups, /lms/doubts.
 *
 * The prototype's screen: Open, Answered and Escalated on the left, the doubt
 * being read on the right with its answers and a way to answer, and the study
 * groups underneath. Everything on it is the chat API's (S3-API-04) - a doubt
 * is a pupil's question in a class channel or a group, an answer is a reply to
 * it, and escalated is a group pupils asked for that no teacher has taken on.
 * See doubts.ts for why that is the whole of it.
 *
 * Pupils ask from the student app. This is the teacher's side: answer in the
 * channel the question was asked in, take down what should not be there, take
 * on a requested group, and open or close the groups they moderate.
 *
 * **Teacher-moderated** is not a setting here. A group cannot open without a
 * member of staff named as its moderator - the database refuses it - so
 * "create a group" names the person creating it, and "take this on" is the
 * only way a requested group opens.
 */
export function DoubtsScreen({ source }: { source: LmsSource }) {
  const t = useStrings();
  const { user, branch, branches } = useTenant();
  const level = useLmsLevel();
  /** Whether to offer the staff controls at all. The API decides either way. */
  const mayModerate = level === undefined || level === 'W' || level === 'A';

  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [requests, setRequests] = useState<ChatChannel[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [filter, setFilter] = useState<DoubtFilter>('open');
  const [chosen, setChosen] = useState<string | null>(null);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setThreads(null);
    source
      .channels()
      .then((list) =>
        Promise.all(
          classroomChannels(list)
            .filter((c) => c.kind === 'section' || c.kind === 'group')
            .map(async (c) => {
              const [channel, feed] = await Promise.all([source.channel(c.id), source.feed(c.id)]);
              return { channel, messages: inReadingOrder(feed.messages), withheld: feed.withheldFields };
            }),
        ),
      )
      .then((next) => {
        if (mine !== token.current) return;
        setThreads(next);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setFailure(error instanceof LmsError ? error.status : 0);
        setOffline(isOffline());
      });

    // The queue of groups waiting for a teacher needs W. A reader without it
    // simply has no Escalated list; it is not a refusal of the screen.
    if (mayModerate) {
      source
        .awaitingModerator()
        .then((list) => {
          if (mine === token.current) setRequests(list);
        })
        .catch(() => {
          if (mine === token.current) setRequests([]);
        });
    } else {
      setRequests([]);
    }
  }, [source, mayModerate]);

  useEffect(load, [load]);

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

  const doubts = useMemo(() => (threads ? allDoubts(threads) : []), [threads]);
  const counts = countsOf(doubts, requests);
  const shown = filter === 'escalated' ? [] : doubts.filter((d) => d.state === filter);
  const current =
    filter === 'escalated'
      ? null
      : (shown.find((d) => d.message.id === chosen) ?? shown[0] ?? null);
  const request =
    filter === 'escalated' ? ((requests ?? []).find((r) => r.id === chosen) ?? requests?.[0] ?? null) : null;

  /** A reply landed or a message was taken back: the thread it is in, updated in place. */
  const patch = useCallback((channelId: string, message: ChatMessage) => {
    setThreads((list) =>
      list?.map((th) =>
        th.channel.id !== channelId
          ? th
          : {
              ...th,
              messages: th.messages.some((m) => m.id === message.id)
                ? th.messages.map((m) => (m.id === message.id ? message : m))
                : [...th.messages, message],
            },
      ) ?? list,
    );
  }, []);

  const status = doubtsStatus({
    t,
    threads,
    failure,
    offline,
    roles: user.roles,
    filter,
    shown: filter === 'escalated' ? (requests?.length ?? 0) : shown.length,
    total: doubts.length + counts.escalated,
    onRetry: load,
    onFilter: setFilter,
  });

  const groups = (threads ?? []).filter((th) => th.channel.kind === 'group').map((th) => th.channel);
  const campus = branch?.id ?? branches[0]?.id ?? null;

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="doubts">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.doubts.title}</h1>
        <p className="m-0 mt-1 text-body text-muted-foreground">{t.doubts.lead}</p>
      </header>

      <div className="grid items-start gap-[var(--cos-space-base)] xl:grid-cols-[minmax(300px,0.85fr)_minmax(0,1.4fr)]">
        <Card pad="default" className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-panel="doubts">
          <DoubtFilters filter={filter} counts={counts} t={t} onSelect={(f) => { setFilter(f); setChosen(null); }} />
          <Screen
            status={status}
            {...(offline && loadedAt ? { offline: { since: loadedAt } } : {})}
            skeleton={<DoubtListSkeleton />}
          >
            <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.doubts.listLabel} data-part="doubt-list">
              {filter === 'escalated'
                ? (requests ?? []).map((r) => (
                    <li key={r.id}>
                      <RequestRow request={r} on={r.id === request?.id} t={t} onClick={() => setChosen(r.id)} />
                    </li>
                  ))
                : shown.map((d) => (
                    <li key={d.message.id}>
                      <DoubtRow doubt={d} on={d.message.id === current?.message.id} t={t} onClick={() => setChosen(d.message.id)} />
                    </li>
                  ))}
            </ul>
          </Screen>
        </Card>

        <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]">
          {status.kind === 'ready' && current ? (
            <DoubtDetail
              key={current.message.id}
              source={source}
              doubt={current}
              withheld={threads?.find((th) => th.channel.id === current.channel.id)?.withheld ?? []}
              userId={user.id}
              moderates={moderatesChannel(level, current.channel, user.id)}
              onChanged={(m) => patch(current.channel.id, m)}
              t={t}
            />
          ) : null}
          {status.kind === 'ready' && request ? (
            <RequestDetail
              key={request.id}
              request={request}
              mayTakeOn={mayModerate}
              t={t}
              onTakeOn={() => source.nameModerator(request.id, user.id).then(() => load())}
            />
          ) : null}
          {status.kind === 'ready' && !current && !request ? (
            <Card pad="default" className="text-meta text-muted-foreground">{t.doubts.pick}</Card>
          ) : null}

          <GroupsPanel
            groups={threads ? groups : null}
            requests={requests ?? []}
            mayModerate={mayModerate}
            userId={user.id}
            level={level}
            t={t}
            {...(campus && mayModerate
              ? {
                  onCreate: (name: string, topic: string) =>
                    source
                      .createGroup({ branchId: campus, name, topic: topic || undefined, moderatorUserId: user.id })
                      .then(() => load()),
                }
              : {})}
            onArchive={(id) => source.archive(id).then(() => load())}
            onTakeOn={(id) => source.nameModerator(id, user.id).then(() => load())}
          />
        </div>
      </div>
    </div>
  );
}

const CHIP =
  'relative flex h-8 cursor-pointer items-center gap-1.5 rounded-pill border border-border bg-card px-3 text-meta font-semibold ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/** Open, Answered, Escalated - with the counts, and the marker travelling between them. */
export function DoubtFilters({
  filter,
  counts,
  t,
  onSelect,
}: {
  filter: DoubtFilter;
  counts: Record<DoubtFilter, number>;
  t: Strings;
  onSelect: (filter: DoubtFilter) => void;
}) {
  return (
    <div role="group" aria-label={t.doubts.filtersLabel} className="flex flex-wrap gap-2">
      {DOUBT_FILTERS.map((key) => {
        const on = key === filter;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            data-filter={key}
            onClick={() => onSelect(key)}
            className={cn(CHIP, on ? 'border-transparent text-primary-foreground' : 'text-foreground hover:bg-muted')}
          >
            {on ? (
              <motion.span
                layoutId="doubt-filter-marker"
                className="absolute inset-0 rounded-pill bg-primary"
                transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
                aria-hidden="true"
              />
            ) : null}
            <span className="relative">{t.doubts.filters[key]}</span>
            <span className={cn('relative tabular-nums', on ? 'opacity-80' : 'text-muted-foreground')} data-part="count">
              {counts[key]}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const ROW =
  'flex w-full cursor-pointer flex-col gap-1 rounded-inner border p-3 text-left transition-colors ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

export function DoubtRow({ doubt, on, t, onClick }: { doubt: Doubt; on: boolean; t: Strings; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={on ? 'true' : undefined}
      data-doubt={doubt.message.id}
      data-state={doubt.state}
      className={cn(ROW, on ? 'border-primary bg-[var(--cos-pill-selected-bg)]' : 'border-border bg-card hover:bg-muted')}
    >
      <span className="flex items-center justify-between gap-2">
        <Badge tone="selected">{doubt.channel.name}</Badge>
        <span className="text-meta text-muted-foreground">{ago(doubt.message.receivedAt)}</span>
      </span>
      <span className="line-clamp-2 text-body font-semibold text-foreground">{doubt.message.body}</span>
      <span className="text-meta text-muted-foreground">
        {doubt.message.authorLabel} · {t.doubts.replies(doubt.answers.length)}
      </span>
    </button>
  );
}

function RequestRow({ request, on, t, onClick }: { request: ChatChannel; on: boolean; t: Strings; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={on ? 'true' : undefined}
      data-request={request.id}
      className={cn(ROW, on ? 'border-primary bg-[var(--cos-pill-selected-bg)]' : 'border-border bg-card hover:bg-muted')}
    >
      <span className="flex items-center justify-between gap-2">
        <Badge tone="highRisk">{t.doubts.escalated}</Badge>
      </span>
      <span className="text-body font-semibold text-foreground">{request.name}</span>
      <span className="text-meta text-muted-foreground">{request.topic ?? t.doubts.needsTeacher}</span>
    </button>
  );
}

/** The doubt being read: the question, every answer, and a way to answer in the same channel. */
export function DoubtDetail({
  source,
  doubt,
  withheld,
  userId,
  moderates,
  onChanged,
  t,
}: {
  source: LmsSource;
  doubt: Doubt;
  withheld: readonly string[];
  userId: string;
  moderates: boolean;
  onChanged: (message: ChatMessage) => void;
  t: Strings;
}) {
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const { outbox, send, retry } = useOutbox(source, doubt.channel.id, onChanged);
  const party = partiesOf(doubt.channel);
  const { message } = doubt;
  const open = doubt.channel.status === 'open';

  const mayWithdraw = (m: ChatMessage) => !m.withdrawn && (m.authorUserId === userId || moderates);
  const withdrawForm = (m: ChatMessage) =>
    withdrawing === m.id ? (
      <WithdrawForm
        t={t}
        onCancel={() => setWithdrawing(null)}
        onConfirm={(reason) =>
          source.withdraw(m.id, reason).then((record) => {
            onChanged(record);
            setWithdrawing(null);
          })
        }
      />
    ) : null;

  const answer = (m: ChatMessage) => (
    <div key={m.id}>
      <MessageBubble
        message={m}
        mine={m.authorUserId === userId}
        withheld={withheld}
        t={t}
        badge={party.get(m.authorUserId) === 'staff' ? t.doubts.teacher : t.doubts.classmate}
        {...(mayWithdraw(m) ? { onWithdraw: () => setWithdrawing(m.id) } : {})}
      />
      {withdrawForm(m)}
    </div>
  );

  return (
    <Card pad="default" className="flex flex-col gap-[var(--cos-space-base)]" data-panel="doubt" data-doubt={message.id}>
      <header className="flex flex-wrap items-center gap-2">
        <Badge tone="selected">{doubt.channel.name}</Badge>
        <span className="text-meta text-muted-foreground">
          {ago(message.receivedAt)} · {message.authorLabel}
        </span>
        {doubt.state === 'answered' ? <Badge tone="paid">{t.doubts.filters.answered}</Badge> : null}
        {/* The question can be taken down too, by its author or the channel's moderator. */}
        {mayWithdraw(message) ? (
          <Button variant="link" size="sm" className="ml-auto h-auto px-0" data-part="withdraw-question" onClick={() => setWithdrawing(message.id)}>
            {t.lms.withdraw}
          </Button>
        ) : null}
      </header>
      <p className="m-0 whitespace-pre-wrap text-card-title font-bold tracking-card-title" data-part="question">
        {message.body}
      </p>
      {withdrawForm(message)}
      <div className="flex flex-col gap-3" data-part="answers">
        {doubt.answers.map(answer)}
        {outbox.map((item) => (
          <PendingBubble key={item.key} item={item} t={t} onRetry={() => retry(item)} />
        ))}
      </div>
      {open ? (
        <Composer t={t} placeholder={t.doubts.answerPlaceholder} onSend={(body) => send(body, message.id)} />
      ) : null}
      <p className="m-0 text-meta text-muted-foreground" data-part="note">
        {t.doubts.answerNote(doubt.channel.name)}
      </p>
    </Card>
  );
}

/** A group pupils asked for, with no teacher yet. Taking it on opens it. */
function RequestDetail({
  request,
  mayTakeOn,
  t,
  onTakeOn,
}: {
  request: ChatChannel;
  mayTakeOn: boolean;
  t: Strings;
  onTakeOn: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="request" data-request={request.id}>
      <header className="flex flex-wrap items-center gap-2">
        <Badge tone="highRisk">{t.doubts.escalated}</Badge>
        <span className="text-meta text-muted-foreground">
          {t.doubts.requestedBy} · {t.doubts.needsTeacher}
        </span>
      </header>
      <CardTitle>{request.name}</CardTitle>
      {request.topic ? <p className="m-0 text-body text-foreground">{request.topic}</p> : null}
      <CardDescription>{t.doubts.needsTeacherLead}</CardDescription>
      {said ? (
        <p className="m-0 text-meta text-destructive" role="alert">
          {said}
        </p>
      ) : null}
      {mayTakeOn ? (
        <span>
          <Button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setSaid(null);
              onTakeOn().catch((error: unknown) => {
                setBusy(false);
                setSaid(error instanceof LmsWriteError && error.said ? t.doubts.refused(error.said) : t.doubts.refusedPlain);
              });
            }}
          >
            <UserRoundSearch />
            {busy ? t.doubts.takingOn : t.doubts.takeOn}
          </Button>
        </span>
      ) : null}
    </Card>
  );
}

const STATE_TONE = { open: 'paid', pending_moderator: 'highRisk', archived: 'skipped' } as const;

/** The study groups: the ones this person is in, and the ones waiting for a teacher. */
export function GroupsPanel({
  groups,
  requests,
  mayModerate,
  userId,
  level,
  t,
  onCreate,
  onArchive,
  onTakeOn,
}: {
  groups: ChatChannelDetail[] | null;
  requests: readonly ChatChannel[];
  mayModerate: boolean;
  userId: string;
  level: string | null | undefined;
  t: Strings;
  onCreate?: ((name: string, topic: string) => Promise<unknown>) | undefined;
  onArchive: (id: string) => Promise<unknown>;
  onTakeOn: (id: string) => Promise<unknown>;
}) {
  const [creating, setCreating] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const act = (work: Promise<unknown>) => {
    setSaid(null);
    work.catch((error: unknown) =>
      setSaid(error instanceof LmsWriteError && error.said ? t.doubts.refused(error.said) : t.doubts.refusedPlain),
    );
  };

  return (
    <Card pad="default" className="flex flex-col gap-[var(--cos-space-base)]" data-panel="groups">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <span className="flex flex-col">
          <CardTitle>{t.doubts.groups}</CardTitle>
          <CardDescription>{t.doubts.groupsLead}</CardDescription>
        </span>
        {onCreate && !creating ? (
          <Button variant="secondary" size="sm" onClick={() => setCreating(true)}>
            <Plus />
            {t.doubts.newGroup}
          </Button>
        ) : null}
      </header>

      {creating && onCreate ? (
        <NewGroupForm
          t={t}
          onCancel={() => setCreating(false)}
          onCreate={(name, topic) => onCreate(name, topic).then(() => setCreating(false))}
        />
      ) : null}

      {said ? (
        <p className="m-0 text-meta text-destructive" role="alert">
          {said}
        </p>
      ) : null}

      {groups === null ? (
        <GroupGridSkeleton />
      ) : groups.length === 0 && requests.length === 0 ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="no-groups">
          {t.doubts.noGroups}
        </p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-[var(--cos-space-tight)] p-0">
          {groups.map((g) => {
            const moderator = moderatorOf(g);
            const accountable = moderatesChannel(level, g, userId);
            return (
              <li key={g.id} className="min-w-0">
                <article className={GROUP} data-group={g.id} data-status={g.status}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex size-8 items-center justify-center rounded-chip bg-primary text-meta font-extrabold text-primary-foreground" aria-hidden="true">
                      {markOf(g.name)}
                    </span>
                    <Badge tone={STATE_TONE[g.status]}>{t.doubts.states[g.status]}</Badge>
                  </span>
                  <span className="text-row-title font-semibold text-foreground">{g.name}</span>
                  <span className="text-meta text-muted-foreground">
                    {[g.topic, moderator ? t.doubts.moderatedBy(moderator) : null].filter(Boolean).join(' · ')}
                  </span>
                  <span className="mt-auto flex items-center justify-between gap-2 pt-1">
                    <span className="text-meta text-muted-foreground">
                      {t.lms.members(g.members.filter((m) => !m.leftAt).length)}
                    </span>
                    {mayModerate && accountable && g.status === 'open' ? (
                      <Button variant="ghost" size="sm" onClick={() => act(onArchive(g.id))}>
                        <Archive />
                        {t.doubts.archive}
                      </Button>
                    ) : null}
                  </span>
                </article>
              </li>
            );
          })}
          {requests.map((r) => (
            <li key={r.id} className="min-w-0">
              <article className={cn(GROUP, 'border-dashed')} data-group={r.id} data-status={r.status}>
                <span className="flex items-center justify-between gap-2">
                  <span className="flex size-8 items-center justify-center rounded-chip bg-muted text-meta font-extrabold text-muted-foreground" aria-hidden="true">
                    {markOf(r.name)}
                  </span>
                  <Badge tone="highRisk">{t.doubts.states.pending_moderator}</Badge>
                </span>
                <span className="text-row-title font-semibold text-foreground">{r.name}</span>
                <span className="text-meta text-muted-foreground">{r.topic ?? t.doubts.requestedBy}</span>
                {mayModerate ? (
                  <span className="mt-auto pt-1">
                    <Button variant="secondary" size="sm" onClick={() => act(onTakeOn(r.id))}>
                      <UserRoundSearch />
                      {t.doubts.takeOn}
                    </Button>
                  </span>
                ) : null}
              </article>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const GROUP = 'flex h-full flex-col gap-1.5 rounded-inner border border-border bg-card p-[var(--cos-space-base)]';

function NewGroupForm({
  t,
  onCancel,
  onCreate,
}: {
  t: Strings;
  onCancel: () => void;
  onCreate: (name: string, topic: string) => Promise<unknown>;
}) {
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-2 rounded-inner border border-border bg-background p-3"
      data-part="new-group"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        setBusy(true);
        setSaid(null);
        onCreate(name.trim(), topic.trim()).catch((error: unknown) => {
          setBusy(false);
          setSaid(error instanceof LmsWriteError && error.said ? t.doubts.refused(error.said) : t.doubts.refusedPlain);
        });
      }}
    >
      <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
        {t.doubts.groupName}
        <Input value={name} maxLength={120} placeholder={t.doubts.groupNamePlaceholder} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
        {t.doubts.groupTopic}
        <Input value={topic} maxLength={200} placeholder={t.doubts.groupTopicPlaceholder} onChange={(e) => setTopic(e.target.value)} />
      </label>
      {said ? (
        <p className="m-0 text-meta text-destructive" role="alert">
          {said}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t.doubts.cancel}
        </Button>
        <Button type="submit" size="sm" disabled={busy || !name.trim()}>
          {t.doubts.create}
        </Button>
      </span>
    </form>
  );
}

/** The list it stands in for: the same rows, tag, two lines and a meta line. */
export function DoubtListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-hidden="true" data-skeleton="doubts">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className={cn(ROW, 'cursor-default border-border bg-card')}>
          <span className="flex items-center justify-between">
            <Skeleton width={88} height={18} />
            <Skeleton width={28} height={10} />
          </span>
          <Skeleton width={`${84 - (i % 3) * 14}%`} height={14} />
          <Skeleton width="40%" height={11} />
        </li>
      ))}
    </ul>
  );
}

function GroupGridSkeleton() {
  return (
    <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-[var(--cos-space-tight)] p-0" aria-hidden="true" data-skeleton="groups">
      {Array.from({ length: 3 }, (_, i) => (
        <li key={i} className={GROUP}>
          <span className="flex items-center justify-between">
            <span className="size-8 rounded-chip bg-muted" />
            <Skeleton width={56} height={18} />
          </span>
          <Skeleton width="70%" height={14} />
          <Skeleton width="50%" height={11} />
        </li>
      ))}
    </ul>
  );
}

/** Which of the five states the doubt list is in. */
export function doubtsStatus({
  t,
  threads,
  failure,
  offline,
  roles,
  filter,
  shown,
  total,
  onRetry,
  onFilter,
}: {
  t: Strings;
  threads: Thread[] | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  filter: DoubtFilter;
  /** How many the chosen filter holds. */
  shown: number;
  /** How many doubts and requests there are at all. */
  total: number;
  onRetry: () => void;
  onFilter: (filter: DoubtFilter) => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.doubts.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.doubts.offline : t.doubts.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!threads) return { kind: 'loading' };
  if (total === 0) {
    return { kind: 'empty', what: t.doubts.noDoubts, action: t.doubts.refresh, onAction: onRetry, note: t.doubts.noDoubtsLead };
  }
  if (shown === 0) {
    if (filter === 'open') return { kind: 'empty', what: t.doubts.noneOpen, action: t.doubts.seeAnswered, onAction: () => onFilter('answered') };
    if (filter === 'answered') return { kind: 'empty', what: t.doubts.noneAnswered, action: t.doubts.seeOpen, onAction: () => onFilter('open') };
    return { kind: 'empty', what: t.doubts.noneEscalated, action: t.doubts.seeOpen, onAction: () => onFilter('open') };
  }
  return { kind: 'ready' };
}
