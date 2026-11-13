import { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { StudentDeleteError } from './students.source.js';
import type { StudentHistoryCount, StudentSource } from './students.source.js';

/**
 * Delete a student entered by mistake (S4-WEB-77, S4-API-83).
 *
 * Modelled on the staff delete dialog: a reason is required and the server
 * decides. A student with any history is never deleted; the 409 says what
 * exists and the way out is "Withdraw instead", which is the status field on
 * the edit form - the existing flow, not a second one.
 */
export interface DeleteTarget {
  id: string;
  fullName: string;
  admissionNo: string;
}

/** The sentence for a refusal that is not the history one. */
export function deleteFailureText(t: Strings, error: unknown): string {
  if (error instanceof StudentDeleteError) {
    if (error.status === 403) return t.students.deleteForbidden;
    // The server's own sentence when it wrote one (a 400 about the reason).
    if (error.status === 400 && error.message) return error.message;
  }
  return t.students.deleteFailed;
}

/** "12 attendance marks", in the school's language where the kind is known. */
export function historyLines(t: Strings, history: StudentHistoryCount[]): string[] {
  return history.map((h) =>
    t.students.historyLine(h.count, t.students.historyKinds[h.kind] ?? h.kind),
  );
}

export interface DeleteStudentBodyProps {
  t: Strings;
  student: DeleteTarget;
  reason: string;
  onReason: (reason: string) => void;
  error: string | null;
  history: StudentHistoryCount[] | null;
}

/** The middle of the dialog, apart from the frame so it can be rendered on its own. */
export function DeleteStudentBody({ t, student, reason, onReason, error, history }: DeleteStudentBodyProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6" data-part="delete-student-body">
      <p className="m-0 text-body font-semibold text-foreground">
        {student.fullName} · {student.admissionNo}
      </p>
      {history ? (
        <div role="alert" data-part="student-history">
          <p className="m-0 mb-2 text-body font-semibold text-destructive">{t.students.historyTitle}</p>
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-body text-foreground">
            {historyLines(t, history).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : (
        <Field label={t.students.deleteReason}>
          <Textarea
            rows={3}
            value={reason}
            onChange={(e) => onReason(e.target.value)}
            maxLength={500}
            autoFocus
            required
          />
        </Field>
      )}
      {error ? (
        <p className="m-0 text-body text-destructive" role="alert" data-part="delete-student-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function DeleteStudentDialog({
  student,
  source,
  onClose,
  onDeleted,
  onWithdraw,
}: {
  student: DeleteTarget | null;
  source: Pick<StudentSource, 'remove'>;
  onClose: () => void;
  /** The student is gone; the screen reloads and says so. */
  onDeleted: (student: DeleteTarget) => void;
  /** Withdraw instead: opens the edit form, where the status lives. */
  onWithdraw: (student: DeleteTarget) => void;
}) {
  const t = useStrings();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<StudentHistoryCount[] | null>(null);

  useEffect(() => {
    if (student) {
      setReason('');
      setError(null);
      setHistory(null);
      setBusy(false);
    }
  }, [student]);

  const ready = reason.trim().length >= 3;

  const submit = () => {
    if (!student || !ready || busy) return;
    setBusy(true);
    setError(null);
    source
      .remove(student.id, reason.trim())
      .then(() => {
        setBusy(false);
        onDeleted(student);
      })
      .catch((err: unknown) => {
        setBusy(false);
        if (err instanceof StudentDeleteError && err.status === 409 && err.history) {
          setHistory(err.history);
          return;
        }
        setError(deleteFailureText(t, err));
      });
  };

  return (
    <Dialog open={student !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[min(90vh,820px)] w-[calc(100vw-2rem)] max-w-md flex-col gap-0 overflow-hidden p-0"
        data-dialog="delete-student"
      >
        {student ? (
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
              <DialogTitle className="text-[20px] font-extrabold tracking-tight">
                {t.students.deleteTitle(student.fullName)}
              </DialogTitle>
              <DialogDescription>{t.students.deleteBody(student.admissionNo)}</DialogDescription>
            </DialogHeader>
            <DeleteStudentBody
              t={t}
              student={student}
              reason={reason}
              onReason={setReason}
              error={error}
              history={history}
            />
            <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-border bg-card px-6 py-4">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t.students.cancel}
              </Button>
              {history ? (
                <Button type="button" onClick={() => onWithdraw(student)}>
                  {t.students.withdrawInstead}
                </Button>
              ) : (
                <Button type="submit" variant="destructive" disabled={!ready || busy}>
                  {busy ? t.students.deleting : t.students.deleteConfirm}
                </Button>
              )}
            </footer>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
