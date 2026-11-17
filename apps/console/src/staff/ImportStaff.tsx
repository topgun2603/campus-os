import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Select } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import type { Sheet } from '../students/csv.js';
import { STAFF_FIELDS, downloadTemplate, rowsFrom, type SchoolPlaces } from '../platform/ImportCentreScreen.js';
import { guess, readSpreadsheet } from '../platform/sheets.js';
import { StaffError, type StaffImportResult, type StaffImportRow, type StaffSource } from './staff.source.js';

/**
 * Staff from a spreadsheet, by the school itself (S4-WEB-120).
 *
 * The platform's import centre already took a school's staff from CSV or
 * Excel (S4-PLT-29); this is the same file, the same columns and the same
 * server import, opened from the register. What differs is who runs it: the
 * school, inside its own grants, so a campus clerk's file may only place
 * people on their own campus - which the server checks and reports by line.
 *
 * Choose a file, say which column is which, check it, import it. The check is
 * the real import rolled back, so a file that checks clean imports clean.
 */
type StaffField = keyof typeof STAFF_FIELDS;
const FIELDS = Object.keys(STAFF_FIELDS) as StaffField[];
const REQUIRED: readonly StaffField[] = ['employeeNo', 'fullName'];

export interface ImportStaffProps {
  source: StaffSource & Required<Pick<StaffSource, 'importStaff'>>;
  onClose: () => void;
  /** Once rows have landed, so the register behind can reload. */
  onImported: () => void;
}

export function ImportStaff({ source, onClose, onImported }: ImportStaffProps) {
  const t = useStrings();
  const h = t.hr;
  const m = t.importCentre;
  const { branches } = useTenant();

  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [fileName, setFileName] = useState('');
  const [columns, setColumns] = useState<(StaffField | null)[]>([]);
  const [preview, setPreview] = useState<StaffImportResult | null>(null);
  const [done, setDone] = useState<StaffImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  // The school's own campus names for the template's sample row: a template
  // naming a campus this school does not have is refused on its own example.
  const places: SchoolPlaces = useMemo(
    () => ({ academicYear: null, campuses: branches.map((b) => ({ code: b.code, name: b.name, classes: [] })) }),
    [branches],
  );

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
      setColumns(guess(read.headers, STAFF_FIELDS));
    } catch {
      setRefused(m.unreadable);
    }
  };

  // Every non-blank row is sent: one dropped here is a person missing from
  // the register that nobody is looking for. The server names the bad ones.
  const rows = useMemo(() => (sheet ? (rowsFrom(sheet, columns) as unknown as StaffImportRow[]) : []), [sheet, columns]);
  const missing = REQUIRED.filter((f) => !columns.includes(f));
  const missingText = m.missingColumns(missing.map((f) => m.fields[f as keyof typeof m.fields]).join(', '));

  const send = async (dryRun: boolean) => {
    if (missing.length) {
      setRefused(missingText);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const result = await source.importStaff(rows, dryRun);
      if (!dryRun && result.committed) {
        setDone(result);
        setPreview(null);
        onImported();
      } else setPreview(result);
    } catch (error) {
      const status = error instanceof StaffError ? error.status : 0;
      const said = error instanceof StaffError && !/returned \d+$/.test(error.message) ? error.message : null;
      setRefused(status === 0 ? m.offline : status === 403 ? m.mayNotImport : said ?? m.failedRun);
    } finally {
      setBusy(false);
    }
  };

  const problems = preview?.problems ?? [];
  const clean = preview !== null && problems.length === 0;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[90vh] max-w-[min(960px,94vw)] flex-col"
        // A file chosen and columns matched is work; a click past the edge
        // should not throw it away.
        onInteractOutside={(event) => event.preventDefault()}
        data-part="import-staff"
      >
        <DialogHeader>
          <DialogTitle>{h.importTitle}</DialogTitle>
          <DialogDescription>{h.importLead}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          {done ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center" role="status" data-part="imported">
              <CheckCircle2 className="size-8 text-[var(--cos-state-empty-ink)]" />
              <p className="m-0 text-card-title font-bold tracking-card-title">{h.importDone(done.created)}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-primary px-4 py-2 text-meta font-semibold text-primary-foreground">
                  <Upload className="size-4" aria-hidden="true" />
                  {sheet ? m.chooseAnother : m.chooseFile}
                  <input
                    type="file"
                    accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    className="sr-only"
                    data-field="file"
                    onChange={(e) => {
                      const file = e.currentTarget.files?.[0];
                      if (file) void take(file);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
                <Button type="button" variant="ghost" size="sm" data-part="template" onClick={() => downloadTemplate('staff', places)}>
                  <Download aria-hidden="true" />
                  {h.importTemplate}
                </Button>
                <span className="text-meta text-muted-foreground">{m.formats}</span>
              </div>

              {!sheet ? (
                <div className="flex flex-col items-center gap-2 rounded-section border-2 border-dashed border-border px-6 py-10 text-center">
                  <FileSpreadsheet className="size-8 text-[var(--cos-color-text-faint)]" aria-hidden="true" />
                  <p className="m-0 max-w-[52ch] text-meta text-muted-foreground">{h.importLead}</p>
                </div>
              ) : (
                <>
                  <p className="m-0 flex flex-wrap items-center gap-2 text-body" data-part="file-summary">
                    <Badge tone="read">{fileName}</Badge>
                    <span className="text-muted-foreground">{m.fileSummary(fileName, sheet.rows.length)}</span>
                  </p>
                  {/* Guessed, and overridable: a heading that guesses wrong
                      silently files people under the wrong field. */}
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2" data-part="mapping">
                    {sheet.headers.map((header, i) => (
                      <span key={`${header}-${i}`} className="flex items-center gap-2 rounded-inner bg-muted/50 px-3 py-2 text-meta" data-column={i}>
                        <span className="min-w-0 flex-1 truncate font-semibold text-foreground" title={header}>
                          {header || m.unnamed}
                        </span>
                        <span aria-hidden="true">→</span>
                        <Select
                          className="w-44"
                          label={m.mapTo(header)}
                          placeholder={m.ignore}
                          clearable
                          value={columns[i] ?? ''}
                          onChange={(v) => {
                            // A field is one column: choosing it here takes it off any other.
                            setColumns((c) => c.map((x, j) => (j === i ? ((v || null) as StaffField | null) : x === v && v ? null : x)));
                            setPreview(null);
                          }}
                          options={FIELDS.map((f) => ({ value: f, label: m.fields[f as keyof typeof m.fields] }))}
                        />
                      </span>
                    ))}
                  </div>
                  {missing.length ? (
                    <p className="m-0 text-meta text-destructive" data-part="missing">
                      {missingText}
                    </p>
                  ) : null}
                </>
              )}

              {refused ? (
                <p className="m-0 rounded-inner bg-[var(--cos-state-error-bg)] px-3 py-2 text-body text-[var(--cos-state-error-ink)]" role="alert" data-part="refused">
                  {refused}
                </p>
              ) : null}

              {clean ? (
                <p className="m-0 flex items-center gap-2 rounded-inner bg-[var(--cos-state-empty-bg)] px-3 py-2 text-body text-[var(--cos-state-empty-ink)]" data-part="preview-clean">
                  <CheckCircle2 className="size-4 shrink-0" />
                  {m.cleanPreview(rows.length)}
                </p>
              ) : null}

              {problems.length > 0 ? (
                <div className="flex flex-col gap-2" data-part="problems">
                  <p className="m-0 flex items-center gap-2 text-body font-semibold text-destructive">
                    <AlertTriangle className="size-4 shrink-0" />
                    {m.problems(problems.length)}
                  </p>
                  {/* Every problem at once, by line: three round trips for three typos is how an import gets abandoned. */}
                  <ul className="m-0 max-h-[30vh] list-none overflow-auto rounded-inner border border-border p-0">
                    {problems.map((p, i) => (
                      <li key={`${p.line}-${i}`} className="grid grid-cols-[72px_120px_1fr] gap-2 border-b border-border px-3 py-2 text-meta last:border-0" data-problem-line={p.line}>
                        <span className="font-mono text-muted-foreground">{m.line(p.line)}</span>
                        <span className="truncate font-mono">{p.key}</span>
                        <span className="text-body">{p.message}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          )}
        </div>

        <DialogFooter>
          {done ? (
            <Button type="button" onClick={onClose}>
              {h.importClose}
            </Button>
          ) : (
            <>
              <Button type="button" variant="ghost" onClick={onClose}>
                {t.hr.cancel}
              </Button>
              <Button type="button" variant="secondary" data-part="preview" disabled={busy || !sheet || missing.length > 0} onClick={() => void send(true)}>
                {busy && !clean ? <Loader2 className="animate-spin" /> : null}
                {busy && !clean ? m.checking : m.preview}
              </Button>
              {/* Live only once the server has called the file clean. */}
              <Button type="button" data-part="import" disabled={busy || !clean} onClick={() => void send(false)}>
                {busy && clean ? <Loader2 className="animate-spin" /> : null}
                {h.importCommit(rows.length)}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
