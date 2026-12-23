import { Download, Printer, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, FilterPills, Skeleton } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { StaffError, type StaffSource } from './staff.source.js';
import {
  PAYSLIP_PRINT_COPIES,
  PAYSLIP_PRINT_LANGUAGES,
  type PayslipPrintOptions,
  type PayslipPrintTarget,
} from './payslip-print.js';

/**
 * Print one payslip or a whole run's (S4-WEB-158), in a dialog over the run.
 *
 * The preview is the very page that prints: the API renders it, and the frame
 * shows it with no script allowed to run. `allow-same-origin` and
 * `allow-modals` are what let this page call the frame's own print(); without
 * `allow-scripts` nothing inside it can act, so the page stays paper. The same
 * arrangement as the fee bill's print dialog (S4-WEB-148).
 */
export function PayslipPrintDialog({
  target,
  source,
  onClose,
}: {
  target: PayslipPrintTarget | null;
  source: StaffSource;
  onClose: () => void;
}) {
  return target ? (
    <PrintPanel
      key={target.kind === 'one' ? `p:${target.payslipId}` : `r:${target.runId}`}
      target={target}
      source={source}
      onClose={onClose}
    />
  ) : null;
}

type Shown = { kind: 'loading' } | { kind: 'ready'; html: string } | { kind: 'failed'; status: number };

function PrintPanel({
  target,
  source,
  onClose,
}: {
  target: PayslipPrintTarget;
  source: StaffSource;
  onClose: () => void;
}) {
  const t = useStrings().hr.payslipPrint;
  const title = target.kind === 'one' ? t.oneTitle(target.label) : t.allTitle(target.label);
  const locale = useLanguage()?.locale ?? 'en';
  const [options, setOptions] = useState<PayslipPrintOptions>({ lang: locale, copies: 'one' });
  const [shown, setShown] = useState<Shown>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let live = true;
    setShown({ kind: 'loading' });
    source
      .printPayslips(target, options)
      .then((html) => {
        if (live) setShown({ kind: 'ready', html });
      })
      .catch((error: unknown) => {
        if (live) setShown({ kind: 'failed', status: error instanceof StaffError ? error.status : 0 });
      });
    return () => {
      live = false;
    };
  }, [target, options, source, attempt]);

  const print = () => {
    const w = frame.current?.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
  };

  const download = () => {
    if (shown.kind !== 'ready') return;
    const url = URL.createObjectURL(new Blob([shown.html], { type: 'text/html;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    const stem = `payslip-${target.label}`.replace(/[^A-Za-z0-9._-]+/g, '-');
    a.download = `${stem}${options.copies === 'one' ? '' : `-${options.copies}`}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const failure =
    shown.kind !== 'failed' ? null
    : shown.status === 0 ? t.offline
    : shown.status === 403 ? t.refused
    : shown.status === 404 ? t.missing
    : t.failed;

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-end gap-2" data-part="payslip-print-actions">
      <Button variant="secondary" onClick={onClose} data-action="payslip-print-close">
        {t.cancel}
      </Button>
      <Button variant="outline" onClick={download} disabled={shown.kind !== 'ready'} data-action="payslip-print-download">
        <Download aria-hidden="true" />
        {t.download}
      </Button>
      <Button onClick={print} disabled={shown.kind !== 'ready'} data-action="payslip-print-now">
        <Printer aria-hidden="true" />
        {t.printNow}
      </Button>
    </div>
  );

  return (
    <FormDialog open onClose={onClose} name="payslip-print" title={title} description={t.lead} width={960} footer={footer}>
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3" data-part="payslip-print-options">
        <div className="flex flex-col gap-1.5">
          <span className="text-meta font-semibold text-muted-foreground">{t.language}</span>
          <FilterPills
            value={options.lang}
            options={PAYSLIP_PRINT_LANGUAGES.map((key) => ({ key, label: t.languages[key] }))}
            onChange={(lang) => setOptions((o) => ({ ...o, lang }))}
            label={t.language}
            attr="data-payslip-lang"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-meta font-semibold text-muted-foreground">{t.copies}</span>
          <FilterPills
            value={options.copies}
            options={PAYSLIP_PRINT_COPIES.map((key) => ({ key, label: t.copyOptions[key] }))}
            onChange={(copies) => setOptions((o) => ({ ...o, copies }))}
            label={t.copies}
            attr="data-payslip-copies"
          />
        </div>
      </div>

      <div className="rounded-inner border border-border-strong bg-muted p-2" data-part="payslip-print-preview" data-state={shown.kind}>
        {shown.kind === 'loading' ? (
          <Skeleton width="100%" height={560} className="rounded-inner" aria-label={t.preview} />
        ) : shown.kind === 'failed' ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
            <p className="m-0 text-body">{failure}</p>
            {shown.status !== 403 && shown.status !== 404 ? (
              <Button variant="outline" size="sm" data-action="payslip-print-retry" onClick={() => setAttempt((n) => n + 1)}>
                <RotateCcw aria-hidden="true" />
                {t.retry}
              </Button>
            ) : null}
          </div>
        ) : (
          <iframe
            ref={frame}
            title={t.preview}
            sandbox="allow-same-origin allow-modals"
            srcDoc={shown.html}
            className="block h-[min(62vh,720px)] w-full rounded-inner border-0 bg-[var(--cos-color-text-on-ink)]"
          />
        )}
      </div>
    </FormDialog>
  );
}
