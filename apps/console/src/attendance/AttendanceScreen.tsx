import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  DataTable,
  Pill,
  Screen,
  Select,
  SkeletonTable,
  type Column,
  type ScreenStatus,
} from '../components/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import { api } from '../auth/session.js';
import { enqueue, dequeue, flush, queued, send } from './queue.js';
import type { Batch } from './queue.js';
import type { components } from '@ai-school/api-client';

type Student = components['schemas']['StudentSummary'];
type State = 'present' | 'absent' | 'late';

const STATES: readonly State[] = ['present', 'absent', 'late'];

export interface Roster {
  sections: { id: string; label: string }[];
  students: Student[];
}

/**
 * Twenty-five, not everyone.
 *
 * The register was one unbroken list, which is fine for a class of
 * fifteen and a wall for a class of sixty. What a page size costs here
 * is particular to this screen and is the reason for the running total
 * beside the submit button: everyone starts present, so a child on a
 * page nobody opened is still submitted, and submitted as present.
 *
 * Paging is therefore navigation and never a filter on what is sent.
 * The counts and the submit line are always the whole register.
 */
const DEFAULT_PAGE_SIZE = 25;

/** Filtering and sorting happen here, on rows this screen already holds. */
type Sorting = { by: string | null; descending: boolean };

/**
 * Take the register.
 *
 * "Toggle roster, submit." The whole screen is one class and one day, because
 * that is what a teacher has in front of them - a room, now - and a screen
 * that asked them to choose a date first would be a screen built for the
 * office rather than for the doorway.
 *
 * Everyone starts present. A register where every child begins unmarked is a
 * register where forty taps are needed to record an ordinary day, and the
 * ordinary day is almost every day. What the teacher is actually doing is
 * naming the exceptions.
 */
export function AttendanceScreen({
  loadRoster = fetchRoster,
  submit = submitBatch,
  online = () => (typeof navigator === 'undefined' ? true : navigator.onLine),
}: {
  loadRoster?: (sectionId: string | null) => Promise<Roster>;
  submit?: (batch: Batch) => Promise<'sent' | 'refused' | 'unreachable'>;
  online?: () => boolean;
} = {}) {
  const { user } = useTenant();
  const t = useStrings();
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [marks, setMarks] = useState<Record<string, State>>({});
  const [done, setDone] = useState(false);
  const [waiting, setWaiting] = useState(() => queued().length);

  const [text, setText] = useState('');
  const [only, setOnly] = useState<State | null>(null);
  const [sort, setSort] = useState<Sorting>({ by: null, descending: false });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const load = useCallback(() => {
    setFailure(null);
    loadRoster(sectionId)
      .then((next) => {
        setRoster(next);
        // Present until somebody says otherwise. See the note above.
        setMarks(Object.fromEntries(next.students.map((s) => [s.id, 'present'])));
        setDone(false);
      })
      .catch((error: unknown) => {
        setRoster(null);
        setFailure(error instanceof RosterError ? error.status : 0);
      });
  }, [loadRoster, sectionId]);

  useEffect(load, [load]);

  // Anything left on the device goes out as soon as there is a network again.
  // A teacher who marked a register in a corridor should not have to remember
  // to come back and press something.
  useEffect(() => {
    const drain = () => {
      void flush().then(() => setWaiting(queued().length));
    };
    drain();
    if (typeof window === 'undefined') return;
    window.addEventListener('online', drain);
    return () => window.removeEventListener('online', drain);
  }, []);

  const submitRegister = async () => {
    if (!roster) return;
    const batch: Batch = {
      date: today,
      source: 'teacher',
      marks: roster.students.map((s) => ({
        studentId: s.id,
        state: marks[s.id] ?? 'present',
        clientTs: new Date().toISOString(),
        // Stable per student per day. A retry of this register is a replay,
        // not a second submission.
        idempotencyKey: `${today}-${sectionId ?? 'all'}-${s.id}`,
      })),
    };

    // Queued first, sent second. If the tab closes between the two, the marks
    // are still on the device; if it were the other way round, a teacher who
    // walked away at the wrong moment would lose the register.
    const item = enqueue(batch);
    setWaiting(queued().length);

    const outcome = online() ? await submit(batch) : 'unreachable';
    if (outcome === 'sent' || outcome === 'refused') dequeue(item.id);
    setWaiting(queued().length);
    setDone(outcome === 'sent');
  };

  const status: ScreenStatus = failure
    ? failure === 403
      ? {
          kind: 'noPermission',
          module: t.register.title.toLowerCase(),
          roles: [...user.roles],
          onRefused: () => undefined,
        }
      : {
          kind: 'error',
          what: t.register.failed,
          wrote: 'nothing',
          traceId: `web_${Date.now().toString(36)}`,
          onRetry: load,
        }
    : !roster
      ? { kind: 'loading' }
      : roster.students.length === 0
        ? {
            kind: 'empty',
            what: t.register.nobodyHere,
            action: t.register.openStudents,
          }
        : { kind: 'ready' };

  /*
   * Always the whole register, never the page.
   *
   * This is the safety net for paging a form where everyone starts
   * present. Counting the rows on screen would make a teacher on page
   * one of three read "12 present" and submit forty-two children.
   */
  const counts = roster
    ? {
        present: roster.students.filter((s) => (marks[s.id] ?? 'present') === 'present').length,
        absent: roster.students.filter((s) => marks[s.id] === 'absent').length,
        late: roster.students.filter((s) => marks[s.id] === 'late').length,
      }
    : { present: 0, absent: 0, late: 0 };

  const markOf = useCallback(
    (student: Student): State => marks[student.id] ?? 'present',
    [marks],
  );

  /*
   * Filtered and sorted here, not by the server.
   *
   * The roster is already on this device - one class, fetched whole -
   * and the marks live in this component. A refetch to reorder would
   * throw away every toggle the teacher had made, which is the one
   * thing this screen must never do. So the server is asked once, and
   * the reordering is arithmetic over rows we hold.
   */
  const matching = useMemo(() => {
    const all = roster?.students ?? [];
    const needle = text.trim().toLowerCase();

    const filtered = all.filter((student) => {
      if (only && markOf(student) !== only) return false;
      if (!needle) return true;
      return (
        student.fullName.toLowerCase().includes(needle) ||
        student.admissionNo.toLowerCase().includes(needle)
      );
    });

    if (!sort.by) return filtered;

    const rank: Record<State, number> = { absent: 0, late: 1, present: 2 };
    const compare = (a: Student, b: Student): number => {
      if (sort.by === 'mark') return rank[markOf(a)] - rank[markOf(b)];
      if (sort.by === 'admissionNo') return a.admissionNo.localeCompare(b.admissionNo);
      return a.fullName.localeCompare(b.fullName);
    };

    // A copy: sorting `filtered` in place is fine, sorting the roster
    // would reorder the array the submit reads from.
    return [...filtered].sort((a, b) => (sort.descending ? -compare(a, b) : compare(a, b)));
  }, [roster, text, only, sort, markOf]);

  // 0 is "everyone", which is the size a teacher picks when they want the
  // old single list back.
  const shown = useMemo(() => {
    if (pageSize <= 0) return matching;
    const from = (page - 1) * pageSize;
    return matching.slice(from, from + pageSize);
  }, [matching, page, pageSize]);

  // A narrower list is a different list, not a different page of this one.
  useEffect(() => setPage(1), [text, only, pageSize, sectionId]);

  const columns = useMemo<Column<Student>[]>(
    () => [
      {
        id: 'name',
        header: t.register.colStudent,
        cell: ({ row }) => (
          <span className="register-name">
            <span className="ais-type-row-title">{row.original.fullName}</span>
            <span className="register-meta ais-type-meta">{row.original.admissionNo}</span>
          </span>
        ),
      },
      {
        id: 'mark',
        header: t.register.colMark,
        cell: ({ row }) => (
          <Toggle
            student={row.original}
            state={markOf(row.original)}
            onState={(state) => setMarks((m) => ({ ...m, [row.original.id]: state }))}
          />
        ),
      },
    ],
    [t, markOf],
  );

  return (
    <div className="register">
      <header className="register-head">
        <div>
          <h1 className="ais-type-page-title">{t.register.title}</h1>
          <p className="register-day ais-type-body">{today}</p>
        </div>
        {roster && roster.sections.length > 0 ? (
          <Select
            label={t.register.classLabel}
            value={sectionId ?? ''}
            onChange={(next) => setSectionId(next || null)}
            clearable
            placeholder={t.register.everyone}
            options={roster.sections.map((s) => ({ value: s.id, label: s.label }))}
          />
        ) : null}
      </header>

      {/*
        Outside the Screen and above it: the counts are the whole
        register and stay true while the list underneath is filtered
        down to three children or paged to the second of three.
      */}
      {roster ? (
        <div className="register-counts">
          <Pill tone="paid">{t.register.present(counts.present)}</Pill>
          <Pill tone="highRisk">{t.register.absent(counts.absent)}</Pill>
          <Pill tone="pending">{t.register.late(counts.late)}</Pill>
          <button
            type="button"
            className="register-clear"
            hidden={!only && text === ''}
            onClick={() => {
              setOnly(null);
              setText('');
            }}
          >
            {t.register.showEveryone}
          </button>
        </div>
      ) : null}

      {roster ? (
        <div className="register-filters">
          <label className="register-search">
            <span className="sr-only">{t.register.search}</span>
            <input
              className="register-search-input ais-type-body"
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t.register.search}
            />
          </label>

          {/*
            Not a filter on a record, a filter on what this teacher has
            just marked. "Show me the absentees" before submitting is
            the review a register actually gets.
          */}
          <Select
            label={t.register.showing}
            value={only ?? ''}
            onChange={(next) => setOnly((next || null) as State | null)}
            clearable
            placeholder={t.register.everybody}
            options={STATES.map((state) => ({
              value: state,
              label: t.register.stateName[state] ?? state,
            }))}
          />
        </div>
      ) : null}

      <Screen
        status={status}
        {...(waiting > 0 ? { offline: { since: today, queued: waiting } } : {})}
        skeleton={<SkeletonTable columns={columns.map((c) => String(c.header))} rows={8} />}
      >
        {roster ? (
          <>
            <DataTable
              label={t.register.title}
              columns={columns}
              data={shown}
              /*
               * The row itself carries the mark.
               *
               * Present is the answer on almost every row, so a register
               * where every row is styled the same is forty identical
               * lines and the three that matter are found by reading all
               * of them. Only the exceptions are tinted; a present child
               * leaves no mark on the list, which is the point.
               */
              rowTone={(student) => (markOf(student) === 'present' ? undefined : markOf(student))}
              pager={{
                kind: 'pages',
                page,
                pageSize,
                total: matching.length,
                onPage: setPage,
                onPageSize: setPageSize,
              }}
              sort={{
                by: sort.by,
                descending: sort.descending,
                // Everything offered is sorted here, so everything the
                // columns define is sortable - unlike the roster, where
                // the list is the server's and only its own columns are.
                sortable: ['name', 'mark'],
                onSort: (by, descending) => {
                  setSort({ by, descending });
                  setPage(1);
                },
              }}
            />

            {/*
              Nothing matched the filter, which is not the same as an
              empty register - that is the Screen's empty state, and it
              means the class has nobody in it.
            */}
            {matching.length === 0 ? (
              <p className="register-none ais-type-body">{t.register.noneMatch}</p>
            ) : null}

            <div className="register-submit">
              <Button
                done={done}
                doneLabel={t.register.sent}
                onClick={() => {
                  void submitRegister();
                }}
              >
                {t.register.submit}
              </Button>
              {/*
                Says how many children are about to be sent, always the
                whole class. With a page size on this screen, the button
                has to answer "everyone, or just the ones I can see?"
                before it is pressed rather than after.
              */}
              <span className="register-sending ais-type-meta">
                {t.register.sendingAll(roster.students.length)}
              </span>
              {waiting > 0 ? (
                <span className="register-waiting ais-type-meta" role="status">
                  {t.register.waiting(waiting)}
                </span>
              ) : null}
            </div>
          </>
        ) : null}
      </Screen>
    </div>
  );
}

/**
 * One child, three states, all three visible.
 *
 * Not a dropdown per child: a select is two taps and a scroll before you can
 * even see the options, and this is used one-handed while the other hand holds
 * a book. Three buttons is one tap for the answer that is not "present".
 *
 * It was the right-hand half of a list row and is now a table cell, which
 * changed nothing about it - the three buttons and the pressed state are the
 * component, and the list around them was never the part that mattered.
 */
export function Toggle({
  student,
  state,
  onState,
}: {
  student: Student;
  state: State;
  onState: (state: State) => void;
}) {
  const t = useStrings();
  const labels: Record<State, string> = {
    present: t.register.statePresent,
    absent: t.register.stateAbsent,
    late: t.register.stateLate,
  };

  return (
    // Labelled with the child's name: a screen reader moving through a
    // column of identical three-button groups is otherwise told "present,
    // absent, late" forty times with nothing to say whose.
    <span className="register-toggle" role="group" aria-label={student.fullName}>
      {STATES.map((option) => (
        <button
          key={option}
          type="button"
          className={`register-state${state === option ? ' register-state--on' : ''}`}
          // The stylesheet tints absent and late and leaves present
          // quiet, so the segment has to say which one it is.
          data-state={option}
          aria-pressed={state === option}
          onClick={() => onState(option)}
        >
          {labels[option]}
        </button>
      ))}
    </span>
  );
}

export class RosterError extends Error {
  constructor(readonly status: number) {
    super(`roster returned ${status}`);
    this.name = 'RosterError';
  }
}

/**
 * The roster: the sections this person teaches, and the students in one.
 *
 * Two calls rather than an endpoint of its own. The register is exactly the
 * student list narrowed to a section, and a third way to ask "whose students"
 * would be a third place for the answer to drift.
 */
async function fetchRoster(sectionId: string | null): Promise<Roster> {
  const classes = await api.GET('/v1/classes', {});
  if (classes.error || !classes.data) throw new RosterError(classes.response.status);

  const sections = classes.data.items.flatMap((k) =>
    k.sections.map((s) => ({ id: s.id, label: s.label })),
  );

  const students = await api.GET('/v1/students', {
    params: {
      query: {
        ...(sectionId ? { section: sectionId } : {}),
        // A class, not a school. The cap is the largest register anybody
        // actually takes in one room.
        pageSize: 200,
      },
    },
  });
  if (students.error || !students.data) throw new RosterError(students.response.status);

  return { sections, students: students.data.items };
}

const submitBatch = (batch: Batch) => send(batch);
