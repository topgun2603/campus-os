import { useState } from 'react';
import { CheckCircle2, Smartphone } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { GuardianError } from './guardians.source.js';
import type { BulkGuardianResult, GuardianSource } from './guardians.source.js';
import { writeRefusal } from './ParentAccess.js';

/**
 * Onboarding a whole school's parents in one click.
 *
 * Runs over the class or section the roster is filtered to, or - with
 * neither - every pupil this person reaches; the server narrows to reach
 * either way, so a class teacher's run is their own sections. Idempotent on
 * the server, so pressing it twice is safe and the second answer says
 * "already had access" rather than making anything twice.
 */
export interface BulkParentAccessProps {
  source: GuardianSource;
  classId?: string | undefined;
  sectionId?: string | undefined;
  /** "Grade 6 B", or nothing for everybody the caller can see. */
  scopeLabel?: string | undefined;
  onClose: () => void;
}

export function BulkParentAccess({ source, classId, sectionId, scopeLabel, onClose }: BulkParentAccessProps) {
  const t = useStrings();
  const [sendWelcome, setSendWelcome] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkGuardianResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = () => {
    setBusy(true);
    setError(null);
    source
      .bulk({ classId, sectionId, sendWelcome })
      .then(setResult)
      .catch((reason: unknown) =>
        setError(writeRefusal(t, reason instanceof GuardianError ? reason.message : '')),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Smartphone className="size-4" aria-hidden="true" />
            {t.appAccess.bulkTitle}
          </DialogTitle>
          <DialogDescription>{t.appAccess.bulkLead(scopeLabel ?? t.appAccess.bulkSchool)}</DialogDescription>
        </DialogHeader>

        <BulkBody
          t={t}
          result={result}
          error={error}
          sendWelcome={sendWelcome}
          onWelcome={setSendWelcome}
        />

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t.appAccess.close}
          </Button>
          {result ? null : (
            <Button onClick={run} disabled={busy}>
              {busy ? t.appAccess.bulkRunning : t.appAccess.bulkRun}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's body: the option before the run, the counts after it. Exported for the tests. */
export function BulkBody({
  t,
  result,
  error,
  sendWelcome,
  onWelcome,
}: {
  t: Strings;
  result: BulkGuardianResult | null;
  error: string | null;
  sendWelcome: boolean;
  onWelcome: (next: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {result ? (
        <p className="m-0 flex items-start gap-2 text-body" role="status">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t.appAccess.bulkResult(result)}
        </p>
      ) : (
        <label className="flex items-center gap-2 text-body">
          <input type="checkbox" checked={sendWelcome} onChange={(e) => onWelcome(e.target.checked)} />
          {t.appAccess.bulkWelcome}
        </label>
      )}
      {error ? (
        <p className="m-0 text-body text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
