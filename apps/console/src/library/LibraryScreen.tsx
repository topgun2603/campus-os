import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Input, Label, Select } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { GoLink } from '../lib/go.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { isOverdue, paise, shelfCopy, titleStanding } from './library.js';
import { LibraryError } from './library.source.js';
import { LibraryUpkeep, type UpkeepDialog } from './LibraryDialogs.js';
import type {
  HoldFilter,
  HoldView,
  LibrarySnapshot,
  LibrarySource,
  LoanFilter,
  LoanView,
  Pupil,
  StaffPerson,
  TitleView,
} from './library.source.js';
import { HoldsPanel } from './HoldsPanel.js';
import { ReportsPanel } from './ReportsPanel.js';
import { StockCheckPanel } from './StockCheckPanel.js';
import type { LibraryReportsSource } from './library-reports.source.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.js';
import { BarChart3, ClipboardList, Pencil, ScanLine } from 'lucide-react';
import { saveFile } from '../careers/careers.format.js';
import {
  Cover,
  Figures,
  PanelSwitch,
  QuickActions,
  SearchField,
  ShelfFilters,
  ShelfMeter,
  TakeBackDialog,
  type QuickActionKey,
  type ShelfFilter,
  type SidePanel,
} from './LibraryLook.js';

/**
 * /library: the catalogue, issue and return and overdue fines (S4-WEB-03). The
 * console's half of S4-API-01. Non-book stock moved to /inventory (S4-WEB-36).
 *
 * Reading is `library` R and writing is W (A to waive a fine) - a grant, never a
 * role name. The screen offers the controls to W and A and shows whatever the API
 * still refuses - a campus the grant does not reach, a copy already out - in the
 * API's own words. The API remains the boundary.
 *
 * Fines are money, in paise, and they are only ever recorded here as a due for the
 * school's own counter. Nothing on this screen takes a payment.
 */
const MODULE = 'library';
/** The staff register's module: staff are only searched by someone who may read it. */
const SEARCH_DELAY_MS = 250;
const ease = [0.22, 1, 0.36, 1] as const;

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** What to say about a refused or failed write. The API's sentence wins; it names the mistake. */
export function writeFailure(t: Strings, error: unknown): string {
  if (error instanceof LibraryError) {
    if (error.status === 0) return t.library.offlineWrite;
    if (error.said) return error.said;
  }
  return t.library.actionFailed;
}

/** Which of the five states the screen is in. Offline is the banner above, not a state. */
export function libraryStatus({
  t,
  snapshot,
  failure,
  offline,
  roles,
  searching,
  onRetry,
}: {
  t: Strings;
  snapshot: LibrarySnapshot | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  /** Whether a search is narrowing the catalogue: an empty answer to it is not an empty library. */
  searching: boolean;
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.library.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.library.offline : t.library.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!snapshot) return { kind: 'loading' };
  const nothingAtAll =
    !searching && snapshot.titles.total === 0 && snapshot.loans.total === 0;
  if (nothingAtAll) {
    return { kind: 'empty', what: t.library.empty, action: t.library.refresh, onAction: onRetry, note: t.library.emptyLead };
  }
  return { kind: 'ready' };
}

/** The strongest level held on library; undefined with no modules context, null without the module. */
export function useLibraryLevel(): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === MODULE)?.level ?? null;
}

/** Whether to point at Inventory: the person reads it, or nobody has said which modules they reach. */
function useInventoryLink(): boolean {
  const modules = useModules();
  return !modules || modules.modules.some((m) => m.key === 'inventory');
}

/** The screen's three tabs (S4-WEB-147): the counter, the reports, the stock check. */
type LibraryTab = 'desk' | 'reports' | 'stock';
const isLibraryTab = (v: string): v is LibraryTab => v === 'desk' || v === 'reports' || v === 'stock';

/** Titles in view after the on-the-shelf filter, which narrows the page already read. */
export function shelved(titles: readonly TitleView[], filter: ShelfFilter): TitleView[] {
  if (filter === 'all') return [...titles];
  return titles.filter((title) => (filter === 'available' ? title.availableCount > 0 : titleStanding(title) === 'allOut'));
}

export function LibraryScreen({
  source,
  reports,
  save = saveFile,
}: {
  source: LibrarySource;
  /** The reports and stock check. Without it the screen is the desk alone. */
  reports?: LibraryReportsSource | undefined;
  /** Where a downloaded file goes; a test passes its own. */
  save?: (blob: Blob, name: string) => void;
}) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const level = useLibraryLevel();
  const inventoryLink = useInventoryLink();
  /** Whether to offer the controls at all. No modules context shows them and lets the API decide. */
  const mayWrite = level === undefined || level === 'W' || level === 'A';
  const mayWaive = level === undefined || level === 'A';

  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LoanFilter>('open');
  /** The counter open on a title: issuing a copy, or a hold when every copy is out. */
  const [counter, setCounter] = useState<{ titleId: string; mode: CounterMode } | null>(null);
  const [holdFilter, setHoldFilter] = useState<HoldFilter>('active');
  const [notice, setNotice] = useState<string | null>(null);
  const [upkeep, setUpkeep] = useState<UpkeepDialog | null>(null);
  const [tab, setTab] = useState<LibraryTab>('desk');
  /** Loans or holds beside the catalogue (S4-WEB-149). */
  const [side, setSide] = useState<SidePanel>('loans');
  const [shelf, setShelf] = useState<ShelfFilter>('all');
  /** The finders the quick actions open: a book to issue, a book to take back. */
  const [finder, setFinder] = useState<'issue' | 'take-back' | null>(null);
  const [running, setRunning] = useState<QuickActionKey | null>(null);
  const sideRef = useRef<HTMLDivElement | null>(null);

  // What the next read should ask for, without making `read` change on every keystroke.
  const asked = useRef<{ query: string; filter: LoanFilter; holds: HoldFilter }>({ query: '', filter: 'open', holds: 'active' });
  asked.current = { query, filter, holds: holdFilter };
  const token = useRef(0);

  const read = useCallback(
    (quiet: boolean) => {
      const mine = ++token.current;
      if (!quiet) {
        setFailure(null);
        setSnapshot(null);
      }
      return source
        .read({ q: asked.current.query, loans: asked.current.filter })
        .then(async (next) => {
          if (mine !== token.current) return;
          // read() brings the active holds; a counter looking at another view keeps it.
          const view = asked.current.holds;
          const holds = view === 'active' ? next.holds : await source.holds(view).catch(() => next.holds);
          if (mine !== token.current) return;
          setSnapshot({ ...next, holds });
          setLoadedAt(new Date());
        })
        .catch((error: unknown) => {
          if (mine !== token.current) return;
          // A re-read after a change that fails leaves what is on screen alone.
          if (quiet) return;
          setFailure(error instanceof LibraryError ? error.status : 0);
          setOffline(isOffline());
        });
    },
    [source],
  );
  const load = useCallback(() => void read(false), [read]);
  useEffect(load, [load]);

  // The search box narrows the catalogue after a short pause; the rest of the screen stays put.
  //
  // Only a query that differs from the last one asked for reads. This was a
  // first-run flag, and StrictMode runs a mount's effects twice: the second run
  // found the flag spent, searched for '' 250ms later and took the token, so a
  // first read slower than that was thrown away and the skeleton never left.
  const searched = useRef('');
  useEffect(() => {
    if (query === searched.current) return undefined;
    const timer = setTimeout(() => {
      searched.current = query;
      const mine = ++token.current;
      source
        .titles(query)
        .then((titles) => {
          if (mine === token.current) setSnapshot((s) => (s ? { ...s, titles } : s));
        })
        .catch(() => undefined);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query, source]);

  const changeHoldFilter = (next: HoldFilter) => {
    setHoldFilter(next);
    const mine = ++token.current;
    source
      .holds(next)
      .then((holds) => {
        if (mine === token.current) setSnapshot((s) => (s ? { ...s, holds } : s));
      })
      .catch(() => undefined);
  };

  const changeFilter = (next: LoanFilter) => {
    setFilter(next);
    const mine = ++token.current;
    source
      .loans(next)
      .then((loans) => {
        if (mine === token.current) setSnapshot((s) => (s ? { ...s, loans } : s));
      })
      .catch(() => undefined);
  };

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
    snapshot,
    failure,
    offline,
    roles: user.roles,
    searching: query.trim() !== '',
    onRetry: load,
  });
  const write = mayWrite && !offline;
  /** After a change the server's numbers replace ours, so what is shown is what the next counter sees. */
  const changed = (message: string): void => {
    setNotice(message);
    void read(true);
  };

  /** A figure opens what it counts: the loans filtered to it, or the holds. */
  const showSide = (next: SidePanel, loans?: LoanFilter) => {
    setTab('desk');
    setSide(next);
    if (loans && loans !== filter) changeFilter(loans);
    sideRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const quick = (key: QuickActionKey) => {
    if (key === 'issue' || key === 'take-back') setFinder(key);
    else if (key === 'add-title') setUpkeep({ kind: 'add' });
    else if (key === 'import') setUpkeep({ kind: 'import' });
    else if (key === 'reports') setTab('reports');
    else if (key === 'stock') setTab('stock');
    else if (key === 'overdue' && reports) {
      setRunning('overdue');
      reports
        .overdueCsv()
        .then(({ blob, fileName }) => {
          save(blob, fileName);
          setNotice(t.libraryLook.downloaded);
        })
        .catch((error: unknown) => setNotice(writeFailure(t, error) === t.library.actionFailed ? t.libraryLook.downloadFailed : writeFailure(t, error)))
        .finally(() => setRunning(null));
    }
  };
  const holdCount = snapshot ? snapshot.holds.total : 0;
  const shown = snapshot ? shelved(snapshot.titles.items, shelf) : [];

  /** The desk: the counter, as it was before the tabs. */
  const deskView = (
        <Screen
          status={status}
          {...(offline && snapshot && loadedAt ? { offline: { since: loadedAt } } : {})}
          skeleton={<LibrarySkeleton />}
        >
          {snapshot ? (
            <div className="flex flex-col gap-[var(--cos-space-base)]">
              {!mayWrite ? (
                <p
                  className="m-0 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
                  data-part="read-only"
                >
                  {t.library.readOnly}
                </p>
              ) : offline ? (
                <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                  {t.library.offlineWrite}
                </p>
              ) : null}
    
              <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
                {notice}
              </p>
    
              <Figures snapshot={snapshot} t={t} onOpen={(target) => (target.kind === 'holds' ? showSide('holds') : showSide('loans', target.filter))} />

              <div className="grid items-start gap-[var(--cos-space-base)] xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,1fr)]">
                <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="catalogue">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <CardTitle>{t.library.catalogue}</CardTitle>
                      <span className="text-meta text-muted-foreground" data-part="shown">
                        {t.libraryLook.shown(shown.length, snapshot.titles.total)}
                      </span>
                    </div>
                    <ShelfFilters t={t} value={shelf} onChange={setShelf} />
                  </div>
                  <SearchField
                    id="library-search"
                    label={t.library.searchLabel}
                    value={query}
                    placeholder={t.library.searchPlaceholder}
                    onChange={setQuery}
                  />
                  {shown.length === 0 ? (
                    <p className="m-0 rounded-inner border border-dashed border-border px-3 py-6 text-center text-body text-muted-foreground" data-part="no-titles">
                      {query.trim() ? t.library.noMatches(query.trim()) : snapshot.titles.items.length > 0 ? t.libraryLook.shelfNone : t.library.empty}
                    </p>
                  ) : (
                    <ul className="m-0 flex list-none flex-col divide-y divide-border overflow-hidden rounded-inner border border-border p-0" aria-label={t.library.catalogue}>
                      {shown.map((title, index) => (
                        <motion.li
                          key={title.id}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
                          data-title={title.id}
                        >
                          <TitleRow
                            title={title}
                            t={t}
                            write={write}
                            open={counter?.titleId === title.id ? counter.mode : null}
                            source={source}
                            onOpen={(mode) => setCounter({ titleId: title.id, mode })}
                            onEdit={() => setUpkeep({ kind: 'edit', title })}
                            onCopies={() => setUpkeep({ kind: 'copies', title })}
                            onClose={() => setCounter(null)}
                            onIssued={(loan) => {
                              setCounter(null);
                              changed(t.library.issued(loan.borrower.name, loan.dueOn));
                            }}
                            onHeld={(hold) => {
                              setCounter(null);
                              changed(t.libraryHolds.held(hold.borrower.name, hold.position ?? 1));
                            }}
                          />
                        </motion.li>
                      ))}
                    </ul>
                  )}
                </Card>
    
                <div ref={sideRef} className="flex min-w-0 scroll-mt-4 flex-col gap-[var(--cos-space-base)] xl:sticky xl:top-4">
                  <PanelSwitch t={t} value={side} loans={snapshot.loans.total} holds={holdCount} onChange={setSide} />
                  <div hidden={side !== 'loans'} data-side="loans">
                  <Card pad="default" className="flex max-h-[calc(100vh-10rem)] flex-col gap-3 overflow-y-auto" data-panel="loans">
                    <div>
                      <CardTitle>{t.library.loansHeading}</CardTitle>
                      <CardDescription>{t.library.finesNote}</CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.library.loansHeading}>
                      {(['open', 'overdue', 'owed', 'returned', 'all'] as const).map((f) => (
                        <Button
                          key={f}
                          size="sm"
                          variant={filter === f ? 'default' : 'secondary'}
                          aria-pressed={filter === f}
                          data-filter={f}
                          onClick={() => changeFilter(f)}
                        >
                          {t.library.filters[f]}
                        </Button>
                      ))}
                    </div>
                    {snapshot.loans.items.length === 0 ? (
                      <p className="m-0 text-body text-muted-foreground" data-part="no-loans">
                        {filter === 'all' ? t.library.noLoans : t.library.filteredLoans}
                      </p>
                    ) : (
                      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.library.loansHeading}>
                        {snapshot.loans.items.map((loan) => (
                          <li key={loan.id} data-loan={loan.id}>
                            <LoanRow
                              loan={loan}
                              t={t}
                              locale={locale}
                              write={write}
                              waive={mayWaive && !offline}
                              source={source}
                              onChanged={changed}
                            />
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                  </div>

                  <div hidden={side !== 'holds'} data-side="holds">
                    <HoldsPanel
                      holds={snapshot.holds}
                      filter={holdFilter}
                      onFilter={changeHoldFilter}
                      t={t}
                      locale={locale}
                      write={write}
                      source={source}
                      onChanged={changed}
                    />
                  </div>
    
                  {inventoryLink ? (
                    <p className="m-0 text-body" data-part="inventory-moved">
                      <GoLink to="/inventory" className="underline" data-action="open-inventory">
                        {t.library.movedToInventory}
                      </GoLink>
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </Screen>
  );

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="library">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.library.title}</h1>
          <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.library.lead}</p>
        </div>
      </header>

      {/*
        Every option one click from the top (S4-WEB-149). The catalogue's own
        actions wait for the first read, as the header buttons did: an empty
        library is still where a first title or an import starts.
      */}
      <QuickActions t={t} write={write && snapshot !== null} reports={reports !== undefined} busy={running} onAction={quick} />

      {reports ? (
        <Tabs value={tab} onValueChange={(next) => (isLibraryTab(next) ? setTab(next) : undefined)}>
          <TabsList aria-label={t.library.title}>
            <TabsTrigger value="desk">
              <ClipboardList aria-hidden="true" className="mr-1.5 inline size-4 align-[-3px]" />
              {t.libraryReports.tabs.desk}
            </TabsTrigger>
            <TabsTrigger value="reports">
              <BarChart3 aria-hidden="true" className="mr-1.5 inline size-4 align-[-3px]" />
              {t.libraryReports.tabs.reports}
            </TabsTrigger>
            <TabsTrigger value="stock">
              <ScanLine aria-hidden="true" className="mr-1.5 inline size-4 align-[-3px]" />
              {t.libraryReports.tabs.stock}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="desk">{deskView}</TabsContent>
          <TabsContent value="reports">
            <ReportsPanel source={reports} t={t} />
          </TabsContent>
          <TabsContent value="stock">
            <StockCheckPanel source={reports} t={t} locale={locale} write={write} />
          </TabsContent>
        </Tabs>
      ) : (
        deskView
      )}
      <LibraryUpkeep
        dialog={write ? upkeep : null}
        t={t}
        source={source}
        onClose={() => setUpkeep(null)}
        onDone={(message) => {
          setUpkeep(null);
          changed(message);
        }}
      />
      <FindBookDialog
        open={write && finder === 'issue'}
        t={t}
        source={source}
        onClose={() => setFinder(null)}
        onIssued={(loan) => {
          setFinder(null);
          changed(t.library.issued(loan.borrower.name, loan.dueOn));
        }}
        onHeld={(hold) => {
          setFinder(null);
          changed(t.libraryHolds.held(hold.borrower.name, hold.position ?? 1));
        }}
      />
      <TakeBackDialog
        open={write && finder === 'take-back'}
        t={t}
        source={source}
        write={write}
        onClose={() => setFinder(null)}
        onReturned={(loan) => changed(t.library.returnedDone(loan.title))}
      />
    </div>
  );
}

/**
 * Issue a book from the top of the screen (S4-WEB-149): find the title by its
 * name, author or an accession number, then the same counter a row opens - a
 * copy and a borrower, or a place in the queue when every copy is out.
 */
function FindBookDialog({
  open,
  t,
  source,
  onClose,
  onIssued,
  onHeld,
}: {
  open: boolean;
  t: Strings;
  source: LibrarySource;
  onClose: () => void;
  onIssued: (loan: LoanView) => void;
  onHeld: (hold: HoldView) => void;
}) {
  const l = t.libraryLook;
  const [q, setQ] = useState('');
  const [found, setFound] = useState<TitleView[] | null>(null);
  const [picked, setPicked] = useState<{ title: TitleView; mode: CounterMode } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    setQ('');
    setFound(null);
    setPicked(null);
  }, [open]);
  useEffect(() => {
    if (!open || picked || q.trim().length < 2) {
      setFound(null);
      return undefined;
    }
    const timer = setTimeout(() => {
      source
        .titles(q.trim())
        .then((page) => {
          if (mounted.current) setFound(page.items);
        })
        .catch(() => {
          if (mounted.current) setFound([]);
        });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [open, q, picked, source]);

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      name="find-book"
      width={680}
      title={picked ? (picked.mode === 'hold' ? t.libraryHolds.placeHold : t.library.issue) : l.findBook}
      description={picked ? (picked.mode === 'hold' ? t.libraryHolds.holdLead(picked.title.title) : t.library.issueTitle(picked.title.title)) : l.findBookLead}
    >
      {picked ? (
        <div className="flex flex-col gap-3">
          <button type="button" className="self-start text-meta font-semibold text-primary underline" onClick={() => setPicked(null)} data-action="find-back">
            ‹ {l.back}
          </button>
          <IssuePanel mode={picked.mode} title={picked.title} t={t} source={source} onClose={onClose} onIssued={onIssued} onHeld={onHeld} />
        </div>
      ) : (
        <div className="flex flex-col gap-3" data-part="find-book">
          <SearchField id="find-book-search" label={l.findBookLabel} value={q} placeholder={l.findBookPlaceholder} onChange={setQ} autoFocus />
          {q.trim().length < 2 ? (
            <p className="m-0 text-meta text-muted-foreground">{l.typeToFind}</p>
          ) : found === null ? (
            <p className="m-0 text-meta text-muted-foreground">{t.library.searchingPupils}</p>
          ) : found.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground" data-part="find-none">
              {l.noBooks(q.trim())}
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {found.map((title) => {
                const standing = titleStanding(title);
                const lend = shelfCopy(title) !== null;
                return (
                  <li key={title.id} data-find={title.id} className="flex items-center gap-3 rounded-inner border border-border bg-card p-3">
                    <Cover title={title} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-semibold">{title.title}</span>
                      <span className="block truncate text-meta text-muted-foreground">
                        {[title.author, t.library.copies(title.availableCount, title.copyCount)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <Badge tone={STANDING_TONE[standing]}>{t.library.standing[standing]}</Badge>
                    {lend ? (
                      <Button size="sm" onClick={() => setPicked({ title, mode: 'issue' })} data-action="find-issue">
                        {l.choose}
                      </Button>
                    ) : standing === 'allOut' ? (
                      <Button size="sm" variant="secondary" onClick={() => setPicked({ title, mode: 'hold' })} data-action="find-hold">
                        {l.hold}
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </FormDialog>
  );
}

/** The same cards in grey, so nothing moves when the data lands. */
function LibrarySkeleton() {
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-part="skeleton">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Card key={i} pad="default" className="flex flex-col gap-2">
            <Skeleton width="50%" height={12} />
            <Skeleton width="40%" height={26} />
          </Card>
        ))}
      </div>
      <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
        <Card pad="default" className="flex flex-col gap-3">
          <Skeleton width="30%" height={18} />
          <Skeleton height={56} />
          <Skeleton height={56} />
          <Skeleton height={56} />
        </Card>
        <Card pad="default" className="flex flex-col gap-3">
          <Skeleton width="30%" height={18} />
          <Skeleton height={48} />
          <Skeleton height={48} />
        </Card>
      </div>
    </div>
  );
}

const STANDING_TONE = { available: 'paid', allOut: 'pending', none: 'skipped' } as const;

/** What the counter on a title is doing: lending a copy, or queueing a borrower for one. */
type CounterMode = 'issue' | 'hold';

/** One title: how many copies are on the shelf, and an Issue button that opens the counter. */
function TitleRow({
  title,
  t,
  write,
  open,
  source,
  onOpen,
  onEdit,
  onCopies,
  onClose,
  onIssued,
  onHeld,
}: {
  title: TitleView;
  t: Strings;
  write: boolean;
  open: CounterMode | null;
  source: LibrarySource;
  onOpen: (mode: CounterMode) => void;
  onEdit: () => void;
  onCopies: () => void;
  onClose: () => void;
  onIssued: (loan: LoanView) => void;
  onHeld: (hold: HoldView) => void;
}) {
  const standing = titleStanding(title);
  const canIssue = write && shelfCopy(title) !== null;
  // Every copy out or set aside: the counter offers a place in the queue instead.
  const canHold = write && standing === 'allOut';
  return (
    <div className="bg-card px-3 py-2.5 hover:bg-muted/40" data-part="title" data-standing={standing}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Cover title={title} />
        <div className="min-w-[180px] flex-1">
          <p className="m-0 text-body font-bold leading-snug" data-part="name">
            {title.title}
          </p>
          <p className="m-0 truncate text-meta text-muted-foreground">
            {[title.author, title.subject, title.language].filter(Boolean).join(' · ')}
          </p>
        </div>
        <span className="flex flex-col items-end gap-1">
          <span className="text-meta tabular-nums text-muted-foreground" data-part="copies">
            {t.library.copies(title.availableCount, title.copyCount)}
          </span>
          <ShelfMeter available={title.availableCount} total={title.copyCount} />
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge tone={STANDING_TONE[standing]} data-part="standing">
            {t.library.standing[standing]}
          </Badge>
          {title.waitingHolds > 0 ? (
            <Badge tone="pending" data-part="waiting">
              {t.libraryHolds.waiting(title.waitingHolds)}
            </Badge>
          ) : null}
        </span>
        <span className="ml-auto flex items-center gap-1">
          {canIssue && !open ? (
            <Button size="sm" onClick={() => onOpen('issue')} data-action="issue-open">
              {t.library.issue}
            </Button>
          ) : null}
          {canHold && !open ? (
            <Button size="sm" variant="secondary" onClick={() => onOpen('hold')} data-action="hold-open">
              {t.libraryHolds.placeHold}
            </Button>
          ) : null}
          {write ? (
            <span className="flex gap-0.5" role="group" aria-label={t.libraryUpkeep.rowActions(title.title)}>
              <Button size="sm" variant="ghost" onClick={onEdit} data-action="edit-title" aria-label={t.libraryUpkeep.edit} title={t.libraryUpkeep.edit}>
                <Pencil aria-hidden="true" />
              </Button>
              <Button size="sm" variant="ghost" onClick={onCopies} data-action="copies">
                {t.libraryUpkeep.copiesAction(title.copies.length)}
              </Button>
            </span>
          ) : null}
        </span>
      </div>
      <FormDialog
        open={open === 'issue' && write}
        onClose={onClose}
        name="issue-book"
        width={680}
        title={t.library.issue}
        description={t.library.issueTitle(title.title)}
      >
        <IssuePanel mode="issue" title={title} t={t} source={source} onClose={onClose} onIssued={onIssued} onHeld={onHeld} />
      </FormDialog>
      <FormDialog
        open={open === 'hold' && write}
        onClose={onClose}
        name="place-hold"
        width={680}
        title={t.libraryHolds.placeHold}
        description={t.libraryHolds.holdLead(title.title)}
      >
        <IssuePanel mode="hold" title={title} t={t} source={source} onClose={onClose} onIssued={onIssued} onHeld={onHeld} />
      </FormDialog>
    </div>
  );
}

type BorrowerKind = 'student' | 'staff';

/** A pupil or a member of staff, in the one shape the picker shows. */
interface Candidate {
  id: string;
  name: string;
  ref: string;
  label: string;
}

const fromPupil = (p: Pupil): Candidate => ({ id: p.id, name: p.name, ref: p.admissionNo, label: p.label });
const fromStaff = (m: StaffPerson): Candidate => ({ id: m.id, name: m.name, ref: m.employeeNo, label: m.label });

/**
 * Pick a copy and a borrower - a pupil, or a member of staff when the person may
 * read the staff register - and issue. The API says if the copy is already out.
 */
function IssuePanel({
  mode,
  title,
  t,
  source,
  onClose,
  onIssued,
  onHeld,
}: {
  /** issue: lend a copy on the shelf. hold: the same borrower picker, for a place in the queue. */
  mode: CounterMode;
  title: TitleView;
  t: Strings;
  source: LibrarySource;
  onClose: () => void;
  onIssued: (loan: LoanView) => void;
  onHeld: (hold: HoldView) => void;
}) {
  const shelf = title.copies.filter((c) => c.status === 'available');
  const [copyId, setCopyId] = useState(shelf[0]?.id ?? '');
  const [kind, setKind] = useState<BorrowerKind>('student');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Candidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [chosen, setChosen] = useState<Candidate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const pick = (next: BorrowerKind) => {
    if (next === kind || busy) return;
    setKind(next);
    setQ('');
    setFound(null);
    setChosen(null);
    setError(null);
  };

  useEffect(() => {
    if (chosen || q.trim().length < 2) {
      setFound(null);
      return undefined;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      const search =
        kind === 'staff'
          ? source.staff(q.trim()).then((rows) => rows.map(fromStaff))
          : source.pupils(q.trim()).then((rows) => rows.map(fromPupil));
      search
        .then((rows) => {
          if (mounted.current) setFound(rows);
        })
        .catch((e: unknown) => {
          if (mounted.current) {
            setFound([]);
            setError(
              kind === 'staff' && e instanceof LibraryError && e.status === 403 ? t.library.staffDenied : writeFailure(t, e),
            );
          }
        })
        .finally(() => {
          if (mounted.current) setSearching(false);
        });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [q, chosen, kind, source, t]);

  const holding = mode === 'hold';
  const submit = () => {
    if ((!holding && !copyId) || !chosen || busy) return;
    setBusy(true);
    setError(null);
    (holding
      ? source.placeHold(title.id, { kind, id: chosen.id }).then((hold) => onHeld(hold))
      : source.issue(copyId, { kind, id: chosen.id }).then((loan) => onIssued(loan)))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  const prefix = kind === 'staff' ? 'staff' : 'pupil';

  return (
    <form
      className="flex flex-col gap-4"
      data-form={holding ? 'hold' : 'issue'}
      data-borrower-kind={kind}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t.library.borrowerKind} data-part="borrower-kind">
        <Button
          type="button"
          size="sm"
          variant={kind === 'student' ? 'default' : 'secondary'}
          aria-pressed={kind === 'student'}
          data-action="kind-student"
          onClick={() => pick('student')}
        >
          {t.library.pupilLabel}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={kind === 'staff' ? 'default' : 'secondary'}
          aria-pressed={kind === 'staff'}
          data-action="kind-staff"
          onClick={() => pick('staff')}
        >
          {t.library.staffLabel}
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {holding ? null : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`copy-${title.id}`}>{t.library.copyLabel}</Label>
            <Select
              id={`copy-${title.id}`}
              label={t.library.copyLabel}
              value={copyId}
              onChange={setCopyId}
              options={shelf.map((c) => ({ value: c.id, label: c.accessionNo }))}
            />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${prefix}-${title.id}`}>{kind === 'staff' ? t.library.staffLabel : t.library.pupilLabel}</Label>
          <Input
            id={`${prefix}-${title.id}`}
            value={chosen ? chosen.name : q}
            placeholder={kind === 'staff' ? t.library.staffPlaceholder : t.library.pupilPlaceholder}
            autoComplete="off"
            readOnly={chosen !== null}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>
      {chosen ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="chosen">
          {chosen.ref}
          {chosen.label ? ` · ${chosen.label}` : ''}{' '}
          <button type="button" className="underline" onClick={() => setChosen(null)} data-action="change-pupil">
            ×
          </button>
        </p>
      ) : searching ? (
        <p className="m-0 text-meta text-muted-foreground">{t.library.searchingPupils}</p>
      ) : found ? (
        found.length === 0 ? (
          <p className="m-0 text-meta text-muted-foreground" data-part={kind === 'staff' ? 'no-staff' : 'no-pupils'}>
            {kind === 'staff' ? t.library.noStaff : t.library.noPupils}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0" data-part={kind === 'staff' ? 'staff' : 'pupils'}>
            {found.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="w-full rounded-inner border border-border bg-card px-3 py-2 text-left text-body"
                  {...(kind === 'staff' ? { 'data-staff': p.id } : { 'data-pupil': p.id })}
                  onClick={() => setChosen(p)}
                >
                  {p.name}{' '}
                  <span className="text-meta text-muted-foreground">
                    {p.ref}
                    {p.label ? ` · ${p.label}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-body text-destructive" data-part="issue-error">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        {holding ? (
          <Button type="submit" size="sm" disabled={!chosen || busy} data-action="hold-confirm">
            {busy ? t.libraryHolds.placing : t.libraryHolds.confirmHold}
          </Button>
        ) : (
          <Button type="submit" size="sm" disabled={!copyId || !chosen || busy} data-action="issue-confirm">
            {busy ? t.library.issuing : t.library.confirmIssue}
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose} data-action="issue-cancel">
          {t.library.cancel}
        </Button>
      </div>
    </form>
  );
}

/** One loan: who has what, how late, the fine, and what can be done about it. */
function LoanRow({
  loan,
  t,
  locale,
  write,
  waive,
  source,
  onChanged,
}: {
  loan: LoanView;
  t: Strings;
  locale: string;
  write: boolean;
  waive: boolean;
  source: LibrarySource;
  onChanged: (message: string) => void;
}) {
  const [asking, setAsking] = useState<'lost' | 'waive' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const open = loan.returnedOn === null;
  const late = isOverdue(loan);
  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });

  const run = <R,>(call: () => Promise<R>, message: string | ((result: R) => string)) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    call()
      .then((result) => {
        if (mounted.current) setAsking(null);
        onChanged(typeof message === 'function' ? message(result) : message);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  const fine =
    open && loan.finePaise > 0
      ? t.library.fineSoFar(paise(loan.finePaise))
      : loan.fineState === 'due'
        ? t.library.fineDue(paise(loan.finePaise))
        : loan.fineState === 'settled'
          ? t.library.fineSettled(paise(loan.finePaise))
          : loan.fineState === 'waived'
            ? t.library.fineWaived(paise(loan.finePaise), loan.fineNote ?? '')
            : null;

  return (
    <div
      className="rounded-inner border border-border bg-card p-3"
      data-part="loan"
      data-overdue={late ? 'true' : 'false'}
      data-fine-state={loan.fineState}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-body font-semibold" data-part="borrower">
            {loan.borrower.name}
            {loan.borrower.kind === 'staff' ? (
              <Badge tone="read" className="ml-2" data-part="borrower-staff">
                {t.library.staffLabel}
              </Badge>
            ) : null}
            {loan.borrower.label ? <span className="text-meta text-muted-foreground"> · {loan.borrower.label}</span> : null}
          </p>
          <p className="m-0 text-meta text-muted-foreground" data-part="book">
            {loan.title} · {loan.accessionNo}
          </p>
        </div>
        {open ? (
          <span className={late ? 'text-meta font-semibold text-destructive' : 'text-meta text-muted-foreground'} data-part="due">
            {late ? t.library.lateBy(loan.daysOverdue) : t.library.dueOn(day(loan.dueOn))}
          </span>
        ) : (
          <span className="text-meta text-muted-foreground" data-part="closed">
            {loan.outcome === 'lost' ? t.library.lostOn(day(loan.returnedOn as string)) : t.library.returnedOn(day(loan.returnedOn as string))}
          </span>
        )}
      </div>
      {fine ? (
        <p className="m-0 mt-1 text-meta font-semibold" data-part="fine">
          {fine}
        </p>
      ) : null}
      {(loan.renewals ?? 0) > 0 ? (
        <p className="m-0 mt-1 text-meta text-muted-foreground" data-part="renewals">
          {t.libraryHolds.renewals(loan.renewals)}
        </p>
      ) : null}

      {write && open && asking === null ? (
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => source.returnLoan(loan.id, false), t.library.returnedDone(loan.title))} data-action="return">
            {busy ? t.library.returning : t.library.returnBook}
          </Button>
          {!late ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => run(() => source.renew(loan.id), (next: LoanView) => t.libraryHolds.renewed(next.title, day(next.dueOn)))}
              data-action="renew"
            >
              {t.libraryHolds.renew}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking('lost')} data-action="lost">
            {t.library.markLost}
          </Button>
        </div>
      ) : null}
      {write && !open && loan.fineState === 'due' && asking === null ? (
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => source.settleFine(loan.id), '')} data-action="settle">
            {busy ? t.library.settling : t.library.settle}
          </Button>
          {waive ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking('waive')} data-action="waive">
              {t.library.waive}
            </Button>
          ) : null}
        </div>
      ) : null}

      <AnimatePresence initial={false}>
        {asking === 'lost' ? (
          <motion.div
            key="lost"
            className="mt-2 flex flex-wrap items-center gap-2 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            data-part="lost-ask"
          >
            <p className="m-0 text-body">{t.library.lostAsk(loan.title)}</p>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => run(() => source.returnLoan(loan.id, true), t.library.lostDone(loan.title))} data-action="lost-confirm">
              {t.library.confirmLost}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(null)} data-action="lost-keep">
              {t.library.keep}
            </Button>
          </motion.div>
        ) : null}
        {error && asking !== 'waive' ? (
          <motion.p
            key="error"
            role="alert"
            className="m-0 mt-2 text-body text-destructive"
            data-part="loan-error"
            initial={{ opacity: 0, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease }}
          >
            {error}
          </motion.p>
        ) : null}
      </AnimatePresence>
      <FormDialog
        open={asking === 'waive'}
        onClose={() => setAsking(null)}
        name="waive-fine"
        width={480}
        title={t.library.waive}
        description={loan.title}
      >
        <form
          className="flex flex-col gap-4"
          data-part="waive-ask"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim().length >= 3) run(() => source.waiveFine(loan.id, reason.trim()), '');
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={'waive-' + loan.id}>{t.library.waiveReason}</Label>
            <Input id={'waive-' + loan.id} value={reason} maxLength={300} autoComplete="off" onChange={(e) => setReason(e.target.value)} />
          </div>
          {error ? (
            <p role="alert" className="m-0 text-body text-destructive" data-part="loan-error">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy || reason.trim().length < 3} data-action="waive-confirm">
              {busy ? t.library.waiving : t.library.waiveConfirm}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(null)} data-action="waive-cancel">
              {t.library.cancel}
            </Button>
          </div>
        </form>
      </FormDialog>
    </div>
  );
}
