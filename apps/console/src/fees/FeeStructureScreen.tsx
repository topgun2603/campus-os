import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Search } from 'lucide-react';
import { EmptyState, Pagination, Screen, SkeletonTable } from '../components/index.js';
import type { ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  ConfirmDelete,
  Input,
  Select,
  Table,
  TableBody,
  TableHeader,
  TableWrapper,
} from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useStrings } from '../i18n/context.js';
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
} from './fees.source.js';
import {
  FeeStats,
  FeesTabs,
  HeadRow,
  SchemeRow,
  StructureColumns,
  StructureRow,
  statusWord,
  toneOf,
} from './FeesParts.js';
import type { FeesTab } from './FeesParts.js';
import {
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

  const [tab, setTab] = useState<FeesTab>('classes');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE);

  const [asking, setAsking] = useState<Asking>(null);
  const [doomed, setDoomed] = useState<Doomed | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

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

  const load = useCallback(() => {
    setFailure(null);
    source
      .structures({})
      .then(setStructures)
      .catch((error: unknown) => {
        setStructures(null);
        setFailure(error instanceof FeesError ? error : new FeesError(0));
      });
  }, [source]);

  useEffect(load, [load]);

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

  /** The newest year the school has, which is the one being priced. */
  const academicYear =
    classes[0]?.academicYear ?? structures?.[0]?.academicYear ?? '';

  const matching = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (structures ?? []).filter((s) => {
      if (status && s.status !== status) return false;
      if (!needle) return true;
      return [s.className ?? t.fees.campusDefault, s.name, s.academicYear]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [structures, q, status, t]);

  // Page four of a list that now has two pages is an empty screen that looks
  // like a failure, so any change to what is being listed returns to the top.
  useEffect(() => setPage(1), [q, status, pageSize]);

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
            <h1 className="ais-type-page-title">{chosen.className ?? t.fees.campusDefault}</h1>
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
          <h1 className="ais-type-page-title">{t.fees.title}</h1>
          <p className="m-0 mt-1 max-w-prose text-[12.5px] text-muted-foreground">{t.fees.lead}</p>
        </div>
        {canWrite ? (
          <Button onClick={() => setAsking(addFor(tab))}>
            <Plus />
            {addLabel(t, tab)}
          </Button>
        ) : null}
      </header>

      <FeeStats
        t={t}
        structures={structures ?? []}
        classCount={classes.filter((c) => c.academicYear === academicYear).length}
        schemes={schemes}
        academicYear={academicYear}
      />

      <FeesTabs
        tab={tab}
        onTab={setTab}
        label={t.fees.title}
        tabs={[
          { key: 'classes', label: t.fees.tabClasses, count: structures?.length },
          { key: 'heads', label: t.fees.tabHeads, count: heads.length },
          { key: 'schemes', label: t.fees.tabSchemes, count: schemes.length },
        ]}
      />

      {refused ? (
        <p className="m-0 text-[12.5px] text-destructive" role="alert">
          {refused}
        </p>
      ) : null}

      {tab === 'classes' ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ais-color-text-faint)]" />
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
          </div>

          <Screen
            status={plansStatus({
              t,
              structures,
              failure,
              roles: [...user.roles],
              onRetry: load,
              filtered: matching.length === 0 && (structures?.length ?? 0) > 0,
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
        </>
      ) : null}

      {tab === 'heads' ? (
        <>
          <p className="m-0 max-w-prose text-[12.5px] text-muted-foreground">{t.fees.headsLead}</p>
          {heads.length === 0 ? (
            <EmptyState
              what={t.fees.noHeads}
              action={t.fees.noHeadsAction}
              {...(canWrite ? { onAction: () => setAsking({ kind: 'head' }) } : {})}
            />
          ) : (
            <TableWrapper>
              <Table>
                <TableHeader>
                  <tr>
                    <th className="h-10 bg-muted px-4 text-left align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
                      {t.fees.headName}
                    </th>
                    <th className="h-10 bg-muted px-4 text-left align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
                      {t.fees.colKey}
                    </th>
                    <th className="h-10 bg-muted px-4 text-left align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
                      {t.fees.colWaivable}
                    </th>
                    <th className="h-10 bg-muted px-4 text-left align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
                      {t.fees.colInUse}
                    </th>
                  </tr>
                </TableHeader>
                <TableBody>
                  {heads.map((head) => (
                    <HeadRow key={head.id} head={head} t={t} />
                  ))}
                </TableBody>
              </Table>
            </TableWrapper>
          )}
        </>
      ) : null}

      {tab === 'schemes' ? (
        <>
          <p className="m-0 max-w-prose text-[12.5px] text-muted-foreground">
            {t.fees.schemesLead}
          </p>
          {schemes.length === 0 ? (
            <EmptyState
              what={t.fees.noSchemes}
              action={t.fees.noSchemesAction}
              {...(canWrite ? { onAction: () => setAsking({ kind: 'scheme' }) } : {})}
            />
          ) : (
            <TableWrapper>
              <Table>
                <TableHeader>
                  <tr>
                    {[
                      t.fees.colScheme,
                      t.fees.colKind,
                      t.fees.colTakesOff,
                      t.fees.colAppliesTo,
                      t.fees.colGranted,
                      t.fees.colStatus,
                      '',
                    ].map((label, i) => (
                      <th
                        key={i}
                        className="h-10 bg-muted px-4 text-left align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]"
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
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
        </>
      ) : null}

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
    <div className="fees-grid-wrap">
      <div className="fees-grid-bar">
        <p className="ais-type-meta fees-grid-meta">
          {t.fees.gridMeta(structure.instalments, structure.academicYear)}
        </p>
        <div className="fees-grid-actions">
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
        <p className="fees-refused ais-type-body" role="status">
          {refused}
        </p>
      ) : null}

      {!structure.editable ? (
        <p className="fees-frozen ais-type-meta">
          {t.fees.frozen(statusWord(t, structure.status))}
        </p>
      ) : null}

      <div className="fees-grid-scroll">
        <table className="fees-grid">
          <caption className="fees-grid-caption ais-type-meta">
            {t.fees.gridCaption(structure.name)}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t.fees.colHead}</th>
              {instalments.map((n) => (
                <th key={n} scope="col" className="fees-num">
                  {t.fees.instalment(n)}
                </th>
              ))}
              <th scope="col" className="fees-num">
                {t.fees.colYear}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((head) => {
              const rowTotal = instalments.reduce(
                (sum, n) => sum + (cells[`${head.id}#${n}`] ?? 0),
                0,
              );
              return (
                <tr key={head.id}>
                  <th scope="row" className="fees-grid-head">
                    {head.name}
                    {head.concessionable ? null : (
                      <span className="fees-tag ais-type-meta">{t.fees.notWaivable}</span>
                    )}
                  </th>
                  {instalments.map((n) => (
                    <td key={n} className="fees-num">
                      <AmountCell
                        label={t.fees.cellLabel(head.name, n)}
                        paise={cells[`${head.id}#${n}`] ?? 0}
                        readOnly={!structure.editable}
                        onChange={(paise) =>
                          setCells((was) => ({ ...was, [`${head.id}#${n}`]: paise }))
                        }
                      />
                    </td>
                  ))}
                  <td className="fees-num fees-rowtotal">{rupees(rowTotal)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t.fees.colTotal}</th>
              {instalments.map((n) => {
                const column = rows.reduce((sum, h) => sum + (cells[`${h.id}#${n}`] ?? 0), 0);
                return (
                  <td key={n} className="fees-num">
                    {rupees(column)}
                  </td>
                );
              })}
              <td className="fees-num fees-total">{rupees(total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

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
    return <span className="fees-cell-read">{paise > 0 ? rupees(paise) : '—'}</span>;
  }

  return (
    <input
      className="fees-cell"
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
}: {
  t: Strings;
  structures: FeeStructure[] | null;
  failure: FeesError | null;
  roles: string[];
  onRetry: () => void;
  /** The school has structures; this search and filter match none of them. */
  filtered?: boolean;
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
    return { kind: 'empty', what: t.fees.noPlans, action: t.fees.noPlansAction };
  }
  /*
   * An empty search is not an empty school.
   *
   * The same blank table with "No fee structures yet" under a search box that
   * has words in it reads as data loss. Saying which of the two happened is
   * the difference between clearing the filter and ringing somebody.
   */
  if (filtered) {
    return { kind: 'empty', what: t.fees.nothingFound, action: t.fees.nothingFoundAction };
  }
  return { kind: 'ready' };
}
