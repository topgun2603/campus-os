import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, Select } from '../ui/index.js';
import type { Strings } from '../i18n/strings.js';
import { paise } from '../library/library.js';
import { groupKits, yearChoices, yearsAround } from './kits.js';
import type { KitGroup } from './kits.js';
import { KitDialog } from './KitDialogs.js';
import { KitHandout } from './KitHandout.js';
import type { KitDialogState } from './KitDialogs.js';
import { InventoryError } from './inventory.source.js';
import { useYear, useYearChange } from '../shell/tenant-context.js';
import type { ItemView } from './inventory.source.js';
import type { KitSource, KitStructure, KitView } from './kits.source.js';

/**
 * The Kits tab of /inventory (S4-WEB-80): what each standard, section and staff
 * role is given in a year, the console's half of S4-API-85.
 *
 * Kits are read with `inventory` R; W adds, edits, sets the items and copies.
 * The controls follow the grant (`write` from the screen), never a role name,
 * and the API's own sentence is shown in the dialog when it refuses.
 *
 * It loads when the tab is opened and has its own five states inside the
 * inventory screen: a skeleton of cards, an empty year, a failed read, a 403
 * (the grant reaches stock but not this), and offline, when the screen's banner
 * is up and nothing that writes is offered.
 */
export interface KitsTabProps {
  source: KitSource;
  t: Strings;
  /** The stock items the screen loaded: the Items dialog's picker. */
  items: readonly ItemView[];
  /** The year the inventory API names as current. */
  currentYear: string;
  /** Years the signed-in context knows, newest first. */
  knownYears: readonly string[];
  branchId: string | undefined;
  write: boolean;
  offline: boolean;
  roles: readonly string[];
}

export function kitsStatus({
  t,
  kits,
  failure,
  offline,
  year,
  write,
  roles,
  onNew,
  onRetry,
}: {
  t: Strings;
  kits: readonly KitView[] | null;
  failure: number | null;
  offline: boolean;
  year: string;
  write: boolean;
  roles: readonly string[];
  onNew: () => void;
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) return { kind: 'noPermission', module: t.inventory.module, roles: [...roles], onRefused: () => undefined };
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.kits.offline : t.kits.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!kits) return { kind: 'loading' };
  if (kits.length === 0) {
    return write
      ? { kind: 'empty', what: t.kits.empty(year), action: t.kits.newKit, onAction: onNew, note: t.kits.emptyLead }
      : { kind: 'empty', what: t.kits.empty(year), action: t.kits.refresh, onAction: onRetry, note: t.kits.emptyReader };
  }
  return { kind: 'ready' };
}

export function KitsTab({ source, t, items, currentYear, knownYears, branchId, write, offline, roles }: KitsTabProps) {
  // The header's year (S4-WEB-131), or the inventory's own current one when the
  // school has no year yet.
  const [headerYear, setYear] = useYear(currentYear);
  const year = headerYear || currentYear;
  const [kits, setKits] = useState<KitView[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [structure, setStructure] = useState<KitStructure | null>(null);
  const [structureDenied, setStructureDenied] = useState(false);
  const [dialog, setDialog] = useState<KitDialogState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The kit whose hand-out sheet is open (S4-WEB-81), in place of the cards. */
  const [handout, setHandout] = useState<KitView | null>(null);
  const token = useRef(0);
  useYearChange(year, () => setNotice(null));

  const read = useCallback(
    (quiet: boolean) => {
      const mine = ++token.current;
      if (!quiet) {
        setFailure(null);
        setKits(null);
      }
      source
        .list(year, branchId)
        .then((next) => {
          if (mine === token.current) setKits(next);
        })
        .catch((e: unknown) => {
          if (mine !== token.current || quiet) return;
          setFailure(e instanceof InventoryError ? e.status : 0);
        });
      source
        .structure(year, branchId)
        .then((s) => {
          if (mine !== token.current) return;
          setStructure(s);
          setStructureDenied(false);
        })
        .catch((e: unknown) => {
          if (mine !== token.current) return;
          setStructure(null);
          setStructureDenied(e instanceof InventoryError && e.status === 403);
        });
    },
    [source, year, branchId],
  );
  useEffect(() => read(false), [read]);

  const years = useMemo(
    () => yearChoices(knownYears, structure?.years ?? [], yearsAround(currentYear), [year]),
    [knownYears, structure, currentYear, year],
  );
  const groups = useMemo(() => groupKits(kits ?? [], structure?.classes ?? []), [kits, structure]);
  const mayWrite = write && !offline;

  const done = (message: string, next?: KitDialogState) => {
    setNotice(message);
    setDialog(next ?? null);
    read(true);
  };

  const status = kitsStatus({
    t,
    kits,
    failure,
    offline,
    year,
    write: mayWrite,
    roles,
    onNew: () => setDialog({ kind: 'new' }),
    onRetry: () => read(false),
  });

  if (handout) {
    return (
      <KitHandout
        source={source}
        t={t}
        kit={handout}
        kits={kits ?? [handout]}
        structure={structure}
        write={write}
        offline={offline}
        roles={roles}
        onBack={() => {
          setHandout(null);
          read(true);
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-panel="kits">
      <p className="m-0 max-w-[80ch] text-body text-muted-foreground">{t.kits.lead}</p>
      <div className="flex flex-wrap items-center gap-[var(--cos-space-tight)]">
        <Select
          label={t.kits.year}
          value={year}
          onChange={(y) => {
            if (y && y !== year) setYear(y);
          }}
          options={years.map((y) => ({ value: y, label: y }))}
          className="w-40"
          data={{ 'data-filter': 'kit-year' }}
        />
        {mayWrite && kits ? (
          <Button size="sm" onClick={() => setDialog({ kind: 'new' })} data-action="new-kit">
            {t.kits.newKit}
          </Button>
        ) : null}
      </div>
      {mayWrite && structureDenied ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="structure-denied">
          {t.kits.structureDenied}
        </p>
      ) : null}
      <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="kit-notice">
        {notice}
      </p>

      <Screen status={status} skeleton={<KitsSkeleton />}>
        <div className="flex flex-col gap-6" data-part="kit-groups">
          {groups.map((g) => (
            <Group key={g.key} group={g} t={t} write={mayWrite} onDialog={setDialog} onHandout={setHandout} />
          ))}
        </div>
      </Screen>

      <KitDialog
        dialog={dialog}
        t={t}
        source={source}
        items={items}
        kits={kits ?? []}
        year={year}
        years={years}
        structure={structure}
        structureDenied={structureDenied}
        branchId={branchId}
        onClose={() => setDialog(null)}
        onDone={done}
      />
    </div>
  );
}

/** Grey cards in the grid the real ones fill, so nothing moves when they land. */
function KitsSkeleton() {
  return (
    <div className="flex flex-col gap-3" data-part="kits-skeleton">
      <Skeleton width="20%" height={16} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-2 rounded-card border border-border bg-card p-4">
            <Skeleton width="60%" height={16} />
            <Skeleton width="40%" height={12} />
            <Skeleton width="80%" height={12} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Group({
  group,
  t,
  write,
  onDialog,
  onHandout,
}: {
  group: KitGroup;
  t: Strings;
  write: boolean;
  onDialog: (d: KitDialogState) => void;
  onHandout: (kit: KitView) => void;
}) {
  return (
    <section className="flex flex-col gap-3" data-kit-group={group.key}>
      <h2 className="m-0 text-section-title font-bold">
        {group.kind === 'staff' ? t.kits.groups.staffRole(group.title) : group.title}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {group.kits.map((kit) => (
          <KitCard key={kit.id} kit={kit} t={t} write={write} onDialog={onDialog} onHandout={onHandout} />
        ))}
      </div>
    </section>
  );
}

function KitCard({
  kit,
  t,
  write,
  onDialog,
  onHandout,
}: {
  kit: KitView;
  t: Strings;
  write: boolean;
  onDialog: (d: KitDialogState) => void;
  onHandout: (kit: KitView) => void;
}) {
  const lines = [...kit.lines].sort((a, b) => a.ordinal - b.ordinal);
  return (
    <motion.div layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      <Card className="flex h-full flex-col gap-3" data-kit={kit.id} data-active={String(kit.active)}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="m-0 text-row-title font-semibold tracking-row-title" data-part="kit-name">
              {kit.name}
            </h3>
            <p className="m-0 text-meta text-muted-foreground" data-part="kit-meta">
              {[kit.termName ?? t.kits.wholeYear, kit.forKind === 'class' ? (kit.sectionName ? t.kits.section(kit.sectionName) : t.kits.wholeClass) : null]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <Badge tone={kit.active ? 'paid' : 'skipped'} data-part="kit-state">
            {kit.active ? t.kits.active : t.kits.off}
          </Badge>
        </div>
        <p className="m-0 flex flex-wrap gap-x-3 text-body">
          <span data-part="line-count">{t.kits.lineCount(kit.lineCount)}</span>
          <span className="font-semibold tabular-nums" data-part="charged-total">
            {kit.chargedTotalPaise > 0 ? t.kits.chargedTotal(paise(kit.chargedTotalPaise)) : t.kits.freeKit}
          </span>
        </p>
        {lines.length === 0 ? (
          <p className="m-0 text-meta text-muted-foreground" data-part="no-lines">
            {t.kits.noLines}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-meta" data-part="kit-lines">
            {lines.map((l) => (
              <li key={l.id} className="flex justify-between gap-2" data-line={l.id}>
                <span className="min-w-0 truncate">
                  {l.itemName} × {l.qty}
                </span>
                <span className="whitespace-nowrap text-muted-foreground">
                  {l.charged && l.pricePaise !== null ? t.kits.chargedEach(paise(l.pricePaise)) : t.kits.free}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-auto flex flex-wrap gap-2" data-part="kit-actions">
          {kit.active && kit.lineCount > 0 ? (
            <Button size="sm" onClick={() => onHandout(kit)} data-action="kit-handout">
              {t.handout.open}
            </Button>
          ) : null}
          {write ? (
            <>
              <Button size="sm" variant="secondary" onClick={() => onDialog({ kind: 'lines', kit })} data-action="kit-lines">
                {t.kits.actions.lines}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onDialog({ kind: 'edit', kit })} data-action="kit-edit">
                {t.kits.actions.edit}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onDialog({ kind: 'copy', kit })} data-action="kit-copy">
                {t.kits.actions.copy}
              </Button>
            </>
          ) : null}
        </div>
      </Card>
    </motion.div>
  );
}
