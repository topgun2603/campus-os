import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Clock, HandCoins, Package, Trash2 } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  CellStack,
  DataTable,
  FilterPills,
  RowAction,
  RowActions,
  SearchBox,
  Select,
  SkeletonTable,
  StatCard,
  StatRow,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  PAGE_SIZES,
  istDay,
  usePaged,
} from '../ui/index.js';
import type { Column } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { paise } from '../library/library.js';
import { categoriesOf, filterItems, isLate, movementSign } from './inventory.js';
import type { StockFilters } from './inventory.js';
import { InventoryDialog } from './InventoryDialogs.js';
import type { DialogState } from './InventoryDialogs.js';
import { InventoryError } from './inventory.source.js';
import { KitsTab } from './KitsTab.js';
import type { KitSource } from './kits.source.js';
import type {
  InventorySnapshot,
  InventorySource,
  IssueFilter,
  IssueView,
  ItemView,
  MovementPage,
  MovementView,
  ReorderRow,
  SupplierView,
} from './inventory.source.js';

/**
 * /inventory: stock, receive, issue and return, reorder alerts, suppliers and
 * the ledger (S4-WEB-36). The console's half of S4-API-46.
 *
 * Reading is `inventory` R; W receives, issues, returns and edits; A also
 * writes stock off and corrects a count - a grant, never a role name. The screen
 * offers the controls the grant allows and shows whatever the API still refuses
 * - a campus the grant does not reach, not enough on the shelf - in the API's
 * own words. The API remains the boundary.
 *
 * Nothing here charges anyone: lost and damaged units are written off from
 * stock, and the only money on the screen is what the school paid a supplier.
 */
const MODULE = 'inventory';
type TabKey = 'stock' | 'kits' | 'issued' | 'reorder' | 'suppliers' | 'movements';
type CoreTab = Exclude<TabKey, 'kits'>;
const TABS: readonly CoreTab[] = ['stock', 'issued', 'reorder', 'suppliers', 'movements'];

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** Which of the five states the screen is in. Offline is the banner above, not a state. */
export function inventoryStatus({
  t,
  snapshot,
  failure,
  offline,
  roles,
  mayWrite,
  onAdd,
  onRetry,
}: {
  t: Strings;
  snapshot: InventorySnapshot | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  mayWrite: boolean;
  onAdd: () => void;
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.inventory.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.inventory.offline : t.inventory.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!snapshot) return { kind: 'loading' };
  if (snapshot.items.length === 0 && snapshot.suppliers.length === 0 && snapshot.issues.length === 0) {
    // Adding the first item is the way out of an empty school, so that is the action when it may be done.
    return {
      kind: 'empty',
      what: t.inventory.empty,
      action: mayWrite && !offline ? t.inventory.actions.addItem : t.inventory.refresh,
      onAction: mayWrite && !offline ? onAdd : onRetry,
      note: t.inventory.emptyLead,
    };
  }
  return { kind: 'ready' };
}

/** The strongest level held on inventory; undefined with no modules context, null without the module. */
export function useInventoryLevel(): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === MODULE)?.level ?? null;
}

/** A day as "12 Nov", in the reader's language. */
function dayOf(d: string, locale: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

const num = (n: number) => n.toLocaleString('en-IN');

interface MovementsState {
  cursors: (string | undefined)[];
  index: number;
  size: number;
  version: number;
  page: MovementPage | null;
  failed: boolean;
}

export function InventoryScreen({ source, kits }: { source: InventorySource; kits?: KitSource }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user, branch, terms } = useTenant();
  const level = useInventoryLevel();
  /** Whether to offer the controls at all. No modules context shows them and lets the API decide. */
  const mayWrite = level === undefined || level === 'W' || level === 'A';
  const mayAdjust = level === undefined || level === 'A';
  const branchId = branch?.id;

  const [snapshot, setSnapshot] = useState<InventorySnapshot | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('stock');
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [issueFilter, setIssueFilter] = useState<IssueFilter>('held');
  const [movements, setMovements] = useState<MovementsState>({
    cursors: [undefined],
    index: 0,
    size: PAGE_SIZES[0],
    version: 0,
    page: null,
    failed: false,
  });
  const token = useRef(0);
  const filterRef = useRef<IssueFilter>('held');
  filterRef.current = issueFilter;

  const read = useCallback(
    (quiet: boolean) => {
      const mine = ++token.current;
      if (!quiet) {
        setFailure(null);
        setSnapshot(null);
      }
      return source
        .read(branchId)
        .then(async (next) => {
          // A quiet re-read keeps the filter the person chose on the Issued tab.
          const issues = filterRef.current === 'held' ? next.issues : await source.issues(filterRef.current, branchId);
          if (mine !== token.current) return;
          setSnapshot({ ...next, issues });
          setLoadedAt(new Date());
        })
        .catch((error: unknown) => {
          if (mine !== token.current) return;
          // A re-read after a change that fails leaves what is on screen alone.
          if (quiet) return;
          setFailure(error instanceof InventoryError ? error.status : 0);
          setOffline(isOffline());
        });
    },
    [source, branchId],
  );
  const load = useCallback(() => void read(false), [read]);
  useEffect(load, [load]);

  // Another campus is another ledger, from its first page.
  useEffect(() => {
    setMovements((m) => ({ ...m, cursors: [undefined], index: 0, page: null }));
  }, [branchId]);

  // The ledger loads when its tab is open, and again when its page, size, campus or version changes.
  const cursor = movements.cursors[movements.index];
  useEffect(() => {
    if (tab !== 'movements') return undefined;
    let current = true;
    source
      .movements({ ...(branchId ? { branchId } : {}), ...(cursor ? { cursor } : {}), limit: movements.size })
      .then((page) => {
        if (current) setMovements((m) => ({ ...m, page, failed: false }));
      })
      .catch(() => {
        if (current) setMovements((m) => ({ ...m, failed: true }));
      });
    return () => {
      current = false;
    };
  }, [tab, source, branchId, cursor, movements.size, movements.version]);

  const changeFilter = (next: IssueFilter) => {
    setIssueFilter(next);
    const mine = ++token.current;
    source
      .issues(next, branchId)
      .then((issues) => {
        if (mine === token.current) setSnapshot((s) => (s ? { ...s, issues } : s));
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

  const write = mayWrite && !offline;
  const adjust = mayAdjust && !offline;
  const openDialog = (next: DialogState) => setDialog(next);

  /** After a change the server's numbers replace ours, so what is shown is what the next counter sees. */
  const done = (message: string): void => {
    setDialog(null);
    setNotice(message);
    setMovements((m) => ({ ...m, cursors: [undefined], index: 0, version: m.version + 1 }));
    void read(true);
  };

  const status = inventoryStatus({
    t,
    snapshot,
    failure,
    offline,
    roles: user.roles,
    mayWrite,
    onAdd: () => openDialog({ kind: 'item' }),
    onRetry: load,
  });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="inventory">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.inventory.title}</h1>
          <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.inventory.lead}</p>
        </div>
        {snapshot && write ? (
          <div className="flex flex-wrap gap-2" data-part="header-actions">
            <Button variant="secondary" onClick={() => openDialog({ kind: 'item' })} data-action="add-item">
              {t.inventory.actions.addItem}
            </Button>
            <Button variant="secondary" onClick={() => openDialog({ kind: 'receive' })} data-action="receive">
              {t.inventory.actions.receive}
            </Button>
            <Button onClick={() => openDialog({ kind: 'issue' })} data-action="issue">
              {t.inventory.actions.issue}
            </Button>
          </div>
        ) : null}
      </header>

      <Screen
        status={status}
        {...(offline && snapshot && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<InventorySkeleton t={t} />}
      >
        {snapshot ? (
          <div className="flex flex-col gap-[var(--cos-space-base)]">
            {!mayWrite ? (
              <p
                className="m-0 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
                data-part="read-only"
              >
                {t.inventory.readOnly}
              </p>
            ) : offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {t.inventory.offlineWrite}
              </p>
            ) : null}

            <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
              {notice}
            </p>

            <Stats snapshot={snapshot} t={t} />

            <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
              <TabsList aria-label={t.inventory.tabs.label}>
                {TABS.flatMap((k) => [
                  <TabsTrigger key={k} value={k}>
                    {t.inventory.tabs[k]}
                  </TabsTrigger>,
                  // Kits sit beside Stock: what is given, next to what there is.
                  ...(k === 'stock' && kits
                    ? [
                        <TabsTrigger key="kits" value="kits">
                          {t.kits.tab}
                        </TabsTrigger>,
                      ]
                    : []),
                ])}
              </TabsList>
              <TabsContent value="stock">
                <StockTab
                  items={snapshot.items}
                  t={t}
                  write={write}
                  adjust={adjust}
                  onDialog={openDialog}
                />
              </TabsContent>
              {kits ? (
                <TabsContent value="kits">
                  {tab === 'kits' ? (
                    <KitsTab
                      source={kits}
                      t={t}
                      items={snapshot.items}
                      currentYear={snapshot.academicYear}
                      knownYears={terms.map((x) => x.academicYear)}
                      branchId={branchId}
                      write={mayWrite}
                      offline={offline}
                      roles={user.roles}
                    />
                  ) : null}
                </TabsContent>
              ) : null}
              <TabsContent value="issued">
                <IssuedTab
                  issues={snapshot.issues}
                  filter={issueFilter}
                  onFilter={changeFilter}
                  t={t}
                  locale={locale}
                  write={write}
                  onReturn={(issue) => openDialog({ kind: 'return', issue })}
                />
              </TabsContent>
              <TabsContent value="reorder">
                <ReorderTab
                  rows={snapshot.reorder}
                  items={snapshot.items}
                  t={t}
                  write={write}
                  onReceive={(itemId) => openDialog({ kind: 'receive', itemId })}
                />
              </TabsContent>
              <TabsContent value="suppliers">
                <SuppliersTab
                  suppliers={snapshot.suppliers}
                  t={t}
                  write={write}
                  onAdd={() => openDialog({ kind: 'supplier' })}
                  onEdit={(supplier) => openDialog({ kind: 'supplier', supplier })}
                />
              </TabsContent>
              <TabsContent value="movements">
                <MovementsTab
                  state={movements}
                  t={t}
                  locale={locale}
                  onPrevious={() => setMovements((m) => ({ ...m, index: Math.max(0, m.index - 1) }))}
                  onNext={() =>
                    setMovements((m) => {
                      const next = m.page?.nextCursor;
                      if (!next) return m;
                      return { ...m, cursors: [...m.cursors.slice(0, m.index + 1), next], index: m.index + 1 };
                    })
                  }
                  onSize={(size) => setMovements((m) => ({ ...m, size, cursors: [undefined], index: 0, page: null }))}
                />
              </TabsContent>
            </Tabs>
          </div>
        ) : null}
      </Screen>

      <InventoryDialog
        dialog={dialog}
        t={t}
        source={source}
        items={snapshot?.items ?? []}
        suppliers={snapshot?.suppliers ?? []}
        onClose={() => setDialog(null)}
        onDone={done}
      />
    </div>
  );
}

/** The same cards and table header in grey, so nothing moves when the data lands. */
function InventorySkeleton({ t }: { t: Strings }) {
  const cols = t.inventory.stock.cols;
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-part="skeleton">
      <StatRow>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex flex-col gap-2 rounded-card border border-border bg-card p-4">
            <Skeleton width="50%" height={12} />
            <Skeleton width="40%" height={26} />
          </div>
        ))}
      </StatRow>
      <SkeletonTable columns={[cols.name, cols.category, cols.kind, cols.unit, cols.onHand, cols.out, cols.reorder, cols.status]} />
    </div>
  );
}

function Stats({ snapshot, t }: { snapshot: InventorySnapshot; t: Strings }) {
  const s = snapshot.summary;
  const cells = [
    { key: 'items', label: t.inventory.stats.items, value: s.items, note: t.inventory.statNotes.items, tint: 'blue' as const, icon: <Package className="size-5" aria-hidden="true" /> },
    { key: 'low-stock', label: t.inventory.stats.lowStock, value: s.lowStock, note: t.inventory.statNotes.lowStock, tint: 'amber' as const, icon: <AlertTriangle className="size-5" aria-hidden="true" /> },
    { key: 'out', label: t.inventory.stats.out, value: s.returnablesOut, note: t.inventory.statNotes.out, tint: 'purple' as const, icon: <HandCoins className="size-5" aria-hidden="true" /> },
    { key: 'written-off', label: t.inventory.stats.writtenOff, value: s.writtenOffThisYear, note: t.inventory.statNotes.writtenOff(s.lostOrDamagedThisYear), tint: 'teal' as const, icon: <Trash2 className="size-5" aria-hidden="true" /> },
    { key: 'overdue', label: t.inventory.stats.overdue, value: s.overdueIssues, note: t.inventory.statNotes.overdue, tint: 'rose' as const, icon: <Clock className="size-5" aria-hidden="true" /> },
  ];
  return (
    <StatRow>
      {cells.map((c) => (
        <div key={c.key} data-stat={c.key} className="min-w-0">
          <StatCard label={c.label} value={num(c.value)} tint={c.tint} icon={c.icon} note={c.note} />
        </div>
      ))}
    </StatRow>
  );
}

function Toolbar({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-[var(--cos-space-tight)]">{children}</div>;
}

// ----------------------------------------------------------------- stock

function StockTab({
  items,
  t,
  write,
  adjust,
  onDialog,
}: {
  items: readonly ItemView[];
  t: Strings;
  write: boolean;
  adjust: boolean;
  onDialog: (d: DialogState) => void;
}) {
  const [filters, setFilters] = useState<StockFilters>({ query: '', category: '', kind: '', lowOnly: false });
  const shown = useMemo(() => filterItems(items, filters), [items, filters]);
  const paged = usePaged(shown);
  const categories = useMemo(() => categoriesOf(items), [items]);
  const c = t.inventory.stock;
  const set = (patch: Partial<StockFilters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    paged.reset();
  };

  const columns = useMemo<Column<ItemView>[]>(
    () => [
      {
        id: 'name',
        header: c.cols.name,
        cell: ({ row }) => (
          <span className="text-row-title font-semibold tracking-row-title" data-part="name">
            {row.original.name}
          </span>
        ),
      },
      { id: 'category', header: c.cols.category, cell: ({ row }) => <span>{row.original.category ?? '—'}</span> },
      {
        id: 'kind',
        header: c.cols.kind,
        cell: ({ row }) => <Badge tone={row.original.kind === 'returnable' ? 'read' : 'skipped'}>{t.inventory.kinds[row.original.kind]}</Badge>,
      },
      { id: 'unit', header: c.cols.unit, cell: ({ row }) => <span>{row.original.unit}</span> },
      {
        id: 'onHand',
        header: c.cols.onHand,
        cell: ({ row }) => (
          <span className="tabular-nums font-semibold" data-part="on-hand">
            {num(row.original.onHand)}
          </span>
        ),
      },
      {
        id: 'out',
        header: c.cols.out,
        cell: ({ row }) => (
          <span className="tabular-nums" data-part="issued-out">
            {row.original.kind === 'returnable' ? num(row.original.issuedOut) : '—'}
          </span>
        ),
      },
      { id: 'reorder', header: c.cols.reorder, cell: ({ row }) => <span className="tabular-nums">{row.original.reorderLevel > 0 ? num(row.original.reorderLevel) : '—'}</span> },
      {
        id: 'status',
        header: c.cols.status,
        cell: ({ row }) =>
          !row.original.active ? (
            <Badge tone="skipped" data-part="status">{c.outOfUse}</Badge>
          ) : row.original.low ? (
            <Badge tone="pending" data-part="low">{c.low}</Badge>
          ) : (
            <Badge tone="paid" data-part="status">{c.ok}</Badge>
          ),
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => {
          const item = row.original;
          if (!write) return null;
          return (
            <RowActions label={t.inventory.actions.rowActions(item.name)}>
              <RowAction onClick={() => onDialog({ kind: 'receive', itemId: item.id })} data-action="row-receive">
                {t.inventory.actions.receive}
              </RowAction>
              {item.active && item.onHand > 0 ? (
                <RowAction onClick={() => onDialog({ kind: 'issue', itemId: item.id })} data-action="row-issue">
                  {t.inventory.actions.issue}
                </RowAction>
              ) : null}
              <RowAction onClick={() => onDialog({ kind: 'item', item })} data-action="row-edit">
                {t.inventory.actions.edit}
              </RowAction>
              {adjust ? (
                <>
                  <RowAction onClick={() => onDialog({ kind: 'writeOff', item })} data-action="row-write-off">
                    {t.inventory.actions.writeOff}
                  </RowAction>
                  <RowAction onClick={() => onDialog({ kind: 'correct', item })} data-action="row-correct">
                    {t.inventory.actions.correct}
                  </RowAction>
                </>
              ) : null}
            </RowActions>
          );
        },
      },
    ],
    [t, c, write, adjust, onDialog],
  );

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-panel="stock">
      <Toolbar>
        <SearchBox value={filters.query} onChange={(query) => set({ query })} label={c.searchPlaceholder} />
        <Select
          label={c.categoryLabel}
          value={filters.category}
          onChange={(category) => set({ category })}
          options={categories.map((x) => ({ value: x, label: x }))}
          placeholder={c.anyCategory}
          clearable
          className="w-48"
          data={{ 'data-filter': 'category' }}
        />
        <Select
          label={c.kindLabel}
          value={filters.kind}
          onChange={(kind) => set({ kind: kind as StockFilters['kind'] })}
          options={[
            { value: 'consumable', label: t.inventory.kinds.consumable },
            { value: 'returnable', label: t.inventory.kinds.returnable },
          ]}
          placeholder={c.anyKind}
          clearable
          className="w-44"
          data={{ 'data-filter': 'kind' }}
        />
        <Button
          size="sm"
          variant={filters.lowOnly ? 'default' : 'secondary'}
          aria-pressed={filters.lowOnly}
          data-filter="low"
          onClick={() => set({ lowOnly: !filters.lowOnly })}
        >
          {c.lowOnly}
        </Button>
      </Toolbar>
      {shown.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-items">
          {items.length === 0 ? c.noItems : c.noMatches}
        </p>
      ) : (
        <DataTable
          label={c.tableLabel}
          columns={columns}
          data={paged.shown}
          pager={paged.pager}
          rowData={(item) => ({ 'data-item': item.id, 'data-low': String(item.low) })}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- issued

function IssuedTab({
  issues,
  filter,
  onFilter,
  t,
  locale,
  write,
  onReturn,
}: {
  issues: readonly IssueView[];
  filter: IssueFilter;
  onFilter: (f: IssueFilter) => void;
  t: Strings;
  locale: string;
  write: boolean;
  onReturn: (issue: IssueView) => void;
}) {
  const paged = usePaged(issues as IssueView[]);
  const c = t.inventory.issued;
  const today = istDay(new Date().toISOString());
  const daysLate = (due: string) => Math.max(1, Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000));

  const columns = useMemo<Column<IssueView>[]>(
    () => [
      {
        id: 'holder',
        header: c.cols.holder,
        cell: ({ row }) => (
          <CellStack
            title={<span data-part="holder">{row.original.holder.name}</span>}
            meta={[c.holderKinds[row.original.holder.kind], row.original.holder.label].filter(Boolean).join(' · ')}
          />
        ),
      },
      { id: 'item', header: c.cols.item, cell: ({ row }) => <span data-part="item">{row.original.itemName}</span> },
      {
        id: 'qty',
        header: c.cols.qty,
        cell: ({ row }) => {
          const i = row.original;
          return (
            <span className="tabular-nums" data-part="qty">
              {i.kind === 'returnable' && i.state === 'held' ? c.stillOut(i.outstandingQty, i.qty) : `${num(i.qty)} ${i.unit}`}
            </span>
          );
        },
      },
      { id: 'issuedOn', header: c.cols.issuedOn, cell: ({ row }) => <span className="whitespace-nowrap">{dayOf(row.original.issuedOn, locale)}</span> },
      {
        id: 'due',
        header: c.cols.due,
        cell: ({ row }) => {
          const i = row.original;
          if (!i.dueOn) return <span className="text-muted-foreground" data-part="due">{c.forGood}</span>;
          return isLate(i) ? (
            <span className="font-semibold text-destructive" data-part="due">{c.lateBy(daysLate(i.dueOn))}</span>
          ) : (
            <span className="whitespace-nowrap" data-part="due">{c.dueOn(dayOf(i.dueOn, locale))}</span>
          );
        },
      },
      {
        id: 'state',
        header: c.cols.state,
        cell: ({ row }) => <Badge tone={row.original.state === 'held' ? 'pending' : 'paid'}>{row.original.state === 'held' ? c.held : c.closed}</Badge>,
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) =>
          write && row.original.state === 'held' && row.original.kind === 'returnable' ? (
            <RowActions label={t.inventory.actions.rowActions(row.original.itemName)}>
              <RowAction onClick={() => onReturn(row.original)} data-action="row-return">
                {t.inventory.actions.returnIt}
              </RowAction>
            </RowActions>
          ) : null,
      },
    ],
    [t, c, locale, write, onReturn],
  );

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-panel="issued">
      <Toolbar>
        <FilterPills
          value={filter}
          label={c.tableLabel}
          onChange={onFilter}
          options={[
            { key: 'held', label: c.filters.held },
            { key: 'overdue', label: c.filters.overdue },
            { key: 'all', label: c.filters.all },
          ]}
        />
      </Toolbar>
      {issues.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-issues">
          {c.none}
        </p>
      ) : (
        <DataTable
          label={c.tableLabel}
          columns={columns}
          data={paged.shown}
          pager={paged.pager}
          rowData={(i) => ({ 'data-issue': i.id, 'data-overdue': String(isLate(i)) })}
        />
      )}
    </div>
  );
}

// --------------------------------------------------------------- reorder

function ReorderTab({
  rows,
  items,
  t,
  write,
  onReceive,
}: {
  rows: readonly ReorderRow[];
  items: readonly ItemView[];
  t: Strings;
  write: boolean;
  onReceive: (itemId: string) => void;
}) {
  const paged = usePaged(rows as ReorderRow[]);
  const c = t.inventory.reorder;
  const columns = useMemo<Column<ReorderRow>[]>(
    () => [
      {
        id: 'item',
        header: c.cols.item,
        cell: ({ row }) => <CellStack title={<span data-part="name">{row.original.name}</span>} meta={row.original.category ?? undefined} />,
      },
      { id: 'campus', header: c.cols.campus, cell: ({ row }) => <span>{row.original.branchName}</span> },
      { id: 'onHand', header: c.cols.onHand, cell: ({ row }) => <span className="tabular-nums font-semibold">{num(row.original.onHand)}</span> },
      { id: 'level', header: c.cols.level, cell: ({ row }) => <span className="tabular-nums">{num(row.original.reorderLevel)}</span> },
      { id: 'shortBy', header: c.cols.shortBy, cell: ({ row }) => <Badge tone="pending" data-part="short-by">{num(row.original.shortBy)}</Badge> },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) =>
          write && items.some((i) => i.id === row.original.id) ? (
            <RowActions label={t.inventory.actions.rowActions(row.original.name)}>
              <RowAction onClick={() => onReceive(row.original.id)} data-action="row-receive">
                {t.inventory.actions.receive}
              </RowAction>
            </RowActions>
          ) : null,
      },
    ],
    [t, c, write, items, onReceive],
  );
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-panel="reorder">
      <p className="m-0 text-body text-muted-foreground">{c.lead}</p>
      {rows.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-reorder">
          {c.none}
        </p>
      ) : (
        <DataTable label={c.tableLabel} columns={columns} data={paged.shown} pager={paged.pager} rowData={(r) => ({ 'data-reorder': r.id })} />
      )}
    </div>
  );
}

// ------------------------------------------------------------- suppliers

function SuppliersTab({
  suppliers,
  t,
  write,
  onAdd,
  onEdit,
}: {
  suppliers: readonly SupplierView[];
  t: Strings;
  write: boolean;
  onAdd: () => void;
  onEdit: (s: SupplierView) => void;
}) {
  const paged = usePaged(suppliers as SupplierView[]);
  const c = t.inventory.suppliers;
  const columns = useMemo<Column<SupplierView>[]>(
    () => [
      { id: 'name', header: c.cols.name, cell: ({ row }) => <span className="text-row-title font-semibold tracking-row-title" data-part="name">{row.original.name}</span> },
      { id: 'phone', header: c.cols.phone, cell: ({ row }) => <span>{row.original.phone ?? '—'}</span> },
      { id: 'email', header: c.cols.email, cell: ({ row }) => <span>{row.original.email ?? '—'}</span> },
      { id: 'gstin', header: c.cols.gstin, cell: ({ row }) => <span className="font-mono text-meta">{row.original.gstin ?? '—'}</span> },
      { id: 'status', header: c.cols.status, cell: ({ row }) => <Badge tone={row.original.active ? 'paid' : 'skipped'}>{row.original.active ? c.active : c.outOfUse}</Badge> },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) =>
          write ? (
            <RowActions label={t.inventory.actions.rowActions(row.original.name)}>
              <RowAction onClick={() => onEdit(row.original)} data-action="row-edit-supplier">
                {t.inventory.actions.edit}
              </RowAction>
            </RowActions>
          ) : null,
      },
    ],
    [t, c, write, onEdit],
  );
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-panel="suppliers">
      {write ? (
        <Toolbar>
          <Button size="sm" variant="secondary" onClick={onAdd} data-action="add-supplier">
            {t.inventory.actions.addSupplier}
          </Button>
        </Toolbar>
      ) : null}
      {suppliers.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-suppliers">
          {c.none}
        </p>
      ) : (
        <DataTable label={c.tableLabel} columns={columns} data={paged.shown} pager={paged.pager} rowData={(s) => ({ 'data-supplier': s.id })} />
      )}
    </div>
  );
}

// ------------------------------------------------------------- movements

function MovementsTab({
  state,
  t,
  locale,
  onPrevious,
  onNext,
  onSize,
}: {
  state: MovementsState;
  t: Strings;
  locale: string;
  onPrevious: () => void;
  onNext: () => void;
  onSize: (size: number) => void;
}) {
  const c = t.inventory.movements;
  const columns = useMemo<Column<MovementView>[]>(
    () => [
      { id: 'date', header: c.cols.date, cell: ({ row }) => <span className="whitespace-nowrap font-mono text-meta">{dayOf(row.original.occurredOn, locale)}</span> },
      { id: 'item', header: c.cols.item, cell: ({ row }) => <span data-part="item">{row.original.itemName}</span> },
      { id: 'kind', header: c.cols.kind, cell: ({ row }) => <Badge tone={row.original.kind === 'received' || row.original.kind === 'returned' ? 'paid' : 'skipped'} data-part="kind">{c.kinds[row.original.kind]}</Badge> },
      {
        id: 'qty',
        header: c.cols.qty,
        cell: ({ row }) => (
          <span className="tabular-nums font-semibold" data-part="qty">
            {movementSign(row.original.kind, row.original.qty)}
            {num(Math.abs(row.original.qty))}
          </span>
        ),
      },
      { id: 'by', header: c.cols.by, cell: ({ row }) => <span>{row.original.actor}</span> },
      {
        id: 'detail',
        header: c.cols.detail,
        cell: ({ row }) => {
          const m = row.original;
          const parts = [
            m.supplierName ? c.from(m.supplierName) : null,
            m.billRef ? c.bill(m.billRef) : null,
            m.unitCostPaise !== null ? c.cost(paise(m.unitCostPaise)) : null,
            m.reason,
          ].filter(Boolean);
          return <span className="text-muted-foreground" data-part="detail">{parts.join(' · ')}</span>;
        },
      },
    ],
    [c, locale],
  );

  if (state.failed && !state.page) {
    return (
      <p role="alert" className="m-0 text-body text-destructive" data-part="movements-failed">
        {t.inventory.failed}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-panel="movements">
      {!state.page ? (
        <SkeletonTable columns={[c.cols.date, c.cols.item, c.cols.kind, c.cols.qty, c.cols.by, c.cols.detail]} />
      ) : state.page.items.length === 0 && state.index === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-movements">
          {c.none}
        </p>
      ) : (
        <DataTable
          label={c.tableLabel}
          columns={columns}
          data={state.page.items}
          rowData={(m) => ({ 'data-movement': m.id })}
          pager={{
            kind: 'cursor',
            pageSize: state.size,
            hasPrevious: state.index > 0,
            hasNext: Boolean(state.page.nextCursor),
            onPrevious,
            onNext,
            onPageSize: onSize,
            sizes: PAGE_SIZES,
            labels: { previous: c.previous, next: c.next, page: c.page(state.index + 1), show: c.rowsPerPage },
          }}
        />
      )}
    </div>
  );
}
