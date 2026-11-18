import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Select,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { cn } from '../lib/cn.js';
import { CORE_FIELDS, FIELDS, guessColumns, parseDelimited, templateCsv } from './csv.js';
import type { CoreField, Field, Sheet } from './csv.js';
import { DETAIL_KEYS } from './student-details.js';
import type { Strings } from '../i18n/strings.js';
import type { ImportOutcome, ImportRow, StudentSource } from './students.source.js';

/**
 * Students from a spreadsheet.
 *
 * Four steps, and the third is the one that matters. Choose a file, say which
 * column is which, see the server's verdict on every row, commit.
 *
 * The verdict is a dry run of the real import - the same inserts inside a
 * transaction that is rolled back - rather than a check written again in
 * JavaScript. A second implementation of the rules drifts from the first, and
 * the drift shows up as a file that previewed clean and failed halfway
 * through, at which point the preview has actively lied to somebody about to
 * commit nineteen hundred children.
 */
export interface ImportStudentsProps {
  source: StudentSource;
  /**
   * Real places to put a student, for the template.
   *
   * Empty at a school that has not made a class yet, and the template says so
   * rather than inventing a "Grade 6" that would be refused on the first
   * attempt - a refusal caused by our own example reads as the import being
   * broken.
   */
  places: readonly { className: string; section: string }[];
  /**
   * The year the rows go into (S4-WEB-130): its classes are the ones the
   * names in the file are matched against. Undefined is the newest year.
   */
  year?: string | undefined;
  onClose: () => void;
  /** Called once rows have actually landed, so the roster behind can reload. */
  onImported: () => void;
}

type Stage = 'choose' | 'map' | 'done';

export function ImportStudents({ source, places, year, onClose, onImported }: ImportStudentsProps) {
  const t = useStrings();
  const fileInput = useRef<HTMLInputElement>(null);

  const [stage, setStage] = useState<Stage>('choose');
  const [fileName, setFileName] = useState('');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [columns, setColumns] = useState<(Field | null)[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [dragging, setDragging] = useState(false);

  /*
   * Built and handed over in the browser, not fetched.
   *
   * It is four lines of text derived from data already on screen, so a round
   * trip for it would be a request that can fail for a file that cannot.
   * revokeObjectURL matters: without it the blob is held for the life of the
   * tab, and this is a dialog somebody may open several times while getting
   * their columns right.
   */
  const downloadTemplate = () => {
    const blob = new Blob([templateCsv(places)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'students-template.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const take = (file: File) => {
    setError(null);
    setOutcome(null);
    file
      .text()
      .then((text) => {
        const parsed = parseDelimited(text);
        if (parsed.headers.length === 0 || parsed.rows.length === 0) {
          setError(t.students.importEmpty);
          return;
        }
        setFileName(file.name);
        setSheet(parsed);
        setColumns(guessColumns(parsed.headers));
        setStage('map');
      })
      .catch(() => setError(t.students.importUnreadable));
  };

  /*
   * The rows as the server will see them, built from the mapping.
   *
   * Every row is sent, including ones that are obviously incomplete. The
   * temptation is to filter those out here and save a round trip, and it is
   * the wrong instinct: a row silently dropped is a child who is not on the
   * roster and nobody is looking for. The server names them instead.
   */
  const rows: ImportRow[] = useMemo(() => {
    if (!sheet) return [];
    const at = (field: Field) => columns.indexOf(field);
    const cell = (cells: string[], field: Field) => {
      const index = at(field);
      return index < 0 ? undefined : (cells[index] ?? '').trim() || undefined;
    };

    return sheet.rows.map((row) => ({
      line: row.line,
      admissionNo: cell(row.cells, 'admissionNo') ?? '',
      fullName: cell(row.cells, 'fullName') ?? '',
      ...(cell(row.cells, 'dateOfBirth') ? { dateOfBirth: cell(row.cells, 'dateOfBirth') } : {}),
      ...(cell(row.cells, 'gender') ? { gender: cell(row.cells, 'gender') } : {}),
      ...(cell(row.cells, 'campus') ? { campus: cell(row.cells, 'campus') } : {}),
      ...(cell(row.cells, 'className') ? { className: cell(row.cells, 'className') } : {}),
      ...(cell(row.cells, 'section') ? { section: cell(row.cells, 'section') } : {}),
      // The details (S4-WEB-93): a blank cell is left out, and the server
      // checks the rest as it checks an admission, naming the line.
      ...Object.fromEntries(
        DETAIL_KEYS.flatMap((key) => {
          const value = cell(row.cells, key);
          return value ? [[key, value]] : [];
        }),
      ),
    }));
  }, [sheet, columns]);

  const mapped = new Set(columns.filter((c): c is Field => c !== null));
  const ready = mapped.has('admissionNo') && mapped.has('fullName');

  const run = (dryRun: boolean) => {
    setBusy(true);
    setError(null);
    source
      .importStudents(rows, dryRun, year)
      .then((result) => {
        setOutcome(result);
        if (result.committed) {
          setStage('done');
          onImported();
        }
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : t.students.importFailed))
      .finally(() => setBusy(false));
  };

  const problems = outcome?.problems ?? [];
  const checked = outcome !== null && !outcome.committed;
  const clean = checked && problems.length === 0;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        className="max-w-[min(1000px,94vw)]"
        // A file half chosen and columns half matched is work somebody has
        // done. A click just past the dialog's edge should not throw it away.
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t.students.importTitle}</DialogTitle>
          <DialogDescription>
            {stage === 'done' ? t.students.importDoneLead : t.students.importLead}
            {year && stage !== 'done' ? (
              <>
                {' '}
                <strong className="font-semibold text-foreground" data-part="import-year">
                  {t.students.importIntoYear(year)}
                </strong>
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <p className="m-0 rounded-inner bg-[var(--cos-state-error-bg)] px-3 py-2 text-body text-[var(--cos-state-error-ink)]" role="alert">
            {error}
          </p>
        ) : null}

        {stage === 'choose' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files[0];
              if (file) take(file);
            }}
            className={cn(
              'flex flex-col items-center gap-3 rounded-section border-2 border-dashed px-6 py-12 text-center transition-colors',
              dragging ? 'border-primary bg-accent' : 'border-border',
            )}
          >
            <FileSpreadsheet className="size-8 text-[var(--cos-color-text-faint)]" />
            <p className="m-0 text-row-title font-semibold">{t.students.importDrop}</p>
            {/*
              The format is said up front, not discovered by failing. .xlsx is
              not read here - that would mean a few hundred kilobytes of parser
              for a format every spreadsheet exports out of - so the sentence
              names what to do instead.
            */}
            <p className="m-0 max-w-[52ch] text-meta text-muted-foreground">
              {t.students.importFormats}
            </p>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) take(file);
              }}
            />
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" variant="secondary" onClick={() => fileInput.current?.click()}>
                <Upload />
                {t.students.importChoose}
              </Button>
              {/*
                A file rather than a page of instructions. Somebody with a
                spreadsheet open does not want to be told what the columns
                should be called - they want a file whose columns are already
                called that, to paste into.
              */}
              <Button type="button" variant="ghost" onClick={downloadTemplate}>
                <Download />
                {t.students.importTemplate}
              </Button>
            </div>
            {places.length === 0 ? (
              <p className="m-0 max-w-[52ch] text-meta text-muted-foreground">
                {t.students.importNoClasses}
              </p>
            ) : null}
          </div>
        ) : null}

        {stage === 'map' && sheet ? (
          <div className="flex flex-col gap-4">
            <p className="m-0 flex flex-wrap items-center gap-2 text-body">
              <Badge tone="read">{fileName}</Badge>
              <span className="text-muted-foreground">
                {t.students.importRowCount(sheet.rows.length)}
              </span>
            </p>

            {/*
              The mapping, as the file's own headings with a field beside each.
              Guessed, and overridable: "Class" matching the class name is right
              nearly always and wrong at a school that calls its campuses
              classes, and being wrong silently puts children in the wrong room.
            */}
            <div className="max-h-[30vh] overflow-auto rounded-inner border border-border">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border">
                    {[t.students.importColumn, t.students.importFirstValue, t.students.importIsA].map(
                      (head) => (
                        <th
                          key={head}
                          scope="col"
                          className="sticky top-0 bg-card px-3 py-2 text-label font-bold uppercase tracking-label text-[var(--cos-color-text-faint)]"
                        >
                          {head}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sheet.headers.map((header, i) => (
                    <tr key={`${header}-${i}`} className="border-b border-border last:border-0">
                      <td className="px-3 py-2 text-body font-semibold">{header || '—'}</td>
                      <td className="px-3 py-2 text-meta text-muted-foreground">
                        {sheet.rows[0]?.cells[i] || '—'}
                      </td>
                      <td className="px-3 py-2">
                        <Select
                          label={t.students.importIsA}
                          value={columns[i] ?? ''}
                          clearable
                          placeholder={t.students.importIgnore}
                          onChange={(next) =>
                            setColumns((current) =>
                              current.map((c, j) =>
                                // A field can only be one column. Choosing it
                                // here takes it off whichever column had it,
                                // rather than silently having two claim it.
                                j === i ? ((next || null) as Field | null) : c === next ? null : c,
                              ),
                            )
                          }
                          options={FIELDS.map((f) => ({ value: f, label: fieldLabel(t, f) }))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {!ready ? (
              <p className="m-0 text-body text-muted-foreground">{t.students.importNeedsBoth}</p>
            ) : null}

            {clean ? (
              <p className="m-0 flex items-center gap-2 rounded-inner bg-[var(--cos-state-empty-bg)] px-3 py-2 text-body text-[var(--cos-state-empty-ink)]">
                <CheckCircle2 className="size-4 shrink-0" />
                {t.students.importClean(outcome?.created ?? 0)}
              </p>
            ) : null}

            {clean && (outcome?.rows.length ?? 0) > 0 ? (
              // Every row as the server read it, before anything is saved: a
              // month-first file shows its wrong dates here (S4-WEB-82).
              <div className="flex flex-col gap-2" data-part="import-read">
                <p className="m-0 text-body font-semibold">{t.students.importReadTitle}</p>
                <p className="m-0 text-meta text-muted-foreground">{t.students.importReadNote}</p>
                <div className="max-h-[30vh] overflow-auto rounded-inner border border-border">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-border">
                        {[t.students.importField.admissionNo, t.students.importField.fullName, t.students.importField.dateOfBirth, t.students.importField.className].map((h) => (
                          <th key={h} className="sticky top-0 bg-card px-3 py-2 text-label font-bold uppercase tracking-label text-[var(--cos-color-text-faint)]">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {outcome?.rows.map((r) => (
                        <tr key={r.line} className="border-b border-border last:border-0" data-read-line={r.line}>
                          <td className="px-3 py-2 font-mono text-meta">{r.admissionNo}</td>
                          <td className="px-3 py-2 text-body font-semibold">{r.fullName}</td>
                          <td className="px-3 py-2 text-body tabular-nums">{r.dateOfBirth ? readDay(r.dateOfBirth) : t.students.importNoDate}</td>
                          <td className={cn('px-3 py-2 text-body', r.placedIn ? '' : 'text-muted-foreground')}>{r.placedIn ?? t.students.importNotPlaced}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {problems.length > 0 ? (
              <div className="flex flex-col gap-2">
                <p className="m-0 flex items-center gap-2 text-body font-semibold text-destructive">
                  <AlertTriangle className="size-4 shrink-0" />
                  {t.students.importProblems(problems.length)}
                </p>
                {/*
                  Every problem at once, with the line of the file. Three trips
                  to fix three typos is how somebody abandons an import and
                  starts typing names in by hand.
                */}
                <ul className="m-0 max-h-[24vh] list-none overflow-auto rounded-inner border border-border p-0">
                  {problems.map((problem) => (
                    <li
                      key={`${problem.line}-${problem.admissionNo}`}
                      className="flex gap-3 border-b border-border px-3 py-2 last:border-0"
                    >
                      <span className="shrink-0 font-mono text-meta text-muted-foreground">
                        {t.students.importLine(problem.line)}
                      </span>
                      <span className="text-body">{problem.message}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}

        {stage === 'done' && outcome ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <CheckCircle2 className="size-8 text-[var(--cos-state-empty-ink)]" />
            <p className="m-0 text-card-title font-bold tracking-card-title">{t.students.importLanded(outcome.created)}</p>
            <p className="m-0 text-body text-muted-foreground">{t.students.importNext}</p>
          </div>
        ) : null}

        <DialogFooter>
          {stage === 'map' ? (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setStage('choose');
                  setSheet(null);
                  setOutcome(null);
                }}
              >
                {t.students.importBack}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy || !ready}
                onClick={() => run(true)}
              >
                {busy ? <Loader2 className="animate-spin" /> : null}
                {t.students.importCheck}
              </Button>
              {/*
                Only offered once the server has said the file is clean. An
                Import button that is live before anything has been checked is
                an invitation to find out the hard way.
              */}
              <Button type="button" disabled={busy || !clean} onClick={() => run(false)}>
                {busy ? <Loader2 className="animate-spin" /> : null}
                {t.students.importCommit(rows.length)}
              </Button>
            </>
          ) : (
            <Button type="button" onClick={onClose}>
              {stage === 'done' ? t.students.importClose : t.students.cancel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 2014-06-12 as "12 Jun 2014": the month in words, so day and month cannot be mistaken. */
export function readDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** What a field is called on the mapping's dropdown. */
export function fieldLabel(t: Strings, field: Field): string {
  return (CORE_FIELDS as readonly string[]).includes(field)
    ? t.students.importField[field as CoreField]
    : t.students.detailField[field as Exclude<Field, CoreField>];
}
