import { useCallback, useEffect, useRef, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { Screen, Skeleton } from '../components/index.js';
import type { ScreenStatus } from '../components/index.js';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { StaffError } from './staff.source.js';
import type { StaffLogin, StaffMember, StaffSource } from './staff.source.js';

/**
 * "App login phone", for one member of staff.
 *
 * The teacher app signs in by phone, and the staff users a school already had
 * were made with an email and no number - so nobody could sign in to it.
 * This sets the number on their login, or makes a login for somebody who has
 * none. Roles stay on the Roles screen: a phone is how somebody proves who
 * they are, not what they may do.
 */
export interface StaffLoginPhoneProps {
  source: StaffSource;
  staff: Pick<StaffMember, 'id' | 'fullName'>;
  roles: readonly string[];
  onClose: () => void;
  /** Called after a save, so the register can show the new number. */
  onSaved: () => void;
}

export function StaffLoginPhone({ source, staff, roles, onClose, onSaved }: StaffLoginPhoneProps) {
  const t = useStrings();
  const [login, setLogin] = useState<StaffLogin | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [phone, setPhone] = useState('');
  const [sendWelcome, setSendWelcome] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .login(staff.id)
      .then((found) => {
        if (mine !== token.current) return;
        setLogin(found);
        setPhone(found.phone ?? '');
      })
      .catch((reason: unknown) => {
        if (mine !== token.current) return;
        setLogin(null);
        setFailure(reason instanceof StaffError ? reason.status : 0);
      });
  }, [source, staff.id]);

  useEffect(load, [load]);

  const save = () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    source
      .setLoginPhone(staff.id, phone.trim(), sendWelcome)
      .then((saved) => {
        setLogin(saved);
        setPhone(saved.phone ?? '');
        setNotice(t.appAccess.staffSaved(saved.phone ?? ''));
        onSaved();
      })
      .catch((reason: unknown) => {
        const message = reason instanceof StaffError && reason.status !== 0 ? reason.message : '';
        setError(message ? t.appAccess.refused(message) : t.appAccess.refusedPlain);
      })
      .finally(() => setBusy(false));
  };

  const status = staffLoginStatus({
    t,
    login,
    failure,
    offline: isOffline(),
    roles,
    onRetry: load,
    onSet: () => document.getElementById(PHONE_INPUT)?.focus(),
  });

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Smartphone className="size-4" aria-hidden="true" />
            {t.appAccess.staffTitle}
          </DialogTitle>
          <DialogDescription>{t.appAccess.staffLead(staff.fullName)}</DialogDescription>
        </DialogHeader>

        <Screen status={status} skeleton={<Skeleton height={36} />}>
          {login?.phone ? (
            <p className="m-0 text-meta text-muted-foreground">{t.appAccess.staffCurrent(login.phone)}</p>
          ) : null}
        </Screen>

        {status.kind === 'ready' || status.kind === 'empty' ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (phone.trim() && !busy) save();
            }}
          >
            <Field label={t.appAccess.phone} hint={t.appAccess.phoneHint}>
              <Input id={PHONE_INPUT} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" />
            </Field>
            <label className="flex items-center gap-2 text-body">
              <input type="checkbox" checked={sendWelcome} onChange={(e) => setSendWelcome(e.target.checked)} />
              {t.appAccess.sendWelcome}
            </label>
            {notice ? (
              <p className="m-0 text-body" role="status">
                {notice}
              </p>
            ) : null}
            {error ? (
              <p className="m-0 text-body text-destructive" role="alert">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                {t.appAccess.close}
              </Button>
              <Button type="submit" disabled={busy || !phone.trim()}>
                {busy ? t.appAccess.saving : t.appAccess.staffSave}
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The five states, for one person's login. Exported so each can be held in a test.
 *
 * Empty is somebody with no login at all, and its action is the form below
 * it rather than a button that opens one: the form is already there.
 */
export function staffLoginStatus({
  t,
  login,
  failure,
  offline,
  roles,
  onRetry,
  onSet,
}: {
  t: Strings;
  login: StaffLogin | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
  onSet?: (() => void) | undefined;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.appAccess.staffModule, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.appAccess.offline : t.appAccess.staffLoadFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!login) return { kind: 'loading' };
  if (!login.phone) {
    return { kind: 'empty', what: t.appAccess.staffNone, action: t.appAccess.staffSet, onAction: onSet };
  }
  return { kind: 'ready' };
}

const PHONE_INPUT = 'staff-login-phone';

/** `=== false`: a renderer with no browser is not offline. */
function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}
