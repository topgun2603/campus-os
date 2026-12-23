import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import {
  AlarmClock,
  BarChart3,
  BookCheck,
  BookOpen,
  BookPlus,
  BookUp,
  BookmarkCheck,
  FileDown,
  FileUp,
  IndianRupee,
  Library,
  ScanLine,
  Search,
  Undo2,
  Wallet,
} from 'lucide-react';
import { cn } from '../lib/cn.js';
import { Badge, Button, Input, Label } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import { tintSolid, tintWash, type Tint } from '../ui/tint.js';
import type { Strings } from '../i18n/strings.js';
import { isOverdue, paise } from './library.js';
import { LibraryError } from './library.source.js';
import type { LibrarySnapshot, LibrarySource, LoanFilter, LoanView, TitleView } from './library.source.js';

/**
 * The library screen's look (S4-WEB-149): the quick actions along the top, the
 * figures as cards that open what they count, a cover tile and a shelf meter
 * for each title, and the loans and holds behind one switch.
 *
 * Every piece here is presentation over what LibraryScreen already holds. The
 * one that reads anything is the take-back finder, and it reads the loans the
 * desk reads; the API decides every write as before.
 */
const ease = [0.22, 1, 0.36, 1] as const;

// ------------------------------------------------------------ quick actions

export type QuickActionKey = 'issue' | 'take-back' | 'add-title' | 'import' | 'overdue' | 'reports' | 'stock';

interface QuickActionSpec {
  key: QuickActionKey;
  /** The data hook a test or a script presses; the old header buttons' hooks are kept. */
  hook: string;
  icon: ReactNode;
  tint: Tint;
  label: string;
  hint: string;
}

export function QuickActions({
  t,
  write,
  reports,
  busy,
  onAction,
}: {
  t: Strings;
  /** May lend, take back and keep the catalogue. Without it only the reading actions show. */
  write: boolean;
  /** Whether the reports and stock check are there to open. */
  reports: boolean;
  /** An action that is running, such as the overdue download. */
  busy: QuickActionKey | null;
  onAction: (key: QuickActionKey) => void;
}) {
  const a = t.libraryLook.actions;
  const specs: QuickActionSpec[] = [
    ...(write
      ? ([
          { key: 'issue', hook: 'quick-issue', icon: <BookUp />, tint: 'blue', label: a.issue, hint: a.issueHint },
          { key: 'take-back', hook: 'quick-return', icon: <Undo2 />, tint: 'green', label: a.takeBack, hint: a.takeBackHint },
          { key: 'add-title', hook: 'add-title', icon: <BookPlus />, tint: 'purple', label: t.libraryUpkeep.addTitle, hint: a.addTitleHint },
          { key: 'import', hook: 'import-catalogue', icon: <FileUp />, tint: 'teal', label: t.libraryUpkeep.importCatalogue, hint: a.importHint },
        ] as const)
      : []),
    ...(reports
      ? ([
          { key: 'overdue', hook: 'quick-overdue', icon: <FileDown />, tint: 'rose', label: a.overdue, hint: a.overdueHint },
          { key: 'reports', hook: 'quick-reports', icon: <BarChart3 />, tint: 'amber', label: a.reports, hint: a.reportsHint },
          { key: 'stock', hook: 'quick-stock', icon: <ScanLine />, tint: 'blue', label: a.stock, hint: a.stockHint },
        ] as const)
      : []),
  ];
  if (specs.length === 0) return null;
  return (
    <nav aria-label={t.libraryLook.actionsLabel} data-part="quick-actions">
      <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        {specs.map((s, i) => (
          <motion.li
            key={s.key}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: i * 0.03, ease }}
          >
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.15, ease }}
              disabled={busy === s.key}
              onClick={() => onAction(s.key)}
              data-action={s.hook}
              className={cn(
                'flex h-full w-full items-center gap-2.5 rounded-card border border-border bg-card p-2.5 text-left shadow-raised',
                'hover:border-[var(--cos-color-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                'disabled:cursor-progress disabled:opacity-70',
              )}
            >
              <span
                aria-hidden="true"
                className={cn('flex size-9 shrink-0 items-center justify-center rounded-inner [&_svg]:size-[18px]', tintSolid({ tint: s.tint }))}
              >
                {s.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-body font-bold leading-tight" data-part="label">{busy === s.key ? a.downloading : s.label}</span>
                <span className="line-clamp-2 block text-meta leading-snug text-muted-foreground">{s.hint}</span>
              </span>
            </motion.button>
          </motion.li>
        ))}
      </ul>
    </nav>
  );
}

// ------------------------------------------------------------------ figures

/** Where a figure leads: a loans filter, or the holds. */
export type FigureTarget = { kind: 'loans'; filter: LoanFilter } | { kind: 'holds' } | null;

interface Figure {
  key: string;
  label: string;
  value: string;
  icon: ReactNode;
  tint: Tint;
  alarm?: boolean;
  target: FigureTarget;
}

export function Figures({
  snapshot,
  t,
  onOpen,
}: {
  snapshot: LibrarySnapshot;
  t: Strings;
  onOpen: (target: NonNullable<FigureTarget>) => void;
}) {
  const o = snapshot.overview;
  const n = (v: number) => v.toLocaleString('en-IN');
  const cells: Figure[] = [
    { key: 'titles', label: t.library.stats.titles, value: n(o.titles), icon: <Library />, tint: 'blue', target: null },
    { key: 'on-loan', label: t.library.stats.onLoan, value: n(o.onLoan), icon: <BookOpen />, tint: 'teal', target: { kind: 'loans', filter: 'open' } },
    {
      key: 'overdue',
      label: t.library.stats.overdue,
      value: n(o.overdue),
      icon: <AlarmClock />,
      tint: 'rose',
      alarm: o.overdue > 0,
      target: { kind: 'loans', filter: 'overdue' },
    },
    { key: 'accruing', label: t.library.stats.accruing, value: paise(o.accruingFinesPaise), icon: <IndianRupee />, tint: 'amber', target: { kind: 'loans', filter: 'overdue' } },
    { key: 'owed', label: t.library.stats.owed, value: paise(o.owedFinesPaise), icon: <Wallet />, tint: 'purple', target: { kind: 'loans', filter: 'owed' } },
    { key: 'holds-ready', label: t.libraryHolds.stat, value: n(o.holdsReady ?? 0), icon: <BookmarkCheck />, tint: 'green', target: { kind: 'holds' } },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6" data-part="stats">
      {cells.map((c) => {
        const body = (
          <>
            <span
              aria-hidden="true"
              className={cn('flex size-9 shrink-0 items-center justify-center rounded-inner [&_svg]:size-[18px]', tintWash({ tint: c.tint }))}
            >
              {c.icon}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-meta font-semibold text-muted-foreground">{c.label}</span>
              <span
                className={cn('text-metric font-extrabold tabular-nums leading-tight', c.alarm && 'text-destructive')}
                data-part="value"
              >
                {c.value}
              </span>
            </span>
          </>
        );
        const frame = 'flex min-w-0 items-center gap-3 rounded-card border border-border bg-card p-3 text-left shadow-raised';
        return c.target ? (
          <button
            key={c.key}
            type="button"
            data-stat={c.key}
            onClick={() => onOpen(c.target as NonNullable<FigureTarget>)}
            className={cn(frame, 'hover:border-[var(--cos-color-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
          >
            {body}
          </button>
        ) : (
          <div key={c.key} data-stat={c.key} className={frame}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------- the catalogue

const LANGUAGE_TINT: Record<string, Tint> = { english: 'blue', tamil: 'amber', hindi: 'rose' };

/** A small cover for a title: its initials on a tint picked by language, so a shelf of them is scannable. */
export function Cover({ title }: { title: TitleView }) {
  const tint = LANGUAGE_TINT[(title.language ?? '').toLowerCase()] ?? 'purple';
  const initials = title.title
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      data-part="cover"
      className={cn(
        'relative flex h-12 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[6px] text-meta font-extrabold shadow-raised',
        tintSolid({ tint }),
      )}
    >
      <span className="absolute inset-y-0 left-0 w-1 bg-black/15" />
      {initials || <BookCheck className="size-4" />}
    </span>
  );
}

/** How much of a title is on the shelf, as a bar. */
export function ShelfMeter({ available, total }: { available: number; total: number }) {
  const share = total > 0 ? available / total : 0;
  return (
    <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden="true" data-part="shelf-meter">
      <motion.span
        className={cn('block h-full rounded-full', share === 0 ? 'bg-destructive' : 'bg-[var(--cos-tint-green-solid)]')}
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(share, total > 0 && share === 0 ? 1 : 0) * 100}%` }}
        transition={{ duration: 0.35, ease }}
      />
    </span>
  );
}

export type ShelfFilter = 'all' | 'available' | 'allOut';

export function ShelfFilters({ t, value, onChange }: { t: Strings; value: ShelfFilter; onChange: (next: ShelfFilter) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.library.catalogue} data-part="shelf-filters">
      {(['all', 'available', 'allOut'] as const).map((f) => (
        <Button key={f} size="xs" variant={value === f ? 'default' : 'secondary'} aria-pressed={value === f} data-shelf={f} onClick={() => onChange(f)}>
          {t.libraryLook.shelf[f]}
        </Button>
      ))}
    </div>
  );
}

export function SearchField({
  id,
  label,
  value,
  placeholder,
  onChange,
  autoFocus,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onChange: (next: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <div className="flex min-w-[240px] flex-1 flex-col gap-1.5">
      <Label htmlFor={id} className="sr-only">
        {label}
      </Label>
      <span className="relative block">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={id}
          type="search"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          autoFocus={autoFocus}
          className="pl-9"
          onChange={(e) => onChange(e.target.value)}
        />
      </span>
    </div>
  );
}

// ------------------------------------------------------------- the switch

export type SidePanel = 'loans' | 'holds';

/** Loans or holds beside the catalogue. Buttons that stay pressed, not tabs: the screen's tabs are its three views. */
export function PanelSwitch({
  t,
  value,
  loans,
  holds,
  onChange,
}: {
  t: Strings;
  value: SidePanel;
  loans: number;
  holds: number;
  onChange: (next: SidePanel) => void;
}) {
  return (
    <div className="flex rounded-full border border-border bg-muted p-1" role="group" aria-label={t.libraryLook.actionsLabel} data-part="panel-switch">
      {(['loans', 'holds'] as const).map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={value === p}
          data-switch={p}
          onClick={() => onChange(p)}
          className={cn(
            'relative flex flex-1 items-center justify-center gap-2 rounded-full px-3 py-1.5 text-body font-semibold',
            value === p ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {value === p ? (
            <motion.span layoutId="library-panel-switch" className="absolute inset-0 rounded-full bg-card shadow-raised" transition={{ duration: 0.2, ease }} />
          ) : null}
          <span className="relative">{t.libraryLook.panels[p]}</span>
          <span className="relative rounded-full bg-[var(--cos-tint-blue-bg)] px-1.5 text-meta font-bold text-[var(--cos-tint-blue-ink)] tabular-nums">
            {(p === 'loans' ? loans : holds).toLocaleString('en-IN')}
          </span>
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------- take a book back

/** The words a loan can be found by: its accession number, its book and its borrower. */
export function loanMatches(loan: LoanView, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [loan.accessionNo, loan.title, loan.borrower.name, loan.borrower.label ?? '']
    .some((hay) => hay.toLowerCase().includes(needle));
}

/**
 * Take a book back from the top of the screen: the books out, narrowed as you
 * type an accession number, a title or a name, each with its own Take back.
 */
export function TakeBackDialog({
  open,
  t,
  source,
  write,
  onClose,
  onReturned,
}: {
  open: boolean;
  t: Strings;
  source: LibrarySource;
  write: boolean;
  onClose: () => void;
  onReturned: (loan: LoanView) => void;
}) {
  const l = t.libraryLook;
  const [loans, setLoans] = useState<LoanView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
    setError(null);
    setFailed(false);
    setLoans(null);
    source
      .loans('open')
      .then((page) => {
        if (mounted.current) setLoans(page.items.filter((loan) => loan.returnedOn === null));
      })
      .catch(() => {
        if (mounted.current) setFailed(true);
      });
  }, [open, source]);

  const shown = useMemo(() => (loans ?? []).filter((loan) => loanMatches(loan, q)), [loans, q]);

  const takeBack = (loan: LoanView) => {
    if (busy) return;
    setBusy(loan.id);
    setError(null);
    source
      .returnLoan(loan.id, false)
      .then((done) => {
        if (!mounted.current) return;
        setLoans((all) => (all ? all.filter((x) => x.id !== loan.id) : all));
        onReturned(done);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(e instanceof LibraryError && e.status === 0 ? t.library.offlineWrite : e instanceof LibraryError && e.said ? e.said : t.library.actionFailed);
      })
      .finally(() => {
        if (mounted.current) setBusy(null);
      });
  };

  return (
    <FormDialog open={open} onClose={onClose} name="take-back" width={640} title={l.takeBackTitle} description={l.takeBackLead}>
      <div className="flex flex-col gap-3" data-part="take-back">
        <SearchField id="take-back-search" label={l.takeBackLabel} value={q} placeholder={l.takeBackPlaceholder} onChange={setQ} autoFocus />
        {error ? (
          <p role="alert" className="m-0 text-body text-destructive" data-part="take-back-error">
            {error}
          </p>
        ) : null}
        {failed ? (
          <p className="m-0 text-body text-destructive" data-part="take-back-failed">
            {l.loansFailed}
          </p>
        ) : loans === null ? (
          <p className="m-0 text-body text-muted-foreground" data-part="take-back-loading">
            {l.loadingLoans}
          </p>
        ) : shown.length === 0 ? (
          <p className="m-0 text-body text-muted-foreground" data-part="take-back-none">
            {loans.length === 0 ? l.noOpenLoans : l.noLoanMatches(q.trim())}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {shown.map((loan) => {
              const late = isOverdue(loan);
              return (
                <li key={loan.id} data-take-back={loan.id} className="flex items-center gap-3 rounded-inner border border-border bg-card p-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-semibold">{loan.title}</span>
                    <span className="block truncate text-meta text-muted-foreground">
                      {loan.accessionNo} · {loan.borrower.name}
                      {loan.borrower.label ? ` · ${loan.borrower.label}` : ''}
                    </span>
                  </span>
                  {late ? (
                    <Badge tone="highRisk" data-part="late">
                      {t.library.lateBy(loan.daysOverdue)}
                    </Badge>
                  ) : null}
                  {late && loan.finePaise > 0 ? <span className="text-meta font-semibold">{paise(loan.finePaise)}</span> : null}
                  {write ? (
                    <Button size="sm" disabled={busy !== null} onClick={() => takeBack(loan)} data-action="take-back-confirm">
                      {busy === loan.id ? t.library.returning : t.library.returnBook}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </FormDialog>
  );
}
