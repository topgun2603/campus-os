'use client';

/**
 * A feed for learners (S4-PUB-19): reviews on a course page, doubts in the
 * player. Same list contract, same state in the URL and same TanStack Query
 * as <DataTable>, but drawn as items that grow by "Show more" rather than as
 * numbered pages - nobody reads reviews by jumping to page 7.
 *
 * The page draws its own filters (chips, a sort) from `controls`, so a feed
 * looks like the page it sits on; this owns the items, the states and the
 * "Show more".
 */
import { motion } from 'framer-motion';
import { CloudOff, Inbox, RotateCcw, SearchX, TriangleAlert } from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { Button } from '../ui/button.tsx';
import { Spinner } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { firstPage, isFiltered, type ListSpec } from './list-state.ts';
import { tableStrings, type TableStrings } from './table-strings.ts';
import { ListError, useFeed, useListState, type ListControls, type Page } from './use-list.ts';

export interface DataListProps<T, P extends Page<T>> {
  id: string;
  url: string;
  spec: ListSpec;
  label: string;
  itemKey: (item: T) => string;
  item: (item: T) => ReactNode;
  /** The filters, sort and anything above the items, drawn by the page. */
  head?: ((controls: ListControls, first: P | undefined) => ReactNode) | undefined;
  empty: { title: string; body: string; action?: ReactNode };
  /** A loading item in the final item's shape. */
  skeleton?: ReactNode;
  t?: Partial<TableStrings> | undefined;
}

export type FeedStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; updating: boolean; more: boolean; loadingMore: boolean }
  | { kind: 'error'; error: ListError['kind'] };

/** The feed with its state handed in: what a test renders. */
export function DataListView<T, P extends Page<T>>({
  label,
  itemKey,
  item,
  head,
  empty,
  skeleton,
  controls,
  status,
  pages,
  onMore,
  onRetry,
  t: given,
}: Omit<DataListProps<T, P>, 'id' | 'url' | 'spec'> & {
  controls: ListControls;
  status: FeedStatus;
  pages: P[];
  onMore?: () => void;
  onRetry?: () => void;
}) {
  const t: TableStrings = { ...tableStrings, ...given };
  const items = pages.flatMap((p) => p.items);
  const total = pages[0]?.total ?? 0;
  const filtered = isFiltered(controls.state);

  const panel = (icon: ReactNode, title: string, body: string, action: ReactNode, kind: string) => (
    <div className="grid place-items-center gap-3 rounded-card border border-dashed bg-card/60 px-6 py-12 text-center" data-state={kind}>
      <span className="grid size-12 place-items-center rounded-full bg-accent text-primary [&_svg]:size-5" aria-hidden="true">
        {icon}
      </span>
      <p className="text-base font-extrabold">{title}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{body}</p>
      {action}
    </div>
  );

  let content: ReactNode;
  if (status.kind === 'loading') {
    content = (
      <ul className="grid gap-3" aria-busy="true" data-state="loading">
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i}>
            {skeleton ?? (
              <div className="grid gap-2 rounded-card border bg-card p-5">
                <Skeleton className="h-4" width="35%" />
                <Skeleton className="h-3" width="95%" />
                <Skeleton className="h-3" width="80%" />
              </div>
            )}
          </li>
        ))}
      </ul>
    );
  } else if (status.kind === 'error') {
    content =
      status.error === 'offline'
        ? panel(<CloudOff />, t.offlineTitle, t.offlineBody, null, 'offline')
        : panel(
            <TriangleAlert />,
            t.errorTitle,
            t.errorBody,
            onRetry ? (
              <Button size="sm" variant="outline" onClick={onRetry}>
                <RotateCcw aria-hidden="true" />
                {t.retry}
              </Button>
            ) : null,
            'error',
          );
  } else if (items.length === 0) {
    content = filtered
      ? panel(
          <SearchX />,
          t.filteredTitle,
          t.filteredBody,
          <Button size="sm" variant="outline" onClick={controls.clear}>
            {t.reset}
          </Button>,
          'filtered',
        )
      : panel(<Inbox />, empty.title, empty.body, empty.action, 'empty');
  } else {
    content = (
      <>
        <ul className={`grid gap-3 transition-opacity ${status.updating ? 'opacity-60' : ''}`} aria-busy={status.updating}>
          {items.map((x, i) => (
            <motion.li
              key={itemKey(x)}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: Math.min(i % 20, 8) * 0.03 }}
            >
              {item(x)}
            </motion.li>
          ))}
        </ul>
        <div className="flex flex-col items-center gap-2 pt-2">
          <p className="text-xs tabular-nums text-muted-foreground">{t.shownOf(items.length, total)}</p>
          {status.more ? (
            <Button variant="outline" size="sm" onClick={onMore} disabled={status.loadingMore} data-part="more">
              {status.loadingMore ? <Spinner className="[&_svg]:size-4" /> : null}
              {t.more}
            </Button>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <section aria-label={label} className="grid gap-4" data-list={label}>
      {head?.(controls, pages[0])}
      {content}
    </section>
  );
}

function WiredList<T, P extends Page<T>>({ id, url, spec, ...rest }: DataListProps<T, P>) {
  const controls = useListState(spec);
  const feed = useFeed<P>(id, url, spec, controls.state);
  const pages = feed.data?.pages ?? [];
  const status: FeedStatus = feed.isError && !pages.length
    ? { kind: 'error', error: feed.error instanceof ListError ? feed.error.kind : 'server' }
    : feed.isPending
      ? { kind: 'loading' }
      : {
          kind: 'ready',
          updating: feed.isFetching && !feed.isFetchingNextPage,
          more: Boolean(feed.hasNextPage),
          loadingMore: feed.isFetchingNextPage,
        };
  return (
    <DataListView<T, P>
      {...rest}
      controls={controls}
      status={status}
      pages={pages}
      onMore={() => void feed.fetchNextPage()}
      onRetry={() => void feed.refetch()}
    />
  );
}

export function DataList<T, P extends Page<T>>(props: DataListProps<T, P>) {
  const { id: _id, url: _url, spec, ...rest } = props;
  const noop = () => undefined;
  const fallback = (
    <DataListView<T, P>
      {...rest}
      controls={{
        state: firstPage(spec),
        typed: '',
        setTyped: noop,
        setPage: noop,
        setPageSize: noop,
        setSort: noop,
        setFilter: noop,
        setFilters: noop,
        clear: noop,
      }}
      status={{ kind: 'loading' }}
      pages={[]}
    />
  );
  return (
    <Suspense fallback={fallback}>
      <WiredList<T, P> {...props} />
    </Suspense>
  );
}
