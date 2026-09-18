import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Button,
  DataTable,
  Pill,
  Screen,
  Select,
  SkeletonCards,
  SkeletonTable,
} from '../components/index.js';
import type { Column, ScreenStatus } from '../components/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { StudentForm } from './StudentForm.js';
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
} from './students.source.js';

/**
 * Student records.
 *
 * The handoff: "Search, filter chips, row â†’ profile", against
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

export interface StudentsScreenProps {
  source: StudentSource;
  /** Where a row goes. The profile screen is not built yet; the link is real anyway. */
  profileHref?: (student: StudentSummary) => string;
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

export function StudentsScreen({ source, profileHref = (s) => `/students/${s.id}` }: StudentsScreenProps) {
  const { user, branches } = useTenant();
  const t = useStrings();
  const branchName = useCallback(
    (id: string) => branches.find((b) => b.id === id)?.name ?? 'Another campus',
    [branches],
  );
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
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

  useEffect(() => {
    let live = true;
    source
      .classes()
      .then((list) => {
        if (live) setClasses(list);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [source]);

  // Every request carries a token, and only the newest one is allowed to
  // render. Without it a slow answer to "A" lands after the fast answer to
  // "Aarav" and the screen shows the wrong roster under the right search box.
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .list({
        q: q || undefined,
        classId: classId ?? undefined,
        sectionId: sectionId ?? undefined,
        page,
        pageSize: PAGE_SIZE,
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
  }, [source, q, classId, sectionId, page, sort]);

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

  const openEdit = useCallback(
    (id: string) => {
      setSaveError(null);
      // Fetched rather than reused from the row: the list carries a summary,
      // and the form needs the notes and the withheld list that go with them.
      source
        .get(id)
        .then(setEditing)
        .catch(() => setSaveError(t.students.saveFailed));
    },
    [source, t],
  );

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
          } catch {
            setSaveError(t.students.photoFailed);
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
  });

  const items = loaded?.page.items ?? [];
  const total = loaded?.page.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  /** The sections of the chosen class, and none at all until one is chosen. */
  const sections = useMemo(
    () => classes.find((c) => c.id === classId)?.sections ?? [],
    [classes, classId],
  );

  // One pager object for both views, so the table and the grid cannot drift
  // into paging differently.
  const pager = useMemo(
    () => ({ kind: 'pages' as const, page, pageSize: PAGE_SIZE, total, onPage: setPage }),
    [page, total],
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
        cell: ({ row }) => (
          <span className="students-cell">
            <span className="ais-type-row-title">{row.original.fullName}</span>
            <span className="students-admission ais-type-meta">{row.original.admissionNo}</span>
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
        // Only an unusual status gets a badge. Nineteen hundred rows each
        // saying "enrolled" hides the one that says "suspended".
        cell: ({ row }) => <StatusPill status={row.original.status} />,
      },
      {
        id: 'edit',
        header: '',
        /*
         * Its own column rather than the row click.
         *
         * The row already goes to the profile, and a row that sometimes opens
         * a record and sometimes an editor is a row nobody trusts. The button
         * stops the click reaching the row for the same reason.
         */
        cell: ({ row }) => (
          <button
            type="button"
            className="students-edit"
            aria-label={t.students.editStudent(row.original.fullName)}
            onClick={(event) => {
              event.stopPropagation();
              openEdit(row.original.id);
            }}
          >
            {t.students.edit}
          </button>
        ),
      },
    ],
    [t, openEdit],
  );

  return (
    <div className="students">
      <header className="students-head">
        <div className="students-title">
          <h1 className="ais-type-page-title">{t.students.title}</h1>
          <p className="students-count ais-type-body">{countLine(t, loaded, page, lastPage)}</p>
        </div>
        <div className="students-head-actions">
          <label className="students-search">
            <span className="sr-only">{t.students.search}</span>
            <input
              className="students-search-input ais-type-body"
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t.students.search}
            />
          </label>
          {/*
            Offered to everyone and refused by the server.

            Hiding it for a role without write access would need the console to
            know the permission matrix, which is the thing the handoff says it
            must not do - permissions are rows, not `if (role === â€¦)`. A refusal
            arrives as a sentence in the form instead.
          */}
          <Button
            onClick={() => {
              setSaveError(null);
              setEditing('new');
            }}
          >
            {t.students.addStudent}
          </Button>
        </div>
      </header>

      <div className="students-filters">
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
            <SkeletonTable columns={columns.map((c) => String(c.header))} rows={PAGE_SIZE} />
          ) : (
            <SkeletonCards count={PAGE_SIZE} />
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
          card={(s) => <StudentCard student={s} t={t} />}
          onRow={(s) => {
            window.location.href = profileHref(s);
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

        {loaded && loaded.page.withheldFields.length > 0 ? (
          <p className="students-withheld ais-type-meta">
            {t.students.withheld(readable(loaded.page.withheldFields))}
          </p>
        ) : null}

      </Screen>

      {editing ? (
        <StudentForm
          {...(editing === 'new' ? {} : { student: editing })}
          classes={classes}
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
    <div className="students-view" role="radiogroup" aria-label={t.students.view}>
      {options.map((option) => {
        const on = view === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            className={on ? 'students-view-option students-view-option--on' : 'students-view-option'}
            onClick={() => onView(option.value)}
          >
            {on ? (
              <motion.span
                layoutId="students-view-thumb"
                className="students-view-thumb"
                transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
                aria-hidden="true"
              />
            ) : null}
            <span className="students-view-label">{option.label}</span>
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
export function StudentCard({ student, t }: { student: StudentSummary; t: Strings }) {
  return (
    <article className="student-card">
      <span className="student-card-mark" aria-hidden="true">
        {initialsOf(student.fullName)}
      </span>
      <span className="student-card-who">
        <span className="ais-type-row-title">{student.fullName}</span>
        <span className="students-admission ais-type-meta">{student.admissionNo}</span>
      </span>
      <span className="student-card-place">
        <PlaceTag student={student} t={t} />
      </span>
      <StatusPill status={student.status} />
    </article>
  );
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
          importPath: t.states.importFrom,
        };
  }

  return { kind: 'ready' };
}

export function countLine(
  t: Strings,
  loaded: Loaded | null,
  page: number,
  lastPage: number,
): string {
  if (!loaded) return t.students.loadingRoll;
  const { items, total } = loaded.page;
  if (total === 0) return t.students.nothingToShow;
  const from = (page - 1) * PAGE_SIZE + 1;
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
    return <span className="students-unplaced ais-type-meta">{t.students.notPlaced}</span>;
  }
  return <span className="students-place">{placeOf(student, t)}</span>;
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
  return <Pill tone={tone}>{status}</Pill>;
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

