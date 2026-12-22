import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type {
  AcademicClass,
  AcademicSection,
  AcademicSubject,
  ClassTeacherOptions,
  NewSection,
  SectionEdit,
} from './academic.source.js';

/** The role to give alongside the pick, when the chosen teacher lacks it. */
export interface ClassTeacherGrant {
  userId: string;
  roleId: string;
}

/**
 * Adding a class.
 *
 * A dialog rather than the inline box the rail used to carry. The rail is a
 * list somebody reads to find a class; a permanent text input at the bottom of
 * it is a second thing competing for the same attention, and it gave the one
 * destructive-adjacent action on the panel the least ceremony of anything on
 * the screen. The year is shown and not editable here - it is chosen once, at
 * the top of the page, and a second place to set it is a second place to set
 * it wrongly.
 */
export function AddClassDialog({
  academicYear,
  branches,
  busy,
  error,
  onSave,
  onClose,
}: {
  academicYear: string;
  branches: readonly { id: string; name: string }[];
  busy: boolean;
  error?: string | null | undefined;
  onSave: (name: string, branchId?: string) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const [name, setName] = useState('');
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const many = branches.length > 1;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t.academic.addClass}</DialogTitle>
          <DialogDescription>{t.academic.addClassLead(academicYear)}</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || busy) return;
            onSave(name.trim(), many ? branchId : undefined);
          }}
        >
          <Field label={t.academic.className} hint={t.academic.classHint}>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              required
            />
          </Field>

          {/* Only where there is a choice to make. */}
          {many ? (
            <Field label={t.academic.campus}>
              <Select
                label={t.academic.campus}
                value={branchId}
                onChange={setBranchId}
                options={branches.map((b) => ({ value: b.id, label: b.name }))}
              />
            </Field>
          ) : null}

          {error ? (
            <p className="m-0 text-[12.5px] text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.academic.cancel}
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {t.academic.addClass}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Adding a section, or editing one.
 *
 * Room and seats are optional and say so, because a school naming 8-C in
 * August has often not decided either, and a form that demands them collects
 * a number somebody invented to get past the form. The same dialog edits, so
 * a room decided in September is set where it would have been typed in August.
 */
export function SectionDialog({
  klass,
  section,
  busy,
  error,
  loadTeachers,
  onSave,
  onClose,
}: {
  klass: AcademicClass;
  /** Present when editing. */
  section?: AcademicSection | undefined;
  busy: boolean;
  error?: string | null | undefined;
  /**
   * Who may lead this section (S4-WEB-121). Editing only - the list is asked
   * of a section that exists - and only when the source offers it.
   */
  loadTeachers?: (() => Promise<ClassTeacherOptions>) | undefined;
  onSave: (body: NewSection | SectionEdit, grant?: ClassTeacherGrant) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const a = t.academic;
  const [name, setName] = useState(section?.name ?? '');
  const [room, setRoom] = useState(section?.room ?? '');
  const [capacity, setCapacity] = useState(section?.capacity ? String(section.capacity) : '');
  const title = section ? t.academic.editSection : t.academic.addSection;

  // The class teacher picker. Empty string is "no class teacher".
  const picking = Boolean(section && loadTeachers);
  const [teachers, setTeachers] = useState<ClassTeacherOptions | null>(null);
  const [teachersFailed, setTeachersFailed] = useState(false);
  const [teacherId, setTeacherId] = useState(section?.classTeacherId ?? '');
  const [search, setSearch] = useState('');
  const [giveRole, setGiveRole] = useState(true);

  // Once, when the dialog opens. The caller passes a fresh function on every
  // render, so depending on it would reload the list on every keystroke.
  const [load] = useState(() => loadTeachers);
  useEffect(() => {
    if (!picking || !load) return;
    let live = true;
    load().then(
      (list) => live && setTeachers(list),
      () => live && setTeachersFailed(true),
    );
    return () => {
      live = false;
    };
  }, [picking, load]);

  const chosen = teachers?.items.find((i) => i.userId === teacherId) ?? null;
  // Narrowed by the search box, but the one already chosen always stays in
  // the list - a Select whose value is not among its options shows nothing.
  const groups = useMemo(() => {
    if (!teachers) return [];
    const q = search.trim().toLowerCase();
    const shown = teachers.items.filter(
      (i) =>
        i.userId === teacherId ||
        !q ||
        [i.fullName, i.employeeNo ?? '', i.designation ?? ''].some((v) => v.toLowerCase().includes(q)),
    );
    const option = (i: (typeof shown)[number]) => ({
      value: i.userId,
      label: i.employeeNo ? `${i.fullName} · ${i.employeeNo}` : i.fullName,
      ...(i.designation ? { hint: i.designation } : {}),
    });
    return [
      { label: a.classTeacherTeaching, options: shown.filter((i) => i.category === 'teaching').map(option) },
      { label: a.classTeacherOthers, options: shown.filter((i) => i.category !== 'teaching').map(option) },
    ].filter((g) => g.options.length > 0);
  }, [teachers, search, teacherId, a]);

  const grantFor = (): ClassTeacherGrant | undefined =>
    chosen && !chosen.holdsRole && giveRole && teachers?.classTeacherRoleId
      ? { userId: chosen.userId, roleId: teachers.classTeacherRoleId }
      : undefined;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md" data-dialog="section">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {section
              ? t.academic.editSectionLead(`${klass.name} ${section.name}`)
              : t.academic.addSectionLead(klass.name)}
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = name.trim();
            if (!trimmed || busy) return;
            const seats = Number.parseInt(capacity, 10);
            const capped = Number.isFinite(seats) && seats > 0;
            // The teacher is sent only once the list has loaded: a failed list
            // must not read as "clear the class teacher".
            const teacher = picking && teachers ? { classTeacherId: teacherId || null } : {};
            onSave(
              section
                ? // Empty clears on an edit: room as "", seats as null.
                  { name: trimmed, room: room.trim(), capacity: capped ? seats : null, ...teacher }
                : {
                    name: trimmed,
                    ...(room.trim() ? { room: room.trim() } : {}),
                    ...(capped ? { capacity: seats } : {}),
                  },
              grantFor(),
            );
          }}
        >
          <Field label={t.academic.sectionName} hint={t.academic.sectionHint}>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              required
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.academic.room} hint={t.academic.roomHint}>
              <Input value={room} onChange={(e) => setRoom(e.target.value)} maxLength={60} />
            </Field>
            <Field label={t.academic.capacity} hint={t.academic.optional}>
              <Input
                type="number"
                min={1}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </Field>
          </div>

          {picking ? (
            <Field label={a.classTeacher} hint={a.classTeacherHint}>
              {teachersFailed ? (
                <p className="m-0 text-meta text-destructive" data-part="teachers-failed">
                  {a.classTeacherFailed}
                </p>
              ) : !teachers ? (
                <p className="m-0 flex items-center gap-2 text-meta text-muted-foreground" data-part="teachers-loading">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  {a.classTeacherLoading}
                </p>
              ) : teachers.items.length === 0 ? (
                <p className="m-0 text-meta text-muted-foreground" data-part="teachers-empty">
                  {a.classTeacherEmpty}
                </p>
              ) : (
                <div className="flex flex-col gap-2" data-part="class-teacher">
                  {teachers.items.length > 8 ? (
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={a.classTeacherSearch}
                      aria-label={a.classTeacherSearch}
                      data-field="teacher-search"
                    />
                  ) : null}
                  <Select
                    label={a.classTeacher}
                    value={teacherId}
                    onChange={(v) => setTeacherId(v)}
                    clearable
                    placeholder={a.classTeacherNone}
                    options={[]}
                    groups={groups}
                  />
                  {chosen && chosen.classTeacherOf.length > 0 ? (
                    <p className="m-0 text-meta text-muted-foreground" data-part="also-leads">
                      {a.classTeacherAlso(chosen.classTeacherOf.join(', '))}
                    </p>
                  ) : null}
                  {chosen ? (
                    chosen.holdsRole ? (
                      <p className="m-0 text-meta text-muted-foreground" data-part="has-role">
                        {a.classTeacherHasRole}
                      </p>
                    ) : teachers.classTeacherRoleId ? (
                      <label className="flex items-center gap-2 text-body" data-part="give-role">
                        <Checkbox checked={giveRole} onCheckedChange={(v) => setGiveRole(v === true)} />
                        {a.classTeacherGiveRole}
                      </label>
                    ) : (
                      <p className="m-0 text-meta text-destructive" data-part="no-role">
                        {a.classTeacherNoRole}
                      </p>
                    )
                  ) : null}
                </div>
              )}
            </Field>
          ) : null}

          {error ? (
            <p className="m-0 text-[12.5px] text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.academic.cancel}
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {section ? t.academic.save : t.academic.addSection}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Which classes take which subjects, as a grid.
 *
 * A tick box per pair, rather than a picker inside each subject row. "Which
 * classes take Physics" is read far more often than it is changed, and the
 * question a school actually asks in August is the transpose of it - "what
 * does 8-B study" - which a row of pickers cannot answer at all. A grid
 * answers both by being looked at.
 *
 * Each tick saves on its own. A dialog with a Save button would make the whole
 * grid one transaction, and a browser closed halfway through would leave a
 * timetable nobody chose.
 */
export function SubjectClassesDialog({
  subjects,
  classes,
  busy,
  error,
  onToggle,
  onSetAll,
  onClose,
}: {
  subjects: readonly AcademicSubject[];
  classes: readonly AcademicClass[];
  busy: boolean;
  error?: string | null | undefined;
  onToggle: (subject: AcademicSubject, classId: string, on: boolean) => void;
  /**
   * Every class in the row, on or off, in one request.
   *
   * Not a loop over `onToggle`. Fourteen requests would be fourteen audit rows
   * for one decision, and each one is built from the row's classIds as they
   * were at the time - so the fourteenth would be sent from a list thirteen
   * writes out of date and would undo the other twelve.
   */
  onSetAll: (subject: AcademicSubject, classIds: string[]) => void;
  onClose: () => void;
}) {
  const t = useStrings();

  /** The ids on screen, which is what "all" can honestly mean here. */
  const shownIds = classes.map((c) => c.id);

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        /*
         * Wide, because the grid is the point.
         *
         * Twelve subjects against fourteen classes is a table, not a form, and
         * the narrower the dialog the more of it is reached by scrolling
         * sideways - which is where somebody loses track of which column they
         * are ticking. Capped against the viewport so it does not run off a
         * laptop.
         */
        className="max-w-[min(1120px,94vw)]"
        /*
         * A click on the scrim does not close this one.
         *
         * Every other dialog here is a form with a Cancel: dismissing it
         * abandons something unsent, which is what a scrim click means. This
         * one has already saved each tick, so there is nothing to abandon -
         * and somebody working across a wide grid will eventually click just
         * past its edge. Losing their place for that is a punishment for
         * missing. Escape and Done still close it, and so does the X.
         */
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t.academic.manageSubjects}</DialogTitle>
          <DialogDescription>{t.academic.manageSubjectsLead}</DialogDescription>
        </DialogHeader>

        {error ? (
          <p className="m-0 text-[12.5px] text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        {classes.length === 0 ? (
          <p className="m-0 py-8 text-center text-[12.5px] text-muted-foreground">
            {t.academic.noClassesToTeach}
          </p>
        ) : (
          <div className="max-h-[62vh] overflow-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border">
                  {/* Sticky, because a grid of twelve subjects against fourteen
                      classes is scrolled, and a tick with no column heading in
                      sight is a tick against a guess. */}
                  <th
                    scope="col"
                    className="sticky left-0 top-0 z-10 bg-card pb-2 pr-3 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--cos-color-text-faint)]"
                  >
                    {t.academic.subjectName}
                  </th>
                  {classes.map((c) => (
                    <th
                      key={c.id}
                      scope="col"
                      className="sticky top-0 z-10 bg-card px-2 pb-2 text-center text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--cos-color-text-faint)]"
                    >
                      {c.name}
                    </th>
                  ))}
                  {/* The row switch's column. Headed, so the column is not an
                      unexplained gutter at the end of the table. */}
                  <th
                    scope="col"
                    className="sticky top-0 z-10 bg-card pb-2 pl-3 text-right text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--cos-color-text-faint)]"
                  >
                    {t.academic.everyClass}
                  </th>
                </tr>
              </thead>
              <tbody>
                {subjects.map((subject) => {
                  const on = shownIds.filter((id) => subject.classIds.includes(id));
                  const allOn = shownIds.length > 0 && on.length === shownIds.length;

                  /*
                   * Union and difference, not replacement.
                   *
                   * `classes` here is already narrowed by the page's campus
                   * filter, so "all" can only honestly mean "all of the ones
                   * on screen". Sending just those would quietly drop whatever
                   * this subject is taught to at the campus that is hidden -
                   * a button labelled "All" removing something is the worst
                   * kind of surprise, and the same trap the add form fell into
                   * with campuses once already.
                   */
                  const next = allOn
                    ? subject.classIds.filter((id) => !shownIds.includes(id))
                    : [...new Set([...subject.classIds, ...shownIds])];

                  return (
                    <tr key={subject.id} className="border-b border-border last:border-0">
                      <th
                        scope="row"
                        className="sticky left-0 bg-card py-2 pr-3 text-left text-[12.5px] font-semibold"
                      >
                        <span className="mr-2 rounded-[4px] bg-[var(--cos-state-loading-bg)] px-1.5 py-0.5 font-mono text-[11px]">
                          {subject.code}
                        </span>
                        {subject.name}
                      </th>

                      {classes.map((c) => {
                        const ticked = subject.classIds.includes(c.id);
                        return (
                          <td key={c.id} className="px-2 py-2 text-center">
                            <input
                              type="checkbox"
                              checked={ticked}
                              disabled={busy}
                              onChange={() => onToggle(subject, c.id, !ticked)}
                              aria-label={`${subject.name} — ${c.name}`}
                            />
                          </td>
                        );
                      })}

                      <td className="py-2 pl-3 text-right">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy || shownIds.length === 0}
                          onClick={() => onSetAll(subject, next)}
                          /*
                           * The count is in the label rather than beside it.
                           * "All" on a row that is already complete says
                           * nothing about what pressing it will do; "3 of 9"
                           * and "Clear" between them say both.
                           */
                          aria-label={
                            allOn
                              ? t.academic.clearEveryClass(subject.name)
                              : t.academic.tickEveryClass(subject.name)
                          }
                        >
                          {allOn ? t.academic.clear : t.academic.selectAll}
                        </Button>
                        <span className="ml-2 text-[11px] tabular-nums text-muted-foreground">
                          {t.academic.ofTotal(on.length, shownIds.length)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <DialogFooter>
          <Button type="button" onClick={onClose}>
            {t.academic.done}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The years either side of those the school has, two each way (S4-WEB-129),
 * after any missing between them (S4-WEB-137). Adding 2024-25 beside 2026-27
 * leaves 2025-26 inside the range, where "two past each end" never reaches it;
 * the gap comes first because filling it is what a school that skipped one is
 * here to do.
 */
export function yearsToAdd(years: readonly string[]): { value: string; before: boolean }[] {
  const starts = years.map((y) => Number(y.slice(0, 4))).filter((n) => Number.isFinite(n));
  if (!starts.length) return [];
  const label = (n: number) => `${n}-${String((n + 1) % 100).padStart(2, '0')}`;
  const low = Math.min(...starts);
  const high = Math.max(...starts);
  const gaps: { value: string; before: boolean }[] = [];
  for (let n = high - 1; n > low; n--) gaps.push({ value: label(n), before: true });
  return [
    ...gaps,
    { value: label(low - 1), before: true },
    { value: label(low - 2), before: true },
    { value: label(high + 1), before: false },
    { value: label(high + 2), before: false },
  ].filter((y) => !years.includes(y.value));
}

/**
 * Add an academic year (S4-WEB-129): an earlier or later one, started from
 * this year's setup or empty.
 */
export function AddYearDialog({
  current,
  years,
  busy,
  error,
  canCopy,
  onSave,
  onClose,
}: {
  current: string;
  years: readonly string[];
  busy: boolean;
  error: string | null;
  canCopy: boolean;
  onSave: (year: string, copySetup: boolean) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const a = t.academic;
  const choices = useMemo(() => yearsToAdd(years), [years]);
  const [year, setYear] = useState(() => choices[0]?.value ?? '');
  const [copySetup, setCopySetup] = useState(canCopy);

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[min(90vh,640px)] w-[calc(100vw-2rem)] max-w-[520px] flex-col gap-0 overflow-hidden p-0"
        data-dialog="add-year"
      >
        <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
          <DialogTitle>{a.addYearTitle}</DialogTitle>
          <DialogDescription>{a.addYearLead}</DialogDescription>
        </DialogHeader>
        <form
          id="add-year-form"
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (year) onSave(year, copySetup);
          }}
        >
          <Field label={a.whichYear}>
            <Select
              id="add-year-which"
              label={a.whichYear}
              value={year}
              onChange={setYear}
              options={choices.map((c) => ({ value: c.value, label: c.before ? a.previousYear(c.value) : a.nextYear(c.value) }))}
            />
          </Field>
          {canCopy ? (
            <label className="flex cursor-pointer items-start gap-2.5 text-body">
              <Checkbox checked={copySetup} onCheckedChange={(v) => setCopySetup(v === true)} data-action="copy-setup" className="mt-0.5" />
              <span className="flex flex-col gap-0.5">
                <span>{a.copySetup(current)}</span>
                <span className="text-meta text-muted-foreground">{a.copySetupNote}</span>
              </span>
            </label>
          ) : null}
          {!copySetup ? <p className="m-0 text-meta text-muted-foreground" data-part="empty-year">{a.emptyYearNote}</p> : null}
        </form>
        <DialogFooter className="flex-wrap justify-between px-6 py-4">
          <span className="min-w-0 flex-1">
            {error ? (
              <p className="m-0 text-meta font-medium text-destructive" role="alert" data-part="refused">
                {error}
              </p>
            ) : null}
          </span>
          <span className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              {a.addYearCancel}
            </Button>
            <Button type="submit" form="add-year-form" disabled={busy || !year} data-action="add-year-save">
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {a.addYearSave}
            </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
