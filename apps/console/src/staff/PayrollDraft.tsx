import { useState } from 'react';
import { Users } from 'lucide-react';
import { Button } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { StaffError } from './staff.source.js';
import type { DraftedPayroll, PayrollRunDetail, StaffSource } from './staff.source.js';

/*
 * "Put everyone on the run" (S4-WEB-97, on S4-API-96).
 *
 * One request drafts a payslip for everyone on the campus roll from what they
 * are paid, in one transaction, leaving anybody already on the run alone - so
 * pressing it twice adds only who is missing. What it could not do is the
 * important half of the answer: people with no salary are named, because a
 * payslip drafted at zero would look like a decision somebody made, and lines
 * on a retired component are named because they were left off.
 */
export function DraftEveryone({
  run,
  source,
  onDrafted,
}: {
  run: PayrollRunDetail;
  source: StaffSource;
  onDrafted: (updated: PayrollRunDetail) => void;
}) {
  const t = useStrings();
  const d = t.hr.draft;
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DraftedPayroll | null>(null);
  const [error, setError] = useState<string | null>(null);

  const draft = () => {
    setBusy(true);
    setError(null);
    source
      .draftRun(run.id)
      .then((r) => {
        setResult(r);
        onDrafted(r.run);
      })
      .catch((e: unknown) => setError(e instanceof StaffError && e.message ? e.message : d.failed))
      .finally(() => setBusy(false));
  };

  return (
    <div className="flex flex-col gap-3 rounded-inner border border-border p-4" data-part="draft-everyone">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={draft} disabled={busy} data-part="draft-button">
          <Users aria-hidden="true" />
          {busy ? d.drafting : d.button}
        </Button>
        <span className="cos-type-meta text-muted-foreground">{d.lead}</span>
      </div>

      {error ? (
        <p className="cos-type-body m-0 text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="flex flex-col gap-2" role="status" data-part="draft-result">
          <p className="cos-type-body m-0 font-semibold">{d.summary(result.added, result.alreadyOn)}</p>
          {result.skipped.length > 0 ? (
            <div data-part="draft-skipped">
              <p className="cos-type-meta m-0">{d.skipped(result.skipped.length)}</p>
              <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 pt-1">
                {result.skipped.map((s) => (
                  <li key={s.staffId} className="cos-type-meta text-muted-foreground">
                    {s.fullName} ({s.employeeNo})
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.omitted.length > 0 ? (
            <div data-part="draft-omitted">
              <p className="cos-type-meta m-0">{d.omitted}</p>
              <ul className="m-0 flex list-none flex-col gap-1 p-0 pt-1">
                {result.omitted.map((o) => (
                  <li key={`${o.staffId}-${o.component}`} className="cos-type-meta text-muted-foreground">
                    {o.fullName}: {o.component}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
