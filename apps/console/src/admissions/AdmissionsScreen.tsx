import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { DataTable, Screen, Skeleton, SkeletonTable } from '../components/index.js';
import type { Column, ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CellStack,
  Input,
  SectionLabel,
  Textarea,
} from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { AdmissionsError } from './admissions.source.js';
import type {
  AdmissionsSource,
  AllowedMove,
  Applicant,
  ApplicantDetail,
  Pipeline,
  PipelinePage,
} from './admissions.source.js';

/**
 * The admissions funnel, and moving a child along it.
 *
 * Two ideas hold this screen together, and both are about not keeping a
 * second copy of something the database already knows.
 *
 * **The stages come from the server.** The strip is drawn from the
 * pipeline's own stages in their own order with their own labels, so a
 * school that adds a stage gets it here without a deploy. Nothing in this
 * file lists them.
 *
 * **So do the moves.** Each applicant carries `allowedNext`, read from the
 * transition table the trigger reads, and every button on the detail panel
 * comes from it. There is no row here saying which stage follows which, so
 * there is no button that always errors - and since `S2-API-06` each move
 * also says whether it needs a reason, so the confirm can be refused
 * before the press rather than after a 422.
 *
 * The counts above the list are deliberately not narrowed by the filter
 * underneath it. A funnel that redrew itself to describe whatever was on
 * screen would stop being a funnel.
 */
const PAGE_SIZE = 10;

export interface AdmissionsScreenProps {
  source: AdmissionsSource;
}

export function AdmissionsScreen({ source }: AdmissionsScreenProps) {
  const { user, branch } = useTenant();
  const t = useStrings();
  const branchId = branch?.id;

  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [listed, setListed] = useState<PipelinePage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  // Typing is not a request per keystroke: eight queries behind "Aarav"
  // and the answer to "Aara" on screen.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [text]);

  const loadPipeline = useCallback(() => {
    source
      .pipeline({ branchId })
      .then(setPipeline)
      // The strip failing is not worth a screen state: the list underneath
      // is the screen, and it works with no strip at all.
      .catch(() => setPipeline(null));
  }, [source, branchId]);

  useEffect(loadPipeline, [loadPipeline]);

  const token = useRef(0);
  const loadList = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .list({
        branchId,
        stage: stage ?? undefined,
        q: q || undefined,
        page,
        pageSize: PAGE_SIZE,
      })
      .then((result) => {
        if (mine === token.current) setListed(result);
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setListed(null);
        setFailure(error instanceof AdmissionsError ? error.status : 0);
      });
  }, [source, branchId, stage, q, page]);

  useEffect(loadList, [loadList]);

  /** A move landed: the counts changed, and so did the row. */
  const onMoved = useCallback(() => {
    loadPipeline();
    loadList();
  }, [loadPipeline, loadList]);

  /*
   * The stage's own word, from the pipeline the strip is drawn with.
   *
   * The applicant rows carry the key and not the label, and a Pill reading
   * "assessment" next to a strip reading "Assessment" is the same thing
   * spelled two ways on one screen. Falling back to the key means a stage
   * added between the two calls still reads, rather than rendering blank.
   */
  const stageLabel = useCallback(
    (key: string) => pipeline?.stages.find((s) => s.stage === key)?.label ?? key,
    [pipeline],
  );

  const columns = useMemo<Column<Applicant>[]>(
    () => [
      {
        id: 'name',
        header: t.admissions.colApplicant,
        cell: ({ row }) => (
          <CellStack title={row.original.fullName} meta={row.original.reference} />
        ),
      },
      {
        id: 'seeking',
        header: t.admissions.colSeeking,
        cell: ({ row }) => (
          <span className="text-body">
            {row.original.seekingClass ?? t.admissions.noClassNamed}
          </span>
        ),
      },
      {
        id: 'guardian',
        header: t.admissions.colGuardian,
        cell: ({ row }) => (
          <span className="flex flex-col gap-px">
            <span className="text-body">{row.original.guardianName}</span>
            {/* The number a family quotes on the telephone, set as the code
                it is rather than as prose. */}
            <span className="font-mono text-meta text-[var(--ais-color-text-faint)]">
              {row.original.guardianPhone}
            </span>
          </span>
        ),
      },
      {
        id: 'stage',
        header: t.admissions.colStage,
        cell: ({ row }) => (
          <Badge tone={stageTone(row.original.stage)}>{stageLabel(row.original.stage)}</Badge>
        ),
      },
    ],
    [t, stageLabel],
  );

  const total = listed?.total ?? 0;

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]">
      <header className="flex flex-wrap items-start justify-between gap-[var(--ais-space-base)]">
        <div>
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">
            {t.admissions.title}
          </h1>
          <p className="mt-1 mb-0 text-body text-muted-foreground">
            {pipeline ? t.admissions.inFunnel(pipeline.total) : t.admissions.loadingFunnel}
          </p>
        </div>
        <label className="min-w-65">
          <span className="sr-only">{t.admissions.search}</span>
          <Input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t.admissions.search}
          />
        </label>
      </header>

      <StageStrip
        pipeline={pipeline}
        selected={stage}
        onSelect={(next) => {
          setStage(next);
          setPage(1);
          // The chosen applicant may not be in the new slice; keeping the
          // panel open beside a list they are not in reads as a bug.
          setSelected(null);
        }}
        t={t}
      />

      {/*
        One column under a laptop.

        The detail moves below the list rather than squeezing beside it: a
        280px panel holding a timeline and four buttons next to a four-column
        table is two things neither of which can be read.
      */}
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(280px,1fr)] items-start gap-[var(--ais-space-base)] max-[1000px]:grid-cols-1">
        <section className="min-w-0" aria-label={t.admissions.listLabel}>
          <Screen
            status={listStatus({
              t,
              listed,
              failure,
              filtered: stage !== null || q !== '',
              roles: user.roles,
              onRetry: loadList,
              onClear: () => {
                setStage(null);
                setText('');
                setQ('');
                setPage(1);
              },
            })}
            skeleton={
              <SkeletonTable columns={columns.map((c) => String(c.header))} rows={PAGE_SIZE} />
            }
          >
            <DataTable
              label={t.admissions.listLabel}
              columns={columns}
              data={listed?.items ?? []}
              onRow={(applicant) => setSelected(applicant.id)}
              pager={{ kind: 'pages', page, pageSize: PAGE_SIZE, total, onPage: setPage }}
            />
          </Screen>
        </section>

        {/*
          The detail sits beside the list rather than on a page of its own.
          Moving a child along is a decision taken while looking at the
          queue - the same argument the approvals queue makes - and a
          round trip through a detail route loses the reader's place.
        */}
        <Detail id={selected} source={source} onMoved={onMoved} onClose={() => setSelected(null)} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------- the strip

/**
 * The funnel, drawn from the server's own stages.
 *
 * Nothing here lists the stages, their order or their words - a school
 * that adds one gets it without a deploy. The selected chip carries a
 * travelling marker rather than a border, which is the console's motion
 * vocabulary everywhere else a single choice moves.
 */
export function StageStrip({
  pipeline,
  selected,
  onSelect,
  t,
}: {
  pipeline: Pipeline | null;
  selected: string | null;
  onSelect: (stage: string | null) => void;
  t: Strings;
}) {
  if (!pipeline) {
    return (
      <div className={cn(STRIP, 'pointer-events-none')} aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} width={104} height={54} />
        ))}
      </div>
    );
  }

  const stages = [...pipeline.stages].sort((a, b) => a.ordinal - b.ordinal);

  return (
    <div className={STRIP} role="group" aria-label={t.admissions.stripLabel}>
      <StageChip
        label={t.admissions.everyStage}
        count={pipeline.total}
        on={selected === null}
        onClick={() => onSelect(null)}
      />
      {stages.map((s) => (
        <StageChip
          key={s.stage}
          label={s.label}
          count={s.count}
          on={selected === s.stage}
          // An empty stage is still offered. "Nobody is at assessment" is
          // a fact about the funnel, and a chip that disappears when it
          // empties makes the pipeline change shape week to week.
          onClick={() => onSelect(s.stage)}
        />
      ))}
    </div>
  );
}

/*
 * Scrolls sideways rather than wrapping: a funnel that wraps onto two lines
 * stops reading as a sequence, and a school may have eight stages.
 */
const STRIP = 'flex gap-[var(--ais-space-tight)] overflow-x-auto pb-0.5';

function StageChip({
  label,
  count,
  on,
  onClick,
}: {
  label: string;
  count: number;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        'relative flex min-w-26 flex-none cursor-pointer flex-col items-start gap-0.5',
        'rounded-inner border border-border bg-card text-left',
        'px-[var(--ais-space-base)] py-[var(--ais-space-tight)]',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
        'focus-visible:outline-ring',
      )}
      aria-pressed={on}
      onClick={onClick}
    >
      {on ? (
        // The marker travels between chips rather than each chip growing a
        // border, which is the console's vocabulary wherever one choice of
        // several moves.
        <motion.span
          layoutId="adm-stage-marker"
          data-part="stage-marker"
          className="absolute inset-0 rounded-inner bg-primary"
          transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
          aria-hidden="true"
        />
      ) : null}
      {/*
        `data-part`, because the classes here are the design system's and a
        test that reads them is a test that fails when a token moves. The
        name of the piece is the stable thing.
      */}
      <span
        data-part="stage-count"
        className={cn(
          'relative text-metric font-extrabold tracking-metric tabular-nums',
          on && 'text-primary-foreground',
        )}
      >
        {count}
      </span>
      <span
        data-part="stage-label"
        className={cn(
          'relative text-meta tabular-nums',
          on ? 'text-primary-foreground' : 'text-muted-foreground',
        )}
      >
        {label}
      </span>
    </button>
  );
}

// ------------------------------------------------------------ the detail

/** What the panel is doing about a move the reader asked for. */
type MoveState =
  | { kind: 'idle' }
  | { kind: 'asking'; move: AllowedMove; reason: string }
  | { kind: 'sending'; move: AllowedMove }
  | { kind: 'refused'; move: AllowedMove; reason: string; status: number };

function Detail({
  id,
  source,
  onMoved,
  onClose,
}: {
  id: string | null;
  source: AdmissionsSource;
  onMoved: () => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const [detail, setDetail] = useState<ApplicantDetail | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [move, setMove] = useState<MoveState>({ kind: 'idle' });

  useEffect(() => {
    if (!id) {
      setDetail(null);
      return;
    }
    let live = true;
    setDetail(null);
    setFailure(null);
    setMove({ kind: 'idle' });
    source
      .get(id)
      .then((d) => {
        if (live) setDetail(d);
      })
      .catch((error: unknown) => {
        if (live) setFailure(error instanceof AdmissionsError ? error.status : 0);
      });
    return () => {
      live = false;
    };
  }, [id, source]);

  if (!id) {
    return (
      <aside className={cn(PANEL, 'border-dashed text-muted-foreground')}>
        {/* Not a blank column. A panel with nothing in it reads as a panel
            that failed to load; this says what fills it. */}
        <p className="m-0 text-body">{t.admissions.pickSomebody}</p>
      </aside>
    );
  }

  if (failure !== null) {
    return (
      <aside className={PANEL}>
        <p className="m-0 text-body">{t.admissions.detailFailed}</p>
      </aside>
    );
  }

  if (!detail) {
    return (
      <aside className={PANEL}>
        <Skeleton width="60%" height={18} />
        <Skeleton width="40%" />
        <Skeleton width="80%" />
        <Skeleton width="70%" />
      </aside>
    );
  }

  const send = (chosen: AllowedMove, reason: string) => {
    setMove({ kind: 'sending', move: chosen });
    source
      .advance(detail.id, chosen.stage, reason || undefined)
      .then((updated) => {
        setDetail(updated);
        setMove({ kind: 'idle' });
        onMoved();
      })
      .catch((error: unknown) => {
        const status = error instanceof AdmissionsError ? error.status : 0;
        setMove({ kind: 'refused', move: chosen, reason, status });

        /*
         * A 409 means the pipeline moved under them - somebody else
         * advanced this child while the panel was open - so allowedNext is
         * stale and every button on it is now a guess. Re-read the
         * applicant, and the buttons become the ones that are actually
         * available. Leaving the old ones up offers a press that is
         * guaranteed to fail again, which is how a screen teaches somebody
         * that it is broken.
         */
        if (status === 409) {
          source
            .get(detail.id)
            .then(setDetail)
            .catch(() => undefined);
          onMoved();
        }
      });
  };

  return (
    <aside className={PANEL} aria-label={t.admissions.detailLabel}>
      <header className="flex items-start justify-between gap-[var(--ais-space-tight)]">
        <div>
          <h2 className="m-0 text-card-title font-bold tracking-card-title">{detail.fullName}</h2>
          <p className="mt-0.5 mb-0 font-mono text-meta text-[var(--ais-color-text-faint)]">
            {detail.reference}
          </p>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose}>
          <span className="sr-only">{t.admissions.close}</span>
          <X aria-hidden="true" />
        </Button>
      </header>

      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-[var(--ais-space-tight)]">
        <Fact label={t.admissions.seeking} value={detail.seekingClass ?? t.admissions.noClassNamed} />
        <Fact label={t.admissions.guardian} value={detail.guardianName} />
        <Fact label={t.admissions.phone} value={detail.guardianPhone} />
        <Fact label={t.admissions.source} value={detail.source ?? t.admissions.unknownSource} />
      </dl>

      <MovePanel detail={detail} state={move} setState={setMove} onSend={send} t={t} />

      <Timeline detail={detail} t={t} />
    </aside>
  );
}

/**
 * The detail column.
 *
 * Sticky, so it stays in view while somebody scrolls a long list - the
 * decision is taken against the row they are looking at - and static again
 * once it is stacked under the list on a laptop.
 */
const PANEL =
  'sticky top-[var(--ais-space-base)] flex flex-col gap-[var(--ais-space-base)] ' +
  'rounded-card border border-border bg-card p-[var(--ais-space-loose)] shadow-card ' +
  'max-[1000px]:static';

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="m-0 text-meta text-[var(--ais-color-text-faint)]">{label}</dt>
      <dd className="mt-px mb-0 ml-0 text-body text-foreground">{value}</dd>
    </div>
  );
}

/**
 * Where this child may go next, and nowhere else.
 *
 * Every button is a row of `allowedNext`. A terminal stage returns none,
 * and the panel says so rather than drawing an empty row of buttons that
 * looks like a rendering failure.
 */
/** The three sections inside the detail panel share one rhythm. */
const STACK = 'flex flex-col gap-[var(--ais-space-tight)]';
const BUTTONS = 'flex flex-wrap gap-[var(--ais-space-tight)]';

export function MovePanel({
  detail,
  state,
  setState,
  onSend,
  t,
}: {
  detail: ApplicantDetail;
  state: MoveState;
  setState: (next: MoveState) => void;
  onSend: (move: AllowedMove, reason: string) => void;
  t: Strings;
}) {
  if (detail.allowedNext.length === 0) {
    return (
      <p className="m-0 text-body text-muted-foreground">
        {t.admissions.nowhereToGo(detail.stage)}
      </p>
    );
  }

  /*
   * A 409 is not a retry. Somebody else moved this child, so the form is
   * put away and the buttons - refreshed by then - are offered again under
   * a line saying what happened. A 422 or a failure keeps the form, reason
   * and all, because those are the reader's to fix.
   */
  const beaten = state.kind === 'refused' && state.status === 409;

  if (!beaten && (state.kind === 'asking' || state.kind === 'refused')) {
    const move = state.move;
    // needsReason comes from admission_transition, so this is the
    // database's rule and not a copy of it. The 422 path below still
    // exists, because a console can be older than the graph it is drawing.
    const ready = !move.needsReason || state.reason.trim().length > 0;

    return (
      <form
        className={STACK}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onSend(move, state.reason.trim());
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="text-meta text-muted-foreground">
            {move.needsReason
              ? t.admissions.whyRequired(move.label)
              : t.admissions.whyOptional(move.label)}
          </span>
          <Textarea
            rows={2}
            value={state.reason}
            onChange={(e) => setState({ ...state, kind: 'asking', reason: e.target.value })}
            autoFocus
            placeholder={t.admissions.reasonPlaceholder}
          />
        </label>

        {state.kind === 'refused' ? (
          <p className="m-0 text-meta text-destructive" role="status">
            {refusalWords(state.status, move, t)}
          </p>
        ) : null}

        <div className={BUTTONS}>
          {/*
            Not a red-filled button. The design system rules it out: a
            red-filled button is the easiest one to hit by accident, so the
            word does the warning and the colour only tints.
          */}
          <Button
            type="submit"
            disabled={!ready}
            variant={move.stage === 'rejected' ? 'destructive' : 'default'}
          >
            {t.admissions.confirmMove(move.label)}
          </Button>
          <Button variant="secondary" onClick={() => setState({ kind: 'idle' })}>
            {t.admissions.cancel}
          </Button>
        </div>
      </form>
    );
  }

  if (state.kind === 'sending') {
    return (
      <p className="m-0 text-meta text-muted-foreground" role="status">
        {t.admissions.moving(state.move.label)}
      </p>
    );
  }

  return (
    <div className={STACK}>
      <SectionLabel>{t.admissions.moveTo}</SectionLabel>
      {beaten && state.kind === 'refused' ? (
        <p className="m-0 text-meta text-destructive" role="status">
          {refusalWords(state.status, state.move, t)}
        </p>
      ) : null}
      <div className={BUTTONS}>
        {detail.allowedNext.map((move, i) => (
          <Button
            key={move.stage}
            /*
             * One primary, and it is the first.
             *
             * allowedNext arrives in pipeline order, so the first is the
             * natural next step - assessment from applied, offered from
             * assessment. Three filled buttons side by side would weigh
             * rejecting a child the same as advancing them, which is not
             * a thing a screen should be neutral about.
             */
            variant={
              move.stage === 'rejected' ? 'destructive' : i === 0 ? 'default' : 'secondary'
            }
            onClick={() => setState({ kind: 'asking', move, reason: '' })}
          >
            {move.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/**
 * What the server refused, in words.
 *
 * Three different sentences, because three different things went wrong and
 * only one of them is the reader's to fix. A 409 means the pipeline moved
 * under them - somebody else advanced this child while the panel was open.
 */
export function refusalWords(status: number, move: AllowedMove, t: Strings): string {
  if (status === 409) return t.admissions.noLongerAllowed(move.label);
  if (status === 422) return t.admissions.reasonRequired;
  if (status === 403) return t.admissions.cannotMove;
  return t.admissions.moveFailed;
}

/**
 * Every move this application made, written by the database.
 *
 * Newest last, the way a history reads, and the reason is on the entry
 * that carried it - a rejection whose reason was somewhere else would be
 * a rejection nobody can explain to a parent on the telephone.
 */
export function Timeline({ detail, t }: { detail: ApplicantDetail; t: Strings }) {
  return (
    <section className={STACK} aria-label={t.admissions.timelineLabel}>
      <SectionLabel>{t.admissions.timelineLabel}</SectionLabel>
      {/* One line down the side, so a history of six moves reads as a
          sequence rather than as six unrelated sentences. */}
      <ol className="m-0 flex list-none flex-col gap-[var(--ais-space-tight)] border-l-2 border-border py-0 pr-0 pl-[var(--ais-space-base)]">
        {detail.timeline.map((entry, i) => (
          <li key={`${entry.occurredAt}-${i}`} className="flex flex-col gap-px">
            <span className="text-meta tabular-nums text-[var(--ais-color-text-faint)]">
              {onDay(entry.occurredAt)}
            </span>
            <span className="text-body">
              {entry.fromStage
                ? t.admissions.movedFromTo(entry.fromStage, entry.toStage)
                : t.admissions.started(entry.toStage)}
              {entry.actor ? ` · ${entry.actor}` : ''}
            </span>
            {entry.reason ? (
              <span className="text-meta text-[var(--ais-color-text-secondary)]">
                {entry.reason}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The day, which is what anybody asks about. The minute is not the point. */
export function onDay(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * The colour of a stage.
 *
 * Only the three terminal ones are remarkable: enrolled is a win, rejected
 * is the school's decision, withdrawn is the family's. Everything in
 * between is somebody's ordinary Tuesday and gets the neutral tone.
 */
export function stageTone(stage: string): 'paid' | 'highRisk' | 'skipped' | 'pending' {
  if (stage === 'enrolled') return 'paid';
  if (stage === 'rejected') return 'highRisk';
  if (stage === 'withdrawn') return 'skipped';
  return 'pending';
}

// -------------------------------------------------------------- the states

export function listStatus({
  t,
  listed,
  failure,
  filtered,
  roles,
  onRetry,
  onClear,
}: {
  t: Strings;
  listed: PipelinePage | null;
  failure: number | null;
  filtered: boolean;
  roles: readonly string[];
  onRetry: () => void;
  onClear: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return {
        kind: 'noPermission',
        module: t.admissions.title.toLowerCase(),
        roles: [...roles],
        onRefused: () => undefined,
      };
    }
    return {
      kind: 'error',
      what: t.admissions.listFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }

  if (!listed) return { kind: 'loading' };

  if (listed.items.length === 0) {
    // "Nobody has applied" and "nobody at this stage" send the reader to
    // two different places, and the second is one click from being wrong.
    return filtered
      ? { kind: 'empty', what: t.admissions.noneHere, action: t.admissions.clear, onAction: onClear }
      : {
          kind: 'empty',
          what: t.admissions.nobodyYet,
          action: t.admissions.refresh,
          onAction: onRetry,
        };
  }

  return { kind: 'ready' };
}
