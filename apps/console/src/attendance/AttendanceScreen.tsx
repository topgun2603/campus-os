import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Pill, Screen, SkeletonRow, type ScreenStatus } from '../components/index.js';
import { useTenant } from '../shell/tenant-context.js';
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
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [marks, setMarks] = useState<Record<string, State>>({});
  const [done, setDone] = useState(false);
  const [waiting, setWaiting] = useState(() => queued().length);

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
          module: 'attendance',
          roles: [...user.roles],
          onRefused: () => undefined,
        }
      : {
          kind: 'error',
          what: 'The roster could not be loaded.',
          wrote: 'nothing',
          traceId: `web_${Date.now().toString(36)}`,
          onRetry: load,
        }
    : !roster
      ? { kind: 'loading' }
      : roster.students.length === 0
        ? {
            kind: 'empty',
            what: 'Nobody is in this class yet',
            action: 'Open student records',
          }
        : { kind: 'ready' };

  const counts = roster
    ? {
        present: roster.students.filter((s) => (marks[s.id] ?? 'present') === 'present').length,
        absent: roster.students.filter((s) => marks[s.id] === 'absent').length,
        late: roster.students.filter((s) => marks[s.id] === 'late').length,
      }
    : { present: 0, absent: 0, late: 0 };

  return (
    <div className="register">
      <header className="register-head">
        <div>
          <h1 className="ais-type-page-title">Attendance</h1>
          <p className="register-day ais-type-body">{today}</p>
        </div>
        {roster && roster.sections.length > 0 ? (
          <label className="register-pick">
            <span className="sr-only">Class</span>
            <select
              className="register-select ais-type-body"
              value={sectionId ?? ''}
              onChange={(e) => setSectionId(e.target.value || null)}
            >
              <option value="">Everyone you teach</option>
              {roster.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </header>

      <Screen
        status={status}
        {...(waiting > 0 ? { offline: { since: today, queued: waiting } } : {})}
        skeleton={
          <div className="register-list">
            {Array.from({ length: 8 }, (_, i) => (
              <SkeletonRow key={i} />
            ))}
          </div>
        }
      >
        {roster ? (
          <>
            <div className="register-counts">
              <Pill tone="paid">{counts.present} present</Pill>
              <Pill tone="highRisk">{counts.absent} absent</Pill>
              <Pill tone="pending">{counts.late} late</Pill>
            </div>

            <ul className="register-list">
              {roster.students.map((student) => (
                <RegisterRow
                  key={student.id}
                  student={student}
                  state={marks[student.id] ?? 'present'}
                  onState={(state) => setMarks((m) => ({ ...m, [student.id]: state }))}
                />
              ))}
            </ul>

            <div className="register-submit">
              <Button
                done={done}
                doneLabel="Register sent"
                onClick={() => {
                  void submitRegister();
                }}
              >
                Submit the register
              </Button>
              {waiting > 0 ? (
                <span className="register-waiting ais-type-meta" role="status">
                  {waiting === 1 ? 'One register is' : `${waiting} registers are`} saved on this
                  device and will send when you are back.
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
 */
export function RegisterRow({
  student,
  state,
  onState,
}: {
  student: Student;
  state: State;
  onState: (state: State) => void;
}) {
  return (
    <li className="register-row">
      <span className="register-name">
        <span className="ais-type-row-title">{student.fullName}</span>
        <span className="register-meta ais-type-meta">{student.admissionNo}</span>
      </span>
      <span className="register-toggle" role="group" aria-label={student.fullName}>
        {STATES.map((option) => (
          <button
            key={option}
            type="button"
            className={`register-state${state === option ? ' register-state--on' : ''}`}
            aria-pressed={state === option}
            onClick={() => onState(option)}
          >
            {option}
          </button>
        ))}
      </span>
    </li>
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
