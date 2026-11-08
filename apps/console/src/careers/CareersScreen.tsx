import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Briefcase, FileText, Lock, Plus, Users } from 'lucide-react';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  DataTable,
  DatePicker,
  FilterPills,
  SearchBox,
  Skeleton,
  StatCard,
  usePaged,
  type Column,
} from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import {
  CareersError,
  STATUS_FILTERS,
  closingPassed,
  endOfDay,
  isTakenDown,
  needsNewDate,
  todayInIndia,
  visiblePostings,
  type CareersSource,
  type Posting,
  type StatusFilter,
} from './careers.source.js';
import { dayText, explain, online, rupeesText, schoolLine } from './careers.format.js';
import { PostingForm } from './PostingForm.js';
import { PipelineBoard } from './PipelineBoard.js';

/**
 * /careers: a school's postings as a table, the posting form, and each
 * posting's applicants as a pipeline (S4-WEB-50).
 *
 * careers R reads everything and shows no action; W posts, publishes, closes
 * and moves applicants. The API decides every rule; the screen shows its words.
 */
type View = { kind: 'list' } | { kind: 'form'; id: string | null } | { kind: 'board'; id: string };

const TONE = { draft: 'pending', published: 'paid', closed: 'skipped' } as const;

export function CareersScreen({ source }: { source: CareersSource }) {
  const c = useStrings().careers;
  const locale = useLanguage()?.locale ?? 'en';
  const { user, branch, branches } = useTenant();
  const level = useModules()?.modules.find((m) => m.key === 'careers')?.level;
  // No module list at all (a test, a context that failed to load) reads as it did before: the API refuses what it must.
  const canWrite = level === undefined || level === 'W' || level === 'A';

  const [postings, setPostings] = useState<Posting[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(!online());
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [view, setView] = useState<View>({ kind: 'list' });
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  // A closed posting past its date, reopening with the new closing day picked here.
  const [reopening, setReopening] = useState<{ id: string; day: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const token = useRef(0);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setPostings(null);
    source.postings().then(
      (next) => {
        if (mine !== token.current) return;
        setPostings(next);
        setLoadedAt(new Date());
      },
      (error: unknown) => {
        if (mine !== token.current) return;
        setFailure(error instanceof CareersError ? error.status : 0);
        setOffline(!online());
      },
    );
  }, [source]);
  useEffect(load, [load]);

  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const matching = useMemo(
    () => visiblePostings(postings ?? [], { search, status: statusFilter, from, to }),
    [postings, search, statusFilter, from, to],
  );
  const { shown, pager, reset } = usePaged(matching);

  const swap = (next: Posting) => setPostings((before) => (before ? before.map((p) => (p.id === next.id ? next : p)) : before));

  const act = (p: Posting, run: () => Promise<Posting>, done: (title: string) => string) => {
    setBusy(p.id);
    setProblem('');
    setNotice('');
    run()
      .then(
        (next) => {
          swap(next);
          setNotice(done(next.title));
        },
        (error: unknown) => setProblem(explain(c, error)),
      )
      .finally(() => setBusy(null));
  };

  const openId = view.kind === 'list' ? null : view.id;
  const open = openId ? (postings?.find((p) => p.id === openId) ?? null) : null;
  const defaultBranch = branch?.id ?? branches[0]?.id ?? '';

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: c.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || !online() ? c.offline : c.failed, wrote: 'nothing', traceId: `careers-${failure}`, onRetry: load }
        : postings === null
          ? { kind: 'loading' }
          : postings.length === 0 && view.kind === 'list'
            ? canWrite
              ? { kind: 'empty', what: c.empty, action: c.emptyAction, onAction: () => setView({ kind: 'form', id: null }) }
              : { kind: 'empty', what: c.empty, action: c.refresh, onAction: load }
            : { kind: 'ready' };

  const count = (s: Posting['status']) => (postings ?? []).filter((p) => p.status === s).length;
  const applicants = (postings ?? []).reduce((n, p) => n + p.applicants, 0);

  const columns: Column<Posting>[] = [
    {
      id: 'posting',
      header: c.col.posting,
      cell: ({ row }) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold text-foreground">{row.original.title}</span>
          <span className="text-meta text-muted-foreground">
            {[c.roles[row.original.role] ?? row.original.role, row.original.subject, c.types[row.original.type]].filter(Boolean).join(' · ')}
          </span>
          {schoolLine(c, row.original) ? (
            <span className="text-meta text-muted-foreground" data-part="school-line">{schoolLine(c, row.original)}</span>
          ) : null}
          {row.original.takenDown ? (
            <span className="mt-1 flex flex-col rounded-chip border border-destructive/40 p-2 text-meta" data-part="taken-down">
              <span className="font-semibold text-destructive">{c.takenDown.byCampusOs}</span>
              <span className="text-muted-foreground">{c.takenDown.reasonIs}: {row.original.takenDown.reason}</span>
              <span className="text-muted-foreground">{c.takenDown.final}</span>
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: 'campus',
      header: c.col.campus,
      cell: ({ row }) => branches.find((b) => b.id === row.original.branchId)?.name ?? row.original.school.name,
    },
    {
      id: 'status',
      header: c.col.status,
      cell: ({ row }) =>
        isTakenDown(row.original) ? (
          <Badge tone="highRisk" data-part="status">{c.takenDown.badge}</Badge>
        ) : (
          <Badge tone={TONE[row.original.status]}>{c.status[row.original.status]}</Badge>
        ),
    },
    {
      id: 'pay',
      header: c.col.pay,
      cell: ({ row }) => c.pay(rupeesText(row.original.salary.minMonthly), rupeesText(row.original.salary.maxMonthly)),
    },
    {
      id: 'applicants',
      header: c.col.applicants,
      cell: ({ row }) => <span className="tabular-nums">{row.original.applicants}</span>,
    },
    {
      id: 'closes',
      header: c.col.closes,
      cell: ({ row }) =>
        row.original.closesAt ? (
          <span className="flex flex-col">
            {dayText(row.original.closesAt, locale)}
            {row.original.status !== 'closed' && closingPassed(row.original) ? (
              <span className="text-meta text-destructive" data-part="closing-passed">{c.closingPassed}</span>
            ) : null}
            {needsNewDate(row.original) ? (
              <span className="text-meta text-muted-foreground" data-part="needs-new-date">{c.closedExpired}</span>
            ) : null}
          </span>
        ) : (
          <span className="text-muted-foreground">{c.noClosing}</span>
        ),
    },
    { id: 'posted', header: c.col.posted, cell: ({ row }) => dayText(row.original.postedAt, locale) },
    {
      id: 'actions',
      header: c.col.actions,
      cell: ({ row }) => {
        const p = row.original;
        const disabled = busy === p.id || offline;
        return (
          <span className="flex flex-wrap gap-1.5">
            <Button variant="secondary" size="xs" data-action="applicants" onClick={() => setView({ kind: 'board', id: p.id })}>
              {c.actions.applicants}
            </Button>
            {canWrite && p.status !== 'closed' && !isTakenDown(p) ? (
              <Button variant="outline" size="xs" data-action="edit" disabled={offline} onClick={() => setView({ kind: 'form', id: p.id })}>
                {c.actions.edit}
              </Button>
            ) : null}
            {canWrite && needsNewDate(p) && reopening?.id !== p.id ? (
              <Button size="xs" data-action="reopen" disabled={disabled} onClick={() => setReopening({ id: p.id, day: '' })}>
                {c.actions.reopen}
              </Button>
            ) : null}
            {canWrite && needsNewDate(p) && reopening?.id === p.id ? (
              <span className="flex w-full flex-col gap-1.5" data-part="reopen-with-date">
                <DatePicker
                  id={`reopen-${p.id}`}
                  label={c.reopenWithDate.label}
                  placeholder={c.reopenWithDate.label}
                  locale={locale}
                  min={todayInIndia()}
                  value={reopening.day}
                  onChange={(day) => setReopening({ id: p.id, day })}
                />
                <span className="flex gap-1.5">
                  <Button
                    size="xs"
                    data-action="confirm-reopen"
                    disabled={disabled || !reopening.day}
                    onClick={() => {
                      const day = reopening.day;
                      setReopening(null);
                      act(p, () => source.publish(p.id, endOfDay(day)), c.published);
                    }}
                  >
                    {c.reopenWithDate.confirm}
                  </Button>
                  <Button variant="outline" size="xs" data-action="cancel-reopen" onClick={() => setReopening(null)}>
                    {c.reopenWithDate.cancel}
                  </Button>
                </span>
              </span>
            ) : null}
            {canWrite && p.status !== 'published' && !isTakenDown(p) && !needsNewDate(p) ? (
              <Button size="xs" data-action="publish" disabled={disabled} onClick={() => act(p, () => source.publish(p.id), c.published)}>
                {p.status === 'closed' ? c.actions.reopen : c.actions.publish}
              </Button>
            ) : null}
            {canWrite && p.status === 'published' ? (
              <Button variant="destructive" size="xs" data-action="close" disabled={disabled} onClick={() => act(p, () => source.close(p.id), c.closedDone)}>
                {c.actions.close}
              </Button>
            ) : null}
          </span>
        );
      },
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="careers">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{c.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{c.lead}</p>
        </span>
        {canWrite && view.kind === 'list' && postings && postings.length > 0 ? (
          <Button data-action="new" disabled={offline} onClick={() => setView({ kind: 'form', id: null })}>
            <Plus aria-hidden="true" /> {c.newPosting}
          </Button>
        ) : null}
      </header>

      {offline && loadedAt ? (
        <p role="status" data-part="offline-note" className="m-0 rounded-[14px] border border-dashed border-border p-3 text-muted-foreground">
          {c.offlineNote}
        </p>
      ) : null}
      {!canWrite && postings ? (
        <p data-part="read-only" className="m-0 rounded-[14px] bg-muted/60 p-3 text-meta text-muted-foreground">
          {c.readOnly}
        </p>
      ) : null}
      {notice ? (
        <p role="status" data-part="notice" className="m-0 rounded-[14px] border border-[var(--cos-tint-green-solid)] p-3 font-semibold text-foreground">
          {notice}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" data-part="problem" className="m-0 rounded-[14px] border border-destructive/40 p-3 font-semibold text-destructive">
          {problem}
        </p>
      ) : null}

      <Screen
        status={status}
        {...(offline && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="careers">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} style={{ height: 112, borderRadius: 16 }} />
              ))}
            </div>
            <Card className="flex flex-col gap-3">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} style={{ height: 40, borderRadius: 10 }} />
              ))}
            </Card>
          </div>
        }
      >
        {view.kind === 'form' ? (
          <PostingForm
            source={source}
            posting={open}
            branches={branches}
            defaultBranch={defaultBranch}
            offline={offline}
            onCancel={() => setView({ kind: 'list' })}
            onSaved={(saved) => {
              setPostings((before) => {
                const list = before ?? [];
                return list.some((p) => p.id === saved.id) ? list.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...list];
              });
              setNotice(c.form.saved(saved.title));
              setView({ kind: 'list' });
            }}
          />
        ) : view.kind === 'board' && open ? (
          <PipelineBoard
            source={source}
            posting={open}
            canWrite={canWrite}
            offline={offline}
            onBack={() => setView({ kind: 'list' })}
            onEdit={() => setView({ kind: 'form', id: open.id })}
          />
        ) : postings ? (
          <div className="flex flex-col gap-4">
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-part="stats">
              <StatCard label={c.stats.open} value={String(count('published'))} tint="green" icon={<Briefcase className="size-5" aria-hidden="true" />} note={c.stats.openNote} />
              <StatCard label={c.stats.drafts} value={String(count('draft'))} tint="amber" icon={<FileText className="size-5" aria-hidden="true" />} note={c.stats.draftsNote} />
              <StatCard label={c.stats.closed} value={String(count('closed'))} tint="rose" icon={<Lock className="size-5" aria-hidden="true" />} note={c.stats.closedNote} />
              <StatCard label={c.stats.applicants} value={applicants.toLocaleString('en-IN')} tint="blue" icon={<Users className="size-5" aria-hidden="true" />} note={c.stats.applicantsNote} />
            </section>

            <div className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-3" data-part="toolbar">
              <div className="flex flex-wrap items-center gap-2">
                <SearchBox value={search} label={c.search} onChange={(v) => { setSearch(v); reset(); }} />
                <span className="flex items-center gap-2" data-part="day-range">
                  <DatePicker
                    className="w-44"
                    label={c.from}
                    placeholder={c.from}
                    clearLabel={c.refresh}
                    locale={locale}
                    value={from}
                    onChange={(v) => { setFrom(v); if (to && v > to) setTo(''); reset(); }}
                  />
                  <DatePicker
                    className="w-44"
                    label={c.to}
                    placeholder={c.to}
                    clearLabel={c.refresh}
                    locale={locale}
                    value={to}
                    {...(from ? { min: from } : {})}
                    onChange={(v) => { setTo(v); reset(); }}
                  />
                </span>
              </div>
              <FilterPills
                label={c.statusLabel}
                value={statusFilter}
                onChange={(k) => { setStatusFilter(k); reset(); }}
                options={STATUS_FILTERS.map((k) => ({ key: k, label: c.filters[k], ...(k === 'all' ? {} : { count: count(k) }) }))}
              />
            </div>

            {matching.length === 0 ? (
              <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-muted-foreground" data-part="no-match">
                {c.noMatch}
              </p>
            ) : (
              <DataTable
                label={c.tableLabel}
                columns={columns}
                data={shown}
                pager={pager}
                rowData={(p) => ({ 'data-posting': p.id, 'data-status': p.status })}
              />
            )}
          </div>
        ) : null}
      </Screen>
    </div>
  );
}
