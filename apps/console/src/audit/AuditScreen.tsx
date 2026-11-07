import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Badge,
  Button,
  DataTable,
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
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { api, baseUrl } from '../auth/session.js';
import { GoLink } from '../lib/go.js';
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
const PAGE = 25;

export interface AuditScreenProps {
  load?: (cursor: string | null, filters: Filters) => Promise<Page>;
  open?: (id: string) => Promise<Detail>;
}

export interface Filters {
  entity: string;
  actor: string;
}

export function AuditScreen({ load = fetchPage, open = fetchDetail }: AuditScreenProps = {}) {
  const { user } = useTenant();
  const t = useStrings();
  const [filters, setFilters] = useState<Filters>({ entity: '', actor: '' });
  const [page, setPage] = useState<Page | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const offline = useOffline();

  const run = useCallback(() => {
    setFailure(null);
    setPage(null);
    load(null, filters)
      .then((loaded) => {
        setPage(loaded);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => setFailure(error instanceof AuditError ? error.status : 0));
  }, [load, filters]);

  useEffect(run, [run]);

  const more = () => {
    if (!page?.nextCursor) return;
    load(page.nextCursor, filters)
      .then((next) =>
        setPage({
          items: [...page.items, ...next.items],
          // Spread rather than assigned: exactOptionalPropertyTypes draws a
          // distinction between "no more pages" and "the field is absent", and
          // an older page whose cursor is missing must not be written as null.
          ...(next.nextCursor === undefined ? {} : { nextCursor: next.nextCursor }),
        }),
      )
      .catch(() => undefined);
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
    onClear: () => setFilters({ entity: '', actor: '' }),
  });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]">
      <header>
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.audit.title}</h1>
        <p className="m-0 mt-1 max-w-[68ch] text-body text-muted-foreground">{t.audit.lead}</p>
      </header>

      <ExportPanel />

      <NotYet />

      <div className="flex flex-wrap gap-[var(--cos-space-tight)]">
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
      </div>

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
              kind: 'more',
              hasMore: Boolean(page.nextCursor),
              onMore: more,
              label: t.audit.showOlder,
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
    const filtered = Boolean(filters.entity || filters.actor);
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
 * The two halves of this screen that have nothing behind them.
 *
 * Said once, at the top, rather than drawn as empty panels further down. A
 * matrix rendered from a fixture nobody could save would look finished and
 * teach a school to expect something we cannot store.
 */
function NotYet() {
  return (
    <div className="rounded-inner border border-dashed border-border-strong px-[var(--cos-space-base)] py-[var(--cos-space-tight)]">
      <p className="m-0 text-meta font-medium text-muted-foreground">
        <GoLink to="/governance/roles">Edit what each role may open</GoLink>. Approval chains
        (<code className="font-mono text-[var(--cos-color-text-secondary)]">S2-WEB-05</code>) are
        not built yet.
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
  constructor(readonly status: number) {
    super(`audit returned ${status}`);
    this.name = 'AuditError';
  }
}

async function fetchPage(cursor: string | null, filters: Filters): Promise<Page> {
  const { data, error, response } = await api.GET('/v1/audit', {
    params: {
      query: {
        limit: PAGE,
        ...(cursor ? { cursor } : {}),
        ...(filters.entity ? { entity: filters.entity } : {}),
        ...(filters.actor ? { actor: filters.actor } : {}),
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
