import { Download } from 'lucide-react';
import { useState } from 'react';
import { Button, DatePicker } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { saveFile } from '../careers/careers.format.js';

/**
 * The controls the Governance lists share (S4-WEB-76): a From and To date, and
 * a download of exactly what the filters show. People & access and Roles both
 * take them, so the two screens filter, page and download the same way.
 */

/** From and To. To cannot precede From: moving From past it clears To. */
export function DateRange({
  idPrefix,
  from,
  to,
  onChange,
  locale,
}: {
  idPrefix: string;
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
  locale: string;
}) {
  const t = useStrings().govList;
  return (
    // Kept on one line: the pair reads as a range only side by side.
    <span className="flex flex-none items-center gap-2" data-part="date-range">
      <DatePicker
        id={`${idPrefix}-from`}
        className="w-40"
        label={t.from}
        placeholder={t.from}
        clearLabel={t.clearDate}
        locale={locale}
        value={from}
        onChange={(day) => onChange({ from: day, to: to && day > to ? '' : to })}
      />
      <DatePicker
        id={`${idPrefix}-to`}
        className="w-40"
        label={t.to}
        placeholder={t.to}
        clearLabel={t.clearDate}
        locale={locale}
        value={to}
        {...(from ? { min: from } : {})}
        onChange={(day) => onChange({ from, to: day })}
      />
    </span>
  );
}

/** What went wrong with a download, as a sentence: the API's own for a 422, else offline or a plain failure. */
export function sayDownloadError(error: unknown, t: ReturnType<typeof useStrings>['govList']): string {
  const e = error as { status?: unknown; detail?: unknown } | null;
  if (e && e.status === 422) return typeof e.detail === 'string' && e.detail ? e.detail : t.tooMany;
  if (e && e.status === 0) return t.offline;
  if (e && e.status === 403) return t.forbidden;
  return isOffline() ? t.offline : t.downloadFailed;
}

/**
 * Downloads what `run` fetches, with the signed-in token (a plain link cannot
 * send it), busy while it works, and its refusal inline under the button.
 */
export function DownloadButton({
  run,
  disabled = false,
}: {
  run: () => Promise<{ blob: Blob; filename: string }>;
  disabled?: boolean;
}) {
  const t = useStrings().govList;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const file = await run();
      saveFile(file.blob, file.filename);
    } catch (error) {
      setProblem(sayDownloadError(error, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    // Pushed to the end of the toolbar row, with any refusal under it.
    <span className="ml-auto flex flex-col items-end gap-1">
      <Button variant="secondary" data-part="download-csv" disabled={busy || disabled} aria-busy={busy} onClick={() => void go()}>
        <Download aria-hidden="true" />
        {busy ? t.downloading : t.download}
      </Button>
      {problem ? (
        <p role="alert" data-part="download-problem" className="m-0 max-w-[48ch] text-meta text-[var(--cos-color-semantic-warning)]">
          {problem}
        </p>
      ) : null}
    </span>
  );
}

/** "Clear filters", shown with the empty state a filter caused. */
export function ClearFilters({ onClear }: { onClear: () => void }) {
  const t = useStrings().govList;
  return (
    <Button variant="secondary" data-part="clear-filters" onClick={onClear}>
      {t.clear}
    </Button>
  );
}

/** Previous and Next with the page named between them. `of` adds "of M" where the pages are counted. */
export function PageSteps({
  page,
  of,
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
}: {
  page: number;
  of?: number;
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const t = useStrings().govList;
  return (
    <nav className="flex flex-wrap items-center gap-2" aria-label={t.pages} data-part="page-steps">
      <Button variant="secondary" size="sm" data-part="page-previous" disabled={!hasPrevious} onClick={onPrevious}>
        {t.previous}
      </Button>
      <span className="text-meta text-muted-foreground tabular-nums" data-part="page-label">
        {of === undefined ? t.pageN(page) : t.pageOf(page, of)}
      </span>
      <Button variant="secondary" size="sm" data-part="page-next" disabled={!hasNext} onClick={onNext}>
        {t.next}
      </Button>
    </nav>
  );
}
