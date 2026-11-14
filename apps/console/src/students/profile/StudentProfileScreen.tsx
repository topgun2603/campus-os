import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, CalendarCheck, GraduationCap, Pencil, Wallet } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  NoPermissionState,
  Skeleton,
  StatCard,
  StatCardSkeleton,
  StatRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../ui/index.js';
import { GoLink } from '../../lib/go.js';
import { useStrings } from '../../i18n/context.js';
import { useModules } from '../../shell/modules-context.js';
import { useTenant } from '../../shell/tenant-context.js';
import { StudentPhoto } from '../StudentPhoto.js';
import { StudentForm } from '../StudentForm.js';
import { forgetPhoto } from '../photo-src.js';
import { StudentWriteError } from '../students.source.js';
import type { ClassOption, StudentDraft, StudentRecord, StudentSource } from '../students.source.js';
import type { GuardianSource } from '../guardians.source.js';
import type { KitSource } from '../../inventory/kits.source.js';
import type { SettingsSource } from '../../settings/settings.source.js';
import { ReadCacheProvider, makeReadCache, useRead } from './Part.js';
import type { ReadState } from './Part.js';
import { rupees } from '../../money.js';
import type { ProfileSource } from './profile.source.js';
import {
  AcademicsTab,
  AttendanceTab,
  AwardsTab,
  ConsentTab,
  FeesTab,
  HistoryTab,
  KitTab,
  OverviewTab,
  TABS,
  TimetableTab,
  TransportTab,
  byExam,
  examPercent,
} from './ProfileTabs.js';
import type { ProfileTab } from './ProfileTabs.js';

/**
 * A student's profile (S4-WEB-94): the page a roster row opens.
 *
 * A header - photograph, name, numbers, class, campus, status and three
 * figures - over a tab per part of the child's school life. Nothing here
 * decides who sees what: every figure and every part asks its own endpoint,
 * and the server's answer is the permission. A figure the reader may not see
 * is simply not drawn; a part they may not see says so inside its tab. Only
 * the record itself can refuse the page, because without it there is no one
 * to show.
 *
 * The selected tab is the route's `?tab=`, handed in, so a reload or the back
 * button returns to the same part of the record.
 */
export interface StudentProfileProps {
  studentId: string;
  source: ProfileSource;
  /** The roster's source: the edit dialog writes through it. */
  students: StudentSource;
  guardians: GuardianSource;
  kits: KitSource;
  lookups: SettingsSource;
  tab: ProfileTab;
  onTab: (next: ProfileTab) => void;
  /**
   * The AI reading of this pupil (S4-AI-11), when it exists: a card drawn
   * under the header. Nothing is drawn while it is absent.
   */
  aiReading?: ReactNode;
}

const MODULE = 'student_records';

export function StudentProfileScreen(props: StudentProfileProps) {
  // A new cache per student, and after an edit, so the page reads afresh.
  const [generation, setGeneration] = useState(0);
  const cache = useMemo(() => makeReadCache(), [props.source, props.studentId, generation]);
  return (
    <ReadCacheProvider value={cache}>
      <Profile {...props} onSaved={() => setGeneration((n) => n + 1)} />
    </ReadCacheProvider>
  );
}

function Profile({
  studentId,
  source,
  students,
  guardians,
  kits,
  lookups,
  tab,
  onTab,
  aiReading,
  onSaved,
}: StudentProfileProps & { onSaved: () => void }) {
  const t = useStrings();
  const c = t.profile;
  const { user, branches } = useTenant();
  const modules = useModules();
  const level = modules ? (modules.modules.find((m) => m.key === MODULE)?.level ?? null) : undefined;
  // No modules context means nobody has said; the server refuses a write it will not take.
  const mayWrite = level === undefined || level === 'W' || level === 'A';

  const [record, retry] = useRead('student', () => source.student(studentId));

  const [editing, setEditing] = useState<StudentRecord | null>(null);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) return;
    let live = true;
    students
      .classes()
      .then((list) => {
        if (live) setClasses(list);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [editing, students]);

  const save = useCallback(
    async (draft: StudentDraft, photo: File | null) => {
      if (!editing) return;
      setSaving(true);
      setSaveError(null);
      try {
        const saved = await students.update(editing.id, draft);
        if (photo) {
          try {
            await students.setPhoto(saved.id, photo);
            forgetPhoto(students.photoUrl(saved.id));
          } catch (photoError: unknown) {
            setSaveError(photoError instanceof StudentWriteError && photoError.message ? photoError.message : c.photoFailed);
            return;
          }
        }
        setEditing(null);
        onSaved();
      } catch (error: unknown) {
        setSaveError(error instanceof StudentWriteError && error.message ? error.message : t.students.saveFailed);
      } finally {
        setSaving(false);
      }
    },
    [editing, students, onSaved, c.photoFailed, t.students.saveFailed],
  );

  const back = (
    <GoLink to="/students" className="inline-flex items-center gap-1.5 text-meta font-semibold text-primary no-underline hover:underline">
      <ArrowLeft className="size-3.5" aria-hidden="true" />
      {c.back}
    </GoLink>
  );

  if (record.kind !== 'ready') {
    return (
      <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="student-profile" data-state={record.kind}>
        {back}
        {record.kind === 'loading' ? (
          <HeaderSkeleton label={c.loading} />
        ) : record.kind === 'denied' ? (
          <NoPermissionState module={MODULE} roles={[...user.roles]} onRefused={() => undefined} />
        ) : (
          <Card className="flex flex-wrap items-center gap-3">
            <p role={record.kind === 'failed' ? 'alert' : 'status'} className="m-0 text-body">
              {record.kind === 'offline' ? c.offline : c.failed}
            </p>
            <Button variant="secondary" size="sm" onClick={retry} data-action="retry">
              {c.retry}
            </Button>
          </Card>
        )}
      </div>
    );
  }

  const s = record.value;
  const place = s.className ? `${s.className}${s.sectionName ? `-${s.sectionName}` : ''}` : t.students.notPlaced;

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="student-profile" data-state="ready">
      {back}
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col gap-[var(--cos-space-base)]"
      >
        <Card className="flex flex-col gap-[var(--cos-space-base)]" data-part="profile-header">
          <div className="flex flex-wrap items-start gap-4">
            <StudentPhoto
              name={s.fullName}
              size="lg"
              {...(s.photoUpdatedAt ? { url: source.photoUrl(s.id) } : {})}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h1 className="m-0 cos-type-page-title" data-part="student-name">
                {s.fullName}
              </h1>
              <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted-foreground">
                <span className="font-mono">{c.admissionNo(s.admissionNo)}</span>
                {s.rollNumber ? <span className="font-mono">{c.rollNo(s.rollNumber)}</span> : null}
                <span className="font-semibold text-foreground">{place}</span>
                <span>{s.campusName}</span>
                <Badge tone={s.status === 'enrolled' ? 'paid' : s.status === 'suspended' ? 'highRisk' : 'skipped'} data-part="status">
                  {t.students.statuses[s.status]}
                </Badge>
              </p>
            </div>
            {mayWrite ? (
              <Button variant="secondary" onClick={() => setEditing(s)} data-action="edit-student">
                <Pencil aria-hidden="true" />
                {c.edit}
              </Button>
            ) : null}
          </div>
          <Figures studentId={studentId} source={source} />
        </Card>

        {/* The AI reading of this pupil lands here (S4-AI-11), marked AI, once it exists. */}
        {aiReading ? <div data-slot="ai-reading">{aiReading}</div> : null}

        <Tabs value={tab} onValueChange={(next) => onTab(next as ProfileTab)}>
          <TabsList aria-label={c.tabsLabel}>
            {TABS.map((key) => (
              <TabsTrigger key={key} value={key}>
                {c.tabs[key]}
              </TabsTrigger>
            ))}
          </TabsList>
          {TABS.map((key) => (
            <TabsContent key={key} value={key}>
              <motion.div
                key={key}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.15 }}
                data-tab={key}
              >
                {key === 'overview' ? (
                  <OverviewTab studentId={studentId} source={source} students={students} guardians={guardians} />
                ) : key === 'attendance' ? (
                  <AttendanceTab studentId={studentId} source={source} />
                ) : key === 'fees' ? (
                  <FeesTab studentId={studentId} source={source} />
                ) : key === 'academics' ? (
                  <AcademicsTab studentId={studentId} source={source} />
                ) : key === 'awards' ? (
                  <AwardsTab studentId={studentId} source={source} mayWrite={mayWrite} />
                ) : key === 'transport' ? (
                  <TransportTab studentId={studentId} source={source} />
                ) : key === 'consent' ? (
                  <ConsentTab studentId={studentId} source={source} />
                ) : key === 'kit' ? (
                  <KitTab studentId={studentId} source={source} kits={kits} />
                ) : key === 'timetable' ? (
                  <TimetableTab studentId={studentId} source={source} />
                ) : (
                  <HistoryTab studentId={studentId} source={source} />
                )}
              </motion.div>
            </TabsContent>
          ))}
        </Tabs>
      </motion.div>

      {editing ? (
        <StudentForm
          student={editing}
          classes={classes}
          branches={branches.map((b) => ({ id: b.id, label: b.name }))}
          lookups={lookups}
          onSave={save}
          {...(editing.photoUpdatedAt ? { photoUrl: students.photoUrl(editing.id) } : {})}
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

function HeaderSkeleton({ label }: { label: string }) {
  return (
    <Card className="flex flex-col gap-[var(--cos-space-base)]" aria-busy="true" aria-label={label} data-part="profile-header">
      <div className="flex items-start gap-4">
        <Skeleton className="size-16 shrink-0 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton height={24} width="40%" />
          <Skeleton height={14} width="65%" />
        </div>
      </div>
      <StatRow>
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
      </StatRow>
    </Card>
  );
}

/**
 * Attendance rate, fees outstanding and the latest result.
 *
 * Three reads, each on its own: a reader who may not see the child's fees
 * gets two figures, not an error. A refusal draws nothing; a failure draws
 * the figure as unavailable.
 */
function Figures({ studentId, source }: { studentId: string; source: ProfileSource }) {
  const t = useStrings();
  const c = t.profile.figures;
  const [attendance] = useRead('attendance', () => source.attendance(studentId));
  const [invoices] = useRead('invoices', () => source.invoices(studentId));
  const [results] = useRead('results', () => source.results(studentId));

  const figure = <T,>(
    id: string,
    state: ReadState<T>,
    label: string,
    icon: ReactNode,
    tint: 'blue' | 'amber' | 'purple',
    show: (value: T) => { value: string; note: string },
  ) => {
    if (state.kind === 'denied') return null;
    if (state.kind === 'loading') return <StatCardSkeleton key={id} />;
    const shown = state.kind === 'ready' ? show(state.value) : null;
    return (
      <div key={id} data-figure={id} data-state={state.kind} className="contents">
        <StatCard label={label} value={shown?.value ?? null} note={shown?.note ?? null} icon={icon} tint={tint} />
      </div>
    );
  };

  return (
    <StatRow>
      {figure('attendance', attendance, c.attendance, <CalendarCheck />, 'blue', (a) =>
        a.child.ratePercent === null || a.child.daysMarked === 0
          ? { value: '—', note: c.attendanceNone }
          : { value: `${Math.round(a.child.ratePercent)}%`, note: c.attendanceNote(a.child.daysAttended, a.child.daysMarked) },
      )}
      {figure('fees', invoices, c.fees, <Wallet />, 'amber', (list) => {
        const open = list.filter((i) => i.status !== 'void' && i.owed.paise > 0);
        const owed = open.reduce((sum, i) => sum + i.owed.paise, 0);
        return { value: rupees(owed), note: open.length === 0 ? c.feesClear : c.feesNote(open.length) };
      })}
      {figure('result', results, c.result, <GraduationCap />, 'purple', (list) => {
        const latest = byExam(list)[0];
        if (!latest) return { value: '—', note: c.resultNone };
        const p = examPercent(latest.lines);
        return { value: p === null ? '—' : `${Math.round(p)}%`, note: latest.examName };
      })}
    </StatRow>
  );
}
