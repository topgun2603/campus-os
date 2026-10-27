import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Input, Label } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { GST_STATE_OPTIONS, gstStateName, gstinProblem, normaliseGstin } from './gst.js';
import type { GstinProblem } from './gst.js';
import { GstError } from './gst.source.js';
import type { GstCampusRegistration, GstDraft, GstRegistration, GstSource } from './gst.source.js';

/**
 * Settings, /settings/gst: the school's GSTIN and each campus's (S3-WEB-09).
 *
 * The console's half of S3-API-19. What is recorded here is printed on every
 * tax invoice, so a wrong GSTIN puts the school's sales on somebody else's
 * return: the screen checks it as the API does and says which mistake it is,
 * and whatever the API still refuses it shows in the API's own words.
 *
 * Who may change it is a grant, never a role: reading is R on
 * invoicing_payments and changing it is A, the same cell the API checks. The
 * screen holds only the strongest level (`useModules`), and offers the controls
 * to that level; the API remains the boundary.
 */
const MODULE = 'invoicing_payments';

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** The sentence for a client-side problem, in the reader's language. */
export function problemText(t: Strings, problem: GstinProblem): string {
  switch (problem.kind) {
    case 'length':
      return t.gst.problems.length(problem.length);
    case 'shape':
      return t.gst.problems.shape;
    case 'state':
      return t.gst.problems.state(problem.code);
    case 'check':
      return t.gst.problems.check;
  }
}

/** Which of the five states the screen is in. Offline is the banner above, not a state. */
export function gstStatus({
  t,
  registration,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  registration: GstRegistration | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.gst.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.gst.offline : t.gst.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!registration) return { kind: 'loading' };
  if (registration.campuses.length === 0) {
    return { kind: 'empty', what: t.gst.empty, action: t.gst.refresh, onAction: onRetry, note: t.gst.emptyLead };
  }
  return { kind: 'ready' };
}

/** The strongest level held on invoicing_payments; undefined with no modules context, null without the module. */
export function useGstLevel(): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === MODULE)?.level ?? null;
}

/** What to say about a refused or failed save. The API's sentence wins; it is the one that names the mistake. */
export function saveFailure(t: Strings, error: unknown): string {
  if (error instanceof GstError) {
    if (error.status === 0) return t.gst.offlineWrite;
    if (error.said) return error.said;
  }
  return t.gst.saveFailed;
}

const ease = [0.22, 1, 0.36, 1] as const;

export function GstScreen({ source }: { source: GstSource }) {
  const t = useStrings();
  const { user } = useTenant();
  const level = useGstLevel();
  /** Whether to offer the controls at all. No modules context shows them and lets the API decide. */
  const mayWrite = level === undefined || level === 'A';

  const [registration, setRegistration] = useState<GstRegistration | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setRegistration(null);
    source
      .read()
      .then((next) => {
        if (mine !== token.current) return;
        setRegistration(next);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setFailure(error instanceof GstError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source]);

  useEffect(load, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const back = () => {
      setOffline(false);
      if (failure !== null) load();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', back);
    };
  }, [failure, load]);

  const status = gstStatus({ t, registration, failure, offline, roles: user.roles, onRetry: load });
  const write = mayWrite && !offline;

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-screen="gst">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.gst.title}</h1>
        <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.gst.lead}</p>
      </header>

      <Screen
        status={status}
        {...(offline && registration && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<GstSkeleton />}
      >
        {registration ? (
          <div className="flex flex-col gap-[var(--ais-space-base)]">
            {!mayWrite ? (
              <p
                className="m-0 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
                data-part="read-only"
              >
                {t.gst.readOnly}
              </p>
            ) : offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {t.gst.offlineWrite}
              </p>
            ) : null}

            <SchoolCard
              registration={registration}
              write={write}
              t={t}
              onSave={(draft) => source.setSchool(draft).then(setRegistration)}
            />

            <Card pad="default" className="flex flex-col gap-3" data-panel="campuses">
              <div>
                <CardTitle>{t.gst.campusesTitle}</CardTitle>
                <CardDescription>{t.gst.campusesLead}</CardDescription>
              </div>
              <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.gst.campusesTitle}>
                {registration.campuses.map((campus, index) => (
                  <motion.li
                    key={campus.branchId}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: index * 0.02, ease }}
                    data-campus={campus.branchId}
                  >
                    <CampusRow
                      campus={campus}
                      write={write}
                      t={t}
                      onSave={(draft) => source.setCampus(campus.branchId, draft).then(setRegistration)}
                    />
                  </motion.li>
                ))}
              </ul>
            </Card>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

/** The same two cards, in grey, so nothing moves when the data lands. */
function GstSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-part="skeleton">
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton width="40%" height={18} />
        <Skeleton height={40} />
        <Skeleton width={140} height={36} />
      </Card>
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton width="30%" height={18} />
        <Skeleton height={64} />
        <Skeleton height={64} />
      </Card>
    </div>
  );
}

const selectClass =
  'h-10 w-full rounded-inner border border-border-strong bg-card px-3 text-body text-foreground disabled:opacity-60';

/** The GSTIN and state fields, with the check made as the person types. */
function useRegistrationForm(initialGstin: string, initialState: string) {
  const [text, setText] = useState(initialGstin);
  const [stateCode, setStateCode] = useState(initialState);
  const [touched, setTouched] = useState(false);
  // A save returns the registration; the fields follow it, and keep their place on screen.
  useEffect(() => {
    setText(initialGstin);
    setStateCode(initialState);
  }, [initialGstin, initialState]);
  const normalised = normaliseGstin(text);
  const problem = normalised ? gstinProblem(normalised) : null;
  /** A valid GSTIN fixes the state; the picker only matters without one. */
  const derived = normalised && !problem ? normalised.slice(0, 2) : null;
  const dirty = normalised !== initialGstin || (!normalised && stateCode !== initialState);
  return { text, setText, stateCode, setStateCode, touched, setTouched, normalised, problem, derived, dirty };
}

type Form = ReturnType<typeof useRegistrationForm>;

function draftOf(form: Form): GstDraft {
  return form.normalised ? { gstin: form.normalised } : { gstin: null, stateCode: form.stateCode || null };
}

function GstinFields({ form, write, t, idPrefix }: { form: Form; write: boolean; t: Strings; idPrefix: string }) {
  const shown = form.touched && form.problem ? problemText(t, form.problem) : null;
  const effectiveState = form.derived ?? form.stateCode;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-gstin`}>{t.gst.gstin}</Label>
        <Input
          id={`${idPrefix}-gstin`}
          value={form.text}
          disabled={!write}
          autoComplete="off"
          spellCheck={false}
          maxLength={32}
          className="font-mono uppercase tracking-wide"
          aria-invalid={shown ? true : undefined}
          aria-describedby={`${idPrefix}-gstin-note`}
          onChange={(e) => form.setText(e.target.value)}
          onBlur={() => form.setTouched(true)}
        />
        <div id={`${idPrefix}-gstin-note`} className="min-h-5">
          <AnimatePresence initial={false}>
            {shown ? (
              <motion.p
                key="problem"
                role="alert"
                className="m-0 text-meta text-destructive"
                data-part="problem"
                initial={{ opacity: 0, y: -2 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15, ease }}
              >
                {shown}
              </motion.p>
            ) : null}
          </AnimatePresence>
          {shown ? null : <p className="m-0 text-meta text-muted-foreground">{t.gst.gstinHint}</p>}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-state`}>{t.gst.state}</Label>
        <select
          id={`${idPrefix}-state`}
          className={selectClass}
          value={effectiveState}
          disabled={!write || form.derived !== null}
          onChange={(e) => form.setStateCode(e.target.value)}
        >
          <option value="">{t.gst.stateNone}</option>
          {GST_STATE_OPTIONS.map((s) => (
            <option key={s.code} value={s.code}>
              {t.gst.stateFrom(s.code, s.name)}
            </option>
          ))}
        </select>
        <p className="m-0 text-meta text-muted-foreground">{t.gst.stateHint}</p>
      </div>
    </div>
  );
}

/** Runs a save and keeps its outcome beside the control that was pressed. */
function useSaving<D>(t: Strings, onSave: (draft: D) => Promise<unknown>) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = (draft: D) => {
    setSaving(true);
    setError(null);
    setSaved(false);
    onSave(draft)
      .then(() => {
        if (mounted.current) setSaved(true);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(saveFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setSaving(false);
      });
  };
  return { saving, error, saved, run };
}

function Outcome({ error, saved, t }: { error: string | null; saved: boolean; t: Strings }) {
  return (
    <AnimatePresence initial={false} mode="wait">
      {error ? (
        <motion.p
          key="error"
          role="alert"
          className="m-0 text-body text-destructive"
          data-part="save-error"
          initial={{ opacity: 0, y: -2 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15, ease }}
        >
          {error}
        </motion.p>
      ) : saved ? (
        <motion.p
          key="saved"
          role="status"
          className="m-0 text-body text-muted-foreground"
          data-part="saved"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
        >
          {t.gst.saved}
        </motion.p>
      ) : null}
    </AnimatePresence>
  );
}

function SchoolCard({
  registration,
  write,
  t,
  onSave,
}: {
  registration: GstRegistration;
  write: boolean;
  t: Strings;
  onSave: (draft: GstDraft) => Promise<unknown>;
}) {
  const form = useRegistrationForm(registration.school.gstin ?? '', registration.school.stateCode ?? '');
  const { saving, error, saved, run } = useSaving<GstDraft>(t, onSave);
  const canSave = write && !saving && form.dirty && !form.problem;

  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="school">
      <div>
        <CardTitle>{t.gst.schoolTitle}</CardTitle>
        <CardDescription>{t.gst.schoolLead}</CardDescription>
      </div>
      {!registration.school.gstin ? (
        <p className="m-0 text-body text-muted-foreground" data-part="not-registered">
          {t.gst.notRegistered}
        </p>
      ) : null}
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          form.setTouched(true);
          if (canSave) run(draftOf(form));
        }}
      >
        <GstinFields form={form} write={write} t={t} idPrefix="school" />
        {write ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={!canSave} data-action="save-school">
              {saving ? t.gst.saving : t.gst.save}
            </Button>
            <Outcome error={error} saved={saved} t={t} />
          </div>
        ) : null}
      </form>
    </Card>
  );
}

type CampusDraft = GstDraft | { gstin: null; stateCode: null };

function CampusRow({
  campus,
  write,
  t,
  onSave,
}: {
  campus: GstCampusRegistration;
  write: boolean;
  t: Strings;
  onSave: (draft: CampusDraft) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);
  const form = useRegistrationForm(campus.gstin ?? '', campus.stateCode ?? '');
  const { saving, error, saved, run } = useSaving<CampusDraft>(t, onSave);
  const canSave = write && !saving && form.dirty && !form.problem;
  const own = Boolean(campus.gstin);

  return (
    <div
      className={cn('rounded-inner border border-border bg-card p-3', editing && 'border-border-strong')}
      data-part="campus"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-row-title font-semibold">{campus.name}</p>
          <p className="m-0 text-meta text-muted-foreground">{campus.code}</p>
        </div>
        <div className="min-w-[200px]">
          <p className="m-0 text-meta text-muted-foreground">{t.gst.registration}</p>
          <p className="m-0 font-mono text-body" data-part="effective-gstin">
            {campus.effectiveGstin ?? '—'}
          </p>
          <p className="m-0 text-meta text-muted-foreground">
            {campus.effectiveGstin ? (own ? t.gst.ownRegistration : t.gst.schoolsOwn) : ''}
          </p>
        </div>
        <div className="min-w-[150px]">
          <p className="m-0 text-meta text-muted-foreground">{t.gst.covers}</p>
          <p className="m-0 text-body" data-part="effective-state">
            {campus.effectiveStateCode
              ? t.gst.stateFrom(
                  campus.effectiveStateCode,
                  campus.effectiveStateName ?? gstStateName(campus.effectiveStateCode) ?? '',
                )
              : '—'}
          </p>
        </div>
        <Badge tone={campus.canInvoiceTaxable ? 'paid' : 'highRisk'} data-part="can-invoice">
          {campus.canInvoiceTaxable ? t.gst.canInvoice : t.gst.cannotInvoice}
        </Badge>
        {write && !editing ? (
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)} data-action="edit-campus">
            {t.gst.edit}
          </Button>
        ) : null}
      </div>

      <AnimatePresence initial={false}>
        {editing && write ? (
          <motion.form
            key="editor"
            className="mt-3 flex flex-col gap-3 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            onSubmit={(e) => {
              e.preventDefault();
              form.setTouched(true);
              if (canSave) run(draftOf(form));
            }}
          >
            <GstinFields form={form} write={write} t={t} idPrefix={`campus-${campus.branchId}`} />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" size="sm" disabled={!canSave} data-action="save-campus">
                {saving ? t.gst.saving : t.gst.save}
              </Button>
              {own || campus.stateCode ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={saving}
                  onClick={() => run({ gstin: null, stateCode: null })}
                  data-action="use-schools"
                >
                  {t.gst.useSchools}
                </Button>
              ) : null}
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
                {t.gst.cancel}
              </Button>
              <Outcome error={error} saved={saved} t={t} />
            </div>
          </motion.form>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
