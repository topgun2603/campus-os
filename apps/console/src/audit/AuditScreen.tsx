import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Badge,
  Button,
  DataTable,
  DatePicker,
  FilterPills,
  istDay,
  Screen,
  Select,
  SkeletonRow,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableWrapper,
  type Column,
  type ScreenStatus,
} from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { api, authedFetch, baseUrl } from '../auth/session.js';
import { GoLink } from '../lib/go.js';
import { saveFile } from '../careers/careers.format.js';
import {
  addDays,
  currentPage,
  hasNext,
  hasPrevious,
  nextTrail,
  previousTrail,
  rangeQuery,
  startTrail,
  type Trail,
} from './trail.js';
import type { components } from '@campus-os/api-client';

type Entry = components['schemas']['AuditEntry'];
type Detail = components['schemas']['AuditDetail'];
type Page = components['schemas']['AuditPage'];

/**
 * Roles and audit.
 *
 * The item names three things and one of them exists. The audit trail is here,
 * whole: the API can answer it and the mask-aware detail behind it landed with
 * S1-API-10. The permission designer has nothing to read - permissions are
 * rows on role_permission and role_grant and no endpoint exposes them - and
 * approval chains have no approvals. Both are named rather than sketched: a
 * matrix drawn from a fixture that nobody could save would look finished and
 * teach a school to expect something we cannot store.
 */
/** How many rows at a time the person may choose; the first is the default. */
export const PAGE_SIZES = [25, 50, 100] as const;

export interface AuditScreenProps {
  load?: (cursor: string | null, filters: Filters, size: number) => Promise<Page>;
  open?: (id: string) => Promise<Detail>;
  /** The CSV of what is filtered. Rejects with an AuditError carrying the server's sentence. */
  exportFile?: (filters: Filters) => Promise<{ blob: Blob; name: string }>;
  /** Hands the file to the browser. Replaced in tests, which have none. */
  save?: (blob: Blob, name: string) => void;
}

/** Days are the person's own YYYY-MM-DD; '' is open-ended. `to` is the last day wanted. */
export interface Filters {
  entity: string;
  actor: string;
  from: string;
  to: string;
}

/** The last `days` days, today included, as the person's own days. */
export function lastDays(days: number, now: Date = new Date()): Pick<Filters, 'from' | 'to'> {
  const today = istDay(now.toISOString());
  return { from: addDays(today, 1 - days), to: today };
}

/** The filters the screen opens with: the last 30 days, everything else open. */
export const initialFilters = (now: Date = new Date()): Filters => ({ entity: '', actor: '', ...lastDays(30, now) });

/** Which quick pick the dates amount to, if any. */
export function quickPick(filters: Filters, now: Date = new Date()): 'today' | '7' | '30' | 'custom' {
  for (const [key, days] of [['today', 1], ['7', 7], ['30', 30]] as const) {
    const range = lastDays(days, now);
    if (filters.from === range.from && filters.to === range.to) return key;
  }
  return 'custom';
}

/** The filters as the API takes them, the dates as instants. */
function apiFilters(filters: Filters) {
  return {
    ...(filters.entity ? { entity: filters.entity } : {}),
    ...(filters.actor ? { actor: filters.actor } : {}),
    ...rangeQuery(filters.from, filters.to),
  };
}

/**
 * Download what is on screen, as a file.
 *
 * Returns the sentence to show when it could not. A 422 is the server saying
 * the filter matches too much, and its own words say what to do about it, so
 * they are shown; anything else is a short line of ours.
 */
export async function downloadTrail(
  exportFile: (filters: Filters) => Promise<{ blob: Blob; name: string }>,
  save: (blob: Blob, name: string) => void,
  filters: Filters,
  t: Strings,
): Promise<string | null> {
  try {
    const { blob, name } = await exportFile(filters);
    save(blob, name);
    return null;
  } catch (error) {
    if (error instanceof AuditError) {
      if (error.status === 422 && error.said) return error.said;
      if (error.status === 0) return t.audit.downloadOffline;
    }
    return t.audit.downloadFailed;
  }
}

export function AuditScreen({
  load = fetchPage,
  open = fetchDetail,
  exportFile = fetchExport,
  save = saveFile,
}: AuditScreenProps = {}) {
  const { user } = useTenant();
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const [filters, setFilters] = useState<Filters>(() => initialFilters());
  const [size, setSize] = useState<number>(PAGE_SIZES[0]);
  const [trail, setTrail] = useState<Trail<Page> | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [stepFailed, setStepFailed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const offline = useOffline();
  // A slow answer to an old filter must not land on top of the new one.
  const turn = useRef(0);

  // Any change of filter or page size starts again at page 1.
  const run = useCallback(() => {
    const mine = ++turn.current;
    setFailure(null);
    setStepFailed(false);
    setTrail(null);
    startTrail(load, filters, size)
      .then((started) => {
        if (turn.current !== mine) return;
        setTrail(started);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (turn.current === mine) setFailure(error instanceof AuditError ? error.status : 0);
      });
  }, [load, filters, size]);

  useEffect(run, [run]);

  const page = trail ? (currentPage(trail) ?? null) : null;

  const next = () => {
    if (!trail) return;
    const mine = turn.current;
    setStepFailed(false);
    nextTrail(load, trail, filters, size)
      .then((stepped) => {
        if (turn.current === mine) setTrail(stepped);
      })
      .catch(() => setStepFailed(true));
  };

  const download = () => {
    setDownloading(true);
    setDownloadError(null);
    void downloadTrail(exportFile, save, filters, t).then((message) => {
      setDownloadError(message);
      setDownloading(false);
    });
  };

  /*
   * What happened, when, and who. The summary is first because it is the only
   * column somebody reads every row of; the actor is what they scan for when
   * they already know what they are looking for.
   */
  const columns = useMemo<Column<Entry>[]>(
    () => [
      {
        id: 'what',
        header: t.audit.colWhat,
        cell: ({ row }) => (
          // The one column read on every row, so it carries the weight.
          <span className="text-row-title font-semibold tracking-row-title text-foreground">
            {row.original.summary ?? row.original.action}
          </span>
        ),
      },
      {
        id: 'when',
        header: t.audit.colWhen,
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-meta font-medium text-muted-foreground">
            {when(row.original.occurredAt)}
          </span>
        ),
      },
      {
        id: 'who',
        header: t.audit.colWho,
        cell: ({ row }) => (
          <span className="text-body">
            {row.original.actorLabel ?? row.original.actorKind}
            {row.original.actorRole ? (
              <span className="text-meta font-medium text-[var(--cos-color-text-faint)]">
                {' '}
                {row.original.actorRole}
              </span>
            ) : null}
          </span>
        ),
      },
      { id: 'kind', header: '', cell: ({ row }) => <ActorPill entry={row.original} /> },
    ],
    [t],
  );

  const status = auditStatus({
    t,
    page,
    failure,
    filters,
    roles: user.roles,
    onRetry: run,
    onClear: () => setFilters({ entity: '', actor: '', from: '', to: '' }),
  });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]">
      <header>
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.audit.title}</h1>
        <p className="m-0 mt-1 max-w-[68ch] text-body text-muted-foreground">{t.audit.lead}</p>
      </header>

      <ExportPanel />

      <NotYet />

      <div className="flex flex-wrap items-center gap-[var(--cos-space-tight)]" data-part="audit-filters">
        <Select
          label={t.audit.kind}
          value={filters.entity}
          onChange={(entity) => setFilters({ ...filters, entity })}
          clearable
          placeholder={t.audit.everything}
          options={[
            { value: 'student', label: t.audit.kindStudents },
            { value: 'attendance_batch', label: t.audit.kindAttendance },
            { value: 'app_user', label: t.audit.kindPeople },
            { value: 'role_grant', label: t.audit.kindRoles },
          ]}
        />
        <span className="flex items-center gap-2" data-part="day-range">
          <DatePicker
            className="w-40"
            label={t.audit.dateFrom}
            placeholder={t.audit.dateFrom}
            locale={locale}
            value={filters.from}
            clearLabel={t.audit.clearFilters}
            onChange={(from) => setFilters({ ...filters, from, ...(from && filters.to && from > filters.to ? { to: '' } : {}) })}
          />
          <DatePicker
            className="w-40"
            label={t.audit.dateTo}
            placeholder={t.audit.dateTo}
            locale={locale}
            value={filters.to}
            clearLabel={t.audit.clearFilters}
            {...(filters.from ? { min: filters.from } : {})}
            onChange={(to) => setFilters({ ...filters, to })}
          />
        </span>
        <FilterPills
          label={t.audit.rangeLabel}
          attr="data-quick"
          value={quickPick(filters)}
          onChange={(pick) => {
            if (pick !== 'custom') setFilters({ ...filters, ...lastDays(pick === 'today' ? 1 : Number(pick)) });
          }}
          options={[
            { key: 'today', label: t.audit.today },
            { key: '7', label: t.audit.last7 },
            { key: '30', label: t.audit.last30 },
          ]}
        />
        <Button variant="secondary" onClick={download} disabled={downloading || offline} data-part="download-csv">
          {downloading ? t.audit.downloading : t.audit.download}
        </Button>
      </div>

      {downloadError ? (
        <p role="alert" data-part="download-error" className="m-0 rounded-inner border border-[#FDA29B] bg-[#FEF3F2] px-[var(--cos-space-base)] py-[var(--cos-space-tight)] text-body text-[#B42318]">
          {downloadError}
        </p>
      ) : null}
      {stepFailed ? (
        <p role="alert" className="m-0 text-body text-[#B42318]">
          {t.audit.failed}
        </p>
      ) : null}

      <Screen
        status={status}
        // Offline is above the trail, not instead of it: what was read before
        // the connection went is still true, and the banner says how old it is.
        {...(offline && page && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={
          // Rows, not a spinner: the trail is a list somebody walks down, and
          // the loading state holds its place in the same shape.
          <div className="flex flex-col gap-[var(--cos-space-tight)]">
            {Array.from({ length: 6 }, (_, i) => (
              <SkeletonRow key={i} />
            ))}
          </div>
        }
      >
        {page ? (
          <DataTable
            label={t.audit.title}
            columns={columns}
            data={page.items}
            onRow={(entry) => {
              void open(entry.id)
                .then(setDetail)
                .catch(() => undefined);
            }}
            /*
             * Cursor, not pages. An append-only trail is walked rather than
             * jumped around, and a total for it would be a count over a
             * partitioned table that changes while you read it.
             */
            pager={{
              kind: 'cursor',
              pageSize: size,
              hasPrevious: trail ? hasPrevious(trail) : false,
              hasNext: trail ? hasNext(trail) : false,
              onPrevious: () => setTrail((current) => (current ? previousTrail(current) : current)),
              onNext: next,
              onPageSize: setSize,
              sizes: PAGE_SIZES,
              labels: {
                previous: t.audit.previous,
                next: t.audit.next,
                page: t.audit.page((trail?.index ?? 0) + 1),
                show: t.audit.rowsPerPage,
              },
            }}
          />
        ) : null}
      </Screen>

      <AnimatePresence>
        {detail ? <DetailPanel detail={detail} onClose={() => setDetail(null)} /> : null}
      </AnimatePresence>
    </div>
  );
}

/**
 * Which of the five states the trail is in.
 *
 * Kept apart from the component so the decisions in it can be tested:
 * effects do not run under react-dom/server, so a render of the screen only
 * ever reaches its loading state. A failure with no HTTP status - the request
 * never reached us - is an error like any other, not a page left loading.
 */
export function auditStatus({
  t,
  page,
  failure,
  filters,
  roles,
  onRetry,
  onClear,
}: {
  t: Strings;
  page: Page | null;
  failure: number | null;
  filters: Filters;
  roles: readonly string[];
  onRetry: () => void;
  onClear: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return {
        kind: 'noPermission',
        module: t.audit.title.toLowerCase(),
        roles: [...roles],
        onRefused: () => undefined,
      };
    }
    return {
      kind: 'error',
      what: t.audit.failed,
      // Reading the trail writes nothing, and saying so is free.
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!page) return { kind: 'loading' };
  if (page.items.length === 0) {
    const filtered = Boolean(filters.entity || filters.actor || filters.from || filters.to);
    return {
      kind: 'empty',
      what: filtered ? t.audit.noMatch : t.audit.nothingYet,
      action: filtered ? t.audit.clearFilters : (t.nav.items['Dashboard'] ?? 'Dashboard'),
      onAction: onClear,
    };
  }
  return { kind: 'ready' };
}

/** Whether the browser says it has no connection, kept current by its own events. */
function useOffline(): boolean {
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false,
  );
  useEffect(() => {
    const down = () => setOffline(true);
    const up = () => setOffline(false);
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, []);
  return offline;
}

/**
 * Take everything, now.
 *
 * A non-negotiable: "a school must be able to take everything it has, at any
 * time, without asking." Without asking is the part that matters, so this is a
 * button on a screen a school admin already opens rather than a form that
 * reaches us.
 *
 * The download is started by navigating to it rather than by fetching it into
 * memory. The file is the whole school and can be hundreds of megabytes; the
 * browser is much better at writing that to disk than we are at holding it,
 * and a fetch would also have to buffer the entire response before the person
 * saw a single byte.
 */
export function ExportPanel({ start = beginDownload }: { start?: () => void } = {}) {
  const [asked, setAsked] = useState(false);
  const t = useStrings();
  return (
    // Above the trail, because taking a copy of everything is the thing an
    // admin came here to be able to do, not something to find.
    <section className="flex flex-wrap items-center justify-between gap-[var(--cos-space-loose)] rounded-card border border-border bg-card p-[var(--cos-space-loose)] shadow-card">
      <div className="min-w-0">
        <h2 className="m-0 text-card-title font-semibold tracking-card-title">{t.audit.exportTitle}</h2>
        <p className="m-0 mt-1 max-w-[60ch] text-meta font-medium text-muted-foreground">
          {t.audit.exportLead}
        </p>
      </div>
      <Button
        done={asked}
        doneLabel={t.audit.exportStarted}
        onClick={() => {
          start();
          setAsked(true);
        }}
      >
        {t.audit.exportAction}
      </Button>
    </section>
  );
}

function beginDownload(): void {
  // Same-tab navigation, so the browser writes the file to disk itself. A
  // fetch would buffer the whole school in memory before anybody saw a byte.
  window.location.href = `${baseUrl()}/v1/export`;
}

/**
 * Where the roles live, and how far approvals go today.
 *
 * Said once, at the top, rather than drawn as empty panels further down. A
 * chain editor rendered from a fixture nobody could save would look finished
 * and teach a school to expect something we cannot store. Chains are
 * S4-API-92 and S4-WEB-87; until then one person with approve rights decides.
 */
function NotYet() {
  return (
    <div className="rounded-inner border border-dashed border-border-strong px-[var(--cos-space-base)] py-[var(--cos-space-tight)]">
      <p className="m-0 text-meta font-medium text-muted-foreground">
        <GoLink to="/governance/roles">Edit what each role may open</GoLink>. Each approval is one
        decision, by anyone allowed to approve in that module; chains of signatures, such as a
        second approver above an amount, are planned.
      </p>
    </div>
  );
}

/**
 * Who did it, at a glance.
 *
 * An AI actor is the one worth seeing without reading: the non-negotiable is
 * that a model proposes and a human commits, and a trail where the two look
 * alike is a trail that cannot show it held.
 */
export function ActorPill({ entry }: { entry: Entry }) {
  const t = useStrings();
  if (entry.impersonatedBy) return <Badge tone="highRisk">{t.audit.impersonated}</Badge>;
  // "AI" is left as it is. It is the same two letters in both languages, and
  // it is the one badge that has to be recognised at a glance in either.
  if (entry.actorKind === 'ai') return <Badge tone="selected">AI</Badge>;
  if (entry.actorKind === 'system') return <Badge tone="skipped">{t.audit.system}</Badge>;
  return null;
}

/**
 * One event, with what it changed.
 *
 * The mask is the API's, applied before this ever sees the values. What this
 * has to do is say that something was withheld rather than let a reader think
 * the field was empty - the same distinction the student list draws, and the
 * reason the endpoint returns withheldFields at all.
 */
export function DetailPanel({ detail, onClose }: { detail: Detail; onClose: () => void }) {
  const t = useStrings();
  return (
    <motion.aside
      className="flex min-w-0 flex-col gap-[var(--cos-space-base)] rounded-card border border-border-strong bg-card p-[var(--cos-space-loose)] shadow-raised"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.18 }}
      aria-label="Change detail"
    >
      <header className="flex items-start justify-between gap-[var(--cos-space-base)]">
        <div className="min-w-0">
          <h2 className="m-0 break-words text-card-title font-semibold tracking-card-title">
            {detail.action}
          </h2>
          <p className="m-0 mt-0.5 text-meta font-medium text-muted-foreground">
            {when(detail.occurredAt)} · {detail.actorLabel ?? detail.actorKind}
            {detail.actorRole ? ` (${detail.actorRole})` : ''}
          </p>
        </div>
        <Button variant="secondary" onClick={onClose}>
          {t.audit.close}
        </Button>
      </header>

      {detail.reason ? (
        <p className="m-0 text-body text-muted-foreground">
          <strong>{t.audit.reasonGiven}</strong> {detail.reason}
        </p>
      ) : null}

      {!detail.valuesVisible ? (
        <p className="m-0 text-body text-muted-foreground">
          {detail.withheldReason === 'no_permission' ? t.audit.noValues : t.audit.noReader}
        </p>
      ) : detail.changes.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground">{t.audit.nothingRecorded}</p>
      ) : (
        // A table for the diff: three columns of short values that line up.
        // The wrapper scrolls on its own at phone width, so a long value
        // never pushes the page sideways.
        <TableWrapper className="shadow-none">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col">{t.audit.colField}</TableHead>
                <TableHead scope="col">{t.audit.colBefore}</TableHead>
                <TableHead scope="col">{t.audit.colAfter}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.changes.map((change) => (
                <TableRow key={change.field} className="hover:bg-transparent">
                  <TableCell className="align-top text-row-title font-semibold">{change.field}</TableCell>
                  {/* The old value is quieter than the new one: the eye should
                      land on what it became, which is what somebody came here
                      to find out. */}
                  <TableCell className="align-top text-[var(--cos-color-text-faint)]">
                    {show(change.before, t.audit.empty)}
                  </TableCell>
                  <TableCell className="align-top">{show(change.after, t.audit.empty)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrapper>
      )}

      {detail.withheldFields.length > 0 ? (
        <p className="m-0 text-meta font-medium text-muted-foreground">
          {t.audit.hidden(detail.withheldFields.join(', '), detail.withheldFields.length > 1)}
        </p>
      ) : null}
    </motion.aside>
  );
}

/** A value as a person reads it, not as JSON prints it. */
function show(value: unknown, empty: string): string {
  if (value === undefined) return '—';
  if (value === null) return empty;
  if (typeof value === 'string') return value === '' ? empty : value;
  return JSON.stringify(value);
}

/** "6 Sep, 10:14" — the date is what somebody quotes on the phone. */
export function when(iso: string): string {
  const at = new Date(iso);
  return at.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export class AuditError extends Error {
  constructor(
    readonly status: number,
    /** The server's own sentence, where it gave one. */
    readonly said?: string,
  ) {
    super(`audit returned ${status}`);
    this.name = 'AuditError';
  }
}

/** The same filters as the list, as a query string for the download. */
export function exportQuery(filters: Filters): string {
  return new URLSearchParams(apiFilters(filters)).toString();
}

async function fetchExport(filters: Filters): Promise<{ blob: Blob; name: string }> {
  let response: Response;
  try {
    // Not a link: a link cannot carry the bearer token.
    response = await authedFetch(`/v1/audit/export?${exportQuery(filters)}`);
  } catch {
    throw new AuditError(0);
  }
  if (!response.ok) {
    let said: string | undefined;
    try {
      const body = (await response.json()) as { message?: unknown };
      if (typeof body.message === 'string') said = body.message;
    } catch {
      said = undefined;
    }
    throw new AuditError(response.status, said);
  }
  const named = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '');
  return { blob: await response.blob(), name: named?.[1] ?? 'audit.csv' };
}

async function fetchPage(cursor: string | null, filters: Filters, size: number): Promise<Page> {
  const { data, error, response } = await api.GET('/v1/audit', {
    params: {
      query: {
        limit: size,
        ...(cursor ? { cursor } : {}),
        ...apiFilters(filters),
      },
    },
  });
  const status = response.status;
  if (error || !data) throw new AuditError(status);
  return data;
}

async function fetchDetail(id: string): Promise<Detail> {
  const { data, error, response } = await api.GET('/v1/audit/{id}', {
    params: { path: { id } },
  });
  const status = response.status;
  if (error || !data) throw new AuditError(status);
  return data;
}
