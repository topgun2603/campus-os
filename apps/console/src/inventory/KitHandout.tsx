import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Select,
  SkeletonTable,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableWrapper,
  istDay,
} from '../ui/index.js';
import type { Strings } from '../i18n/strings.js';
import { paise } from '../library/library.js';
import { downloadText, fileSlug, pendingCsv } from './handout.js';
import { HandoutDialog } from './HandoutDialogs.js';
import type { HandoutDialogState } from './HandoutDialogs.js';
import { InventoryError } from './inventory.source.js';
import type { KitSection, KitSheet, KitSource, KitStructure, KitView, SheetLine } from './kits.source.js';

/**
 * Handing a kit out (S4-WEB-81), the console's half of S4-API-86, opened from a
 * kit card on the Kits tab.
 *
 * The grid is the checklist: pupils (or staff with the role) down, the kit's
 * lines across, each cell what they have of what they are given with the
 * pending ones marked. A line's header carries the stock on hand and says when
 * it is out or will not cover everyone. Reading needs `inventory` R; handing
 * over and undoing need W, and the API's sentence is shown when it refuses.
 *
 * Printing draws a plain sheet of names, lines, empty tick boxes and a
 * signature column through a print stylesheet - no PDF library.
 */
export interface KitHandoutProps {
  source: KitSource;
  t: Strings;
  kit: KitView;
  /** The year's kits, to switch between without going back. */
  kits: readonly KitView[];
  structure: KitStructure | null;
  write: boolean;
  offline: boolean;
  roles: readonly string[];
  onBack: () => void;
}

/** The sections a kit's sheet can be read for: its own, or every section of its class that is known. */
export function sectionsOf(kit: KitView, structure: KitStructure | null): KitSection[] {
  if (kit.forKind !== 'class') return [];
  if (kit.sectionId) return [{ id: kit.sectionId, name: kit.sectionName ?? '' }];
  return structure?.classes.find((c) => c.id === kit.classId)?.sections ?? [];
}

export function handoutStatus({
  t,
  sheet,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  sheet: KitSheet | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) return { kind: 'noPermission', module: t.inventory.module, roles: [...roles], onRefused: () => undefined };
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.handout.offline : t.handout.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!sheet) return { kind: 'loading' };
  if (sheet.rows.length === 0) {
    return {
      kind: 'empty',
      what: sheet.forKind === 'staff' ? t.handout.emptyStaff : t.handout.emptyClass,
      action: t.handout.refresh,
      onAction: onRetry,
    };
  }
  return { kind: 'ready' };
}

export function KitHandout({ source, t, kit: first, kits, structure, write, offline, roles, onBack }: KitHandoutProps) {
  const [kitId, setKitId] = useState(first.id);
  const kit = kits.find((k) => k.id === kitId) ?? first;
  const sections = useMemo(() => sectionsOf(kit, structure), [kit, structure]);
  const [sectionId, setSectionId] = useState(() => sectionsOf(first, structure)[0]?.id ?? '');
  const [sheet, setSheet] = useState<KitSheet | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [dialog, setDialog] = useState<HandoutDialogState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const token = useRef(0);

  const read = useCallback(
    (quiet: boolean) => {
      const mine = ++token.current;
      if (!quiet) {
        setFailure(null);
        setSheet(null);
      }
      source
        .sheet(kitId, kit.forKind === 'class' && sectionId ? sectionId : undefined)
        .then((s) => {
          if (mine === token.current) setSheet(s);
        })
        .catch((e: unknown) => {
          if (mine !== token.current || quiet) return;
          setFailure(e instanceof InventoryError ? e.status : 0);
        });
    },
    [source, kitId, kit.forKind, sectionId],
  );
  useEffect(() => read(false), [read]);

  const mayWrite = write && !offline;
  const section = sections.find((s) => s.id === sectionId);
  const prices = useMemo(() => new Map(kit.lines.map((l) => [l.id, l.charged ? l.pricePaise : null])), [kit]);
  const where = [kit.className ?? kit.designation, section?.name ?? kit.sectionName].filter(Boolean).join(' ');

  const done = (message: string) => {
    setNotice(message);
    setDialog(null);
    read(true);
  };

  const downloadPending = () => {
    source
      .pending(kitId, kit.forKind === 'class' && sectionId ? sectionId : undefined)
      .then((list) => downloadText(`pending-${fileSlug(kit.name, where)}.csv`, pendingCsv(list, t.handout.csvHead)))
      .catch(() => setNotice(t.handout.csvFailed));
  };

  const status = handoutStatus({ t, sheet, failure, offline, roles, onRetry: () => read(false) });
  const classKits = kits.filter((k) => k.active || k.id === kitId);

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-panel="handout" data-kit-sheet={kitId}>
      <div className="flex flex-wrap items-center gap-[var(--cos-space-tight)]" data-part="handout-toolbar">
        <Button size="sm" variant="ghost" onClick={onBack} data-action="handout-back">
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t.handout.back}
        </Button>
        <Select
          label={t.handout.kit}
          value={kitId}
          onChange={(id) => {
            const next = kits.find((k) => k.id === id);
            setKitId(id);
            setSectionId(next ? (sectionsOf(next, structure)[0]?.id ?? '') : '');
            setNotice(null);
          }}
          options={classKits.map((k) => ({
            value: k.id,
            label: [k.name, k.className ?? k.designation, k.sectionName].filter(Boolean).join(' · '),
          }))}
          className="w-72"
          data={{ 'data-filter': 'handout-kit' }}
        />
        {kit.forKind === 'class' && !kit.sectionId ? (
          <Select
            label={t.handout.section}
            value={sectionId}
            onChange={setSectionId}
            options={sections.map((s) => ({ value: s.id, label: s.name }))}
            placeholder={t.handout.allSections}
            clearable
            className="w-40"
            data={{ 'data-filter': 'handout-section' }}
          />
        ) : null}
        <span className="flex-1" />
        {sheet && sheet.rows.length > 0 ? (
          <>
            <Button size="sm" variant="secondary" onClick={downloadPending} data-action="pending-csv">
              <Download className="size-4" aria-hidden="true" />
              {t.handout.csv}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => window.print()} data-action="print-checklist">
              <Printer className="size-4" aria-hidden="true" />
              {t.handout.print}
            </Button>
          </>
        ) : null}
      </div>
      <p className="m-0 max-w-[80ch] text-body text-muted-foreground">
        {kit.forKind === 'staff' ? t.handout.staffLead(kit.designation ?? '') : t.handout.lead}
      </p>
      <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="handout-notice">
        {notice}
      </p>

      <Screen status={status} skeleton={<SkeletonTable columns={[t.handout.cols.person, '', '', t.handout.cols.status]} />}>
        {sheet ? (
          <>
            <p className="m-0 text-body font-semibold" data-part="progress">
              {t.handout.progress(sheet.completeCount, sheet.peopleCount)}
            </p>
            {sheet.lines.length === 0 ? (
              <p className="m-0 text-body text-muted-foreground" data-part="no-lines">
                {t.handout.noLines}
              </p>
            ) : (
              <Grid
                sheet={sheet}
                t={t}
                prices={prices}
                write={mayWrite}
                bulkSection={kit.forKind === 'class' && section ? section : null}
                onDialog={setDialog}
              />
            )}
            <PrintSheet sheet={sheet} t={t} kitName={kit.name} where={where} />
          </>
        ) : null}
      </Screen>

      <HandoutDialog dialog={dialog} t={t} source={source} kitId={kitId} sheet={sheet} write={mayWrite} onClose={() => setDialog(null)} onDone={done} />
    </div>
  );
}

function LineHead({
  line,
  t,
  price,
  bulk,
  onBulk,
}: {
  line: SheetLine;
  t: Strings;
  price: number | null;
  bulk: 'offer' | 'needsSection' | 'none';
  onBulk: () => void;
}) {
  const out = line.onHand === 0;
  return (
    <div className="flex min-w-[9rem] flex-col gap-1 normal-case tracking-normal" data-line-head={line.kitLineId} data-short={String(line.short)} data-out={String(out)}>
      <span className="text-body font-semibold text-foreground">{line.itemName}</span>
      <span className="text-meta font-normal text-muted-foreground">
        {t.handout.perHead(line.qty, line.unit)}
        {price !== null ? ` · ${t.handout.price(paise(price))}` : ''}
      </span>
      <span className="text-meta font-normal text-muted-foreground" data-part="in-stock">
        {t.handout.inStock(line.onHand)} · {t.handout.pendingTotal(line.pendingTotal)}
      </span>
      {out ? (
        <Badge tone="highRisk" data-part="out-of-stock">
          {t.handout.outOfStock}
        </Badge>
      ) : line.short ? (
        <Badge tone="pending" data-part="short">
          {t.handout.short}
        </Badge>
      ) : null}
      {bulk === 'offer' && line.pendingTotal > 0 && !out ? (
        <Button size="xs" variant="secondary" onClick={onBulk} data-action="hand-to-all">
          {t.handout.handToAll}
        </Button>
      ) : bulk === 'needsSection' && line.pendingTotal > 0 ? (
        <span className="text-meta font-normal text-muted-foreground">{t.handout.bulkNeedsSection}</span>
      ) : null}
    </div>
  );
}

function Grid({
  sheet,
  t,
  prices,
  write,
  bulkSection,
  onDialog,
}: {
  sheet: KitSheet;
  t: Strings;
  prices: Map<string, number | null>;
  write: boolean;
  bulkSection: KitSection | null;
  onDialog: (d: HandoutDialogState) => void;
}) {
  const bulk = !write || sheet.forKind !== 'class' ? 'none' : bulkSection ? 'offer' : 'needsSection';
  return (
    <TableWrapper data-part="handout-grid">
      <Table aria-label={t.handout.lead}>
        <TableHeader>
          <TableRow>
            <TableHead className="align-top">{t.handout.cols.person}</TableHead>
            {sheet.lines.map((l) => (
              <TableHead key={l.kitLineId} className="align-top">
                <LineHead
                  line={l}
                  t={t}
                  price={prices.get(l.kitLineId) ?? null}
                  bulk={bulk}
                  onBulk={() => bulkSection && onDialog({ kind: 'bulk', line: l, section: bulkSection })}
                />
              </TableHead>
            ))}
            <TableHead className="align-top">{t.handout.cols.status}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sheet.rows.map((row) => (
            <TableRow key={row.holder.id ?? row.holder.name} data-person={row.holder.id ?? ''} data-complete={String(row.complete)}>
              <TableCell>
                <span className="block font-semibold" data-part="person">
                  {row.holder.name}
                </span>
                <span className="text-meta text-muted-foreground">{[row.holder.label, row.sectionName].filter(Boolean).join(' · ')}</span>
              </TableCell>
              {row.cells.map((c) => (
                <TableCell
                  key={c.kitLineId}
                  className={c.pendingQty > 0 ? 'bg-[var(--cos-pill-pending-bg)] font-semibold text-[var(--cos-pill-pending-ink)]' : 'text-muted-foreground'}
                  data-cell={c.kitLineId}
                  data-pending={String(c.pendingQty > 0)}
                  title={c.lastHandedOn ? `${c.lastHandedOn}${c.lastCollectorName ? ` · ${c.lastCollectorName}` : ''}` : undefined}
                >
                  <span className="tabular-nums">{t.handout.cell(c.handedQty, c.entitledQty)}</span>
                </TableCell>
              ))}
              <TableCell>
                <div className="flex flex-wrap items-center gap-2">
                  {row.complete ? (
                    <Badge tone="paid" data-part="complete">
                      {t.handout.complete}
                    </Badge>
                  ) : write && row.holder.id ? (
                    <Button size="xs" onClick={() => onDialog({ kind: 'hand', row })} data-action="hand-over">
                      {t.handout.handOver}
                    </Button>
                  ) : null}
                  {row.holder.id ? (
                    <Button size="xs" variant="ghost" onClick={() => onDialog({ kind: 'received', row })} data-action="received">
                      {t.handout.received}
                    </Button>
                  ) : null}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableWrapper>
  );
}

/**
 * The paper checklist. Hidden on screen; when printing, everything else on the
 * page is hidden and this is all that prints.
 */
const PRINT_CSS = `
[data-print="kit-checklist"] { display: none; }
@media print {
  body * { visibility: hidden; }
  [data-print="kit-checklist"], [data-print="kit-checklist"] * { visibility: visible; }
  [data-print="kit-checklist"] { display: block; position: absolute; inset: 0 auto auto 0; width: 100%; color: #000; background: #fff; font-size: 11pt; }
  [data-print="kit-checklist"] table { width: 100%; border-collapse: collapse; }
  [data-print="kit-checklist"] th, [data-print="kit-checklist"] td { border: 1px solid #000; padding: 4pt 6pt; text-align: left; vertical-align: top; }
  [data-print="kit-checklist"] tr { break-inside: avoid; }
  [data-print="kit-checklist"] .tick { display: inline-block; width: 11pt; height: 11pt; border: 1px solid #000; }
}`;

function PrintSheet({ sheet, t, kitName, where }: { sheet: KitSheet; t: Strings; kitName: string; where: string }) {
  const p = t.handout.printSheet;
  return (
    <div data-print="kit-checklist" aria-hidden="true">
      <style>{PRINT_CSS}</style>
      <h1>{p.title(kitName)}</h1>
      <p>{p.sub(where, istDay(new Date().toISOString()))}</p>
      <table>
        <thead>
          <tr>
            <th>{p.no}</th>
            <th>{t.handout.cols.person}</th>
            {sheet.lines.map((l) => (
              <th key={l.kitLineId}>
                {l.itemName} × {l.qty}
              </th>
            ))}
            <th>{p.signature}</th>
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((row, i) => (
            <tr key={row.holder.id ?? i} data-print-row="">
              <td>{i + 1}</td>
              <td>
                {row.holder.name}
                {row.holder.label ? ` (${row.holder.label})` : ''}
              </td>
              {row.cells.map((c) => (
                <td key={c.kitLineId}>
                  {c.pendingQty === 0 ? '✓' : <span className="tick" data-part="tick-box" />}
                </td>
              ))}
              <td style={{ minWidth: '8em' }} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
