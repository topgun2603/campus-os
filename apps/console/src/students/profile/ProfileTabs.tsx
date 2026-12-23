import { Banknote, Printer, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button } from '../../ui/index.js';
import { useLanguage, useStrings } from '../../i18n/context.js';
import type { Strings } from '../../i18n/strings.js';
import { rupees } from '../../money.js';
import { CameFrom } from '../CameFrom.js';
import { ParentAccess } from '../ParentAccess.js';
import type { GuardianSource } from '../guardians.source.js';
import type { StudentSource } from '../students.source.js';
import { ItemsHeld } from '../../inventory/ItemsHeld.js';
import type { KitSource } from '../../inventory/kits.source.js';
import { Line, Part, Row, Rows, useDay } from './Part.js';
import type { ExamResult, PrintDoc, ProfileSource, StudentRecord } from './profile.source.js';
import { PrintDialog } from './PrintDialog.js';
import { BounceDialog, RecordPaymentDialog } from './CounterPaymentDialog.js';
import type { BounceTarget, CounterBill } from './CounterPaymentDialog.js';
import { useModules } from '../../shell/modules-context.js';

export { AwardsTab, awardsByYear } from './Awards.js';

/**
 * The tabs of the student profile (S4-WEB-94).
 *
 * Each tab is a handful of Parts and nothing else: every Part reads one
 * endpoint when it is first drawn, so a tab costs nothing until it is opened,
 * and a part the reader may not see says so in its own card while the rest of
 * the tab works.
 */
export const TABS = [
  'overview',
  'attendance',
  'fees',
  'academics',
  'awards',
  'transport',
  'consent',
  'kit',
  'timetable',
  'history',
] as const;
export type ProfileTab = (typeof TABS)[number];

export function isTab(value: unknown): value is ProfileTab {
  return typeof value === 'string' && (TABS as readonly string[]).includes(value);
}

export interface TabProps {
  studentId: string;
  source: ProfileSource;
}

const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${Math.round(n)}%`);

// ------------------------------------------------------------------ overview

type FieldKey = keyof Strings['profile']['overview']['fields'];

const GROUPS: readonly { title: 'personal' | 'contact' | 'health' | 'ids' | 'background'; fields: readonly FieldKey[] }[] = [
  { title: 'personal', fields: ['dateOfBirth', 'gender', 'campusName', 'enrolledOn'] },
  {
    title: 'contact',
    fields: ['addressLine', 'city', 'state', 'pinCode', 'emergencyContactName', 'emergencyContactPhone'],
  },
  { title: 'health', fields: ['bloodGroup', 'allergies', 'medicalNotes'] },
  { title: 'ids', fields: ['aadhaar', 'apaarId', 'pen', 'rollNumber'] },
  { title: 'background', fields: ['religion', 'socialCategory', 'motherTongue', 'nationality', 'previousSchool'] },
];

const DATES: ReadonlySet<FieldKey> = new Set(['dateOfBirth', 'enrolledOn']);

/**
 * One field as the API gave it.
 *
 * A withheld field is absent from the body and named in withheldFields, and
 * says so - "Hidden for your role" - rather than reading as never recorded,
 * which would send somebody to fill in a field that is already full. Aadhaar
 * is the exception the contract names: it is withheld *and* present, masked,
 * and is shown exactly as given.
 */
export function fieldText(record: StudentRecord, key: FieldKey, t: Strings, day: (iso: string) => string): string {
  const value = (record as unknown as Record<string, string | number | null | undefined>)[key];
  const present = value !== null && value !== undefined && value !== '';
  if (!present && record.withheldFields.includes(key)) return t.profile.hiddenForRole;
  if (!present) return t.profile.notRecorded;
  return DATES.has(key) ? day(String(value)) : String(value);
}

export function OverviewTab({
  studentId,
  source,
  students,
  guardians,
}: TabProps & { students: StudentSource; guardians: GuardianSource }) {
  const t = useStrings();
  const day = useDay();
  const c = t.profile.overview;
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      <CameFrom source={students} studentId={studentId} />
      <Part id="details" title={c.personal} readKey="student" load={() => source.student(studentId)} empty="" rows={8}>
        {(record) => (
          <div className="flex flex-col gap-5">
            {GROUPS.map((group, i) => (
              <section key={group.title} data-group={group.title} className="flex flex-col gap-2">
                {i > 0 ? <h3 className="m-0 text-body font-bold">{c[group.title]}</h3> : null}
                <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                  {group.fields.map((key) => {
                    const text = fieldText(record, key, t, day);
                    const hidden = text === t.profile.hiddenForRole;
                    return (
                      <Line key={key} label={c.fields[key]}>
                        <span
                          data-field={key}
                          {...(hidden ? { 'data-withheld': 'true' } : {})}
                          className={
                            hidden || text === t.profile.notRecorded
                              ? 'italic text-muted-foreground'
                              : key === 'aadhaar' || key === 'apaarId' || key === 'pen'
                                ? 'font-mono'
                                : undefined
                          }
                        >
                          {text}
                        </span>
                      </Line>
                    );
                  })}
                </dl>
              </section>
            ))}
          </div>
        )}
      </Part>
      {/* Who can open this child in the parent app: its own section, its own states. */}
      <ParentAccess source={guardians} studentId={studentId} />
    </div>
  );
}

// ---------------------------------------------------------------- attendance

export function AttendanceTab({ studentId, source }: TabProps) {
  const t = useStrings();
  const day = useDay();
  const c = t.profile.attendance;
  return (
    <Part
      id="attendance"
      title={c.title}
      readKey="attendance"
      load={() => source.attendance(studentId)}
      isEmpty={(a) => a.child.daysMarked === 0}
      empty={c.none}
    >
      {(a) => (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-meta text-muted-foreground">{c.range(day(a.from), day(a.to))}</p>
          <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Line label={c.child}>
              <span className="text-page-title font-bold tabular-nums" data-figure="child-rate">
                {pct(a.child.ratePercent)}
              </span>{' '}
              <span className="text-meta text-muted-foreground">{c.days(a.child.daysAttended, a.child.daysMarked)}</span>
            </Line>
            <Line label={a.wholeClass.className ? `${c.wholeClass} · ${a.wholeClass.className}` : c.wholeClass}>
              {a.wholeClass.withheld ? (
                <span className="text-muted-foreground">{c.classWithheld[a.wholeClass.withheld]}</span>
              ) : (
                <span className="text-page-title font-bold tabular-nums">{pct(a.wholeClass.ratePercent)}</span>
              )}
            </Line>
          </dl>
        </div>
      )}
    </Part>
  );
}

// ---------------------------------------------------------------------- fees

function invoiceTone(status: string) {
  return status === 'paid' ? 'paid' : status === 'void' ? 'skipped' : 'pending';
}

export function FeesTab({ studentId, source }: TabProps) {
  const t = useStrings();
  const day = useDay();
  const c = t.profile.fees;
  const [printing, setPrinting] = useState<PrintDoc | null>(null);
  const [taking, setTaking] = useState<CounterBill | null>(null);
  const [returning, setReturning] = useState<BounceTarget | null>(null);
  // Bumped after money is recorded or taken back, so the bills and receipts read again.
  const [version, setVersion] = useState(0);
  const mayTake = useMayTakeFees();
  return (
    <div className="grid grid-cols-1 gap-[var(--cos-space-base)] xl:grid-cols-2">
      <PrintDialog doc={printing} source={source} onClose={() => setPrinting(null)} />
      <RecordPaymentDialog
        bill={taking}
        source={source}
        onClose={() => setTaking(null)}
        onRecorded={() => setVersion((v) => v + 1)}
        onPrint={(paymentId, receiptNo) => {
          setTaking(null);
          setPrinting({ kind: 'receipt', paymentId, label: receiptNo });
        }}
      />
      <BounceDialog
        target={returning}
        source={source}
        onClose={() => setReturning(null)}
        onBounced={() => setVersion((v) => v + 1)}
      />
      <Part
        id="invoices"
        title={c.invoices}
        readKey={`invoices@${version}`}
        load={() => source.invoices(studentId)}
        isEmpty={(l) => l.length === 0}
        empty={c.noInvoices}
        action={(list) => {
          // The newest year the pupil was billed in; a pupil's year prints as one document.
          const year = list.map((i) => i.academicYear).sort().at(-1);
          return year ? (
            <Button
              size="sm"
              variant="outline"
              data-action="print-all-bills"
              onClick={() => setPrinting({ kind: 'year', studentId, academicYear: year, label: year })}
            >
              <Printer aria-hidden="true" />
              {c.print.printAll}
            </Button>
          ) : null;
        }}
      >
        {(list) => (
          <Rows>
            {list.map((inv) => (
              <Row
                key={inv.id}
                data-invoice={inv.id}
                main={inv.title}
                sub={[inv.number, c.due(day(inv.dueOn)), c.paidOf(inv.paid.display, inv.net.display)].join(' · ')}
                end={
                  <>
                    {inv.owed.paise > 0 && inv.status !== 'void' ? (
                      <span className="text-body font-semibold tabular-nums">{c.owed(inv.owed.display)}</span>
                    ) : null}
                    <Badge tone={invoiceTone(inv.status)}>{c.invoiceStatus[inv.status]}</Badge>
                    {mayTake && inv.owed.paise > 0 && inv.status !== 'void' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        data-action="record-payment"
                        title={c.counter.recordFor(inv.number)}
                        onClick={() => setTaking({ id: inv.id, number: inv.number, owedPaise: inv.owed.paise })}
                      >
                        <Banknote aria-hidden="true" />
                        {c.counter.record}
                      </Button>
                    ) : null}
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={c.print.printBill(inv.number)}
                      title={c.print.printBill(inv.number)}
                      data-action="print-bill"
                      onClick={() => setPrinting({ kind: 'bill', invoiceId: inv.id, label: inv.number })}
                    >
                      <Printer aria-hidden="true" />
                    </Button>
                  </>
                }
              />
            ))}
          </Rows>
        )}
      </Part>
      <Part
        id="receipts"
        title={c.receipts}
        readKey={`receipts@${version}`}
        load={() => source.receipts(studentId)}
        isEmpty={(l) => l.length === 0}
        empty={c.noReceipts}
      >
        {(list) => (
          <Rows>
            {list.map((r) => (
              <Row
                key={r.id}
                main={`${r.amount.display} · ${c.method[r.method] ?? r.method}`}
                sub={[r.receiptNo, r.invoiceNumber, r.invoiceTitle, day(r.paidAt)].filter(Boolean).join(' · ')}
                end={
                  <>
                    <Badge tone={r.status === 'refunded' ? 'skipped' : 'paid'}>{c.receiptStatus[r.status]}</Badge>
                    {mayTake && r.method === 'cheque' && r.status === 'succeeded' && r.receiptNo ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={c.counter.bounceFor(r.receiptNo)}
                        title={c.counter.bounce}
                        data-action="bounce-cheque"
                        onClick={() =>
                          setReturning({ paymentId: r.id, receiptNo: r.receiptNo ?? '', paidOn: indiaDay(r.paidAt) })
                        }
                      >
                        <Undo2 aria-hidden="true" />
                      </Button>
                    ) : null}
                    {r.receiptNo ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={c.print.printReceipt(r.receiptNo)}
                        title={c.print.printReceipt(r.receiptNo)}
                        data-action="print-receipt"
                        onClick={() => setPrinting({ kind: 'receipt', paymentId: r.id, label: r.receiptNo ?? '' })}
                      >
                        <Printer aria-hidden="true" />
                      </Button>
                    ) : null}
                  </>
                }
              />
            ))}
          </Rows>
        )}
      </Part>
      <Part
        id="payments-in-progress"
        title={c.inProgress}
        readKey="payments-in-progress"
        load={() => source.paymentsInProgress(studentId)}
        isEmpty={(l) => l.length === 0}
        empty={c.noInProgress}
      >
        {(list) => (
          <Rows>
            {list.map((p) => (
              <Row
                key={p.id}
                main={`${p.amount.display} · ${c.method[p.method] ?? p.method}`}
                sub={`${p.invoiceNumber} · ${p.invoiceTitle}`}
                end={<Badge tone="pending">{c.holdsUntil(day(p.holdsUntil))}</Badge>}
              />
            ))}
          </Rows>
        )}
      </Part>
      <Part
        id="mandates"
        title={c.mandates}
        readKey="mandates"
        load={() => source.mandates(studentId)}
        isEmpty={(l) => l.length === 0}
        empty={c.noMandates}
      >
        {(list) => (
          <Rows>
            {list.map((m) => (
              <Row
                key={m.id}
                main={c.upTo(rupees(m.maxAmountPaise), c.frequency[m.frequency] ?? m.frequency)}
                sub={[m.payerLabel, day(m.startsOn)].filter(Boolean).join(' · ')}
                end={<Badge tone={m.status === 'active' ? 'paid' : m.status === 'pending' ? 'pending' : 'skipped'}>{c.mandateStatus[m.status]}</Badge>}
              />
            ))}
          </Rows>
        )}
      </Part>
    </div>
  );
}

/**
 * Whether the person may take fees at the counter: W or A on invoicing_payments,
 * the cell the API checks. Without a modules context everything shows, as the
 * other screens do; the API refuses what the person may not do.
 */
function useMayTakeFees(): boolean {
  const modules = useModules();
  if (!modules) return true;
  const level = modules.modules.find((m) => m.key === 'invoicing_payments')?.level ?? null;
  return level === 'W' || level === 'A';
}

/** The day in India an instant fell on, 'YYYY-MM-DD'. */
function indiaDay(at: string | null | undefined): string {
  const when = at ? new Date(at) : new Date();
  return new Date(when.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

// ----------------------------------------------------------------- academics

/** The results grouped by exam, the most recently published exam first. */
export function byExam(results: readonly ExamResult[]): { examId: string; examName: string; publishedAt: string; lines: ExamResult[] }[] {
  const groups = new Map<string, { examId: string; examName: string; publishedAt: string; lines: ExamResult[] }>();
  for (const r of results) {
    const g = groups.get(r.examId) ?? { examId: r.examId, examName: r.examName, publishedAt: r.publishedAt, lines: [] };
    if (r.publishedAt > g.publishedAt) g.publishedAt = r.publishedAt;
    g.lines.push(r);
    groups.set(r.examId, g);
  }
  return [...groups.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/** The mean percentage of an exam's subjects the child sat, or null if they sat none. */
export function examPercent(lines: readonly ExamResult[]): number | null {
  const sat = lines.filter((l) => !l.absent && l.percentage !== null && l.percentage !== undefined);
  if (sat.length === 0) return null;
  return sat.reduce((sum, l) => sum + (l.percentage ?? 0), 0) / sat.length;
}

export function AcademicsTab({ studentId, source }: TabProps) {
  const t = useStrings();
  const day = useDay();
  const c = t.profile.academics;
  return (
    <div className="grid grid-cols-1 gap-[var(--cos-space-base)] xl:grid-cols-2">
      <Part
        id="results"
        title={c.results}
        readKey="results"
        load={() => source.results(studentId)}
        isEmpty={(l) => l.length === 0}
        empty={c.noResults}
        rows={5}
      >
        {(list) => (
          <div className="flex flex-col gap-4">
            {byExam(list).map((exam) => (
              <section key={exam.examId} data-exam={exam.examId} className="flex flex-col gap-1">
                <h3 className="m-0 flex items-baseline justify-between gap-2 text-body font-bold">
                  <span>{exam.examName}</span>
                  <span className="tabular-nums">{pct(examPercent(exam.lines))}</span>
                </h3>
                <Rows>
                  {exam.lines.map((l) => (
                    <Row
                      key={l.subjectId}
                      main={l.subjectName}
                      sub={l.remark ?? undefined}
                      end={
                        l.absent ? (
                          <Badge tone="skipped">{c.absent}</Badge>
                        ) : (
                          <>
                            <span className="tabular-nums">{l.marks === null ? '—' : c.marks(l.marks, l.totalMarks)}</span>
                            {l.grade ? <Badge tone={l.passed === false ? 'highRisk' : 'read'}>{l.grade}</Badge> : null}
                          </>
                        )
                      }
                    />
                  ))}
                </Rows>
              </section>
            ))}
          </div>
        )}
      </Part>
      <Part
        id="exam-comparison"
        title={c.comparison}
        readKey="exam-comparison"
        load={() => source.examComparison(studentId)}
        isEmpty={(x) => x.subjects.length === 0}
        empty={c.noComparison}
      >
        {(x) => (
          <Rows>
            {x.subjects.map((s) => (
              <Row
                key={`${s.examId}-${s.subjectId}`}
                main={`${s.subjectName} · ${s.examName}`}
                sub={s.withheld ? c.compareWithheld : c.classAverage(pct(s.classAveragePercent))}
                end={
                  s.absent ? <Badge tone="skipped">{c.absent}</Badge> : <span className="font-semibold tabular-nums">{pct(s.percentage)}</span>
                }
              />
            ))}
          </Rows>
        )}
      </Part>
      <Part
        id="homework"
        title={c.homework}
        readKey="homework"
        load={() => source.homework(studentId)}
        isEmpty={(l) => l.length === 0}
        empty={c.noHomework}
      >
        {(list) => (
          <Rows>
            {list.map(({ homework: hw, submission: s }) => (
              <Row
                key={hw.id}
                main={hw.title}
                sub={[hw.subjectName, c.dueOn(day(hw.dueAt)), s.marks !== null && s.marks !== undefined && hw.maxMarks ? c.marks(s.marks, hw.maxMarks) : null]
                  .filter(Boolean)
                  .join(' · ')}
                end={
                  <>
                    {s.late ? <Badge tone="pending">{c.late}</Badge> : null}
                    <Badge tone={s.state === 'marked' ? 'paid' : s.state === 'missing' ? 'highRisk' : s.state === 'not_started' ? 'skipped' : 'read'}>
                      {c.homeworkState[s.state]}
                    </Badge>
                  </>
                }
              />
            ))}
          </Rows>
        )}
      </Part>
      <div className="flex flex-col gap-[var(--cos-space-base)]">
        <Part id="streak" title={c.streak} readKey="streak" load={() => source.streak(studentId)} empty="" rows={2}>
          {(s) => (
            <dl className="m-0 grid grid-cols-2 gap-3">
              <Line label={c.bestStreak(s.best)}>
                <span className="text-page-title font-bold tabular-nums">{c.streakDays(s.current)}</span>
              </Line>
              <Line label={t.profile.tabs.academics}>{s.learnedToday ? c.learnedToday : c.notToday}</Line>
            </dl>
          )}
        </Part>
        <Part
          id="practice"
          title={c.practice}
          readKey="practice"
          load={() => source.practice(studentId)}
          isEmpty={(p) => p.attempts === 0}
          empty={c.noPractice}
        >
          {(p) => (
            <div className="flex flex-col gap-2">
              <p className="m-0 text-body">{c.attempts(p.attempts, p.setsAttempted)}</p>
              <p className="m-0 text-meta text-muted-foreground">{c.rightWeek(p.rightThisWeek, p.rightLastWeek)}</p>
              <Rows>
                {p.sets.map((s) => (
                  <Row key={s.setId} main={s.title} sub={s.subjectName} end={<span className="tabular-nums">{c.best(s.best.correct, s.best.total)}</span>} />
                ))}
              </Rows>
            </div>
          )}
        </Part>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- transport

export function TransportTab({ studentId, source }: TabProps) {
  const t = useStrings();
  const day = useDay();
  const c = t.profile.transport;
  return (
    <div className="grid grid-cols-1 gap-[var(--cos-space-base)] xl:grid-cols-2">
      <Part
        id="transport"
        title={c.route}
        readKey="transport"
        load={() => source.transport(studentId)}
        isEmpty={(p) => !p.assignment}
        empty={c.notOnRoute}
        rows={2}
      >
        {(p) =>
          p.assignment ? (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-body font-semibold">{c.routeStop(p.assignment.routeCode, p.assignment.stopName)}</p>
            <p className="m-0 text-meta text-muted-foreground">
              {[
                c.since(day(p.assignment.startsOn)),
                p.stop?.pickupAt ? c.pickup(p.stop.pickupAt) : null,
                p.stop?.dropAt ? c.drop(p.stop.dropAt) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {p.notRidingToday ? (
              <span>
                <Badge tone="pending">{c.notRidingToday}</Badge>
              </span>
            ) : null}
          </div>
          ) : null
        }
      </Part>
      <Part
        id="riding"
        title={c.riding}
        readKey="riding"
        load={() => source.riding(studentId)}
        isEmpty={(r) => r.notRiding.length === 0 && r.stopChanges.length === 0}
        empty={c.noRequests}
      >
        {(r) => (
          <Rows>
            {r.notRiding.map((n) => (
              <Row key={n.id} main={c.offBus(day(n.from), day(n.to))} sub={n.reason ?? undefined} />
            ))}
            {r.stopChanges.map((s) => (
              <Row
                key={s.id}
                main={c.stopChange(s.toRouteCode, s.toStopName, day(s.effectiveFrom))}
                sub={s.reason ?? undefined}
                end={<Badge tone="read">{String(s.status)}</Badge>}
              />
            ))}
          </Rows>
        )}
      </Part>
    </div>
  );
}

// ------------------------------------------------------- consent and papers

export function ConsentTab({ studentId, source }: TabProps) {
  const t = useStrings();
  const day = useDay();
  const c = t.profile.consent;
  return (
    <div className="grid grid-cols-1 gap-[var(--cos-space-base)] xl:grid-cols-2">
      <Part id="consent" title={c.title} readKey="consent" load={() => source.consent(studentId)} empty="" rows={4}>
        {(p) => (
          <Rows>
            {p.purposes.map((s) => (
              <Row
                key={s.purpose}
                main={t.consent.purposes[s.purpose] ?? s.purpose}
                sub={s.latest ? `${s.latest.givenByName} · ${day(s.latest.decidedAt)}` : undefined}
                end={<Badge tone={s.state === 'granted' ? 'paid' : s.state === 'withdrawn' ? 'highRisk' : 'skipped'}>{c.state[s.state]}</Badge>}
              />
            ))}
          </Rows>
        )}
      </Part>
      <Part
        id="certificates"
        title={c.certificates}
        readKey="certificates"
        load={() => source.certificates(studentId)}
        isEmpty={(l) => l.length === 0}
        empty={c.noCertificates}
      >
        {(list) => (
          <Rows>
            {list.map((cert) => (
              <Row
                key={cert.id}
                main={cert.typeName}
                sub={`${cert.number} · ${c.issued(day(cert.issuedOn))}`}
                end={cert.cancelled ? <Badge tone="skipped">{c.cancelled}</Badge> : null}
              />
            ))}
          </Rows>
        )}
      </Part>
    </div>
  );
}

// ------------------------------------------------------------ kit and library

export function KitTab({ studentId, source, kits }: TabProps & { kits: KitSource }) {
  const t = useStrings();
  const day = useDay();
  const c = t.profile.library;
  return (
    <div className="grid grid-cols-1 gap-[var(--cos-space-base)] xl:grid-cols-2">
      {/* What this child has received from kits (S4-WEB-81); its own states, a 403 included. */}
      <ItemsHeld source={kits} studentId={studentId} />
      <Part id="loans" title={c.title} readKey="loans" load={() => source.loans(studentId)} isEmpty={(l) => l.length === 0} empty={c.none}>
        {(list) => (
          <Rows>
            {list.map((l) => (
              <Row
                key={l.id}
                main={l.title}
                sub={[l.accessionNo, l.returnedOn ? c.returned(day(l.returnedOn)) : c.out(day(l.issuedOn), day(l.dueOn)), l.finePaise > 0 ? c.fine(rupees(l.finePaise)) : null]
                  .filter(Boolean)
                  .join(' · ')}
                end={l.daysOverdue > 0 && !l.returnedOn ? <Badge tone="highRisk">{c.overdue(l.daysOverdue)}</Badge> : null}
              />
            ))}
          </Rows>
        )}
      </Part>
    </div>
  );
}

// ----------------------------------------------------------------- timetable

/** Monday to Sunday of the week holding `today`, as ISO days. */
export function weekOf(today: Date): { from: string; to: string } {
  const d = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  const back = (d.getUTCDay() + 6) % 7;
  const from = new Date(d.getTime() - back * 86_400_000);
  const to = new Date(from.getTime() + 6 * 86_400_000);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

export function TimetableTab({ studentId, source }: TabProps) {
  const t = useStrings();
  const day = useDay();
  const c = t.profile.timetable;
  const { from, to } = weekOf(new Date());
  return (
    <Part
      id="timetable"
      title={c.title}
      readKey={`timetable:${from}`}
      load={() => source.timetable(studentId, from, to)}
      isEmpty={(tt) => tt.days.every((d) => d.lessons.length === 0)}
      empty={c.none}
      rows={5}
    >
      {(tt) => (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {tt.days.map((d) => {
            const closed = tt.holidays.find((h) => h.schoolClosed && h.startsOn <= d.date && d.date <= h.endsOn);
            return (
              <section key={d.date} data-day={d.date} className="flex flex-col gap-1 rounded-inner border border-border p-3">
                <h3 className="m-0 text-body font-bold">{day(d.date)}</h3>
                {closed ? (
                  <p className="m-0 text-meta text-muted-foreground">
                    {c.holiday} · {closed.title}
                  </p>
                ) : d.lessons.length === 0 ? (
                  <p className="m-0 text-meta text-muted-foreground">{c.noLessons}</p>
                ) : (
                  <Rows>
                    {d.lessons.map((l) => (
                      <Row
                        key={`${l.periodId}-${l.sectionId}`}
                        main={l.subjectName ?? l.periodName}
                        sub={[`${l.startsAt}–${l.endsAt}`, l.teacherName, l.room].filter(Boolean).join(' · ')}
                      />
                    ))}
                  </Rows>
                )}
              </section>
            );
          })}
        </div>
      )}
    </Part>
  );
}

// ------------------------------------------------------------------- history

export function HistoryTab({ studentId, source }: TabProps) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const c = t.profile.history;
  const when = (iso: string) =>
    new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <Part id="history" title={c.title} readKey="history" load={() => source.history(studentId)} isEmpty={(l) => l.length === 0} empty={c.none} rows={5}>
      {(list) => (
        <Rows>
          {list.map((e) => (
            <Row
              key={e.id}
              main={e.summary ?? e.action}
              sub={`${when(e.occurredAt)} · ${c.by(e.actorLabel ?? c.system)}`}
              end={<code className="text-meta text-muted-foreground">{e.action}</code>}
            />
          ))}
        </Rows>
      )}
    </Part>
  );
}
