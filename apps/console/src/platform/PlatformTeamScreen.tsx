import { ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, Field, Input, Skeleton, Textarea } from '../ui/index.js';
import { FormDialog, FormFrame } from './FormDialog.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { day } from './PlatformTenantsScreen.js';
import { TeamError } from './team.source.js';
import type { InvitedMember, Team, TeamMember, TeamRoleKey, TeamSource } from './team.source.js';

/**
 * The platform team (owner, 2026-11-01, S4-PLT-15): who works on the
 * platform, which platform roles each holds, when they last signed in, and
 * whether they can. Add someone with roles (their temporary password shown
 * once), change a member's roles, or disable them - their sessions end at
 * once - with a reason. Your own access is not yours to change here.
 */
export interface PlatformTeamScreenProps {
  source: TeamSource;
}

const ROLE_TONES: Record<string, string> = {
  platform_operator: 'bg-[#E0EAFF] text-[#1D4ED8]',
  lms_operator: 'bg-[#F3E8FF] text-[#7E22CE]',
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

export function PlatformTeamScreen({ source }: PlatformTeamScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [team, setTeam] = useState<Team | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [invited, setInvited] = useState<InvitedMember | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .list()
      .then((list) => {
        if (mine === token.current) setTeam(list);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof TeamError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  const s = t.platformTeam;
  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: s.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? s.offline : s.failed, wrote: 'nothing', traceId: `platform-team-${failure}`, onRetry: load }
        : team === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  const active = team?.members.filter((m) => m.status !== 'disabled').length ?? 0;

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="platform-team">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{s.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{s.lead}</p>
        </span>
        <span className="flex items-center gap-3">
          {team ? (
            <span className="text-meta text-muted-foreground" data-part="counts">
              {s.counts(active, team.members.length - active)}
            </span>
          ) : null}
          <Button data-part="add-member" onClick={() => setAdding(true)}>
            {s.add}
          </Button>
        </span>
      </header>
      {message ? (
        <p className="m-0 rounded-2xl bg-[#EEF2FF] px-4 py-3 text-body text-[#3730A3]" role="status" data-part="team-message">
          {message}
        </p>
      ) : null}
      <Screen
        status={status}
        skeleton={
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true" data-skeleton="platform-team">
            {[0, 1, 2].map((i) => (
              <Card key={i} pad="default">
                <Skeleton style={{ width: '60%', height: 22 }} />
              </Card>
            ))}
          </div>
        }
      >
        {team ? (
          <div className="flex flex-col gap-4">
            <AnimatePresence initial={false}>
              {/* The one-time password is a result, not a form: it stays on the page. */}
              {invited ? (
                <motion.div key="invited" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                  <Invited invited={invited} t={t} onDone={() => setInvited(null)} />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <FormDialog open={adding} onClose={() => setAdding(false)} name="invite" width={640}>
              <InviteForm
                source={source}
                roles={team.roles}
                t={t}
                onCancel={() => setAdding(false)}
                onInvited={(made) => {
                  setAdding(false);
                  setInvited(made);
                  load();
                }}
              />
            </FormDialog>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {team.members.map((m) => (
                <MemberCard
                  key={m.id}
                  member={m}
                  roles={team.roles}
                  source={source}
                  t={t}
                  onChanged={(said) => {
                    setMessage(said);
                    load();
                  }}
                />
              ))}
            </div>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

function RolePicker({
  roles,
  picked,
  onToggle,
  t,
}: {
  roles: Team['roles'];
  picked: readonly string[];
  onToggle: (key: TeamRoleKey) => void;
  t: Strings;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label={t.platformTeam.roles}>
      {roles.map((r) => {
        const on = picked.includes(r.key);
        return (
          <label
            key={r.key}
            className={cn(
              'flex cursor-pointer flex-col gap-1 rounded-2xl border-2 p-3 transition-colors',
              on ? 'border-[#0A66FF] bg-[#F5F9FF]' : 'border-border bg-card hover:border-[#93C5FD]',
            )}
          >
            <span className="flex items-center gap-2 text-body font-semibold text-foreground">
              <input type="checkbox" checked={on} data-role={r.key} onChange={() => onToggle(r.key as TeamRoleKey)} />
              {r.name}
            </span>
            <span className="text-meta text-muted-foreground">{t.platformTeam.roleText[r.key as TeamRoleKey] ?? ''}</span>
          </label>
        );
      })}
    </div>
  );
}

function InviteForm({
  source,
  roles,
  t,
  onCancel,
  onInvited,
}: {
  source: TeamSource;
  roles: Team['roles'];
  t: Strings;
  onCancel: () => void;
  onInvited: (made: InvitedMember) => void;
}) {
  const s = t.platformTeam;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [picked, setPicked] = useState<TeamRoleKey[]>(['platform_operator']);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const submit = async () => {
    if (name.trim().length < 2) return setRefused(s.problems.name);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setRefused(s.problems.email);
    const tel = phone.replace(/[\s-]/g, '');
    if (tel && !/^\+[1-9][0-9]{7,14}$/.test(tel)) return setRefused(s.problems.phone);
    if (picked.length === 0) return setRefused(s.pickRole);
    if (isOffline()) return setRefused(s.offline);
    setBusy(true);
    setRefused(null);
    try {
      onInvited(await source.invite({ name: name.trim(), email: email.trim(), roles: picked, ...(tel ? { phone: tel } : {}) }));
    } catch (error) {
      setRefused(error instanceof TeamError && error.status === 409 ? s.taken : error instanceof TeamError && error.status === 0 ? s.offline : s.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormFrame
      form="invite"
      title={s.formTitle}
      description={s.passwordOnce}
      refused={refused}
      actions={
        <>
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            {s.cancel}
          </Button>
          <Button disabled={busy} className="font-bold" data-part="invite" onClick={() => void submit()}>
            {busy ? s.inviting : s.invite}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={s.name}>
          <Input value={name} maxLength={120} data-field="name" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={s.email}>
          <Input type="email" value={email} maxLength={200} data-field="email" onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={s.phone} hint={s.phoneHint}>
          <Input value={phone} inputMode="tel" maxLength={16} data-field="phone" onChange={(e) => setPhone(e.target.value)} />
        </Field>
      </div>
      <RolePicker
        roles={roles}
        picked={picked}
        t={t}
        onToggle={(k) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))}
      />
    </FormFrame>
  );
}

function Invited({ invited, t, onDone }: { invited: InvitedMember; t: Strings; onDone: () => void }) {
  const s = t.platformTeam;
  const [copied, setCopied] = useState(false);
  return (
    <div
      className="relative flex flex-col gap-3 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#16A34A] via-[#15803D] to-[#065F46] p-6 text-white"
      role="status"
      data-part="invited"
    >
      <span className="text-[20px] font-extrabold">{s.invited(invited.member.name)}</span>
      <span className="text-body text-white/80">{s.passwordOnce}</span>
      <span className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/15 px-4 py-3">
        <span className="flex flex-col">
          <span className="text-meta text-white/70">{invited.member.email}</span>
          <span className="font-mono text-[17px] font-bold tracking-wide" data-part="invited-password">
            {invited.temporaryPassword}
          </span>
        </span>
        <button
          type="button"
          className="rounded-full border-0 bg-white px-3 py-1 text-meta font-semibold text-[#15803D]"
          onClick={() => void navigator.clipboard?.writeText(invited.temporaryPassword).then(() => setCopied(true), () => undefined)}
        >
          {copied ? s.copied : s.copy}
        </button>
      </span>
      <button type="button" className="w-fit rounded-full border border-white/60 bg-transparent px-4 py-2 text-meta font-semibold text-white" onClick={onDone}>
        {s.done}
      </button>
    </div>
  );
}

function MemberCard({
  member,
  roles,
  source,
  t,
  onChanged,
}: {
  member: TeamMember;
  roles: Team['roles'];
  source: TeamSource;
  t: Strings;
  onChanged: (said: string) => void;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const s = t.platformTeam;
  const [mode, setMode] = useState<'view' | 'roles' | 'status' | 'twoFactor'>('view');
  const [picked, setPicked] = useState<TeamRoleKey[]>(member.roles as TeamRoleKey[]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const disabled = member.status === 'disabled';

  const open = (next: 'roles' | 'status' | 'twoFactor') => {
    setRefused(null);
    setReason('');
    setPicked(member.roles as TeamRoleKey[]);
    setMode(next);
  };

  const run = async (act: () => Promise<unknown>, said: string) => {
    if (isOffline()) return setRefused(s.offline);
    setBusy(true);
    setRefused(null);
    try {
      await act();
      setMode('view');
      setReason('');
      onChanged(said);
    } catch (error) {
      if (error instanceof TeamError && error.status === 409) onChanged(s.stale);
      else setRefused(error instanceof TeamError && error.status === 422 ? s.yourself : s.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      className={cn(
        'flex flex-col gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]',
        disabled && 'opacity-75',
      )}
      data-member={member.id}
    >
      <header className="flex items-center gap-3">
        <span
          className={cn(
            'flex size-12 flex-none items-center justify-center rounded-2xl text-[17px] font-extrabold text-white',
            disabled ? 'bg-[#94A3B8]' : 'bg-gradient-to-br from-[#38BDF8] to-[#0A66FF]',
          )}
          aria-hidden="true"
        >
          {initials(member.name)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2 text-[16px] font-bold text-foreground">
            <span className="truncate">{member.name}</span>
            {member.isYou ? <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-meta font-semibold text-[#92400E]">{s.you}</span> : null}
          </span>
          <span className="truncate text-meta text-muted-foreground">{member.email ?? member.phone}</span>
        </span>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-meta font-bold',
            disabled ? 'bg-[#FFE4E6] text-[#BE123C]' : 'bg-[#DCFCE7] text-[#15803D]',
          )}
          data-part="member-status"
        >
          <span aria-hidden="true" className={cn('size-1.5 rounded-full', disabled ? 'bg-[#E11D48]' : 'bg-[#16A34A]')} />
          {s.status[member.status]}
        </span>
      </header>

      <span
        className={cn(
          'inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-meta font-semibold',
          member.twoFactor ? 'bg-[var(--cos-tint-green-bg)] text-[var(--cos-tint-green-ink)]' : 'bg-[var(--cos-tint-amber-bg)] text-[var(--cos-tint-amber-ink)]',
        )}
        data-part="member-two-factor"
      >
        <ShieldCheck className="size-3.5" aria-hidden="true" />
        {member.twoFactor ? s.twoFactorOn : s.twoFactorOff}
      </span>

      <span className="flex flex-wrap gap-1.5" data-part="member-roles">
        {member.roles.map((r) => (
          <span key={r} className={cn('rounded-full px-2.5 py-1 text-meta font-semibold', ROLE_TONES[r] ?? 'bg-muted text-foreground')}>
            {roles.find((x) => x.key === r)?.name ?? r}
          </span>
        ))}
      </span>

      <dl className="m-0 grid grid-cols-2 gap-3 rounded-2xl bg-[#F6F8FC] p-3 text-meta">
        <span className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{s.joined('').trim()}</dt>
          <dd className="m-0 font-semibold text-foreground">{day(member.joinedAt, locale)}</dd>
        </span>
        <span className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{s.lastSignIn('').trim()}</dt>
          <dd className="m-0 font-semibold text-foreground">{member.lastSignInAt ? day(member.lastSignInAt, locale) : s.neverSignedIn}</dd>
        </span>
      </dl>

      {member.isYou ? null : (
        <span className="mt-auto flex flex-wrap gap-2 border-t border-dashed border-border pt-4">
          {!disabled ? (
            <Button size="sm" variant="secondary" data-part="edit-roles" onClick={() => open('roles')}>
              {s.editRoles}
            </Button>
          ) : null}
          <Button size="sm" variant={disabled ? 'default' : 'ghost'} data-part="toggle-status" onClick={() => open('status')}>
            {disabled ? s.enable : s.disable}
          </Button>
          {member.twoFactor ? (
            <Button size="sm" variant="ghost" data-part="reset-two-factor" onClick={() => open('twoFactor')}>
              {s.resetTwoFactor}
            </Button>
          ) : null}
        </span>
      )}

      {/* Each change opens in a dialog over the page, not under the card (S4-PLT-65). */}
      <FormDialog open={mode === 'roles'} onClose={() => setMode('view')} name="member-roles" width={560}>
        <FormFrame
          form="member-roles"
          attrs={{ 'data-member': member.id }}
          title={s.editRoles}
          description={member.name}
          refused={refused}
          actions={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setMode('view')}>
                {s.cancel}
              </Button>
              <Button
                disabled={busy}
                className="font-bold"
                data-part="save-roles"
                onClick={() => (picked.length === 0 ? setRefused(s.pickRole) : void run(() => source.setRoles(member.id, picked), s.saved(member.name)))}
              >
                {s.saveRoles}
              </Button>
            </>
          }
        >
          <RolePicker roles={roles} picked={picked} t={t} onToggle={(k) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))} />
        </FormFrame>
      </FormDialog>
      <FormDialog open={mode === 'status'} onClose={() => setMode('view')} name="member-status" width={520}>
        <FormFrame
          form="member-status"
          attrs={{ 'data-member': member.id }}
          title={disabled ? s.enable : s.disable}
          description={member.name}
          refused={refused}
          actions={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setMode('view')}>
                {s.cancel}
              </Button>
              <Button
                variant={disabled ? 'default' : 'destructive'}
                disabled={busy}
                className="font-bold"
                data-part="confirm-status"
                onClick={() =>
                  reason.trim().length < 3
                    ? setRefused(s.reasonShort)
                    : void run(
                        () => source.setStatus(member.id, disabled ? 'active' : 'disabled', reason.trim()),
                        disabled ? s.enabledSaid(member.name) : s.disabledSaid(member.name),
                      )
                }
              >
                {disabled ? s.enable : s.disable}
              </Button>
            </>
          }
        >
          <Field label={s.reason}>
            <Textarea rows={3} maxLength={500} value={reason} data-field="member-reason" onChange={(e) => setReason(e.target.value)} />
          </Field>
        </FormFrame>
      </FormDialog>
      <FormDialog open={mode === 'twoFactor'} onClose={() => setMode('view')} name="member-two-factor" width={520}>
        <FormFrame
          form="member-two-factor"
          attrs={{ 'data-member': member.id }}
          title={s.resetTwoFactor}
          description={s.resetTwoFactorLead}
          refused={refused}
          actions={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setMode('view')}>
                {s.cancel}
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                className="font-bold"
                data-part="confirm-reset"
                onClick={() =>
                  reason.trim().length < 3
                    ? setRefused(s.reasonShort)
                    : void run(() => source.resetTwoFactor(member.id, reason.trim()), s.resetTwoFactorSaid(member.name))
                }
              >
                {s.resetTwoFactor}
              </Button>
            </>
          }
        >
          <Field label={s.reason}>
            <Textarea rows={3} maxLength={500} value={reason} data-field="reset-reason" onChange={(e) => setReason(e.target.value)} />
          </Field>
        </FormFrame>
      </FormDialog>
    </article>
  );
}
