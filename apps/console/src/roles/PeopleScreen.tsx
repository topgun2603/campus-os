import { Check, KeyRound, Pencil, Plus, UserCheck, UserPlus, UserX, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Avatar,
  Button,
  Card,
  DateInput,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FilterPills,
  Input,
  SearchBox,
  Skeleton,
  Screen,
  tintWash,
  TINTS,
} from '../ui/index.js';
import type { ScreenStatus, Tint } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { day } from '../platform/PlatformTenantsScreen.js';
import { HandoverPanel } from './HandoverPanel.js';
import type { Handover } from './HandoverPanel.js';
import { ClearFilters, DateRange, DownloadButton, PageSteps } from './ListFilters.js';
import { PeopleError, rangeOf } from './people.source.js';
import type { ClassChoice, Grant, GrantableRole, PeopleSource, Person, PersonChanges, Reach } from './people.source.js';

/**
 * People and access (S4-WEB-61): everyone with a login at this school, the
 * roles each holds and where each applies; give a role, take one away, add a
 * login. Gated on roles_audit. Roles are rows the school authored, so nothing
 * here knows a role by name: the cards come from the API, and the API decides
 * which of them this person may hand on (`grantable`, `why`).
 */
export interface PeopleScreenProps {
  source: PeopleSource;
  /** Overrides the school-side roles_audit gate; the platform passes its own platform_tenants level. */
  mayWrite?: boolean;
  /**
   * Where the people being added sign in. The school side knows its own address
   * and code; the platform works inside another school, so it passes that
   * school's console address and code (blank while the code is not known).
   */
  signIn?: { address: string; code: string };
}

type T = Strings['people'];
type Mode = 'whole' | 'campus' | 'classes';

/** How many people a page holds; the first is the default. */
const SIZES = [25, 50, 100] as const;

/** A role keeps its colour wherever it is drawn: the same key, the same tint. */
const tintFor = (key: string): Tint => {
  let n = 0;
  for (const c of key) n = (n * 31 + c.charCodeAt(0)) % 997;
  return TINTS[n % TINTS.length]!;
};

/** The end date is the end of that day in India, as an instant. */
export const endOfDay = (d: string): string => new Date(`${d}T23:59:59+05:30`).toISOString();

/** What the API said, as a sentence. */
export function sayError(error: unknown, t: T): string {
  if (!(error instanceof PeopleError) || error.status === 0) return isOffline() || error instanceof PeopleError ? t.errors.offline : t.errors.generic;
  if (error.code in t.errors) return t.errors[error.code as keyof T['errors']];
  if (error.status === 404) return t.errors.gone;
  if (error.status === 422) return t.errors.bad_reach;
  if (error.status === 403) return t.errors.forbidden;
  return t.errors.generic;
}

export function reachText(grant: Grant, t: T): string {
  if (grant.classIds.length > 0) return t.classesCount(grant.classIds.length);
  if (grant.ownSections) return t.ownSections;
  return grant.campusName ?? t.wholeSchool;
}

export function PeopleScreen({ source, mayWrite: mayWriteProp, signIn }: PeopleScreenProps) {
  const t = useStrings().people;
  const locale = useLanguage()?.locale ?? 'en';
  const { user, school } = useTenant();
  const where = signIn ?? { address: typeof window === 'undefined' ? '' : window.location.origin, code: school.slug };
  // Reading is roles_audit R; giving and taking roles is W. Somebody who may only
  // read sees the list without the buttons the API would refuse.
  const level = useModules()?.modules.find((m) => m.key === 'roles_audit')?.level;
  const mayWrite = mayWriteProp ?? (level === undefined || level === 'W' || level === 'A');
  const g = useStrings().govList;
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [size, setSize] = useState<number>(SIZES[0]);
  // The cursor each page was fetched with: the first page has none, and
  // Previous pops, so going back never starts again from page one.
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [giving, setGiving] = useState<Person | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const [removing, setRemoving] = useState<{ person: Person; grant: Grant } | null>(null);
  const [resetting, setResetting] = useState<Person | null>(null);
  const [switching, setSwitching] = useState<{ person: Person; to: 'disable' | 'enable' } | null>(null);
  const token = useRef(0);

  const cursor = cursors[cursors.length - 1];
  const filtering = q.trim() !== '' || from !== '' || to !== '';

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .list({
        ...(q.trim() ? { q: q.trim() } : {}),
        ...rangeOf(from, to),
        ...(cursor ? { cursor } : {}),
        limit: size,
      })
      .then((page) => {
        if (mine !== token.current) return;
        setPeople(page.items);
        setNext(page.nextCursor);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof PeopleError ? error.status : 0);
      });
  }, [source, q, from, to, cursor, size]);

  // Typing is not a request per key; a page, a date or a size is immediate.
  const lastQ = useRef(q);
  useEffect(() => {
    const typed = lastQ.current !== q;
    lastQ.current = q;
    const timer = setTimeout(load, typed && q !== '' ? 200 : 0);
    return () => clearTimeout(timer);
  }, [load, q]);

  // Any filter starts again at the first page.
  const refilter = (change: () => void) => {
    change();
    setCursors([undefined]);
  };
  const clearFilters = () => refilter(() => {
    setQ('');
    setFrom('');
    setTo('');
  });
  const page = cursors.length;

  const changed = (said: string) => {
    setMessage(said);
    load();
  };

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: t.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? t.offline : t.failed, wrote: 'nothing', traceId: `people-${failure}`, onRetry: load }
        : people === null
          ? { kind: 'loading' }
          : people.length === 0 && !filtering && page === 1
            ? { kind: 'empty', what: t.emptyTitle, action: t.add, onAction: () => setAdding(true), note: t.emptyLine }
            : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-5" data-screen="people">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{t.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{t.lead}</p>
        </span>
        {mayWrite ? (
          <Button size="lg" data-part="add-login" onClick={() => setAdding(true)}>
            <UserPlus aria-hidden="true" />
            {t.add}
          </Button>
        ) : null}
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-[20px] border border-border bg-card p-3" data-part="people-toolbar">
        <SearchBox value={q} onChange={(v) => refilter(() => setQ(v))} label={t.search} />
        <DateRange
          idPrefix="people"
          from={from}
          to={to}
          locale={locale}
          onChange={(r) => refilter(() => { setFrom(r.from); setTo(r.to); })}
        />
        <span className="flex flex-none items-center gap-2">
          <span className="text-meta font-medium text-muted-foreground" aria-hidden="true">{g.perPage}</span>
          <FilterPills
            label={g.perPage}
            attr="data-page-size"
            value={String(size)}
            onChange={(v) => refilter(() => setSize(Number(v)))}
            options={SIZES.map((n) => ({ key: String(n), label: String(n) }))}
          />
        </span>
        <DownloadButton run={() => source.exportCsv({ ...(q.trim() ? { q: q.trim() } : {}), ...rangeOf(from, to) })} />
      </div>

      {message ? (
        <motion.p
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="m-0 flex items-center gap-2 rounded-2xl bg-[var(--cos-tint-green-bg)] px-4 py-3 text-body text-[var(--cos-tint-green-ink)]"
          role="status"
          data-part="people-message"
        >
          <Check className="size-4 shrink-0" aria-hidden="true" />
          {message}
        </motion.p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-3" aria-hidden="true" data-skeleton="people">
            {[0, 1, 2, 3].map((i) => (
              <Card key={i} pad="default" className="flex items-center gap-4">
                <Skeleton style={{ width: 40, height: 40, borderRadius: 999 }} />
                <span className="flex flex-1 flex-col gap-2">
                  <Skeleton style={{ width: '30%', height: 16 }} />
                  <Skeleton style={{ width: '50%', height: 14 }} />
                </span>
                <Skeleton style={{ width: 96, height: 32, borderRadius: 999 }} />
              </Card>
            ))}
          </div>
        }
      >
        {people ? (
          people.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center" data-part="no-match">
              <p className="m-0 text-body text-muted-foreground">
                {q.trim() && !from && !to ? t.noMatch(q.trim()) : g.nothingInRange}
              </p>
              {filtering ? <ClearFilters onClear={clearFilters} /> : null}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <ul className="m-0 flex list-none flex-col gap-3 p-0" data-part="people-list">
                <AnimatePresence initial={false}>
                  {people.map((p) => (
                    <motion.li
                      key={p.userId}
                      layout="position"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.18 }}
                      data-person={p.userId}
                    >
                      <PersonCard
                        person={p}
                        t={t}
                        locale={locale}
                        onGive={mayWrite ? () => setGiving(p) : undefined}
                        onEdit={mayWrite ? () => setEditing(p) : undefined}
                        onRemove={mayWrite ? (grant) => setRemoving({ person: p, grant }) : undefined}
                        // Never on your own card: the API refuses both, and a button that cannot work is noise.
                        onReset={mayWrite && p.userId !== user.id && p.status !== 'disabled' ? () => setResetting(p) : undefined}
                        onDisable={mayWrite && p.userId !== user.id && p.status !== 'disabled' ? () => setSwitching({ person: p, to: 'disable' }) : undefined}
                        onEnable={mayWrite && p.userId !== user.id && p.status === 'disabled' ? () => setSwitching({ person: p, to: 'enable' }) : undefined}
                      />
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
              {page > 1 || next ? (
                <div className="self-center">
                  <PageSteps
                    page={page}
                    hasPrevious={page > 1}
                    hasNext={next !== null}
                    onPrevious={() => setCursors((c) => c.slice(0, -1))}
                    onNext={() => next && setCursors((c) => [...c, next])}
                  />
                </div>
              ) : null}
            </div>
          )
        ) : null}
      </Screen>

      <Dialog open={giving !== null} onOpenChange={(open) => (open ? undefined : setGiving(null))}>
        <DialogContent
          className="flex max-h-[min(90vh,820px)] w-[calc(100vw-2rem)] max-w-[760px] flex-col gap-0 overflow-hidden p-0"
          data-dialog="give-role"
        >
          {giving ? (
            <GiveRoleForm
              key={giving.userId}
              person={giving}
              source={source}
              t={t}
              onCancel={() => setGiving(null)}
              onDone={(said) => {
                setGiving(null);
                changed(said);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(open) => (open ? undefined : setEditing(null))}>
        <DialogContent
          className="flex max-h-[min(90vh,720px)] w-[calc(100vw-2rem)] max-w-[560px] flex-col gap-0 overflow-hidden p-0"
          data-dialog="edit-details"
        >
          {editing ? (
            <EditDetailsForm
              key={editing.userId}
              person={editing}
              source={source}
              t={t}
              onCancel={() => setEditing(null)}
              onGone={() => {
                setEditing(null);
                load();
              }}
              onDone={(said) => {
                setEditing(null);
                changed(said);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent
          className="flex max-h-[min(90vh,860px)] w-[calc(100vw-2rem)] max-w-[760px] flex-col gap-0 overflow-hidden p-0"
          data-dialog="add-login"
        >
          {adding ? (
            <AddLoginForm
              source={source}
              t={t}
              where={where}
              onCreated={changed}
              onCancel={() => setAdding(false)}
              onDone={(said) => {
                setAdding(false);
                changed(said);
              }}
              onExisting={(userId) => {
                setAdding(false);
                const found = people?.find((p) => p.userId === userId);
                if (found) setGiving(found);
                else load();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={resetting !== null} onOpenChange={(open) => (open ? undefined : setResetting(null))}>
        <DialogContent
          className="flex max-h-[min(90vh,720px)] w-[calc(100vw-2rem)] max-w-[560px] flex-col gap-0 overflow-hidden p-0"
          data-dialog="reset-password"
        >
          {resetting ? (
            <ResetPasswordForm
              key={resetting.userId}
              person={resetting}
              source={source}
              t={t}
              where={where}
              onClose={() => setResetting(null)}
              onReset={(said) => changed(said)}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={switching !== null} onOpenChange={(open) => (open ? undefined : setSwitching(null))}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-[480px]" data-dialog="switch-login">
          {switching ? (
            <SwitchLoginForm
              key={`${switching.person.userId}-${switching.to}`}
              person={switching.person}
              to={switching.to}
              source={source}
              t={t}
              onCancel={() => setSwitching(null)}
              onDone={(said) => {
                setSwitching(null);
                changed(said);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={removing !== null} onOpenChange={(open) => (open ? undefined : setRemoving(null))}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-[480px]" data-dialog="remove-role">
          {removing ? (
            <RemoveForm
              key={removing.grant.id}
              person={removing.person}
              grant={removing.grant}
              source={source}
              t={t}
              onCancel={() => setRemoving(null)}
              onDone={(said) => {
                setRemoving(null);
                changed(said);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PersonCard({
  person,
  t,
  locale,
  onGive,
  onEdit,
  onRemove,
  onReset,
  onDisable,
  onEnable,
}: {
  person: Person;
  t: T;
  locale: string;
  onReset?: (() => void) | undefined;
  onDisable?: (() => void) | undefined;
  onEnable?: (() => void) | undefined;
  /** Absent for somebody who may only read: no button the API would refuse. */
  onGive?: (() => void) | undefined;
  onEdit?: (() => void) | undefined;
  onRemove?: ((grant: Grant) => void) | undefined;
}) {
  const contact = [person.phone, person.email].filter(Boolean).join(' · ');
  return (
    <Card
      pad="default"
      className={cn('flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4', person.status === 'disabled' && 'bg-muted/60')}
      data-status={person.status}
    >
      <span className={cn('flex min-w-0 flex-1 items-center gap-3', person.status === 'disabled' && 'opacity-70')}>
        <Avatar name={person.name} size="lg" />
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-2">
            <strong className="truncate text-card-title" data-part="person-name">
              {person.name}
            </strong>
            {person.status === 'disabled' ? (
              <span className="rounded-chip bg-muted px-2 py-0.5 text-meta font-semibold text-muted-foreground" data-part="disabled-badge" title={t.disabledNote}>
                {t.disabled}
              </span>
            ) : null}
          </span>
          {contact ? <span className="truncate text-meta text-muted-foreground">{contact}</span> : null}
          <span className={cn('text-meta', person.lastSignInAt ? 'text-muted-foreground' : 'text-muted-foreground/70')} data-part="last-sign-in">
            {person.lastSignInAt ? t.lastSignIn(day(person.lastSignInAt, locale)) : t.neverSignedIn}
          </span>
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2" data-part="grants">
        {person.grants.length === 0 ? <span className="text-meta text-muted-foreground">{t.noRoles}</span> : null}
        {person.grants.map((g) => (
          <span
            key={g.id}
            className={cn(tintWash({ tint: tintFor(g.roleKey) }), 'inline-flex items-center gap-1 rounded-chip py-1 pl-2.5 pr-1 text-meta font-semibold')}
            data-grant={g.id}
          >
            <span>{g.roleName}</span>
            <span className="font-normal opacity-80" data-part="reach">
              · {reachText(g, t)}
              {g.validUntil ? ` · ${t.until(day(g.validUntil, locale))}` : ''}
            </span>
            {onRemove ? (
              <button
                type="button"
                className="grid size-5 place-items-center rounded-full hover:bg-black/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                aria-label={t.removeRole(g.roleName)}
                data-part="remove-grant"
                onClick={() => onRemove(g)}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </span>
        ))}
      </span>
      {onGive || onEdit || onReset || onDisable || onEnable ? (
        <span className="flex flex-none flex-wrap items-center gap-2">
          {onEnable ? (
            <Button variant="default" size="sm" data-part="enable-login" onClick={onEnable}>
              <UserCheck aria-hidden="true" />
              {t.enableLogin}
            </Button>
          ) : null}
          {onEdit ? (
            <Button variant="ghost" size="sm" data-part="edit-details" onClick={onEdit}>
              <Pencil aria-hidden="true" />
              {t.editDetails}
            </Button>
          ) : null}
          {onGive ? (
            <Button variant="outline" size="sm" data-part="give-role" onClick={onGive}>
              <Plus aria-hidden="true" />
              {t.giveRole}
            </Button>
          ) : null}
          {/*
            Plain buttons, not a menu: a dialog opened from a Radix menu item
            fights the closing menu for focus. Each opens its own confirm dialog.
          */}
          {onReset ? (
            <Button variant="ghost" size="sm" data-part="reset-password" aria-label={`${t.resetPassword}: ${person.name}`} onClick={onReset}>
              <KeyRound aria-hidden="true" />
              {t.resetPassword}
            </Button>
          ) : null}
          {onDisable ? (
            <Button variant="ghost" size="sm" className="text-destructive" data-part="disable-login" aria-label={`${t.disableLogin}: ${person.name}`} onClick={onDisable}>
              <UserX aria-hidden="true" />
              {t.disableLogin}
            </Button>
          ) : null}
        </span>
      ) : null}
    </Card>
  );
}

/** Roles as selectable cards; one the API will not let this person hand on is disabled and says why. */
function RoleCards({
  roles,
  value,
  onChange,
  t,
  group,
}: {
  roles: GrantableRole[] | null;
  value: string | null;
  onChange: (id: string | null) => void;
  t: T;
  group: string;
}) {
  if (roles === null) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-busy="true" aria-label={t.rolesLoading}>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} style={{ height: 76, borderRadius: 16 }} />
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label={group} data-part="role-cards">
      {roles.map((r) => {
        const selected = value === r.id;
        return (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-disabled={!r.grantable}
            disabled={!r.grantable}
            data-role-card={r.key}
            onClick={() => onChange(selected ? null : r.id)}
            className={cn(
              // Each role in the colour its chips wear on the list; the choice a
              // solid ring and a filled tick, focus only a dashed outline, since
              // the dialog focuses the first card on opening.
              'relative flex items-start gap-3 rounded-2xl border bg-card p-4 text-left transition-[transform,box-shadow,border-color] duration-150',
              'outline-offset-4 focus-visible:outline-2 focus-visible:outline-dashed focus-visible:outline-primary/60',
              selected
                ? 'border-transparent ring-[3px] ring-primary ring-offset-2 ring-offset-card shadow-[0_16px_32px_-18px_var(--color-primary)]'
                : 'border-border enabled:hover:-translate-y-0.5 enabled:hover:shadow-raised',
              !r.grantable && 'cursor-not-allowed opacity-60',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(tintWash({ tint: tintFor(r.key) }), 'grid size-10 flex-none place-items-center rounded-xl text-[16px] font-extrabold')}
            >
              {r.name.trim().charAt(0).toUpperCase()}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex w-full items-center justify-between gap-2">
                <strong className="text-card-title">{r.name}</strong>
                <span
                  aria-hidden="true"
                  className={cn(
                    'grid size-5 flex-none place-items-center rounded-full border-2 transition-colors',
                    selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border-strong',
                  )}
                >
                  {selected ? <Check className="size-3" strokeWidth={3.5} /> : null}
                </span>
              </span>
              {r.description ? <span className="text-meta text-muted-foreground">{r.description}</span> : null}
              {!r.grantable && r.why ? (
                <span className="text-meta font-medium text-destructive" data-part="why">
                  {r.why}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface ReachDraft {
  mode: Mode;
  campusId: string;
  classIds: string[];
}

/** Whole school / one campus / particular classes. Null with a sentence when the choice is incomplete. */
export function reachFrom(draft: ReachDraft, t: T): { reach?: Reach; problem?: string } {
  if (draft.mode === 'whole') return {};
  if (draft.mode === 'campus') return draft.campusId ? { reach: { campusId: draft.campusId } } : { problem: t.chooseCampus };
  return draft.classIds.length > 0 ? { reach: { classIds: draft.classIds } } : { problem: t.chooseClasses };
}

function ReachPicker({
  draft,
  onChange,
  classes,
  t,
}: {
  draft: ReachDraft;
  onChange: (d: ReachDraft) => void;
  classes: ClassChoice[] | null;
  t: T;
}) {
  const { branches } = useTenant();
  const modes: { key: Mode; label: string }[] = [
    { key: 'whole', label: t.reachWhole },
    { key: 'campus', label: t.reachCampus },
    { key: 'classes', label: t.reachClasses },
  ];
  const campusName = (id: string) => branches.find((b) => b.id === id)?.name ?? '';
  const toggle = (id: string) =>
    onChange({ ...draft, classIds: draft.classIds.includes(id) ? draft.classIds.filter((c) => c !== id) : [...draft.classIds, id] });
  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label={t.reachLabel} className="inline-flex self-start rounded-pill border border-border bg-muted p-1" data-part="reach">
        {modes.map((m) => (
          <button
            key={m.key}
            type="button"
            role="radio"
            aria-checked={draft.mode === m.key}
            data-reach={m.key}
            onClick={() => onChange({ ...draft, mode: m.key, campusId: draft.campusId || branches[0]?.id || '' })}
            className={cn(
              // The choice is filled; focus only a dashed outline, so the two never look alike.
              'rounded-pill px-4 py-1.5 text-body font-semibold transition-colors outline-offset-2 focus-visible:outline-2 focus-visible:outline-dashed focus-visible:outline-primary/60',
              draft.mode === m.key ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-card hover:text-foreground',
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
      <AnimatePresence initial={false} mode="wait">
        {draft.mode === 'campus' ? (
          <motion.div key="campus" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.campusLabel} data-part="campus-picker">
            {branches.map((b) => (
              <button
                key={b.id}
                type="button"
                role="radio"
                aria-checked={draft.campusId === b.id}
                data-campus={b.id}
                onClick={() => onChange({ ...draft, campusId: b.id })}
                className={cn(
                  'rounded-2xl border px-4 py-2 text-body focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring',
                  draft.campusId === b.id ? 'border-primary bg-accent font-semibold' : 'border-border bg-card hover:border-border-strong',
                )}
              >
                {b.name}
              </button>
            ))}
          </motion.div>
        ) : null}
        {draft.mode === 'classes' ? (
          <motion.div key="classes" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex flex-col gap-2" data-part="class-picker">
            <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{t.classesLabel}</span>
            {classes === null ? (
              <Skeleton style={{ height: 40, borderRadius: 12 }} />
            ) : classes.length === 0 ? (
              <span className="text-meta text-muted-foreground">{t.noClasses}</span>
            ) : (
              <div className="flex flex-wrap gap-2" role="group" aria-label={t.classesLabel}>
                {classes.map((c) => {
                  const on = draft.classIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      data-class={c.id}
                      onClick={() => toggle(c.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-pill border px-3 py-1.5 text-meta focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring',
                        on ? 'border-primary bg-accent font-semibold' : 'border-border bg-card hover:border-border-strong',
                      )}
                    >
                      {on ? <Check className="size-3" aria-hidden="true" /> : null}
                      {c.name}
                      {branches.length > 1 && campusName(c.branchId) ? <span className="text-muted-foreground">· {campusName(c.branchId)}</span> : null}
                    </button>
                  );
                })}
              </div>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function useRoles(source: PeopleSource) {
  const [roles, setRoles] = useState<GrantableRole[] | null>(null);
  const [classes, setClasses] = useState<ClassChoice[] | null>(null);
  useEffect(() => {
    let live = true;
    source
      .grantableRoles()
      .then((r) => live && setRoles(r))
      .catch(() => live && setRoles([]));
    source
      .classes()
      .then((c) => live && setClasses(c))
      .catch(() => live && setClasses([]));
    return () => {
      live = false;
    };
  }, [source]);
  return { roles, classes };
}

const newDraft = (campusId: string): ReachDraft => ({ mode: 'whole', campusId, classIds: [] });

/** Once the reach section has opened, bring it into view in the dialog's body. */
function revealReach(this: void, definition: unknown) {
  if (typeof definition !== 'object' || definition === null || !('height' in definition) || definition.height !== 'auto') return;
  const section = document.querySelector('[data-part="reach-section"]');
  if (section && typeof section.scrollIntoView === 'function') section.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function DialogFrame({
  title,
  lead,
  footer,
  children,
}: {
  title: string;
  lead: string;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <>
      <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
        <DialogTitle className="text-[20px] font-extrabold tracking-tight">{title}</DialogTitle>
        <DialogDescription>{lead}</DialogDescription>
      </DialogHeader>
      {/* Children keep their height: a section that clips its overflow would
          otherwise shrink to the room left instead of letting the body scroll. */}
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-6 [&>*]:shrink-0" data-part="dialog-body">
        {children}
      </div>
      <DialogFooter className="border-t border-border px-6 py-4">{footer}</DialogFooter>
    </>
  );
}

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <motion.p
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      className="m-0 rounded-2xl bg-[var(--cos-tint-rose-bg)] px-4 py-3 text-body text-[var(--cos-tint-rose-ink)]"
      role="alert"
      data-part="problem"
    >
      {children}
    </motion.p>
  );
}

function GiveRoleForm({
  person,
  source,
  t,
  onCancel,
  onDone,
}: {
  person: Person;
  source: PeopleSource;
  t: T;
  onCancel: () => void;
  onDone: (said: string) => void;
}) {
  const { branches } = useTenant();
  const { roles, classes } = useRoles(source);
  const [roleId, setRoleId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReachDraft>(newDraft(branches[0]?.id ?? ''));
  const [until, setUntil] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const role = roles?.find((r) => r.id === roleId);
    if (!role) return setProblem(t.chooseRole);
    const { reach, problem: incomplete } = reachFrom(draft, t);
    if (incomplete) return setProblem(incomplete);
    setProblem(null);
    setBusy(true);
    try {
      await source.grant(person.userId, {
        roleId: role.id,
        ...(reach ? { reach } : {}),
        ...(until ? { validUntil: endOfDay(until) } : {}),
      });
      onDone(t.given(role.name, person.name));
    } catch (error) {
      setProblem(sayError(error, t));
      setBusy(false);
    }
  };

  return (
    <DialogFrame
      title={t.giveTitle(person.name)}
      lead={t.giveLead}
      footer={
        <>
          <Button variant="secondary" data-part="cancel" onClick={onCancel}>
            {t.cancel}
          </Button>
          <Button data-part="submit-give" disabled={busy} onClick={submit}>
            {busy ? t.giving : t.give}
          </Button>
        </>
      }
    >
      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-body font-medium text-[var(--cos-color-text-secondary)]">{t.rolesLabel}</h3>
        <RoleCards roles={roles} value={roleId} onChange={setRoleId} t={t} group={t.rolesLabel} />
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-body font-medium text-[var(--cos-color-text-secondary)]">{t.reachLabel}</h3>
        <ReachPicker draft={draft} onChange={setDraft} classes={classes} t={t} />
      </section>
      <Field label={t.endLabel} hint={t.endHint} className="max-w-xs">
        <DateInput value={until} data-field="until" onChange={setUntil} />
      </Field>
      {problem ? <Problem>{problem}</Problem> : null}
    </DialogFrame>
  );
}

function RemoveForm({
  person,
  grant,
  source,
  t,
  onCancel,
  onDone,
}: {
  person: Person;
  grant: Grant;
  source: PeopleSource;
  t: T;
  onCancel: () => void;
  onDone: (said: string) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await source.revoke(person.userId, grant.id);
      onDone(t.removed(grant.roleName, person.name));
    } catch (error) {
      setProblem(sayError(error, t));
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{t.removeTitle(grant.roleName, person.name)}</DialogTitle>
        <DialogDescription>{t.removeBody}</DialogDescription>
      </DialogHeader>
      {problem ? <Problem>{problem}</Problem> : null}
      <DialogFooter>
        <Button variant="secondary" data-part="cancel" onClick={onCancel}>
          {t.cancel}
        </Button>
        <Button variant="destructive" data-part="confirm-remove" disabled={busy} onClick={go}>
          {busy ? t.removing : t.remove}
        </Button>
      </DialogFooter>
    </div>
  );
}

function AddLoginForm({
  source,
  t,
  where,
  onCreated,
  onCancel,
  onDone,
  onExisting,
}: {
  source: PeopleSource;
  t: T;
  where: { address: string; code: string };
  /** The login exists and the list should refresh, but the dialog stays open on the sign-in to hand over. */
  onCreated: (said: string) => void;
  onCancel: () => void;
  onDone: (said: string) => void;
  onExisting: (userId: string) => void;
}) {
  const { branches } = useTenant();
  const { roles, classes } = useRoles(source);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReachDraft>(newDraft(branches[0]?.id ?? ''));
  const [problem, setProblem] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<Handover | null>(null);
  const roleChosen = useMemo(() => roleId !== null, [roleId]);

  const submit = async () => {
    setExisting(null);
    if (!name.trim()) return setProblem(t.nameNeeded);
    if (!phone.trim() && !email.trim()) return setProblem(t.contactNeeded);
    const { reach, problem: incomplete } = roleId ? reachFrom(draft, t) : {};
    if (incomplete) return setProblem(incomplete);
    setProblem(null);
    setBusy(true);
    try {
      const made = await source.create({
        name: name.trim(),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(roleId ? { roleId } : {}),
        ...(roleId && reach ? { reach } : {}),
      });
      if (made.temporaryPassword) {
        // A login by email starts with a password only this screen will ever see.
        setIssued({ name: name.trim(), address: where.address, code: where.code, login: made.email ?? email.trim(), password: made.temporaryPassword });
        setBusy(false);
        onCreated(t.created(name.trim()));
      } else onDone(t.created(name.trim()));
    } catch (error) {
      if (error instanceof PeopleError && error.code === 'person_exists') {
        setProblem(t.personExists);
        setExisting(error.userId);
      } else setProblem(sayError(error, t));
      setBusy(false);
    }
  };

  if (issued) {
    return (
      <DialogFrame
        title={t.handoverTitle(issued.name)}
        lead={t.created(issued.name)}
        footer={
          <Button data-part="handover-done" onClick={onCancel}>
            {t.done}
          </Button>
        }
      >
        <HandoverPanel handover={issued} t={t} />
      </DialogFrame>
    );
  }

  return (
    <DialogFrame
      title={t.addTitle}
      lead={t.addLead}
      footer={
        <>
          <Button variant="secondary" data-part="cancel" onClick={onCancel}>
            {t.cancel}
          </Button>
          <Button data-part="submit-add" disabled={busy} onClick={submit}>
            {busy ? t.creating : t.create}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t.name} className="sm:col-span-2">
          <Input value={name} data-field="name" autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t.phone} hint={t.contactHint}>
          <Input value={phone} data-field="phone" type="tel" inputMode="tel" autoComplete="off" onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label={t.email}>
          <Input value={email} data-field="email" type="email" autoComplete="off" onChange={(e) => setEmail(e.target.value)} />
        </Field>
      </div>
      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-body font-medium text-[var(--cos-color-text-secondary)]">
          {t.firstRole} <span className="font-normal text-muted-foreground">· {t.firstRoleHint}</span>
        </h3>
        <RoleCards roles={roles} value={roleId} onChange={setRoleId} t={t} group={t.firstRole} />
      </section>
      <AnimatePresence initial={false}>
        {roleChosen ? (
          <motion.section key="reach" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} onAnimationComplete={revealReach} className="flex flex-col gap-2 overflow-hidden" data-part="reach-section">
            <h3 className="m-0 text-body font-medium text-[var(--cos-color-text-secondary)]">{t.reachLabel}</h3>
            <ReachPicker draft={draft} onChange={setDraft} classes={classes} t={t} />
          </motion.section>
        ) : null}
      </AnimatePresence>
      {problem ? (
        <div className="flex flex-col items-start gap-2">
          <Problem>{problem}</Problem>
          {existing ? (
            <Button variant="outline" size="sm" data-part="give-existing" onClick={() => onExisting(existing)}>
              {t.giveToExisting}
            </Button>
          ) : null}
        </div>
      ) : null}
    </DialogFrame>
  );
}

/** The edit refusals, as sentences; anything else falls back to the screen's own. */
export function sayEditError(error: unknown, t: T): string {
  if (error instanceof PeopleError && error.status !== 0) {
    if (error.code in t.editErrors) return t.editErrors[error.code as keyof T['editErrors']];
    if (error.status === 404) return t.editErrors.gone;
    if (error.status === 400) return t.editErrors.bad_format;
    if (error.status === 403) return t.editErrors.above_your_own;
    if (error.status === 422) return t.editErrors.not_editable_here;
  }
  return sayError(error, t);
}

function EditDetailsForm({
  person,
  source,
  t,
  onCancel,
  onDone,
  onGone,
}: {
  person: Person;
  source: PeopleSource;
  t: T;
  onCancel: () => void;
  onDone: (said: string) => void;
  onGone: () => void;
}) {
  const [name, setName] = useState(person.name);
  const [phone, setPhone] = useState(person.phone ?? '');
  const [email, setEmail] = useState(person.email ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const n = name.trim();
    const p = phone.trim();
    const e = email.trim();
    if (n.length < 2 || n.length > 120) return setProblem(t.nameLength);
    if (!p && !e) return setProblem(t.editErrors.needs_phone_or_email);
    const body: PersonChanges = {
      ...(n !== person.name ? { name: n } : {}),
      ...(p !== (person.phone ?? '') ? { phone: p || null } : {}),
      ...(e !== (person.email ?? '') ? { email: e || null } : {}),
    };
    if (Object.keys(body).length === 0) return setProblem(t.nothingChanged);
    setProblem(null);
    setBusy(true);
    try {
      await source.update(person.userId, body);
      onDone(t.saved(n));
    } catch (error) {
      if (error instanceof PeopleError && error.status === 404) return onGone();
      setProblem(sayEditError(error, t));
      setBusy(false);
    }
  };

  return (
    <DialogFrame
      title={t.editTitle(person.name)}
      lead={t.editLead}
      footer={
        <>
          <Button variant="secondary" data-part="cancel" onClick={onCancel}>
            {t.cancel}
          </Button>
          <Button data-part="submit-edit" disabled={busy} onClick={submit}>
            {busy ? t.saving : t.save}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        <Field label={t.name}>
          <Input value={name} data-field="name" autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t.phone} hint={t.phoneHint}>
          <Input value={phone} data-field="phone" type="tel" inputMode="tel" autoComplete="off" onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label={t.email}>
          <Input value={email} data-field="email" type="email" autoComplete="off" onChange={(e) => setEmail(e.target.value)} />
        </Field>
      </div>
      <p className="m-0 rounded-2xl bg-muted px-4 py-3 text-meta text-muted-foreground" data-part="sign-out-note">
        {t.editSignOutNote}
      </p>
      {problem ? <Problem>{problem}</Problem> : null}
    </DialogFrame>
  );
}

/**
 * Reset a password (S4-WEB-65): confirm first, because it signs them out of
 * every device, then the same dialog turns into the sign-in to hand over. The
 * new password is held in this component's state only.
 */
function ResetPasswordForm({
  person,
  source,
  t,
  where,
  onClose,
  onReset,
}: {
  person: Person;
  source: PeopleSource;
  t: T;
  where: { address: string; code: string };
  onClose: () => void;
  onReset: (said: string) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<Handover | null>(null);
  const noEmail = !person.email;

  const go = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await source.resetPassword(person.userId);
      setIssued({ name: person.name, address: where.address, code: where.code, login: result.login || (person.email ?? ''), password: result.temporaryPassword });
      setBusy(false);
      onReset(t.resetDone(person.name));
    } catch (error) {
      setProblem(sayError(error, t));
      setBusy(false);
    }
  };

  if (issued) {
    return (
      <DialogFrame
        title={t.handoverTitle(person.name)}
        lead={t.resetDoneLead}
        footer={
          <Button data-part="handover-done" onClick={onClose}>
            {t.done}
          </Button>
        }
      >
        <HandoverPanel handover={issued} t={t} />
      </DialogFrame>
    );
  }

  return (
    <DialogFrame
      title={t.resetTitle(person.name)}
      lead={t.resetBody}
      footer={
        <>
          <Button variant="secondary" data-part="cancel" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button data-part="confirm-reset" disabled={busy || noEmail} onClick={go}>
            {busy ? t.resetting : t.resetPassword}
          </Button>
        </>
      }
    >
      {noEmail ? <Problem>{t.resetNoEmail}</Problem> : null}
      {problem ? <Problem>{problem}</Problem> : null}
    </DialogFrame>
  );
}

/** Disable or enable a login: a confirm that names the person, then one call. */
function SwitchLoginForm({
  person,
  to,
  source,
  t,
  onCancel,
  onDone,
}: {
  person: Person;
  to: 'disable' | 'enable';
  source: PeopleSource;
  t: T;
  onCancel: () => void;
  onDone: (said: string) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const disabling = to === 'disable';
  const go = async () => {
    setBusy(true);
    setProblem(null);
    try {
      if (disabling) await source.disable(person.userId);
      else await source.enable(person.userId);
      onDone(disabling ? t.disabledDone(person.name) : t.enabledDone(person.name));
    } catch (error) {
      setProblem(sayError(error, t));
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{disabling ? t.disableTitle(person.name) : t.enableTitle(person.name)}</DialogTitle>
        <DialogDescription>{disabling ? t.disableBody : t.enableBody}</DialogDescription>
      </DialogHeader>
      {problem ? <Problem>{problem}</Problem> : null}
      <DialogFooter>
        <Button variant="secondary" data-part="cancel" onClick={onCancel}>
          {t.cancel}
        </Button>
        <Button variant={disabling ? 'destructive' : 'default'} data-part={disabling ? 'confirm-disable' : 'confirm-enable'} disabled={busy} onClick={go}>
          {disabling ? (busy ? t.disabling : t.disableLogin) : busy ? t.enabling : t.enableLogin}
        </Button>
      </DialogFooter>
    </div>
  );
}
