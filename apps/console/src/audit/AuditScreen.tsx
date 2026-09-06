import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Button,
  DataTable,
  Pill,
  Screen,
  SkeletonRow,
  type Column,
  type ScreenStatus,
} from '../components/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { api, baseUrl } from '../auth/session.js';
import type { components } from '@ai-school/api-client';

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
  const [filters, setFilters] = useState<Filters>({ entity: '', actor: '' });
  const [page, setPage] = useState<Page | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);

  const run = useCallback(() => {
    setFailure(null);
    setPage(null);
    load(null, filters)
      .then(setPage)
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
        header: 'What happened',
        cell: ({ row }) => (
          <span className="audit-what ais-type-row-title">
            {row.original.summary ?? row.original.action}
          </span>
        ),
      },
      {
        id: 'when',
        header: 'When',
        cell: ({ row }) => (
          <span className="audit-when ais-type-meta">{when(row.original.occurredAt)}</span>
        ),
      },
      {
        id: 'who',
        header: 'Who',
        cell: ({ row }) => (
          <span className="audit-who">
            {row.original.actorLabel ?? row.original.actorKind}
            {row.original.actorRole ? (
              <span className="audit-role ais-type-meta"> {row.original.actorRole}</span>
            ) : null}
          </span>
        ),
      },
      { id: 'kind', header: '', cell: ({ row }) => <ActorPill entry={row.original} /> },
    ],
    [],
  );

  const status: ScreenStatus = failure
    ? failure === 403
      ? {
          kind: 'noPermission',
          module: 'roles and audit',
          roles: [...user.roles],
          onRefused: () => undefined,
        }
      : {
          kind: 'error',
          what: 'The audit trail could not be loaded.',
          wrote: 'nothing',
          traceId: `web_${Date.now().toString(36)}`,
          onRetry: run,
        }
    : !page
      ? { kind: 'loading' }
      : page.items.length === 0
        ? {
            kind: 'empty',
            what:
              filters.entity || filters.actor
                ? 'Nothing matches those filters'
                : 'Nothing has happened yet',
            action: filters.entity || filters.actor ? 'Clear the filters' : 'Open the dashboard',
            onAction: () => setFilters({ entity: '', actor: '' }),
          }
        : { kind: 'ready' };

  return (
    <div className="audit">
      <header className="audit-head">
        <h1 className="ais-type-page-title">Roles &amp; audit</h1>
        <p className="audit-lead ais-type-body">
          Every change, who made it, and what it changed from. Append-only: a wrong record is
          corrected by a new one, never by editing the old.
        </p>
      </header>

      <ExportPanel />

      <NotYet />

      <div className="audit-filters">
        <label className="audit-filter">
          <span className="sr-only">Kind of record</span>
          <select
            className="audit-select ais-type-body"
            value={filters.entity}
            onChange={(e) => setFilters({ ...filters, entity: e.target.value })}
          >
            <option value="">Everything</option>
            <option value="student">Students</option>
            <option value="attendance_batch">Attendance</option>
            <option value="app_user">People</option>
            <option value="role_grant">Roles</option>
          </select>
        </label>
      </div>

      <Screen
        status={status}
        skeleton={
          <div className="audit-list">
            {Array.from({ length: 6 }, (_, i) => (
              <SkeletonRow key={i} />
            ))}
          </div>
        }
      >
        {page ? (
          <DataTable
            label="Audit trail"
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
            pager={{ kind: 'more', hasMore: Boolean(page.nextCursor), onMore: more }}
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
  return (
    <section className="audit-export">
      <div>
        <h2 className="ais-type-card-title">Take a copy of everything</h2>
        <p className="ais-type-meta">
          Every record this school holds, as one file, now. Credentials and sessions are left
          out — they are how we check who somebody is, not something you hold.
        </p>
      </div>
      <Button
        done={asked}
        doneLabel="Download started"
        onClick={() => {
          start();
          setAsked(true);
        }}
      >
        Export everything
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
    <div className="audit-notyet">
      <p className="ais-type-meta">
        <a href="/governance/roles">Edit what each role may open</a>. Approval chains
        (<code>S2-WEB-05</code>) are not built yet.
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
  if (entry.impersonatedBy) return <Pill tone="highRisk">impersonated</Pill>;
  if (entry.actorKind === 'ai') return <Pill tone="selected">AI</Pill>;
  if (entry.actorKind === 'system') return <Pill tone="skipped">system</Pill>;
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
  return (
    <motion.aside
      className="audit-detail"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.18 }}
      aria-label="Change detail"
    >
      <header className="audit-detail-head">
        <div>
          <h2 className="ais-type-card-title">{detail.action}</h2>
          <p className="audit-detail-meta ais-type-meta">
            {when(detail.occurredAt)} · {detail.actorLabel ?? detail.actorKind}
            {detail.actorRole ? ` (${detail.actorRole})` : ''}
          </p>
        </div>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </header>

      {detail.reason ? (
        <p className="audit-reason ais-type-body">
          <strong>Reason given:</strong> {detail.reason}
        </p>
      ) : null}

      {!detail.valuesVisible ? (
        <p className="audit-withheld ais-type-body">
          {detail.withheldReason === 'no_permission'
            ? 'This change is in a module your role does not include, so its values are not shown. The event itself is.'
            : 'This kind of record has no reader yet, so its values are not shown.'}
        </p>
      ) : detail.changes.length === 0 ? (
        <p className="audit-withheld ais-type-body">Nothing was recorded for this event.</p>
      ) : (
        <table className="audit-diff">
          <thead>
            <tr>
              <th className="ais-type-section-label">Field</th>
              <th className="ais-type-section-label">Before</th>
              <th className="ais-type-section-label">After</th>
            </tr>
          </thead>
          <tbody>
            {detail.changes.map((change) => (
              <tr key={change.field}>
                <td className="ais-type-row-title">{change.field}</td>
                <td className="audit-was ais-type-body">{show(change.before)}</td>
                <td className="ais-type-body">{show(change.after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {detail.withheldFields.length > 0 ? (
        <p className="audit-withheld ais-type-meta">
          {detail.withheldFields.join(', ')} {detail.withheldFields.length === 1 ? 'is' : 'are'}{' '}
          hidden by your role, not empty. Whether {detail.withheldFields.length === 1 ? 'it' : 'they'}{' '}
          changed is not shown either.
        </p>
      ) : null}
    </motion.aside>
  );
}

/** A value as a person reads it, not as JSON prints it. */
function show(value: unknown): string {
  if (value === undefined) return '—';
  if (value === null) return 'empty';
  if (typeof value === 'string') return value === '' ? 'empty' : value;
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
