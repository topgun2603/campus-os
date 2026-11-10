'use client';

/**
 * The KYC form as a stepper (S4-PUB-05): identity, bank account, contact,
 * then a review that shows the PAN and account number masked before they are
 * sent. Each step is checked before the next opens, with the problem on the
 * field it is in; the server checks the whole form again, and the API again
 * after that.
 *
 * After a successful submission the form is emptied: what was typed is never
 * drawn back. A Route refusal keeps the form filled, so correcting one field
 * is one field's work, and shows what Route said.
 */
import { ArrowLeft, ArrowRight, Check, LockKeyhole, Pencil, ShieldCheck } from 'lucide-react';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Alert, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Appear, Shake, Spinner, StepSwap, useOnline } from '../ui/motion.tsx';
import type { KycErrors, KycField, KycForm as Form, StudioKyc } from './kyc.ts';
import { KYC_STEPS, checkKyc, emptyKycForm, readKyc, tidyKyc } from './kyc.ts';
import type { StudioStrings } from './strings.ts';

const STEP_LABELS = ['stepIdentity', 'stepBank', 'stepContact', 'stepReview'] as const;
const REVIEW = KYC_STEPS.length;

const fieldClass = 'h-12 text-base';

/** "ABCDE1234F" -> "XXXXXX234F"; "50100123456789" -> "•••• 6789". What the review shows. */
const maskPanTyped = (pan: string): string => (pan.length === 10 ? `XXXXXX${pan.slice(6)}` : pan.replace(/./g, '•'));
const maskAccountTyped = (n: string): string => (n.length >= 4 ? `•••• ${n.slice(-4)}` : '••••');

export function KycStepper({ s, legalName, again = false, onDone, onKyc }: {
  s: StudioStrings;
  legalName: string;
  again?: boolean;
  onDone: (kyc: StudioKyc) => void;
  /** The KYC as it now stands after a refusal Route recorded. */
  onKyc?: (kyc: StudioKyc) => void;
}) {
  const id = useId();
  const online = useOnline();
  const [form, setForm] = useState<Form>(() => emptyKycForm(legalName));
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<KycErrors>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const inFlight = useRef(false);

  const set = (field: KycField) => (value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    if (errors[field]) setErrors((e) => ({ ...e, [field]: undefined }));
  };

  const firstStepWith = (errs: KycErrors): number => {
    const i = KYC_STEPS.findIndex((st) => st.fields.some((f) => errs[f]));
    return i === -1 ? REVIEW : i;
  };

  const next = () => {
    const current = KYC_STEPS[step];
    if (!current) return;
    const errs = checkKyc(form, current.fields);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      setShake((n) => n + 1);
      return;
    }
    setErrors({});
    setFailure(null);
    setStep(step + 1);
  };

  const submit = async () => {
    if (inFlight.current) return;
    const errs = checkKyc(form);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      setStep(firstStepWith(errs));
      return;
    }
    if (!online) {
      setFailure('offline');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    const r = await postJson<{ kyc: unknown }>('/api/studio/kyc', tidyKyc(form));
    inFlight.current = false;
    setBusy(false);
    if (r.ok) {
      const kyc = readKyc(r.data.kyc);
      setForm(emptyKycForm(''));
      if (kyc) onDone(kyc);
      return;
    }
    if (r.error === 'expired') {
      window.location.assign('/sign-in?as=teacher&reason=expired&next=%2Fstudio%2Fkyc');
      return;
    }
    const fields = r.detail?.['fields'] as KycErrors | undefined;
    if (fields && Object.keys(fields).length > 0) {
      setErrors(fields);
      setStep(firstStepWith(fields));
    }
    const kycNow = readKyc(r.detail?.['kyc']);
    if (kycNow && onKyc) onKyc(kycNow);
    setFailure(r.error);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (step < REVIEW) next();
    else void submit();
  };

  const err = (field: KycField): string | null => {
    const p = errors[field];
    return p ? s.problem[p] : null;
  };

  const input = (field: KycField, props: { label: string; hint?: string; inputMode?: 'numeric' | 'email' | 'text'; autoComplete?: string; upper?: boolean; maxLength?: number; mono?: boolean; autoFocus?: boolean }) => {
    const fid = `${id}-${field}`;
    const e = err(field);
    return (
      <Field id={fid} label={props.label} hint={props.hint} error={e}>
        <Input
          id={fid}
          name={field}
          value={form[field]}
          onChange={(ev) => set(field)(props.upper ? ev.target.value.toUpperCase() : ev.target.value)}
          inputMode={props.inputMode}
          autoComplete={props.autoComplete ?? 'off'}
          autoCapitalize={props.upper ? 'characters' : undefined}
          spellCheck={false}
          maxLength={props.maxLength}
          disabled={busy}
          autoFocus={props.autoFocus}
          aria-invalid={e ? true : undefined}
          aria-describedby={e ? `${fid}-error` : props.hint ? `${fid}-hint` : undefined}
          className={cn(fieldClass, props.mono && 'font-mono tracking-[0.12em]', e && 'border-destructive/70 focus-visible:border-destructive')}
        />
      </Field>
    );
  };

  const t = tidyKyc(form);
  const shown = !online ? 'offline' : failure;

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-card border bg-card p-6 shadow-soft sm:p-8" data-kyc-form>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`${id}-title`} className="text-xl font-extrabold tracking-tight">
            {again ? s.formTitleAgain : s.formTitle}
          </h2>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" />
            {s.secureNote}
          </p>
        </div>
        <span className="rounded-button bg-muted px-3 py-1 text-xs font-bold tabular-nums text-muted-foreground">{s.stepOf(step + 1, REVIEW + 1)}</span>
      </div>

      <ol className="mt-7 grid grid-cols-4 gap-2" aria-label={s.formTitle}>
        {STEP_LABELS.map((key, i) => {
          const state = i < step ? 'done' : i === step ? 'current' : 'todo';
          return (
            <li key={key} className="min-w-0" aria-current={state === 'current' ? 'step' : undefined}>
              <button
                type="button"
                disabled={i >= step || busy}
                onClick={() => setStep(i)}
                className="group flex w-full flex-col gap-2 text-left disabled:cursor-default"
              >
                <span className={cn('h-1.5 rounded-full transition-colors', state === 'todo' ? 'bg-muted' : 'bg-primary')} />
                <span className="flex items-center gap-1.5 truncate text-[13px] font-semibold">
                  <span
                    className={cn(
                      'flex size-5 flex-none items-center justify-center rounded-full text-[11px] font-extrabold',
                      state === 'done' ? 'bg-primary text-primary-foreground' : state === 'current' ? 'bg-secondary text-secondary-foreground' : 'bg-muted text-muted-foreground',
                    )}
                    aria-hidden="true"
                  >
                    {state === 'done' ? <Check className="size-3" strokeWidth={3.5} /> : i + 1}
                  </span>
                  <span className={cn('truncate max-sm:sr-only', state === 'todo' ? 'text-muted-foreground' : 'text-foreground group-enabled:group-hover:text-primary')}>{s[key]}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <form noValidate onSubmit={onSubmit} className="mt-8">
        <Shake nonce={shake}>
          <StepSwap step={String(step)}>
            {step === 0 ? (
              <div className="grid gap-6">
                {input('legalName', { label: s.legalName, hint: s.legalNameHint, autoComplete: 'name', maxLength: 160 })}
                {input('pan', { label: s.pan, hint: s.panHint, upper: true, maxLength: 10, mono: true })}
              </div>
            ) : step === 1 ? (
              <div className="grid gap-6">
                {input('accountNumber', { label: s.accountNumber, hint: s.accountNumberHint, inputMode: 'numeric', maxLength: 22, mono: true, autoFocus: true })}
                {input('accountConfirm', { label: s.accountConfirm, hint: s.accountConfirmHint, inputMode: 'numeric', maxLength: 22, mono: true })}
                {input('ifsc', { label: s.ifsc, hint: s.ifscHint, upper: true, maxLength: 11, mono: true })}
              </div>
            ) : step === 2 ? (
              <div className="grid gap-6">
                {input('email', { label: s.email, hint: s.emailHint, inputMode: 'email', autoComplete: 'email', maxLength: 200, autoFocus: true })}
                {input('street', { label: s.street, hint: s.streetHint, autoComplete: 'street-address', maxLength: 200 })}
                <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_180px]">
                  {input('city', { label: s.city, autoComplete: 'address-level2', maxLength: 80 })}
                  {input('postalCode', { label: s.postalCode, inputMode: 'numeric', autoComplete: 'postal-code', maxLength: 6, mono: true })}
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-start gap-3 rounded-[20px] bg-secondary px-5 py-4 text-secondary-foreground">
                  <ShieldCheck className="mt-0.5 size-5 flex-none" aria-hidden="true" />
                  <div>
                    <p className="font-bold">{s.reviewTitle}</p>
                    <p className="mt-0.5 text-sm text-secondary-foreground/85">{s.reviewBody}</p>
                  </div>
                </div>
                <dl className="mt-5 divide-y rounded-[20px] border">
                  <ReviewRow label={s.legalName} value={t.legalName} onEdit={() => setStep(0)} edit={s.edit} />
                  <ReviewRow label={s.pan} value={maskPanTyped(t.pan)} mono onEdit={() => setStep(0)} edit={s.edit} />
                  <ReviewRow label={s.accountNumber} value={maskAccountTyped(t.accountNumber)} mono onEdit={() => setStep(1)} edit={s.edit} />
                  <ReviewRow label={s.ifsc} value={t.ifsc} mono onEdit={() => setStep(1)} edit={s.edit} />
                  <ReviewRow label={s.email} value={t.email} onEdit={() => setStep(2)} edit={s.edit} />
                  <ReviewRow label={s.street} value={`${t.street}, ${t.city} ${t.postalCode}`} onEdit={() => setStep(2)} edit={s.edit} />
                </dl>
              </div>
            )}
          </StepSwap>
        </Shake>

        <div className="mt-6">
          <Appear show={shown !== null} id={shown ?? 'none'}>
            {shown ? (
              <Alert tone={shown === 'offline' ? 'offline' : 'error'} title={shown === 'route' ? s.err['route'] : undefined}>
                {shown === 'route' ? s.routeRetry : (s.err[shown] ?? s.err['server'])}
              </Alert>
            ) : null}
          </Appear>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          {step > 0 ? (
            <Button type="button" variant="ghost" size="lg" className="h-12" onClick={() => setStep(step - 1)} disabled={busy}>
              <ArrowLeft aria-hidden="true" />
              {s.back}
            </Button>
          ) : (
            <span className="max-sm:hidden" />
          )}
          {step < REVIEW ? (
            <Button type="submit" size="lg" className="h-12 sm:min-w-44">
              {s.next}
              <ArrowRight aria-hidden="true" />
            </Button>
          ) : (
            <Button type="submit" variant="cta" size="lg" className="h-12 sm:min-w-56" disabled={busy || !online} aria-disabled={busy || undefined}>
              {busy ? (
                <>
                  <Spinner className="size-5" />
                  {s.submitting}
                </>
              ) : (
                <>
                  <LockKeyhole aria-hidden="true" />
                  {s.submit}
                </>
              )}
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}

function ReviewRow({ label, value, mono, onEdit, edit }: { label: string; value: ReactNode; mono?: boolean; onEdit: () => void; edit: string }) {
  return (
    <div className="flex items-center gap-4 px-5 py-3.5">
      <div className="min-w-0 flex-1">
        <dt className="text-[13px] text-muted-foreground">{label}</dt>
        <dd className={cn('truncate font-semibold', mono && 'font-mono tracking-wider')}>{value}</dd>
      </div>
      <button
        type="button"
        onClick={onEdit}
        className="inline-flex flex-none items-center gap-1.5 rounded-button px-2.5 py-1.5 text-sm font-semibold text-primary transition-colors hover:bg-accent"
      >
        <Pencil className="size-3.5" aria-hidden="true" />
        {edit}
      </button>
    </div>
  );
}

/**
 * Shown while the details are saved but payouts are not set up at Route
 * ("not configured" on this deployment): a calm message, and one button that
 * sends the saved details on, so nothing is retyped. A refusal or a failure
 * is drawn with the form's own alert patterns; "saved before we kept them"
 * opens the form for one more submission.
 */
export function ConnectPayouts({ s, again, onAgain, onDone, onKyc, onNotKept }: {
  s: StudioStrings;
  again: boolean;
  onAgain: () => void;
  onDone: (kyc: StudioKyc) => void;
  onKyc: (kyc: StudioKyc) => void;
  onNotKept: () => void;
}) {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef(false);

  const connect = async () => {
    if (inFlight.current) return;
    if (!online) {
      setFailure('offline');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    const r = await postJson<{ kyc: unknown }>('/api/studio/kyc/connect', {});
    inFlight.current = false;
    setBusy(false);
    if (r.ok) {
      const kyc = readKyc(r.data.kyc);
      if (kyc) onDone(kyc);
      return;
    }
    if (r.error === 'expired') {
      window.location.assign('/sign-in?as=teacher&reason=expired&next=%2Fstudio%2Fkyc');
      return;
    }
    const kycNow = readKyc(r.detail?.['kyc']);
    if (kycNow) onKyc(kycNow);
    if (r.error === ('detailsNotKept' as string)) onNotKept();
    setFailure(r.error);
  };

  const shown = !online ? 'offline' : failure;
  return (
    <section data-payouts-connect className="mt-6 rounded-card border border-cta/60 bg-cta/15 p-6 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-bold">{s.payoutsSavedTitle}</p>
          <p className="mt-1.5 text-pretty leading-relaxed" data-payouts-message>
            {s.payoutsNotConfigured}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">{s.payoutsNotSetUp}</p>
        </div>
        <Button type="button" variant="cta" size="lg" className="h-12 sm:min-w-48" onClick={() => void connect()} disabled={busy || !online} aria-disabled={busy || undefined}>
          {busy ? (
            <>
              <Spinner className="size-5" />
              {s.payoutsConnecting}
            </>
          ) : (
            s.payoutsConnect
          )}
        </Button>
      </div>
      {!again ? (
        <Button type="button" variant="ghost" className="mt-3" onClick={onAgain} disabled={busy}>
          {s.payoutsSendAgain}
        </Button>
      ) : null}
      <div className="mt-4">
        <Appear show={shown !== null} id={shown ?? 'none'}>
          {shown ? (
            <Alert tone={shown === 'offline' ? 'offline' : 'error'} title={shown === 'route' ? s.err['route'] : undefined}>
              {shown === 'route' ? s.routeRetry : (s.err[shown] ?? s.err['server'])}
            </Alert>
          ) : null}
        </Appear>
      </div>
    </section>
  );
}
