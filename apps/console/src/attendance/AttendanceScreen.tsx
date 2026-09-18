import {
  CalendarDays,
  Clock,
  Search,
  UserRoundCheck,
  UserRoundX,
  Users,
} from 'lucide-react';
// Aliased: this screen's submit button still uses the older Button, which has
// the done / doneLabel pair that turns a button into its own confirmation.
import { Avatar, Button as UiButton, Input, StatTile, StatusDot } from '../ui/index.js';
import { RemarkCell } from './RemarkCell.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  DataTable,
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

/**
 * Which dot a mark wears.
 *
 * StatusDot's vocabulary is the student record's - enrolled, suspended,
 * withdrawn - so the register's three map onto it rather than the component
 * growing a second set of names for the same three colours.
 */
const ATTENDANCE_DOT: Record<State, string> = {
  present: 'enrolled',
  absent: 'suspended',
  late: 'alumni',
};

export interface Roster {
  sections: { id: string; label: string }[];
  students: Student[];
  /**
   * What is already recorded for the day, by student.
   *
   * A student missing from this map has not been marked, which is a different
   * fact from being marked present - and the reason the register can now open
   * onto the truth rather than onto a default.
   */
  marks?: Record<string, State>;
  /** The remark beside each mark, where there is one. */
  notes?: Record<string, string>;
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
  /*
   * A note per child, kept in a ref rather than in state.
   *
   * It is never rendered from here - the cell holds its own text - so putting
   * it in state would re-render the whole table on every keystroke for no
   * visible change. What this is for is seeding a cell when a row first
   * appears, and building the batch on submit.
   */
  const remarksRef = useRef<Record<string, string>>({});

  /**
   * Saves one remark, on its own, as it is typed.
   *
   * Through the same batch endpoint as the register: one mark, carrying this
   * child's current state and the new note. The endpoint is idempotent per
   * student per day, so this is an update of the row the register will submit
   * later rather than a competing write - and the key is the same one, which
   * is what makes the two agree.
   */
  const saveRemark = useCallback(
    async (studentId: string, note: string) => {
      remarksRef.current = { ...remarksRef.current, [studentId]: note };
      const outcome = await submit({
        date: today,
        source: 'teacher',
        marks: [
          {
            studentId,
            state: marksRef.current[studentId] ?? 'present',
            clientTs: new Date().toISOString(),
            idempotencyKey: `${today}-${sectionId ?? 'all'}-${studentId}`,
            note,
          },
        ],
      });
      // Thrown so the cell can leave the text alone and try again on the next
      // keystroke. Swallowing it would show a tick for a note nobody has.
      if (outcome !== 'sent') throw new Error(outcome);
    },
    [submit, today, sectionId],
  );

  /*
   * The marks, for the saver above.
   *
   * `saveRemark` must not depend on `marks` - it is in the columns' memo, and
   * a new function on every mark would rebuild the columns and take the caret
   * out of the remark box, which is the bug this whole cell exists to fix.
   */
  const marksRef = useRef<Record<string, State>>({});
  useEffect(() => {
    marksRef.current = marks;
  }, [marks]);

  const load = useCallback(() => {
    setFailure(null);
    loadRoster(sectionId)
      .then((next) => {
        setRoster(next);
        /*
         * What was recorded wins; present is only the default for the rest.
         *
         * The order matters. Seeding every student present and then laying the
         * server's marks on top is what makes an unmarked child present - the
         * behaviour the screen is built around - while a child who was marked
         * absent this morning stays absent when the register is reopened.
         */
        setMarks({
          ...Object.fromEntries(next.students.map((s) => [s.id, 'present'])),
          ...(next.marks ?? {}),
        });
        remarksRef.current = next.notes ?? {};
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
        ...(remarksRef.current[s.id] ? { note: remarksRef.current[s.id] } : {}),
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
        total: roster.students.length,
      }
    : { present: 0, absent: 0, late: 0, total: 0 };

  /*
   * The rate, to one decimal.
   *
   * Of the roll on screen, not of the school: a class teacher marking 6-B is
   * told what 6-B's attendance is, and a number that quietly widened to the
   * whole school would be the kind of figure somebody reads out in a meeting.
   *
   * Late counts as present. A child who arrived is in the room, and a register
   * that called them absent would disagree with the one on paper.
   */
  const rate =
    counts.total === 0
      ? 0
      : Math.round(((counts.present + counts.late) / counts.total) * 1000) / 10;

  /** A whole-number share, for the two tiles that are worth one. */
  const share = (n: number, of: number): number => (of === 0 ? 0 : Math.round((n / of) * 100));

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
        id: 'index',
        header: '#',
        /*
         * The row number, and it is the position in the register rather than
         * anything about the child.
         *
         * A teacher reading names off a paper roll is counting down it, so the
         * number is what they are actually on. It follows the page and the
         * sort, which is why it is computed here rather than stored.
         */
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground">
            {(page - 1) * pageSize + row.index + 1}
          </span>
        ),
      },
      {
        id: 'name',
        header: t.register.colStudent,
        cell: ({ row }) => (
          <span className="flex items-center gap-3">
            <Avatar name={row.original.fullName} size="sm" />
            <span className="text-[12.5px] font-bold leading-tight">
              {row.original.fullName}
            </span>
          </span>
        ),
      },
      {
        id: 'admissionNo',
        header: t.register.colAdmission,
        // Mono: "ids, codes, timestamps and section labels only."
        cell: ({ row }) => (
          <span className="font-mono text-[11.5px] text-muted-foreground">
            {row.original.admissionNo}
          </span>
        ),
      },
      {
        id: 'class',
        header: t.register.colClass,
        cell: ({ row }) =>
          row.original.className ? (
            <span className="inline-flex items-center rounded-chip bg-[var(--ais-module-academics-bg)] px-2 py-1 font-mono text-[11px] font-semibold text-[var(--ais-module-academics-ink)]">
              {row.original.className}
              {row.original.sectionName ? ` - ${row.original.sectionName}` : ''}
            </span>
          ) : (
            <span className="text-[11.5px] text-muted-foreground">{t.register.notPlaced}</span>
          ),
      },
      {
        id: 'status',
        header: t.register.colStatus,
        /*
         * What this child is marked as, said in words.
         *
         * The Mark column beside it is the control; this is the answer. They
         * look redundant until somebody is scanning for the absentees rather
         * than setting them - reading a row of three identical buttons to find
         * which one is pressed is the thing this column removes.
         */
        cell: ({ row }) => (
          <StatusDot
            status={ATTENDANCE_DOT[markOf(row.original)]}
            label={t.register.stateName[markOf(row.original)] ?? markOf(row.original)}
          />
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
      {
        id: 'remark',
        header: t.register.colRemarks,
        /*
         * A note beside a mark.
         *
         * Held on this screen only and NOT sent: the batch contract in
         * queue.ts has no field for it, and inventing one here would mean a
         * teacher typing "at the dentist" into a box that throws it away on
         * submit. It is wired to state so the column is real, and the item
         * that carries remarks to the API is where it starts being kept.
         */
        cell: ({ row }) => (
          <RemarkCell
            studentId={row.original.id}
            initial={remarksRef.current[row.original.id] ?? ''}
            placeholder={t.register.addRemark}
            label={t.register.remarkFor(row.original.fullName)}
            savedLabel={t.register.remarkSaved}
            onSave={saveRemark}
          />
        ),
      },
    ],
    [t, markOf, page, pageSize, saveRemark],
  );

  return (
    <div className="register">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="m-0 text-[25px] font-extrabold leading-tight tracking-[-0.6px]">
            {t.register.title}
          </h1>
          <p className="m-0 mt-1 text-[12.5px] text-muted-foreground">{t.register.lead}</p>
        </div>

        <div className="flex items-center gap-3">
          {/*
            The day, as a chip rather than a line under the title.

            A register is always OF a day, and the day is the single thing a
            teacher checks before marking forty children. Beside the button
            that starts the marking, it is read; under the heading, it was not.
          */}
          <span className="inline-flex h-9 items-center gap-2 rounded-pill border border-border bg-card px-3 text-[12.5px] font-semibold shadow-card">
            <CalendarDays className="size-4 text-muted-foreground" />
            {today}
          </span>
          {/*
            No "Take attendance" button here.

            The reference design has one, and it does not belong: this screen
            IS the taking of attendance. Everyone begins present, the marking
            is the rows themselves, and the only real action is Submit, which
            sits at the foot where somebody lands after marking. A button at
            the top that opens the thing you are already looking at is a button
            that has to do something meaningless to justify itself - it was
            clearing the filters.
          */}
        </div>
      </header>

      {/*
        Outside the Screen and above it: the counts are the whole register and
        stay true while the list underneath is filtered down to three children
        or paged to the second of three.
      */}
      {roster ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label={t.register.presentLabel}
            value={String(counts.present)}
            note={t.register.rateNote(rate)}
            icon={<UserRoundCheck className="size-5" />}
            tint="success"
          />
          <StatTile
            label={t.register.absentLabel}
            value={String(counts.absent)}
            note={t.register.ofRoll(share(counts.absent, counts.total))}
            icon={<UserRoundX className="size-5" />}
            tint="danger"
          />
          <StatTile
            label={t.register.lateLabel}
            value={String(counts.late)}
            note={t.register.ofRoll(share(counts.late, counts.total))}
            icon={<Clock className="size-5" />}
            tint="exams"
          />
          <StatTile
            label={t.register.totalLabel}
            value={String(counts.total)}
            note={t.register.forSelection}
            icon={<Users className="size-5" />}
            tint="academics"
          />
        </div>
      ) : null}

      {roster ? (
        <div className="flex flex-wrap items-center gap-3">
          {roster.sections.length > 0 ? (
            <Select
              label={t.register.classLabel}
              value={sectionId ?? ''}
              onChange={(next) => setSectionId(next || null)}
              clearable
              placeholder={t.register.everyone}
              options={roster.sections.map((s) => ({ value: s.id, label: s.label }))}
            />
          ) : null}

          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t.register.search}</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t.register.search}
              className="w-full rounded-pill pl-9"
            />
          </label>

          {/*
            Not a filter on a record, a filter on what this teacher has just
            marked. "Show me the absentees" before submitting is the review a
            register actually gets.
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

          {only || text !== '' ? (
            <UiButton
              variant="ghost"
              size="sm"
              onClick={() => {
                setOnly(null);
                setText('');
              }}
            >
              {t.register.showEveryone}
            </UiButton>
          ) : null}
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

  /*
   * What is already recorded for today.
   *
   * This is the half the screen never had. Without it the register opened with
   * everybody present whatever had actually been marked, so a teacher who
   * recorded three absentees in the morning and came back after lunch was
   * shown forty present - and submitting would have overwritten the real marks
   * with the default.
   *
   * A failure here is not a failure of the roster: an unreadable register is
   * still a markable one, and refusing to draw the screen because yesterday's
   * marks could not be fetched would be the worse outcome.
   */
  const register = await api.GET('/v1/attendance', {
    params: {
      query: {
        date: new Date().toISOString().slice(0, 10),
        ...(sectionId ? { sectionId } : {}),
      },
    },
  });

  const marked = register.data?.marks ?? [];

  return {
    sections,
    students: students.data.items,
    marks: Object.fromEntries(marked.map((m) => [m.studentId, m.state])),
    notes: Object.fromEntries(
      marked.filter((m) => m.note).map((m) => [m.studentId, m.note as string]),
    ),
  };
}

const submitBatch = (batch: Batch) => send(batch);
