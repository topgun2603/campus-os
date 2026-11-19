import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Smartphone,
  Upload,
  GraduationCap,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserRound,
} from 'lucide-react';
// The screen states, the skeletons and DataTable are composition rather than
// appearance - src/ui has no answer to "which of the five states is this" or
// "how does this list page" - and DataTable draws itself out of src/ui. Every
// other piece of this screen is the design system's own.
import { DataTable, Screen, SkeletonCards, SkeletonTable } from '../components/index.js';
import type { Column, ScreenStatus } from '../components/index.js';
import { Badge, Button, Input, ModuleTag, Select, StatusDot, washFor } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { arrivingWith } from '../lib/arriving.js';
import { useGo } from '../lib/go.js';
import { useTenant, useYear, useYearChange } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { StudentForm } from './StudentForm.js';
import { DeleteStudentDialog } from './DeleteStudentDialog.js';
import type { DeleteTarget } from './DeleteStudentDialog.js';
import { EmptyRoll } from './EmptyRoll.js';
import { StudentPhoto } from './StudentPhoto.js';
import { forgetPhoto } from './photo-src.js';
import { ImportStudents } from './ImportStudents.js';
import { BulkParentAccess } from './BulkParentAccess.js';
import type { GuardianSource } from './guardians.source.js';
import { apiSettingsSource } from '../settings/settings.source.js';
import { api } from '../auth/session.js';
import { StudentsError, StudentWriteError } from './students.source.js';
import type {
  ClassOption,
  StudentDraft,
  StudentPage,
  StudentRecord,
  StudentSource,
  StudentSummary,
  YearPlaces,
} from './students.source.js';

/**
 * Student records.
 *
 * The handoff: "Search, filter chips, row → profile", against
 * `GET /v1/students?q=&class=&page=`. Every filter is a query parameter, so
 * the server does the filtering and the count under the title is the count of
 * everything that matches rather than the count of what fitted on this page.
 * Filtering the page the browser happens to hold would be a lie the moment
 * there is a second page, and the roll is 1,842 students.
 *
 * The prototype draws five columns: student, class, attendance, average and AI
 * risk. Three of those do not exist yet - attendance is S1-DAT-05, the average
 * needs exams in slice 3, and the risk score is a model that has not been
 * built (S4-AI-03). They are left out rather than filled with plausible
 * numbers: a column of invented attendance is worse than a missing one,
 * because somebody will act on it. `docs/design/README.md` records the gap.
 */
const PAGE_SIZE = 10;

/** What the roster offers. No "all": nineteen hundred rows is not a page. */
const PAGE_SIZES = [10, 25, 50, 100] as const;

/*
 * A filter picker in the row above the roster.
 *
 * Sized to its answer, and a pill like the search box beside it. "All classes"
 * is drawn as an answer rather than greyed as a prompt, because it is one: no
 * class chosen is the whole school, and the list underneath says so.
 */
const FILTER = 'w-auto rounded-pill data-[placeholder]:text-foreground';

export interface StudentsScreenProps {
  source: StudentSource;
  /** Where a row goes. The profile screen is not built yet; the link is real anyway. */
  profileHref?: (student: StudentSummary) => string;
  /**
   * App logins for the roster's guardians (S3-API-13). Optional so a screen
   * rendered without it - a test, a gallery - simply offers no bulk action.
   */
  guardians?: GuardianSource | undefined;
}

interface Loaded {
  page: StudentPage;
  /** The query this page answers, so a stale response can be dropped. */
  token: number;
}

/**
 * The school's own lists, for the dropdowns the form offers.
 *
 * Built once at module level rather than per render: it holds no state, and a
 * new object every render would restart the form's fetch on every keystroke in
 * the roster search.
 */
const lookups = apiSettingsSource(api);

/**
 * Where a row goes. A module-level function rather than an inline default:
 * an arrow in the parameter list is a new function every render, and the
 * column definitions depend on it, so every render rebuilt the columns and
 * remounted every cell - the bug S1-WEB-38 found on the register.
 */
const defaultProfileHref = (s: StudentSummary): string => `/students/${s.id}`;

/**
 * Edit and Delete for one student, on the table row and on the card.
 *
 * Both stop the click reaching the row, which goes to the profile. Delete is
 * for an entry made by mistake; the server refuses a student with history and
 * the dialog sends the person to Withdraw.
 */
export function RowActions({
  t,
  name,
  compact = false,
  onEdit,
  onDelete,
}: {
  t: Strings;
  name: string;
  compact?: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <span className="flex items-center justify-end gap-1.5">
      <Button
        variant={compact ? 'ghost' : 'secondary'}
        size={compact ? 'icon' : 'sm'}
        className={compact ? 'size-8 bg-card/80 backdrop-blur-sm' : undefined}
        aria-label={t.students.editStudent(name)}
        onClick={(event) => {
          event.stopPropagation();
          onEdit();
        }}
      >
        <Pencil />
        {compact ? null : t.students.edit}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className={compact ? 'size-8 bg-card/80 backdrop-blur-sm' : 'size-8'}
        aria-label={t.students.deleteFor(name)}
        onClick={(event) => {
          event.stopPropagation();
          onDelete();
        }}
      >
        <Trash2 />
      </Button>
    </span>
  );
}

export function StudentsScreen({
  source,
  profileHref = defaultProfileHref,
  guardians,
}: StudentsScreenProps) {
  const { user, branches } = useTenant();
  const t = useStrings();
  const go = useGo();
  const branchName = useCallback(
    (id: string) => branches.find((b) => b.id === id)?.name ?? 'Another campus',
    [branches],
  );
  /*
   * Arriving from somewhere else with a child in mind.
   *
   * `/students?q=ADM-2026-0042` is what an enrolled admission record links
   * to, and it has to land on the child rather than on nineteen hundred of
   * them. Seeded into the search box rather than applied invisibly, so the
   * reason the list is short is visible and one backspace undoes it - a
   * filter somebody cannot see is a roster that looks broken.
   */
  const [arriving] = useState(() => arrivingWith('q') ?? '');
  const [text, setText] = useState(arriving);
  const [q, setQ] = useState(arriving);
  const [classId, setClassId] = useState<string | null>(null);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [view, setView] = useState<StudentsView>(readView);
  // The server's own order until somebody asks for another: year group, then
  // section, then name, which is how a school lists itself.
  const [sort, setSort] = useState<{ by: string | null; descending: boolean }>({
    by: null,
    descending: false,
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<{ status: number } | null>(null);

  // Typing is not a request per keystroke. A roster search that fires on every
  // letter puts eight queries behind "Aarav" and shows the answer to "Aara".
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [text]);

  /*
   * Which year's children (S4-WEB-130).
   *
   * A school starting its records two years back fills 2024-25 and promotes it
   * forward, so the roster, its class filter, the add form and the import all
   * follow one year. Null until the school's years are known, and the newest
   * then. `places` is that year's sections this person may place a child in -
   * the add form's and the template's, because the filter's come from children
   * already placed and an empty year has none. If it cannot be read the screen
   * still works as it did before years: every child, and the filter's sections.
   */
  // The header's year (S4-WEB-131): picking one here picks it there too.
  const [headerYear, setYear] = useYear();
  const year = headerYear || null;
  const [places, setPlaces] = useState<YearPlaces | null>(null);
  const [yearKnown, setYearKnown] = useState(false);
  const placesYear = useRef<string | null>(null);
  // The class and section were that year's; from here or the header, another year has its own.
  useYearChange(headerYear, () => {
    setClassId(null);
    setSectionId(null);
    setClasses([]);
    setPage(1);
  });

  useEffect(() => {
    if (yearKnown && placesYear.current === year) return;
    let live = true;
    Promise.resolve()
      .then(() => source.places(year ?? undefined))
      .then((found) => {
        if (!live) return;
        placesYear.current = found.year;
        setPlaces(found);
        setYear(found.year);
        setYearKnown(true);
      })
      .catch(() => {
        if (!live) return;
        setPlaces(null);
        setYearKnown(true);
      });
    return () => {
      live = false;
    };
  }, [source, year, yearKnown]);

  useEffect(() => {
    if (!yearKnown) return;
    let live = true;
    source
      .classes(year ?? undefined)
      .then((list) => {
        if (live) setClasses(list);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [source, year, yearKnown]);

  // Every request carries a token, and only the newest one is allowed to
  // render. Without it a slow answer to "A" lands after the fast answer to
  // "Aarav" and the screen shows the wrong roster under the right search box.
  const token = useRef(0);

  const load = useCallback(() => {
    // Not before the year is known: a roll of every year that is replaced a
    // moment later by one year's is a list that jumps under the reader.
    if (!yearKnown) return;
    const mine = ++token.current;
    setFailure(null);
    source
      .list({
        q: q || undefined,
        classId: classId ?? undefined,
        sectionId: sectionId ?? undefined,
        academicYear: year ?? undefined,
        page,
        pageSize,
        sort: sort.by ?? undefined,
        desc: sort.descending || undefined,
      })
      .then((result) => {
        if (mine === token.current) setLoaded({ page: result, token: mine });
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setLoaded(null);
        setFailure({ status: error instanceof StudentsError ? error.status : 0 });
      });
  }, [source, q, classId, sectionId, year, yearKnown, page, pageSize, sort]);

  useEffect(load, [load]);

  /*
   * The form, and what it is editing.
   *
   * `null` is closed, `'new'` is admitting, and a record is correcting that
   * one. One piece of state rather than an `open` flag beside a `student`,
   * because the two can disagree and the disagreement renders as an empty
   * form over somebody's record.
   */
  const [editing, setEditing] = useState<'new' | StudentRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The import dialog, opened from the empty state or the toolbar. */
  const [importing, setImporting] = useState(false);
  /** Parent app access for the class, section or school the roster is showing. */
  const [granting, setGranting] = useState(false);

  /**
   * Why a record did not open, when it did not.
   *
   * Its own state rather than saveError, which is drawn inside the form - and
   * the form is exactly what failed to open, so a refusal written there was
   * never seen: the button did nothing at all.
   */
  const [openError, setOpenError] = useState<string | null>(null);

  const openEdit = useCallback(
    (id: string) => {
      setSaveError(null);
      setOpenError(null);
      // Fetched rather than reused from the row: the list carries a summary,
      // and the form needs the notes and the withheld list that go with them.
      source
        .get(id)
        .then(setEditing)
        .catch((error: unknown) => setOpenError(openRefusal(error, t)));
    },
    [source, t],
  );

  /** The student a delete is being confirmed for, and the line shown once one is gone. */
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const askDelete = useCallback((student: StudentSummary) => {
    setNotice(null);
    setDeleting({ id: student.id, fullName: student.fullName, admissionNo: student.admissionNo });
  }, []);

  const save = useCallback(
    async (draft: StudentDraft, photo: File | null) => {
      setSaving(true);
      setSaveError(null);
      try {
        const saved =
          editing === 'new'
            ? await source.create(draft)
            : editing
              ? await source.update(editing.id, draft)
              : null;

        /*
         * The photograph goes second, and its failure is reported on its own.
         *
         * There is no id to hang a file on until the record exists. If the
         * upload then fails, the student is still admitted - saying "that did
         * not save" would have somebody type the whole record in again and
         * meet a duplicate admission number for their trouble.
         */
        if (saved && photo) {
          try {
            await source.setPhoto(saved.id, photo);
            /*
             * The endpoint is the same URL as before, so the browser and the
             * cache both still hold the previous face against it. Without
             * this, replacing a photograph appears to do nothing at all.
             */
            forgetPhoto(source.photoUrl(saved.id));
          } catch (photoError: unknown) {
            /*
             * Why, not just that.
             *
             * "The record saved, but the photograph did not upload" is true
             * and useless - it gives somebody nothing to do next, so they try
             * the same file again and meet the same sentence. The server says
             * 413 for a file over the limit and 415 for a format it will not
             * take, and both of those are things a person can act on.
             */
            setSaveError(photoRefusal(photoError, t));
            setSaving(false);
            load();
            return;
          }
        }

        setEditing(null);
        // The roster is what the person is looking at, so it reloads rather
        // than the screen patching its own copy: a created student belongs on
        // whichever page the current sort and filters put them.
        load();
      } catch (error: unknown) {
        setSaveError(
          error instanceof StudentWriteError && error.message
            ? error.message
            : t.students.saveFailed,
        );
      } finally {
        setSaving(false);
      }
    },
    [editing, source, load, t],
  );

  const status = toStatus({
    t,
    loaded,
    failure,
    q,
    // Either filter makes an empty result "none match" rather than "no
    // students", and the two sentences send the reader to different places.
    filtered: classId !== null || sectionId !== null,
    roles: user.roles,
    onRetry: load,
    onClear: () => {
      setText('');
      setQ('');
      setClassId(null);
      setSectionId(null);
      setPage(1);
    },
    onAdd: () => setEditing('new'),
    onImport: () => setImporting(true),
    art: <EmptyRoll />,
  });

  const items = loaded?.page.items ?? [];
  const total = loaded?.page.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));

  /** The sections of the chosen class, and none at all until one is chosen. */
  const sections = useMemo(
    () => classes.find((c) => c.id === classId)?.sections ?? [],
    [classes, classId],
  );

  // One pager object for both views, so the table and the grid cannot drift
  // into paging differently.
  /*
   * How many at a time, in both views.
   *
   * The roster is the one list where this is worth offering: nineteen hundred
   * students is a lot of Next, and what somebody wants per page differs
   * between a clerk checking one child and a head of year reading a whole
   * section. Ten is the default because it is what fits above the fold in the
   * card view without scrolling.
   *
   * Changing it returns to page one. Staying on page four of a list that has
   * just been re-cut into fifties shows an arbitrary slice.
   */
  const pager = useMemo(
    () => ({
      kind: 'pages' as const,
      page,
      pageSize,
      total,
      onPage: setPage,
      onPageSize: (size: number) => {
        setPageSize(size);
        setPage(1);
      },
      sizes: PAGE_SIZES,
    }),
    [page, pageSize, total],
  );

  useEffect(() => {
    writeView(view);
  }, [view]);

  /*
   * The columns the contract can actually fill.
   *
   * The prototype draws attendance, an average and an AI risk score beside
   * these. None of the three exists - see docs/design/README.md - and a column
   * of plausible numbers is worse than a missing one, because somebody acts on
   * it.
   */
  const columns = useMemo<Column<StudentSummary>[]>(
    () => [
      {
        // The id is the API's sort key, not a name for the column. A header
        // called "student" that sent sort=student would be a 400 the moment
        // anybody clicked it - the id and the ORDER BY have to be the same
        // word.
        id: 'name',
        header: t.students.colStudent,
        /*
         * The face first, then the name over the number.
         *
         * A class teacher checking who is in 6-B is doing recognition rather
         * than lookup - the same argument the card view rests on - so the
         * photograph earns its place in the densest view too. Where there is
         * none, initials in a tinted circle still differ from row to row,
         * which a grey silhouette would not.
         */
        cell: ({ row }) => (
          <span className="flex items-center gap-3">
            <StudentPhoto
              name={row.original.fullName}
              {...(row.original.photoUpdatedAt ? { url: source.photoUrl(row.original.id) } : {})}
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-body font-bold leading-tight text-foreground">
                {row.original.fullName}
              </span>
              {/* Mono: "ids, codes, timestamps and section labels only." */}
              <span className="font-mono text-meta text-muted-foreground">
                {row.original.admissionNo}
              </span>
            </span>
          </span>
        ),
      },
      {
        id: 'class',
        header: t.students.colClass,
        // "9-A" is a code, not prose, and the design system reserves mono for
        // exactly that: "ids, codes, timestamps and section labels". As body
        // text it sat at the same weight as the child's name beside it and
        // read as a second sentence rather than as a label.
        cell: ({ row }) => <PlaceTag student={row.original} t={t} />,
      },
      {
        id: 'status',
        header: t.students.colStatus,
        /*
         * A dot and a word, not a filled pill on every row.
         *
         * The system's rule is that only an unusual status gets a badge -
         * nineteen hundred tinted "enrolled" pills hide the one that says
         * "suspended". A dot carries the same colour at a tenth of the weight,
         * so the column is readable and the odd one out is still the thing the
         * eye lands on.
         */
        cell: ({ row }) => (
          <StatusDot
            status={row.original.status}
            // A status the strings do not know is shown as the word the API
            // sent. Blank would be worse: the column would read as "no status"
            // for a value that exists.
            label={statusLabel(t, row.original.status)}
          />
        ),
      },
      {
        id: 'actions',
        header: t.students.colActions,
        /*
         * Its own column rather than the row click.
         *
         * The row already goes to the profile, and a row that sometimes opens
         * a record and sometimes an editor is a row nobody trusts. The button
         * stops the click reaching the row for the same reason.
         *
         * Always visible rather than faded in on hover: a hidden control is
         * one somebody has to discover by sweeping the mouse over the table,
         * and a school office's tablet at the counter has no hover at all.
         * The buttons are quiet enough to sit there permanently instead.
         *
         * Delete is for an entry made by mistake; a student who leaves is withdrawn.
         */
        cell: ({ row }) => (
          <RowActions
            t={t}
            name={row.original.fullName}
            onEdit={() => openEdit(row.original.id)}
            onDelete={() => askDelete(row.original)}
          />
        ),
      },
    ],
    [t, openEdit, askDelete, source],
  );

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      <header className="flex flex-wrap items-end gap-[var(--cos-space-loose)]">
        <div className="min-w-60 flex-1">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">
            {t.students.title}
          </h1>
          <p className="mt-1 mb-0 text-body font-medium text-muted-foreground">
            {countLine(t, loaded, page, lastPage)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="relative">
            <span className="sr-only">{t.students.search}</span>
            {/* The icon inside the field, not a label beside it: a search box
                is recognised by the glyph before the placeholder is read. */}
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t.students.search}
              className="w-72 rounded-pill pl-9"
            />
          </label>
          {/*
            Offered to everyone and refused by the server.

            Hiding it for a role without write access would need the console to
            know the permission matrix, which is the thing the handoff says it
            must not do - permissions are rows, not `if (role === …)`. A refusal
            arrives as a sentence in the form instead.
          */}
          {/*
            Import sits beside Add rather than only on the empty state. The
            first import is not the only one - a school takes in a whole year
            group every June - and hiding it once there is one student on the
            roster would make the second import unfindable.
          */}
          <Button variant="secondary" onClick={() => setImporting(true)}>
            <Upload />
            {t.students.importShort}
          </Button>
          {/*
            Onboarding a school's parents is one click, over whatever the
            roster is filtered to. Offered to everyone and refused by the
            server, like Add and Import beside it.
          */}
          {guardians ? (
            <Button variant="secondary" onClick={() => setGranting(true)}>
              <Smartphone />
              {t.appAccess.bulk}
            </Button>
          ) : null}
          <Button
            onClick={() => {
              setSaveError(null);
              setEditing('new');
            }}
          >
            <Plus />
            {t.students.addStudent}
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-end gap-[var(--cos-space-base)]">
        {/* Only where there is a choice: a school with one year has none to make. */}
        {places && places.years.length > 1 ? (
          <Select
            className={FILTER}
            label={t.students.yearFilter}
            value={year ?? places.year}
            onChange={(next) => {
              if (next && next !== year) setYear(next);
            }}
            options={places.years.map((y) => ({ value: y, label: y }))}
            data={{ 'data-filter': 'year' }}
          />
        ) : null}
        {classes.length > 0 ? (
          <>
            {/*
              Dropdowns, not a row of chips. Fourteen sections is a wall of
              pills that wraps onto three lines and pushes the roster off the
              screen, and it grows with the school - a picker is the same size
              at four sections and at ninety.

              Two of them, because "who is in Grade 6" and "who is in 6-B" are
              different questions and a single list of sections can only ask
              the second.
            */}
            <Select
              // Auto rather than the component's own full width: these sit in
              // a filter row beside each other, not stacked in a form. A pill,
              // like the search box above them, because they are the same
              // kind of control - a way of narrowing the list.
              className={FILTER}
              label={t.students.classFilter}
              value={classId ?? ''}
              onChange={(next) => {
                setClassId(next || null);
                // The section belonged to the old class. Keeping it would ask
                // for a room that is not in the year group now selected, and
                // the server would correctly answer with nothing.
                setSectionId(null);
                setPage(1);
              }}
              clearable
              placeholder={t.students.allClasses}
              options={classes.map((c) => ({
                value: c.id,
                label: c.label,
                // Only where another class shares the label. See the source.
                ...(c.branchId ? { hint: branchName(c.branchId) } : {}),
              }))}
            />

            {/*
              Offered only once a class is chosen. Every section in the school
              in one list is the thing this replaced, and a picker that is
              disabled with no explanation is worse than one that is not there
              - the class picker beside it is the instruction.
            */}
            {sections.length > 0 ? (
              <Select
                className={FILTER}
                label={t.students.sectionFilter}
                value={sectionId ?? ''}
                onChange={(next) => {
                  setSectionId(next || null);
                  setPage(1);
                }}
                clearable
                placeholder={t.students.allSections}
                options={sections.map((s) => ({ value: s.id, label: s.label }))}
              />
            ) : null}
          </>
        ) : null}

        {/*
          The view switch sits at the far end of the filter row, because it
          changes how the answer is drawn rather than what was asked.
        */}
        <ViewSwitch view={view} onView={setView} />
      </div>

      <DeleteStudentDialog
        student={deleting}
        source={source}
        onClose={() => setDeleting(null)}
        onDeleted={(gone) => {
          setDeleting(null);
          setNotice(t.students.deleted(gone.fullName));
          // Back a page if that was the last row of the last page.
          if (items.length === 1 && page > 1) setPage(page - 1);
          else load();
        }}
        onWithdraw={(who) => {
          // The status lives on the edit form: the existing withdraw flow.
          setDeleting(null);
          openEdit(who.id);
        }}
      />

      <Screen
        status={status}
        /*
          The skeleton mirrors whichever view is about to appear.

          It was six data rows regardless - rounded boxes with bottom borders,
          a shape the table does not have - and the column headers were absent
          while loading and arrived with the data, so the page stepped down as
          it landed. That is precisely what the design system's mirroring rule
          exists to prevent.
        */
        skeleton={
          view === 'table' ? (
            <SkeletonTable columns={columns.map((c) => String(c.header))} rows={Math.min(pageSize, 10)} />
          ) : (
            <SkeletonCards count={Math.min(pageSize, 10)} />
          )
        }
      >
        {/*
          One component for both views.

          TanStack Table is headless: it owns the row model, the page and the
          sort, and has no opinion about whether that comes out as rows or as
          cards. A separate grid component would be a second thing that knows
          how this list pages, and the two would disagree the first time
          either changed.
        */}
        <DataTable
          label={t.students.title}
          columns={columns}
          data={items}
          view={view}
          card={(s) => (
            <StudentCard
              student={s}
              t={t}
              {...(s.photoUpdatedAt ? { photoUrl: source.photoUrl(s.id) } : {})}
            />
          )}
          cardAction={(s) => (
            <RowActions
              t={t}
              name={s.fullName}
              compact
              onEdit={() => openEdit(s.id)}
              onDelete={() => askDelete(s)}
            />
          )}
          onRow={(s) => {
            go(profileHref(s));
          }}
          pager={pager}
          sort={{
            by: sort.by,
            descending: sort.descending,
            // Only what the API can order by. A header that sorts nothing is
            // the filter chip problem again, wearing a caret.
            sortable: ['name', 'class'],
            onSort: (by, descending) => {
              setSort({ by, descending });
              // Back to the first page: staying on page four of an order that
              // no longer exists shows an arbitrary slice of the school.
              setPage(1);
            },
          }}
        />

        {notice ? (
          <p className="m-0 text-body font-medium text-foreground" role="status" data-part="students-notice">
            {notice}
          </p>
        ) : null}

        {openError ? (
          <p className="m-0 text-body text-destructive" role="alert">
            {openError}
          </p>
        ) : null}

        {loaded && loaded.page.withheldFields.length > 0 ? (
          <p className="m-0 text-meta font-medium text-muted-foreground">
            {t.students.withheld(readable(loaded.page.withheldFields))}
          </p>
        ) : null}

      </Screen>

      {editing ? (
        <StudentForm
          {...(editing === 'new'
            ? // An admission has no record to carry withheldFields; the
              // roster's own list is the same mask, so a masked field is not
              // offered to be refused (S4-WEB-93).
              { withheld: loaded?.page.withheldFields ?? [] }
            : { student: editing })}
          classes={places?.classes ?? classes}
          branches={branches.map((b) => ({ id: b.id, label: b.name }))}
          lookups={lookups}
          onSave={save}
          {...(editing !== 'new' && editing.photoUpdatedAt
            ? { photoUrl: source.photoUrl(editing.id) }
            : {})}
          onClose={() => {
            setEditing(null);
            setSaveError(null);
          }}
          error={saveError}
          busy={saving}
        />
      ) : null}

      {granting && guardians ? (
        <BulkParentAccess
          source={guardians}
          classId={classId ?? undefined}
          sectionId={sectionId ?? undefined}
          scopeLabel={
            sections.find((s) => s.id === sectionId)?.label ??
            classes.find((c) => c.id === classId)?.label
          }
          onClose={() => setGranting(false)}
        />
      ) : null}

      {importing ? (
        <ImportStudents
          source={source}
          /*
           * Real class and section names for the template, so the file it
           * hands over is one this school can actually import: the chosen
           * year's sections, not the filter's, which only name sections that
           * already hold a child - an empty year gave a template with none.
           */
          places={(places?.classes ?? classes).flatMap((c) =>
            c.sections.map((s) => ({ className: c.label, section: s.name })),
          )}
          year={places ? (year ?? places.year) : undefined}
          onClose={() => setImporting(false)}
          // Reloaded rather than spliced: the roster is paged, sorted and
          // filtered by the server, and four hundred new rows do not belong
          // anywhere a client could put them.
          onImported={load}
        />
      ) : null}
    </div>
  );
}

/**
 * Table or cards, remembered per browser.
 *
 * A working preference rather than a navigation, so it is not in the URL: a
 * link to the roster should open the roster, not impose the way the person
 * who sent it likes to read it.
 */
export type StudentsView = 'table' | 'grid';

const VIEW_KEY = 'ais.students.view';

export function readView(): StudentsView {
  try {
    return globalThis.localStorage?.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'table';
  } catch {
    // Private windows throw on access, and a string render has no storage.
    return 'table';
  }
}

function writeView(view: StudentsView): void {
  try {
    globalThis.localStorage?.setItem(VIEW_KEY, view);
  } catch {
    // Forgetting is a small loss; throwing on a click is not.
  }
}

function ViewSwitch({
  view,
  onView,
}: {
  view: StudentsView;
  onView: (next: StudentsView) => void;
}) {
  const t = useStrings();
  const options: { value: StudentsView; label: string }[] = [
    { value: 'table', label: t.students.viewTable },
    { value: 'grid', label: t.students.viewGrid },
  ];

  return (
    // The same shape as the theme switch in the header: two positions of one
    // setting, so a radiogroup rather than two buttons.
    //
    // It sits at the far end of the filter row, because it changes how the
    // answer is drawn rather than what was asked.
    <div
      className="ml-auto flex flex-none items-center gap-0.5 rounded-pill border border-border bg-background p-0.5"
      role="radiogroup"
      aria-label={t.students.view}
    >
      {options.map((option) => {
        const on = view === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            className={cn(
              'relative flex min-h-7 cursor-pointer items-center justify-center rounded-pill',
              'border-0 bg-transparent px-[var(--cos-space-base)] text-meta font-semibold',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
              on ? 'text-foreground' : 'text-muted-foreground',
            )}
            onClick={() => onView(option.value)}
          >
            {on ? (
              // The same travelling thumb as the theme switch and the nav
              // rail's current section, so the three read as one vocabulary
              // rather than three flourishes.
              <motion.span
                layoutId="students-view-thumb"
                className="absolute inset-0 z-0 rounded-[inherit] bg-card shadow-card"
                transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
                aria-hidden="true"
              />
            ) : null}
            <span className="relative z-10">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * One student, as a card.
 *
 * The same three facts the table shows, because the grid is a different way
 * of reading the roster and not a different roster. What the card adds is the
 * initials, which is the thing a card is for: a class teacher checking who is
 * in 6-B is recognising people, not looking them up.
 */
export function StudentCard({
  student,
  t,
  photoUrl,
}: {
  student: StudentSummary;
  t: Strings;
  photoUrl?: string | undefined;
}) {
  const place =
    student.className && student.sectionName
      ? `${student.className} ${student.sectionName}`
      : (student.className ?? t.students.notPlaced);

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-card border border-border bg-card p-4 shadow-card transition-shadow hover:shadow-raised">
      {/*
        The wash in the top-right corner: a shape, with a glow behind it.

        Two layers, because one alone reads as neither. A blurred circle by
        itself is a smudge with no edge; a hard shape by itself is a flat
        triangle of colour. So a quarter-ellipse anchored to the corner -
        square against the card's top and right, sweeping away along its inner
        edge - and a soft bloom behind it that bleeds past the corner.

        `rounded-bl-[100%]` is what draws that inner curve: a bottom-left
        radius of the element's own size turns the box into a quarter of an
        ellipse, so the two outer sides stay flush with the card's corner while
        the inside curves.

        The tint is the student's own, the same hue as the face below it, so a
        card is one piece of decoration rather than two. It carries no meaning:
        nothing about a child is encoded in which colour they get.
      */}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute -right-8 -top-10 size-32 rounded-full opacity-50 blur-2xl',
          washFor(student.fullName),
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute right-0 top-0 h-24 w-28 rounded-bl-[100%] opacity-60',
          washFor(student.fullName),
        )}
      />

      <span className="relative flex items-start justify-between gap-2">
        <StudentPhoto
          name={student.fullName}
          size="lg"
          {...(photoUrl ? { url: photoUrl } : {})}
        />
        {/* The status, only where it is worth saying. An "enrolled" badge on
            every card in the grid is nine hundred pills saying nothing. The
            gap on the right is left clear for the overlaid ⋯ button. */}
        {student.status === 'enrolled' ? null : (
          <StatusDot
            status={student.status}
            label={statusLabel(t, student.status)}
            className="mr-9 mt-1"
          />
        )}
      </span>

      <span className="relative mt-4 flex flex-col gap-1">
        <span className="text-row-title font-bold leading-snug tracking-row-title text-foreground">
          {student.fullName}
        </span>
        <span className="font-mono text-meta text-muted-foreground">{student.admissionNo}</span>
      </span>

      <span className="relative mt-3 pb-4">
        <ModuleTag module="academics" className="gap-1.5">
          <GraduationCap className="size-3.5" />
          {place}
        </ModuleTag>
      </span>

      {/*
        The footer, pushed to the bottom so cards of different heights still
        line their actions up. `mt-auto` rather than a fixed card height: a
        long name wraps and the card grows instead of clipping a child's name.
      */}
      <span className="relative mt-auto flex items-center justify-between gap-2 border-t border-border pt-3 text-meta text-muted-foreground group-hover:text-primary">
        <span className="inline-flex items-center gap-1.5">
          <UserRound className="size-3.5" />
          {t.students.viewProfile}
        </span>
        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
      </span>
    </article>
  );
}

/** The word for a status, falling back to whatever the API sent. */
function statusLabel(t: Strings, status: string): string {
  const known = t.students.statuses as Record<string, string | undefined>;
  return known[status] ?? status;
}

/** "Aarav Sharma" -> "AS". Shared shape with the header's avatar. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts.at(0)?.charAt(0) ?? '';
  const last = parts.length > 1 ? (parts.at(-1)?.charAt(0) ?? '') : '';
  return `${first}${last}`.toUpperCase() || '?';
}

/**
 * Which of the five states this screen is in.
 *
 * Kept apart from the component and exported, because it is the part with the
 * decisions in it: a 403 is a refusal and a 500 is a failure, and an empty
 * roster and an empty search are two different sentences.
 */
export function toStatus({
  t,
  loaded,
  failure,
  q,
  filtered,
  roles,
  onRetry,
  onClear,
  onAdd,
  onImport,
  art,
}: {
  t: Strings;
  loaded: Loaded | null;
  failure: { status: number } | null;
  q: string;
  /** Whether a class or a section is narrowing the list. */
  filtered: boolean;
  roles: readonly string[];
  onRetry: () => void;
  onClear: () => void;
  /**
   * The two buttons on an empty roster.
   *
   * Optional only so the exported function stays callable from a test that is
   * asking which sentence appears. In the screen they are always passed: they
   * have been drawn since S1-WEB-02 and wired to nothing, which is two dead
   * controls on the first screen a new school ever sees.
   */
  onAdd?: (() => void) | undefined;
  onImport?: (() => void) | undefined;
  /** The drawing for a roster nobody is on yet. */
  art?: ReactNode;
}): ScreenStatus {
  if (failure) {
    // A refusal is not a failure. Sending somebody to the helpdesk when their
    // principal is the one who can fix it wastes both their days.
    if (failure.status === 403) {
      return {
        kind: 'noPermission',
        module: t.students.title.toLowerCase(),
        roles: [...roles],
        onRefused: () => undefined,
      };
    }
    return {
      kind: 'error',
      what: t.students.failed,
      // A list is a read. Nothing was written, and saying so is free.
      wrote: 'nothing',
      traceId: traceId(),
      onRetry,
    };
  }

  if (!loaded) return { kind: 'loading' };

  if (loaded.page.items.length === 0) {
    return q !== '' || filtered
      ? {
          // Not "no students". There are students; none of them match, and the
          // reader needs to know which of those two it is.
          kind: 'empty',
          what: q ? t.students.noMatch(q) : t.students.noneInClass,
          action: t.students.clearSearch,
          onAction: onClear,
        }
      : {
          kind: 'empty',
          what: t.students.emptyRoll,
          action: t.students.addStudent,
          onAction: onAdd,
          importPath: t.states.importFrom,
          onImport,
          art,
          note: t.students.emptyRollNote,
        };
  }

  return { kind: 'ready' };
}

/**
 * Why a student's record did not open from the roster. Exported and pure,
 * like photoRefusal below, so it can be checked without a browser.
 */
export function openRefusal(error: unknown, t: Strings): string {
  /*
   * A 403 here is reach, not a fault: the record is a child outside the
   * sections this person's role covers - the roster would not have listed
   * them, but a grant can narrow while the page is open. Saying "try again"
   * to that sends somebody round the same loop; saying why sends them to
   * whoever assigns sections.
   */
  if (error instanceof StudentsError && error.status === 403) return t.students.openNotAllowed;
  return t.students.openFailed;
}

/**
 * Why a photograph was refused, in words somebody can act on.
 *
 * Exported and pure so the three sentences can be checked without a browser.
 * The record is already saved by the time any of these is shown, which is why
 * every one of them says so - otherwise the obvious move is to type the whole
 * student in again and meet a duplicate admission number for the trouble.
 */
export function photoRefusal(error: unknown, t: Strings): string {
  const status = error instanceof StudentWriteError ? error.status : 0;
  if (status === 413) return t.students.photoTooBig;
  if (status === 415) return t.students.photoWrongType;
  if (status === 403) return t.students.photoNotAllowed;
  return t.students.photoFailed;
}

export function countLine(
  t: Strings,
  loaded: Loaded | null,
  page: number,
  lastPage: number,
  // Taken from the page the server answered with rather than from the screen's
  // own state: the two are the same until somebody changes the size, and for
  // the one render between the change and the response they are not - which
  // is exactly when this line would lie about which students are on screen.
  size = loaded?.page.pageSize ?? PAGE_SIZE,
): string {
  if (!loaded) return t.students.loadingRoll;
  const { items, total } = loaded.page;
  if (total === 0) return t.students.nothingToShow;
  const from = (page - 1) * size + 1;
  const to = from + items.length - 1;
  return lastPage > 1 ? t.students.counted(from, to, total) : t.students.countedAll(total);
}

/**
 * The class, set as the code it is.
 *
 * "Unplaced" is a sentence rather than a code, so it is not given the mono
 * treatment - a grey tag reading "Not placed yet" in a monospaced face looks
 * like a system value, when it is a fact about a child that somebody has to
 * act on.
 */
export function PlaceTag({ student, t }: { student: StudentSummary; t: Strings }) {
  if (!student.className) {
    return (
      <span className="text-meta font-medium italic text-[var(--cos-color-text-faint)]">
        {t.students.notPlaced}
      </span>
    );
  }
  /*
   * "9-A" is a code, and the design system reserves mono for exactly that. As
   * plain body text it sat at the same size and weight as the child's name in
   * the cell beside it, so the row read as two pieces of prose instead of a
   * name and a label. The academics tint is already themed: it becomes a dark
   * indigo with a light ink in the dark theme without this knowing.
   */
  return (
    <ModuleTag
      module="academics"
      className="py-1.25 font-mono font-medium leading-none whitespace-nowrap"
    >
      {placeOf(student, t)}
    </ModuleTag>
  );
}

/**
 * "9-A", or the honest version for a student nobody has placed yet.
 *
 * A blank where the class goes reads as a broken screen. Somebody admitted and
 * not yet placed is a real and ordinary state, and the table says so in the
 * cell rather than leaving it for the reader to guess.
 */
export function placeOf(s: StudentSummary, t: Strings): string {
  if (!s.className) return t.students.notPlaced;
  return `${s.className}${s.sectionName ? `-${s.sectionName}` : ''}`;
}

export function StatusPill({ status }: { status: StudentSummary['status'] }) {
  // Only "enrolled" is unremarkable, and an unremarkable thing does not need a
  // badge on every row of a list of nineteen hundred.
  if (status === 'enrolled') return null;
  const tone = status === 'suspended' ? 'highRisk' : 'skipped';
  return <Badge tone={tone}>{status}</Badge>;
}


/** "medicalNotes" and "counsellorNotes" -> "Medical notes and counsellor notes". */
export function readable(fields: string[]): string {
  const words = fields.map((f) =>
    f.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(),
  );
  const joined =
    words.length <= 1
      ? (words[0] ?? '')
      : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

/**
 * Something to quote on a support call.
 *
 * The server's own trace id is the one that matters and it is not on the
 * response yet; this is the client's, so the reader is never shown an error
 * with nothing to say about it. When the API returns one, use that instead.
 */
function traceId(): string {
  return `web_${Date.now().toString(36)}`;
}

