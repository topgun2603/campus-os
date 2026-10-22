import { motion } from 'framer-motion';
import { Check, Lock, LockOpen, Repeat, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Skeleton } from '../components/index.js';
import { Badge, Button, Card, SectionLabel } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import type { Strings } from '../i18n/strings.js';
import type { Difficulty, PaperDetail } from './exams.source.js';
import {
  PAPER_FILTERS,
  STEPS,
  chapterMix,
  difficultyMix,
  filterItems,
  swappedCount,
  type PaperFilter,
  type TaggedItem,
} from './studio.js';

/**
 * The studio's pieces, drawn from what they are handed.
 *
 * Nothing here fetches or writes. The screen decides what is true and which
 * controls are offered; these decide how it looks, so a test can render any
 * of them against a fixture and read what a teacher would read.
 */

const EASE = [0.22, 1, 0.36, 1] as const;

// ----------------------------------------------------------- the step rail

/**
 * The five steps across the top, as the prototype draws them: a number, a
 * title and the first sentence of what the step is for.
 *
 * Every step can be clicked, as in the prototype - a wizard that only goes
 * forward hides the blueprint from the HOD who is reading it at step four.
 * The marker travels between steps through Framer, so it is stilled for
 * anybody who asked for less movement.
 */
export function StepRail({
  step,
  t,
  onStep,
}: {
  step: number;
  t: Strings;
  onStep: (n: number) => void;
}) {
  return (
    <ol
      className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-[var(--ais-space-tight)] p-0"
      aria-label={t.exams.stepsLabel}
    >
      {STEPS.map((key, index) => {
        const n = index + 1;
        const active = n === step;
        const done = n < step;
        return (
          <li key={key} className="min-w-0">
            <button
              type="button"
              data-step={key}
              aria-current={active ? 'step' : undefined}
              onClick={() => onStep(n)}
              className={cn(
                'relative flex h-full w-full cursor-pointer flex-col gap-2 rounded-inner border bg-card p-[var(--ais-space-base)] text-left',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                active ? 'border-primary shadow-raised' : 'border-border hover:border-primary',
              )}
            >
              {active ? (
                <motion.span
                  layoutId="exam-step-marker"
                  aria-hidden="true"
                  className="absolute inset-x-3 -bottom-px h-0.5 rounded-pill bg-primary"
                  transition={{ type: 'spring', stiffness: 520, damping: 40, mass: 0.7 }}
                />
              ) : null}
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    'inline-flex h-5 min-w-6 items-center justify-center rounded-chip px-1 text-label font-bold tabular-nums',
                    active
                      ? 'bg-primary text-primary-foreground'
                      : done
                        ? 'bg-[var(--ais-pill-paid-bg)] text-[var(--ais-pill-paid-ink)]'
                        : 'bg-muted text-muted-foreground',
                  )}
                >
                  {done ? <Check aria-hidden="true" className="size-3" /> : `0${n}`}
                </span>
                <span className="text-meta font-bold text-foreground">{t.exams.steps[key].title}</span>
              </span>
              <span className="text-meta leading-snug text-muted-foreground">{t.exams.steps[key].short}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

// --------------------------------------------------------------- the rows

export interface StepRow {
  readonly k: string;
  readonly note: string;
  readonly v: string;
  /** A row that blocks sign-off, tinted so it is found before the button is pressed. */
  readonly warn?: boolean | undefined;
}

/** The prototype's key, note and value rows: what the step knows about this paper. */
export function Rows({ rows }: { rows: readonly StepRow[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-[var(--ais-space-tight)] p-0" data-part="step-rows">
      {rows.map((row) => (
        <li
          key={row.k}
          className="flex items-center gap-3 rounded-inner border border-border p-[var(--ais-space-tight)] px-[var(--ais-space-base)]"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-body font-semibold text-foreground">{row.k}</span>
            {row.note ? <span className="text-meta text-muted-foreground">{row.note}</span> : null}
          </span>
          <Badge tone={row.warn ? 'pending' : 'skipped'} data-row-value={row.k}>
            {row.v}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

// ----------------------------------------------------------- the questions

const DIFFICULTY_TONE: Record<Difficulty, 'paid' | 'pending' | 'highRisk'> = {
  easy: 'paid',
  medium: 'pending',
  hard: 'highRisk',
};

export interface ItemControls {
  /** Questions may change: a draft, and somebody who sets papers. */
  readonly editable: boolean;
  /** Whether the HOD's approve is offered on a bank question in draft. */
  readonly signer: boolean;
  readonly busy: boolean;
  /** Whether the source writes `locked` (the API does, since S3-API-14). */
  readonly lockable: boolean;
  /** Whether the source swaps in place (the API does, since S3-API-14). */
  readonly swappable: boolean;
  readonly onLock: (item: TaggedItem) => void;
  readonly onSwap: (item: TaggedItem) => void;
  readonly onRemove: (item: TaggedItem) => void;
  readonly onApprove: (item: TaggedItem) => void;
}

/**
 * The paper: its questions, filtered by the prototype's four chips, each with
 * lock and swap beside it.
 */
export function PaperItems({
  paper,
  className,
  items,
  filter,
  onFilter,
  controls,
  t,
  unconnected,
  footer,
}: {
  paper: PaperDetail;
  className: string;
  items: readonly TaggedItem[];
  filter: PaperFilter;
  onFilter: (filter: PaperFilter) => void;
  controls: ItemControls;
  t: Strings;
  /** Said once above the list when lock and swap are drawn but not connected. */
  unconnected: string | null;
  footer: ReactNode;
}) {
  const shown = filterItems(items, filter);
  const locked = items.filter((i) => i.item.locked).length;
  const swapped = swappedCount(items);
  return (
    <section
      className="flex flex-col gap-[var(--ais-space-base)] border-t border-border pt-[var(--ais-space-base)]"
      data-part="paper"
      aria-label={t.exams.paperLabel}
    >
      <header className="flex flex-wrap items-center gap-3">
        <span className="flex min-w-0 flex-col">
          <span className="text-row-title font-bold text-foreground">
            {t.exams.paperTitle(className, paper.subjectName, paper.totalMarks)}
          </span>
          <span className="text-meta text-muted-foreground" data-part="paper-summary">
            {t.exams.paperSummary(locked, swapped, shown.length, items.length)}
          </span>
        </span>
        <div
          role="group"
          aria-label={t.exams.filtersLabel}
          className="ml-auto flex items-center gap-1 rounded-pill border border-border bg-background p-1"
        >
          {PAPER_FILTERS.map((key) => {
            const on = key === filter;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                data-filter={key}
                onClick={() => onFilter(key)}
                className={cn(
                  'relative h-7 cursor-pointer rounded-pill border-0 bg-transparent px-3 text-meta font-semibold',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  on ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {on ? (
                  <motion.span
                    layoutId="exam-filter-marker"
                    aria-hidden="true"
                    className="absolute inset-0 rounded-pill bg-primary"
                    transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
                  />
                ) : null}
                <span className="relative">{t.exams.filters[key]}</span>
              </button>
            );
          })}
        </div>
      </header>

      {unconnected ? (
        <p className="m-0 rounded-inner bg-muted px-3 py-2 text-meta text-muted-foreground" data-part="unconnected">
          {unconnected}
        </p>
      ) : null}

      {items.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-items">
          {t.exams.noItems}
        </p>
      ) : shown.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-items">
          {t.exams.noneMatch(t.exams.filters[filter])}
        </p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-[var(--ais-space-tight)] p-0">
          {shown.map((tagged, index) => (
            <motion.li
              key={tagged.item.id}
              layout="position"
              initial={{ y: 4 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease: EASE }}
            >
              <ItemRow tagged={tagged} controls={controls} t={t} />
            </motion.li>
          ))}
        </ol>
      )}

      {footer}
    </section>
  );
}

/** One question: its number, its words, its tags, and what can be done to it. */
export function ItemRow({ tagged, controls, t }: { tagged: TaggedItem; controls: ItemControls; t: Strings }) {
  const { item } = tagged;
  const lockTitle = controls.lockable ? undefined : t.exams.notConnected;
  const swapTitle = controls.swappable ? (item.locked ? t.exams.lockedNoSwap : undefined) : t.exams.notConnected;
  return (
    <article
      data-item={item.id}
      data-locked={item.locked ? 'true' : undefined}
      className={cn(
        'flex items-start gap-3 rounded-inner border p-[var(--ais-space-base)]',
        item.locked ? 'border-[var(--ais-pill-paid-ink)] bg-[var(--ais-pill-paid-bg)]' : 'border-border bg-card',
      )}
    >
      <span className="w-9 flex-none pt-0.5 text-meta font-bold tabular-nums text-muted-foreground">
        Q{item.ordinal}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="whitespace-pre-line text-body font-medium text-foreground">{item.prompt}</span>
        <span className="flex flex-wrap gap-1.5" data-part="tags">
          {tagged.chapter ? <Badge tone="skipped">{tagged.chapter}</Badge> : null}
          <Badge tone="skipped">{t.exams.marks(item.marks)}</Badge>
          {tagged.difficulty ? (
            <Badge tone={DIFFICULTY_TONE[tagged.difficulty]}>{t.exams.difficulty[tagged.difficulty]}</Badge>
          ) : null}
          {tagged.questionType ? <Badge tone="read">{t.exams.types[tagged.questionType]}</Badge> : null}
          {tagged.bloomLevel ? <Badge tone="skipped">{t.exams.bloom(tagged.bloomLevel)}</Badge> : null}
          <Badge tone={tagged.source === 'ai_drafted' ? 'selected' : 'paid'} data-part="source">
            {tagged.source === 'ai_drafted'
              ? t.exams.sourceModel
              : tagged.source === 'bank'
                ? t.exams.sourceBank
                : t.exams.sourceTyped}
          </Badge>
          {tagged.unconfirmed ? (
            <Badge tone="pending" data-part="unconfirmed">
              {t.exams.unconfirmed}
            </Badge>
          ) : null}
          {tagged.awaitingApproval ? (
            <Badge tone="pending" data-part="awaiting-approval">
              {t.exams.awaitingApproval}
            </Badge>
          ) : null}
        </span>
      </span>
      {controls.editable || (controls.signer && tagged.awaitingApproval) ? (
        <span className="flex w-28 flex-none flex-col gap-1.5" data-part="item-actions">
          {controls.editable ? (
            <>
              <Button
                size="sm"
                variant={item.locked ? 'secondary' : 'ghost'}
                aria-pressed={item.locked}
                data-action="lock"
                disabled={!controls.lockable || controls.busy}
                title={lockTitle}
                onClick={() => controls.onLock(tagged)}
              >
                {item.locked ? <Lock aria-hidden="true" /> : <LockOpen aria-hidden="true" />}
                {item.locked ? t.exams.locked : t.exams.lock}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                data-action="swap"
                disabled={!controls.swappable || item.locked || controls.busy}
                title={swapTitle}
                onClick={() => controls.onSwap(tagged)}
              >
                <Repeat aria-hidden="true" />
                {t.exams.swap}
              </Button>
              {item.locked ? null : (
                <Button
                  size="sm"
                  variant="ghost"
                  data-action="remove"
                  disabled={controls.busy}
                  onClick={() => controls.onRemove(tagged)}
                >
                  <Trash2 aria-hidden="true" />
                  {t.exams.remove}
                </Button>
              )}
            </>
          ) : null}
          {controls.signer && tagged.awaitingApproval && tagged.bank?.reviewState === 'draft' ? (
            <Button
              size="sm"
              variant="secondary"
              data-action="approve"
              disabled={controls.busy}
              onClick={() => controls.onApprove(tagged)}
            >
              <ShieldCheck aria-hidden="true" />
              {t.exams.approve}
            </Button>
          ) : null}
        </span>
      ) : null}
    </article>
  );
}

// --------------------------------------------------------- the AI proposal

/**
 * Where a model's draft will arrive, and why nothing arrives yet.
 *
 * The ink surface, because this is the AI's place on the screen and the ink
 * ground is how a reader tells a model's output from a record. The button is
 * drawn and refused: generation is S4-AI-04, and it will propose into
 * ai_proposal rather than write to this paper. Drawing nothing would hide the
 * step the handoff is named after; drawing a working button with no model
 * behind it would be the lie the non-negotiable exists to prevent.
 */
export function DraftProposal({ t }: { t: Strings }) {
  return (
    <Card surface="ink" className="flex flex-col gap-[var(--ais-space-tight)]" data-part="ai-draft">
      <SectionLabel onInk>{t.exams.aiTitle}</SectionLabel>
      <p className="m-0 text-body text-ink-foreground">{t.exams.aiLead}</p>
      <span>
        <Button variant="onInk" size="sm" disabled data-action="generate" title={t.exams.aiPending}>
          <Sparkles aria-hidden="true" />
          {t.exams.generate}
        </Button>
      </span>
      <p className="m-0 border-t border-[var(--ais-color-border-on-ink)] pt-[var(--ais-space-tight)] text-meta text-ink-muted">
        {t.exams.aiPending}
      </p>
    </Card>
  );
}

// ------------------------------------------------------- the mix and outputs

/**
 * The blueprint's difficulty mix beside what the paper holds.
 *
 * The bar is what the paper has; the tick is what the blueprint asked for.
 * A plain card rather than the prototype's ink panel: the mix is the
 * teacher's own frame, not a model's output, and the ink ground is reserved
 * for the three things that are not ordinary records.
 */
export function MixCard({
  paper,
  items,
  target,
  t,
}: {
  paper: PaperDetail | null;
  items: readonly TaggedItem[];
  /** The blueprint being typed, before there is a paper. */
  target: { easyPct: number; mediumPct: number; hardPct: number };
  t: Strings;
}) {
  const { bands, unknownMarks } = difficultyMix(paper ?? target, paper ? items : []);
  const chapters = paper ? chapterMix(paper, items) : [];
  return (
    <Card className="flex flex-col gap-[var(--ais-space-base)]" data-part="mix">
      <SectionLabel>{t.exams.mixTitle}</SectionLabel>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {bands.map((band) => (
          <li key={band.band} data-band={band.band}>
            <span className="flex items-baseline gap-2">
              <span className="flex-1 text-meta font-semibold text-foreground">{t.exams.difficulty[band.band]}</span>
              <span className="text-meta tabular-nums text-muted-foreground">
                {band.actual === null ? t.exams.wanted(band.target) : t.exams.gotOf(band.actual, band.target)}
              </span>
            </span>
            <Bar actual={band.actual} target={band.target} tone={band.band} />
          </li>
        ))}
      </ul>
      {unknownMarks > 0 ? <p className="m-0 text-meta text-muted-foreground">{t.exams.unknownMarks(unknownMarks)}</p> : null}
      {chapters.length ? (
        <>
          <SectionLabel>{t.exams.chaptersTitle}</SectionLabel>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {chapters.map((c) => (
              <li key={c.chapter} className="flex items-baseline gap-2 text-meta" data-chapter={c.chapter}>
                <span className="min-w-0 flex-1 truncate text-foreground">{c.chapter}</span>
                <span className="tabular-nums text-muted-foreground">
                  {c.actual === null ? t.exams.wanted(c.target) : t.exams.gotOf(c.actual, c.target)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Card>
  );
}

const BAR_TONE: Record<Difficulty, string> = {
  easy: 'bg-[var(--ais-pill-paid-ink)]',
  medium: 'bg-[var(--ais-pill-pending-ink)]',
  hard: 'bg-[var(--ais-pill-high-risk-ink)]',
};

function Bar({ actual, target, tone }: { actual: number | null; target: number; tone: Difficulty }) {
  return (
    <span className="relative mt-1.5 block h-1.5 overflow-visible rounded-pill bg-muted" aria-hidden="true">
      <motion.span
        className={cn('absolute inset-y-0 left-0 rounded-pill', BAR_TONE[tone])}
        initial={false}
        animate={{ width: `${actual ?? 0}%` }}
        transition={{ duration: 0.3, ease: EASE }}
      />
      <span
        className="absolute -top-1 h-3.5 w-0.5 rounded-pill bg-foreground"
        style={{ left: `calc(${Math.min(100, target)}% - 1px)` }}
        data-part="target-tick"
      />
    </span>
  );
}

/** What a signed-off paper becomes, and which of those exist yet. */
export function OutputsCard({ sets, t }: { sets: readonly string[]; t: Strings }) {
  return (
    <Card className="flex flex-col gap-[var(--ais-space-tight)]" data-part="outputs">
      <SectionLabel>{t.exams.outputsTitle}</SectionLabel>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        <li>
          <Badge tone={sets.length > 1 ? 'paid' : 'skipped'} data-output="sets">
            {t.exams.outputSets(sets)}
          </Badge>
        </li>
        {t.exams.outputs.map((label) => (
          <li key={label}>
            <Badge tone="skipped" data-output="pending">
              {label}
            </Badge>
          </li>
        ))}
      </ul>
      <p className="m-0 text-meta text-muted-foreground">{t.exams.outputsNote}</p>
    </Card>
  );
}

// -------------------------------------------------------------- loading

/** The studio it stands in for: the exam bar, the five steps, the panel and the mix. */
export function StudioSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" aria-hidden="true" data-skeleton="studio">
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton width={240} height={36} />
        <Skeleton width={150} height={30} />
        <Skeleton width={150} height={30} />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-[var(--ais-space-tight)]">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-inner border border-border bg-card p-[var(--ais-space-base)]">
            <Skeleton width="70%" height={14} />
            <Skeleton width="90%" height={11} />
          </div>
        ))}
      </div>
      <div className="grid items-start gap-[var(--ais-space-base)] xl:grid-cols-[minmax(0,1fr)_minmax(280px,320px)]">
        <PanelSkeleton />
        <div className="flex flex-col gap-3 rounded-card border border-border bg-card p-[var(--ais-space-loose)]">
          <Skeleton width={110} height={10} />
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} width="100%" height={18} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** The step panel alone, while one paper loads. */
export function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--ais-space-tight)] rounded-card border border-border bg-card p-[var(--ais-space-loose)]" data-skeleton="panel">
      <Skeleton width={220} height={18} />
      <Skeleton width="60%" height={12} />
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-inner border border-border p-[var(--ais-space-tight)]">
          <span className="flex flex-1 flex-col gap-1.5">
            <Skeleton width={`${56 - i * 6}%`} height={13} />
            <Skeleton width={`${40 - i * 4}%`} height={10} />
          </span>
          <Skeleton width={72} height={22} />
        </div>
      ))}
    </div>
  );
}
