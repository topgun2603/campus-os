import {
  Clock,
  Search,
  UserRoundCheck,
  UserRoundX,
  Users,
} from 'lucide-react';
import { Avatar, Button, DatePicker, Input, ModuleTag, Select, StatTile, StatusDot } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { RemarkCell } from './RemarkCell.js';
import type { SaveOutcome } from './remark-saver.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DataTable,
  Screen,
  SkeletonTable,
  type Column,
  type ScreenStatus,
} from '../components/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import { api } from '../auth/session.js';
import { enqueue, dequeue, flush, queued, send } from './queue.js';
import type { Batch } from './queue.js';
import type { ApiClient, components } from '@ai-school/api-client';

type Student = components['schemas']['StudentSummary'];
type State = 'present' | 'absent' | 'late';

/**
 * One row of the register: the child, and what they are marked as now.
 *
 * The mark rides on the row rather than being looked up by the cells, and that
 * is what keeps the column definitions still. Cells that read the marks from
 * the screen made `marks` a dependency of the columns' memo, so every tap on a
 * mark built new cell functions - which TanStack renders as new component
 * types - and React remounted every remark box on the page. A remark typed a
 * moment before the tap went with it. The same bug the remark cell was written
 * to fix, arriving by the other door.
 */
type Row = Student & { mark: State; number: number; onFile: boolean };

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

/** A mark, as a word. */
const STATE_WORD: Record<State, (t: ReturnType<typeof useStrings>) => string> = {
  present: (t) => t.register.statePresent,
  absent: (t) => t.register.stateAbsent,
  late: (t) => t.register.stateLate,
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
 * Today, where the school is.
 *
 * Not `toISOString()`, which is the day in Greenwich: between midnight and
 * half past five in the morning in India that is still yesterday, and a
 * register opened then would read and write the wrong day.
 */
export function localDay(at: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/**
 * The marks a register opens with.
 *
 * What was recorded wins; present is only the default for the rest. The order
 * matters: seeding every student present and then laying the server's marks on
 * top is what makes an unmarked child present - the behaviour the screen is
 * built around - while a child who was marked absent this morning stays absent
 * when the register is reopened.
 */
export function openingMarks(roster: Roster): Record<string, State> {
  return {
    ...Object.fromEntries(roster.students.map((s): [string, State] => [s.id, 'present'])),
    ...(roster.marks ?? {}),
  };
}

export interface Tally {
  present: number;
  absent: number;
  late: number;
  total: number;
  /** Per cent, to one decimal. */
  rate: number;
}

/**
 * The counts and the rate, always of the whole register.
 *
 * Never of the page: counting the rows on screen would make a teacher on page
 * one of three read "12 present" and submit forty-two children.
 *
 * Late counts as present in the rate. A school asking "how many were here"
 * does not mean "how many were punctual", and a register that called a late
 * child absent would disagree with the one on paper. The Present tile still
 * counts only the punctual, because Late has a tile of its own beside it.
 */
export function tally(students: readonly Student[], marks: Record<string, State>): Tally {
  const of = (state: State) => students.filter((s) => (marks[s.id] ?? 'present') === state).length;
  const present = of('present');
  const absent = of('absent');
  const late = of('late');
  const total = students.length;
  const rate = total === 0 ? 0 : Math.round(((present + late) / total) * 1000) / 10;
  return { present, absent, late, total, rate };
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
  saveNote = writeRemark,
  online = browserOnline,
}: {
  loadRoster?: (sectionId: string | null, date: string) => Promise<Roster>;
  submit?: (batch: Batch) => Promise<'sent' | 'refused' | 'unreachable'>;
  /** One remark on its own: set, or removed when blank. See `writeRemark`. */
  saveNote?: (studentId: string, date: string, note: string) => Promise<SaveOutcome>;
  online?: () => boolean;
} = {}) {
  const { user } = useTenant();
  const t = useStrings();
  const today = useMemo(() => localDay(), []);
  /*
   * The day this register is of. Today unless the teacher picks an earlier
   * one to catch up on (owner, 2026-10-30). Never a later one: a register for
   * a day that has not happened is a guess, so the picker offers no such day
   * and `chooseDay` and the submit refuse one however it arrives.
   */
  const [day, setDay] = useState(today);
  const chooseDay = useCallback(
    (next: string) => {
      if (next && next <= today) setDay(next);
    },
    [today],
  );
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [failure, setFailure] = useState<{ status: number; part: RosterPart } | null>(null);
  const [marks, setMarks] = useState<Record<string, State>>({});
  /*
   * Who has a mark on file for today.
   *
   * Kept apart from `marks` because the screen defaults everyone else to
   * present, and "not marked" and "marked present" are different facts. This
   * is what lets the heading say which of the two the teacher is looking at.
   */
  const [recorded, setRecorded] = useState<ReadonlySet<string>>(() => new Set());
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
  /*
   * What the server has, per child, beside the drafts above.
   *
   * The two differ while a save is failing or a remark is held for a child not
   * yet marked. A box that is paged away and back opens on the draft, and this
   * is what tells it the draft is not on file - so it sends it again instead of
   * sitting there as if it were saved.
   */
  const savedRef = useRef<Record<string, string>>({});

  /**
   * The text in a remark box, on every keystroke.
   *
   * Into the ref and nowhere else, so typing re-renders nothing outside the
   * box. It is what Submit reads, which is why a remark typed a moment before
   * pressing it is in the register even though its own save has not fired.
   */
  const draftRemark = useCallback((studentId: string, note: string) => {
    remarksRef.current = { ...remarksRef.current, [studentId]: note };
  }, []);

  /** The props `saveRemark` reads, as they are now. See below for why a ref. */
  const latest = useRef({ saveNote, online });
  latest.current = { saveNote, online };

  /**
   * Saves one remark, on its own, as it is typed.
   *
   * Through the remark's own endpoint, which writes the remark and nothing
   * else. It used to go through the register's batch as a one-child register,
   * and that recorded a mark too - whatever the child showed on screen - so a
   * note typed beside a child nobody had marked yet made the heading count
   * them as taken. A blank box is a removal now, which the batch could never
   * be: it reads blank as "leave it alone", for registers queued on phones.
   *
   * A child with no mark yet has nothing to write a remark beside, and the
   * server says so; the box holds the text and it goes with the register.
   *
   * Not through the device queue. The queue holds one register per day and a
   * new one replaces the old, so a one-child remark queued behind a forty-child
   * register would replace it. A remark that cannot be sent stays in its box,
   * says so, retries - and goes with the register, which does queue.
   *
   * Stable for the life of the screen, and that is load-bearing: this is a
   * dependency of the columns, and the columns' identity is every cell's
   * component type. It used to depend on `online`, whose default was an arrow
   * written in the parameter list - a new function on every render - so every
   * render, a mark tapped or a Submit, rebuilt the columns and remounted every
   * box on the page. A rebuilt box forgot its tick, and one holding a remark
   * for an unmarked child forgot it was holding it, so the remark was never
   * sent on its own. The props are read through `latest` instead, so it does
   * not matter what identity a caller passes.
   */
  const saveRemark = useCallback(
    async (studentId: string, note: string): Promise<SaveOutcome> => {
      if (!latest.current.online()) return 'unreachable';
      const outcome = await latest.current
        .saveNote(studentId, day, note)
        .catch((): SaveOutcome => 'unreachable');
      if (outcome === 'sent') {
        savedRef.current = { ...savedRef.current, [studentId]: note.trim() ? note : '' };
      }
      return outcome;
    },
    [day],
  );

  const load = useCallback(() => {
    setFailure(null);
    loadRoster(sectionId, day)
      .then((next) => {
        setRoster(next);
        setMarks(openingMarks(next));
        setRecorded(new Set(Object.keys(next.marks ?? {})));
        remarksRef.current = { ...(next.notes ?? {}) };
        savedRef.current = { ...(next.notes ?? {}) };
        setDone(false);
      })
      .catch((error: unknown) => {
        setRoster(null);
        setFailure(
          error instanceof RosterError
            ? { status: error.status, part: error.part }
            : { status: 0, part: 'roster' },
        );
      });
  }, [loadRoster, sectionId, day]);

  /*
   * A changed mark is an unsent register again.
   *
   * Without this the button stayed "Register sent", disabled, after the
   * teacher corrected a child - so the correction could not be submitted
   * short of reloading the page. Stable, so it does not move the columns.
   */
  const setMark = useCallback((studentId: string, state: State) => {
    setMarks((m) => ({ ...m, [studentId]: state }));
    setDone(false);
  }, []);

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
    if (!roster || day > today) return;
    const batch: Batch = {
      date: day,
      source: 'teacher',
      marks: roster.students.map((s) => ({
        studentId: s.id,
        state: marks[s.id] ?? 'present',
        clientTs: new Date().toISOString(),
        // Stable per student per day. A retry of this register is a replay,
        // not a second submission.
        idempotencyKey: `${day}-${sectionId ?? 'all'}-${s.id}`,
        // Blank is left out: the endpoint would read it as "leave the remark
        // alone" anyway, and sending it would only suggest it did something.
        ...(remarksRef.current[s.id]?.trim() ? { note: remarksRef.current[s.id] } : {}),
      })),
    };

    // Queued first, sent second. If the tab closes between the two, the marks
    // are still on the device; if it were the other way round, a teacher who
    // walked away at the wrong moment would lose the register.
    //
    // The count on screen waits for the answer, though. The copy queued here is
    // a register on its way, not one left on the device, and counting it put
    // the offline banner up above the table for the length of every request
    // that then succeeded - the screen jumping down and back on each Submit.
    const item = enqueue(batch);

    const outcome = online() ? await submit(batch) : 'unreachable';
    if (outcome === 'sent' || outcome === 'refused') dequeue(item.id);
    setWaiting(queued().length);
    setDone(outcome === 'sent');
    if (outcome === 'sent') {
      // The remarks it carried are on file now; the blank ones left whatever
      // was there alone, so they change nothing here either.
      for (const mark of batch.marks) {
        if (mark.note) savedRef.current = { ...savedRef.current, [mark.studentId]: mark.note };
      }
      // Everyone sent is everyone on file, which is what the heading says next
      // - and what tells a remark held for want of a mark that it has one.
      setRecorded(new Set(roster.students.map((s) => s.id)));
    }
  };

  const status: ScreenStatus = failure
    ? failure.status === 403
      ? {
          kind: 'noPermission',
          module: t.register.title.toLowerCase(),
          roles: [...user.roles],
          onRefused: () => undefined,
        }
      : {
          kind: 'error',
          what: failure.part === 'marks' ? t.register.marksUnread : t.register.failed,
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
  /*
   * The rate is of the roll on screen, not of the school: a class teacher
   * marking 6-B is told what 6-B's attendance is, and a number that quietly
   * widened to the whole school would be the kind of figure somebody reads out
   * in a meeting.
   */
  const counts = tally(roster?.students ?? [], marks);
  const rate = counts.rate;

  /** How many of this register have a mark on file, for the heading. */
  const onFile = roster ? roster.students.filter((s) => recorded.has(s.id)).length : 0;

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
  const shown = useMemo<Row[]>(() => {
    const from = pageSize <= 0 ? 0 : (page - 1) * pageSize;
    const slice = pageSize <= 0 ? matching : matching.slice(from, from + pageSize);
    /*
     * The row number is the position in the register rather than anything
     * about the child: a teacher reading names off a paper roll is counting
     * down it. It follows the page and the sort, which is why it is put on the
     * row here rather than stored.
     */
    return slice.map((student, i) => ({
      ...student,
      mark: markOf(student),
      number: from + i + 1,
      onFile: recorded.has(student.id),
    }));
  }, [matching, page, pageSize, markOf, recorded]);

  // A narrower list is a different list, not a different page of this one.
  useEffect(() => setPage(1), [text, only, pageSize, sectionId]);

  /*
   * Built once per language, and that is load-bearing.
   *
   * Every cell function here is a component type to TanStack, so a new array
   * remounts every cell in the table. Nothing that changes while somebody is
   * marking - the marks, the page, the sort - may be a dependency: they arrive
   * on the rows instead. See `Row`.
   */
  const columns = useMemo<Column<Row>[]>(
    () => [
      {
        id: 'index',
        header: '#',
        cell: ({ row }) => (
          <span className="font-mono text-meta text-muted-foreground">
            {row.original.number}
          </span>
        ),
      },
      {
        id: 'name',
        header: t.register.colStudent,
        cell: ({ row }) => (
          <span className="flex items-center gap-3">
            <Avatar name={row.original.fullName} size="sm" />
            <span className="text-body font-bold leading-tight">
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
          <span className="font-mono text-meta text-muted-foreground">
            {row.original.admissionNo}
          </span>
        ),
      },
      {
        id: 'class',
        header: t.register.colClass,
        cell: ({ row }) =>
          row.original.className ? (
            <ModuleTag module="academics" className="font-mono">
              {row.original.className}
              {row.original.sectionName ? ` - ${row.original.sectionName}` : ''}
            </ModuleTag>
          ) : (
            <span className="text-meta text-muted-foreground">{t.register.notPlaced}</span>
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
            status={ATTENDANCE_DOT[row.original.mark]}
            // The state's own word. `stateName` is the filter's - "Only
            // absent" - and read as a child's status it said something else.
            label={STATE_WORD[row.original.mark](t)}
          />
        ),
      },
      {
        id: 'mark',
        header: t.register.colMark,
        cell: ({ row }) => (
          <Toggle
            student={row.original}
            state={row.original.mark}
            onState={(state) => setMark(row.original.id, state)}
          />
        ),
      },
      {
        id: 'remark',
        header: t.register.colRemarks,
        /*
         * A note beside a mark, which saves itself and goes with the register.
         *
         * Keyed by the student: rows are keyed by position, so without it a
         * re-sort would hand this box - and the text being typed into it - to
         * whichever child moved into the row.
         */
        cell: ({ row }) => (
          <RemarkCell
            key={row.original.id}
            studentId={row.original.id}
            initial={remarksRef.current[row.original.id] ?? ''}
            saved={savedRef.current[row.original.id] ?? ''}
            onFile={row.original.onFile}
            labels={{
              placeholder: t.register.addRemark,
              label: t.register.remarkFor(row.original.fullName),
              saved: t.register.remarkSaved,
              saving: t.register.remarkSaving,
              failed: t.register.remarkFailed,
              retry: t.register.remarkRetry,
              held: t.register.remarkHeld,
            }}
            onSave={saveRemark}
            onDraft={draftRemark}
          />
        ),
      },
    ],
    [t, setMark, saveRemark, draftRemark],
  );

  return (
    // `register` is the hook register.css reaches into the table with: the rows
    // are DataTable's, so there is nowhere else to hang the stripe down a
    // marked row or the stacking on a phone.
    <div className="register flex flex-col gap-[var(--ais-space-base)]">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">
            {t.register.title}
          </h1>
          <p className="m-0 mt-1 text-body text-muted-foreground">{t.register.lead}</p>
          {/*
            Whether this is a register or a default.

            The screen opens everyone present who has no mark, which is right
            for a fresh morning and misleading on a reopened one unless it is
            said. This line is the difference between "38 present" meaning
            the teacher counted them and meaning nobody has looked yet.
          */}
          {roster && roster.students.length > 0 ? (
            <DayRecord marked={onFile} of={roster.students.length} past={day < today} />
          ) : null}
        </div>

        <div className="flex items-center gap-3">
          {/*
            The day, as a picker rather than a line under the title.

            A register is always OF a day, and the day is the single thing a
            teacher checks before marking forty children. It opens on today; a
            missed day can be picked to catch up, a day still to come cannot.
          */}
          <DatePicker
            id="register-day"
            className="w-[11rem] font-semibold"
            label={t.register.registerDay}
            value={day}
            max={today}
            onChange={chooseDay}
          />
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
              className={FILTER}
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
            className={FILTER}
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
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOnly(null);
                setText('');
              }}
            >
              {t.register.showEveryone}
            </Button>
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
              rowTone={(row) => (row.mark === 'present' ? undefined : row.mark)}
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
              <p className="m-0 text-body font-medium text-muted-foreground">{t.register.noneMatch}</p>
            ) : null}

            <div className="flex flex-wrap items-center gap-[var(--ais-space-base)]">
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
              <span className="text-meta font-medium text-muted-foreground">
                {t.register.sendingAll(roster.students.length)}
              </span>
              {waiting > 0 ? (
                // --ais-state-offline-ink, not --ais-color-state-offline-ink:
                // the state tokens are not under the colour namespace.
                <span
                  className="text-meta font-medium text-[var(--ais-state-offline-ink)]"
                  role="status"
                >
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
    <span
      /*
       * One control, three segments - not three floating pills.
       *
       * Three separate pills on forty rows is a hundred and twenty objects,
       * and the register read as a field of buttons rather than as a list of
       * children. Joined into a single bordered group it is one object per
       * row, and the row's content is the child again.
       *
       * A track with pills in it rather than a strip of segments clipped by
       * `overflow: hidden`. Clipping put a sliver of the selected segment's
       * ring against the container's own border, visible on every marked row
       * in dark mode.
       */
      className="inline-flex flex-none gap-0.5 rounded-pill border border-border bg-background p-0.5 max-[620px]:flex-wrap max-[620px]:justify-start"
      role="group"
      aria-label={student.fullName}
    >
      {STATES.map((option) => (
        <button
          key={option}
          type="button"
          className={cn(
            'cursor-pointer rounded-pill border-0 px-[var(--ais-space-base)]',
            'min-h-7.5 text-meta font-semibold transition-colors',
            'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
            state === option
              ? ON[option]
              : 'bg-transparent text-muted-foreground hover:bg-card hover:text-foreground',
          )}
          // Absent and late carry their own tint and present stays quiet, so
          // the segment says which one it is - for a test, and for anything
          // that wants to find the absentees without reading colours.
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

/**
 * The colour is the meaning, not the selection.
 *
 * Every row used to fill its chosen segment with the darkest ink in the
 * product, so "present" - the answer on almost every row - was the loudest
 * thing on the screen, forty times over. The same principle the roster applies
 * to its status column: the unremarkable answer does not get a badge, because
 * a badge on every row hides the one that matters.
 *
 * So present selected is quiet - lifted onto the card surface, the way the
 * view switch marks its choice - and absent and late carry their own semantic
 * tint. What the eye catches going down the list is exactly the set of
 * children the teacher has to do something about. The choice is also
 * aria-pressed, so it is never said by colour alone.
 */
const ON: Record<State, string> = {
  present: 'bg-card text-foreground shadow-card',
  absent: 'bg-[var(--ais-pill-high-risk-bg)] text-[var(--ais-pill-high-risk-ink)]',
  late: 'bg-[var(--ais-pill-pending-bg)] text-[var(--ais-pill-pending-ink)]',
};

/*
 * A filter picker above the register: sized to its answer, and a pill like
 * the search box beside it. "Everyone you teach" is an answer rather than a
 * prompt, so it is not greyed as a placeholder.
 */
const FILTER = 'w-auto rounded-pill data-[placeholder]:text-foreground';

/** What is on file for the day, in one line. */
export function DayRecord({ marked, of, past = false }: { marked: number; of: number; past?: boolean }) {
  const t = useStrings();
  if (past) {
    return (
      <p
        className="mt-1 mb-0 text-meta font-semibold text-[var(--ais-color-text-secondary)]"
        data-recorded={marked > 0 ? 'true' : 'false'}
        data-past="true"
      >
        {marked === 0 ? t.register.pastNotTaken : t.register.pastRecorded(marked, of)}
      </p>
    );
  }
  return (
    <p
      className="mt-1 mb-0 text-meta font-semibold text-[var(--ais-color-text-secondary)]"
      data-recorded={marked > 0 ? 'true' : 'false'}
    >
      {marked === 0 ? t.register.dayNotTaken : t.register.dayRecorded(marked, of)}
    </p>
  );
}

/** Which of the reads failed: the people, or what is recorded about them. */
export type RosterPart = 'roster' | 'marks';

export class RosterError extends Error {
  constructor(
    readonly status: number,
    readonly part: RosterPart = 'roster',
  ) {
    super(`${part} returned ${status}`);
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
export async function fetchRoster(
  sectionId: string | null,
  date: string,
  client: Pick<ApiClient, 'GET'> = api,
): Promise<Roster> {
  const classes = await client.GET('/v1/classes', {});
  if (classes.error || !classes.data) throw new RosterError(classes.response.status);

  const sections = classes.data.items.flatMap((k) =>
    k.sections.map((s) => ({ id: s.id, label: s.label })),
  );

  const students = await client.GET('/v1/students', {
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
   * A failure here is a failure of the screen, not something to step round.
   * This used to carry on with an empty map - "an unreadable register is still
   * a markable one" - which opened the morning's three absentees as present,
   * one press of Submit away from writing that over them. The default the
   * screen draws is only safe when we know what is on file; when we do not,
   * the honest screen is the error, with a retry.
   *
   * Only the day itself: `periodId` null. Period marks are the timetable's,
   * and laying a first-period absence over the day would be a different
   * question answered without saying so.
   */
  const register = await client.GET('/v1/attendance', {
    params: {
      query: {
        date,
        ...(sectionId ? { sectionId } : {}),
      },
    },
  });
  if (register.error || !register.data) {
    throw new RosterError(register.response.status, 'marks');
  }

  const marked = register.data.marks.filter((m) => !m.periodId);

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

/**
 * Whether the browser thinks it has a network.
 *
 * Here rather than inline as the prop's default, so the default is one
 * function and not a new one per render. See `saveRemark`.
 */
const browserOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine);

/**
 * One remark, through its own endpoint: PUT to set it, DELETE when the box is
 * blank. The mark beside it is not written either way.
 *
 * 409 is the server saying the child has no mark yet - not a failure, and
 * not worth retrying until somebody marks them, so it is `held`. The other
 * statuses are read the way the register's are: 5xx is ours and worth trying
 * again, any other 4xx will be refused identically forever.
 */
export async function writeRemark(
  studentId: string,
  date: string,
  note: string,
  client: Pick<ApiClient, 'PUT' | 'DELETE'> = api,
): Promise<SaveOutcome> {
  const path = { date, studentId };
  try {
    const { response } = note.trim()
      ? await client.PUT('/v1/attendance/{date}/students/{studentId}/remark', {
          params: { path },
          body: { note },
        })
      : await client.DELETE('/v1/attendance/{date}/students/{studentId}/remark', {
          params: { path },
        });
    if (response.ok) return 'sent';
    if (response.status === 409) return 'held';
    return response.status >= 500 ? 'unreachable' : 'refused';
  } catch {
    return 'unreachable';
  }
}
