import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, DoorOpen, Loader2, Pencil, Plus, RotateCcw, Trash2, Users, X } from 'lucide-react';
import { Screen } from '../components/index.js';
import type { ScreenStatus } from '../components/index.js';
import { Badge, Button, ConfirmDelete, Input, Select } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { cn } from '../lib/cn.js';
import { AcademicError } from './academic.source.js';
import type {
  AcademicClass,
  AcademicSection,
  AcademicSource,
  AcademicSubject,
  AcademicYearView,
} from './academic.source.js';

/**
 * Academic settings: the classes, sections and subjects a school authors.
 *
 * Three things in one panel because they are one thought. A section only means
 * anything under its class, and a subject is read as "which classes take it" -
 * splitting them across screens would make the reader hold the year in their
 * head while navigating, and the year is the thing most easily got wrong here.
 *
 * Which is why the year is named in the heading rather than sitting in a
 * dropdown nobody reads. A class is a class IN a year: the same grade next July
 * is a different set of children, so editing 2026-27 while believing it is
 * 2027-28 is the one mistake this screen can make that cannot be seen
 * afterwards.
 */
export interface AcademicPanelProps {
  source: AcademicSource;
  /** False draws the whole panel read-only. Authoring is the principal's. */
  canWrite: boolean;
  /** The reader's roles, for the no-permission state to name them. */
  roles: readonly string[];
}

/** What is being deleted, and therefore which sentence the dialog says. */
type Doomed =
  | { kind: 'class'; id: string; name: string }
  | { kind: 'section'; id: string; name: string }
  | { kind: 'subject'; id: string; name: string };

export function AcademicPanel({ source, canWrite, roles }: AcademicPanelProps) {
  const t = useStrings();
  const [view, setView] = useState<AcademicYearView | null>(null);
  const [failure, setFailure] = useState<{ status: number } | null>(null);
  const [year, setYear] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doomed, setDoomed] = useState<Doomed | null>(null);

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

  useEffect(() => load(), [load]);

  /*
   * Every write returns the whole year, so applying one is a swap rather than a
   * merge. That is the reason the endpoints are shaped that way: a panel
   * splicing a new section into the class it thinks it belongs to is a panel
   * that will eventually splice it into the wrong one.
   */
  const run = (work: () => Promise<AcademicYearView>) => {
    setBusy(true);
    setError(null);
    work()
      .then((next) => {
        setView(next);
        setYear(next.academicYear);
        setDoomed(null);
      })
      .catch((e: unknown) => {
        setError(e instanceof AcademicError ? e.message : t.academic.loadFailed);
      })
      .finally(() => setBusy(false));
  };

  const classes = view?.classes ?? [];
  const klass = classes.find((c) => c.id === selected) ?? classes[0] ?? null;

  // The selection follows the year rather than surviving it: a class id from
  // 2025-26 means nothing in 2026-27, and a panel pointing at it draws an empty
  // section list beside a full class list.
  useEffect(() => setSelected(null), [view?.academicYear]);

  const status: ScreenStatus = useMemo(() => {
    if (failure) {
      return failure.status === 403
        ? {
            kind: 'noPermission',
            module: t.academic.title.toLowerCase(),
            roles: [...roles],
            onRefused: () => undefined,
          }
        : {
            kind: 'error',
            what: t.academic.loadFailed,
            // Nothing: this is the read failing. A write that failed says so
            // beside the control that was pressed, where the reader is looking.
            wrote: 'nothing',
            traceId: `web_${Date.now().toString(36)}`,
            onRetry: () => load(year ?? undefined),
          };
    }
    if (!view) return { kind: 'loading' };
    return { kind: 'ready' };
    // `year` is read inside onRetry only, and including it would rebuild the
    // status object on every year change for no visible difference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failure, view, t, roles, load]);

  return (
    <div className="flex flex-col gap-5">
      {/*
        The year, named rather than assumed.

        A class is a class IN a year - next July's Grade 8 is a different set of
        children - so editing 2026-27 while believing it is 2027-28 is the one
        mistake this screen can make that cannot be seen afterwards. The picker
        is the heading of the whole panel for that reason, not a filter tucked
        into a corner.
      */}
      {view && view.years.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-section border border-border bg-card px-4 py-3">
          <label className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
              {t.academic.year}
            </span>
            <Select
              label={t.academic.year}
              value={year ?? view.academicYear}
              onChange={(next) => load(next)}
              options={view.years.map((y) => ({ value: y, label: y }))}
            />
          </label>

          <span className="text-[11.5px] text-muted-foreground">
            {t.academic.classCount(view.classes.length)} ·{' '}
            {t.academic.subjectCount(view.subjects.filter((s) => s.active).length)}
          </span>
        </div>
      ) : null}

      {!canWrite ? (
        <p className="m-0 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] px-3 py-2 text-[12.5px] text-muted-foreground">
          {t.academic.readOnly}
        </p>
      ) : null}

      {error ? (
        <p className="m-0 text-[12.5px] text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <div className="h-72 animate-pulse rounded-card bg-[var(--ais-state-loading-bg)]" />
        }
      >
        {view ? (
          <div className="flex flex-col gap-5">
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(240px,320px)_1fr]">
              <ClassRail
                classes={classes}
                branches={view.branches}
                selectedId={klass?.id ?? null}
                onSelect={setSelected}
                canWrite={canWrite}
                busy={busy}
                onAdd={(name, branchId) =>
                  run(() =>
                    source.createClass({
                      name,
                      academicYear: view.academicYear,
                      ...(branchId ? { branchId } : {}),
                    }),
                  )
                }
              />

              <SectionPanel
                klass={klass}
                canWrite={canWrite}
                busy={busy}
                onAdd={(body) => klass && run(() => source.createSection(klass.id, body))}
                onRename={(id, name) => run(() => source.amendSection(id, { name }))}
                onToggle={(section) =>
                  run(() => source.amendSection(section.id, { active: !section.active }))
                }
                onDelete={(section) =>
                  setDoomed({
                    kind: 'section',
                    id: section.id,
                    name: klass ? `${klass.name} ${section.name}` : section.name,
                  })
                }
                onRenameClass={(name) => klass && run(() => source.amendClass(klass.id, { name }))}
                onToggleClass={() =>
                  klass && run(() => source.amendClass(klass.id, { active: !klass.active }))
                }
                onDeleteClass={() =>
                  klass && setDoomed({ kind: 'class', id: klass.id, name: klass.name })
                }
              />
            </div>

            <SubjectPanel
              subjects={view.subjects}
              classes={classes}
              branches={view.branches}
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
              onRename={(id, name) => run(() => source.amendSubject(id, { name }))}
              onToggle={(subject) =>
                run(() => source.amendSubject(subject.id, { active: !subject.active }))
              }
              onSetClasses={(id, classIds) => run(() => source.setSubjectClasses(id, classIds))}
              onDelete={(subject) =>
                setDoomed({ kind: 'subject', id: subject.id, name: subject.name })
              }
            />
          </div>
        ) : null}
      </Screen>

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

// ------------------------------------------------------------- the class rail

function ClassRail({
  classes,
  branches,
  selectedId,
  onSelect,
  canWrite,
  busy,
  onAdd,
}: {
  classes: readonly AcademicClass[];
  branches: readonly { id: string; name: string }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  canWrite: boolean;
  busy: boolean;
  onAdd: (name: string, branchId?: string) => void;
}) {
  const t = useStrings();
  const [adding, setAdding] = useState('');
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');

  /*
   * The campus, shown only where there is more than one.
   *
   * "Grade 6" is unique within a campus and a year, not across them, so a
   * two-campus school has two rows reading "Grade 6" and no way to tell which
   * is which - which the seeded school proved the first time this ran. At a
   * single-campus school the same line would be a word repeated on every row,
   * so it is not drawn at all.
   */
  const manyCampuses = branches.length > 1;
  const campusOf = (id: string) => branches.find((b) => b.id === id)?.name ?? '';

  return (
    <nav
      className="flex flex-col gap-1 rounded-section border border-border bg-card p-3"
      aria-label={t.academic.classes}
    >
      <div className="flex items-center justify-between px-2 pb-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
          {t.academic.classes}
        </span>
        <Badge tone="selected">{t.academic.classCount(classes.length)}</Badge>
      </div>

      {classes.length === 0 ? (
        <div className="px-2 py-6 text-center">
          <p className="m-0 text-[13px] font-semibold">{t.academic.noClasses}</p>
          <p className="m-0 mt-1 text-[11.5px] text-muted-foreground">{t.academic.noClassesLead}</p>
        </div>
      ) : null}

      {classes.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => onSelect(c.id)}
          aria-current={c.id === selectedId}
          className={cn(
            'flex items-center justify-between gap-2 rounded-inner px-3 py-2 text-left transition-colors',
            c.id === selectedId
              ? 'bg-[var(--ais-color-accent-selected-bg)] text-[var(--ais-color-accent-selected-ink)]'
              : 'hover:bg-[var(--ais-state-hover-bg)]',
          )}
        >
          <span className="min-w-0">
            <span
              className={cn(
                'block truncate text-[13.5px] font-semibold',
                // A retired class is struck through rather than hidden: this is
                // the screen where turning it back on happens, so it has to be
                // findable, and it has to read as switched off at a glance.
                !c.active && 'line-through opacity-60',
              )}
            >
              {c.name}
            </span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {manyCampuses ? `${campusOf(c.branchId)} · ` : ''}
              {t.academic.sectionCount(c.sections.length)}
            </span>
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
            {c.sections.reduce((n, s) => n + s.studentCount, 0)}
          </span>
        </button>
      ))}

      {canWrite ? (
        <form
          className="mt-2 flex flex-col gap-1.5 border-t border-border pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            const name = adding.trim();
            if (!name || busy) return;
            onAdd(name, manyCampuses ? branchId : undefined);
            setAdding('');
          }}
        >
          {/* Only where there is a choice to make. Without this a two-campus
              school could only ever create classes at the first one. */}
          {manyCampuses ? (
            <Select
              label={t.academic.campus}
              value={branchId}
              onChange={setBranchId}
              options={branches.map((b) => ({ value: b.id, label: b.name }))}
            />
          ) : null}
          <div className="flex gap-1.5">
            <Input
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              placeholder={t.academic.className}
              aria-label={t.academic.addClass}
              maxLength={60}
            />
            <Button
              type="submit"
              size="icon"
              disabled={busy || !adding.trim()}
              title={t.academic.addClass}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Plus />}
            </Button>
          </div>
        </form>
      ) : null}
    </nav>
  );
}

// ---------------------------------------------------------- sections, nested

function SectionPanel({
  klass,
  canWrite,
  busy,
  onAdd,
  onRename,
  onToggle,
  onDelete,
  onRenameClass,
  onToggleClass,
  onDeleteClass,
}: {
  klass: AcademicClass | null;
  canWrite: boolean;
  busy: boolean;
  onAdd: (body: { name: string; room?: string; capacity?: number }) => void;
  onRename: (id: string, name: string) => void;
  onToggle: (section: AcademicSection) => void;
  onDelete: (section: AcademicSection) => void;
  onRenameClass: (name: string) => void;
  onToggleClass: () => void;
  onDeleteClass: () => void;
}) {
  const t = useStrings();
  const [name, setName] = useState('');
  const [room, setRoom] = useState('');
  const [capacity, setCapacity] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [renamingClass, setRenamingClass] = useState(false);
  const [classDraft, setClassDraft] = useState('');

  if (!klass) {
    return (
      <section className="flex min-h-[220px] items-center justify-center rounded-section border border-dashed border-border bg-card p-6">
        <p className="m-0 text-[12.5px] text-muted-foreground">{t.academic.pickClass}</p>
      </section>
    );
  }

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-section border border-border bg-card p-5"
      aria-label={klass.name}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-inner bg-[var(--ais-module-academics-bg)] text-[var(--ais-module-academics-ink)]">
            <Users className="size-4" />
          </span>
          <div className="min-w-0">
            {renamingClass ? (
              <form
                className="flex items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  const next = classDraft.trim();
                  if (next && next !== klass.name) onRenameClass(next);
                  setRenamingClass(false);
                }}
              >
                <Input
                  autoFocus
                  value={classDraft}
                  onChange={(e) => setClassDraft(e.target.value)}
                  maxLength={60}
                  aria-label={t.academic.className}
                />
                <Button type="submit" size="icon" variant="ghost" title={t.academic.save}>
                  <Check />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => setRenamingClass(false)}
                  title={t.academic.cancel}
                >
                  <X />
                </Button>
              </form>
            ) : (
              <h3
                className={cn(
                  'm-0 text-[17px] font-bold leading-tight',
                  !klass.active && 'line-through opacity-60',
                )}
              >
                {klass.name}
              </h3>
            )}
            <p className="m-0 mt-0.5 text-[11.5px] text-muted-foreground">
              {klass.academicYear} · {t.academic.sectionCount(klass.sections.length)}
              {klass.active ? '' : ` · ${t.academic.retired}`}
            </p>
          </div>
        </div>

        {canWrite ? (
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setClassDraft(klass.name);
                setRenamingClass(true);
              }}
            >
              <Pencil /> {t.academic.rename}
            </Button>
            <Button size="sm" variant="ghost" onClick={onToggleClass}>
              {klass.active ? <RotateCcw /> : <Check />}
              {klass.active ? t.academic.retire : t.academic.restore}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={onDeleteClass}
              title={t.academic.deleteClass(klass.name)}
            >
              <Trash2 />
            </Button>
          </div>
        ) : null}
      </header>

      {klass.sections.length === 0 ? (
        <p className="m-0 rounded-inner border border-dashed border-border px-3 py-6 text-center text-[12.5px] text-muted-foreground">
          {t.academic.noSections}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {klass.sections.map((section) => (
            <li
              key={section.id}
              className="flex flex-wrap items-center gap-3 rounded-inner border border-border px-3 py-2"
            >
              {renaming === section.id ? (
                <form
                  className="flex flex-1 items-center gap-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const next = draft.trim();
                    if (next && next !== section.name) onRename(section.id, next);
                    setRenaming(null);
                  }}
                >
                  <Input
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={40}
                    aria-label={t.academic.sectionName}
                  />
                  <Button type="submit" size="icon" variant="ghost" title={t.academic.save}>
                    <Check />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => setRenaming(null)}
                    title={t.academic.cancel}
                  >
                    <X />
                  </Button>
                </form>
              ) : (
                <>
                  <span
                    className={cn(
                      'min-w-[3rem] text-[13.5px] font-semibold',
                      !section.active && 'line-through opacity-60',
                    )}
                  >
                    {section.name}
                  </span>

                  <span className="flex flex-1 flex-wrap items-center gap-3 text-[11.5px] text-muted-foreground">
                    {section.room ? (
                      <span className="inline-flex items-center gap-1">
                        <DoorOpen className="size-3.5" /> {section.room}
                      </span>
                    ) : null}
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Users className="size-3.5" />
                      {/*
                        Against the cap when there is one, because "34" alone
                        does not say whether the room is full. Without a cap the
                        plain count is the whole truth.
                      */}
                      {section.capacity
                        ? t.academic.seats(section.studentCount, section.capacity)
                        : t.academic.studentCount(section.studentCount)}
                    </span>
                    {/* The tone the system already uses for "deliberately not
                        counted", which is what a retired section is. */}
                    {!section.active ? <Badge tone="skipped">{t.academic.retired}</Badge> : null}
                  </span>

                  {canWrite ? (
                    <span className="flex shrink-0 items-center gap-0.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        title={t.academic.rename}
                        onClick={() => {
                          setDraft(section.name);
                          setRenaming(section.id);
                        }}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        title={section.active ? t.academic.retire : t.academic.restore}
                        onClick={() => onToggle(section)}
                      >
                        {section.active ? <RotateCcw /> : <Check />}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        title={t.academic.deleteSection(section.name)}
                        onClick={() => onDelete(section)}
                      >
                        <Trash2 />
                      </Button>
                    </span>
                  ) : null}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {canWrite ? (
        <form
          className="grid gap-2 border-t border-border pt-4 sm:grid-cols-[1fr_1fr_6rem_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = name.trim();
            if (!trimmed || busy) return;
            const seats = Number.parseInt(capacity, 10);
            onAdd({
              name: trimmed,
              ...(room.trim() ? { room: room.trim() } : {}),
              ...(Number.isFinite(seats) && seats > 0 ? { capacity: seats } : {}),
            });
            setName('');
            setRoom('');
            setCapacity('');
          }}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.academic.sectionName}
            aria-label={t.academic.addSection}
            maxLength={40}
          />
          <Input
            value={room}
            onChange={(e) => setRoom(e.target.value)}
            placeholder={t.academic.room}
            aria-label={t.academic.room}
            maxLength={60}
          />
          <Input
            type="number"
            min={1}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            placeholder={t.academic.capacity}
            aria-label={t.academic.capacity}
          />
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? <Loader2 className="animate-spin" /> : <Plus />}
            {t.academic.addSection}
          </Button>
        </form>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------------ subjects

function SubjectPanel({
  subjects,
  classes,
  branches,
  canWrite,
  busy,
  onAdd,
  onRename,
  onToggle,
  onSetClasses,
  onDelete,
}: {
  subjects: readonly AcademicSubject[];
  classes: readonly AcademicClass[];
  branches: readonly { id: string; name: string }[];
  canWrite: boolean;
  busy: boolean;
  onAdd: (code: string, name: string, branchId?: string) => void;
  onRename: (id: string, name: string) => void;
  onToggle: (subject: AcademicSubject) => void;
  onSetClasses: (id: string, classIds: string[]) => void;
  onDelete: (subject: AcademicSubject) => void;
}) {
  const t = useStrings();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [picking, setPicking] = useState<string | null>(null);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');

  // Same reasoning as the class rail: a code is unique within a campus and a
  // year, so two campuses can each have a MATH and the rows must say which.
  const manyCampuses = branches.length > 1;
  const campusOf = (id: string) => branches.find((b) => b.id === id)?.name ?? '';

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-section border border-border bg-card p-5"
      aria-label={t.academic.subjects}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-inner bg-[var(--ais-module-exams-bg)] text-[var(--ais-module-exams-ink)]">
            <BookOpen className="size-4" />
          </span>
          <div className="min-w-0">
            <h3 className="m-0 text-[17px] font-bold leading-tight">{t.academic.subjects}</h3>
            <p className="m-0 mt-0.5 max-w-[64ch] text-[11.5px] text-muted-foreground">
              {t.academic.noSubjectsLead}
            </p>
          </div>
        </div>
        <Badge tone="selected">{subjects.filter((s) => s.active).length}</Badge>
      </header>

      {subjects.length === 0 ? (
        <p className="m-0 rounded-inner border border-dashed border-border px-3 py-6 text-center text-[12.5px] text-muted-foreground">
          {t.academic.noSubjects}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {subjects.map((subject) => {
            const taking = classes.filter((c) => subject.classIds.includes(c.id));
            return (
              <li key={subject.id} className="rounded-inner border border-border px-3 py-2">
                <div className="flex flex-wrap items-center gap-3">
                  {/*
                    The code in a monospace pill, because it is an identifier
                    rather than a word: MATH and MATHS differ by one character
                    and a proportional font hides exactly that difference.
                  */}
                  <span className="rounded-[4px] bg-[var(--ais-state-loading-bg)] px-1.5 py-0.5 font-mono text-[11.5px] font-semibold">
                    {subject.code}
                  </span>

                  {renaming === subject.id ? (
                    <form
                      className="flex flex-1 items-center gap-1.5"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const next = draft.trim();
                        if (next && next !== subject.name) onRename(subject.id, next);
                        setRenaming(null);
                      }}
                    >
                      <Input
                        autoFocus
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        maxLength={80}
                        aria-label={t.academic.subjectName}
                      />
                      <Button type="submit" size="icon" variant="ghost" title={t.academic.save}>
                        <Check />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => setRenaming(null)}
                        title={t.academic.cancel}
                      >
                        <X />
                      </Button>
                    </form>
                  ) : (
                    <>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span
                          className={cn(
                            'truncate text-[13.5px] font-semibold',
                            !subject.active && 'line-through opacity-60',
                          )}
                        >
                          {subject.name}
                        </span>
                        {manyCampuses ? (
                          <span className="truncate text-[11px] text-muted-foreground">
                            {campusOf(subject.branchId)}
                          </span>
                        ) : null}
                      </span>

                      <button
                        type="button"
                        onClick={() => setPicking(picking === subject.id ? null : subject.id)}
                        disabled={!canWrite}
                        className={cn(
                          'text-[11.5px] text-muted-foreground',
                          canWrite && 'underline decoration-dotted underline-offset-2',
                        )}
                      >
                        {taking.length
                          ? `${t.academic.taughtTo}: ${taking.map((c) => c.name).join(', ')}`
                          : t.academic.taughtToNobody}
                      </button>

                      {canWrite ? (
                        <span className="flex shrink-0 items-center gap-0.5">
                          <Button
                            size="icon"
                            variant="ghost"
                            title={t.academic.rename}
                            onClick={() => {
                              setDraft(subject.name);
                              setRenaming(subject.id);
                            }}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            title={subject.active ? t.academic.retire : t.academic.restore}
                            onClick={() => onToggle(subject)}
                          >
                            {subject.active ? <RotateCcw /> : <Check />}
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            title={t.academic.deleteSubject(subject.name)}
                            onClick={() => onDelete(subject)}
                          >
                            <Trash2 />
                          </Button>
                        </span>
                      ) : null}
                    </>
                  )}
                </div>

                {/*
                  The classes, as checkboxes rather than a multi-select.
                  "Which classes take Physics" is read far more often than it is
                  changed, and a closed multi-select answers it only after a
                  click. Open, every tick is both the answer and the control.
                */}
                {picking === subject.id && canWrite ? (
                  <fieldset className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 border-0 border-t border-border p-0 pt-2">
                    <legend className="sr-only">{t.academic.taughtTo}</legend>
                    {classes.map((c) => {
                      const on = subject.classIds.includes(c.id);
                      return (
                        <label key={c.id} className="flex items-center gap-1.5 text-[12px]">
                          <input
                            type="checkbox"
                            checked={on}
                            disabled={busy}
                            onChange={() =>
                              onSetClasses(
                                subject.id,
                                on
                                  ? subject.classIds.filter((id) => id !== c.id)
                                  : [...subject.classIds, c.id],
                              )
                            }
                          />
                          {c.name}
                        </label>
                      );
                    })}
                  </fieldset>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {canWrite ? (
        <form
          className={cn(
            'grid gap-2 border-t border-border pt-4',
            manyCampuses ? 'sm:grid-cols-[8rem_1fr_12rem_auto]' : 'sm:grid-cols-[8rem_1fr_auto]',
          )}
          onSubmit={(event) => {
            event.preventDefault();
            if (!code.trim() || !name.trim() || busy) return;
            onAdd(code.trim(), name.trim(), manyCampuses ? branchId : undefined);
            setCode('');
            setName('');
          }}
        >
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={t.academic.subjectCode}
            aria-label={t.academic.subjectCode}
            maxLength={20}
            className="font-mono uppercase"
          />
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.academic.subjectName}
            aria-label={t.academic.subjectName}
            maxLength={80}
          />
          {manyCampuses ? (
            <Select
              label={t.academic.campus}
              value={branchId}
              onChange={setBranchId}
              options={branches.map((b) => ({ value: b.id, label: b.name }))}
            />
          ) : null}
          <Button type="submit" disabled={busy || !code.trim() || !name.trim()}>
            {busy ? <Loader2 className="animate-spin" /> : <Plus />}
            {t.academic.addSubject}
          </Button>
        </form>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------ the three asks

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
