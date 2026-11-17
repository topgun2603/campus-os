import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Checkbox, DatePicker, Input, Select, Skeleton } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { Download, FileSpreadsheet, ListChecks, Upload } from 'lucide-react';
import type { Sheet } from '../students/csv.js';
import { dayCell, guess, readSpreadsheet } from './sheets.js';
import { intlTag } from '../i18n/strings.js';

/**
 * The import centre (owner, 2026-11-02, S4-PLT-29): a school's students and
 * staff from its own spreadsheet, CSV or Excel, previewed line by line before
 * anything is kept, and its parents put on the app. Each run says why, and
 * the school sees the platform's visit.
 */
export type ImportResult = components['schemas']['PlatformImportResult'];
export type ParentsResult = components['schemas']['PlatformParentsResult'];
export type ImportLogEntry = components['schemas']['ImportLogEntry'];
type ImportBody = components['schemas']['ImportBody'];
export type SchoolPlaces = components['schemas']['SchoolPlaces'];

export class ImportError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `import ${status}`);
  }
}

export interface ImportSource {
  schools(): Promise<{ id: string; name: string }[]>;
  run(schoolId: string, body: ImportBody): Promise<ImportResult>;
  parents(schoolId: string, reason: string, sendWelcome: boolean): Promise<ParentsResult>;
  history(from: string, to: string): Promise<ImportLogEntry[]>;
  /** The school's own campus and class names, for its template (S4-PLT-34). */
  places?(schoolId: string): Promise<SchoolPlaces>;
}

const said = (error: unknown): string | undefined => {
  const m = (error as { message?: unknown } | undefined)?.message;
  return typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined;
};

async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new ImportError(0);
  }
  if (!result.response.ok || !result.data) throw new ImportError(result.response.status, said(result.error));
  return result.data;
}

export function apiImportSource(client: ApiClient): ImportSource {
  return {
    schools: async () => (await call(() => client.GET('/v1/platform/tenants'))).items.map((s) => ({ id: s.id, name: s.name })),
    run: (schoolId, body) => call(() => client.POST('/v1/platform/schools/{schoolId}/imports', { params: { path: { schoolId } }, body })),
    parents: (schoolId, reason, sendWelcome) =>
      call(() => client.POST('/v1/platform/schools/{schoolId}/parents-access', { params: { path: { schoolId } }, body: { reason, sendWelcome } })),
    places: (schoolId) => call(() => client.GET('/v1/platform/schools/{schoolId}/places', { params: { path: { schoolId } } })),
    history: (from, to) =>
      call(() => client.GET('/v1/platform/imports', { params: { query: { ...(from ? { from } : {}), ...(to ? { to } : {}) } } })),
  };
}

type Kind = 'students' | 'staff' | 'parents';

export const STUDENT_FIELDS = {
  admissionNo: ['admissionno', 'admissionnumber', 'admno', 'admn', 'enrolmentno', 'rollno'],
  fullName: ['fullname', 'studentname', 'nameofstudent', 'name', 'student'],
  dateOfBirth: ['dateofbirth', 'dob', 'birthdate'],
  gender: ['gender', 'sex'],
  campus: ['campus', 'branch', 'centre', 'center'],
  className: ['class', 'classname', 'grade', 'standard', 'std'],
  section: ['section', 'sec', 'division', 'div'],
} as const;
export const STAFF_FIELDS = {
  employeeNo: ['employeeno', 'empno', 'employeeid', 'staffid', 'staffno', 'empid'],
  fullName: ['fullname', 'staffname', 'employeename', 'name'],
  joinedOn: ['joinedon', 'dateofjoining', 'doj', 'joiningdate', 'joined'],
  campus: ['campus', 'branch', 'centre', 'center'],
  category: ['category', 'stafftype', 'type'],
  designation: ['designation', 'position', 'title', 'role'],
  department: ['department', 'dept', 'subject'],
  phone: ['phone', 'mobile', 'mobileno', 'phoneno', 'contact'],
  email: ['email', 'emailid', 'mail'],
} as const;
type StudentField = keyof typeof STUDENT_FIELDS;
type StaffField = keyof typeof STAFF_FIELDS;
const REQUIRED: Record<'students' | 'staff', readonly string[]> = { students: ['admissionNo', 'fullName'], staff: ['employeeNo', 'fullName'] };
const DATES = new Set(['dateOfBirth', 'joinedOn']);

/** The rows the API takes, from a sheet and a column for each field. Blank rows are dropped. */
export function rowsFrom(sheet: Sheet, columns: readonly (string | null)[]): Record<string, string | number>[] {
  return sheet.rows
    .map((row) => {
      const out: Record<string, string | number> = { line: row.line };
      columns.forEach((field, i) => {
        const raw = (row.cells[i] ?? '').trim();
        if (field && raw) out[field] = DATES.has(field) ? dayCell(raw) : raw;
      });
      return out;
    })
    .filter((r) => Object.keys(r).length > 1);
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

/**
 * A template to fill in. Built from the chosen school's own names when they
 * are known (S4-PLT-34): a template naming "Main Campus" for a school whose
 * campus is "Saibaba Colony Campus" is refused on its own sample row, which
 * reads as the import being broken. With no school yet, the campus and class
 * are left for the operator to fill.
 */
export function templateFor(kind: 'students' | 'staff', places?: SchoolPlaces | null): string {
  const campus = places?.campuses[0];
  const klass = places?.campuses.flatMap((c) => c.classes.map((k) => ({ campus: c, klass: k })))[0];
  if (kind === 'students') {
    const where = klass
      ? [klass.campus.name, klass.klass.name, klass.klass.sections[0] ?? '']
      : [campus?.name ?? '', '', ''];
    return ['Admission No,Student Name,Date of Birth,Gender,Campus,Class,Section', ['ADM-0001', 'Asha Menon', '2014-06-12', 'female', ...where].map(csvCell).join(',')].join('\n') + '\n';
  }
  return (
    ['Employee No,Name,Date of Joining,Campus,Category,Designation,Department,Phone,Email', ['EMP-0001', 'Meera Iyer', '01/06/2020', campus?.name ?? '', 'teaching', 'Senior Teacher', 'Science', '+919876543210', 'meera@school.example'].map(csvCell).join(',')].join('\n') + '\n'
  );
}

export function downloadTemplate(kind: 'students' | 'staff', places?: SchoolPlaces | null): void {
  const blob = new Blob([templateFor(kind, places)], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${kind}-template.csv`;
  link.click();
}

const card = 'flex flex-col gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]';

export function ImportCentreScreen({ source, initialSchoolId }: { source: ImportSource; initialSchoolId?: string }) {
  const t = useStrings();
  const m = t.importCentre;
  const { user } = useTenant();
  const [schools, setSchools] = useState<{ id: string; name: string }[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [schoolId, setSchoolId] = useState(initialSchoolId ?? '');
  const [reason, setReason] = useState('');
  const [kind, setKind] = useState<Kind>('students');
  const [historyKey, setHistoryKey] = useState(0);

  const load = useCallback(() => {
    setFailure(null);
    source.schools().then(setSchools, (e: unknown) => setFailure((e as ImportError).status ?? 0));
  }, [source]);
  useEffect(() => load(), [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: m.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? m.offline : m.failed, wrote: 'nothing', traceId: `imports-${failure}`, onRetry: load }
        : schools === null
          ? { kind: 'loading' }
          : schools.length === 0
            ? { kind: 'empty', what: m.noSchools, action: m.checkAgain, onAction: load }
            : { kind: 'ready' };
  const school = schools?.find((s) => s.id === schoolId);
  const reasonOk = reason.trim().length >= 8;
  const [places, setPlaces] = useState<SchoolPlaces | null>(null);
  useEffect(() => {
    setPlaces(null);
    if (!schoolId || !source.places) return;
    let live = true;
    source.places(schoolId).then(
      (p) => live && setPlaces(p),
      () => live && setPlaces(null),
    );
    return () => {
      live = false;
    };
  }, [schoolId, source]);

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="import-centre">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{m.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{m.lead}</p>
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="import-centre">
            <Skeleton style={{ width: '100%', height: 140, borderRadius: 20 }} />
            <Skeleton style={{ width: '100%', height: 220, borderRadius: 20 }} />
          </div>
        }
      >
        {schools ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <Guide places={places} />

            <section className={card} data-part="who">
              <h2 className="m-0 text-[18px] font-bold">{m.step1}</h2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(240px,1fr)_2fr]">
                <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
                  <span>
                    {m.school} <span className="text-destructive">*</span>
                  </span>
                  <Select label={m.school} placeholder={m.pickSchool} value={schoolId} onChange={setSchoolId} options={schools.map((s) => ({ value: s.id, label: s.name }))} />
                </label>
                <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
                  <span>
                    {m.reasonLabel} <span className="text-destructive">*</span>
                  </span>
                  <Input placeholder={m.reasonPlaceholder} value={reason} maxLength={300} data-field="reason" onChange={(e) => setReason(e.currentTarget.value)} />
                </label>
              </div>
              <p className={cn('m-0 text-meta', reason && !reasonOk ? 'text-[#B45309]' : 'text-muted-foreground')} data-part="reason-hint">
                {reason && !reasonOk ? m.reasonShort : m.visitNote}
              </p>
              {school && places ? <PlacesSummary places={places} /> : null}
            </section>

            <section className={card} data-part="what">
              <span className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="m-0 text-[18px] font-bold">{m.step2}</h2>
                <span className="flex rounded-full border border-border bg-card p-1" role="group" data-part="kinds">
                  {(['students', 'staff', 'parents'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={kind === k}
                      data-kind={k}
                      className={cn('rounded-full px-4 py-1.5 text-meta font-semibold', kind === k ? 'bg-[#0A66FF] text-white' : 'text-muted-foreground hover:text-foreground')}
                      onClick={() => setKind(k)}
                    >
                      {m.kinds[k]}
                    </button>
                  ))}
                </span>
              </span>
              {!school || !reasonOk ? (
                <p className="m-0 rounded-2xl bg-muted/50 p-4 text-body text-muted-foreground" data-part="needs-who">
                  {m.needsWho}
                </p>
              ) : kind === 'parents' ? (
                <ParentsPanel key={schoolId} source={source} schoolId={schoolId} schoolName={school.name} reason={reason.trim()} onDone={() => setHistoryKey((k) => k + 1)} />
              ) : (
                <FilePanel key={`${schoolId}-${kind}`} source={source} kind={kind} schoolId={schoolId} schoolName={school.name} reason={reason.trim()} places={places} onDone={() => setHistoryKey((k) => k + 1)} />
              )}
            </section>

            <HistoryPanel key={historyKey} source={source} />
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function FilePanel({
  source,
  kind,
  schoolId,
  schoolName,
  reason,
  places,
  onDone,
}: {
  source: ImportSource;
  kind: 'students' | 'staff';
  schoolId: string;
  schoolName: string;
  reason: string;
  places: SchoolPlaces | null;
  onDone: () => void;
}) {
  const m = useStrings().importCentre;
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [fileName, setFileName] = useState('');
  const [columns, setColumns] = useState<(string | null)[]>([]);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const fields = kind === 'students' ? (Object.keys(STUDENT_FIELDS) as StudentField[]) : (Object.keys(STAFF_FIELDS) as StaffField[]);

  const take = async (file: File) => {
    setRefused(null);
    setPreview(null);
    setDone(null);
    try {
      const read = await readSpreadsheet(file);
      if (read.headers.length === 0 || read.rows.length === 0) {
        setRefused(m.emptyFile);
        return;
      }
      setSheet(read);
      setFileName(file.name);
      setColumns(kind === 'students' ? guess(read.headers, STUDENT_FIELDS) : guess(read.headers, STAFF_FIELDS));
    } catch {
      setRefused(m.unreadable);
    }
  };

  const rows = useMemo(() => (sheet ? rowsFrom(sheet, columns) : []), [sheet, columns]);
  const missing = REQUIRED[kind].filter((f) => !columns.includes(f));

  const send = async (dryRun: boolean) => {
    if (missing.length) {
      setRefused(m.missingColumns(missing.map((f) => m.fields[f as keyof typeof m.fields]).join(', ')));
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const body = { kind, reason, dryRun, fileName, ...(kind === 'students' ? { students: rows } : { staff: rows }) } as ImportBody;
      const result = await source.run(schoolId, body);
      if (dryRun) setPreview(result);
      else if (result.committed) {
        setDone(result);
        setPreview(null);
        onDone();
      } else setPreview(result);
    } catch (error) {
      const e = error as ImportError;
      setRefused(e.status === 0 ? m.offline : e.status === 403 ? m.mayNotImport : e.said ?? m.failedRun);
    } finally {
      setBusy(false);
    }
  };

  const download = () => downloadTemplate(kind, places);

  const clean = preview && preview.problems.length === 0;

  return (
    <div className="flex flex-col gap-4" data-part="file-panel">
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#0A66FF] px-4 py-2 text-meta font-semibold text-white hover:bg-[#0852CC]">
          {sheet ? m.chooseAnother : m.chooseFile}
          <input
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            data-field="file"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void take(file);
            }}
          />
        </label>
        <Button size="sm" variant="secondary" data-part="template" onClick={download}>
          <Download aria-hidden="true" className="size-4" />
          {m.templateFor(schoolName)}
        </Button>
        <span className="text-meta text-muted-foreground">{m.formats}</span>
      </div>

      {sheet ? (
        <div className="flex flex-col gap-3">
          <span className="text-body font-semibold text-foreground" data-part="file-summary">
            {m.fileSummary(fileName, sheet.rows.length)}
          </span>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3" data-part="mapping">
            {sheet.headers.map((h, i) => (
              <span key={`${h}-${i}`} className="flex items-center gap-2 rounded-2xl bg-muted/50 px-3 py-2 text-meta" data-column={i}>
                <span className="min-w-0 flex-1 truncate font-semibold text-foreground" title={h}>
                  {h || m.unnamed}
                </span>
                <span aria-hidden="true">→</span>
                <Select
                  className="w-44"
                  label={m.mapTo(h)}
                  placeholder={m.ignore}
                  clearable
                  value={columns[i] ?? ''}
                  onChange={(v) => {
                    setColumns((c) => c.map((x, j) => (j === i ? v || null : x === v && v ? null : x)));
                    setPreview(null);
                  }}
                  options={fields.map((f) => ({ value: f, label: m.fields[f as keyof typeof m.fields] }))}
                />
              </span>
            ))}
          </div>
          {missing.length ? (
            <p className="m-0 text-meta text-[#9F1239]" data-part="missing">
              {m.missingColumns(missing.map((f) => m.fields[f as keyof typeof m.fields]).join(', '))}
            </p>
          ) : null}
          <span className="flex flex-wrap gap-2">
            <Button variant="secondary" data-part="preview" disabled={busy} onClick={() => void send(true)}>
              {busy && !clean ? m.checking : m.preview}
            </Button>
            <Button data-part="import" disabled={busy || !clean} onClick={() => void send(false)}>
              {busy && clean ? m.importing : m.importN(rows.length, m.kinds[kind].toLowerCase(), schoolName)}
            </Button>
          </span>
        </div>
      ) : null}

      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}

      {preview ? (
        preview.problems.length === 0 ? (
          <p className="m-0 rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-body text-[#15803D]" data-part="preview-clean">
            {m.cleanPreview(rows.length)}
          </p>
        ) : (
          <div className="flex flex-col gap-2 rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] p-4" data-part="problems">
            <strong className="text-body text-[#9F1239]">{m.problems(preview.problems.length)}</strong>
            <ul className="m-0 flex max-h-72 list-none flex-col gap-1 overflow-auto p-0">
              {preview.problems.map((p, i) => (
                <li key={`${p.line}-${i}`} className="grid grid-cols-[72px_120px_1fr] gap-2 text-meta text-[#881337]" data-problem-line={p.line}>
                  <span className="font-semibold">{m.line(p.line)}</span>
                  <span className="truncate font-mono">{p.key}</span>
                  <span>{p.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : null}

      {done ? (
        <p className="m-0 rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-body font-semibold text-[#15803D]" role="status" data-part="imported">
          {m.imported(done.created, m.kinds[kind].toLowerCase(), schoolName)}
        </p>
      ) : null}
    </div>
  );
}

function ParentsPanel({ source, schoolId, schoolName, reason, onDone }: { source: ImportSource; schoolId: string; schoolName: string; reason: string; onDone: () => void }) {
  const m = useStrings().importCentre;
  const [welcome, setWelcome] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ParentsResult | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3" data-part="parents-panel">
      <p className="m-0 text-body text-muted-foreground">{m.parentsLead(schoolName)}</p>
      <label className="flex items-center gap-2 text-body">
        <Checkbox checked={welcome} onCheckedChange={(v) => setWelcome(v === true)} data-field="welcome" />
        {m.sendWelcome}
      </label>
      <span>
        <Button
          data-part="give-access"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setRefused(null);
            try {
              setResult(await source.parents(schoolId, reason, welcome));
              onDone();
            } catch (error) {
              const e = error as ImportError;
              setRefused(e.status === 0 ? m.offline : e.status === 403 ? m.mayNotImport : e.said ?? m.failedRun);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? m.importing : m.giveAccess}
        </Button>
      </span>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      {result ? (
        <p className="m-0 rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-body text-[#15803D]" role="status" data-part="parents-result">
          {m.parentsResult(result.students, result.created, result.linked, result.existing, result.skippedNoPhone)}
        </p>
      ) : null}
    </div>
  );
}

function HistoryPanel({ source }: { source: ImportSource }) {
  const m = useStrings().importCentre;
  const locale = useLanguage()?.locale ?? 'en';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [items, setItems] = useState<ImportLogEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const token = useRef(0);
  useEffect(() => {
    const mine = ++token.current;
    setFailed(false);
    setItems(null);
    source.history(from, to).then(
      (d) => {
        if (mine === token.current) setItems(d);
      },
      () => {
        if (mine === token.current) setFailed(true);
      },
    );
  }, [source, from, to]);
  return (
    <section className={card} data-part="history">
      <span className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-[18px] font-bold">{m.historyTitle}</h2>
        <span className="flex items-center gap-2" data-part="history-range">
          <DatePicker className="w-44" label={m.from} placeholder={m.from} locale={locale} value={from} onChange={(d) => { setFrom(d); if (to && d > to) setTo(''); }} />
          <DatePicker className="w-44" label={m.to} placeholder={m.to} locale={locale} value={to} {...(from ? { min: from } : {})} onChange={setTo} />
        </span>
      </span>
      {failed ? (
        <p className="m-0 text-body text-destructive">{m.historyFailed}</p>
      ) : items === null ? (
        <Skeleton style={{ width: '100%', height: 60 }} />
      ) : items.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="history-empty">
          {m.historyEmpty}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl bg-muted/50 px-4 py-3 text-meta" data-import={i.id}>
              <span className="min-w-40 font-semibold text-foreground">{i.schoolName}</span>
              <span className="rounded-full bg-[#DBEAFE] px-2 py-0.5 font-semibold text-[#1D4ED8]">{m.kinds[i.kind as Kind] ?? i.kind}</span>
              <span className="tabular-nums text-foreground">{m.createdOf(i.created, i.rowsIn)}</span>
              {i.fileName ? <span className="font-mono text-muted-foreground">{i.fileName}</span> : null}
              <span className="flex-1 text-muted-foreground">{i.reason}</span>
              <span className="text-muted-foreground">
                {i.by}, {new Date(i.at).toLocaleString(intlTag(locale), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * What to have ready, before anything is chosen (owner, 2026-11-02: "show the
 * sample download first, the user is confused; give a mandatory hint"). The
 * steps, both templates, and which columns a file must have.
 */
function Guide({ places }: { places: SchoolPlaces | null }) {
  const m = useStrings().importCentre;
  const columns = (kind: 'students' | 'staff') =>
    (kind === 'students' ? (Object.keys(STUDENT_FIELDS) as string[]) : (Object.keys(STAFF_FIELDS) as string[])).map((f) => ({
      key: f,
      label: m.fields[f as keyof typeof m.fields],
      required: REQUIRED[kind].includes(f),
    }));
  return (
    <section className="flex flex-col gap-4 rounded-[20px] border border-[#BFDBFE] bg-[#EFF6FF] p-5" data-part="guide">
      <span className="flex items-center gap-2">
        <ListChecks aria-hidden="true" className="size-5 text-[#1D4ED8]" />
        <h2 className="m-0 text-[18px] font-bold text-[#1E3A8A]">{m.guideTitle}</h2>
      </span>
      <ol className="m-0 grid list-none grid-cols-1 gap-2 p-0 md:grid-cols-4">
        {m.guideSteps.map((step, i) => (
          <li key={step} className="flex items-start gap-2 rounded-2xl bg-white/80 px-3 py-2 text-meta text-[#1E3A8A]">
            <span className="flex size-5 flex-none items-center justify-center rounded-full bg-[#1D4ED8] text-[11px] font-bold text-white">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {(['students', 'staff'] as const).map((kind) => (
          <div key={kind} className="flex flex-col gap-2 rounded-2xl bg-white p-4" data-guide={kind}>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-semibold text-foreground">
                <FileSpreadsheet aria-hidden="true" className="size-4 text-[#15803D]" />
                {m.kinds[kind]}
              </span>
              <Button size="sm" variant="secondary" data-part={`guide-template-${kind}`} onClick={() => downloadTemplate(kind, places)}>
                <Download aria-hidden="true" className="size-4" />
                {m.template}
              </Button>
            </span>
            <span className="flex flex-wrap gap-1.5" data-part={`columns-${kind}`}>
              {columns(kind).map((c) => (
                <span
                  key={c.key}
                  className={cn('rounded-full px-2 py-0.5 text-meta', c.required ? 'bg-[#FEE2E2] font-semibold text-[#9F1239]' : 'bg-muted text-muted-foreground')}
                  data-required={c.required || undefined}
                >
                  {c.label}
                  {c.required ? ' *' : ''}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
      <p className="m-0 flex items-center gap-2 text-meta text-[#1E3A8A]">
        <Upload aria-hidden="true" className="size-4" />
        {m.requiredNote}
      </p>
    </section>
  );
}

/** The chosen school's own names: what a file's Campus, Class and Section must say. */
function PlacesSummary({ places }: { places: SchoolPlaces }) {
  const m = useStrings().importCentre;
  const classes = places.campuses.flatMap((c) => c.classes.map((k) => `${k.name}${k.sections.length ? ` (${k.sections.join(', ')})` : ''}`));
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-muted/50 p-3 text-meta" data-part="places">
      <span>
        <span className="font-semibold text-foreground">{m.campusesAre}</span> {places.campuses.map((c) => `${c.name} (${c.code})`).join(', ')}
      </span>
      {classes.length ? (
        <span>
          <span className="font-semibold text-foreground">{m.classesAre(places.academicYear ?? '')}</span> {classes.join(', ')}
        </span>
      ) : (
        <span className="font-semibold text-[#B45309]" data-part="no-classes">
          {m.noClassesYet}
        </span>
      )}
    </div>
  );
}
