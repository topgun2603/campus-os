import { CloudOff, FileQuestion, Inbox, Lock, LogIn, RotateCcw, ShieldAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { Button } from './button.tsx';

/**
 * The screen states every data screen ships (CLAUDE.md: loading, empty,
 * offline, error, no-permission) - plus a session that ended and a page that
 * is not there. Loading is each screen's own skeleton, in its final layout;
 * the rest are drawn here, so every screen says them the same way.
 */
export type StateKind = 'empty' | 'offline' | 'error' | 'forbidden' | 'expired' | 'notFound' | 'busy';

const LOOK: Record<StateKind, { Icon: LucideIcon; ring: string; title: string; body: string }> = {
  empty: {
    Icon: Inbox,
    ring: 'bg-accent text-primary',
    title: 'Nothing here yet',
    body: 'When there is, it will be waiting for you here.',
  },
  offline: {
    Icon: CloudOff,
    ring: 'bg-[color-mix(in_oklab,var(--warning)_14%,white)] text-[color-mix(in_oklab,var(--warning)_78%,black)]',
    title: 'You are offline',
    body: 'Check your connection. This page loads again by itself as soon as you are back.',
  },
  error: {
    Icon: TriangleAlert,
    ring: 'bg-destructive/[0.08] text-destructive',
    title: 'This did not load',
    body: 'Something went wrong on our side, not yours. Try again in a moment.',
  },
  busy: {
    Icon: TriangleAlert,
    ring: 'bg-[color-mix(in_oklab,var(--warning)_14%,white)] text-[color-mix(in_oklab,var(--warning)_78%,black)]',
    title: 'A lot of requests at once',
    body: 'Give it a minute, then try again.',
  },
  forbidden: {
    Icon: Lock,
    ring: 'bg-ink text-white',
    title: 'This account is not a seller account',
    body: 'You are signed in, but this account does not open the vendor portal. Sign in with the account your business registered, or ask your owner to add you.',
  },
  expired: {
    Icon: LogIn,
    ring: 'bg-accent text-primary',
    title: 'Your session has ended',
    body: 'For your security, sessions end after a while. Sign in again to pick up where you left off.',
  },
  notFound: {
    Icon: FileQuestion,
    ring: 'bg-accent text-primary',
    title: 'That page is not here',
    body: 'The link may be old, or the page has moved.',
  },
};

export function StateView({
  kind,
  title,
  body,
  action,
  onRetry,
  className,
  compact = false,
}: {
  kind: StateKind;
  title?: string;
  body?: ReactNode;
  action?: ReactNode;
  onRetry?: (() => void) | undefined;
  className?: string;
  compact?: boolean;
}) {
  const look = LOOK[kind];
  const Icon = kind === 'forbidden' ? ShieldAlert : look.Icon;
  return (
    <div
      data-state={kind === 'forbidden' ? 'no-permission' : kind}
      role={kind === 'error' ? 'alert' : 'status'}
      className={cn('grid place-items-center text-center', compact ? 'gap-2.5 px-5 py-10' : 'gap-3 px-6 py-16 sm:py-20', className)}
    >
      <span className="relative grid place-items-center" aria-hidden="true">
        <span className="absolute size-24 rounded-full bg-accent/40" />
        <span className="absolute size-[4.5rem] rounded-full bg-accent/70" />
        <span className={cn('relative grid size-14 place-items-center rounded-2xl shadow-soft [&_svg]:size-6', look.ring)}>
          <Icon />
        </span>
      </span>
      <p className={cn('mt-5 font-semibold tracking-[-0.015em] text-foreground', compact ? 'text-base' : 'text-xl')}>{title ?? look.title}</p>
      <div className="max-w-md text-pretty text-[15px] leading-relaxed text-muted-foreground">{body ?? look.body}</div>
      {action || onRetry ? (
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {onRetry ? (
            <Button variant="outline" onClick={onRetry}>
              <RotateCcw aria-hidden="true" />
              Try again
            </Button>
          ) : null}
          {action}
        </div>
      ) : null}
    </div>
  );
}

/** The state for an API error word. */
export function stateOf(error: string | null | undefined): StateKind {
  switch (error) {
    case 'offline':
      return 'offline';
    case 'forbidden':
      return 'forbidden';
    case 'expired':
      return 'expired';
    case 'notFound':
      return 'notFound';
    case 'busy':
      return 'busy';
    default:
      return 'error';
  }
}
