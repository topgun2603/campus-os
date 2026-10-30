import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, DatePicker, Input, Label } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { bedLabels, fitsBlock, initials, instantOf, isActive, span } from './facilities.js';
import { FacilitiesError } from './facilities.source.js';
import type {
  BedView,
  BlockKind,
  BlockView,
  FacilitiesSource,
  HostelGrid,
  HostelPupil,
  MaintenanceSnapshot,
  MaintenanceStaff,
  RoomView,
  SpacesSnapshot,
  TicketFilter,
  TicketPriority,
  TicketView,
} from './facilities.source.js';

/**
 * /facilities: the hostel's bed grid, maintenance jobs and bookable spaces
 * (S4-WEB-04). The console's half of S4-API-05.
 *
 * Two modules, because the halves differ in what they expose. `hostel` is who
 * sleeps in which bed - child-safety data - and its tab is drawn only for a
 * person who holds it; `facilities` is jobs and spaces, which name no child.
 * R reads, W allots / raises / books, and A (on facilities) assigns, closes and
 * adds spaces - a grant, never a role name. The screen offers the controls the
 * level allows and shows whatever the API still refuses, in the API's words.
 *
 * Nothing here takes money. Hostel fees are the school's own fee flow.
 */
const HOSTEL = 'hostel';
const FACILITIES = 'facilities';
const SEARCH_DELAY_MS = 250;
const ease = [0.22, 1, 0.36, 1] as const;

type Tab = 'hostel' | 'maintenance' | 'spaces';

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** What to say about a refused or failed write. The API's sentence wins; it names the mistake. */
export function writeFailure(t: Strings, error: unknown): string {
  if (error instanceof FacilitiesError) {
    if (error.status === 0) return t.facilities.offlineWrite;
    if (error.said) return error.said;
  }
  return t.facilities.actionFailed;
}

/** Which of the five states a tab is in. Offline is the banner above, not a state. */
export function sectionStatus({
  t,
  loaded,
  empty,
  failure,
  offline,
  roles,
  moduleName,
  emptyWhat,
  emptyNote,
  onRetry,
}: {
  t: Strings;
  /** Whether the section has loaded. */
  loaded: boolean;
  /** Whether what loaded is nothing at all. */
  empty: boolean;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  moduleName: string;
  emptyWhat: string;
  emptyNote: string;
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: moduleName, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.facilities.offline : t.facilities.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!loaded) return { kind: 'loading' };
  if (empty) return { kind: 'empty', what: emptyWhat, action: t.facilities.refresh, onAction: onRetry, note: emptyNote };
  return { kind: 'ready' };
}

/** The level held on a module; undefined with no modules context, null without the module. */
export function useLevel(module: string): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === module)?.level ?? null;
}

const mayWriteAt = (level: string | null | undefined) => level === undefined || level === 'W' || level === 'A';
const mayAdminAt = (level: string | null | undefined) => level === undefined || level === 'A';
const mayRead = (level: string | null | undefined) => level === undefined || level !== null;

/** Tracks the browser's connection, and calls back when it returns. */
function useOnline(onBack: () => void): boolean {
  const [offline, setOffline] = useState(isOffline);
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const up = () => {
      setOffline(false);
      back.current();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, []);
  return offline;
}

/** One section's data: loading, loaded, failed, and a quiet re-read after a change. */
function useSection<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const token = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const read = useCallback((quiet: boolean) => {
    const mine = ++token.current;
    if (!quiet) {
      setFailure(null);
      setData(null);
    }
    return loader
      .current()
      .then((next) => {
        if (mine !== token.current) return;
        setData(next);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current || quiet) return;
        setFailure(error instanceof FacilitiesError ? error.status : 0);
      });
  }, []);
  useEffect(() => {
    void read(false);
    return () => {
      token.current += 1;
    };
  }, [read]);
  return { data, setData, failure, loadedAt, reload: () => void read(false), refresh: () => void read(true) };
}

const select =
  'h-10 w-full rounded-inner border border-border-strong bg-card px-3 text-body text-foreground';

export function FacilitiesScreen({ source }: { source: FacilitiesSource }) {
  const t = useStrings();
  const modules = useModules();
  const { user } = useTenant();
  const hostel = useLevel(HOSTEL);
  const facilities = useLevel(FACILITIES);

  const tabs: Tab[] = [];
  if (mayRead(hostel)) tabs.push('hostel');
  if (mayRead(facilities)) tabs.push('maintenance', 'spaces');
  const [tab, setTab] = useState<Tab>(tabs[0] ?? 'hostel');
  const shown: Tab = tabs.includes(tab) ? tab : (tabs[0] ?? 'hostel');

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-screen="facilities">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.facilities.title}</h1>
        <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.facilities.lead}</p>
      </header>

      {modules && tabs.length === 0 ? (
        <Screen
          status={{ kind: 'noPermission', module: t.facilities.module, roles: [...user.roles], onRefused: () => undefined }}
          skeleton={null}
        >
          {null}
        </Screen>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t.facilities.title}>
            {tabs.map((id) => (
              <Button
                key={id}
                size="sm"
                variant={shown === id ? 'default' : 'secondary'}
                role="tab"
                aria-selected={shown === id}
                data-tab={id}
                onClick={() => setTab(id)}
              >
                {t.facilities.tabs[id]}
              </Button>
            ))}
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={shown}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease }}
            >
              {shown === 'hostel' ? (
                <HostelTab source={source} write={mayWriteAt(hostel)} />
              ) : shown === 'maintenance' ? (
                <MaintenanceTab source={source} write={mayWriteAt(facilities)} admin={mayAdminAt(facilities)} />
              ) : (
                <SpacesTab source={source} write={mayWriteAt(facilities)} admin={mayAdminAt(facilities)} />
              )}
            </motion.div>
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

/** The shared frame of a tab: banners, then the five states around the content. */
function TabFrame({
  status,
  offline,
  loadedAt,
  hasData,
  write,
  notice,
  skeleton,
  children,
}: {
  status: ScreenStatus;
  offline: boolean;
  loadedAt: Date | null;
  hasData: boolean;
  write: boolean;
  notice: string | null;
  skeleton: ReactNode;
  children: ReactNode;
}) {
  const t = useStrings();
  return (
    <Screen status={status} {...(offline && hasData && loadedAt ? { offline: { since: loadedAt } } : {})} skeleton={skeleton}>
      <div className="flex flex-col gap-[var(--ais-space-base)]">
        {!write ? (
          <p
            className="m-0 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
            data-part="read-only"
          >
            {t.facilities.readOnly}
          </p>
        ) : offline ? (
          <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
            {t.facilities.offlineWrite}
          </p>
        ) : null}
        <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
          {notice}
        </p>
        {children}
      </div>
    </Screen>
  );
}

function StatCards({ cells }: { cells: { key: string; label: string; value: number; danger?: boolean }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-part="stats">
      {cells.map((c) => (
        <Card key={c.key} pad="default" className="flex flex-col gap-1" data-stat={c.key}>
          <span className="text-meta text-muted-foreground">{c.label}</span>
          <span
            className={c.danger && c.value > 0 ? 'text-page-title font-extrabold text-destructive' : 'text-page-title font-extrabold'}
            data-part="value"
          >
            {c.value.toLocaleString('en-IN')}
          </span>
        </Card>
      ))}
    </div>
  );
}

function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <Card pad="default" className="flex flex-col gap-3">
      <Skeleton width="30%" height={18} />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={48} />
      ))}
    </Card>
  );
}

function ErrorLine({ id, message }: { id: string; message: string | null }) {
  return message ? (
    <p role="alert" className="m-0 text-body text-destructive" data-part={id}>
      {message}
    </p>
  ) : null;
}

// ================================================================ hostel

interface Picked {
  bed: BedView;
  room: RoomView;
  block: BlockView;
}

function HostelTab({ source, write }: { source: FacilitiesSource; write: boolean }) {
  const t = useStrings();
  const { user } = useTenant();
  const section = useSection<HostelGrid>(() => source.grid());
  const offline = useOnline(() => {
    if (section.failure !== null) section.reload();
  });
  const [picked, setPicked] = useState<Picked | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  const grid = section.data;
  const can = write && !offline;
  const changed = (message: string) => {
    setNotice(message);
    setPicked(null);
    setAdding(null);
    section.refresh();
  };

  const status = sectionStatus({
    t,
    loaded: grid !== null,
    empty: grid !== null && grid.blocks.length === 0 && !can,
    failure: section.failure,
    offline,
    roles: user.roles,
    moduleName: t.facilities.hostelModule,
    emptyWhat: t.facilities.hostel.empty,
    emptyNote: t.facilities.hostel.emptyLead,
    onRetry: section.reload,
  });

  return (
    <TabFrame
      status={status}
      offline={offline}
      loadedAt={section.loadedAt}
      hasData={grid !== null}
      write={write}
      notice={notice}
      skeleton={
        <div className="flex flex-col gap-[var(--ais-space-base)]" data-part="skeleton">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Card key={i} pad="default" className="flex flex-col gap-2">
                <Skeleton width="50%" height={12} />
                <Skeleton width="40%" height={26} />
              </Card>
            ))}
          </div>
          <CardSkeleton rows={4} />
        </div>
      }
    >
      {grid ? (
        <>
          <p className="m-0 text-meta text-muted-foreground" data-part="child-safety">
            {t.facilities.hostel.childSafety}
          </p>
          <StatCards
            cells={[
              { key: 'beds', label: t.facilities.hostel.stats.beds, value: grid.totals.beds },
              { key: 'occupied', label: t.facilities.hostel.stats.occupied, value: grid.totals.occupied },
              { key: 'free', label: t.facilities.hostel.stats.free, value: grid.totals.free },
              { key: 'maintenance', label: t.facilities.hostel.stats.maintenance, value: grid.totals.maintenance },
            ]}
          />
          <Legend t={t} />
          <div className="grid gap-[var(--ais-space-base)] lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
            <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-panel="grid">
              {grid.blocks.length === 0 ? (
                <Card pad="default">
                  <p className="m-0 text-body text-muted-foreground" data-part="no-blocks">
                    {t.facilities.hostel.empty}
                  </p>
                </Card>
              ) : (
                grid.blocks.map((block, index) => (
                  <motion.div
                    key={block.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: Math.min(index, 6) * 0.03, ease }}
                  >
                    <BlockCard
                      block={block}
                      t={t}
                      picked={picked?.bed.id ?? null}
                      onPick={(bed, room) => setPicked({ bed, room, block })}
                      canAddRoom={can}
                      addingRoom={adding === block.id}
                      onAddRoom={() => setAdding(adding === block.id ? null : block.id)}
                      source={source}
                      onRoomAdded={(label) => changed(t.facilities.hostel.roomAdded(label))}
                    />
                  </motion.div>
                ))
              )}
              {can ? (
                <Card pad="default" className="flex flex-col gap-3" data-panel="new-block">
                  {adding === 'block' ? (
                    <BlockForm source={source} onDone={(name) => changed(t.facilities.hostel.blockAdded(name))} onCancel={() => setAdding(null)} />
                  ) : (
                    <Button size="sm" variant="secondary" data-action="block-open" onClick={() => setAdding('block')}>
                      {t.facilities.hostel.addBlock}
                    </Button>
                  )}
                </Card>
              ) : null}
            </div>
            <div className="min-w-0">
              <AnimatePresence mode="wait" initial={false}>
                {picked ? (
                  <motion.div
                    key={picked.bed.id}
                    initial={{ opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.18, ease }}
                  >
                    <BedPanel
                      picked={picked}
                      t={t}
                      write={can}
                      source={source}
                      onClose={() => setPicked(null)}
                      onAllotted={(name, bed) => changed(t.facilities.hostel.allotted(name, bed))}
                      onVacated={(name) => changed(t.facilities.hostel.vacated(name))}
                    />
                  </motion.div>
                ) : (
                  <Card pad="default" key="hint" data-part="bed-hint">
                    <CardDescription>{can ? t.facilities.hostel.pickHint : t.facilities.hostel.pickHintRead}</CardDescription>
                  </Card>
                )}
              </AnimatePresence>
            </div>
          </div>
        </>
      ) : null}
    </TabFrame>
  );
}

function Legend({ t }: { t: Strings }) {
  const items: { state: BedView['state']; label: string }[] = [
    { state: 'occupied', label: t.facilities.hostel.legend.occupied },
    { state: 'free', label: t.facilities.hostel.legend.free },
    { state: 'maintenance', label: t.facilities.hostel.legend.maintenance },
    { state: 'retired', label: t.facilities.hostel.legend.retired },
  ];
  return (
    <ul className="m-0 flex list-none flex-wrap gap-3 p-0 text-meta text-muted-foreground" data-part="legend">
      {items.map((i) => (
        <li key={i.state} className="flex items-center gap-1.5">
          <span className={`inline-block h-3 w-3 rounded-sm ${bedClass(i.state, false)}`} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** Green occupied, outline free, peach in maintenance (the prototype's key), grey retired. */
function bedClass(state: BedView['state'], chosen: boolean): string {
  const ring = chosen ? ' ring-2 ring-[var(--ais-pill-selected-ink)]' : '';
  switch (state) {
    case 'occupied':
      return `bg-[var(--ais-pill-paid-bg)] text-[var(--ais-pill-paid-ink)] border border-[var(--ais-pill-paid-ink)]${ring}`;
    case 'maintenance':
      return `bg-[var(--ais-pill-pending-bg)] text-[var(--ais-pill-pending-ink)] border border-[var(--ais-pill-pending-ink)]${ring}`;
    case 'retired':
      return `bg-[var(--ais-pill-skipped-bg)] text-[var(--ais-pill-skipped-ink)] border border-border opacity-60${ring}`;
    default:
      return `bg-card text-foreground border border-border-strong${ring}`;
  }
}

function BlockCard({
  block,
  t,
  picked,
  onPick,
  canAddRoom,
  addingRoom,
  onAddRoom,
  source,
  onRoomAdded,
}: {
  block: BlockView;
  t: Strings;
  picked: string | null;
  onPick: (bed: BedView, room: RoomView) => void;
  canAddRoom: boolean;
  addingRoom: boolean;
  onAddRoom: () => void;
  source: FacilitiesSource;
  onRoomAdded: (label: string) => void;
}) {
  return (
    <Card pad="default" className="flex flex-col gap-3" data-block={block.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>{block.name}</CardTitle>
          <CardDescription>{t.facilities.hostel.blockKind[block.kind]}</CardDescription>
        </div>
        {canAddRoom ? (
          <Button size="sm" variant="secondary" data-action="room-open" onClick={onAddRoom}>
            {t.facilities.hostel.addRoom}
          </Button>
        ) : null}
      </div>
      <AnimatePresence initial={false}>
        {addingRoom && canAddRoom ? (
          <motion.div
            key="room-form"
            className="overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
          >
            <RoomForm blockId={block.id} source={source} onDone={onRoomAdded} onCancel={onAddRoom} />
          </motion.div>
        ) : null}
      </AnimatePresence>
      {block.rooms.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-rooms">
          {t.facilities.hostel.noRooms}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {block.rooms.map((room) => (
            <li key={room.id} data-room={room.id} data-in-maintenance={room.inMaintenance ? 'true' : 'false'}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-row-title font-semibold">{t.facilities.hostel.room(room.label)}</span>
                <span className="text-meta text-muted-foreground">{t.facilities.hostel.floor(room.floor)}</span>
                {room.inMaintenance ? (
                  <Badge tone="pending" data-part="room-maintenance">
                    {t.facilities.hostel.inMaintenance}
                  </Badge>
                ) : null}
              </div>
              <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0">
                {room.beds.map((bed) => (
                  <li key={bed.id}>
                    <button
                      type="button"
                      className={`flex h-12 min-w-12 flex-col items-center justify-center rounded-inner px-2 text-meta font-semibold ${bedClass(bed.state, picked === bed.id)}`}
                      data-bed={bed.id}
                      data-state={bed.state}
                      aria-pressed={picked === bed.id}
                      aria-label={t.facilities.hostel.bedAria(bed.label, t.facilities.hostel.legend[bed.state], bed.occupant?.name ?? null)}
                      disabled={bed.state === 'retired'}
                      onClick={() => onPick(bed, room)}
                    >
                      <span>{bed.label}</span>
                      {bed.occupant ? <span data-part="initials">{initials(bed.occupant.name)}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

function BlockForm({
  source,
  onDone,
  onCancel,
}: {
  source: FacilitiesSource;
  onDone: (name: string) => void;
  onCancel: () => void;
}) {
  const t = useStrings();
  const { branches, branch } = useTenant();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<BlockKind>('mixed');
  const [branchId, setBranchId] = useState(branch?.id ?? branches[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  const submit = () => {
    if (busy || !name.trim() || !branchId) return;
    setBusy(true);
    setError(null);
    source
      .addBlock({ branchId, name: name.trim(), kind })
      .then((block) => onDone(block.name))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className="flex flex-col gap-3"
      data-form="block"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="block-name">{t.facilities.hostel.blockName}</Label>
          <Input id="block-name" value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="block-kind">{t.facilities.hostel.blockKindLabel}</Label>
          <select id="block-kind" className={select} value={kind} onChange={(e) => setKind(e.target.value as BlockKind)}>
            {(['boys', 'girls', 'mixed'] as const).map((k) => (
              <option key={k} value={k}>
                {t.facilities.hostel.blockKind[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="block-campus">{t.facilities.campus}</Label>
          <select id="block-campus" className={select} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ErrorLine id="block-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !name.trim()} data-action="block-save">
          {busy ? t.facilities.saving : t.facilities.hostel.saveBlock}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-action="block-cancel">
          {t.facilities.cancel}
        </Button>
      </div>
    </form>
  );
}

function RoomForm({
  blockId,
  source,
  onDone,
  onCancel,
}: {
  blockId: string;
  source: FacilitiesSource;
  onDone: (label: string) => void;
  onCancel: () => void;
}) {
  const t = useStrings();
  const [label, setLabel] = useState('');
  const [floor, setFloor] = useState('0');
  const [count, setCount] = useState('4');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();
  const beds = bedLabels(Number(count));

  const submit = () => {
    if (busy || !label.trim() || beds.length === 0 || !Number.isInteger(Number(floor))) return;
    setBusy(true);
    setError(null);
    source
      .addRoom(blockId, { label: label.trim(), floor: Number(floor), beds })
      .then((room) => onDone(room.label))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] p-3"
      data-form="room"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`room-label-${blockId}`}>{t.facilities.hostel.roomLabel}</Label>
          <Input id={`room-label-${blockId}`} value={label} maxLength={40} autoComplete="off" onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`room-floor-${blockId}`}>{t.facilities.hostel.floorLabel}</Label>
          <Input id={`room-floor-${blockId}`} type="number" value={floor} onChange={(e) => setFloor(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`room-beds-${blockId}`}>{t.facilities.hostel.bedsLabel}</Label>
          <Input id={`room-beds-${blockId}`} type="number" min={1} max={40} value={count} onChange={(e) => setCount(e.target.value)} />
        </div>
      </div>
      <ErrorLine id="room-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !label.trim() || beds.length === 0} data-action="room-save">
          {busy ? t.facilities.saving : t.facilities.hostel.saveRoom}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-action="room-cancel">
          {t.facilities.cancel}
        </Button>
      </div>
    </form>
  );
}

/** What is known of one bed: who is in it, with Vacate; or, when free, the picker to allot it. */
function BedPanel({
  picked,
  t,
  write,
  source,
  onClose,
  onAllotted,
  onVacated,
}: {
  picked: Picked;
  t: Strings;
  write: boolean;
  source: FacilitiesSource;
  onClose: () => void;
  onAllotted: (name: string, bed: string) => void;
  onVacated: (name: string) => void;
}) {
  const { bed, room, block } = picked;
  const where = `${block.name} / ${room.label} / ${bed.label}`;
  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="bed" data-bed-state={bed.state}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <CardTitle>{where}</CardTitle>
          <CardDescription>{t.facilities.hostel.legend[bed.state]}</CardDescription>
        </div>
        <Button size="sm" variant="ghost" onClick={onClose} data-action="bed-close">
          {t.facilities.close}
        </Button>
      </div>
      {bed.state === 'occupied' && bed.occupant ? (
        <VacatePanel
          allotmentId={bed.occupant.allotmentId}
          name={bed.occupant.name}
          label={bed.occupant.label}
          since={bed.occupant.allottedOn}
          t={t}
          write={write}
          source={source}
          onVacated={onVacated}
        />
      ) : bed.state === 'free' ? (
        write ? (
          <AllotPanel bed={bed} block={block} where={where} t={t} source={source} onAllotted={onAllotted} />
        ) : null
      ) : bed.state === 'maintenance' ? (
        <p className="m-0 text-body text-muted-foreground" data-part="bed-maintenance">
          {t.facilities.hostel.roomClosed}
        </p>
      ) : null}
    </Card>
  );
}

function VacatePanel({
  allotmentId,
  name,
  label,
  since,
  t,
  write,
  source,
  onVacated,
}: {
  allotmentId: string;
  name: string;
  label: string | null;
  since: string;
  t: Strings;
  write: boolean;
  source: FacilitiesSource;
  onVacated: (name: string) => void;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();
  const day = new Date(`${since}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });

  const run = () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    source
      .vacate(allotmentId, note)
      .then(() => onVacated(name))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <div className="flex flex-col gap-2" data-part="occupant">
      <p className="m-0 text-body font-semibold" data-part="occupant-name">
        {name}
        {label ? <span className="text-meta text-muted-foreground"> · {label}</span> : null}
      </p>
      <p className="m-0 text-meta text-muted-foreground">{t.facilities.hostel.since(day)}</p>
      {write && !asking ? (
        <Button size="sm" variant="secondary" data-action="vacate-open" onClick={() => setAsking(true)}>
          {t.facilities.hostel.vacate}
        </Button>
      ) : null}
      <AnimatePresence initial={false}>
        {write && asking ? (
          <motion.form
            key="vacate"
            className="flex flex-col gap-2 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            data-form="vacate"
            onSubmit={(e) => {
              e.preventDefault();
              run();
            }}
          >
            <p className="m-0 text-body">{t.facilities.hostel.vacateAsk(name)}</p>
            <Label htmlFor={`vacate-${allotmentId}`}>{t.facilities.hostel.vacateNote}</Label>
            <Input id={`vacate-${allotmentId}`} value={note} maxLength={300} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
            <ErrorLine id="vacate-error" message={error} />
            <div className="flex gap-2">
              <Button type="submit" size="sm" variant="destructive" disabled={busy} data-action="vacate-confirm">
                {busy ? t.facilities.hostel.vacating : t.facilities.hostel.confirmVacate}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(false)} data-action="vacate-keep">
                {t.facilities.hostel.keep}
              </Button>
            </div>
          </motion.form>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function AllotPanel({
  bed,
  block,
  where,
  t,
  source,
  onAllotted,
}: {
  bed: BedView;
  block: BlockView;
  where: string;
  t: Strings;
  source: FacilitiesSource;
  onAllotted: (name: string, bed: string) => void;
}) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<HostelPupil[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [chosen, setChosen] = useState<HostelPupil | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  useEffect(() => {
    if (chosen || q.trim().length < 2) {
      setFound(null);
      return undefined;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      source
        .pupils(q.trim())
        .then((rows) => {
          if (mounted.current) setFound(rows);
        })
        .catch((e: unknown) => {
          if (mounted.current) {
            setFound([]);
            setError(writeFailure(t, e));
          }
        })
        .finally(() => {
          if (mounted.current) setSearching(false);
        });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [q, chosen, source, t, mounted]);

  const submit = () => {
    if (!chosen || busy) return;
    setBusy(true);
    setError(null);
    source
      .allot(bed.id, chosen.id)
      .then(() => onAllotted(chosen.name, where))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className="flex flex-col gap-3"
      data-form="allot"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="m-0 text-meta text-muted-foreground">{t.facilities.hostel.allotLead(t.facilities.hostel.blockKind[block.kind])}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`pupil-${bed.id}`}>{t.facilities.hostel.pupilLabel}</Label>
        <Input
          id={`pupil-${bed.id}`}
          value={chosen ? chosen.name : q}
          placeholder={t.facilities.hostel.pupilPlaceholder}
          autoComplete="off"
          readOnly={chosen !== null}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {chosen ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="chosen">
          {chosen.admissionNo}
          {chosen.label ? ` · ${chosen.label}` : ''}{' '}
          <button type="button" className="underline" onClick={() => setChosen(null)} data-action="change-pupil">
            ×
          </button>
        </p>
      ) : searching ? (
        <p className="m-0 text-meta text-muted-foreground">{t.facilities.hostel.searching}</p>
      ) : found ? (
        found.length === 0 ? (
          <p className="m-0 text-meta text-muted-foreground" data-part="no-pupils">
            {t.facilities.hostel.noPupils}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0" data-part="pupils">
            {found.map((p) => {
              const fits = fitsBlock(block.kind, p.gender);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className="w-full rounded-inner border border-border bg-card px-3 py-2 text-left text-body disabled:opacity-60"
                    data-pupil={p.id}
                    data-fits={fits ? 'true' : 'false'}
                    disabled={!fits}
                    onClick={() => setChosen(p)}
                  >
                    {p.name}{' '}
                    <span className="text-meta text-muted-foreground">
                      {p.admissionNo}
                      {p.label ? ` · ${p.label}` : ''}
                      {!fits ? ` · ${t.facilities.hostel.wrongBlock}` : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )
      ) : null}
      <ErrorLine id="allot-error" message={error} />
      <Button type="submit" size="sm" disabled={!chosen || busy} data-action="allot-confirm">
        {busy ? t.facilities.hostel.allotting : t.facilities.hostel.confirmAllot}
      </Button>
    </form>
  );
}

// ========================================================== maintenance

function MaintenanceTab({ source, write, admin }: { source: FacilitiesSource; write: boolean; admin: boolean }) {
  const t = useStrings();
  const { user } = useTenant();
  const [filter, setFilter] = useState<TicketFilter>('active');
  const asked = useRef<TicketFilter>('active');
  asked.current = filter;
  const section = useSection<MaintenanceSnapshot>(() => source.maintenance(asked.current));
  const offline = useOnline(() => {
    if (section.failure !== null) section.reload();
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [raising, setRaising] = useState(false);

  const snapshot = section.data;
  const can = write && !offline;
  const changed = (message: string) => {
    setNotice(message);
    setRaising(false);
    section.refresh();
  };
  const changeFilter = (next: TicketFilter) => {
    setFilter(next);
    asked.current = next;
    source
      .tickets(next)
      .then((tickets) => section.setData((s) => (s ? { ...s, tickets } : s)))
      .catch(() => undefined);
  };

  const status = sectionStatus({
    t,
    loaded: snapshot !== null,
    empty:
      snapshot !== null &&
      snapshot.tickets.total === 0 &&
      snapshot.rooms.length === 0 &&
      snapshot.spaces.length === 0 &&
      filter === 'active',
    failure: section.failure,
    offline,
    roles: user.roles,
    moduleName: t.facilities.facilitiesModule,
    emptyWhat: t.facilities.maintenance.empty,
    emptyNote: t.facilities.maintenance.emptyLead,
    onRetry: section.reload,
  });

  return (
    <TabFrame
      status={status}
      offline={offline}
      loadedAt={section.loadedAt}
      hasData={snapshot !== null}
      write={write}
      notice={notice}
      skeleton={
        <div className="flex flex-col gap-[var(--ais-space-base)]" data-part="skeleton">
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Card key={i} pad="default" className="flex flex-col gap-2">
                <Skeleton width="50%" height={12} />
                <Skeleton width="40%" height={26} />
              </Card>
            ))}
          </div>
          <CardSkeleton rows={4} />
        </div>
      }
    >
      {snapshot ? (
        <>
          <StatCards
            cells={[
              { key: 'open', label: t.facilities.maintenance.stats.open, value: snapshot.overview.openTickets },
              { key: 'urgent', label: t.facilities.maintenance.stats.urgent, value: snapshot.overview.urgentTickets, danger: true },
              { key: 'closed-rooms', label: t.facilities.maintenance.stats.closedRooms, value: snapshot.overview.roomsInMaintenance },
            ]}
          />
          <Card pad="default" className="flex flex-col gap-3" data-panel="tickets">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle>{t.facilities.maintenance.heading}</CardTitle>
              {can && !raising ? (
                <Button size="sm" variant="secondary" data-action="raise-open" onClick={() => setRaising(true)}>
                  {t.facilities.maintenance.raise}
                </Button>
              ) : null}
            </div>
            <AnimatePresence initial={false}>
              {can && raising ? (
                <motion.div
                  key="raise"
                  className="overflow-hidden"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease }}
                >
                  <RaiseForm
                    snapshot={snapshot}
                    source={source}
                    onDone={(title) => changed(t.facilities.maintenance.raised(title))}
                    onCancel={() => setRaising(false)}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.facilities.maintenance.heading}>
              {(['active', 'closed', 'all'] as const).map((f) => (
                <Button
                  key={f}
                  size="sm"
                  variant={filter === f ? 'default' : 'secondary'}
                  aria-pressed={filter === f}
                  data-filter={f}
                  onClick={() => changeFilter(f)}
                >
                  {t.facilities.maintenance.filters[f]}
                </Button>
              ))}
            </div>
            {snapshot.tickets.items.length === 0 ? (
              <p className="m-0 text-body text-muted-foreground" data-part="no-tickets">
                {t.facilities.maintenance.noTickets}
              </p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.facilities.maintenance.heading}>
                {snapshot.tickets.items.map((ticket, index) => (
                  <motion.li
                    key={ticket.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
                    data-ticket={ticket.id}
                  >
                    <TicketRow ticket={ticket} t={t} write={can} admin={admin && !offline} source={source} onChanged={changed} />
                  </motion.li>
                ))}
              </ul>
            )}
          </Card>
        </>
      ) : null}
    </TabFrame>
  );
}

const PRIORITY_TONE = { urgent: 'highRisk', normal: 'read', low: 'skipped' } as const;
const STATUS_TONE = { open: 'pending', assigned: 'selected', closed: 'paid' } as const;

function RaiseForm({
  snapshot,
  source,
  onDone,
  onCancel,
}: {
  snapshot: MaintenanceSnapshot;
  source: FacilitiesSource;
  onDone: (title: string) => void;
  onCancel: () => void;
}) {
  const t = useStrings();
  const [target, setTarget] = useState('');
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [priority, setPriority] = useState<TicketPriority>('normal');
  const [closesRoom, setClosesRoom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();
  const isRoom = target.startsWith('room:');

  const submit = () => {
    if (busy || !target || !title.trim()) return;
    const [kind, id] = target.split(':') as ['room' | 'space', string];
    setBusy(true);
    setError(null);
    source
      .raise({
        target: { kind, id },
        title: title.trim(),
        ...(detail.trim() ? { detail: detail.trim() } : {}),
        priority,
        closesRoom: kind === 'room' && closesRoom,
      })
      .then((ticket) => onDone(ticket.title))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] p-3"
      data-form="raise"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="raise-target">{t.facilities.maintenance.target}</Label>
          <select id="raise-target" className={select} value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">{t.facilities.maintenance.pickTarget}</option>
            {snapshot.rooms.length ? (
              <optgroup label={t.facilities.maintenance.roomsGroup}>
                {snapshot.rooms.map((r) => (
                  <option key={r.id} value={`room:${r.id}`}>
                    {r.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {snapshot.spaces.length ? (
              <optgroup label={t.facilities.maintenance.spacesGroup}>
                {snapshot.spaces.map((s) => (
                  <option key={s.id} value={`space:${s.id}`}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="raise-priority">{t.facilities.maintenance.priorityLabel}</Label>
          <select id="raise-priority" className={select} value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
            {(['low', 'normal', 'urgent'] as const).map((p) => (
              <option key={p} value={p}>
                {t.facilities.maintenance.priority[p]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="raise-title">{t.facilities.maintenance.titleLabel}</Label>
        <Input id="raise-title" value={title} maxLength={200} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="raise-detail">{t.facilities.maintenance.detailLabel}</Label>
        <Input id="raise-detail" value={detail} maxLength={1000} autoComplete="off" onChange={(e) => setDetail(e.target.value)} />
      </div>
      {isRoom ? (
        <label className="flex items-center gap-2 text-body" htmlFor="raise-closes">
          <input id="raise-closes" type="checkbox" checked={closesRoom} onChange={(e) => setClosesRoom(e.target.checked)} />
          {t.facilities.maintenance.closesRoomLabel}
        </label>
      ) : null}
      <ErrorLine id="raise-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !target || !title.trim()} data-action="raise-save">
          {busy ? t.facilities.maintenance.raising : t.facilities.maintenance.saveTicket}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-action="raise-cancel">
          {t.facilities.cancel}
        </Button>
      </div>
    </form>
  );
}

function TicketRow({
  ticket,
  t,
  write,
  admin,
  source,
  onChanged,
}: {
  ticket: TicketView;
  t: Strings;
  write: boolean;
  admin: boolean;
  source: FacilitiesSource;
  onChanged: (message: string) => void;
}) {
  const [asking, setAsking] = useState<'assign' | 'close' | null>(null);
  const [resolution, setResolution] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<MaintenanceStaff[] | null>(null);
  const [chosen, setChosen] = useState<MaintenanceStaff | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  useEffect(() => {
    if (asking !== 'assign' || chosen || q.trim().length < 2) {
      setFound(null);
      return undefined;
    }
    const timer = setTimeout(() => {
      source
        .staff(q.trim())
        .then((rows) => {
          if (mounted.current) setFound(rows);
        })
        .catch((e: unknown) => {
          if (mounted.current) {
            setFound([]);
            setError(writeFailure(t, e));
          }
        });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [q, chosen, asking, source, t, mounted]);

  const run = (call: () => Promise<unknown>, message: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    call()
      .then(() => {
        if (mounted.current) setAsking(null);
        onChanged(message);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  const active = isActive(ticket);
  return (
    <div className="rounded-inner border border-border bg-card p-3" data-part="ticket" data-status={ticket.status} data-priority={ticket.priority}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-body font-semibold" data-part="title">
            {ticket.title}
          </p>
          <p className="m-0 text-meta text-muted-foreground" data-part="target">
            {ticket.targetLabel}
            {ticket.assignedStaffName ? ` · ${t.facilities.maintenance.assignedTo(ticket.assignedStaffName)}` : ''}
          </p>
        </div>
        {ticket.closesRoom && active ? (
          <Badge tone="pending" data-part="closes-room">
            {t.facilities.maintenance.closesRoom}
          </Badge>
        ) : null}
        <Badge tone={PRIORITY_TONE[ticket.priority]} data-part="priority">
          {t.facilities.maintenance.priority[ticket.priority]}
        </Badge>
        <Badge tone={STATUS_TONE[ticket.status]} data-part="status">
          {t.facilities.maintenance.status[ticket.status]}
        </Badge>
      </div>
      {ticket.resolution ? (
        <p className="m-0 mt-1 text-meta text-muted-foreground" data-part="resolution">
          {t.facilities.maintenance.resolution(ticket.resolution)}
        </p>
      ) : null}
      {write && admin && active && asking === null ? (
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="secondary" disabled={busy} data-action="assign-open" onClick={() => setAsking('assign')}>
            {t.facilities.maintenance.assign}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} data-action="close-open" onClick={() => setAsking('close')}>
            {t.facilities.maintenance.closeJob}
          </Button>
        </div>
      ) : null}
      <AnimatePresence initial={false}>
        {asking === 'assign' ? (
          <motion.div
            key="assign"
            className="mt-2 flex flex-col gap-2 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            data-part="assign-ask"
          >
            <Label htmlFor={`staff-${ticket.id}`}>{t.facilities.maintenance.staffLabel}</Label>
            <Input
              id={`staff-${ticket.id}`}
              value={chosen ? chosen.displayName : q}
              placeholder={t.facilities.maintenance.staffPlaceholder}
              autoComplete="off"
              readOnly={chosen !== null}
              onChange={(e) => setQ(e.target.value)}
            />
            {found ? (
              found.length === 0 ? (
                <p className="m-0 text-meta text-muted-foreground" data-part="no-staff">
                  {t.facilities.maintenance.noStaff}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1 p-0" data-part="staff">
                  {found.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        className="w-full rounded-inner border border-border bg-card px-3 py-2 text-left text-body"
                        data-staff={s.id}
                        onClick={() => setChosen(s)}
                      >
                        {s.displayName} <span className="text-meta text-muted-foreground">{s.staffCode}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : null}
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy || !chosen}
                data-action="assign-confirm"
                onClick={() => chosen && run(() => source.assign(ticket.id, chosen.id), t.facilities.maintenance.assigned(chosen.displayName))}
              >
                {busy ? t.facilities.maintenance.assigning : t.facilities.maintenance.confirmAssign}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} data-action="assign-cancel" onClick={() => setAsking(null)}>
                {t.facilities.cancel}
              </Button>
            </div>
          </motion.div>
        ) : null}
        {asking === 'close' ? (
          <motion.form
            key="close"
            className="mt-2 flex flex-col gap-2 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            data-part="close-ask"
            onSubmit={(e) => {
              e.preventDefault();
              if (resolution.trim().length >= 3) run(() => source.close(ticket.id, resolution.trim()), t.facilities.maintenance.closed(ticket.title));
            }}
          >
            <Label htmlFor={`resolution-${ticket.id}`}>{t.facilities.maintenance.resolutionLabel}</Label>
            <Input id={`resolution-${ticket.id}`} value={resolution} maxLength={500} autoComplete="off" onChange={(e) => setResolution(e.target.value)} />
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={busy || resolution.trim().length < 3} data-action="close-confirm">
                {busy ? t.facilities.maintenance.closing : t.facilities.maintenance.confirmClose}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={busy} data-action="close-cancel" onClick={() => setAsking(null)}>
                {t.facilities.cancel}
              </Button>
            </div>
          </motion.form>
        ) : null}
        {error ? (
          <motion.p
            key="error"
            role="alert"
            className="m-0 mt-2 text-body text-destructive"
            data-part="ticket-error"
            initial={{ opacity: 0, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease }}
          >
            {error}
          </motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

// =============================================================== spaces

function SpacesTab({ source, write, admin }: { source: FacilitiesSource; write: boolean; admin: boolean }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const section = useSection<SpacesSnapshot>(() => source.spaces());
  const offline = useOnline(() => {
    if (section.failure !== null) section.reload();
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState<'space' | 'booking' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  const snapshot = section.data;
  const can = write && !offline;
  const changed = (message: string) => {
    setNotice(message);
    setAdding(null);
    section.refresh();
  };

  const cancel = (id: string) => {
    if (busy) return;
    setBusy(id);
    setError(null);
    source
      .cancelBooking(id)
      .then((b) => changed(t.facilities.spaces.cancelled(b.spaceName)))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(null);
      });
  };

  const status = sectionStatus({
    t,
    loaded: snapshot !== null,
    empty: snapshot !== null && snapshot.spaces.length === 0 && !(admin && !offline),
    failure: section.failure,
    offline,
    roles: user.roles,
    moduleName: t.facilities.facilitiesModule,
    emptyWhat: t.facilities.spaces.empty,
    emptyNote: t.facilities.spaces.emptyLead,
    onRetry: section.reload,
  });

  return (
    <TabFrame
      status={status}
      offline={offline}
      loadedAt={section.loadedAt}
      hasData={snapshot !== null}
      write={write}
      notice={notice}
      skeleton={
        <div className="grid gap-[var(--ais-space-base)] lg:grid-cols-2" data-part="skeleton">
          <CardSkeleton rows={3} />
          <CardSkeleton rows={3} />
        </div>
      }
    >
      {snapshot ? (
        <div className="grid gap-[var(--ais-space-base)] lg:grid-cols-2">
          <Card pad="default" className="flex flex-col gap-3" data-panel="spaces">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{t.facilities.spaces.heading}</CardTitle>
              {admin && !offline && adding !== 'space' ? (
                <Button size="sm" variant="secondary" data-action="space-open" onClick={() => setAdding('space')}>
                  {t.facilities.spaces.addSpace}
                </Button>
              ) : null}
            </div>
            <AnimatePresence initial={false}>
              {admin && !offline && adding === 'space' ? (
                <motion.div
                  key="space-form"
                  className="overflow-hidden"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease }}
                >
                  <SpaceForm source={source} onDone={(name) => changed(t.facilities.spaces.spaceAdded(name))} onCancel={() => setAdding(null)} />
                </motion.div>
              ) : null}
            </AnimatePresence>
            {snapshot.spaces.length === 0 ? (
              <p className="m-0 text-body text-muted-foreground" data-part="no-spaces">
                {t.facilities.spaces.empty}
              </p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.facilities.spaces.heading}>
                {snapshot.spaces.map((s, index) => (
                  <motion.li
                    key={s.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
                    data-space={s.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-inner border border-border bg-card p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-body font-semibold" data-part="name">
                        {s.name}
                      </p>
                      <p className="m-0 text-meta text-muted-foreground">
                        {[s.kind, s.capacity !== null ? t.facilities.spaces.capacity(s.capacity) : null].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className="text-meta text-muted-foreground" data-part="upcoming">
                      {t.facilities.spaces.upcoming(s.upcomingBookings)}
                    </span>
                    {!s.bookable ? (
                      <Badge tone="skipped" data-part="not-bookable">
                        {t.facilities.spaces.notBookable}
                      </Badge>
                    ) : null}
                  </motion.li>
                ))}
              </ul>
            )}
          </Card>

          <Card pad="default" className="flex flex-col gap-3" data-panel="bookings">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{t.facilities.spaces.bookingsHeading}</CardTitle>
              {can && adding !== 'booking' && snapshot.spaces.some((s) => s.bookable) ? (
                <Button size="sm" variant="secondary" data-action="book-open" onClick={() => setAdding('booking')}>
                  {t.facilities.spaces.book}
                </Button>
              ) : null}
            </div>
            <AnimatePresence initial={false}>
              {can && adding === 'booking' ? (
                <motion.div
                  key="book-form"
                  className="overflow-hidden"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease }}
                >
                  <BookForm
                    spaces={snapshot.spaces.filter((s) => s.bookable)}
                    source={source}
                    onDone={(name) => changed(t.facilities.spaces.booked(name))}
                    onCancel={() => setAdding(null)}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <ErrorLine id="cancel-error" message={error} />
            {snapshot.bookings.length === 0 ? (
              <p className="m-0 text-body text-muted-foreground" data-part="no-bookings">
                {t.facilities.spaces.noBookings}
              </p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.facilities.spaces.bookingsHeading}>
                {snapshot.bookings.map((b) => (
                  <li
                    key={b.id}
                    data-booking={b.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-inner border border-border bg-card p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-body font-semibold" data-part="purpose">
                        {b.purpose}
                      </p>
                      <p className="m-0 text-meta text-muted-foreground" data-part="when">
                        {b.spaceName} · {span(b, locale)}
                      </p>
                    </div>
                    {can ? (
                      <Button size="sm" variant="ghost" disabled={busy !== null} data-action="cancel-booking" onClick={() => cancel(b.id)}>
                        {busy === b.id ? t.facilities.spaces.cancelling : t.facilities.spaces.cancelBooking}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}
    </TabFrame>
  );
}

function SpaceForm({ source, onDone, onCancel }: { source: FacilitiesSource; onDone: (name: string) => void; onCancel: () => void }) {
  const t = useStrings();
  const { branches, branch } = useTenant();
  const [name, setName] = useState('');
  const [kind, setKind] = useState('');
  const [capacity, setCapacity] = useState('');
  const [bookable, setBookable] = useState(true);
  const [branchId, setBranchId] = useState(branch?.id ?? branches[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  const submit = () => {
    if (busy || !name.trim() || !branchId) return;
    setBusy(true);
    setError(null);
    const cap = capacity.trim() === '' ? null : Number(capacity);
    source
      .addSpace({
        branchId,
        name: name.trim(),
        ...(kind.trim() ? { kind: kind.trim() } : {}),
        ...(cap !== null && Number.isInteger(cap) && cap >= 0 ? { capacity: cap } : {}),
        bookable,
      })
      .then((space) => onDone(space.name))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] p-3"
      data-form="space"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="space-name">{t.facilities.spaces.spaceName}</Label>
          <Input id="space-name" value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="space-kind">{t.facilities.spaces.kindLabel}</Label>
          <Input id="space-kind" value={kind} maxLength={60} autoComplete="off" onChange={(e) => setKind(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="space-capacity">{t.facilities.spaces.capacityLabel}</Label>
          <Input id="space-capacity" type="number" min={0} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="space-campus">{t.facilities.campus}</Label>
          <select id="space-campus" className={select} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-body" htmlFor="space-bookable">
        <input id="space-bookable" type="checkbox" checked={bookable} onChange={(e) => setBookable(e.target.checked)} />
        {t.facilities.spaces.bookableLabel}
      </label>
      <ErrorLine id="space-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !name.trim()} data-action="space-save">
          {busy ? t.facilities.saving : t.facilities.spaces.saveSpace}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-action="space-cancel">
          {t.facilities.cancel}
        </Button>
      </div>
    </form>
  );
}

function BookForm({
  spaces,
  source,
  onDone,
  onCancel,
}: {
  spaces: { id: string; name: string }[];
  source: FacilitiesSource;
  onDone: (name: string) => void;
  onCancel: () => void;
}) {
  const t = useStrings();
  const [spaceId, setSpaceId] = useState(spaces[0]?.id ?? '');
  const [date, setDate] = useState('');
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('11:00');
  const [purpose, setPurpose] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  const startsAt = instantOf(date, start);
  const endsAt = instantOf(date, end);
  const ready = Boolean(spaceId && startsAt && endsAt && purpose.trim());

  const submit = () => {
    if (busy || !ready || !startsAt || !endsAt) return;
    if (endsAt <= startsAt) {
      setError(t.facilities.spaces.badTimes);
      return;
    }
    setBusy(true);
    setError(null);
    source
      .book({ spaceId, startsAt, endsAt, purpose: purpose.trim() })
      .then((b) => onDone(b.spaceName))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] p-3"
      data-form="book"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5 md:col-span-2">
          <Label htmlFor="book-space">{t.facilities.spaces.spaceLabel}</Label>
          <select id="book-space" className={select} value={spaceId} onChange={(e) => setSpaceId(e.target.value)}>
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="book-date">{t.facilities.spaces.dateLabel}</Label>
          <DatePicker id="book-date" label={t.facilities.spaces.dateLabel} value={date} onChange={setDate} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="book-start">{t.facilities.spaces.startLabel}</Label>
            <Input id="book-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="book-end">{t.facilities.spaces.endLabel}</Label>
            <Input id="book-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="book-purpose">{t.facilities.spaces.purposeLabel}</Label>
        <Input id="book-purpose" value={purpose} maxLength={200} autoComplete="off" onChange={(e) => setPurpose(e.target.value)} />
      </div>
      <ErrorLine id="book-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !ready} data-action="book-confirm">
          {busy ? t.facilities.spaces.booking : t.facilities.spaces.confirmBook}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-action="book-cancel">
          {t.facilities.cancel}
        </Button>
      </div>
    </form>
  );
}
