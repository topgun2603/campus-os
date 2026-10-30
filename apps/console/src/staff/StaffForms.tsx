import { useEffect, useState } from 'react';
import {
  Button,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { StaffError } from './staff.source.js';
import type { StaffMember, StaffSource, StaffStatus } from './staff.source.js';

/**
 * The three things a register row can have done to it (S4-WEB-25): the add
 * and edit sheet, the mark-left-or-on-leave dialog, and the delete dialog.
 *
 * Each takes the source and says what the server refused in the server's own
 * sentence where it has one (a duplicate number, a payslip that blocks a
 * delete), because a person fixing the form needs the reason and not a status
 * code. A 403 is not a failure: it says the role reads the register and may
 * not change it.
 */

const CATEGORIES = ['teaching', 'administration', 'support', 'transport'] as const;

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

const blank = (v: string): string | null => (v.trim() === '' ? null : v.trim());
const today = (): string => new Date().toISOString().slice(0, 10);

interface FormState {
  fullName: string;
  employeeNo: string;
  designation: string;
  category: string;
  department: string;
  phone: string;
  email: string;
  joinedOn: string;
}

const fromMember = (m: StaffMember | null): FormState => ({
  fullName: m?.fullName ?? '',
  employeeNo: m?.employeeNo ?? '',
  designation: m?.designation ?? '',
  category: m?.category ?? '',
  department: m?.department ?? '',
  phone: m?.phone ?? '',
  email: m?.email ?? '',
  joinedOn: m?.joinedOn ?? today(),
});

/** Add (no `staff`) or edit (with one). Closed when `open` is false. */
export function StaffSheet({
  open,
  staff,
  source,
  onClose,
  onSaved,
}: {
  open: boolean;
  staff: StaffMember | null;
  source: StaffSource;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useStrings();
  const { branch, branches } = useTenant();
  const [form, setForm] = useState<FormState>(fromMember(staff));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(fromMember(staff));
      setError(null);
      setBusy(false);
    }
  }, [open, staff]);

  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  // A new member joins the campus in the header; with every campus showing
  // there is no campus to pick, so the first one is offered and the person
  // is told which.
  const campus = branch ?? branches[0] ?? null;
  const ready = form.fullName.trim() !== '' && (staff !== null || (form.employeeNo.trim() !== '' && campus !== null));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const done = () => {
      setBusy(false);
      onSaved();
      onClose();
    };
    const fail = (err: unknown) => {
      setBusy(false);
      setError(refusalText(t, err));
    };
    if (staff) {
      source
        .updateStaff(staff.id, {
          fullName: form.fullName.trim(),
          designation: blank(form.designation),
          category: blank(form.category),
          department: blank(form.department),
          phone: blank(form.phone),
          email: blank(form.email),
          joinedOn: form.joinedOn,
        })
        .then(done, fail);
    } else if (campus) {
      source
        .addStaff({
          branchId: campus.id,
          employeeNo: form.employeeNo.trim(),
          fullName: form.fullName.trim(),
          joinedOn: form.joinedOn,
          ...(blank(form.designation) ? { designation: form.designation.trim() } : {}),
          ...(blank(form.category) ? { category: form.category } : {}),
          ...(blank(form.department) ? { department: form.department.trim() } : {}),
          ...(blank(form.phone) ? { phone: form.phone.trim() } : {}),
          ...(blank(form.email) ? { email: form.email.trim() } : {}),
        })
        .then(done, fail);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <SheetContent>
        <div className="flex flex-col gap-1 pr-8">
          <SheetTitle>{staff ? t.hr.editTitle(staff.fullName) : t.hr.addTitle}</SheetTitle>
          <SheetDescription>
            {staff ? staff.employeeNo : campus ? `${t.hr.addLead} (${campus.name})` : t.hr.pickACampus}
          </SheetDescription>
        </div>

        <form className="flex flex-1 flex-col gap-4" onSubmit={submit}>
          <Field label={t.hr.fldName}>
            <Input value={form.fullName} onChange={set('fullName')} required maxLength={120} autoFocus />
          </Field>
          {staff ? null : (
            <Field label={t.hr.fldEmpNo}>
              <Input value={form.employeeNo} onChange={set('employeeNo')} required maxLength={32} />
            </Field>
          )}
          <Field label={t.hr.fldDesignation}>
            <Input value={form.designation} onChange={set('designation')} maxLength={80} />
          </Field>
          <Field label={t.hr.fldCategory}>
            <Select
              label={t.hr.fldCategory}
              value={form.category}
              onChange={(v) => setForm((f) => ({ ...f, category: v }))}
              clearable
              placeholder={t.hr.notRecorded}
              options={CATEGORIES.map((c) => ({ value: c, label: t.hr.categories[c] ?? c }))}
            />
          </Field>
          <Field label={t.hr.fldDepartment}>
            <Input value={form.department} onChange={set('department')} maxLength={80} />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t.hr.fldPhone}>
              <Input value={form.phone} onChange={set('phone')} inputMode="tel" maxLength={32} />
            </Field>
            <Field label={t.hr.fldJoined} htmlFor="staff-joined-on">
              <DatePicker
                id="staff-joined-on"
                label={t.hr.fldJoined}
                value={form.joinedOn}
                onChange={(day) => setForm((f) => ({ ...f, joinedOn: day }))}
              />
            </Field>
          </div>
          <Field label={t.hr.fldEmail}>
            <Input type="email" value={form.email} onChange={set('email')} maxLength={160} />
          </Field>

          {error ? (
            <p className="m-0 text-body text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.hr.cancel}
            </Button>
            <Button type="submit" disabled={!ready || busy}>
              {busy ? t.hr.saving : t.hr.save}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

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
            <Field label={t.hr.markLeftOn} htmlFor="staff-left-on">
              <DatePicker id="staff-left-on" label={t.hr.markLeftOn} value={leftOn} onChange={setLeftOn} />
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
