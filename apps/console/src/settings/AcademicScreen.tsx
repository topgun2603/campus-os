import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Screen } from '../components/index.js';
import type { ScreenStatus } from '../components/index.js';
import { Button, ConfirmDelete, StatTile } from '../ui/index.js';
import { Plus } from 'lucide-react';
import { useStrings } from '../i18n/context.js';
import { GoLink } from '../lib/go.js';
import { useTenant, useYear, useYearChange } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { AcademicError } from './academic.source.js';
import type {
  AcademicSection,
  NewSection,
  AcademicSource,
  AcademicSubject,
  AcademicYearView,
} from './academic.source.js';
import {
  CampusIcon,
  ClassDetail,
  ClassRail,
  ClassesIcon,
  PickerCard,
  SubjectsIcon,
  SubjectsPanel,
  YearIcon,
} from './AcademicParts.js';
import type { DetailTab } from './AcademicParts.js';
import { AddClassDialog, AddYearDialog, SectionDialog, SubjectClassesDialog } from './AcademicDialogs.js';

/**
 * Academic settings: the classes, sections and subjects a school runs.
 *
 * Its own screen at /settings/academic rather than a tab inside Settings. The
 * shapes disagree - a lookup option is a label and an ordinal, while a class
 * carries a year and a set of sections beneath it - and a tab has no address,
 * which matters because this is the screen somebody gets sent to ("add 11-C
 * before Monday").
 *
 * The year and the campus sit at the top as pickers rather than filters in a
 * corner, because the year is the one thing here that can be got wrong
 * invisibly. A class is a class IN a year: next July's Grade 8 is a different
 * set of children, so editing 2026-27 while believing it is 2027-28 leaves
 * nothing behind to notice.
 */
export interface AcademicScreenProps {
  source: AcademicSource;
}

/** What is being deleted, and therefore which sentence the dialog says. */
type Doomed =
  | { kind: 'class'; id: string; name: string }
  | { kind: 'section'; id: string; name: string }
  | { kind: 'subject'; id: string; name: string };

/** Which dialog is open, if any. Only ever one. */
type Asking = 'class' | 'section' | 'subjects' | 'year' | null;

export function AcademicScreen({ source }: AcademicScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const modules = useModules();

  const [view, setView] = useState<AcademicYearView | null>(null);
  const [failure, setFailure] = useState<{ status: number } | null>(null);
  const [year, setYear] = useState<string | null>(null);
  /** '' is every campus, which is what a single-campus school always sees. */
  const [campus, setCampus] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>('sections');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doomed, setDoomed] = useState<Doomed | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [editing, setEditing] = useState<AcademicSection | null>(null);

  /*
   * Whether to draw the controls at all.
   *
   * The server decides either way; this only decides whether somebody is
   * offered a button that is going to refuse them. Writing needs roles_audit at
   * W - the same grant the lookup lists use, because both change what the whole
   * school may choose from. No modules context means a test or a context that
   * failed to load, and the same rule as `Gated` applies: show everything and
   * let the API be the boundary it actually is.
   */
  const canWrite =
    !modules ||
    modules.modules.some((m) => m.key === 'roles_audit' && (m.level === 'W' || m.level === 'A'));

  const load = useCallback(
    (wanted?: string) => {
      setFailure(null);
      source
        .view(wanted)
        .then((next) => {
          setView(next);
          setYear(next.academicYear);
        })
        .catch((e: unknown) => {
          setView(null);
          setFailure({ status: e instanceof AcademicError ? e.status : 0 });
        });
    },
    [source],
  );

  /*
   * The year is the header's (S4-WEB-131). Opens on it; follows it when it is
   * changed up there; and a year shown here - picked, copied or just added -
   * becomes the header's, so the two never name different years.
   */
  const [headerYear, setHeaderYear] = useYear();
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    load(headerYear || undefined);
  }, [load, headerYear]);
  useEffect(() => {
    if (view && headerYear && headerYear !== view.academicYear) load(headerYear);
    // Only the header moving asks for another year; the view landing does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headerYear]);
  const shown = view?.academicYear;
  useEffect(() => {
    if (shown) setHeaderYear(shown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  /*
   * Opens on the first campus rather than on all of them.
   *
   * "All campuses" is an honest default and a poor one. It interleaves two
   * schools' worth of classes into one list where "Grade 6" appears twice, and
   * it is the one state in which classes cannot be dragged into order, because
   * an ordinal belongs to one campus and there is no single sequence to drop
   * into. Somebody arriving here is nearly always working on one campus, so
   * the screen starts on one and leaves All a choice.
   *
   * Once only, and guarded by a ref rather than by `campus === ''`. Without
   * the guard, choosing All would be undone on the next render by this very
   * effect - the empty string it sets is the same empty string it is watching
   * for.
   */
  const pickedCampus = useRef(false);
  useEffect(() => {
    if (pickedCampus.current) return;
    const first = view?.branches[0]?.id;
    if (!first) return;
    pickedCampus.current = true;
    setCampus(first);
  }, [view]);

  /*
   * Every write returns the whole year, so applying one is a swap rather than a
   * merge. That is why the endpoints are shaped that way: a panel splicing a
   * new section into the class it thinks it belongs to is a panel that will
   * eventually splice it into the wrong one.
   *
   * `settles` is whether the thing that asked for this write is finished with
   * it. A create or a delete is one act, and its dialog should close when it
   * lands. A tick in the subject grid is one of many, and closing after each
   * one turned mapping twelve subjects into twelve journeys back into the same
   * dialog - which is exactly what it did, because this used to close every
   * open dialog on every success without asking whose write it was.
   */
  const run = (work: () => Promise<AcademicYearView>, settles = true) => {
    setBusy(true);
    setError(null);
    work()
      .then((next) => {
        setView(next);
        setYear(next.academicYear);
        if (settles) {
          setDoomed(null);
          setAsking(null);
          setEditing(null);
        }
      })
      .catch((e: unknown) => {
        setError(e instanceof AcademicError ? e.message : t.academic.loadFailed);
      })
      .finally(() => setBusy(false));
  };

  const branches = useMemo(() => view?.branches ?? [], [view]);
  const manyCampuses = branches.length > 1;
  /*
   * Rows name their campus only when the list actually mixes them, which is
   * now the exception rather than the rule: the screen opens on one campus, so
   * every visible row would otherwise carry the same word fifteen times.
   */
  const showCampus = manyCampuses && campus === '';
  const campusOf = useCallback(
    (branchId: string) => branches.find((b) => b.id === branchId)?.name ?? '',
    [branches],
  );

  const classes = useMemo(
    () => (view?.classes ?? []).filter((c) => !campus || c.branchId === campus),
    [view, campus],
  );
  const subjects = useMemo(
    () => (view?.subjects ?? []).filter((s) => !campus || s.branchId === campus),
    [view, campus],
  );

  const klass = classes.find((c) => c.id === selected) ?? classes[0] ?? null;

  /*
   * The selection follows the year and the campus rather than surviving them.
   *
   * A class id from 2025-26 means nothing in 2026-27, and one from the other
   * campus means nothing here: either leaves the panel pointing at a class the
   * rail is no longer showing, which draws an empty section list beside a full
   * list of classes.
   */
  useEffect(() => setSelected(null), [view?.academicYear, campus]);

  const status: ScreenStatus = useMemo(() => {
    if (failure) {
      return failure.status === 403
        ? {
            kind: 'noPermission',
            module: t.academic.title.toLowerCase(),
            roles: [...user.roles],
            onRefused: () => undefined,
          }
        : {
            kind: 'error',
            what: t.academic.loadFailed,
            // Nothing: this is the read failing. A write that failed says so
            // beside the control that was pressed, where the reader is looking.
            wrote: 'nothing',
            traceId: `web_${Date.now().toString(36)}`,
            onRetry: () => load(),
          };
    }
    if (!view) return { kind: 'loading' };
    return { kind: 'ready' };
  }, [failure, view, t, user.roles, load]);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="min-w-0">
          <h1 className="m-0 text-[25px] font-extrabold leading-tight tracking-[-0.6px]">
            {t.academic.title}
          </h1>
          <p className="m-0 mt-1 max-w-[70ch] text-[12.5px] text-muted-foreground">
            {t.academic.lead}
          </p>
        </span>
        <GoLink
          to="/settings/assessment"
          className="inline-flex h-9 items-center rounded-chip border border-border-strong bg-card px-4 text-body font-medium"
          data-action="open-assessment-schemes"
        >
          {t.assessmentSchemes.fromAcademic}
        </GoLink>
      </header>

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-5">
            <div className="h-16 animate-pulse rounded-section bg-[var(--cos-state-loading-bg)]" />
            <div className="grid gap-5 lg:grid-cols-[minmax(280px,380px)_1fr]">
              <div className="h-80 animate-pulse rounded-section bg-[var(--cos-state-loading-bg)]" />
              <div className="h-80 animate-pulse rounded-section bg-[var(--cos-state-loading-bg)]" />
            </div>
          </div>
        }
      >
        {view ? (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-stretch gap-4">
              <PickerCard
                icon={<YearIcon />}
                label={t.academic.year}
                value={year ?? view.academicYear}
                onChange={(next) => {
                  if (next && next !== view.academicYear) setHeaderYear(next);
                }}
                options={view.years.map((y) => ({ value: y, label: y }))}
                {...(canWrite
                  ? {
                      action: (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setError(null);
                            setAsking('year');
                          }}
                          data-action="add-year"
                        >
                          <Plus aria-hidden="true" />
                          {t.academic.addYear}
                        </Button>
                      ),
                    }
                  : {})}
              />

              {/* Only where there is a choice to make. */}
              {manyCampuses ? (
                <PickerCard
                  icon={<CampusIcon />}
                  label={t.academic.campus}
                  value={campus}
                  onChange={setCampus}
                  clearable
                  placeholder={t.academic.allCampuses}
                  options={branches.map((b) => ({ value: b.id, label: b.name }))}
                />
              ) : null}

              {/*
                The tiles take their share of the row rather than sitting at
                their natural width with a gap after them. Four things across
                one band, each free to grow: a row that stops two thirds of the
                way across reads as a layout that has failed to load the rest.
              */}
              <StatTile
                label={t.academic.classes}
                value={String(classes.length)}
                icon={<ClassesIcon />}
                tint="academics"
                className="min-w-[150px] flex-1"
              />
              <StatTile
                label={t.academic.subjects}
                value={String(subjects.filter((s) => s.active).length)}
                icon={<SubjectsIcon />}
                tint="success"
                className="min-w-[150px] flex-1"
              />
            </div>

            {!canWrite ? (
              <p className="m-0 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] px-3 py-2 text-[12.5px] text-muted-foreground">
                {t.academic.readOnly}
              </p>
            ) : null}

            {error ? (
              <p className="m-0 text-[12.5px] text-destructive" role="alert">
                {error}
              </p>
            ) : null}

            <div className="grid items-start gap-5 lg:grid-cols-[minmax(280px,380px)_1fr]">
              <ClassRail
                classes={classes}
                campusOf={campusOf}
                showCampus={showCampus}
                /*
                 * One campus's worth, which is when an order means something.
                 * A single-campus school always qualifies; a multi-campus one
                 * has to pick, because an ordinal is per campus and two of
                 * them interleaved have no single sequence to drop into.
                 */
                oneCampus={!manyCampuses || campus !== ''}
                busy={busy}
                onReorder={(ids) => run(() => source.reorderClasses(ids))}
                selectedId={klass?.id ?? null}
                onSelect={(id) => {
                  setSelected(id);
                  // Back to Sections, because that is what somebody clicking a
                  // class came to see. Keeping the Class details tab open
                  // across a change of class shows facts about a class nobody
                  // asked about.
                  setTab('sections');
                }}
                canWrite={canWrite}
                onAdd={() => {
                  setError(null);
                  setAsking('class');
                }}
              />

              <div className="flex min-w-0 flex-col gap-5">
                <ClassDetail
                  klass={klass}
                  index={klass ? classes.indexOf(klass) : 0}
                  campus={klass ? campusOf(klass.branchId) : ''}
                  canWrite={canWrite}
                  busy={busy}
                  tab={tab}
                  onTab={setTab}
                  onRename={(name) => klass && run(() => source.amendClass(klass.id, { name }))}
                  onToggle={() =>
                    klass && run(() => source.amendClass(klass.id, { active: !klass.active }))
                  }
                  onDelete={() =>
                    klass && setDoomed({ kind: 'class', id: klass.id, name: klass.name })
                  }
                  onAddSection={() => {
                    setError(null);
                    setAsking('section');
                  }}
                  onEditSection={(section: AcademicSection) => {
                    setError(null);
                    setEditing(section);
                  }}
                  onToggleSection={(section: AcademicSection) =>
                    run(() => source.amendSection(section.id, { active: !section.active }))
                  }
                  onDeleteSection={(section: AcademicSection) =>
                    setDoomed({
                      kind: 'section',
                      id: section.id,
                      // The label the rest of the console uses, so the word
                      // somebody has to type is the one they can see.
                      name: klass ? `${klass.name} ${section.name}` : section.name,
                    })
                  }
                />

                <SubjectsPanel
                  subjects={subjects}
                  classes={classes}
                  /*
                   * Narrowed by the campus filter, so a new subject lands where
                   * the reader is looking. Passing every campus is what let
                   * "English" be created at Anna Nagar while Mogappair was on
                   * screen - saved, then hidden by the filter above it, which
                   * reads as a save that silently failed.
                   */
                  branches={campus ? branches.filter((b) => b.id === campus) : branches}
                  campusOf={campusOf}
                  showCampus={showCampus}
                  canWrite={canWrite}
                  busy={busy}
                  onAdd={(code, name, branchId) =>
                    run(() =>
                      source.createSubject({
                        code,
                        name,
                        academicYear: view.academicYear,
                        ...(branchId ? { branchId } : {}),
                      }),
                    )
                  }
                  onManage={() => {
                    setError(null);
                    setAsking('subjects');
                  }}
                  onRename={(subject, name) =>
                    run(() => source.amendSubject(subject.id, { name }))
                  }
                  onToggle={(subject: AcademicSubject) =>
                    run(() => source.amendSubject(subject.id, { active: !subject.active }))
                  }
                  onExamOptional={(subject: AcademicSubject, examOptional: boolean) =>
                    run(() => source.amendSubject(subject.id, { examOptional }))
                  }
                  onDelete={(subject: AcademicSubject) =>
                    setDoomed({ kind: 'subject', id: subject.id, name: subject.name })
                  }
                />
              </div>
            </div>
          </div>
        ) : null}
      </Screen>

      {asking === 'class' && view ? (
        <AddClassDialog
          academicYear={view.academicYear}
          branches={campus ? branches.filter((b) => b.id === campus) : branches}
          busy={busy}
          error={error}
          onSave={(name, branchId) =>
            run(() =>
              source.createClass({
                name,
                academicYear: view.academicYear,
                ...(branchId ? { branchId } : campus ? { branchId: campus } : {}),
              }),
            )
          }
          onClose={() => setAsking(null)}
        />
      ) : null}

      {asking === 'year' && view ? (
        <AddYearDialog
          current={view.academicYear}
          years={view.years}
          busy={busy}
          error={error}
          canCopy={!!source.copyYear}
          onSave={(to, copySetup) => {
            if (copySetup && source.copyYear) {
              run(() => source.copyYear!(view.academicYear, to));
              return;
            }
            // An empty year exists once something is put in it; until then
            // the screen holds it, and every create sends it as the year.
            setView({
              ...view,
              academicYear: to,
              years: [...new Set([...view.years, to])].sort().reverse(),
              classes: [],
              subjects: [],
              terms: [],
            });
            setYear(to);
            setSelected(null);
            setAsking(null);
          }}
          onClose={() => setAsking(null)}
        />
      ) : null}

      {asking === 'section' && klass ? (
        <SectionDialog
          klass={klass}
          busy={busy}
          error={error}
          onSave={(body) => run(() => source.createSection(klass.id, body as NewSection))}
          onClose={() => setAsking(null)}
        />
      ) : null}

      {editing && klass ? (
        <SectionDialog
          key={editing.id}
          klass={klass}
          section={editing}
          busy={busy}
          error={error}
          {...(source.classTeacherOptions
            ? { loadTeachers: () => source.classTeacherOptions!(editing.id) }
            : {})}
          onSave={(body, grant) =>
            run(async () => {
              const next = await source.amendSection(editing.id, body);
              // The role after the pick, through the people screen's own grant.
              // If it is refused the pick still stands: show the new year and
              // say why, rather than pretend nothing was saved.
              if (grant && source.grantClassTeacherRole) {
                try {
                  await source.grantClassTeacherRole(grant.userId, grant.roleId, klass.branchId);
                } catch (e) {
                  setView(next);
                  throw new AcademicError(
                    e instanceof AcademicError ? e.status : 0,
                    t.academic.classTeacherRoleFailed(e instanceof Error ? e.message : ''),
                  );
                }
              }
              return next;
            })
          }
          onClose={() => setEditing(null)}
        />
      ) : null}

      {asking === 'subjects' ? (
        <SubjectClassesDialog
          subjects={subjects}
          classes={classes}
          busy={busy}
          error={error}
          onToggle={(subject, classId, on) =>
            run(
              () =>
                source.setSubjectClasses(
                  subject.id,
                  on
                    ? [...subject.classIds, classId]
                    : subject.classIds.filter((id) => id !== classId),
                ),
              // Stays open: the reader is halfway through a grid.
              false,
            )
          }
          onSetAll={(subject, classIds) =>
            run(() => source.setSubjectClasses(subject.id, classIds), false)
          }
          onClose={() => setAsking(null)}
        />
      ) : null}

      <ConfirmDelete
        open={doomed !== null}
        title={doomed ? deleteTitle(doomed, t) : ''}
        body={doomed ? deleteBody(doomed, t) : ''}
        confirmWord={doomed?.name ?? ''}
        confirmLabel={doomed ? deleteConfirm(doomed, t) : ''}
        typePrompt={t.academic.typeToConfirm(doomed?.name ?? '')}
        cancelLabel={t.academic.cancel}
        busy={busy}
        error={error}
        onConfirm={() => {
          if (!doomed) return;
          if (doomed.kind === 'class') run(() => source.deleteClass(doomed.id));
          else if (doomed.kind === 'section') run(() => source.deleteSection(doomed.id));
          else run(() => source.deleteSubject(doomed.id));
        }}
        onClose={() => {
          setDoomed(null);
          setError(null);
        }}
      />
    </div>
  );
}

type Strings = ReturnType<typeof useStrings>;

function deleteTitle(doomed: Doomed, t: Strings): string {
  if (doomed.kind === 'class') return t.academic.deleteClassTitle;
  if (doomed.kind === 'section') return t.academic.deleteSectionTitle;
  return t.academic.deleteSubjectTitle;
}

function deleteBody(doomed: Doomed, t: Strings): string {
  if (doomed.kind === 'class') return t.academic.deleteClassBody(doomed.name);
  if (doomed.kind === 'section') return t.academic.deleteSectionBody(doomed.name);
  return t.academic.deleteSubjectBody(doomed.name);
}

function deleteConfirm(doomed: Doomed, t: Strings): string {
  if (doomed.kind === 'class') return t.academic.deleteClassConfirm;
  if (doomed.kind === 'section') return t.academic.deleteSectionConfirm;
  return t.academic.deleteSubjectConfirm;
}
