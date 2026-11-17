import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Select } from '../ui/index.js';
import { FormDialog, FormFrame, Segmented } from '../platform/FormDialog.js';
import type { Strings } from '../i18n/strings.js';
import { dayName, isTeaching, printPages, sectionsOf, teachersOf, type PrintPage } from './timetable.js';
import type { Period, TimetableEntry } from './timetable.source.js';

/**
 * The timetable as a PDF: one page for each class or each teacher (S4-WEB-126).
 *
 * No PDF library, as with the kit checklist: the pages are a print sheet and
 * the browser's own print window saves them as a PDF. That keeps every script
 * a school writes names in - Tamil, Hindi - without embedding fonts, and the
 * file is the size of its text.
 */
export function TimetablePdfDialog({
  open,
  onClose,
  entries,
  periods,
  days,
  locale,
  t,
  heading,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  entries: readonly TimetableEntry[];
  periods: readonly Period[];
  days: readonly number[];
  locale: string;
  t: Strings;
  /** School, campus and year, printed at the top of every page. */
  heading: string;
  /** What the screen is filtered to, so the dialog starts there. */
  initial: { kind: 'class' | 'teacher'; id: string };
}) {
  const c = t.timetable;
  const [kind, setKind] = useState(initial.kind);
  const [only, setOnly] = useState(initial.id);
  const [job, setJob] = useState<PrintPage[] | null>(null);

  useEffect(() => {
    if (open) {
      setKind(initial.kind);
      setOnly(initial.id);
    }
  }, [open, initial.kind, initial.id]);

  // Print once the pages are in the document, then take them out again.
  useEffect(() => {
    if (!job) return undefined;
    const root = document.documentElement;
    root.setAttribute('data-printing', 'timetable');
    const done = () => {
      root.removeAttribute('data-printing');
      setJob(null);
    };
    window.addEventListener('afterprint', done, { once: true });
    const timer = window.setTimeout(() => {
      window.print();
      // Browsers that print synchronously have already fired afterprint;
      // the others fire it when the window closes.
    }, 50);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', done);
      root.removeAttribute('data-printing');
    };
  }, [job]);

  const sections = sectionsOf(entries);
  const teachers = teachersOf(entries);
  const options =
    kind === 'class'
      ? sections.map((s) => ({ value: s.id, label: s.label }))
      : teachers.map((x) => ({ value: x.id, label: x.name }));
  const pages = printPages(kind, only, entries);

  return (
    <>
      <FormDialog open={open} onClose={onClose} name="timetable-pdf" width={560}>
        <FormFrame
          form="timetable-pdf"
          title={c.pdfTitle}
          description={c.pdfLead}
          actions={
            <>
              <Button variant="ghost" onClick={onClose} data-action="pdf-cancel">
                {c.pdfCancel}
              </Button>
              <Button
                disabled={pages.length === 0}
                onClick={() => {
                  setJob(pages);
                  onClose();
                }}
                data-action="pdf-download"
              >
                {c.downloadPdf}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-2">
            <span className="text-meta font-semibold">{c.pdfKind}</span>
            <Segmented
              label={c.pdfKind}
              value={kind}
              part="pdf-kind"
              onChange={(v) => {
                setKind(v);
                setOnly('');
              }}
              options={[
                { value: 'class', label: c.pdfClasses(sections.length) },
                { value: 'teacher', label: c.pdfTeachers(teachers.length) },
              ]}
            />
          </div>
          <div className="flex flex-col gap-2" data-part="pdf-which">
            <span className="text-meta font-semibold">{c.pdfWhich}</span>
            <Select
              id="pdf-which"
              clearable
              label={c.pdfWhich}
              value={only}
              onChange={setOnly}
              options={options}
              placeholder={kind === 'class' ? c.pdfAllClasses(sections.length) : c.pdfAllTeachers(teachers.length)}
            />
          </div>
          <p className="m-0 text-body text-muted-foreground" data-part="pdf-pages">
            {c.pdfPages(pages.length)}
          </p>
        </FormFrame>
      </FormDialog>
      {job && typeof document !== 'undefined'
        ? createPortal(<PrintSheet pages={job} periods={periods} days={days} locale={locale} t={t} heading={heading} />, document.body)
        : null}
    </>
  );
}

/**
 * Hidden on screen. While printing, the html element carries
 * data-printing="timetable" and everything but this sheet is taken out of the
 * layout, so no blank pages follow the last timetable.
 */
const PRINT_CSS = `
[data-print="timetable"] { display: none; }
@media print {
  @page { size: A4 landscape; margin: 10mm; }
  html[data-printing="timetable"] body > *:not([data-print="timetable"]) { display: none !important; }
  html[data-printing="timetable"] [data-print="timetable"] { display: block; color: #000; background: #fff; font: 10pt/1.3 system-ui, sans-serif; }
  [data-print="timetable"] .tt-page { break-after: page; }
  [data-print="timetable"] .tt-page:last-child { break-after: auto; }
  [data-print="timetable"] .tt-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12pt; margin-bottom: 6pt; }
  [data-print="timetable"] h1 { font-size: 15pt; margin: 0; }
  [data-print="timetable"] .tt-sub { font-size: 9pt; color: #333; margin: 0; }
  [data-print="timetable"] table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  [data-print="timetable"] th, [data-print="timetable"] td { border: 1px solid #000; padding: 3pt 4pt; text-align: left; vertical-align: top; }
  [data-print="timetable"] th { background: #eee; font-size: 9pt; }
  [data-print="timetable"] th.tt-period { width: 13%; }
  [data-print="timetable"] tr { break-inside: avoid; }
  [data-print="timetable"] .tt-break td { background: #f3f3f3; text-align: center; font-style: italic; font-size: 8.5pt; padding: 1.5pt; }
  [data-print="timetable"] .tt-time { display: block; font-weight: normal; font-size: 8pt; color: #333; }
  [data-print="timetable"] .tt-subject { display: block; font-weight: 700; }
  [data-print="timetable"] .tt-who { display: block; font-size: 8.5pt; }
  [data-print="timetable"] .tt-gap { font-style: italic; }
  [data-print="timetable"] .tt-foot { margin-top: 4pt; font-size: 8pt; color: #333; display: flex; justify-content: space-between; }
}`;

export function PrintSheet({
  pages,
  periods,
  days,
  locale,
  t,
  heading,
}: {
  pages: readonly PrintPage[];
  periods: readonly Period[];
  days: readonly number[];
  locale: string;
  t: Strings;
  heading: string;
}) {
  const c = t.timetable;
  const rows = [...periods].sort((a, b) => a.ordinal - b.ordinal);
  const printed = new Date().toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <div data-print="timetable" aria-hidden="true">
      <style>{PRINT_CSS}</style>
      {pages.map((page) => {
        const cell = new Map<string, TimetableEntry[]>();
        for (const e of page.entries) {
          const k = `${e.dayOfWeek}:${e.periodId}`;
          cell.set(k, [...(cell.get(k) ?? []), e]);
        }
        return (
          <section key={`${page.kind}:${page.id}`} className="tt-page" data-print-page={page.id}>
            <div className="tt-head">
              <h1>{page.kind === 'class' ? c.sheetClass(page.label) : c.sheetTeacher(page.label)}</h1>
              <p className="tt-sub">{heading}</p>
            </div>
            <table>
              <thead>
                <tr>
                  <th className="tt-period">{c.sheetPeriod}</th>
                  {days.map((d) => (
                    <th key={d}>{dayName(d, locale, 'long')}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((p) =>
                  isTeaching(p) ? (
                    <tr key={p.id}>
                      <th>
                        {p.name}
                        <span className="tt-time">
                          {p.startsAt}–{p.endsAt}
                        </span>
                      </th>
                      {days.map((d) => (
                        <td key={d} data-print-cell={`${d}:${p.id}`}>
                          {(cell.get(`${d}:${p.id}`) ?? []).map((e) => (
                            <span key={e.id} style={{ display: 'block' }}>
                              <span className="tt-subject">{e.subjectName ?? c.noSubject}</span>
                              <span className={page.kind === 'class' && !e.teacherName ? 'tt-who tt-gap' : 'tt-who'}>
                                {page.kind === 'class' ? (e.teacherName ?? c.gapBadge) : e.sectionLabel}
                                {e.room ? ` · ${e.room}` : ''}
                              </span>
                            </span>
                          ))}
                        </td>
                      ))}
                    </tr>
                  ) : (
                    <tr key={p.id} className="tt-break">
                      <td colSpan={days.length + 1}>
                        {p.name} · {p.startsAt}–{p.endsAt}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
            <div className="tt-foot">
              <span>{c.sheetPeriods(page.entries.length)}</span>
              <span>{c.sheetPrinted(printed)}</span>
            </div>
          </section>
        );
      })}
    </div>
  );
}
