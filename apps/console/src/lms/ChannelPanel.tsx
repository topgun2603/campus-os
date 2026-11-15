import { useCallback, useEffect, useRef, useState } from 'react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Card, CardTitle, Select } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { ChannelThread, ThreadSkeleton } from './ChannelThread.js';
import { isOffline } from './LibraryPanel.js';
import { LmsError, type ChatChannel, type ChatChannelDetail, type LmsSource } from './lms.source.js';

/**
 * The classroom channel: the right half of Smart LMS.
 *
 * The conversations this person has a seat in that belong to a class - its
 * section channel, a study group, an announcements channel. One-to-one threads
 * are not a classroom and are left to the inbox the apps draw.
 *
 * The roster is read with the conversation, because "34 members" under the
 * name is what tells a teacher which class they are about to post to.
 */
export const CLASSROOM_KINDS: readonly ChatChannel['kind'][] = ['section', 'group', 'announcement'];

/** The classroom channels, class channels first, in the API's newest-message order within each. */
export function classroomChannels(channels: readonly ChatChannel[]): ChatChannel[] {
  return channels
    .filter((c) => CLASSROOM_KINDS.includes(c.kind))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => CLASSROOM_KINDS.indexOf(a.c.kind) - CLASSROOM_KINDS.indexOf(b.c.kind) || a.i - b.i)
    .map(({ c }) => c);
}

/**
 * Whether this reader may take somebody else's message down in this channel.
 *
 * The server's rule, mirrored only to decide whether to offer the button:
 * moderating needs `chat` at W and either the moderator's seat or A,
 * which reads every thread on the campus. No modules context is a test or a
 * context that failed to load, and it shows the control and lets the API be
 * the boundary it is.
 */
export function moderatesChannel(
  level: string | null | undefined,
  channel: Pick<ChatChannelDetail, 'moderatorUserId' | 'myRole'>,
  userId: string,
): boolean {
  if (level === undefined) return true;
  if (level !== 'W' && level !== 'A') return false;
  return level === 'A' || channel.myRole === 'moderator' || channel.moderatorUserId === userId;
}

/** The strongest level held on smart_lms; undefined with no modules context, null without the module. */
export function useLmsLevel(): string | null | undefined {
  return useModuleLevel('smart_lms');
}

/** The strongest level held on chat (ADR-0035): who may moderate a channel. */
export function useChatLevel(): string | null | undefined {
  return useModuleLevel('chat');
}

function useModuleLevel(key: string): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === key)?.level ?? null;
}

export function ChannelPanel({ source }: { source: LmsSource }) {
  const t = useStrings();
  const { user } = useTenant();
  const level = useChatLevel();
  const [channels, setChannels] = useState<ChatChannel[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [chosen, setChosen] = useState<string>('');
  const [detail, setDetail] = useState<ChatChannelDetail | null>(null);
  const [detailFailure, setDetailFailure] = useState<number | null>(null);

  const loadChannels = useCallback(() => {
    setFailure(null);
    setChannels(null);
    source
      .channels()
      .then((list) => {
        const mine = classroomChannels(list);
        setChannels(mine);
        setChosen((current) => (mine.some((c) => c.id === current) ? current : (mine[0]?.id ?? '')));
      })
      .catch((error: unknown) => {
        setFailure(error instanceof LmsError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source]);

  useEffect(loadChannels, [loadChannels]);

  const token = useRef(0);
  const loadDetail = useCallback(() => {
    if (!chosen) return;
    const mine = ++token.current;
    setDetail(null);
    setDetailFailure(null);
    source
      .channel(chosen)
      .then((next) => {
        if (mine === token.current) setDetail(next);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setDetailFailure(error instanceof LmsError ? error.status : 0);
      });
  }, [source, chosen]);

  useEffect(loadDetail, [loadDetail]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const back = () => {
      setOffline(false);
      if (failure !== null) loadChannels();
      if (detailFailure !== null) loadDetail();
    };
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [failure, detailFailure, loadChannels, loadDetail]);

  const status = channelStatus({
    t,
    channels,
    failure: failure ?? detailFailure,
    offline,
    roles: user.roles,
    onRetry: failure !== null ? loadChannels : loadDetail,
  });

  const current = channels?.find((c) => c.id === chosen) ?? null;

  return (
    <Card pad="default" className="flex min-h-[560px] min-w-0 flex-col gap-[var(--cos-space-base)]" data-panel="channel">
      <Screen status={status} skeleton={<ChannelSkeleton />}>
        {channels && current ? (
          <>
            <ChannelHeader
              channel={detail ?? current}
              members={detail ? detail.members.filter((m) => !m.leftAt).length : null}
              t={t}
              picker={
                channels.length > 1 ? (
                  <Select
                    label={t.lms.channelPick}
                    value={chosen}
                    onChange={setChosen}
                    options={channels.map((c) => ({
                      value: c.id,
                      label: c.name,
                      ...(c.unreadCount ? { hint: t.lms.unread(c.unreadCount) } : {}),
                    }))}
                    className="w-64 max-w-full"
                  />
                ) : null
              }
            />
            {detail ? (
              <ChannelThread
                key={detail.id}
                source={source}
                channel={detail}
                userId={user.id}
                moderates={moderatesChannel(level, detail, user.id)}
              />
            ) : (
              <ThreadSkeleton />
            )}
          </>
        ) : null}
      </Screen>
      <p className="m-0 border-t border-border pt-[var(--cos-space-tight)] text-meta text-muted-foreground" data-part="rules">
        {t.lms.rules}
      </p>
    </Card>
  );
}

/** The mark, the name, what kind of conversation it is and how many are in it. */
export function ChannelHeader({
  channel,
  members,
  t,
  picker,
}: {
  channel: ChatChannel;
  members: number | null;
  t: Strings;
  picker?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <span className="flex min-w-0 items-center gap-3">
        <span
          className="flex size-10 shrink-0 items-center justify-center rounded-inner bg-primary text-meta font-extrabold text-primary-foreground"
          aria-hidden="true"
        >
          {markOf(channel.name)}
        </span>
        <span className="flex min-w-0 flex-col">
          <CardTitle className="truncate">{channel.name}</CardTitle>
          <span className="text-meta text-muted-foreground" data-part="channel-meta">
            {t.lms.channelKinds[channel.kind]}
            {members !== null ? ` · ${t.lms.members(members)}` : ''}
            {channel.topic ? ` · ${channel.topic}` : ''}
          </span>
        </span>
      </span>
      {picker}
    </header>
  );
}

/** "9-B · Mathematics" → "9B"; "Grade 10-A" → "10A"; "Board practice" → "BP". For the square. */
export function markOf(name: string): string {
  const head = name.split('·')[0]?.trim() ?? name;
  // A class is its number and its section, wherever the school put the word "Grade".
  const room = /(\d{1,2})\s*-?\s*([\p{L}])?(?![\p{L}\p{N}])/u.exec(head);
  if (room) return `${room[1]}${room[2] ?? ''}`.toUpperCase();
  const [first, second] = head.split(/\s+/).filter(Boolean);
  const compact = head.replace(/[^\p{L}\p{N}]/gu, '');
  return (first && second ? `${first.charAt(0)}${second.charAt(0)}` : compact.slice(0, 2)).toUpperCase();
}

function ChannelSkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-[var(--cos-space-base)]" aria-hidden="true" data-skeleton="channel">
      <span className="flex items-center gap-3">
        <span className="size-10 rounded-inner bg-muted" />
        <span className="flex flex-col gap-1.5">
          <Skeleton width={160} height={15} />
          <Skeleton width={110} height={11} />
        </span>
      </span>
      <ThreadSkeleton />
    </div>
  );
}

/** Which of the five states the channel panel is in. */
export function channelStatus({
  t,
  channels,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  channels: ChatChannel[] | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.lms.channel.toLowerCase(), roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.lms.channelOffline : t.lms.channelFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!channels) return { kind: 'loading' };
  if (channels.length === 0) {
    return { kind: 'empty', what: t.lms.noChannels, action: t.lms.refresh, onAction: onRetry, note: t.lms.noChannelsLead };
  }
  return { kind: 'ready' };
}
