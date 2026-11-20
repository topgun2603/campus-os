import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCheck, Plus, Search } from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmDelete,
  EmptyPanel,
  Input,
  OfflineBanner,
  Pagination,
  Screen,
  Select,
  SkeletonTable,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableWrapper,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../ui/index.js';
import type { ScreenStatus } from '../ui/index.js';
import { useTenant, useYear } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useStrings } from '../i18n/context.js';
import { cn } from '../lib/cn.js';
import type { Strings } from '../i18n/strings.js';
import { rupees } from '../money.js';
import { FeesError } from './fees.source.js';
import type {
  ConcessionScheme,
  FeeHead,
  FeeStructure,
  FeeStructureDetail,
  FeesSource,
  GridLine,
  NewScheme,
  NewStructure,
  PriceableClass,
  StructureStatus,
  StructuresActivated,
} from './fees.source.js';
import {
  FeeStats,
  HeadRow,
  SchemeRow,
  StructureColumns,
  StructureRow,
  isFeesTab,
  statusWord,
  toneOf,
} from './FeesParts.js';
import type { FeesTab } from './FeesParts.js';
import {
  ActivateDraftsDialog,
  AddHeadDialog,
  AddStructureDialog,
  DuplicateDialog,
  SchemeDialog,
} from './FeesDialogs.js';

/**
 * What the school decided to charge.
 *
 * Not the finance screen, which is what has been billed and paid. Two
 * questions, two permission modules, two people: an accounts clerk chases
 * what is owed all day, and deciding that Class 6 pays ₹48,000 in three
 * instalments is something a head does once a year.
 *
 * The screen is a list of CLASSES rather than a list of structures, because
 * that is the question somebody arrives with - "what does Grade 7 cost?" - and
 * a structure's own name ("Class 6 - standard") is an answer to a question
 * nobody asked. Each row carries what the year comes to, in how many
 * instalments, and which heads make it up, because those three together are
 * what a bursar is checking against a printed sheet.
 *
 * Three tabs, and they are three different nouns rather than three filters.
 * Classes is the pricing. Fee heads is the vocabulary every structure is
 * built from. Discounts is what the school offers before anybody is given
 * one - and that last is deliberately not the same screen as granting one,
 * which happens on a family's invoice and needs approving.
 *
 * Two rules the screen has to carry rather than hide. Only a draft can be
 * priced, so the grid is read-only the moment a structure is in force. And
 * activating is an approval rather than a write: it makes the amounts binding
 * on every family in a class.
 */
export interface FeeStructureScreenProps {
  source: FeesSource;
}

/** What is being deleted, and therefore which sentence the dialog says. */
type Doomed =
  | { kind: 'structure'; id: string; name: string }
  | { kind: 'scheme'; id: string; name: string; granted: number };

/** Which dialog is open, if any. Only ever one. */
type Asking =
  | { kind: 'structure' }
  | { kind: 'activate' }
  | { kind: 'duplicate'; structure: FeeStructure }
  | { kind: 'head' }
  | { kind: 'scheme'; scheme?: ConcessionScheme }
  | null;

const PAGE_SIZE = 10;

export function FeeStructureScreen({ source }: FeeStructureScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const modules = useModules();

  const [structures, setStructures] = useState<FeeStructure[] | null>(null);
  const [heads, setHeads] = useState<FeeHead[]>([]);
  const [schemes, setSchemes] = useState<ConcessionScheme[]>([]);
  const [classes, setClasses] = useState<PriceableClass[]>([]);
  const [chosen, setChosen] = useState<FeeStructureDetail | null>(null);
  const [failure, setFailure] = useState<FeesError | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [offline, setOffline] = useState(isOffline);

  const [tab, setTab] = useState<FeesTab>('classes');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE);

  const [asking, setAsking] = useState<Asking>(null);
  const [doomed, setDoomed] = useState<Doomed | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  /** What the last "put drafts in force" did, shown once on the page. */
  const [activated, setActivated] = useState<StructuresActivated | null>(null);

  /*
   * Whether to draw the controls at all.
   *
   * The server decides either way; this only decides whether somebody is
   * offered a button that is going to refuse them. No modules context means a
   * test or a context that failed to load, and then everything is shown and
   * the API is left to be the boundary it actually is.
   */
  const canWrite =
    !modules ||
    modules.modules.some((m) => m.key === 'fee_structure' && (m.level === 'W' || m.level === 'A'));

  /*
   * Putting a structure in force is an approval (`A`), not a write: it makes
   * the amounts binding on every family in a class. The bulk button is only
   * offered to someone who may do that.
   */
  const canApprove =
    !modules || modules.modules.some((m) => m.key === 'fee_structure' && m.level === 'A');

  const load = useCallback(() => {
    setFailure(null);
    source
      .structures({})
      .then((list) => {
        setStructures(list);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        setStructures(null);
        setFailure(error instanceof FeesError ? error : new FeesError(0));
      });
  }, [source]);

  useEffect(load, [load]);

  /*
   * Offline is a banner over what was last loaded, not a state instead of it.
   * The figures a bursar was reading stay readable, with the time they are
   * from, and coming back online reloads them rather than leaving them stale.
   */
  useEffect(() => {
    const down = () => setOffline(true);
    const up = () => {
      setOffline(false);
      load();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, [load]);

  /*
   * The heads, the discounts and the classes are not the screen.
   *
   * Each one failing leaves the structures underneath readable, so none of
   * them gets to put the whole page into an error state. A school whose
   * discounts endpoint is down can still see what it charges.
   */
  useEffect(() => {
    source.heads().then(setHeads).catch(() => setHeads([]));
    source.schemes().then(setSchemes).catch(() => setSchemes([]));
    source.classes().then(setClasses).catch(() => setClasses([]));
  }, [source]);

  const open = useCallback(
    (id: string) => {
      setRefused(null);
      source
        .structure(id)
        .then(setChosen)
        .catch(() => setChosen(null));
    },
    [source],
  );

  /*
   * The year being priced: the header's (S4-WEB-135; owner, 2026-11-20 - the
   * school was pricing 2024-25 and every new structure went to 2026-27), or
   * the newest year the school has where the header names none it has
   * classes or structures for.
   */
  const [headerYear] = useYear();
  const newestYear = classes[0]?.academicYear ?? structures?.[0]?.academicYear ?? '';
  const academicYear =
    headerYear &&
    (classes.some((c) => c.academicYear === headerYear) ||
      (structures ?? []).some((s) => s.academicYear === headerYear))
      ? headerYear
      : newestYear;
  /** This year's structures: the list, the counts and the empty state are the year's. */
  const ofYear = useMemo(
    () => (structures === null ? null : structures.filter((s) => !academicYear || s.academicYear === academicYear)),
    [structures, academicYear],
  );

  const matching = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (ofYear ?? []).filter((s) => {
      if (status && s.status !== status) return false;
      if (!needle) return true;
      return [s.className ?? t.fees.campusDefault, s.name, s.academicYear]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [ofYear, q, status, t]);

  // Page four of a list that now has two pages is an empty screen that looks
  // like a failure, so any change to what is being listed returns to the top.
  useEffect(() => setPage(1), [q, status, pageSize]);

  const drafts = useMemo(() => (ofYear ?? []).filter((s) => s.status === 'draft'), [ofYear]);

  const shown = useMemo(
    () => (pageSize <= 0 ? matching : matching.slice((page - 1) * pageSize, page * pageSize)),
    [matching, page, pageSize],
  );

  /** Every write returns the whole list, so applying one is a reload. */
  const after = async (work: () => Promise<unknown>, whenRefused: (e: FeesError) => string) => {
    setBusy(true);
    setRefused(null);
    try {
      await work();
      setAsking(null);
      setDoomed(null);
      load();
      return true;
    } catch (error) {
      setRefused(whenRefused(error instanceof FeesError ? error : new FeesError(0)));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // --------------------------------------------------------- the detail

  if (chosen) {
    return (
      <div className="flex flex-col gap-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="-ml-3 self-start"
              onClick={() => {
                setChosen(null);
                load();
              }}
            >
              <ArrowLeft />
              {t.fees.backToList}
            </Button>
            <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{chosen.className ?? t.fees.campusDefault}</h1>
            <p className="m-0 flex items-center gap-2 text-[12.5px] text-muted-foreground">
              {t.fees.plan(chosen.name, chosen.academicYear)}
              <Badge tone={toneOf(chosen.status)}>{statusWord(t, chosen.status)}</Badge>
            </p>
          </div>
        </header>

        <Grid
          structure={chosen}
          heads={heads}
          source={source}
          t={t}
          onChanged={(next) => {
            setChosen(next);
            load();
          }}
        />
      </div>
    );
  }

  // ----------------------------------------------------------- the list

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.fees.title}</h1>
          <p className="m-0 mt-1 max-w-prose text-[12.5px] text-muted-foreground">{t.fees.lead}</p>
        </div>
        {canWrite ? (
          <Button onClick={() => setAsking(addFor(tab))}>
            <Plus />
            {addLabel(t, tab)}
          </Button>
        ) : null}
      </header>

      {offline && loadedAt ? <OfflineBanner since={loadedAt} /> : null}

      <FeeStats
        t={t}
        structures={structures ?? []}
        classCount={classes.filter((c) => c.academicYear === academicYear).length}
        schemes={schemes}
        academicYear={academicYear}
      />

      <Tabs value={tab} onValueChange={(next) => (isFeesTab(next) ? setTab(next) : undefined)}>
        <TabsList aria-label={t.fees.title}>
          <TabsTrigger value="classes" count={ofYear?.length}>
            {t.fees.tabClasses}
          </TabsTrigger>
          <TabsTrigger value="heads" count={heads.length}>
            {t.fees.tabHeads}
          </TabsTrigger>
          <TabsTrigger value="schemes" count={schemes.length}>
            {t.fees.tabSchemes}
          </TabsTrigger>
        </TabsList>

        {refused ? (
          <p className="m-0 text-[12.5px] text-destructive" role="alert">
            {refused}
          </p>
        ) : null}

        <TabsContent value="classes" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--cos-color-text-faint)]" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t.fees.searchPlaceholder}
                aria-label={t.fees.searchLabel}
                className="pl-9"
              />
            </div>
            <Select
              label={t.fees.statusFilter}
              value={status}
              onChange={setStatus}
              placeholder={t.fees.anyStatus}
              clearable
              className="w-44"
              options={(['draft', 'active', 'archived'] as const).map((s) => ({
                value: s,
                label: statusWord(t, s),
              }))}
            />
            {canApprove && drafts.length > 0 ? (
              <Button
                variant="secondary"
                disabled={offline}
                data-part="activate-drafts"
                onClick={() => {
                  setRefused(null);
                  setActivated(null);
                  setAsking({ kind: 'activate' });
                }}
              >
                <CheckCheck />
                {t.fees.bulkOpen(drafts.length)}
              </Button>
            ) : null}
          </div>

          {activated ? (
            <div className="rounded-lg border border-border bg-card px-4 py-3 text-[12.5px]" role="status" data-part="activated">
              <p className="m-0 font-semibold">{t.fees.bulkDone(activated.activated.length)}</p>
              {activated.skipped.length > 0 ? (
                <>
                  <p className="m-0 mt-1 text-muted-foreground">{t.fees.bulkSkipped(activated.skipped.length)}</p>
                  <ul className="m-0 mt-1 list-disc pl-5 text-muted-foreground">
                    {activated.skipped.map((s) => (
                      <li key={s.id}>{`${s.name ?? s.id}: ${s.reason}`}</li>
                    ))}
                  </ul>
                </>
              ) : null}
            </div>
          ) : null}

          <Screen
            status={plansStatus({
              t,
              structures: ofYear,
              failure,
              roles: [...user.roles],
              onRetry: load,
              filtered: matching.length === 0 && (ofYear?.length ?? 0) > 0,
              // The empty states' buttons do what they say (S4-WEB-135): they
              // had a label and nothing to run.
              ...(canWrite ? { onCreate: () => setAsking({ kind: 'structure' }) } : {}),
              onClearFilters: () => {
                setQ('');
                setStatus('');
                setPage(1);
              },
            })}
            skeleton={
              <SkeletonTable
                columns={[t.fees.colClass, t.fees.colTotalFee, t.fees.colHeads, t.fees.colStatus]}
                rows={6}
              />
            }
          >
            <TableWrapper>
              <Table>
                <TableHeader>
                  <StructureColumns t={t} />
                </TableHeader>
                <TableBody>
                  {shown.map((structure, index) => (
                    <StructureRow
                      key={structure.id}
                      index={(pageSize <= 0 ? 0 : (page - 1) * pageSize) + index + 1}
                      structure={structure}
                      t={t}
                      canWrite={canWrite}
                      onOpen={() => open(structure.id)}
                      onDuplicate={() => setAsking({ kind: 'duplicate', structure })}
                      onDelete={() =>
                        setDoomed({
                          kind: 'structure',
                          id: structure.id,
                          name: structure.className ?? structure.name,
                        })
                      }
                    />
                  ))}
                </TableBody>
              </Table>
            </TableWrapper>

            <Pagination
              pager={{
                kind: 'pages',
                page,
                pageSize,
                total: matching.length,
                onPage: setPage,
                onPageSize: setPageSize,
                sizes: [10, 25, 50, 0],
              }}
              shown={shown.length}
            />
          </Screen>
        </TabsContent>

        <TabsContent value="heads" className="flex flex-col gap-4">
          <p className="m-0 max-w-prose text-[12.5px] text-muted-foreground">{t.fees.headsLead}</p>
          {heads.length === 0 ? (
            <EmptyPanel
              what={t.fees.noHeads}
              action={t.fees.noHeadsAction}
              {...(canWrite ? { onAction: () => setAsking({ kind: 'head' }) } : {})}
            />
          ) : (
            <TableWrapper>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.fees.headName}</TableHead>
                    <TableHead>{t.fees.colKey}</TableHead>
                    <TableHead>{t.fees.colWaivable}</TableHead>
                    <TableHead>{t.fees.colInUse}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {heads.map((head) => (
                    <HeadRow key={head.id} head={head} t={t} />
                  ))}
                </TableBody>
              </Table>
            </TableWrapper>
          )}
        </TabsContent>

        <TabsContent value="schemes" className="flex flex-col gap-4">
          <p className="m-0 max-w-prose text-[12.5px] text-muted-foreground">
            {t.fees.schemesLead}
          </p>
          {schemes.length === 0 ? (
            <EmptyPanel
              what={t.fees.noSchemes}
              action={t.fees.noSchemesAction}
              {...(canWrite ? { onAction: () => setAsking({ kind: 'scheme' }) } : {})}
            />
          ) : (
            <TableWrapper>
              <Table>
                <TableHeader>
                  <TableRow>
                    {[
                      t.fees.colScheme,
                      t.fees.colKind,
                      t.fees.colTakesOff,
                      t.fees.colAppliesTo,
                      t.fees.colGranted,
                      t.fees.colStatus,
                      '',
                    ].map((label, i) => (
                      <TableHead key={i}>{label}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {schemes.map((scheme) => (
                    <SchemeRow
                      key={scheme.id}
                      scheme={scheme}
                      t={t}
                      canWrite={canWrite}
                      onEdit={() => setAsking({ kind: 'scheme', scheme })}
                      onDelete={() =>
                        setDoomed({
                          kind: 'scheme',
                          id: scheme.id,
                          name: scheme.name,
                          granted: scheme.granted,
                        })
                      }
                    />
                  ))}
                </TableBody>
              </Table>
            </TableWrapper>
          )}
        </TabsContent>
      </Tabs>

      {/* ------------------------------------------------------ dialogs */}

      {asking?.kind === 'structure' ? (
        <AddStructureDialog
          classes={classes}
          academicYear={academicYear}
          busy={busy}
          error={refused}
          onClose={() => {
            setAsking(null);
            setRefused(null);
          }}
          onSave={(body: NewStructure) => {
            void after(
              async () => open((await source.create(body)).id),
              (e) => (e.status === 409 ? t.fees.nameTaken : t.fees.saveFailed),
            );
          }}
        />
      ) : null}

      {asking?.kind === 'duplicate' ? (
        <DuplicateDialog
          structure={asking.structure}
          classes={classes}
          busy={busy}
          error={refused}
          onClose={() => {
            setAsking(null);
            setRefused(null);
          }}
          onSave={(body) => {
            void after(
              async () => open((await source.duplicate((asking as { structure: FeeStructure }).structure.id, body)).id),
              (e) => (e.status === 409 ? t.fees.nameTaken : t.fees.saveFailed),
            );
          }}
        />
      ) : null}

      {asking?.kind === 'activate' ? (
        <ActivateDraftsDialog
          drafts={drafts}
          busy={busy}
          error={refused}
          onClose={() => {
            setAsking(null);
            setRefused(null);
          }}
          onSave={(ids) => {
            void after(
              async () => setActivated(await source.activateMany(ids)),
              // 422 is "none of these could go", and the server names each one
              // and why; anything else is a plain failure.
              (e) => (e.status === 422 ? t.fees.bulkNoneWent : e.status === 403 ? t.fees.bulkNotAllowed : t.fees.saveFailed),
            );
          }}
        />
      ) : null}

      {asking?.kind === 'head' ? (
        <AddHeadDialog
          busy={busy}
          error={refused}
          onClose={() => {
            setAsking(null);
            setRefused(null);
          }}
          onSave={(head) => {
            void after(
              async () => setHeads(await source.addHead(head)),
              (e) => (e.status === 409 ? t.fees.keyTaken : t.fees.saveFailed),
            );
          }}
        />
      ) : null}

      {asking?.kind === 'scheme' ? (
        <SchemeDialog
          {...(asking.scheme ? { scheme: asking.scheme } : {})}
          heads={heads}
          busy={busy}
          error={refused}
          onClose={() => {
            setAsking(null);
            setRefused(null);
          }}
          onSave={(body: NewScheme) => {
            const existing = (asking as { scheme?: ConcessionScheme }).scheme;
            void after(
              async () =>
                setSchemes(
                  existing
                    ? await source.updateScheme(existing.id, body)
                    : await source.addScheme(body),
                ),
              // 409 here is the percent-or-amount rule, and the server says it
              // in a sentence a person can act on. Repeating it in our own
              // words would be a second, worse version of the same rule.
              () => t.fees.saveFailed,
            );
          }}
        />
      ) : null}

      <ConfirmDelete
        open={doomed !== null}
        title={doomed?.kind === 'scheme' ? t.fees.deleteSchemeTitle : t.fees.deleteTitle}
        body={
          doomed === null
            ? ''
            : doomed.kind === 'scheme'
              ? t.fees.deleteSchemeBody(doomed.name)
              : t.fees.deleteBody(doomed.name)
        }
        confirmWord={doomed?.name ?? ''}
        confirmLabel={t.fees.deleteConfirm}
        typePrompt={t.fees.typeToConfirm(doomed?.name ?? '')}
        cancelLabel={t.fees.cancel}
        busy={busy}
        error={refused}
        onClose={() => {
          setDoomed(null);
          setRefused(null);
        }}
        onConfirm={() => {
          if (!doomed) return;
          if (doomed.kind === 'scheme') {
            void after(
              async () => setSchemes(await source.removeScheme(doomed.id)),
              (e) => (e.status === 409 ? t.fees.retireInstead : t.fees.saveFailed),
            );
            return;
          }
          void after(
            () => source.remove(doomed.id),
            (e) => (e.status === 409 ? t.fees.onlyDraftsGo : t.fees.saveFailed),
          );
        }}
      />
    </div>
  );
}

/** The one Add button changes with the tab, because each tab adds a different thing. */
const addFor = (tab: FeesTab): Asking =>
  tab === 'heads' ? { kind: 'head' } : tab === 'schemes' ? { kind: 'scheme' } : { kind: 'structure' };

const addLabel = (t: Strings, tab: FeesTab): string =>
  tab === 'heads' ? t.fees.addHead : tab === 'schemes' ? t.fees.addScheme : t.fees.addStructure;

// ----------------------------------------------------------------- grid

/**
 * Heads down, instalments across.
 *
 * The amounts are held here as a map keyed by head and instalment rather than
 * as the API's flat list, because that is what a grid is: a cell is addressed
 * by its row and its column, and reconstructing that from an array on every
 * keystroke is how a table gets slow and loses a cursor.
 *
 * Saving sends the whole grid. The API replaces the lines rather than merging
 * them, so removing a row is expressible - which it would not be if each cell
 * were its own request.
 */
export function Grid({
  structure,
  heads,
  source,
  t,
  onChanged,
}: {
  structure: FeeStructureDetail;
  heads: FeeHead[];
  source: FeesSource;
  t: Strings;
  onChanged: (next: FeeStructureDetail) => void;
}) {
  const [cells, setCells] = useState<Record<string, number>>(() => cellsOf(structure));
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  // A different structure means a different grid, not an edited one.
  useEffect(() => {
    setCells(cellsOf(structure));
    setRefused(null);
  }, [structure]);

  const instalments = useMemo(
    () => Array.from({ length: structure.instalments }, (_, i) => i + 1),
    [structure.instalments],
  );

  /*
   * Every head the school has, not only the ones already priced.
   *
   * A grid that showed only what is on the structure would make adding a head
   * a separate act with its own button - and the thing somebody is doing is
   * filling in a table.
   */
  const rows = useMemo(() => {
    const used = new Set(structure.lines.map((l) => l.feeHeadId));
    return [...heads].sort((a, b) => {
      const byUse = Number(used.has(b.id)) - Number(used.has(a.id));
      return byUse !== 0 ? byUse : a.ordinal - b.ordinal;
    });
  }, [heads, structure.lines]);

  const total = Object.values(cells).reduce((sum, n) => sum + n, 0);

  const save = async () => {
    setSaving(true);
    setRefused(null);
    try {
      const lines: GridLine[] = Object.entries(cells)
        .filter(([, amountPaise]) => amountPaise > 0)
        .map(([key, amountPaise]) => {
          const [feeHeadId, instalment] = key.split('#');
          return { feeHeadId: feeHeadId ?? '', instalmentNo: Number(instalment), amountPaise };
        });

      if (lines.length === 0) {
        // The API requires at least one line. Saying so here rather than
        // sending an empty grid and reading a 400 back.
        setRefused(t.fees.nothingToSave);
        return;
      }

      onChanged(await source.setLines(structure.id, lines));
    } catch (error) {
      setRefused(
        error instanceof FeesError && error.status === 409
          ? t.fees.closedForEditing
          : t.fees.saveFailed,
      );
    } finally {
      setSaving(false);
    }
  };

  const decide = async (next: StructureStatus) => {
    setRefused(null);
    try {
      onChanged(await source.decide(structure.id, next));
    } catch (error) {
      setRefused(
        error instanceof FeesError && error.status === 422
          ? t.fees.nothingToBill
          : t.fees.saveFailed,
      );
    }
  };

  return (
    <div className="mt-[var(--cos-space-base)] flex flex-col gap-[var(--cos-space-base)]">
      <div className="flex flex-wrap items-center justify-between gap-[var(--cos-space-base)]">
        <p className="m-0 text-meta text-[var(--cos-color-text-faint)]">
          {t.fees.gridMeta(structure.instalments, structure.academicYear)}
        </p>
        <div className="flex flex-wrap gap-[var(--cos-space-tight)]">
          {structure.editable ? (
            <Button variant="secondary" onClick={() => void save()} disabled={saving}>
              {saving ? t.fees.saving : t.fees.save}
            </Button>
          ) : null}
          {structure.status === 'draft' ? (
            <Button onClick={() => void decide('active')}>{t.fees.activate}</Button>
          ) : null}
          {structure.status === 'active' ? (
            <>
              <Button variant="secondary" onClick={() => void decide('draft')}>
                {t.fees.reopen}
              </Button>
              <Button variant="secondary" onClick={() => void decide('archived')}>
                {t.fees.archive}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {refused ? (
        <p
          className="m-0 rounded-inner bg-[var(--cos-state-error-bg)] p-[var(--cos-space-base)] text-body text-[var(--cos-state-error-ink)]"
          role="status"
        >
          {refused}
        </p>
      ) : null}

      {/*
        Neutral, not green. The first version borrowed the empty state's pale
        green and read as good news. "These amounts are closed" is neither good
        nor bad - it is the reason a button is missing, and colouring it as a
        success makes somebody look twice for what succeeded.
      */}
      {!structure.editable ? (
        <p className="m-0 rounded-inner border border-border bg-muted p-[var(--cos-space-base)] text-meta text-muted-foreground">
          {t.fees.frozen(statusWord(t, structure.status))}
        </p>
      ) : null}

      {/* The grid is the one thing here that can outgrow its column - twelve
          instalments is allowed - so TableWrapper scrolls it inside its own box
          rather than pushing the page sideways. */}
      <TableWrapper>
        <Table>
          {/* For a screen reader, not for the page: "what is this a table of"
              is the first question somebody navigating by table gets asked,
              but the heading above already says it to anybody who can see. */}
          <caption className="sr-only">{t.fees.gridCaption(structure.name)}</caption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{t.fees.colHead}</TableHead>
              {instalments.map((n) => (
                <TableHead key={n} scope="col" className={cn(NUM, 'whitespace-nowrap')}>
                  {t.fees.instalment(n)}
                </TableHead>
              ))}
              <TableHead scope="col" className={cn(NUM, 'whitespace-nowrap')}>
                {t.fees.colYear}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((head) => {
              const rowTotal = instalments.reduce(
                (sum, n) => sum + (cells[`${head.id}#${n}`] ?? 0),
                0,
              );
              return (
                <TableRow key={head.id}>
                  {/*
                    Not `flex`, which was the first thing written here and was
                    wrong in a way only a screenshot showed: a `th` given a flex
                    display stops being a table cell, so the row's borders
                    stopped at the first column. The tag is inline instead, and
                    `w-[1%]` lets the column take the width its longest name
                    needs and no more.
                  */}
                  <th scope="row" className="w-[1%] whitespace-nowrap px-4 py-2.5 text-left align-middle font-medium">
                    {head.name}
                    {head.concessionable ? null : (
                      <span className="ml-[var(--cos-space-tight)] text-meta font-normal text-[var(--cos-color-text-faint)]">
                        {t.fees.notWaivable}
                      </span>
                    )}
                  </th>
                  {instalments.map((n) => (
                    <TableCell key={n} className={NUM}>
                      <AmountCell
                        label={t.fees.cellLabel(head.name, n)}
                        paise={cells[`${head.id}#${n}`] ?? 0}
                        readOnly={!structure.editable}
                        onChange={(paise) =>
                          setCells((was) => ({ ...was, [`${head.id}#${n}`]: paise }))
                        }
                      />
                    </TableCell>
                  ))}
                  <TableCell className={cn(NUM, 'font-medium')}>{rupees(rowTotal)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <tfoot>
            <TableRow className="border-b-0 border-t border-border-strong hover:bg-transparent">
              <th scope="row" className="px-4 py-2.5 text-left align-middle font-medium">
                {t.fees.colTotal}
              </th>
              {instalments.map((n) => {
                const column = rows.reduce((sum, h) => sum + (cells[`${h.id}#${n}`] ?? 0), 0);
                return (
                  <TableCell key={n} className={NUM}>
                    {rupees(column)}
                  </TableCell>
                );
              })}
              <TableCell className={cn(NUM, 'font-medium')}>{rupees(total)}</TableCell>
            </TableRow>
          </tfoot>
        </Table>
      </TableWrapper>
    </div>
  );
}

/*
 * Amounts line up as a column of digits, which is the only way a person adds
 * them up by eye and catches the one that is wrong.
 */
const NUM = 'text-right tabular-nums';

/**
 * One amount, in rupees, stored in paise.
 *
 * A text input rather than `type="number"`: a number input on a phone shows a
 * keypad and then lets a spinner add 0.01 to somebody's fee. What is typed is
 * rupees because that is what a person says; what is kept is paise because a
 * rupee float is a rounding argument with somebody's money.
 */
function AmountCell({
  label,
  paise,
  readOnly,
  onChange,
}: {
  label: string;
  paise: number;
  readOnly: boolean;
  onChange: (paise: number) => void;
}) {
  if (readOnly) {
    return <span className="text-muted-foreground">{paise > 0 ? rupees(paise) : '—'}</span>;
  }

  return (
    <Input
      className="w-28 bg-muted text-right tabular-nums shadow-none"
      type="text"
      inputMode="numeric"
      aria-label={label}
      value={paise > 0 ? String(Math.round(paise / 100)) : ''}
      placeholder="0"
      onChange={(event) => {
        const digits = event.target.value.replace(/[^\d]/g, '');
        onChange(digits ? Number(digits) * 100 : 0);
      }}
    />
  );
}

export { statusWord, toneOf };

/** `=== false` rather than `!navigator.onLine`: a renderer with no browser is not offline. */
export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

const cellsOf = (structure: FeeStructureDetail): Record<string, number> =>
  Object.fromEntries(
    structure.lines.map((line) => [`${line.feeHeadId}#${line.instalmentNo}`, line.amountPaise]),
  );

/** All five states, from what the load actually produced. */
export function plansStatus({
  t,
  structures,
  failure,
  roles,
  onRetry,
  filtered = false,
  onCreate,
  onClearFilters,
}: {
  t: Strings;
  structures: FeeStructure[] | null;
  failure: FeesError | null;
  roles: string[];
  onRetry: () => void;
  /** The school has structures; this search and filter match none of them. */
  filtered?: boolean;
  /** Opens the add-a-structure dialog. Absent where the person cannot write. */
  onCreate?: (() => void) | undefined;
  /** Clears the search and the status filter. */
  onClearFilters?: (() => void) | undefined;
}): ScreenStatus {
  if (failure?.status === 403) {
    return {
      kind: 'noPermission',
      module: 'fee structure',
      roles,
      onRefused: () => {
        // The API recorded the refusal when the call was made.
      },
    };
  }
  if (failure) {
    return {
      kind: 'error',
      what: t.fees.failedPlans,
      // Nothing was written: this is a read that did not answer.
      wrote: 'nothing',
      traceId: `fees-${failure.status}`,
      onRetry,
    };
  }
  if (structures === null) return { kind: 'loading' };
  if (structures.length === 0) {
    return { kind: 'empty', what: t.fees.noPlans, action: t.fees.noPlansAction, onAction: onCreate };
  }
  /*
   * An empty search is not an empty school.
   *
   * The same blank table with "No fee structures yet" under a search box that
   * has words in it reads as data loss. Saying which of the two happened is
   * the difference between clearing the filter and ringing somebody.
   */
  if (filtered) {
    return { kind: 'empty', what: t.fees.nothingFound, action: t.fees.nothingFoundAction, onAction: onClearFilters };
  }
  return { kind: 'ready' };
}
