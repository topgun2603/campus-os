import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FileText, Library, Package, PlayCircle, Search, ListChecks } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, Input } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { LmsError, type ContentItem, type ContentPage, type LmsSource, type Visibility } from './lms.source.js';

/**
 * The content library: the left half of Smart LMS.
 *
 * The tabs are the handoff's - All, Network, School, Premium - which is who an
 * item is shared with rather than what kind of thing it is. They filter on the
 * server (S3-API-03's `visibility`), because a tab that filtered one page of
 * the library would draw a page and report a total it never showed.
 *
 * What a reader may see is the API's answer, not this file's: a parent holds R
 * and is sent approved content only, a teacher holds W and is also sent what
 * is waiting for review - which is why an item can carry "Awaiting review"
 * here without the panel ever asking which role it is talking to.
 */
export const LIBRARY_PAGE_SIZE = 12;

export type LibraryTab = 'all' | Visibility;
export const LIBRARY_TABS: readonly LibraryTab[] = ['all', 'network', 'school', 'premium'];

export function LibraryPanel({ source }: { source: LmsSource }) {
  const t = useStrings();
  const { user } = useTenant();
  const [tab, setTab] = useState<LibraryTab>('all');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [listed, setListed] = useState<ContentPage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);

  // Typing is not a request per key.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [text]);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setListed(null);
    source
      .library({
        visibility: tab === 'all' ? undefined : tab,
        q: q || undefined,
        page,
        pageSize: LIBRARY_PAGE_SIZE,
      })
      .then((result) => {
        if (mine !== token.current) return;
        setListed(result);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setFailure(error instanceof LmsError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source, tab, q, page]);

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

  const status = libraryStatus({
    t,
    listed,
    failure,
    offline,
    tab,
    q,
    roles: user.roles,
    onRetry: load,
    onShowAll: () => {
      setTab('all');
      setText('');
      setQ('');
      setPage(1);
    },
  });

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-panel="library">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>{t.lms.library}</CardTitle>
        <LibraryTabs
          tab={tab}
          t={t}
          onSelect={(next) => {
            setTab(next);
            setPage(1);
          }}
        />
      </header>

      <label className="relative">
        <span className="sr-only">{t.lms.search}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t.lms.search}
          className="w-full rounded-pill pl-9"
        />
      </label>

      <Screen
        status={status}
        {...(offline && listed && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<LibrarySkeleton />}
      >
        {listed ? (
          <>
            <ul className={GRID} aria-label={t.lms.library}>
              {listed.items.map((item, index) => (
                <motion.li
                  key={item.id}
                  className="min-w-0"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, delay: index * 0.02, ease: [0.22, 1, 0.36, 1] }}
                >
                  <ContentCard item={item} t={t} />
                </motion.li>
              ))}
            </ul>
            <LibraryPager page={listed} t={t} onPage={setPage} />
          </>
        ) : null}
      </Screen>
    </Card>
  );
}

const GRID = 'm-0 grid list-none grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-[var(--cos-space-tight)] p-0';

const CARD =
  'flex h-full flex-col gap-2 rounded-inner border border-border bg-card p-[var(--cos-space-base)] ' +
  'transition-colors hover:border-primary';

/** The four tabs, with the marker travelling between them. */
export function LibraryTabs({
  tab,
  t,
  onSelect,
}: {
  tab: LibraryTab;
  t: Strings;
  onSelect: (tab: LibraryTab) => void;
}) {
  return (
    <div
      role="group"
      aria-label={t.lms.tabsLabel}
      className="flex items-center gap-1 rounded-pill border border-border bg-background p-1"
    >
      {LIBRARY_TABS.map((key) => {
        const on = key === tab;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            data-tab={key}
            onClick={() => onSelect(key)}
            className={cn(
              'relative h-7 cursor-pointer rounded-pill border-0 bg-transparent px-3 text-meta font-semibold',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              on ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {on ? (
              <motion.span
                layoutId="lms-tab-marker"
                data-part="tab-marker"
                className="absolute inset-0 rounded-pill bg-primary"
                transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
                aria-hidden="true"
              />
            ) : null}
            <span className="relative">{t.lms.tabs[key]}</span>
          </button>
        );
      })}
    </div>
  );
}

const KIND_ICON = {
  video: PlayCircle,
  notes: FileText,
  question_bank: ListChecks,
  pack: Package,
  checkpoint: Library,
  text: FileText,
  quiz: ListChecks,
  assignment: FileText,
} as const;

const VISIBILITY_TONE = { network: 'paid', school: 'read', premium: 'pending' } as const;

/** One item: what it is, what it is called, whose it is, and who may see it. */
export function ContentCard({ item, t }: { item: ContentItem; t: Strings }) {
  const Icon = KIND_ICON[item.kind];
  const meta = [
    item.authorName ?? null,
    item.durationSeconds ? t.lms.minutes(Math.max(1, Math.round(item.durationSeconds / 60))) : null,
    item.language && item.language !== 'en' ? item.language.toUpperCase() : null,
  ].filter(Boolean);

  return (
    <article className={CARD} data-content={item.id} data-kind={item.kind}>
      <span className="flex items-center gap-1.5 text-label font-bold uppercase tracking-label text-muted-foreground">
        <Icon aria-hidden="true" className="size-3.5" />
        {t.lms.kinds[item.kind]}
      </span>
      <span className="text-row-title font-semibold leading-snug text-foreground">{item.title}</span>
      {meta.length ? <span className="text-meta text-muted-foreground">{meta.join(' · ')}</span> : null}
      <span className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
        <Badge tone={VISIBILITY_TONE[item.visibility]} data-part="visibility">
          {t.lms.visibility[item.visibility]}
        </Badge>
        {item.origin === 'ai' ? <Badge tone="selected">{t.lms.aiNotes}</Badge> : null}
        {/* Only an unusual status gets a badge: approved is the ordinary case. */}
        {item.schoolReviewState === 'pending' ? (
          <Badge tone="pending" data-part="review">
            {t.lms.awaitingReview}
          </Badge>
        ) : item.schoolReviewState === 'rejected' ? (
          <Badge tone="highRisk" data-part="review">
            {t.lms.turnedDown}
          </Badge>
        ) : null}
      </span>
    </article>
  );
}

function LibraryPager({ page, t, onPage }: { page: ContentPage; t: Strings; onPage: (n: number) => void }) {
  if (page.total <= page.pageSize) return null;
  const from = (page.page - 1) * page.pageSize + 1;
  const to = Math.min(page.total, from + page.items.length - 1);
  return (
    <nav className="flex items-center justify-between gap-3 pt-[var(--cos-space-tight)]" aria-label={t.lms.library}>
      <span className="text-meta text-muted-foreground tabular-nums">{t.lms.shown(from, to, page.total)}</span>
      <span className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={page.page <= 1} onClick={() => onPage(page.page - 1)}>
          {t.lms.previous}
        </Button>
        <Button variant="secondary" size="sm" disabled={to >= page.total} onClick={() => onPage(page.page + 1)}>
          {t.lms.next}
        </Button>
      </span>
    </nav>
  );
}

/** The grid it stands in for: the same cards, the same three lines and badge row. */
export function LibrarySkeleton({ count = 6 }: { count?: number }) {
  return (
    <ul className={GRID} aria-hidden="true" data-skeleton="library">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="min-w-0">
          <div className={CARD}>
            <Skeleton width={64} height={10} />
            <Skeleton width={`${78 - (i % 3) * 12}%`} height={14} />
            <Skeleton width="46%" height={11} />
            <span className="mt-auto pt-1">
              <Skeleton width={72} height={18} />
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Which of the five states the library is in. Exported so each can be held in a test. */
export function libraryStatus({
  t,
  listed,
  failure,
  offline,
  tab,
  q,
  roles,
  onRetry,
  onShowAll,
}: {
  t: Strings;
  listed: ContentPage | null;
  failure: number | null;
  offline: boolean;
  tab: LibraryTab;
  q: string;
  roles: readonly string[];
  onRetry: () => void;
  onShowAll: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return {
        kind: 'noPermission',
        module: t.lms.libraryModule,
        roles: [...roles],
        // The API records the refusal when it refuses; there is nothing left
        // for the console to send.
        onRefused: () => undefined,
      };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.lms.libraryOffline : t.lms.libraryFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!listed) return { kind: 'loading' };
  if (listed.items.length === 0) {
    if (q) return { kind: 'empty', what: t.lms.searchEmpty(q), action: t.lms.showAll, onAction: onShowAll };
    if (tab !== 'all') {
      return { kind: 'empty', what: t.lms.tabEmpty(t.lms.tabs[tab]), action: t.lms.showAll, onAction: onShowAll };
    }
    return {
      kind: 'empty',
      what: t.lms.libraryEmpty,
      action: t.lms.refresh,
      onAction: onRetry,
      note: t.lms.libraryEmptyLead,
    };
  }
  return { kind: 'ready' };
}

/** `=== false`: a renderer with no browser is not offline. */
export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}
