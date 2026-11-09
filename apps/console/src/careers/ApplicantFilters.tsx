import { useState, type ReactNode } from 'react';
import { ChevronDown, SlidersHorizontal, X } from 'lucide-react';
import { Checkbox, FilterPills, Input, Popover, Select, type SelectOption } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import {
  activeCount,
  BOARDS,
  chipsFor,
  clearedFilter,
  EDUCATION_LEVELS,
  SORTS,
  withoutChip,
  type ApplicantFilter,
  type Sort,
} from './careers.filter.js';
import type { Facet, Facets } from './careers.source.js';

const countOf = (list: readonly Facet[], value: string): number => list.find((f) => f.value === value)?.count ?? 0;

/** A small checkbox row: the box, its words, and optionally how many applicants it would leave. */
function Tick({ checked, onChange, label, count, name }: { checked: boolean; onChange: (v: boolean) => void; label: string; count?: number; name: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded-chip px-2 py-1.5 text-body hover:bg-accent">
      <Checkbox checked={checked} data-filter={name} aria-label={label} onCheckedChange={(v) => onChange(v === true)} />
      <span className="flex-1">{label}</span>
      {count !== undefined ? <span className="text-meta tabular-nums text-muted-foreground">{count}</span> : null}
    </label>
  );
}

/**
 * The filter bar above a posting's pipeline (S4-API-60): search, experience,
 * training held, education, and a "More filters" panel. Every control only
 * edits the filter; the board decides when to ask the API again.
 *
 * Nothing here filters on gender or age, and nothing should: see careers.filter.
 */
export function ApplicantFilters({
  filter,
  onChange,
  facets,
  matching,
  total,
  busy,
}: {
  filter: ApplicantFilter;
  onChange: (next: ApplicantFilter) => void;
  facets: Facets;
  matching: number;
  total: number;
  busy: boolean;
}) {
  const c = useStrings().careers;
  const p = c.pipeline;
  const [trainingOpen, setTrainingOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const set = (patch: Partial<ApplicantFilter>) => onChange({ ...filter, ...patch });
  const chips = chipsFor(c, filter);
  const kinds = c.person.trainingKinds as Record<string, string>;
  const levels = c.person.levels as Record<string, string>;
  // Training worth offering: those some applicant holds, and any already chosen so it can be un-chosen.
  const trainingOptions = [...new Set([...facets.training.map((f) => f.value), ...filter.training])];
  const educationOptions: SelectOption[] = EDUCATION_LEVELS.map((l) => ({
    value: l,
    label: `${p.educationAtLeast(levels[l] ?? l)} (${countOf(facets.education, l)})`,
  }));
  const moreActive = (['employed', 'maxNotice', 'inBand', 'city', 'relocate', 'board', 'subject'] as const).filter((k) => chips.some((x) => x.key === k)).length;
  const panel = 'flex flex-col gap-1';
  const field = (label: string, control: ReactNode) => (
    <div className="flex flex-col gap-1">
      <span className="text-meta font-semibold text-muted-foreground">{label}</span>
      {control}
    </div>
  );

  return (
    <div className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-3" data-part="filters" role="search" aria-label={p.filtersLabel} aria-busy={busy}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[200px] flex-1 flex-col gap-1 sm:max-w-xs">
          <span className="text-meta font-semibold text-muted-foreground">{p.search}</span>
          <Input type="search" value={filter.q} placeholder={p.search} data-filter="q" onChange={(e) => set({ q: e.target.value })} />
        </label>

        <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
          <legend className="p-0 text-meta font-semibold text-muted-foreground">{p.experience}</legend>
          <span className="flex items-center gap-1.5">
            <Input type="number" min={0} max={50} inputMode="numeric" className="w-20" aria-label={`${p.experience}: ${p.minYears}`} placeholder={p.minYears} value={filter.minYears} data-filter="minYears" onChange={(e) => set({ minYears: e.target.value })} />
            <span aria-hidden="true">–</span>
            <Input type="number" min={0} max={50} inputMode="numeric" className="w-20" aria-label={`${p.experience}: ${p.maxYears}`} placeholder={p.maxYears} value={filter.maxYears} data-filter="maxYears" onChange={(e) => set({ maxYears: e.target.value })} />
          </span>
        </fieldset>

        <div className="flex w-52 flex-col gap-1">
          <span className="text-meta font-semibold text-muted-foreground">{p.training}</span>
          <Popover
            open={trainingOpen}
            onOpenChange={setTrainingOpen}
            label={p.training}
            className="w-64"
            trigger={(props) => (
              <button
                {...props}
                type="button"
                data-part="training-filter"
                aria-haspopup="dialog"
                className="flex h-9 w-full items-center justify-between gap-2 rounded-chip border border-input bg-card px-3 text-body shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setTrainingOpen(!trainingOpen)}
              >
                <span className="truncate">{filter.training.length > 0 ? p.trainingCount(filter.training.length) : p.trainingNone}</span>
                <ChevronDown className="size-4 opacity-60" aria-hidden="true" />
              </button>
            )}
          >
            <div className={panel} data-part="training-options">
              {trainingOptions.length === 0 ? (
                <span className="px-2 py-1.5 text-meta text-muted-foreground">{p.trainingNone}</span>
              ) : (
                trainingOptions.map((t) => (
                  <Tick
                    key={t}
                    name={`training-${t}`}
                    label={kinds[t] ?? t}
                    count={countOf(facets.training, t)}
                    checked={filter.training.includes(t)}
                    onChange={(on) => set({ training: on ? [...filter.training, t] : filter.training.filter((x) => x !== t) })}
                  />
                ))
              )}
            </div>
          </Popover>
        </div>

        <div className="w-56">
          {field(
            p.education,
            <Select
              label={p.education}
              placeholder={p.educationAny}
              clearable
              value={filter.education}
              onChange={(v) => set({ education: v })}
              options={educationOptions}
            />,
          )}
        </div>

        <div className="w-44">
          <Popover
            open={moreOpen}
            onOpenChange={setMoreOpen}
            label={p.more}
            className="w-80"
            trigger={(props) => (
              <button
                {...props}
                type="button"
                data-part="more-filters"
                aria-haspopup="dialog"
                className="flex h-9 w-full items-center justify-center gap-2 rounded-chip border border-input bg-card px-3 text-body font-semibold shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setMoreOpen(!moreOpen)}
              >
                <SlidersHorizontal className="size-4" aria-hidden="true" />
                {moreActive > 0 ? p.moreCount(moreActive) : p.more}
              </button>
            )}
          >
            <div className="flex flex-col gap-3 p-1" data-part="more-options">
              {field(
                p.employed,
                <FilterPills
                  label={p.employed}
                  attr="data-employed"
                  value={filter.employed === 'true' ? 'yes' : filter.employed === 'false' ? 'no' : 'any'}
                  onChange={(k) => set({ employed: k === 'yes' ? 'true' : k === 'no' ? 'false' : '' })}
                  options={[
                    { key: 'any', label: p.employedAny },
                    { key: 'yes', label: p.employedYes, count: facets.employed },
                    { key: 'no', label: p.employedNo, count: Math.max(0, total - facets.employed) },
                  ]}
                />,
              )}
              {field(
                p.notice,
                <Input type="number" min={0} max={365} inputMode="numeric" value={filter.maxNotice} data-filter="maxNotice" aria-label={p.notice} onChange={(e) => set({ maxNotice: e.target.value })} />,
              )}
              <Tick name="inBand" label={p.inBand} count={facets.inBand} checked={filter.inBand} onChange={(v) => set({ inBand: v })} />
              {field(p.city, <Input value={filter.city} data-filter="city" aria-label={p.city} onChange={(e) => set({ city: e.target.value })} />)}
              <Tick name="relocate" label={p.relocate} count={facets.relocate} checked={filter.relocate} onChange={(v) => set({ relocate: v })} />
              {field(
                p.board,
                <FilterPills
                  label={p.board}
                  attr="data-board"
                  value={filter.board || 'any'}
                  onChange={(k) => set({ board: k === 'any' ? '' : k })}
                  options={[{ key: 'any', label: p.boardAny }, ...BOARDS.map((b) => ({ key: b, label: b.toUpperCase() }))]}
                />,
              )}
              {field(p.subject, <Input value={filter.subject} data-filter="subject" aria-label={p.subject} onChange={(e) => set({ subject: e.target.value })} />)}
            </div>
          </Popover>
        </div>

        <div className="ml-auto w-48">
          {field(
            p.sort,
            <Select
              label={p.sort}
              value={filter.sort}
              onChange={(v) => set({ sort: (SORTS as readonly string[]).includes(v) ? (v as Sort) : 'fit' })}
              options={SORTS.map((k) => ({ value: k, label: p.sorts[k] }))}
            />,
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2" data-part="filter-summary">
        <span role="status" className="text-meta font-semibold text-foreground" data-part="showing">
          {busy ? p.updating : p.showing(matching, total)}
        </span>
        {chips.length > 0 ? (
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={p.activeLabel} data-part="chips">
            {chips.map((chip) => (
              <li key={chip.id}>
                <button
                  type="button"
                  data-chip={chip.id}
                  aria-label={p.remove(chip.label)}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-meta font-semibold text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onChange(withoutChip(filter, chip))}
                >
                  {chip.label}
                  <X className="size-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {activeCount(filter) > 0 ? (
          <button
            type="button"
            data-action="clear-filters"
            className="text-meta font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onChange(clearedFilter(filter))}
          >
            {p.clearAll}
          </button>
        ) : null}
      </div>
    </div>
  );
}
