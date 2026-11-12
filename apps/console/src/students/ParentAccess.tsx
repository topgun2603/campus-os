import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Send, Smartphone, Trash2 } from 'lucide-react';
import { Screen, SkeletonRow } from '../components/index.js';
import type { ScreenStatus } from '../components/index.js';
import { Badge, Button, Field, Hint, Input } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { FormDialog } from '../ui/form-dialog.js';
import { GuardianError } from './guardians.source.js';
import type {
  GuardianAccess,
  GuardianAccessList,
  GuardianDraft,
  GuardianSource,
  WelcomeOutcome,
} from './guardians.source.js';

/**
 * "Parent app access", on the student's page.
 *
 * Until this, the only way a parent could sign in to the parent app was to be
 * in the demo seed. A school types guardians' names and numbers into the
 * admission form and nothing turned them into a login; this does, one
 * guardian at a time, prefilled from that form so nobody types a number twice.
 *
 * Offered to everybody who can open the page and refused by the server, like
 * every other write in the console: whether somebody may give access is a row
 * on role_grant, not something this file decides.
 */
export interface ParentAccessProps {
  source: GuardianSource;
  studentId: string;
}

export function ParentAccess({ source, studentId }: ParentAccessProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [listed, setListed] = useState<GuardianAccessList | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .list(studentId)
      .then((result) => {
        if (mine === token.current) setListed(result);
      })
      .catch((reason: unknown) => {
        if (mine !== token.current) return;
        setListed(null);
        setFailure(reason instanceof GuardianError ? reason.status : 0);
      });
  }, [source, studentId]);

  useEffect(load, [load]);

  useEffect(() => {
    const up = () => setOffline(false);
    const down = () => setOffline(true);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  const refused = (reason: unknown) =>
    setError(writeRefusal(t, reason instanceof GuardianError ? reason.message : ''));

  const grant = (draft: GuardianDraft) => {
    setBusy('grant');
    setError(null);
    setNotice(null);
    source
      .grant(studentId, draft)
      .then((result) => {
        setAdding(false);
        setNotice(`${t.appAccess.granted(result.guardian.fullName)} ${welcomeLine(t, result.welcome)}`);
        load();
      })
      .catch(refused)
      .finally(() => setBusy(null));
  };

  const resend = (guardian: GuardianAccess) => {
    setBusy(`resend:${guardian.userId}`);
    setError(null);
    setNotice(null);
    source
      .resend(studentId, guardian.userId)
      .then((outcome) => setNotice(welcomeLine(t, outcome)))
      .catch(refused)
      .finally(() => setBusy(null));
  };

  const remove = (guardian: GuardianAccess) => {
    setBusy(`remove:${guardian.userId}`);
    setError(null);
    setNotice(null);
    source
      .remove(studentId, guardian.userId)
      .then((result) => {
        setNotice(
          [t.appAccess.removed(guardian.fullName), result.parentAccessRevoked ? t.appAccess.revoked : '']
            .filter(Boolean)
            .join(' '),
        );
        load();
      })
      .catch(refused)
      .finally(() => setBusy(null));
  };

  const status = parentAccessStatus({
    t,
    listed,
    failure,
    offline,
    roles: user.roles,
    onRetry: load,
    onAdd: () => setAdding(true),
  });

  return (
    <section className="flex max-w-xl flex-col gap-3" aria-label={t.appAccess.title}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="m-0 flex items-center gap-2 text-card-title font-semibold">
            <Smartphone className="size-4" aria-hidden="true" />
            {t.appAccess.title}
          </h2>
          <p className="m-0 text-meta text-muted-foreground">{t.appAccess.lead}</p>
        </div>
        {status.kind === 'ready' && !adding ? (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus />
            {t.appAccess.add}
          </Button>
        ) : null}
      </header>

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

      <FormDialog
        open={adding && listed !== null}
        onClose={() => {
          setAdding(false);
          setError(null);
        }}
        name="parent-access"
        width={560}
        title={t.appAccess.add}
        description={t.formDialogs.parentAccessGrant}
      >
        {listed ? (
          <GrantForm
            t={t}
            suggested={listed.suggested ?? null}
            firstGuardian={listed.guardians.length === 0}
            busy={busy === 'grant'}
            onSubmit={grant}
            onCancel={() => {
              setAdding(false);
              setError(null);
            }}
          />
        ) : null}
      </FormDialog>

      <Screen
        status={status}
        skeleton={<GuardianSkeleton />}
        {...(offline && listed ? { offline: { since: new Date() } } : {})}
      >
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {(listed?.guardians ?? []).map((guardian) => (
            <GuardianRow
              key={guardian.userId}
              guardian={guardian}
              t={t}
              busy={busy}
              onResend={() => resend(guardian)}
              onRemove={() => remove(guardian)}
            />
          ))}
        </ul>
      </Screen>
    </section>
  );
}

/** Two rows, the shape of a guardian, so nothing shifts when they land. */
function GuardianSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <SkeletonRow />
      <SkeletonRow />
    </div>
  );
}

/** Which of the five states the section is in. Exported so each can be held in a test. */
export function parentAccessStatus({
  t,
  listed,
  failure,
  offline,
  roles,
  onRetry,
  onAdd,
}: {
  t: Strings;
  listed: GuardianAccessList | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
  onAdd: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return {
        kind: 'noPermission',
        module: t.appAccess.module,
        roles: [...roles],
        // The API records the refusal when it refuses.
        onRefused: () => undefined,
      };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.appAccess.offline : t.appAccess.loadFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!listed) return { kind: 'loading' };
  if (listed.guardians.length === 0) {
    return {
      kind: 'empty',
      what: t.appAccess.none,
      action: t.appAccess.add,
      onAction: onAdd,
      note: t.appAccess.noneLead,
    };
  }
  return { kind: 'ready' };
}

/** One guardian: who, how related, whether they have ever signed in, and the two things to do. */
export function GuardianRow({
  guardian,
  t,
  busy,
  onResend,
  onRemove,
}: {
  guardian: GuardianAccess;
  t: Strings;
  busy: string | null;
  onResend: () => void;
  onRemove: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const removing = busy === `remove:${guardian.userId}`;
  const resending = busy === `resend:${guardian.userId}`;

  return (
    <li className="flex flex-col gap-2 rounded-card border border-border bg-card px-3 py-2.5 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{guardian.fullName}</span>
        <span className="text-meta text-muted-foreground">{guardian.relationship}</span>
        {guardian.isPrimary ? <Badge tone="selected">{t.appAccess.primaryTag}</Badge> : null}
        <Badge tone={STATUS_TONE[guardian.appStatus]} data-status={guardian.appStatus}>
          {t.appAccess.status[guardian.appStatus]}
        </Badge>
        {guardian.hasParentRole ? null : <Badge tone="highRisk">{t.appAccess.noParentRole}</Badge>}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted-foreground">
        {guardian.phone ? <span className="font-mono">{guardian.phone}</span> : null}
        {guardian.lastSignInAt ? (
          <span>{t.appAccess.lastSignIn(new Date(guardian.lastSignInAt).toLocaleDateString('en-IN'))}</span>
        ) : null}
      </div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body">{t.appAccess.removeConfirm(guardian.fullName)}</span>
          <Button size="sm" variant="destructive" disabled={removing} onClick={onRemove}>
            {removing ? t.appAccess.removing : t.appAccess.remove}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            {t.appAccess.cancel}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={resending || guardian.appStatus === 'disabled' || !guardian.phone}
            onClick={onResend}
          >
            <Send />
            {resending ? t.appAccess.resending : t.appAccess.resend}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
            <Trash2 />
            {t.appAccess.remove}
          </Button>
        </div>
      )}
    </li>
  );
}

const STATUS_TONE = {
  invited: 'pending',
  signed_in: 'paid',
  disabled: 'skipped',
} as const;

/**
 * Adding a guardian, prefilled from the admission form when it named one.
 *
 * The first guardian is the primary contact unless somebody says otherwise -
 * the same default the server applies, shown so it is not a surprise.
 */
export function GrantForm({
  t,
  suggested,
  firstGuardian,
  busy,
  onSubmit,
  onCancel,
}: {
  t: Strings;
  suggested: GuardianAccessList['suggested'];
  firstGuardian: boolean;
  busy: boolean;
  onSubmit: (draft: GuardianDraft) => void;
  onCancel: () => void;
}) {
  const [fullName, setFullName] = useState(suggested?.fullName ?? '');
  const [phone, setPhone] = useState(suggested?.phone ?? '');
  const [relationship, setRelationship] = useState('');
  const [isPrimary, setPrimary] = useState(firstGuardian);
  const [sendWelcome, setSendWelcome] = useState(true);
  const ready = fullName.trim() !== '' && phone.trim() !== '' && relationship.trim() !== '';

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || busy) return;
        onSubmit({
          fullName: fullName.trim(),
          phone: phone.trim(),
          relationship: relationship.trim(),
          isPrimary,
          sendWelcome,
        });
      }}
    >
      {suggested ? <Hint>{t.appAccess.prefilled}</Hint> : null}
      <Field label={t.appAccess.name}>
        <Input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" />
      </Field>
      <Field label={t.appAccess.phone} hint={t.appAccess.phoneHint}>
        <Input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          inputMode="tel"
          autoComplete="off"
        />
      </Field>
      <Field label={t.appAccess.relationship}>
        <Input value={relationship} onChange={(e) => setRelationship(e.target.value)} autoComplete="off" />
      </Field>
      <label className="flex items-center gap-2 text-body">
        <input type="checkbox" checked={isPrimary} onChange={(e) => setPrimary(e.target.checked)} />
        {t.appAccess.primary}
      </label>
      <label className="flex items-center gap-2 text-body">
        <input type="checkbox" checked={sendWelcome} onChange={(e) => setSendWelcome(e.target.checked)} />
        {t.appAccess.sendWelcome}
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!ready || busy}>
          {busy ? t.appAccess.saving : t.appAccess.save}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t.appAccess.cancel}
        </Button>
      </div>
    </form>
  );
}

/** What happened to the welcome, in a sentence. A grant never fails because the SMS did. */
export function welcomeLine(t: Strings, outcome: WelcomeOutcome): string {
  switch (outcome.status) {
    case 'sent':
      return t.appAccess.welcome.sent;
    case 'failed':
      return t.appAccess.welcome.failed(outcome.reason ?? '');
    case 'not_sent':
      return t.appAccess.welcome.not_sent(outcome.reason ?? '');
    default:
      return t.appAccess.welcome.skipped;
  }
}

/** The server's own sentence where it sent one; nothing invented where it did not. */
export function writeRefusal(t: Strings, message: string): string {
  return message ? t.appAccess.refused(message) : t.appAccess.refusedPlain;
}

/** `=== false`: a renderer with no browser is not offline. */
function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}
