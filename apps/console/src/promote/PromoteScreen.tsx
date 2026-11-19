import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, CircleAlert, GraduationCap, HandCoins, School, Users } from 'lucide-react';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  DataTable,
  FilterPills,
  PAGE_SIZES,
  SearchBox,
  Select,
  Skeleton,
  StatCard,
  usePaged,
  type Column,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { useTenant, useYear, useYearChange } from '../shell/tenant-context.js';
import { useGo } from '../lib/go.js';
import { cn } from '../lib/cn.js';
import { rupees } from '../money.js';
import {
  PromoteError,
  planFrom,
  suggestMappings,
  targetsFor,
  type HoldReason,
  type PromoteSource,
  type PromotionBoard,
  type PromotionChild,
  type PromotionChildrenPage,
  type PromotionClass,
  type PromotionPreview,
  type PromotionPreviewChild,
  type PromotionResult,
} from './promote.source.js';

/**
 * /promote: move a whole class into next year's sections at once (S4-WEB-46).
 *
 * Four steps down one page, because a person checks the earlier ones while
 * doing the later ones. Nothing is written until the last button, and changing
 * anything above it throws the preview away: what was looked at is what moves.
 */
const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;
const MOVES = 'moves';

function StepCard({ n, title, lead, children, part }: { n: number; title: string; lead: string; children: ReactNode; part: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      <Card className="flex flex-col gap-4" data-part={part}>
        <header className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--cos-tint-blue-solid)] text-body font-extrabold text-white"
          >
            {n}
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <CardTitle>{title}</CardTitle>
            <CardDescription>{lead}</CardDescription>
          </span>
        </header>
        {children}
      </Card>
    </motion.div>
  );
}

export function PromoteScreen({ source }: { source: PromoteSource }) {
  const t = useStrings();
  const p = t.promote;
  const go = useGo();
  const { user } = useTenant();

  // The year promoted FROM is the header's year (S4-WEB-131); none known is the server's choice.
  const [headerYear, setYear] = useYear();
  const year = headerYear || null;
  const [board, setBoard] = useState<PromotionBoard | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(!online());
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const token = useRef(0);

  const [classId, setClassId] = useState<string | null>(null);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [holds, setHolds] = useState<ReadonlyMap<string, HoldReason>>(new Map());

  const [q, setQ] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [owingOnly, setOwingOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [children, setChildren] = useState<PromotionChildrenPage | null>(null);
  const [childrenFailed, setChildrenFailed] = useState(false);
  const childToken = useRef(0);

  const [preview, setPreview] = useState<PromotionPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [moving, setMoving] = useState(false);
  const [problem, setProblem] = useState('');
  const [result, setResult] = useState<PromotionResult | null>(null);
  // The class, the preview and the last move were that year's.
  useYearChange(headerYear, () => {
    setClassId(null);
    setPreview(null);
    setResult(null);
    setProblem('');
  });

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setBoard(null);
    source.board(year).then(
      (next) => {
        if (mine !== token.current) return;
        setBoard(next);
        setLoadedAt(new Date());
      },
      (error: unknown) => {
        if (mine !== token.current) return;
        setFailure(error instanceof PromoteError ? error.status : 0);
        setOffline(!online());
      },
    );
  }, [source, year]);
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

  const klass: PromotionClass | null = useMemo(() => board?.classes.find((c) => c.id === classId) ?? null, [board, classId]);

  const readChildren = useCallback(() => {
    if (!classId) return;
    const mine = ++childToken.current;
    setChildrenFailed(false);
    source.children(classId, { q: q.trim() || undefined, sectionId: sectionId || undefined, owing: owingOnly || undefined, page, pageSize }).then(
      (next) => {
        if (mine === childToken.current) setChildren(next);
      },
      () => {
        if (mine === childToken.current) setChildrenFailed(true);
      },
    );
  }, [source, classId, q, sectionId, owingOnly, page, pageSize]);
  useEffect(readChildren, [readChildren]);

  const pick = (c: PromotionClass) => {
    if (!board) return;
    setClassId(c.id);
    setMappings(suggestMappings(c, board.nextClasses));
    setHolds(new Map());
    setQ('');
    setSectionId('');
    setOwingOnly(false);
    setPage(1);
    setChildren(null);
    setPreview(null);
    setProblem('');
    setResult(null);
  };

  const stale = () => {
    setPreview(null);
    setProblem('');
  };

  const setHold = (id: string, value: string) => {
    setHolds((before) => {
      const next = new Map(before);
      if (value === MOVES) next.delete(id);
      else next.set(id, value as HoldReason);
      return next;
    });
    stale();
  };

  const plan = useMemo(() => (classId ? planFrom(classId, mappings, holds) : null), [classId, mappings, holds]);

  const explain = (error: unknown): string => {
    if (error instanceof PromoteError) {
      if (error.status === 0) return p.offlineWrite;
      if (error.status === 409) return p.changed;
      if (error.said && (error.status === 403 || error.status === 422)) return `${p.refused} ${error.said}`;
    }
    return p.moveFailed;
  };

  const runPreview = () => {
    if (!plan || plan.mappings.length === 0) return;
    setPreviewing(true);
    setProblem('');
    source
      .preview(plan)
      .then(setPreview, (error: unknown) => setProblem(explain(error)))
      .finally(() => setPreviewing(false));
  };

  const runMove = () => {
    if (!plan || !preview) return;
    setMoving(true);
    setProblem('');
    source
      .move(plan, preview.fingerprint)
      .then(
        (done) => {
          setResult(done);
          setPreview(null);
          setHolds(new Map());
          setClassId(null);
          load();
        },
        (error: unknown) => {
          setProblem(explain(error));
          // A class that changed needs looking at again, not another press.
          if (error instanceof PromoteError && error.status === 409) {
            setPreview(null);
            readChildren();
          }
        },
      )
      .finally(() => setMoving(false));
  };

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: p.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || !online() ? p.offline : p.failed, wrote: 'nothing', traceId: `promote-${failure}`, onRetry: load }
        : board === null
          ? { kind: 'loading' }
          : board.classes.length === 0
            ? { kind: 'empty', what: p.empty(board.year), action: p.openAcademic, onAction: () => go('/settings/academic') }
            : { kind: 'ready' };

  const fees = board?.owing !== null && board?.owing !== undefined;
  const campuses = new Set(board?.classes.map((c) => c.branchId)).size;
  const targets = klass && board ? targetsFor(klass, board.nextClasses) : [];

  const holdColumns: Column<PromotionChild>[] = [
    {
      id: 'child',
      header: p.col.child,
      cell: ({ row }) => (
        <span className="flex min-w-0 items-center gap-3">
          <Avatar name={row.original.fullName} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-semibold text-foreground">{row.original.fullName}</span>
            <span className="text-meta text-muted-foreground">{row.original.admissionNo}</span>
          </span>
        </span>
      ),
    },
    { id: 'section', header: p.col.section, cell: ({ row }) => row.original.sectionLabel },
    ...(fees
      ? ([
          {
            id: 'fees',
            header: p.col.fees,
            cell: ({ row }) =>
              (row.original.owingPaise ?? 0) > 0 ? (
                <Badge tone="highRisk">{rupees(row.original.owingPaise ?? 0)}</Badge>
              ) : (
                <Badge tone="paid">{p.clear}</Badge>
              ),
          },
        ] satisfies Column<PromotionChild>[])
      : []),
    {
      id: 'decision',
      header: p.col.decision,
      cell: ({ row }) => (
        <Select
          label={`${p.col.decision}: ${row.original.fullName}`}
          className="w-52"
          value={holds.get(row.original.id) ?? MOVES}
          onChange={(value) => setHold(row.original.id, value)}
          options={[
            { value: MOVES, label: p.decision.moves },
            { value: 'fees_owing', label: p.decision.fees_owing },
            { value: 'detained', label: p.decision.detained },
            { value: 'other', label: p.decision.other },
          ]}
        />
      ),
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="promote">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{p.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{p.lead}</p>
        </span>
        {board ? (
          <Select
            label={p.year}
            className="w-40"
            value={board.year}
            onChange={(value) => {
              if (value && value !== board.year) setYear(value);
            }}
            options={board.years.map((y) => ({ value: y, label: y }))}
          />
        ) : null}
      </header>

      <Screen
        status={status}
        {...(offline && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="promote">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} style={{ height: 112, borderRadius: 16 }} />
              ))}
            </div>
            <Card className="flex flex-col gap-4">
              <Skeleton style={{ width: '30%', height: 22 }} />
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                {[0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} style={{ height: 84, borderRadius: 14 }} />
                ))}
              </div>
            </Card>
          </div>
        }
      >
        {board ? (
          <div className="flex flex-col gap-4">
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-part="stats">
              <StatCard
                label={p.stats.classes}
                value={String(board.classes.length)}
                tint="blue"
                icon={<School className="size-5" aria-hidden="true" />}
                note={p.stats.classesNote(board.nextYear, board.nextClasses.length)}
              />
              <StatCard
                label={p.stats.waiting}
                value={board.waiting.toLocaleString('en-IN')}
                tint="amber"
                icon={<Users className="size-5" aria-hidden="true" />}
                note={p.stats.waitingNote(board.year)}
              />
              <StatCard
                label={p.stats.moved}
                value={board.moved.toLocaleString('en-IN')}
                tint="green"
                icon={<GraduationCap className="size-5" aria-hidden="true" />}
                note={p.stats.movedNote(board.nextYear)}
              />
              <StatCard
                label={p.stats.owing}
                value={board.owing === null ? null : board.owing.toLocaleString('en-IN')}
                tint="rose"
                icon={<HandCoins className="size-5" aria-hidden="true" />}
                note={board.owing === null ? p.stats.owingHidden : p.stats.owingNote(board.year)}
              />
            </section>

            {result ? (
              <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                <Card className="flex flex-wrap items-center gap-3 border-[var(--cos-tint-green-solid)]" data-part="done" role="status">
                  <span className="flex size-10 items-center justify-center rounded-[10px] bg-[var(--cos-tint-green-solid)] text-white">
                    <CheckCircle2 className="size-5" aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-bold text-foreground">{p.done(result.moved, result.className, result.nextYear)}</span>
                    <span className="text-meta text-muted-foreground">{p.doneNote(result.held, result.staying)}</span>
                  </span>
                  <Button variant="secondary" onClick={() => setResult(null)}>
                    {p.another}
                  </Button>
                </Card>
              </motion.div>
            ) : null}

            {board.nextClasses.length === 0 ? (
              <Card className="flex flex-wrap items-center gap-3 border-[var(--cos-tint-amber-solid)]" data-part="no-next-year">
                <span className="flex size-10 items-center justify-center rounded-[10px] bg-[var(--cos-tint-amber-solid)] text-white">
                  <CircleAlert className="size-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 font-semibold text-foreground">{p.noNextYear(board.nextYear)}</span>
                <Button onClick={() => go('/settings/academic')}>{p.noNextYearAction}</Button>
              </Card>
            ) : null}

            <StepCard n={1} title={p.step1} lead={p.step1Lead} part="classes">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                {board.classes.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={c.id === classId}
                    data-class={c.id}
                    onClick={() => pick(c)}
                    className={cn(
                      'flex min-w-0 flex-col gap-1 rounded-[14px] border bg-card p-3 text-left transition-colors hover:border-[var(--cos-tint-blue-solid)]',
                      c.id === classId ? 'border-2 border-[var(--cos-tint-blue-solid)] bg-[var(--cos-tint-blue-bg)]' : 'border-border',
                    )}
                  >
                    <span className="truncate font-bold text-foreground">{c.name}</span>
                    {campuses > 1 ? <span className="truncate text-meta text-muted-foreground">{c.branchName}</span> : null}
                    <span className="text-meta text-muted-foreground">
                      {c.children > 0 ? p.children(c.children) : p.allMoved}
                    </span>
                    {(c.owing ?? 0) > 0 ? (
                      <Badge tone="pending" className="w-fit">
                        {p.owes(c.owing ?? 0)}
                      </Badge>
                    ) : null}
                  </button>
                ))}
              </div>
            </StepCard>

            {klass ? (
              <StepCard n={2} title={p.step2} lead={p.step2Lead(board.nextYear)} part="mapping">
                {targets.length === 0 ? (
                  <p className="m-0 rounded-[14px] border border-dashed border-border p-4 text-body text-muted-foreground" data-part="no-targets">
                    {p.noTargets(board.nextYear)}
                  </p>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {klass.sections.map((s) => (
                      <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-[14px] bg-muted/60 px-3 py-2" data-from={s.id}>
                        <span className="flex size-9 items-center justify-center rounded-[10px] bg-[var(--cos-tint-teal-solid)] font-bold text-white" aria-hidden="true">
                          {s.name.slice(0, 2)}
                        </span>
                        <span className="flex min-w-40 flex-1 flex-col">
                          <span className="font-semibold text-foreground">{s.label}</span>
                          <span className="text-meta text-muted-foreground">{p.children(s.children)}</span>
                        </span>
                        <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
                        <Select
                          label={`${p.chooseSection}: ${s.label}`}
                          className="w-full sm:w-72"
                          value={mappings[s.id] ?? 'stays'}
                          onChange={(value) => {
                            setMappings((before) => {
                              const next = { ...before };
                              if (value === 'stays') delete next[s.id];
                              else next[s.id] = value;
                              return next;
                            });
                            stale();
                          }}
                          options={[
                            { value: 'stays', label: p.stays },
                            ...targets.map((target) => ({
                              value: target.id,
                              label: target.label,
                              hint: target.capacity === null ? p.noSeatLimit : p.seats(target.capacity),
                            })),
                          ]}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </StepCard>
            ) : null}

            {klass ? (
              <StepCard n={3} title={p.step3} lead={p.step3Lead} part="holds">
                <div className="flex flex-wrap items-center gap-3">
                  <SearchBox
                    value={q}
                    label={p.search}
                    onChange={(value) => {
                      setQ(value);
                      setPage(1);
                    }}
                  />
                  {klass.sections.length > 1 ? (
                    <Select
                      label={p.section}
                      className="w-44"
                      value={sectionId || 'all'}
                      onChange={(value) => {
                        setSectionId(value === 'all' ? '' : value);
                        setPage(1);
                      }}
                      options={[{ value: 'all', label: p.allSections }, ...klass.sections.map((s) => ({ value: s.id, label: s.label }))]}
                    />
                  ) : null}
                  {fees ? (
                    <FilterPills
                      label={p.col.fees}
                      value={owingOnly ? 'owing' : 'all'}
                      options={[
                        { key: 'all', label: p.filterAll },
                        { key: 'owing', label: p.filterOwing, count: children?.owingIds.length ?? 0 },
                      ]}
                      onChange={(key) => {
                        setOwingOnly(key === 'owing');
                        setPage(1);
                      }}
                    />
                  ) : null}
                  <span className="flex-1" />
                  {holds.size > 0 ? (
                    <span className="flex items-center gap-2" data-part="held-count">
                      <Badge tone="pending">{p.held(holds.size)}</Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setHolds(new Map());
                          stale();
                        }}
                      >
                        {p.clearHolds}
                      </Button>
                    </span>
                  ) : null}
                  {fees && (children?.owingIds.length ?? 0) > 0 ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      data-action="hold-owing"
                      onClick={() => {
                        setHolds((before) => {
                          const next = new Map(before);
                          for (const id of children?.owingIds ?? []) if (!next.has(id)) next.set(id, 'fees_owing');
                          return next;
                        });
                        stale();
                      }}
                    >
                      {p.holdAllOwing(children?.owingIds.length ?? 0)}
                    </Button>
                  ) : null}
                </div>
                {!fees ? <p className="m-0 text-meta text-muted-foreground">{p.feesHidden}</p> : null}
                {childrenFailed ? (
                  <p className="m-0 flex items-center gap-3 rounded-[14px] border border-dashed border-border p-4 text-body text-muted-foreground" data-part="children-failed">
                    {p.childrenFailed}
                    <Button variant="secondary" size="sm" onClick={readChildren}>
                      {p.retry}
                    </Button>
                  </p>
                ) : children === null ? (
                  <div aria-hidden="true" className="flex flex-col gap-2">
                    {[0, 1, 2, 3].map((i) => (
                      <Skeleton key={i} style={{ height: 52 }} />
                    ))}
                  </div>
                ) : children.total === 0 ? (
                  <p className="m-0 rounded-[14px] border border-dashed border-border p-6 text-center text-body text-muted-foreground" data-part="no-children">
                    {p.none}
                  </p>
                ) : (
                  <DataTable
                    label={p.step3}
                    columns={holdColumns}
                    data={children.items}
                    rowData={(row) => ({ 'data-child': row.id })}
                    rowTone={(row) => (holds.has(row.id) ? 'held' : undefined)}
                    pager={{
                      kind: 'pages',
                      page: children.page,
                      pageSize: children.pageSize,
                      total: children.total,
                      onPage: setPage,
                      onPageSize: (size) => {
                        setPageSize(size);
                        setPage(1);
                      },
                      sizes: PAGE_SIZES,
                    }}
                  />
                )}
                <div className="flex flex-wrap items-center justify-end gap-3">
                  {plan && plan.mappings.length === 0 ? <span className="text-meta text-muted-foreground">{p.needMapping}</span> : null}
                  {/* The shared banner says writes queue. This one does not, so it says so. */}
                  {offline ? <span className="text-meta text-muted-foreground" data-part="offline-note">{p.offlineNote}</span> : null}
                  {!preview ? (
                    <Button data-action="preview" disabled={!plan || plan.mappings.length === 0 || previewing || offline} onClick={runPreview}>
                      {previewing ? p.previewing : p.preview}
                    </Button>
                  ) : null}
                </div>
                {problem && !preview ? <Problem text={problem} /> : null}
              </StepCard>
            ) : null}

            {preview ? (
              <PreviewCard preview={preview} moving={moving} offline={offline} problem={problem} onMove={runMove} />
            ) : null}
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <p role="alert" data-part="problem" className="m-0 flex items-start gap-2 rounded-[14px] border border-destructive/40 bg-destructive/5 p-3 text-body text-foreground">
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
      {text}
    </p>
  );
}

function PreviewCard({
  preview,
  moving,
  offline,
  problem,
  onMove,
}: {
  preview: PromotionPreview;
  moving: boolean;
  offline: boolean;
  problem: string;
  onMove: () => void;
}) {
  const t = useStrings();
  const p = t.promote;
  const [outcome, setOutcome] = useState<'all' | PromotionPreviewChild['outcome']>('all');
  const [search, setSearch] = useState('');
  const matching = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return preview.children.filter(
      (c) =>
        (outcome === 'all' || c.outcome === outcome) &&
        (!needle || c.fullName.toLowerCase().includes(needle) || c.admissionNo.toLowerCase().includes(needle)),
    );
  }, [preview, outcome, search]);
  const { shown, pager, reset } = usePaged(matching);
  const over = preview.targets.filter((s) => s.over);

  const columns: Column<PromotionPreviewChild>[] = [
    {
      id: 'child',
      header: p.col.child,
      cell: ({ row }) => (
        <span className="flex min-w-0 items-center gap-3">
          <Avatar name={row.original.fullName} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-semibold text-foreground">{row.original.fullName}</span>
            <span className="text-meta text-muted-foreground">{row.original.admissionNo}</span>
          </span>
        </span>
      ),
    },
    { id: 'from', header: p.col.from, cell: ({ row }) => row.original.fromLabel },
    { id: 'to', header: p.col.to, cell: ({ row }) => row.original.toLabel ?? row.original.fromLabel },
    {
      id: 'outcome',
      header: p.col.moves,
      cell: ({ row }) => {
        const c = row.original;
        if (c.outcome === 'moves') return <Badge tone="paid">{p.outcome.moves}</Badge>;
        if (c.outcome === 'held') return <Badge tone="pending">{c.reason ? p.reason[c.reason] : p.outcome.held}</Badge>;
        return <Badge tone="skipped">{p.outcome.stays}</Badge>;
      },
    },
  ];

  return (
    <StepCard n={4} title={p.step4} lead={p.step4Lead} part="preview">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ['moving', p.summary.moving, preview.moving, 'text-[var(--cos-tint-green-ink)]', ''],
            ['held', p.summary.held, preview.held, 'text-[var(--cos-tint-amber-ink)]', ''],
            ['staying', p.summary.staying, preview.staying, 'text-foreground', p.summary.stayingNote],
            ['suspended', p.summary.suspended, preview.suspended, 'text-foreground', p.summary.suspendedNote],
          ] as const
        ).map(([part, label, value, ink, note]) => (
          <span key={part} className="flex flex-col rounded-[14px] bg-muted/60 px-3 py-2" data-part={`count-${part}`}>
            <span className="text-meta text-muted-foreground">{label}</span>
            <span className={cn('text-[24px] font-extrabold tabular-nums', ink)}>{value}</span>
            {note ? <span className="text-meta text-muted-foreground">{note}</span> : null}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ul className="m-0 flex list-none flex-col gap-2 p-0" data-part="rows">
          {preview.rows.map((r) => (
            <li key={r.fromSectionId} className="flex flex-wrap items-center gap-2 rounded-[14px] border border-border px-3 py-2">
              <span className="font-semibold text-foreground">{r.fromLabel}</span>
              <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
              <span className="font-semibold text-foreground">{r.toLabel}</span>
              <span className="flex-1" />
              <Badge tone={r.held ? 'pending' : 'paid'}>{p.rowCounts(r.moving, r.held)}</Badge>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-2" data-part="seats">
          <span className="text-meta font-semibold text-muted-foreground">{p.seatsTitle}</span>
          {preview.targets.map((s) => {
            const total = s.already + s.arriving;
            const share = s.capacity ? Math.min(100, (total / s.capacity) * 100) : null;
            return (
              <div key={s.sectionId} className="flex flex-col gap-1 rounded-[14px] border border-border px-3 py-2" data-target={s.sectionId} data-over={s.over}>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">{s.label}</span>
                  <span className="text-meta text-muted-foreground">
                    {p.seatLine(s.already, s.arriving)}
                    {s.capacity !== null ? ` · ${p.seatOf(s.capacity)}` : ''}
                  </span>
                </span>
                {share !== null ? (
                  <span className="h-2 overflow-hidden rounded-full bg-muted">
                    <span
                      className={cn('block h-full rounded-full', s.over ? 'bg-destructive' : 'bg-[var(--cos-tint-green-solid)]')}
                      style={{ width: `${share}%` }}
                    />
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {over.length ? <Problem text={`${over.map((s) => p.overSeats(s.label)).join(' ')} ${p.overHelp}`} /> : null}

      <div className="flex flex-wrap items-center gap-3">
        <SearchBox
          value={search}
          label={p.search}
          onChange={(value) => {
            setSearch(value);
            reset();
          }}
        />
        <FilterPills
          label={p.col.moves}
          value={outcome}
          attr="data-outcome"
          options={(['all', 'moves', 'held', 'stays'] as const).map((key) => ({ key, label: p.outcome[key] }))}
          onChange={(key) => {
            setOutcome(key);
            reset();
          }}
        />
      </div>
      {matching.length === 0 ? (
        <p className="m-0 rounded-[14px] border border-dashed border-border p-6 text-center text-body text-muted-foreground">{p.noneMatch}</p>
      ) : (
        <DataTable label={p.listLabel} columns={columns} data={shown} pager={pager} rowData={(row) => ({ 'data-preview-child': row.id })} />
      )}

      <p className="m-0 text-meta text-muted-foreground" data-part="caution">
        {preview.moving > 0 ? p.caution(preview.year, preview.nextYear) : p.nobodyMoves}
      </p>
      {problem ? <Problem text={problem} /> : null}
      <div className="flex justify-end">
        <Button data-action="move" disabled={moving || preview.moving === 0 || over.length > 0 || offline} onClick={onMove}>
          {moving ? p.moving : p.move(preview.moving, preview.nextYear)}
        </Button>
      </div>
    </StepCard>
  );
}
