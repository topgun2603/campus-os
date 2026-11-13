import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, CheckCheck, ChevronRight } from 'lucide-react';
import { Popover } from '../ui/popover.js';
import { Skeleton } from '../ui/skeleton.js';
import { cn } from '../lib/cn.js';
import { useGo } from '../lib/go.js';
import { useStrings } from '../i18n/context.js';
import { useModules } from './modules-context.js';
import type { MyNotice, NoticeSource } from './notices.source.js';

const SPRING = { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 } as const;
/**
 * A fallback only (S4-WEB-74): new notices arrive on the stream the moment they are
 * written, so this slow check just covers a stream that is down or refused. It was
 * 15 s (S4-WEB-73) when polling was all there was.
 */
export const POLL_MS = 150_000;

/**
 * Where a notice goes when it is pressed, or null for one that is only read.
 * A support ticket opens on the platform's desk for an operator and on the
 * school's own support screen for everyone else.
 */
export function noticeTarget(notice: Pick<MyNotice, 'aboutType' | 'aboutId'>, operator: boolean): string | null {
  if (notice.aboutType === 'support_ticket' && notice.aboutId) {
    return `${operator ? '/platform/support' : '/support'}?ticket=${notice.aboutId}`;
  }
  return null;
}

/**
 * The header bell (S4-WEB-20, S4-WEB-70): a popover holding the approvals and
 * health checks waiting on this person - one row linking to where they are
 * decided, not a second copy of them - and the person's own notices, such as a
 * support ticket answered. Without a notice source it is the approvals row alone.
 *
 * The badge is unread notices plus `alerts.count`. A `count` of null is "could
 * not be checked": it adds nothing, and with no unread notices either the bell
 * draws no badge rather than a zero.
 */
export function NoticesBell({
  alerts,
  source,
  go: goTo,
}: {
  alerts: { count: number | null; to: string; health?: number | null };
  source?: NoticeSource | undefined;
  /** Moving to another screen; the router's by default. */
  go?: ((to: string) => void) | undefined;
}) {
  const t = useStrings();
  const routerGo = useGo();
  const go = goTo ?? routerGo;
  const modules = useModules();
  const operator = modules?.modules.some((m) => m.key === 'platform_support') ?? false;

  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<MyNotice[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [unmarked, setUnmarked] = useState(false);
  const live = useRef(true);
  const token = useRef(0);

  const load = useCallback(() => {
    if (!source) return;
    const mine = ++token.current;
    source.list().then(
      (items) => {
        if (live.current && mine === token.current) {
          setNotices(items);
          setFailed(false);
        }
      },
      () => {
        if (live.current && mine === token.current) setFailed(true);
      },
    );
  }, [source]);

  useEffect(() => {
    live.current = true;
    load();
    const timer = setInterval(() => {
      if (globalThis.document?.visibilityState !== 'hidden') load();
    }, POLL_MS);
    // Coming back to the tab checks at once rather than at the next tick.
    const back = () => {
      if (globalThis.document?.visibilityState !== 'hidden') load();
    };
    globalThis.window?.addEventListener('focus', back);
    globalThis.document?.addEventListener('visibilitychange', back);
    const unsubscribe = source?.subscribe?.(load);
    return () => {
      live.current = false;
      unsubscribe?.();
      clearInterval(timer);
      globalThis.window?.removeEventListener('focus', back);
      globalThis.document?.removeEventListener('visibilitychange', back);
    };
  }, [load, source]);

  const unread = notices?.filter((n) => n.readAt === null).length ?? 0;
  const approvals = alerts.count;
  const total = approvals === null && unread === 0 ? null : (approvals ?? 0) + unread;
  const label =
    total === null
      ? t.look.notificationsUnknown
      : total > 0
        ? approvals && approvals > 0 && unread === 0
          ? t.look.notificationsWaiting(approvals)
          : unread > 0 && !(approvals && approvals > 0)
            ? t.look.noticesUnread(unread)
            : `${t.look.notificationsWaiting(approvals ?? 0)}, ${t.look.noticesUnread(unread)}`
        : t.look.notificationsNone;

  const openPanel = (next: boolean) => {
    setOpen(next);
    if (next) {
      setUnmarked(false);
      load();
    }
  };

  const markRead = async (ids?: string[]): Promise<boolean> => {
    if (!source) return false;
    try {
      const updated = await source.read(ids);
      if (live.current) {
        token.current += 1;
        setNotices(updated);
        setUnmarked(false);
      }
      return true;
    } catch {
      if (live.current) setUnmarked(true);
      return false;
    }
  };

  const press = async (notice: MyNotice) => {
    if (notice.readAt === null && !(await markRead([notice.id]))) return;
    const to = noticeTarget(notice, operator);
    if (to) {
      setOpen(false);
      go(to);
    }
  };

  const approvalsRow =
    approvals !== null && approvals > 0
      ? alerts.health && alerts.health > 0
        ? t.look.noticesHealthDown
        : t.look.notificationsWaiting(approvals)
      : null;

  return (
    <div className="relative flex-none" data-part="notices">
      <Popover
        open={open}
        onOpenChange={openPanel}
        align="end"
        label={t.look.notifications}
        className="w-[min(380px,calc(100vw-2rem))] p-0"
        trigger={(props) => (
          <button
            {...props}
            type="button"
            className="header-bell"
            aria-label={`${t.look.notifications}: ${label}`}
            aria-haspopup="dialog"
            title={label}
            data-part="bell"
            onClick={() => openPanel(!open)}
          >
            <Bell aria-hidden="true" />
            <AnimatePresence initial={false}>
              {total !== null && total > 0 ? (
                <motion.span
                  key="badge"
                  className="header-bell-badge"
                  aria-hidden="true"
                  initial={{ scale: 0.4 }}
                  animate={{ scale: 1 }}
                  exit={{ scale: 0.4, opacity: 0 }}
                  transition={SPRING}
                >
                  {total > 99 ? '99+' : total}
                </motion.span>
              ) : null}
            </AnimatePresence>
          </button>
        )}
      >
        <div className="flex max-h-[min(520px,calc(100vh-6rem))] flex-col" data-part="notices-panel">
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
            <h2 className="m-0 text-sm font-semibold text-foreground">{t.look.notifications}</h2>
            <button
              type="button"
              data-part="mark-all"
              disabled={unread === 0}
              onClick={() => void markRead()}
              className="inline-flex items-center gap-1 rounded-chip px-2 py-1 text-xs font-medium text-primary hover:bg-muted disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-transparent"
            >
              <CheckCheck className="size-3.5" aria-hidden="true" />
              {t.look.noticesMarkAll}
            </button>
          </div>

          {approvalsRow ? (
            <button
              type="button"
              data-part="approvals-row"
              onClick={() => {
                setOpen(false);
                go(alerts.to);
              }}
              className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-left text-sm font-medium text-foreground hover:bg-muted"
            >
              {approvalsRow}
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </button>
          ) : null}

          {unmarked ? (
            <p role="alert" data-part="not-marked" className="m-0 border-b border-border bg-muted px-3 py-2 text-xs text-destructive">
              {t.look.noticesNotMarked}
            </p>
          ) : null}

          <div className="min-h-0 flex-1 overflow-y-auto" data-part="notice-list">
            {!source ? null : notices === null && !failed ? (
              <div className="flex flex-col gap-3 p-3" role="status" aria-label={t.look.noticesLoading} data-part="notices-loading">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex flex-col gap-1.5">
                    <Skeleton width="55%" height={12} />
                    <Skeleton width="90%" height={11} />
                  </div>
                ))}
              </div>
            ) : failed && notices === null ? (
              <div className="flex flex-col items-start gap-2 p-3 text-sm" role="alert" data-part="notices-error">
                <span className="text-foreground">{t.look.noticesFailed}</span>
                <button
                  type="button"
                  data-part="retry"
                  onClick={() => {
                    setFailed(false);
                    load();
                  }}
                  className="rounded-chip border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
                >
                  {t.look.noticesRetry}
                </button>
              </div>
            ) : notices && notices.length === 0 ? (
              <p className="m-0 p-6 text-center text-sm text-muted-foreground" data-part="notices-empty">
                {t.look.noticesCaughtUp}
              </p>
            ) : (
              <ul className="m-0 flex list-none flex-col p-0">
                {(notices ?? []).map((n) => (
                  <li key={n.id} data-notice={n.id} data-unread={n.readAt === null ? 'true' : 'false'}>
                    <button
                      type="button"
                      onClick={() => void press(n)}
                      className="flex w-full items-start gap-2 border-b border-border px-3 py-2.5 text-left last:border-b-0 hover:bg-muted"
                    >
                      <span
                        aria-hidden="true"
                        className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.readAt === null ? 'bg-primary' : 'bg-transparent')}
                      />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        {n.readAt === null ? <span className="sr-only">{t.look.noticesUnreadMark}: </span> : null}
                        <span className={cn('text-sm text-foreground', n.readAt === null ? 'font-semibold' : 'font-normal')}>
                          {n.title}
                        </span>
                        <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>
                        <span className="text-[11px] text-muted-foreground">{ago(t, n.createdAt)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Popover>
    </div>
  );
}

function ago(t: ReturnType<typeof useStrings>, iso: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  return t.look.noticesAgo(Number.isFinite(minutes) ? minutes : 0);
}
