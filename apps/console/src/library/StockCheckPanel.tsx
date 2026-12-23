import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Badge, Button, Card, CardDescription, CardTitle, Checkbox, Input, Label, Skeleton } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import { Screen } from '../ui/screen.js';
import type { ScreenStatus } from '../ui/screen.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { CampusField, useCampusChoice } from '../inventory/InventoryDialogs.js';
import { LibraryError } from './library.source.js';
import type { LibraryReportsSource, ScanOutcome, StockCheckList, StockCheckView } from './library-reports.source.js';

/**
 * The library's Stock check tab (S4-WEB-147), on S4-API-130.
 *
 * One campus at a time, and one open check per campus. Each accession number
 * scanned or typed is counted at once and said back - counted, already
 * counted, counted though the records disagree, or no copy here - and the box
 * is ready for the next. The copies the records put on the shelf that nobody
 * has scanned are listed as missing, and closing the check, in a dialog, can
 * record them as lost. Earlier checks are listed with what they found.
 *
 * Five states through Screen: the skeleton; empty when no check has ever been
 * run at the campus (with the start button for W); error, and offline as an
 * error saying the check needs the server; no-permission on a 403.
 */
const ease = [0.22, 1, 0.36, 1] as const;
/** How a scan's answer reads: counted, a repeat, counted but wrong in the records, or nothing. */
const SAID_CLASS: Record<ScanOutcome['result'] | 'failed', string> = {
  seen: 'text-[var(--cos-pill-paid-ink)]',
  again: 'text-muted-foreground',
  on_loan: 'font-semibold text-[var(--cos-pill-pending-ink)]',
  lost: 'font-semibold text-[var(--cos-pill-pending-ink)]',
  withdrawn: 'font-semibold text-[var(--cos-pill-pending-ink)]',
  unknown: 'font-semibold text-destructive',
  failed: 'font-semibold text-destructive',
};

function failure(t: Strings, error: unknown): string {
  if (error instanceof LibraryError) {
    if (error.status === 0) return t.libraryReports.offline;
    if (error.said) return error.said;
  }
  return t.library.actionFailed;
}

export function StockCheckPanel({
  source,
  t,
  locale,
  write,
}: {
  source: LibraryReportsSource;
  t: Strings;
  locale: string;
  /** Whether to offer starting, scanning and closing. The API decides either way. */
  write: boolean;
}) {
  const r = t.libraryReports;
  const { user } = useTenant();
  const { fixed, branches } = useCampusChoice();
  const [branchId, setBranchId] = useState(fixed);
  const [list, setList] = useState<StockCheckList | null>(null);
  const [current, setCurrent] = useState<StockCheckView | null>(null);
  const [failed, setFailed] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const token = useRef(0);

  const day = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

  const read = useCallback(
    (quiet: boolean) => {
      if (!branchId) return;
      const mine = ++token.current;
      if (!quiet) {
        setFailed(null);
        setList(null);
        setCurrent(null);
      }
      source
        .checks(branchId)
        .then(async (checks) => {
          const open = checks.items.find((c) => c.state === 'open' && c.branchId === branchId);
          const full = open ? await source.check(open.id) : null;
          if (mine !== token.current) return;
          setList(checks);
          setCurrent(full);
        })
        .catch((error: unknown) => {
          if (mine !== token.current || quiet) return;
          setFailed(error instanceof LibraryError ? error.status : 0);
        });
    },
    [source, branchId],
  );
  const load = useCallback(() => read(false), [read]);
  useEffect(load, [load]);

  const start = () => {
    setBusy(true);
    setNotice(null);
    source
      .startCheck(branchId)
      .then((check) => {
        setCurrent(check);
        setNotice(r.started);
        read(true);
      })
      .catch((error: unknown) => setNotice(failure(t, error)))
      .finally(() => setBusy(false));
  };

  const closed = list?.items.filter((c) => c.state === 'closed' && c.branchId === branchId) ?? [];

  let status: ScreenStatus;
  if (failed === 403) {
    status = { kind: 'noPermission', module: t.library.module, roles: [...user.roles], onRefused: () => undefined };
  } else if (failed !== null) {
    status = { kind: 'error', what: failed === 0 ? r.offline : r.stockFailed, wrote: 'nothing', traceId: `web_${Date.now().toString(36)}`, onRetry: load };
  } else if (!list) {
    status = { kind: 'loading' };
  } else if (!current && closed.length === 0) {
    status = write
      ? { kind: 'empty', what: r.noCheck, action: busy ? r.starting : r.start, onAction: start, note: r.stockLead }
      : { kind: 'empty', what: r.noCheck, action: t.library.refresh, onAction: load, note: r.readOnly };
  } else {
    status = { kind: 'ready' };
  }

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-panel="stock-check">
      <Card pad="default" className="flex flex-col gap-3">
        <div>
          <CardTitle>{r.stockHeading}</CardTitle>
          <CardDescription>{r.stockLead}</CardDescription>
        </div>
        {!fixed && branches.length > 1 ? (
          <div className="max-w-[320px]">
            <CampusField t={t} value={branchId} onChange={setBranchId} branches={branches} id="library-stock-campus" />
          </div>
        ) : null}
        {!write ? (
          <p className="m-0 text-body text-muted-foreground" data-part="read-only">
            {r.readOnly}
          </p>
        ) : null}
        <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
          {notice}
        </p>
      </Card>

      {!branchId ? (
        <p className="m-0 text-body text-muted-foreground" data-part="pick-campus">
          {r.pickCampus}
        </p>
      ) : (
        <Screen status={status} skeleton={<StockSkeleton />}>
          <div className="flex flex-col gap-[var(--cos-space-base)]">
            {current ? (
              <OpenCheck
                check={current}
                t={t}
                day={day}
                write={write}
                source={source}
                onCounted={(outcome) => {
                  setCurrent((c) => (c ? { ...outcome.check, missingCopies: c.missingCopies } : c));
                  read(true);
                }}
                onClose={() => setClosing(true)}
              />
            ) : write ? (
              <Card pad="default" className="flex flex-wrap items-center justify-between gap-3" data-part="no-open-check">
                <p className="m-0 text-body text-muted-foreground">{r.noCheck}</p>
                <Button onClick={start} disabled={busy} data-action="start-check">
                  {busy ? r.starting : r.start}
                </Button>
              </Card>
            ) : (
              <p className="m-0 text-body text-muted-foreground" data-part="no-open-check">
                {r.noCheck}
              </p>
            )}

            <Card pad="default" className="flex flex-col gap-2" data-part="history">
              <CardTitle>{r.history}</CardTitle>
              {closed.length === 0 ? (
                <p className="m-0 text-body text-muted-foreground">{r.noHistory}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {closed.map((c) => (
                    <li key={c.id} data-check={c.id} className="text-body">
                      {r.historyRow(day(c.closedAt ?? c.startedAt), c.seen, c.missing, c.markedLost ?? 0)}
                      {c.note ? <span className="text-muted-foreground"> · {c.note}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </Screen>
      )}

      {current ? (
        <CloseDialog
          open={closing && write}
          check={current}
          t={t}
          source={source}
          onCancel={() => setClosing(false)}
          onClosed={(view) => {
            setClosing(false);
            setCurrent(null);
            setNotice(r.closed(view.missing, view.markedLost ?? 0));
            read(true);
          }}
        />
      ) : null}
    </div>
  );
}

function OpenCheck({
  check,
  t,
  day,
  write,
  source,
  onCounted,
  onClose,
}: {
  check: StockCheckView;
  t: Strings;
  day: (iso: string) => string;
  write: boolean;
  source: LibraryReportsSource;
  onCounted: (outcome: ScanOutcome) => void;
  onClose: () => void;
}) {
  const r = t.libraryReports;
  const [value, setValue] = useState('');
  const [scanning, setScanning] = useState(false);
  const [said, setSaid] = useState<{ text: string; result: keyof typeof SAID_CLASS; key: number } | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const counts = [
    ['seen', check.seen],
    ['expected', check.expected],
    ['onLoan', check.onLoan],
    ['missing', check.missing],
  ] as const;

  const scan = () => {
    const number = value.trim();
    if (!number || scanning) return;
    setScanning(true);
    source
      .scan(check.id, number)
      .then((outcome) => {
        const accession = outcome.copy?.accessionNo ?? number;
        const text =
          outcome.result === 'seen'
            ? r.results.seen(accession, outcome.copy?.title ?? '')
            : r.results[outcome.result](accession);
        setSaid({ text, result: outcome.result, key: Date.now() });
        setValue('');
        onCounted(outcome);
      })
      .catch((error: unknown) => setSaid({ text: failure(t, error), result: 'failed', key: Date.now() }))
      .finally(() => {
        setScanning(false);
        box.current?.focus();
      });
  };

  const shown = check.missingCopies;
  return (
    <Card pad="default" className="flex flex-col gap-4" data-part="open-check" data-check={check.id}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="m-0 text-meta text-muted-foreground" data-part="opened">
          {r.openSince(day(check.startedAt), check.startedBy)}
        </p>
        {write ? (
          <Button variant="secondary" size="sm" onClick={onClose} data-action="close-check">
            {r.close}
          </Button>
        ) : null}
      </div>

      <dl className="m-0 grid gap-3 sm:grid-cols-4">
        {counts.map(([key, n]) => (
          <div key={key} className="flex flex-col gap-0.5" data-count={key}>
            <dt className="text-meta text-muted-foreground">{r.counts[key]}</dt>
            <dd
              className={key === 'missing' && n > 0 ? 'm-0 text-page-title font-extrabold text-destructive' : 'm-0 text-page-title font-extrabold'}
              data-part="value"
            >
              {n.toLocaleString('en-IN')}
            </dd>
          </div>
        ))}
      </dl>

      {write ? (
        <form
          className="flex flex-wrap items-end gap-2"
          data-form="scan"
          onSubmit={(e) => {
            e.preventDefault();
            scan();
          }}
        >
          <div className="flex min-w-[240px] flex-1 flex-col gap-1.5">
            <Label htmlFor={`scan-${check.id}`}>{r.scanLabel}</Label>
            <Input
              id={`scan-${check.id}`}
              ref={box}
              value={value}
              maxLength={40}
              autoComplete="off"
              autoFocus
              placeholder={r.scanPlaceholder}
              data-field="accession"
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={scanning || !value.trim()} data-action="scan">
            {scanning ? r.scanning : r.scanButton}
          </Button>
        </form>
      ) : null}
      <AnimatePresence initial={false} mode="wait">
        {said ? (
          <motion.p
            key={said.key}
            role="status"
            aria-live="polite"
            className={`m-0 text-body ${SAID_CLASS[said.result]}`}
            data-part="scan-result"
            data-result={said.result}
            initial={{ opacity: 0, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease }}
          >
            {said.text}
          </motion.p>
        ) : null}
      </AnimatePresence>

      <div className="flex flex-col gap-2" data-part="missing">
        <h3 className="m-0 text-card-title font-bold">{r.missingHeading}</h3>
        {check.missing === 0 ? (
          <p className="m-0 text-body text-muted-foreground" data-part="none-missing">
            {r.missingNone}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {shown.map((copy) => (
              <li key={copy.copyId} data-missing={copy.accessionNo} className="flex flex-wrap items-center gap-2 text-body">
                <span className="font-semibold">{copy.accessionNo}</span>
                <span className="text-muted-foreground">{copy.title}</span>
                {copy.status === 'on_hold' ? <Badge tone="selected">{r.statuses.on_hold}</Badge> : null}
              </li>
            ))}
            {check.missing > shown.length ? (
              <li className="text-meta text-muted-foreground" data-part="missing-more">
                {r.missingMore(check.missing - shown.length)}
              </li>
            ) : null}
          </ul>
        )}
      </div>
    </Card>
  );
}

function CloseDialog({
  open,
  check,
  t,
  source,
  onCancel,
  onClosed,
}: {
  open: boolean;
  check: StockCheckView;
  t: Strings;
  source: LibraryReportsSource;
  onCancel: () => void;
  onClosed: (view: StockCheckView) => void;
}) {
  const r = t.libraryReports;
  const [markLost, setMarkLost] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMarkLost(false);
    setNote('');
    setError(null);
  }, [open]);

  return (
    <FormDialog open={open} onClose={onCancel} name="close-check" width={520} title={r.close} description={r.closeLead(check.missing)}>
      <form
        className="flex flex-col gap-4"
        data-part="close-ask"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          source
            .closeCheck(check.id, markLost, note)
            .then(onClosed)
            .catch((err: unknown) => setError(failure(t, err)))
            .finally(() => setBusy(false));
        }}
      >
        <div className="flex items-start gap-2">
          <Checkbox
            id={`mark-lost-${check.id}`}
            checked={markLost}
            onCheckedChange={(v) => setMarkLost(v === true)}
            data-field="mark-lost"
          />
          <div className="flex flex-col gap-0.5">
            <Label htmlFor={`mark-lost-${check.id}`}>{r.markLost}</Label>
            <span className="text-meta text-muted-foreground">{r.markLostHint}</span>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`close-note-${check.id}`}>{r.note}</Label>
          <Input
            id={`close-note-${check.id}`}
            value={note}
            maxLength={300}
            autoComplete="off"
            data-field="note"
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        {error ? (
          <p role="alert" className="m-0 text-body text-destructive" data-part="close-error">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button type="submit" size="sm" variant={markLost ? 'destructive' : 'default'} disabled={busy} data-action="close-confirm">
            {busy ? r.closing : r.closeConfirm}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-action="close-keep">
            {r.keepOpen}
          </Button>
        </div>
      </form>
    </FormDialog>
  );
}

/** The open check's card and the history in grey. */
function StockSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-part="stock-skeleton">
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton className="h-3 w-48" />
        <div className="grid gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-12" />
            </div>
          ))}
        </div>
        <Skeleton className="h-9 w-full" />
      </Card>
      <Card pad="default" className="flex flex-col gap-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-3/5" />
      </Card>
    </div>
  );
}
