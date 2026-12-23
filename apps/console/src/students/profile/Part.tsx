import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Lock, RotateCw, WifiOff } from 'lucide-react';
import { Button, Card, Skeleton } from '../../ui/index.js';
import { useLanguage, useStrings } from '../../i18n/context.js';
import { statusOf } from './profile.source.js';

/**
 * One part of the profile: one endpoint, its own five states.
 *
 * The profile is a dozen reads behind as many permission cells, and the page
 * must never break because one of them is refused. So each part asks for its
 * own data when it is first drawn - which, inside a tab, is when the tab is
 * opened - and draws loading, empty, offline, failed and refused inside its
 * own card. A refusal is a calm line, not the screen-wide no-permission state:
 * the reader may open this child, just not this part of them.
 */

/**
 * The reads already made on this page, shared between the header and the tabs.
 *
 * The header's three figures and the Overview read the same endpoints the tabs
 * do; without this, opening Attendance after the header has its rate would
 * ask the server the same question twice. A failure is forgotten, so Try
 * again asks afresh.
 */
export type ReadCache = <T>(key: string, load: () => Promise<T>) => Promise<T>;

export function makeReadCache(): ReadCache {
  const held = new Map<string, Promise<unknown>>();
  return <T,>(key: string, load: () => Promise<T>): Promise<T> => {
    const found = held.get(key) as Promise<T> | undefined;
    if (found) return found;
    const pending = load();
    held.set(key, pending);
    pending.catch(() => held.delete(key));
    return pending;
  };
}

const CacheContext = createContext<ReadCache | null>(null);
export const ReadCacheProvider = CacheContext.Provider;

export type ReadState<T> =
  | { kind: 'loading' }
  | { kind: 'ready'; value: T }
  | { kind: 'denied' }
  | { kind: 'offline' }
  | { kind: 'failed' };

/** Reads once per key through the page's cache; `retry` asks again. */
export function useRead<T>(key: string, load: () => Promise<T>): [ReadState<T>, () => void] {
  const cache = useContext(CacheContext);
  const [state, setState] = useState<ReadState<T>>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState({ kind: 'loading' });
    (cache ? cache(key, load) : load())
      .then((value) => {
        if (live) setState({ kind: 'ready', value });
      })
      .catch((error: unknown) => {
        if (!live) return;
        const status = statusOf(error);
        const offline = status === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false);
        setState({ kind: status === 403 ? 'denied' : offline ? 'offline' : 'failed' });
      });
    return () => {
      live = false;
    };
    // `load` is a fresh closure every render; the key names what it reads.
  }, [cache, key, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return [state, retry];
}

export function Part<T>({
  id,
  title,
  readKey,
  load,
  isEmpty,
  empty,
  rows = 3,
  action,
  children,
}: {
  /** `data-part`, for a test and for a reader of the DOM. */
  id: string;
  title: string;
  readKey: string;
  load: () => Promise<T>;
  isEmpty?: (value: T) => boolean;
  /** The school's words for nothing here. */
  empty: string;
  /** How many lines the skeleton draws, so nothing shifts when data lands. */
  rows?: number;
  /** Something to do with the whole part, beside its title; shown once it has loaded something. */
  action?: (value: T) => ReactNode;
  children: (value: T) => ReactNode;
}) {
  const t = useStrings();
  const [state, retry] = useRead(readKey, load);
  const shown = state.kind === 'ready' && isEmpty?.(state.value) ? 'empty' : state.kind;

  return (
    <Card className="flex flex-col gap-3" data-part={id} data-state={shown} aria-busy={state.kind === 'loading'}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 text-card-title font-bold">{title}</h2>
        {action && shown === 'ready' && state.kind === 'ready' ? action(state.value) : null}
      </div>
      {state.kind === 'loading' ? (
        <div className="flex flex-col gap-2" aria-label={t.profile.part.loading}>
          {Array.from({ length: rows }, (_, i) => (
            <Skeleton key={i} height={16} width={i % 2 ? '60%' : '85%'} />
          ))}
        </div>
      ) : state.kind === 'denied' ? (
        <p className="m-0 flex items-center gap-2 text-body text-muted-foreground" data-state="no-permission">
          <Lock className="size-4 shrink-0" aria-hidden="true" />
          {t.profile.part.denied}
        </p>
      ) : state.kind === 'offline' || state.kind === 'failed' ? (
        <div className="flex flex-wrap items-center gap-3">
          <p
            role={state.kind === 'failed' ? 'alert' : 'status'}
            className={
              state.kind === 'failed'
                ? 'm-0 text-body text-destructive'
                : 'm-0 flex items-center gap-2 text-body text-[var(--cos-state-offline-ink)]'
            }
          >
            {state.kind === 'offline' ? <WifiOff className="size-4 shrink-0" aria-hidden="true" /> : null}
            {state.kind === 'offline' ? t.profile.part.offline : t.profile.part.failed}
          </p>
          <Button variant="secondary" size="sm" onClick={retry} data-action="retry">
            <RotateCw className="size-3.5" aria-hidden="true" />
            {t.profile.retry}
          </Button>
        </div>
      ) : shown === 'empty' ? (
        <p className="m-0 text-body text-muted-foreground">{empty}</p>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          {children(state.value)}
        </motion.div>
      )}
    </Card>
  );
}

/** A label and its value, one line of a definition list. */
export function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-meta text-muted-foreground">{label}</dt>
      <dd className="m-0 text-body text-foreground">{children}</dd>
    </div>
  );
}

/** A row in a list of things: the main words, a quieter line, and a badge at the end. */
export function Row({
  main,
  sub,
  end,
  ...rest
}: {
  main: ReactNode;
  sub?: ReactNode;
  end?: ReactNode;
} & Record<`data-${string}`, string>) {
  return (
    <li className="flex items-start justify-between gap-3 border-b border-border py-2 last:border-b-0" {...rest}>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-body font-medium text-foreground">{main}</span>
        {sub ? <span className="text-meta text-muted-foreground">{sub}</span> : null}
      </span>
      {end ? <span className="flex shrink-0 items-center gap-2">{end}</span> : null}
    </li>
  );
}

export function Rows({ children }: { children: ReactNode }) {
  return <ul className="m-0 flex list-none flex-col p-0">{children}</ul>;
}

/** A day in the reader's language; a bare ISO day is a calendar day, read in UTC. */
export function useDay(): (iso: string | null | undefined) => string {
  const locale = useLanguage()?.locale ?? 'en';
  return (iso) => {
    if (!iso) return '';
    const when = iso.length === 10 ? new Date(`${iso}T00:00:00Z`) : new Date(iso);
    return when.toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      ...(iso.length === 10 ? { timeZone: 'UTC' } : {}),
    });
  };
}
