import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Pill, Screen, Select, Skeleton } from '../components/index.js';
import type { PillTone, ScreenStatus } from '../components/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { rupees } from '../money.js';
import { FeesError } from './fees.source.js';
import type {
  FeeHead,
  FeeStructure,
  FeeStructureDetail,
  FeesSource,
  GridLine,
  StructureStatus,
} from './fees.source.js';

/**
 * What the school decided to charge.
 *
 * Not the finance screen, which is what has been billed and paid. Two
 * questions, two permission modules, two people: an accounts clerk
 * chases what is owed all day, and deciding that Class 6 pays ₹48,000
 * in three instalments is something a head does once a year.
 *
 * The middle of this screen is a grid, because that is what a fee
 * structure is on paper: heads down, instalments across, and the year's
 * total in the corner. Anything else - a list of amounts, a form per
 * line - makes a person hold the shape in their head while they check
 * it, which is exactly the job the paper version was doing.
 *
 * Two rules the screen has to carry rather than hide. Only a draft can
 * be priced, so the grid is read-only the moment a structure is active.
 * And activating is an approval rather than a write: it makes the
 * amounts binding on every family in a class, so the button is absent
 * for somebody who may only type.
 */
export interface FeeStructureScreenProps {
  source: FeesSource;
}

export function FeeStructureScreen({ source }: FeeStructureScreenProps) {
  const t = useStrings();
  const { user } = useTenant();

  const [structures, setStructures] = useState<FeeStructure[] | null>(null);
  const [heads, setHeads] = useState<FeeHead[]>([]);
  const [chosen, setChosen] = useState<FeeStructureDetail | null>(null);
  const [status, setStatus] = useState<StructureStatus | 'all'>('all');
  const [failure, setFailure] = useState<FeesError | null>(null);

  const load = useCallback(() => {
    setFailure(null);
    source
      .structures(status === 'all' ? {} : { status })
      .then(setStructures)
      .catch((error: unknown) => {
        setStructures(null);
        setFailure(error instanceof FeesError ? error : new FeesError(0));
      });
  }, [source, status]);

  useEffect(load, [load]);

  useEffect(() => {
    // The head list failing is not a screen state of its own: the
    // structures underneath are the screen and they still read.
    source.heads().then(setHeads).catch(() => setHeads([]));
  }, [source]);

  const open = useCallback(
    (id: string) => {
      source
        .structure(id)
        .then(setChosen)
        .catch(() => setChosen(null));
    },
    [source],
  );

  return (
    <div className="fees">
      <header className="fees-head">
        <h1 className="ais-type-page-title">{t.fees.title}</h1>
        <p className="fees-lead ais-type-body">{t.fees.lead}</p>
      </header>

      <div className="fees-body">
        <section className="fees-plans" aria-labelledby="fees-plans-title">
          <div className="fees-panel-head">
            <h2 id="fees-plans-title" className="ais-type-section-label">
              {t.fees.plansTitle}
            </h2>
            <Select
              label={t.fees.statusFilter}
              value={status}
              onChange={(next) => setStatus(next as StructureStatus | 'all')}
              options={[
                { value: 'all', label: t.fees.anyStatus },
                { value: 'draft', label: statusWord(t, 'draft') },
                { value: 'active', label: statusWord(t, 'active') },
                { value: 'archived', label: statusWord(t, 'archived') },
              ]}
            />
          </div>

          <Screen
            status={plansStatus({ t, structures, failure, roles: [...user.roles], onRetry: load })}
            skeleton={
              <ul className="fees-list">
                {Array.from({ length: 4 }, (_, i) => (
                  <li key={i} className="fees-item">
                    <Skeleton width="54%" />
                    <Skeleton width="30%" />
                  </li>
                ))}
              </ul>
            }
          >
            <ul className="fees-list">
              {(structures ?? []).map((structure) => (
                <li key={structure.id}>
                  <button
                    type="button"
                    className={
                      chosen?.id === structure.id ? 'fees-item fees-item--on' : 'fees-item'
                    }
                    onClick={() => open(structure.id)}
                    aria-current={chosen?.id === structure.id}
                  >
                    <span className="fees-item-name">
                      {structure.className ?? t.fees.campusDefault}
                      <span className="fees-item-sub ais-type-meta">
                        {t.fees.plan(structure.name, structure.academicYear)}
                      </span>
                    </span>
                    <span className="fees-item-right">
                      <span className="fees-item-total ais-type-body">{structure.total}</span>
                      <Pill tone={toneOf(structure.status)}>
                        {statusWord(t, structure.status)}
                      </Pill>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Screen>
        </section>

        <section className="fees-detail" aria-labelledby="fees-detail-title">
          <h2 id="fees-detail-title" className="ais-type-section-label">
            {chosen ? t.fees.gridTitle(chosen.name) : t.fees.nothingChosen}
          </h2>

          {chosen ? (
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
          ) : (
            <p className="fees-hint ais-type-body">{t.fees.chooseOne}</p>
          )}
        </section>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- grid

/**
 * Heads down, instalments across.
 *
 * The amounts are held here as a map keyed by head and instalment
 * rather than as the API's flat list, because that is what a grid is:
 * a cell is addressed by its row and its column, and reconstructing
 * that from an array on every keystroke is how a table gets slow and
 * loses a cursor.
 *
 * Saving sends the whole grid. The API replaces the lines rather than
 * merging them, so removing a row is expressible - which it would not
 * be if each cell were its own request.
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
   * A grid that showed only what is on the structure would make adding
   * a head a separate act with its own button - and the thing somebody
   * is doing is filling in a table.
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
        // The API requires at least one line. Saying so here rather
        // than sending an empty grid and reading a 400 back.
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
            <Button onClick={() => void save()} disabled={saving}>
              {saving ? t.fees.saving : t.fees.save}
            </Button>
          ) : null}
          {structure.status === 'draft' ? (
            <Button variant="primary" onClick={() => void decide('active')}>
              {t.fees.activate}
            </Button>
          ) : null}
          {structure.status === 'active' ? (
            <>
              <Button onClick={() => void decide('draft')}>{t.fees.reopen}</Button>
              <Button onClick={() => void decide('archived')}>{t.fees.archive}</Button>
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
 * A text input rather than `type="number"`: a number input on a phone
 * shows a keypad and then lets a spinner add 0.01 to somebody's fee.
 * What is typed is rupees because that is what a person says; what is
 * kept is paise because a rupee float is a rounding argument with
 * somebody's money.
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

/**
 * A status in words, falling back to the API's own value.
 *
 * The API could add a fourth status before this console learns it, and
 * showing "paused" untranslated is honest; showing nothing at all
 * would make the pill look like a bug.
 */
export const statusWord = (t: Strings, status: string): string => t.fees.statusOf[status] ?? status;

const cellsOf = (structure: FeeStructureDetail): Record<string, number> =>
  Object.fromEntries(
    structure.lines.map((line) => [`${line.feeHeadId}#${line.instalmentNo}`, line.amountPaise]),
  );

/*
 * The three statuses in the vocabulary the pill already has.
 *
 * `paid` for active is not a pun: the tones are a settled set the
 * design system uses everywhere, and active means "this is the one in
 * force" exactly as paid means "this is done".
 */
export const toneOf = (status: string): PillTone =>
  status === 'active' ? 'paid' : status === 'draft' ? 'pending' : 'skipped';

/** All five states, from what the load actually produced. */
export function plansStatus({
  t,
  structures,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  structures: FeeStructure[] | null;
  failure: FeesError | null;
  roles: string[];
  onRetry: () => void;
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
  return { kind: 'ready' };
}
