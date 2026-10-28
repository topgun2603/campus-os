'use client';

/**
 * A parent adds a child to their own account (the family flow, S3-API-10).
 *
 * This is the only way a child reaches the platform: by their parent, signed
 * in, consenting to the current wording. The consent text is shown in full
 * and its version goes back with the agreement; the API records the consent
 * and the child together, or neither. One idempotency key per child, so a
 * double tap or a retry adds one child.
 */
import { ArrowRight, CheckCircle2, ShieldCheck, UserRoundPlus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import type { Locale } from '../i18n.ts';
import { stringsFor } from '../i18n.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Alert, CheckboxField, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Appear, Spinner, StepSwap, useOnline } from '../ui/motion.tsx';
import type { ClientError } from './client.ts';
import { postJson } from './client.ts';
import { errorText } from './flows.tsx';
import { AuthHeading } from './shell.tsx';

const newKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

export function AddChildForm({ locale, consent }: { locale: Locale; consent: { version: string; body: string } }) {
  const t = stringsFor(locale);
  const id = useId();
  const online = useOnline();
  const [name, setName] = useState('');
  const [grade, setGrade] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ name?: boolean; consent?: boolean }>({});
  const [added, setAdded] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found = { name: !name.trim(), consent: !agreed };
    setFieldErrors(found);
    if (found.name || found.consent) {
      document.getElementById(found.name ? `${id}-name` : `${id}-consent`)?.focus();
      return;
    }
    if (!online) {
      setError('offline');
      return;
    }
    setBusy(true);
    setError(null);
    const r = await postJson<{ fullName?: string }>('/api/family/children', {
      fullName: name,
      gradeLabel: grade,
      consent: true,
      consentVersion: consent.version,
      idempotencyKey: key,
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setAdded(r.data.fullName ?? name.trim());
  };

  const again = () => {
    setName('');
    setGrade('');
    setAgreed(false);
    setKey(newKey());
    setAdded(null);
  };

  const shown = !online ? 'offline' : error;

  return (
    <StepSwap step={added ? 'done' : 'form'}>
      {added ? (
        <div data-state="added" role="status">
          <span className="mb-6 flex size-14 items-center justify-center rounded-[18px] bg-primary text-primary-foreground shadow-soft">
            <CheckCircle2 className="size-7" aria-hidden="true" />
          </span>
          <AuthHeading title={t.childAdded(added)} body={t.childAddedBody} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Button asChild variant="cta" size="lg" className="h-12">
              <a href="/search">
                {t.findCourses}
                <ArrowRight aria-hidden="true" />
              </a>
            </Button>
            <Button type="button" variant="outline" size="lg" className="h-12" onClick={again}>
              <UserRoundPlus aria-hidden="true" />
              {t.addAnother}
            </Button>
          </div>
        </div>
      ) : (
        <form noValidate onSubmit={(e) => void submit(e)}>
          <span className="mb-6 flex size-14 items-center justify-center rounded-[18px] bg-secondary text-secondary-foreground">
            <UserRoundPlus className="size-7" aria-hidden="true" />
          </span>
          <AuthHeading title={t.addChildTitle} body={t.addChildBody} />
          <div className="grid gap-6">
            <div className="grid gap-6 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Field id={`${id}-name`} label={t.childNameLabel} error={fieldErrors.name ? t.childNameError : null}>
                <Input
                  id={`${id}-name`}
                  autoComplete="off"
                  maxLength={120}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setFieldErrors((f) => ({ ...f, name: false }));
                  }}
                  disabled={busy}
                  aria-invalid={fieldErrors.name || undefined}
                  className={cn('h-12 text-base', fieldErrors.name && 'border-destructive/70')}
                />
              </Field>
              <Field id={`${id}-grade`} label={t.childGradeLabel} hint={t.childGradeHint}>
                <Input id={`${id}-grade`} autoComplete="off" maxLength={40} value={grade} onChange={(e) => setGrade(e.target.value)} disabled={busy} className="h-12 text-base" />
              </Field>
            </div>
            <section aria-labelledby={`${id}-consent-title`} className="grid gap-3">
              <h2 id={`${id}-consent-title`} className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                {t.consentTitle}
              </h2>
              <p className="max-h-40 overflow-y-auto rounded-[18px] bg-muted px-4 py-3.5 text-sm leading-relaxed text-foreground/85" tabIndex={0}>
                {consent.body}
              </p>
              <CheckboxField
                id={`${id}-consent`}
                checked={agreed}
                onChange={(v) => {
                  setAgreed(v);
                  setFieldErrors((f) => ({ ...f, consent: false }));
                }}
                invalid={fieldErrors.consent}
              >
                {t.consentAgree}
              </CheckboxField>
              <Appear show={Boolean(fieldErrors.consent)} id="consent-error">
                <p className="px-1 text-[13px] font-medium text-destructive">{t.consentError}</p>
              </Appear>
            </section>
          </div>
          <Appear show={shown !== null} id={shown ?? 'none'}>
            {shown ? (
              <Alert
                tone={shown === 'offline' ? 'offline' : 'error'}
                className="mt-6"
                action={
                  shown === 'expired' ? (
                    <a className="font-bold text-primary underline-offset-4 hover:underline" href="/sign-in?next=%2Ffamily%2Fadd&reason=expired">
                      {t.signIn}
                    </a>
                  ) : null
                }
              >
                {errorText(t, shown)}
              </Alert>
            ) : null}
          </Appear>
          <Button type="submit" size="lg" className="mt-7 h-12 w-full" disabled={busy || !online}>
            {busy ? (
              <>
                <Spinner className="size-5" />
                {t.addingChild}
              </>
            ) : (
              t.addChildButton
            )}
          </Button>
        </form>
      )}
    </StepSwap>
  );
}
