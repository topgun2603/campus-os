import { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Select,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { StaffError } from './staff.source.js';
import type { StaffMember, StaffSource, StaffStatus } from './staff.source.js';
import { DateInput } from '../ui/index.js';

/**
 * The two small things a register row can have done to it (S4-WEB-25): the
 * mark-left-or-on-leave dialog and the delete dialog. Adding and editing a
 * person is StaffDialog (S4-WEB-71).
 *
 * Each takes the source and says what the server refused in the server's own
 * sentence where it has one (a duplicate number, a payslip that blocks a
 * delete), because a person fixing the form needs the reason and not a status
 * code. A 403 is not a failure: it says the role reads the register and may
 * not change it.
 */

/** What a refused write says, from the status and the server's sentence. */
function refusalText(t: Strings, error: unknown): string {
  if (!(error instanceof StaffError)) return t.hr.decisionFailed;
  // The server's own sentence when it wrote one; the default message is ours.
  const said = error.message.startsWith('The staff API') ? '' : error.message;
  if (error.status === 403) return t.hr.noWrite;
  if (error.status === 409) return said || t.hr.staffDuplicate;
  if (error.status === 422 || error.status === 400) return said || t.hr.staffInvalid;
  return t.hr.decisionFailed;
}

const today = (): string => new Date().toISOString().slice(0, 10);

/** Left, or on leave, or back to active. Left needs a day and a reason. */
export function MarkStatusDialog({
  staff,
  source,
  onClose,
  onSaved,
}: {
  staff: StaffMember | null;
  source: StaffSource;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useStrings();
  const [status, setStatus] = useState<StaffStatus>('left');
  const [leftOn, setLeftOn] = useState(today());
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (staff) {
      setStatus(staff.status === 'active' ? 'left' : 'active');
      setLeftOn(today());
      setReason(staff.statusNote ?? '');
      setError(null);
      setBusy(false);
    }
  }, [staff]);

  const needsReason = status === 'left';
  const ready = !needsReason || (reason.trim() !== '' && leftOn !== '');

  return (
    <Dialog open={staff !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{staff ? t.hr.markTitle(staff.fullName) : ''}</DialogTitle>
          <DialogDescription>{t.hr.markLead}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!staff || !ready || busy) return;
            setBusy(true);
            source
              .updateStaff(staff.id, {
                status,
                ...(status === 'left' ? { leftOn } : {}),
                ...(reason.trim() ? { statusNote: reason.trim() } : {}),
              })
              .then(() => {
                setBusy(false);
                onSaved();
                onClose();
              })
              .catch((err: unknown) => {
                setBusy(false);
                setError(refusalText(t, err));
              });
          }}
        >
          <Field label={t.hr.markNewStatus}>
            <Select
              label={t.hr.markNewStatus}
              value={status}
              onChange={(v) => setStatus(v as StaffStatus)}
              options={(['left', 'on_leave', 'suspended', 'active'] as const)
                .filter((s) => s !== staff?.status)
                .map((s) => ({ value: s, label: t.hr.staffStatus[s] ?? s }))}
            />
          </Field>
          {status === 'left' ? (
            <Field label={t.hr.markLeftOn}>
              <DateInput value={leftOn} onChange={(v) => setLeftOn(v)} required />
            </Field>
          ) : null}
          {status !== 'active' ? (
            <Field label={t.hr.markReason}>
              <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
            </Field>
          ) : null}
          {error ? (
            <p className="m-0 text-body text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.hr.cancel}
            </Button>
            <Button type="submit" disabled={!ready || busy}>
              {busy ? t.hr.saving : t.hr.markSave}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Delete an entry made by mistake, with a reason. The server refuses when anything refers to it. */
export function DeleteStaffDialog({
  staff,
  source,
  onClose,
  onSaved,
}: {
  staff: StaffMember | null;
  source: StaffSource;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useStrings();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (staff) {
      setReason('');
      setError(null);
      setBusy(false);
    }
  }, [staff]);

  const ready = reason.trim().length >= 3;

  return (
    <Dialog open={staff !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{staff ? t.hr.deleteTitle(staff.fullName) : ''}</DialogTitle>
          <DialogDescription>{t.hr.deleteBody}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!staff || !ready || busy) return;
            setBusy(true);
            source
              .deleteStaff(staff.id, reason.trim())
              .then(() => {
                setBusy(false);
                onSaved();
                onClose();
              })
              .catch((err: unknown) => {
                setBusy(false);
                setError(refusalText(t, err));
              });
          }}
        >
          <Field label={t.hr.deleteReason}>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus />
          </Field>
          {error ? (
            <p className="m-0 text-body text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.hr.cancel}
            </Button>
            <Button type="submit" variant="destructive" disabled={!ready || busy}>
              {busy ? t.hr.saving : t.hr.deleteConfirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
