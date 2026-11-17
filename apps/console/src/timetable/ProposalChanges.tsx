import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Badge, Button, Select } from '../ui/index.js';
import { FormDialog, FormFrame, Segmented } from '../platform/FormDialog.js';
import type { Strings } from '../i18n/strings.js';
import { dayName, proposalDiff, type Slot } from './timetable.js';
import type { Period, TimetableEntry, TimetableProposal } from './timetable.source.js';

/**
 * What committing a re-solved week would change, before anyone commits it
 * (S4-WEB-125). Every class that moves, from and to; every teacher whose day
 * grows or shrinks. Commit and Discard sit in the footer so the decision is
 * made where the changes are read.
 */
export function ProposalChanges({
  open,
  onClose,
  proposal,
  current,
  periods,
  locale,
  t,
  mayWrite,
  busy,
  refused,
  onCommit,
  onDiscard,
}: {
  open: boolean;
  onClose: () => void;
  proposal: TimetableProposal;
  current: readonly TimetableEntry[];
  periods: readonly Period[];
  locale: string;
  t: Strings;
  mayWrite: boolean;
  busy: 'commit' | 'discard' | null;
  refused: string | null;
  onCommit: () => void;
  onDiscard: () => void;
}) {
  const c = t.timetable;
  const [view, setView] = useState<'moves' | 'teachers'>('moves');
  const [sectionId, setSectionId] = useState('');
  const [teacherId, setTeacherId] = useState('');

  const order = useMemo(() => new Map(periods.map((p) => [p.id, p.ordinal])), [periods]);
  const diff = useMemo(() => (open ? proposalDiff(proposal, current, order) : null), [open, proposal, current, order]);

  // Names come from the grid: re-solving keeps who teaches what, so every
  // section, subject and teacher in a proposal is already on the grid.
  const names = useMemo(() => {
    const section = new Map<string, string>();
    const subject = new Map<string, string>();
    const teacher = new Map<string, string>();
    for (const e of current) {
      section.set(e.sectionId, e.sectionLabel);
      if (e.subjectId && e.subjectName) subject.set(e.subjectId, e.subjectName);
      if (e.teacherStaffId && e.teacherName) teacher.set(e.teacherStaffId, e.teacherName);
    }
    return { section, subject, teacher };
  }, [current]);
  const periodName = (id: string) => periods.find((p) => p.id === id)?.name ?? '';
  const slot = (s: Slot) => c.slotAt(dayName(s.day, locale, 'short'), periodName(s.periodId));
  const byLabel = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

  if (!diff) return null;

  const movedSections = [...new Set(diff.moves.map((m) => m.sectionId))]
    .map((id) => ({ value: id, label: names.section.get(id) ?? id }))
    .sort((a, b) => byLabel(a.label, b.label));
  const involved = new Set([
    ...diff.moves.map((m) => m.teacherStaffId).filter((x): x is string => !!x),
    ...diff.teacherDays.map((d) => d.teacherStaffId),
  ]);
  const teacherOptions = [...involved]
    .map((id) => ({ value: id, label: names.teacher.get(id) ?? id }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const moves = diff.moves.filter(
    (m) => (!sectionId || m.sectionId === sectionId) && (!teacherId || m.teacherStaffId === teacherId),
  );
  const bySection = new Map<string, typeof moves>();
  for (const m of moves) bySection.set(m.sectionId, [...(bySection.get(m.sectionId) ?? []), m]);
  const sectionGroups = [...bySection].sort((a, b) =>
    byLabel(names.section.get(a[0]) ?? '', names.section.get(b[0]) ?? ''),
  );

  const days = diff.teacherDays.filter((d) => !teacherId || d.teacherStaffId === teacherId);
  const byTeacher = new Map<string, typeof days>();
  for (const d of days) byTeacher.set(d.teacherStaffId, [...(byTeacher.get(d.teacherStaffId) ?? []), d]);
  const teacherGroups = [...byTeacher].sort((a, b) =>
    (names.teacher.get(a[0]) ?? '').localeCompare(names.teacher.get(b[0]) ?? ''),
  );

  return (
    <FormDialog open={open} onClose={onClose} name="proposal-changes" width={860}>
      <FormFrame
        form="proposal-changes"
        title={c.changesTitle}
        description={c.changesLead(diff.moves.length, byTeacherCount(diff.teacherDays))}
        refused={refused}
        actions={
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy !== null} data-action="close-changes">
              {c.close}
            </Button>
            {mayWrite ? (
              <>
                <Button variant="secondary" onClick={onDiscard} disabled={busy !== null} data-action="changes-discard">
                  {busy === 'discard' ? c.discarding : c.discard}
                </Button>
                <Button onClick={onCommit} disabled={busy !== null} data-action="changes-commit">
                  {busy === 'commit' ? c.committing : c.commit}
                </Button>
              </>
            ) : null}
          </>
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <Segmented
            label={c.changesView}
            value={view}
            onChange={setView}
            part="changes-view"
            options={[
              { value: 'moves', label: c.viewMoves(diff.moves.length) },
              { value: 'teachers', label: c.viewTeachers(byTeacherCount(diff.teacherDays)) },
            ]}
          />
          <span className="ml-auto flex flex-wrap gap-2">
            {view === 'moves' ? (
              <span className="w-48" data-part="changes-section">
                <Select id="changes-section" label={c.section} value={sectionId} onChange={setSectionId} options={movedSections} placeholder={c.allSections} clearable />
              </span>
            ) : null}
            <span className="w-56" data-part="changes-teacher">
              <Select id="changes-teacher" label={c.teacher} value={teacherId} onChange={setTeacherId} options={teacherOptions} placeholder={c.allTeachers} clearable />
            </span>
          </span>
        </div>
        <p className="m-0 text-meta text-muted-foreground">{c.commitAsk}</p>

        {view === 'moves' ? (
          sectionGroups.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground" data-part="no-moves">
              {diff.moves.length === 0 ? c.unchanged : c.noMovesHere}
            </p>
          ) : (
            <div className="flex flex-col gap-4" data-part="moves">
              {sectionGroups.map(([id, list]) => (
                <section key={id} data-section={id} className="flex flex-col gap-1">
                  <h3 className="m-0 text-row-title font-bold">
                    {names.section.get(id) ?? id} <span className="text-meta font-medium text-muted-foreground">· {c.movesCount(list.length)}</span>
                  </h3>
                  <ul className="m-0 flex list-none flex-col p-0">
                    {list.map((m, i) => (
                      <li
                        key={i}
                        data-move=""
                        className="grid grid-cols-1 gap-x-4 gap-y-1 border-b border-border py-2 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto]"
                      >
                        <span className="min-w-0 text-body">
                          <span className="font-semibold">{m.subjectId ? names.subject.get(m.subjectId) ?? c.noSubject : c.noSubject}</span>
                          <span className="text-muted-foreground"> · {m.teacherStaffId ? names.teacher.get(m.teacherStaffId) ?? '' : c.gapBadge}</span>
                        </span>
                        <span className="flex flex-wrap items-center gap-2 text-body tabular-nums">
                          {m.from ? <span data-part="from">{slot(m.from)}</span> : <Badge tone="selected">{c.added}</Badge>}
                          <ArrowRight className="size-4 text-muted-foreground" aria-label={c.movesTo} />
                          {m.to ? (
                            <span className="font-semibold" data-part="to">
                              {slot(m.to)}
                            </span>
                          ) : (
                            <Badge tone="highRisk">{c.leftOut}</Badge>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )
        ) : teacherGroups.length === 0 ? (
          <p className="m-0 text-body text-muted-foreground" data-part="no-teacher-days">
            {c.noTeacherDays}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0" data-part="teacher-days">
            {teacherGroups.map(([id, list]) => (
              <li
                key={id}
                data-teacher={id}
                className="grid grid-cols-1 gap-x-4 gap-y-1 border-b border-border py-2 last:border-b-0 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]"
              >
                <span className="min-w-0 truncate text-body font-semibold">{names.teacher.get(id) ?? id}</span>
                <span className="flex flex-wrap gap-2">
                  {list.map((d) => (
                    <Badge key={d.day} tone={d.after > d.before ? 'pending' : 'read'} data-day={d.day}>
                      {c.dayCount(dayName(d.day, locale, 'short'), d.before, d.after)}
                    </Badge>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </FormFrame>
    </FormDialog>
  );
}

function byTeacherCount(days: readonly { teacherStaffId: string }[]): number {
  return new Set(days.map((d) => d.teacherStaffId)).size;
}
