import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Plus, Search, UserCheck, Users } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { Badge, Button, Input, SectionLabel, Textarea } from '../ui/index.js';
import { GettingStarted, StageTile } from './AdmissionsParts.js';
import { ApplicationForm } from './ApplicationForm.js';
import { apiSettingsSource } from '../settings/settings.source.js';
import { api } from '../auth/session.js';
import { motion } from 'framer-motion';
import { DataTable, Screen, Skeleton, SkeletonTable } from '../components/index.js';
import type { Column, ScreenStatus } from '../components/index.js';
import { cn } from '../lib/cn.js';
import { arrivingWith } from '../lib/arriving.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { AdmissionsError, AdmissionsWriteError } from './admissions.source.js';
import { EnrolForm, type Places, type Suggested } from './EnrolForm.js';
import { FormDialog } from '../ui/form-dialog.js';
import type {
  AdmissionsSource,
  AllowedMove,
  Applicant,
  ApplicantDetail,
  Pipeline,
  PipelinePage,
  StageCount,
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

/**
 * The school's own lists, for the form's dropdowns.
 *
 * At module level rather than per render: it holds no state, and a new object
 * each render would restart the form's fetch on every keystroke in the search
 * box above it.
 */
const lookups = apiSettingsSource(api);

export function AdmissionsScreen({ source }: AdmissionsScreenProps) {
  const { user, branch, branches } = useTenant();
  const t = useStrings();
  const branchId = branch?.id;

  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  /*
   * The new-application form.
   *
   * creating is the dialog, saving is the request it is waiting on, and
   * createError is what the server said when it refused. Three pieces
   * rather than one union, because unlike the settings screen's delete there
   * is only ever one thing being created.
   */
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [listed, setListed] = useState<PipelinePage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  /*
   * `/admissions?application=<id>` opens straight onto that record.
   *
   * The link a student record points back with. Without it the reverse
   * direction could only say the reference and leave somebody to search the
   * pipeline for it, which is the manual step this item exists to remove.
   */
  const [selected, setSelected] = useState<string | null>(() => arrivingWith('application'));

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
   * The applicant rows carry the key and not the label, and a badge reading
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
          <span className="flex flex-col gap-px">
            <span className="text-row-title font-bold tracking-row-title">
              {row.original.fullName}
            </span>
            {/* A reference is a code, and the design system reserves mono for
                exactly that. */}
            <span className={CODE}>{row.original.reference}</span>
          </span>
        ),
      },
      {
        id: 'seeking',
        header: t.admissions.colSeeking,
        cell: ({ row }) => (
          <span className="text-body font-medium">
            {row.original.seekingClass ?? t.admissions.noClassNamed}
          </span>
        ),
      },
      {
        id: 'guardian',
        header: t.admissions.colGuardian,
        cell: ({ row }) => (
          <span className="flex flex-col gap-px">
            <span className="text-body font-medium">{row.original.guardianName}</span>
            {/* The number a family quotes on the telephone, set as the code
                it is rather than as prose. */}
            <span className={CODE}>{row.original.guardianPhone}</span>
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

  /*
   * The classes the form can offer, from the academic structure.
   *
   * NOT from GET /v1/classes, which is what this used and why "Applying for"
   * was empty at a school with fifteen classes. That endpoint inner-joins
   * student to answer "which classes hold a child I may see" - correct for the
   * roster's filter chips, where a chip opening onto nothing reads as a broken
   * screen, and exactly wrong here. An admissions form asks which class a
   * child wants to JOIN, and a class with nobody in it yet is precisely the
   * one a new school is admitting into.
   *
   * Loaded here rather than in the form so opening and closing the dialog does
   * not refetch them. A school with genuinely no classes still gets a form
   * that does not ask: the field is optional, and an empty picker would be a
   * question with no answers.
   */
  const [classOptions, setClassOptions] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    let live = true;
    void api
      .GET('/v1/academic', {})
      .then(({ data }) => {
        if (!live || !data) return;
        // A retired class is not one a child can be admitted into.
        const open = data.classes.filter((k) => k.active);
        setClassOptions(open.map((k) => ({ id: k.id, label: k.name })));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">
            {t.admissions.title}
          </h1>
          <p className="m-0 mt-1 text-body text-muted-foreground">{t.admissions.lead}</p>
        </div>

        <div className="flex items-center gap-3">
          <label className="relative">
            <span className="sr-only">{t.admissions.search}</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t.admissions.search}
              className="w-72 rounded-pill pl-9"
            />
          </label>
          {/*
            Offered to everyone and refused by the server, as everywhere else:
            the console must not carry a copy of the permission matrix.
          */}
          <Button
            onClick={() => {
              setCreateError(null);
              setCreating(true);
            }}
          >
            <Plus />
            {t.admissions.newApplication}
          </Button>
        </div>
      </header>

      {/*
        The funnel as ten tiles: every stage, then the server's own nine.

        Nothing here names or orders them - a school that adds a stage gets a
        tile without a deploy, and an unknown key gets the default icon rather
        than no tile at all.
      */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <StageTile
          stage="all"
          label={t.admissions.everyStage}
          note={t.admissions.everyStageNote}
          count={pipeline?.total ?? 0}
          selected={stage === null}
          onSelect={() => {
            setStage(null);
            setPage(1);
            setSelected(null);
          }}
        />
        {(pipeline?.stages ?? []).map((s: StageCount) => (
          <StageTile
            key={s.stage}
            stage={s.stage}
            label={s.label}
            note={t.admissions.stageNotes[s.stage] ?? ''}
            count={s.count}
            selected={stage === s.stage}
            onSelect={() => {
              setStage(s.stage);
              setPage(1);
              // The chosen applicant may not be in the new slice; a panel open
              // beside a list they are not in reads as a bug.
              setSelected(null);
            }}
          />
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section
          className="flex min-w-0 flex-col gap-4 rounded-section border border-border bg-card p-5"
          aria-label={t.admissions.listLabel}
        >
          <header className="flex items-start justify-between gap-3">
            <span className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-inner bg-[var(--cos-module-academics-bg)] text-[var(--cos-module-academics-ink)]">
                <Users className="size-5" />
              </span>
              <span>
                <h2 className="m-0 text-card-title font-bold tracking-card-title">
                  {t.admissions.applications}
                </h2>
                <p className="m-0 mt-0.5 text-meta text-muted-foreground">
                  {t.admissions.applicationsLead}
                </p>
              </span>
            </span>
            {/*
              "View all" undoes what narrows the list: a stage tile or the
              search. With neither set the list already is all of them, and a
              button that changes nothing reads as broken (S4-WEB-156).
            */}
            {stage !== null || text !== '' ? (
              <Button
                variant="secondary"
                size="sm"
                data-action="view-all"
                onClick={() => {
                  setStage(null);
                  setText('');
                  setQ('');
                  setPage(1);
                  setSelected(null);
                }}
              >
                {t.admissions.viewAll}
                <ArrowRight />
              </Button>
            ) : null}
          </header>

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

        <GettingStarted
          title={t.admissions.startedTitle}
          lead={t.admissions.startedLead}
          steps={[
            { title: t.admissions.step1, detail: t.admissions.step1Detail },
            { title: t.admissions.step2, detail: t.admissions.step2Detail },
            { title: t.admissions.step3, detail: t.admissions.step3Detail },
            { title: t.admissions.step4, detail: t.admissions.step4Detail },
          ]}
        />
      </div>

      {/*
        The detail opens over the list, in a dialog (S4-WEB-153), rather than
        on a page of its own. Moving a child along is a decision taken while
        looking at the queue, and a round trip through a detail route loses
        the reader's place. It was a panel drawn below the page, which on a
        long list opened out of sight (owner, 2026-11-12 and 2026-12-23).
      */}
      <Detail
        id={selected}
        source={source}
        onMoved={onMoved}
        onClose={() => setSelected(null)}
      />

      {creating ? (
        <ApplicationForm
          branches={branches.map((b) => ({ id: b.id, label: b.name }))}
          classes={classOptions}
          lookups={lookups}
          error={createError}
          busy={saving}
          onClose={() => setCreating(false)}
          onSave={async (application) => {
            setSaving(true);
            setCreateError(null);
            try {
              const made = await source.create(application);
              setCreating(false);
              /*
               * Straight into the panel for the applicant just created.
               *
               * The flow does not end at "saved". What the office does next is
               * move this child along, and the panel is where that happens -
               * with the moves the pipeline actually allows, and a reason box
               * on the two that need one. Closing to a list and making them
               * find the row again is a step that exists only because the
               * screen forgot what it had just done.
               */
              setSelected(made.id);
              // Both halves reload: the tiles are counts and one of them just
              // changed, and the list is ordered newest-first so the new row
              // belongs at the top of it.
              loadPipeline();
              loadList();
            } catch (e: unknown) {
              setCreateError(
                e instanceof AdmissionsError && e.message ? e.message : t.admissions.createFailed,
              );
            } finally {
              setSaving(false);
            }
          }}
        />
      ) : null}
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
const STRIP = 'flex gap-[var(--cos-space-tight)] overflow-x-auto pb-0.5';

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
        'rounded-inner border border-border bg-card text-left text-foreground',
        'px-[var(--cos-space-base)] py-[var(--cos-space-tight)]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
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
        test that reads them is a test that fails when a token moves. The name
        of the piece is the stable thing.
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
          'relative text-meta font-medium tabular-nums',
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
  | { kind: 'refused'; move: AllowedMove; reason: string; status: number; said: string };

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
  const [enrolling, setEnrolling] = useState(false);
  const [enrolBusy, setEnrolBusy] = useState(false);
  const [enrolError, setEnrolError] = useState<string | null>(null);
  /*
   * Where the child can sit: this application's campus, narrowed to the
   * sections the caller may place into - asked when the form opens, because
   * it depends on both the application and who is looking.
   */
  const [places, setPlaces] = useState<Places>({ kind: 'loading' });
  const campus = enrolling ? (detail?.branchId ?? null) : null;
  useEffect(() => {
    if (!campus) return;
    let live = true;
    setPlaces({ kind: 'loading' });
    source
      .placeableSections(campus)
      .then((sections) => {
        if (live) setPlaces({ kind: 'ready', sections });
      })
      .catch(() => {
        if (live) setPlaces({ kind: 'failed' });
      });
    return () => {
      live = false;
    };
  }, [campus, source]);

  // The next number in the school's series, asked each time the form opens:
  // another registrar may have enrolled somebody since the last time.
  const [suggested, setSuggested] = useState<Suggested>({ kind: 'loading' });
  useEffect(() => {
    if (!enrolling) return;
    let live = true;
    setSuggested({ kind: 'loading' });
    source
      .nextAdmissionNo()
      .then((admissionNo) => {
        if (live) setSuggested({ kind: 'ready', admissionNo });
      })
      .catch(() => {
        if (live) setSuggested({ kind: 'failed' });
      });
    return () => {
      live = false;
    };
  }, [enrolling, source]);

  useEffect(() => {
    if (!id) {
      setDetail(null);
      return;
    }
    let live = true;
    setDetail(null);
    setFailure(null);
    setMove({ kind: 'idle' });
    // A dialog left open across a change of applicant would be about to enrol
    // the wrong child.
    setEnrolling(false);
    setEnrolError(null);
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

  // Nobody chosen: no dialog. The list says what a click on a row does.
  if (!id) return null;

  /** The dialog: header, a body that scrolls inside, a fixed footer with Close. */
  const shell = (title: string, reference: string | undefined, body: React.ReactNode) => (
    <FormDialog
      open
      onClose={onClose}
      name="applicant"
      title={title}
      description={reference ? <span className={CODE}>{reference}</span> : undefined}
      width={820}
      footer={
        <>
          <span />
          <Button variant="outline" onClick={onClose} data-action="close">
            {t.admissions.close}
          </Button>
        </>
      }
    >
      <div className={PANEL} aria-label={t.admissions.detailLabel}>
        {body}
      </div>
    </FormDialog>
  );

  if (failure !== null) {
    return shell(t.admissions.detailLabel, undefined, <p className="m-0 text-body font-medium">{t.admissions.detailFailed}</p>);
  }

  if (!detail) {
    return shell(
      t.admissions.detailLabel,
      undefined,
      <>
        <Skeleton width="60%" height={18} />
        <Skeleton width="40%" />
        <Skeleton width="80%" />
        <Skeleton width="70%" />
      </>,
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
        const said = error instanceof AdmissionsWriteError ? error.said : '';
        setMove({ kind: 'refused', move: chosen, reason, status, said });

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

  return shell(
    detail.fullName,
    detail.reference,
    <>

      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-[var(--cos-space-tight)]">
        <Fact label={t.admissions.seeking} value={detail.seekingClass ?? t.admissions.noClassNamed} />
        <Fact label={t.admissions.guardian} value={detail.guardianName} />
        <Fact label={t.admissions.phone} value={detail.guardianPhone} />
        <Fact label={t.admissions.source} value={detail.source ?? t.admissions.unknownSource} />
      </dl>

      {/*
        Where this application ended up.

        The admission number was typed into the enrolment form on this very
        panel and then never shown again, so the one fact somebody comes back
        for - "what is this child's number?" - was the one the screen had
        thrown away. It links to the roster filtered to that number rather
        than to a profile page, because the profile is S4-WEB-01 and a link
        to a stub is worse than no link.
      */}
      {detail.studentId && detail.admissionNo ? (
        <Link
          to="/students"
          search={{ q: detail.admissionNo }}
          /*
            Tinted with the selected-pill tokens rather than the green of a
            success banner: enrolling already happened and was already
            reported, and a second congratulation every time somebody opens
            the record is noise. This is a door, so it is coloured like
            something to press - and the hover only dims it, because a second
            colour on top of a tint reads as a different state.
          */
          className={cn(
            'flex items-center gap-[var(--cos-space-tight)] rounded-card no-underline',
            'px-[var(--cos-space-base)] py-[var(--cos-space-tight)]',
            'bg-[var(--cos-pill-selected-bg)] text-[var(--cos-pill-selected-ink)]',
            'hover:brightness-[0.97]',
          )}
          title={t.admissions.openOnRoster}
        >
          <UserCheck className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex min-w-0 flex-1 flex-col gap-px">
            {/* The ink is the link's, not the section label's usual faint
                grey: on the tint, faint would not read. */}
            <SectionLabel className="font-mono text-inherit">{t.admissions.onTheRoll}</SectionLabel>
            <span className="font-mono text-card-title font-semibold">{detail.admissionNo}</span>
            {detail.studentName && detail.studentName !== detail.fullName ? (
              // Shown only when it differs: a school that corrected a
              // spelling after admitting somebody, which is the case where
              // the two records disagreeing is worth noticing.
              <span className="text-meta font-medium opacity-75">{detail.studentName}</span>
            ) : null}
          </span>
          <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Link>
      ) : null}

      <MovePanel
        detail={detail}
        state={move}
        setState={setMove}
        onSend={send}
        onEnrol={() => {
          setEnrolError(null);
          setEnrolling(true);
        }}
        t={t}
      />

      <Timeline detail={detail} t={t} />

      {enrolling ? (
        <EnrolForm
          name={detail.fullName}
          seekingClass={detail.seekingClass}
          places={places}
          suggested={suggested}
          busy={enrolBusy}
          error={enrolError}
          onEnrol={(body) => {
            setEnrolBusy(true);
            setEnrolError(null);
            source
              .enrol(detail.id, body)
              .then((updated) => {
                setDetail(updated);
                setEnrolling(false);
                // The board's counts moved: one fewer accepted, one more
                // enrolled. Reloaded rather than adjusted here, because the
                // strip is the server's arithmetic and not the panel's.
                onMoved();
              })
              .catch((error: unknown) => {
                setEnrolError(
                  enrolRefusalWords(
                    error instanceof AdmissionsError ? error.status : 0,
                    error instanceof AdmissionsWriteError ? error.said : '',
                    t,
                  ),
                );
              })
              .finally(() => setEnrolBusy(false));
          }}
          onClose={() => setEnrolling(false)}
        />
      ) : null}
    </>,
  );
}

/** The detail's body inside the dialog: the dialog draws the card, this only spaces it. */
const PANEL = 'flex flex-col gap-[var(--cos-space-base)]';

/** A reference or a telephone number: codes, so mono, and quiet. */
const CODE = 'font-mono text-meta font-medium text-[var(--cos-color-text-faint)]';

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="m-0 text-meta font-medium text-[var(--cos-color-text-faint)]">{label}</dt>
      <dd className="mt-px mb-0 ml-0 text-body font-medium text-foreground">{value}</dd>
    </div>
  );
}

/** The sections inside the detail panel share one rhythm. */
const STACK = 'flex flex-col gap-[var(--cos-space-tight)]';
const BUTTONS = 'flex flex-wrap gap-[var(--cos-space-tight)]';

/**
 * Where this child may go next, and nowhere else.
 *
 * Every button is a row of `allowedNext`. A terminal stage returns none,
 * and the panel says so rather than drawing an empty row of buttons that
 * looks like a rendering failure.
 */
export function MovePanel({
  detail,
  state,
  setState,
  onSend,
  onEnrol,
  t,
}: {
  detail: ApplicantDetail;
  state: MoveState;
  setState: (next: MoveState) => void;
  onSend: (move: AllowedMove, reason: string) => void;
  /** Opens the enrolment form, which is a different thing from a stage move. */
  onEnrol: () => void;
  t: Strings;
}) {
  if (detail.allowedNext.length === 0) {
    return (
      <p className="m-0 text-body font-medium text-muted-foreground">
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
          <span className="text-meta font-medium text-muted-foreground">
            {move.needsReason
              ? t.admissions.whyRequired(move.label)
              : t.admissions.whyOptional(move.label)}
          </span>
          <Textarea
            // On the paper surface rather than the card's, so the one thing
            // the panel is waiting for reads as a place to write.
            className="bg-background"
            rows={2}
            value={state.reason}
            onChange={(e) => setState({ ...state, kind: 'asking', reason: e.target.value })}
            autoFocus
            placeholder={t.admissions.reasonPlaceholder}
          />
        </label>

        {state.kind === 'refused' ? (
          <p className="m-0 text-meta font-medium text-destructive" role="status">
            {refusalWords(state.status, move, t, state.said)}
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
      <p className="m-0 text-meta font-medium text-muted-foreground" role="status">
        {t.admissions.moving(state.move.label)}
      </p>
    );
  }

  return (
    <div className={STACK}>
      <SectionLabel className="font-mono">{t.admissions.moveTo}</SectionLabel>
      {beaten && state.kind === 'refused' ? (
        <p className="m-0 text-meta font-medium text-destructive" role="status">
          {refusalWords(state.status, state.move, t, state.said)}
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
             * a thing a screen should be neutral about. Rejecting is never
             * the filled one, even when it comes first.
             */
            variant={
              move.stage === 'rejected' ? 'destructive' : i === 0 ? 'default' : 'secondary'
            }
            /*
             * Enrolling is not a stage move, so it does not go through the
             * reason form. It creates a student, and it needs the school's own
             * admission number to do it - the one thing the application does
             * not already hold.
             */
            onClick={() =>
              move.stage === 'enrolled'
                ? onEnrol()
                : setState({ kind: 'asking', move, reason: '' })
            }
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
export function refusalWords(
  status: number,
  move: AllowedMove,
  t: Strings,
  said = '',
): string {
  /*
   * The server's sentence wins, when there is one.
   *
   * 422 is not one refusal but two: a move that needs a reason, and a move
   * the pipeline will not make on its own - enrolment, which has to create
   * the student record in the same breath. Guessing from the number told a
   * reader who had written a reason that they needed to write a reason.
   * The server already says which; this stops second-guessing it.
   */
  if (said) return said;
  if (status === 409) return t.admissions.noLongerAllowed(move.label);
  if (status === 422) return t.admissions.reasonRequired;
  if (status === 403) return t.admissions.cannotMove;
  return t.admissions.moveFailed;
}

/**
 * Why an enrolment was refused, in words.
 *
 * The server's own sentence for everything a registrar can act on - an
 * admission number already taken, a section at another campus. A 403 is
 * different: it is reach, not a fault, and "Not permitted to place a student
 * there." is the guard's answer for a section out of reach and for a campus
 * out of reach alike, so the sentence here says which choices are left
 * rather than repeating it.
 */
export function enrolRefusalWords(status: number, said: string, t: Strings): string {
  if (status === 403) return t.admissions.enrolNotAllowed;
  return said || t.admissions.enrolFailed;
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
      <SectionLabel className="font-mono">{t.admissions.timelineLabel}</SectionLabel>
      {/* One line down the side, so a history of six moves reads as a
          sequence rather than as six unrelated sentences. */}
      <ol className="m-0 flex list-none flex-col gap-[var(--cos-space-tight)] border-l-2 border-border py-0 pr-0 pl-[var(--cos-space-base)]">
        {detail.timeline.map((entry, i) => (
          <li key={`${entry.occurredAt}-${i}`} className="flex flex-col gap-px">
            <span className="text-meta font-medium tabular-nums text-[var(--cos-color-text-faint)]">
              {onDay(entry.occurredAt)}
            </span>
            <span className="text-body font-medium">
              {entry.fromStage
                ? t.admissions.movedFromTo(entry.fromStage, entry.toStage)
                : t.admissions.started(entry.toStage)}
              {entry.actor ? ` · ${entry.actor}` : ''}
            </span>
            {entry.reason ? (
              <span className="text-meta font-medium text-[var(--cos-color-text-secondary)]">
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
