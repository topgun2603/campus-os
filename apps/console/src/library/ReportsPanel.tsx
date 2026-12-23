import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Button, Card, CardDescription, CardTitle, Input, Label, Select, Skeleton } from '../ui/index.js';
import { Screen } from '../ui/screen.js';
import type { ScreenStatus } from '../ui/screen.js';
import { saveFile } from '../careers/careers.format.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { paise } from './library.js';
import { LibraryError } from './library.source.js';
import type { LibraryReport, LibraryReportsSource } from './library-reports.source.js';

/**
 * The library's Reports tab (S4-WEB-147), on S4-API-130: one campus or every
 * campus the grant reaches, over the days chosen. The figures, the titles
 * borrowed most, pupils' borrowing by class, the fines on loans closed in the
 * range, and the overdue list as a spreadsheet - whose every download the
 * server records, because pupils' names leave in it.
 *
 * Five states through Screen: the skeleton while asking; empty when nothing
 * was issued or returned in the range; error, and offline as an error that
 * says so (the report needs the server); no-permission on a 403.
 */
const ease = [0.22, 1, 0.36, 1] as const;
const DAY_MS = 86_400_000;
const YEAR_MS = 366 * DAY_MS;

/** Today at the school, YYYY-MM-DD. */
export function schoolToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function daysBefore(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);
}

/** Whether the server will take the range: real days, from not after to, a year at most. */
export function rangeOk(from: string, to: string): boolean {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return !Number.isNaN(a) && !Number.isNaN(b) && a <= b && b - a <= YEAR_MS;
}

export function ReportsPanel({
  source,
  t,
  save = saveFile,
}: {
  source: LibraryReportsSource;
  t: Strings;
  /** Hands the browser the file; a test passes its own. */
  save?: (blob: Blob, name: string) => void;
}) {
  const r = t.libraryReports;
  const { user, branches } = useTenant();
  const today = schoolToday();
  const [from, setFrom] = useState(() => daysBefore(today, 29));
  const [to, setTo] = useState(today);
  const [branchId, setBranchId] = useState('');
  const [report, setReport] = useState<LibraryReport | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const token = useRef(0);
  const valid = rangeOk(from, to);

  const load = useCallback(() => {
    if (!rangeOk(from, to)) return;
    const mine = ++token.current;
    setFailure(null);
    setReport(null);
    source
      .report({ from, to, branchId: branchId || undefined })
      .then((next) => {
        if (mine === token.current) setReport(next);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof LibraryError ? error.status : 0);
      });
  }, [source, from, to, branchId]);
  useEffect(load, [load]);

  const download = () => {
    setDownloading(true);
    setNotice(null);
    source
      .overdueCsv(branchId || undefined)
      .then(({ blob, fileName }) => {
        save(blob, fileName);
        setNotice(r.downloaded);
      })
      .catch((error: unknown) =>
        setNotice(error instanceof LibraryError && error.status === 0 ? r.offline : (error instanceof LibraryError && error.said) || r.failed),
      )
      .finally(() => setDownloading(false));
  };

  let status: ScreenStatus;
  if (failure === 403) {
    status = { kind: 'noPermission', module: t.library.module, roles: [...user.roles], onRefused: () => undefined };
  } else if (failure !== null) {
    status = { kind: 'error', what: failure === 0 ? r.offline : r.failed, wrote: 'nothing', traceId: `web_${Date.now().toString(36)}`, onRetry: load };
  } else if (!valid) {
    status = { kind: 'ready' };
  } else if (!report) {
    status = { kind: 'loading' };
  } else if (report.issued === 0 && report.returned === 0 && report.lost === 0 && report.overdueNow === 0) {
    status = { kind: 'empty', what: r.noBorrowing, action: t.library.refresh, onAction: load };
  } else {
    status = { kind: 'ready' };
  }

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-panel="reports">
      <Card pad="default" className="flex flex-col gap-3">
        <div>
          <CardTitle>{r.reportsHeading}</CardTitle>
          <CardDescription>{r.reportsLead}</CardDescription>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="library-report-from">{r.from}</Label>
            <Input id="library-report-from" type="date" value={from} max={to} data-field="from" onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="library-report-to">{r.to}</Label>
            <Input id="library-report-to" type="date" value={to} min={from} max={today} data-field="to" onChange={(e) => setTo(e.target.value)} />
          </div>
          {branches.length > 1 ? (
            <div className="flex min-w-[200px] flex-col gap-1.5">
              <Label htmlFor="library-report-campus">{r.campus}</Label>
              <Select
                id="library-report-campus"
                label={r.campus}
                value={branchId}
                onChange={setBranchId}
                clearable
                placeholder={r.everyCampus}
                options={branches.map((b) => ({ value: b.id, label: b.name }))}
                data={{ 'data-field': 'campus' }}
              />
            </div>
          ) : null}
          <div className="flex flex-col gap-1">
            <Button variant="secondary" onClick={download} disabled={downloading} data-action="download-overdue">
              {downloading ? r.downloading : r.download}
            </Button>
          </div>
        </div>
        <p className="m-0 text-meta text-muted-foreground">{r.downloadNote}</p>
        <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
          {notice}
        </p>
        {!valid ? (
          <p role="alert" className="m-0 text-body text-destructive" data-part="bad-range">
            {r.badRange}
          </p>
        ) : null}
      </Card>

      {valid ? (
        <Screen status={status} skeleton={<ReportSkeleton />}>
          {report ? <Figures report={report} t={t} /> : null}
        </Screen>
      ) : null}
    </div>
  );
}

function Figures({ report, t }: { report: LibraryReport; t: Strings }) {
  const r = t.libraryReports;
  const cells = [
    ['issued', report.issued],
    ['returned', report.returned],
    ['returnedLate', report.returnedLate],
    ['lost', report.lost],
    ['staffLoans', report.staffLoans],
    ['overdueNow', report.overdueNow],
  ] as const;
  const fines = [
    ['charged', report.fines.chargedPaise],
    ['settled', report.fines.settledPaise],
    ['waived', report.fines.waivedPaise],
    ['owed', report.fines.owedPaise],
  ] as const;
  return (
    <motion.div
      className="flex flex-col gap-[var(--cos-space-base)]"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease }}
      data-part="report"
    >
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {cells.map(([key, value]) => (
          <Card key={key} pad="default" className="flex flex-col gap-1" data-figure={key}>
            <span className="text-meta text-muted-foreground">{r.figures[key]}</span>
            <span
              className={key === 'overdueNow' && value > 0 ? 'text-page-title font-extrabold text-destructive' : 'text-page-title font-extrabold'}
              data-part="value"
            >
              {value.toLocaleString('en-IN')}
            </span>
          </Card>
        ))}
      </div>

      <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-2">
        <Card pad="default" className="flex flex-col gap-3" data-part="most-borrowed">
          <CardTitle>{r.mostBorrowed}</CardTitle>
          {report.mostBorrowed.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground">{r.noBorrowing}</p>
          ) : (
            <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5">
              {report.mostBorrowed.map((title) => (
                <li key={title.titleId} data-title={title.titleId} className="text-body">
                  <span className="font-semibold">{title.title}</span>
                  {title.author ? <span className="text-muted-foreground"> · {title.author}</span> : null}
                  <span className="text-muted-foreground" data-part="loans">
                    {' '}
                    · {r.loans(title.loans)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card pad="default" className="flex flex-col gap-3" data-part="by-class">
          <CardTitle>{r.byClass}</CardTitle>
          {report.byClass.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground">{r.noBorrowing}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {report.byClass.map((row) => (
                <li key={row.classId ?? 'none'} data-class={row.classId ?? 'none'} className="flex justify-between gap-3 text-body">
                  <span className="font-semibold">{row.className ?? r.noClass}</span>
                  <span className="text-muted-foreground">
                    {r.loans(row.loans)} · {r.borrowers(row.borrowers)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card pad="default" className="flex flex-col gap-3" data-part="fines">
        <CardTitle>{r.fines}</CardTitle>
        <CardDescription>{t.library.finesNote}</CardDescription>
        <dl className="m-0 grid gap-3 sm:grid-cols-4">
          {fines.map(([key, value]) => (
            <div key={key} className="flex flex-col gap-0.5" data-fine={key}>
              <dt className="text-meta text-muted-foreground">{r[key]}</dt>
              <dd className="m-0 text-card-title font-bold" data-part="value">
                {paise(value)}
              </dd>
            </div>
          ))}
        </dl>
      </Card>
    </motion.div>
  );
}

/** The figures in grey, in the same places. */
function ReportSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-part="report-skeleton">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Card key={i} pad="default" className="flex flex-col gap-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-7 w-12" />
          </Card>
        ))}
      </div>
      <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <Card key={i} pad="default" className="flex flex-col gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </Card>
        ))}
      </div>
      <Card pad="default" className="flex flex-col gap-2">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-6 w-full" />
      </Card>
    </div>
  );
}
