'use client';

/**
 * KYC onboarding (S4-PUB-27): a guided four-step form - the business, its
 * GSTIN and PAN, the payout bank, and a review - beside the status timeline
 * (draft, submitted, in review, approved or rejected with the reason).
 *
 * Every step saves the draft (PUT /v1/vendor/kyc), so a seller can stop and
 * come back. The form checks what it can before sending - a GSTIN's shape,
 * that it carries the PAN, an IFSC, the account typed twice - and the API
 * checks again. Only in draft is anything editable; a submission can be
 * withdrawn to edit it. The account number is sent once and never shown
 * again: the API keeps its last four digits.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, BadgeCheck, BookOpen, Building2, Check, CircleDashed, Clock3, FileCheck2, Landmark, Lock, PencilLine, PencilRuler, ReceiptText, Send, ShieldCheck, Shirt, Undo2, XCircle, type LucideIcon, FlaskConical, Trophy, Armchair, Laptop, SprayCan } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Alert, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Appear, Reveal, Spinner, StepSwap, useOnline } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { StateView, stateOf } from '../ui/states.tsx';
import type { Category, KycDraft, KycField, KycProblem, KycStep, TimelineStep, VendorKyc } from '../vendor/model.ts';
import { KYC_STEPS, checkStep, draftFrom, kycInput, panFromGstin, stateOfGstin, timeline, upper } from '../vendor/model.ts';
import { errorKind, getJson, useSignInOnExpiry } from './data.ts';
import { KycPill, PageHead } from './parts.tsx';

const STEP_LOOK: Record<KycStep, { label: string; Icon: LucideIcon; title: string; body: string }> = {
  business: { label: 'Business', Icon: Building2, title: 'Your business', body: 'The legal name on your GST registration, and what you sell.' },
  tax: { label: 'GSTIN & PAN', Icon: ReceiptText, title: 'Tax details', body: 'Printed on every invoice a family receives, so they must match your registration.' },
  bank: { label: 'Payout bank', Icon: Landmark, title: 'Where your payouts go', body: 'A current account in the business’s name. We keep only its last four digits.' },
  review: { label: 'Review', Icon: FileCheck2, title: 'Review and submit', body: 'Check everything once. After you submit, our team reviews it and a second person approves.' },
};

const PROBLEM: Record<KycProblem, string> = {
  required: 'This is needed.',
  gstin: 'A GSTIN is 15 characters, like 29ABCDE1234F1Z5.',
  pan: 'A PAN is 10 characters, like ABCDE1234F.',
  panMismatch: 'This PAN is not the one your GSTIN carries (characters 3 to 12).',
  ifsc: 'An IFSC is 11 characters, like HDFC0001234 - the fifth is always zero.',
  account: 'An account number is 9 to 18 digits.',
  accountMismatch: 'The two account numbers do not match.',
  categories: 'Choose at least one category.',
};

const BANKS: Record<string, string> = {
  HDFC: 'HDFC Bank', ICIC: 'ICICI Bank', SBIN: 'State Bank of India', UTIB: 'Axis Bank', KKBK: 'Kotak Mahindra Bank',
  PUNB: 'Punjab National Bank', BARB: 'Bank of Baroda', CNRB: 'Canara Bank', UBIN: 'Union Bank of India', IDFB: 'IDFC FIRST Bank',
  YESB: 'Yes Bank', INDB: 'IndusInd Bank', FDRL: 'Federal Bank', KVBL: 'Karur Vysya Bank', TMBL: 'Tamilnad Mercantile Bank',
  IOBA: 'Indian Overseas Bank', IDIB: 'Indian Bank', CBIN: 'Central Bank of India', KARB: 'Karnataka Bank', SIBL: 'South Indian Bank',
};

const CATEGORY_CHOICES: { value: Category; label: string; body: string; Icon: LucideIcon; cover: string }[] = [
  { value: 'uniforms', label: 'Uniforms', body: 'Clothing, sportswear, ties, socks', Icon: Shirt, cover: 'cover-0' },
  { value: 'books', label: 'Books', body: 'Textbooks, workbooks, atlases', Icon: BookOpen, cover: 'cover-1' },
  { value: 'stationery', label: 'Stationery', body: 'Notebooks, kits, art supplies', Icon: PencilRuler, cover: 'cover-3' },
  { value: 'lab_science', label: 'Lab and science', body: 'Apparatus, chemicals, models', Icon: FlaskConical, cover: 'cover-2' },
  { value: 'sports', label: 'Sports', body: 'Kit, equipment, trophies', Icon: Trophy, cover: 'cover-4' },
  { value: 'furniture', label: 'Furniture', body: 'Desks, benches, storage', Icon: Armchair, cover: 'cover-5' },
  { value: 'tech', label: 'Tech', body: 'Projectors, tablets, printers', Icon: Laptop, cover: 'cover-0' },
  { value: 'housekeeping', label: 'Housekeeping', body: 'Cleaning, washroom, first aid', Icon: SprayCan, cover: 'cover-1' },
];

export function KycApp() {
  const online = useOnline();
  const q = useQuery<VendorKyc, Error>({ queryKey: ['kyc'], queryFn: () => getJson<VendorKyc>('/api/vendor/kyc'), staleTime: 30_000 });
  useSignInOnExpiry(q.error);
  if (q.isPending) return <KycSkeleton />;
  if (q.isError) {
    const kind = stateOf(errorKind(q.error, online));
    return (
      <div className="rounded-card border bg-card shadow-soft">
        <StateView kind={kind} onRetry={kind === 'forbidden' ? undefined : () => void q.refetch()} />
      </div>
    );
  }
  return <KycScreen kyc={q.data} />;
}

export function KycScreen({ kyc: initial }: { kyc: VendorKyc }) {
  const client = useQueryClient();
  const [kyc, setKyc] = useState(initial);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setKyc(initial), [initial]);

  const update = (next: VendorKyc) => {
    setKyc(next);
    client.setQueryData(['kyc'], next);
    void client.invalidateQueries({ queryKey: ['overview'] });
  };

  const withdraw = async () => {
    setBusy(true);
    setError(null);
    const r = await postJson<VendorKyc>('/api/vendor/kyc/status', { to: 'draft' });
    setBusy(false);
    if (r.ok) {
      update(r.data);
      setNotice('Your submission is back in draft. Change what you need, then submit again.');
    } else setError(r.error === 'conflict' ? 'Our team has already picked your KYC up for review, so it can no longer be withdrawn.' : 'That did not go through. Try again.');
  };

  return (
    <div data-view="kyc" data-kyc-state={kyc.kycState}>
      <PageHead
        eyebrow={<KycPill state={kyc.kycState} />}
        title={kyc.kycState === 'approved' ? 'You are approved to sell' : 'KYC and business'}
        body={
          kyc.kycState === 'approved'
            ? 'Your business is verified. Schools the platform approves you for can now offer your catalogue.'
            : 'Verify your business once to sell to every school on the network. Save as you go - nothing is sent for review until you submit.'
        }
      />
      <Appear show={notice !== null} id="notice">
        <Alert tone="success" className="mb-5">
          {notice}
        </Alert>
      </Appear>
      <Appear show={error !== null} id="error">
        <Alert className="mb-5">{error}</Alert>
      </Appear>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] xl:items-start">
        <div className="min-w-0">
          {kyc.editable ? (
            <KycStepper
              kyc={kyc}
              onSaved={update}
              onSubmitted={(next) => {
                update(next);
                setNotice('Submitted. Our team reviews every seller by hand - we will email you when there is news.');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          ) : (
            <OnFile kyc={kyc} onWithdraw={kyc.kycState === 'submitted' ? withdraw : undefined} busy={busy} />
          )}
        </div>
        <div className="grid min-w-0 gap-5">
          <Reveal>
            <Timeline kyc={kyc} />
          </Reveal>
          <Reveal delay={0.05}>
            <WhatWeCheck />
          </Reveal>
        </div>
      </div>
    </div>
  );
}

// -------------------------------------------------------------- stepper

function StepRail({ step, done, onGo }: { step: KycStep; done: Record<KycStep, boolean>; onGo: (s: KycStep) => void }) {
  const at = KYC_STEPS.indexOf(step);
  return (
    <ol className="relative grid grid-cols-4 gap-1" aria-label="KYC steps">
      <span className="absolute left-[12.5%] right-[12.5%] top-5 h-[3px] rounded-full bg-muted" aria-hidden="true" />
      <motion.span
        className="absolute left-[12.5%] top-5 h-[3px] rounded-full bg-gradient-to-r from-primary to-[color-mix(in_oklab,var(--primary)_55%,var(--cover3-from))]"
        aria-hidden="true"
        initial={false}
        animate={{ width: `${(at / 3) * 75}%` }}
        transition={{ type: 'spring', stiffness: 260, damping: 32 }}
      />
      {KYC_STEPS.map((s, i) => {
        const { label, Icon } = STEP_LOOK[s];
        const current = s === step;
        const complete = done[s] && i < at;
        return (
          <li key={s} className="relative flex flex-col items-center gap-2 text-center">
            <button
              type="button"
              onClick={() => onGo(s)}
              aria-current={current ? 'step' : undefined}
              aria-label={`${label}${complete ? ', done' : ''}`}
              className={cn(
                'grid size-10 place-items-center rounded-full border-2 bg-card transition-colors',
                current ? 'border-primary text-primary shadow-[0_0_0_5px_color-mix(in_srgb,var(--primary)_14%,transparent)]' : complete ? 'border-primary bg-primary text-white' : 'border-border text-muted-foreground',
              )}
            >
              {complete ? <Check className="size-[18px]" strokeWidth={3} aria-hidden="true" /> : <Icon className="size-[18px]" aria-hidden="true" />}
            </button>
            <span className={cn('text-[12px] font-semibold leading-tight sm:text-[13px]', current ? 'text-ink' : 'text-muted-foreground')}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function KycStepper({ kyc, onSaved, onSubmitted }: { kyc: VendorKyc; onSaved: (k: VendorKyc) => void; onSubmitted: (k: VendorKyc) => void }) {
  const hasAccount = kyc.bankAccountLast4 !== null;
  const [d, setD] = useState<KycDraft>(() => draftFrom(kyc));
  const first = KYC_STEPS.find((s) => s !== 'review' && Object.keys(checkStep(s, draftFrom(kyc), hasAccount)).length > 0) ?? 'review';
  const [step, setStep] = useState<KycStep>(first);
  const [shown, setShown] = useState<Partial<Record<KycStep, boolean>>>({});
  const [busy, setBusy] = useState<null | 'save' | 'submit'>(null);
  const [error, setError] = useState<string | null>(null);
  const [serverField, setServerField] = useState<Partial<Record<KycField, string>>>({});
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const problems = checkStep(step, d, hasAccount);
  const done = Object.fromEntries(KYC_STEPS.map((s) => [s, Object.keys(checkStep(s, d, hasAccount)).length === 0])) as Record<KycStep, boolean>;
  const err = (f: KycField): string | null => serverField[f] ?? (shown[step] && problems[f] ? PROBLEM[problems[f]!] : null);
  const set = (patch: Partial<KycDraft>) => {
    setD((x) => ({ ...x, ...patch }));
    setServerField({});
  };

  const save = async (): Promise<VendorKyc | null> => {
    setBusy('save');
    setError(null);
    const r = await postJson<VendorKyc>('/api/vendor/kyc', kycInput(d));
    setBusy(null);
    if (r.ok) {
      setSavedAt(new Date());
      onSaved(r.data);
      // The account number is sent once; the API keeps four digits of it.
      if (d.bankAccountNumber) setD((x) => ({ ...x, bankAccountNumber: '', confirmAccountNumber: '' }));
      return r.data;
    }
    const field = r.detail?.['field'];
    if (r.error === 'conflict' && field === 'gstin') setServerField({ gstin: 'This GSTIN is already registered to another seller on the network.' });
    else if (r.error === 'invalid' && field === 'pan') setServerField({ pan: PROBLEM.panMismatch });
    else if (r.error === 'invalid' && typeof field === 'string') setServerField({ [field as KycField]: 'Our check did not accept this. Look at it again.' });
    else if (r.error === 'conflict') setError('Your KYC is no longer in draft, so it cannot be changed here. Reload to see where it is.');
    else setError(r.error === 'offline' ? 'You are offline. Your changes are still here - save again when you are back.' : 'We could not save that. Try again in a moment.');
    return null;
  };

  const next = async () => {
    setShown((s) => ({ ...s, [step]: true }));
    if (Object.keys(problems).length > 0) return;
    const saved = await save();
    if (!saved) return;
    const i = KYC_STEPS.indexOf(step);
    setStep(KYC_STEPS[Math.min(3, i + 1)]!);
  };

  const submit = async () => {
    setShown({ business: true, tax: true, bank: true, review: true });
    if (Object.keys(checkStep('review', d, hasAccount)).length > 0) {
      setError('A few details are missing. The steps marked above will show you where.');
      return;
    }
    const saved = await save();
    if (!saved) return;
    setBusy('submit');
    const r = await postJson<VendorKyc>('/api/vendor/kyc/status', { to: 'submitted' });
    setBusy(null);
    if (r.ok) onSubmitted(r.data);
    else setError(r.error === 'conflict' ? 'Something is still missing for approval. Check each step.' : 'We could not submit that. Try again in a moment.');
  };

  const look = STEP_LOOK[step];
  const gstState = d.gstin.length >= 2 ? stateOfGstin(d.gstin) : null;
  const carried = panFromGstin(d.gstin);
  const bank = d.bankIfsc.length >= 4 ? BANKS[d.bankIfsc.slice(0, 4)] : undefined;

  return (
    <section className="overflow-hidden rounded-card border bg-card shadow-card" data-step={step}>
      <div className="border-b bg-gradient-to-b from-background to-card px-5 pb-5 pt-6 sm:px-8">
        <StepRail step={step} done={done} onGo={(s) => setStep(s)} />
      </div>
      <div className="px-5 py-6 sm:px-8 sm:py-8">
        <StepSwap step={step}>
          <div>
            <div className="mb-6 flex items-start gap-4">
              <span className="grid size-11 flex-none place-items-center rounded-[13px] bg-accent text-primary">
                <look.Icon className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">{look.title}</h2>
                <p className="mt-0.5 text-[14px] text-muted-foreground">{look.body}</p>
              </div>
            </div>
            <Appear show={error !== null} id="step-error">
              <Alert className="mb-5">{error}</Alert>
            </Appear>

            {step === 'business' ? (
              <div className="grid gap-6">
                <Field id="legalName" label="Legal name" hint="Exactly as on your GST registration certificate." error={err('legalName')}>
                  <Input id="legalName" autoComplete="organization" placeholder="Sri Lakshmi Garments Private Limited" value={d.legalName} onChange={(e) => set({ legalName: e.target.value })} aria-invalid={!!err('legalName') || undefined} />
                </Field>
                <fieldset>
                  <legend className="mb-3 text-sm font-semibold">What you will sell</legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {CATEGORY_CHOICES.map(({ value, label, body, Icon, cover }) => {
                      const on = d.categories.includes(value);
                      return (
                        <motion.button
                          key={value}
                          type="button"
                          aria-pressed={on}
                          whileTap={{ scale: 0.98 }}
                          onClick={() => set({ categories: on ? d.categories.filter((c) => c !== value) : [...d.categories, value] })}
                          className={cn('relative overflow-hidden rounded-[16px] border bg-card p-4 text-left transition-colors hover:border-primary/40', on && 'border-primary ring-1 ring-primary')}
                        >
                          <span className={cn('grid size-10 place-items-center rounded-[12px] text-white', cover)}>
                            <Icon className="size-5" aria-hidden="true" />
                          </span>
                          <span className="mt-3 block text-[15px] font-semibold text-ink">{label}</span>
                          <span className="block text-[13px] text-muted-foreground">{body}</span>
                          <span className={cn('absolute right-3 top-3 grid size-5 place-items-center rounded-full border-2', on ? 'border-primary bg-primary text-white' : 'border-border')} aria-hidden="true">
                            {on ? <Check className="size-3" strokeWidth={3.5} /> : null}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                  {err('categories') ? <p className="mt-2 text-[13px] font-medium text-destructive">{err('categories')}</p> : null}
                </fieldset>
              </div>
            ) : step === 'tax' ? (
              <div className="grid gap-6">
                <Field
                  id="gstin"
                  label="GSTIN"
                  error={err('gstin')}
                  hint={gstState ? `Registered in ${gstState}.` : 'The 15-character number on your GST certificate.'}
                >
                  <Input id="gstin" autoComplete="off" spellCheck={false} maxLength={15} placeholder="29ABCDE1234F1Z5" value={d.gstin} onChange={(e) => set({ gstin: upper(e.target.value).slice(0, 15) })} className="font-mono uppercase tracking-[0.08em]" aria-invalid={!!err('gstin') || undefined} />
                </Field>
                <Field id="pan" label="PAN of the business" error={err('pan')} hint="The PAN your GSTIN carries. We show it only to you.">
                  <div className="flex gap-2">
                    <Input id="pan" autoComplete="off" spellCheck={false} maxLength={10} placeholder="ABCDE1234F" value={d.pan} onChange={(e) => set({ pan: upper(e.target.value).slice(0, 10) })} className="font-mono uppercase tracking-[0.08em]" aria-invalid={!!err('pan') || undefined} />
                    {carried && carried !== d.pan ? (
                      <Button type="button" variant="secondary" onClick={() => set({ pan: carried })} className="flex-none">
                        Use {carried}
                      </Button>
                    ) : null}
                  </div>
                </Field>
                <div className="flex items-start gap-3 rounded-[14px] border border-dashed bg-muted/50 p-4 text-[13px] text-muted-foreground">
                  <Lock className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" />
                  Your GSTIN appears on every invoice, as the law requires. Your PAN is seen in full only by you; our team sees its last four characters.
                </div>
              </div>
            ) : step === 'bank' ? (
              <div className="grid gap-6">
                <Field id="holder" label="Account holder name" hint="Usually the legal name of the business." error={err('bankAccountHolder')}>
                  <Input id="holder" autoComplete="off" value={d.bankAccountHolder} placeholder="As printed on your cheque book" onChange={(e) => set({ bankAccountHolder: e.target.value })} aria-invalid={!!err('bankAccountHolder') || undefined} />
                </Field>
                <Field id="ifsc" label="IFSC" error={err('bankIfsc')} hint={bank ? bank : 'On your cheque book or passbook.'}>
                  <Input id="ifsc" autoComplete="off" spellCheck={false} maxLength={11} placeholder="HDFC0001234" value={d.bankIfsc} onChange={(e) => set({ bankIfsc: upper(e.target.value).slice(0, 11) })} className="font-mono uppercase tracking-[0.08em]" aria-invalid={!!err('bankIfsc') || undefined} />
                </Field>
                <div className="grid gap-6 sm:grid-cols-2">
                  <Field id="account" label="Account number" error={err('bankAccountNumber')} hint={hasAccount ? `On file: ••${kyc.bankAccountLast4}. Leave blank to keep it.` : undefined}>
                    <Input id="account" type="password" inputMode="numeric" autoComplete="off" maxLength={18} value={d.bankAccountNumber} onChange={(e) => set({ bankAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 18) })} className="font-mono tracking-[0.12em]" aria-invalid={!!err('bankAccountNumber') || undefined} />
                  </Field>
                  <Field id="confirm" label="Account number, again" error={err('confirmAccountNumber')}>
                    <Input id="confirm" inputMode="numeric" autoComplete="off" maxLength={18} value={d.confirmAccountNumber} onChange={(e) => set({ confirmAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 18) })} className="font-mono tracking-[0.12em]" aria-invalid={!!err('confirmAccountNumber') || undefined} onPaste={(e) => e.preventDefault()} />
                  </Field>
                </div>
                <div className="flex items-start gap-3 rounded-[14px] border border-dashed bg-muted/50 p-4 text-[13px] text-muted-foreground">
                  <ShieldCheck className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" />
                  The full number goes to the payment aggregator, which pays you. We keep only its last four digits, and changing it later takes two of our people to approve.
                </div>
              </div>
            ) : (
              <Review d={d} kyc={kyc} onEdit={setStep} />
            )}
          </div>
        </StepSwap>
      </div>
      <div className="flex flex-col-reverse gap-3 border-t bg-muted/40 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <p className="text-[13px] text-muted-foreground" aria-live="polite">
          {savedAt ? `Saved at ${savedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : 'Saved each time you continue.'}
        </p>
        <div className="flex gap-2">
          {step !== 'business' ? (
            <Button type="button" variant="outline" onClick={() => setStep(KYC_STEPS[KYC_STEPS.indexOf(step) - 1]!)} disabled={busy !== null}>
              <ArrowLeft aria-hidden="true" /> Back
            </Button>
          ) : null}
          {step === 'review' ? (
            <Button type="button" onClick={() => void submit()} disabled={busy !== null} className="flex-1 sm:flex-none">
              {busy ? <Spinner /> : <Send aria-hidden="true" />}
              Submit for review
            </Button>
          ) : (
            <Button type="button" onClick={() => void next()} disabled={busy !== null} className="flex-1 sm:flex-none">
              {busy ? <Spinner /> : null}
              Save and continue <ArrowRight aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

function Row({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="grid gap-0.5 py-3 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-4">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className={cn('min-w-0 break-words text-[15px] font-medium text-ink', mono && 'font-mono tracking-[0.05em]')}>{value || <span className="text-muted-foreground">Not given</span>}</dd>
    </div>
  );
}

const catNames = (cs: Category[]) => cs.map((c) => CATEGORY_CHOICES.find((x) => x.value === c)?.label ?? c).join(', ');

function Review({ d, kyc, onEdit }: { d: KycDraft; kyc: VendorKyc; onEdit: (s: KycStep) => void }) {
  const groups: { step: KycStep; rows: [string, ReactNode, boolean?][] }[] = [
    { step: 'business', rows: [['Legal name', d.legalName], ['Categories', catNames(d.categories)]] },
    { step: 'tax', rows: [['GSTIN', d.gstin, true], ['PAN', d.pan, true], ['State', stateOfGstin(d.gstin)]] },
    {
      step: 'bank',
      rows: [
        ['Account holder', d.bankAccountHolder],
        ['IFSC', d.bankIfsc, true],
        ['Account', d.bankAccountNumber ? `••${d.bankAccountNumber.slice(-4)}` : kyc.bankAccountLast4 ? `••${kyc.bankAccountLast4}` : '', true],
      ],
    },
  ];
  return (
    <div className="grid gap-4">
      {groups.map((g) => (
        <div key={g.step} className="rounded-[16px] border px-4 sm:px-5">
          <div className="flex items-center justify-between border-b py-3">
            <p className="text-[14px] font-semibold text-ink">{STEP_LOOK[g.step].title}</p>
            <Button type="button" variant="ghost" size="xs" onClick={() => onEdit(g.step)}>
              <PencilLine aria-hidden="true" /> Edit
            </Button>
          </div>
          <dl className="divide-y">
            {g.rows.map(([label, value, mono]) => (
              <Row key={label} label={label} value={value} mono={mono ?? false} />
            ))}
          </dl>
        </div>
      ))}
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        By submitting you confirm these details are the business&apos;s own and correct. Our team checks them against the GST and bank records before a second
        reviewer approves.
      </p>
    </div>
  );
}

// ---------------------------------------------------------- not editable

function OnFile({ kyc, onWithdraw, busy }: { kyc: VendorKyc; onWithdraw: (() => void) | undefined; busy: boolean }) {
  return (
    <section className="overflow-hidden rounded-card border bg-card shadow-card" data-part="on-file">
      {kyc.kycState === 'approved' ? (
        <div className="band relative overflow-hidden px-6 py-7 text-white sm:px-8">
          <div className="dots pointer-events-none absolute inset-0 text-white/40 [mask-image:radial-gradient(50%_90%_at_90%_10%,black,transparent)]" />
          <BadgeCheck className="relative size-9 text-cta" aria-hidden="true" />
          <p className="relative mt-3 text-[22px] font-semibold tracking-[-0.02em]">{kyc.displayName} is verified</p>
          <p className="relative mt-1 max-w-lg text-[14px] text-white/70">
            {kyc.linkedAccountRecorded ? 'Your payout account is linked with the payment aggregator.' : 'Our team is linking your payout account with the payment aggregator.'} To change
            the bank, go to Payouts - it takes two approvals.
          </p>
        </div>
      ) : null}
      <div className="px-5 py-6 sm:px-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-ink">What we have on file</h2>
          <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <Lock className="size-3.5" aria-hidden="true" /> Locked while {kyc.kycState === 'approved' ? 'approved' : 'in review'}
          </span>
        </div>
        <dl className="mt-3 divide-y">
          <Row label="Business" value={kyc.displayName} />
          <Row label="Legal name" value={kyc.legalName} />
          <Row label="Categories" value={catNames(kyc.categories)} />
          <Row label="GSTIN" value={kyc.gstin} mono />
          <Row label="PAN" value={kyc.pan} mono />
          <Row label="Payout account" value={kyc.bankAccountLast4 ? `${kyc.bankAccountHolder ?? ''} · ${kyc.bankIfsc ?? ''} · ••${kyc.bankAccountLast4}` : ''} />
          <Row label="Commission" value={kyc.commissionRateBp ? `${(kyc.commissionRateBp / 100).toLocaleString('en-IN')}% of the taxable value, plus GST on it` : 'Agreed during review'} />
        </dl>
        {onWithdraw ? (
          <div className="mt-5 flex flex-col gap-3 rounded-[16px] border border-dashed bg-muted/50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[14px] text-muted-foreground">Spotted a mistake? Withdraw the submission, fix it and submit again - until our team picks it up.</p>
            <Button variant="outline" onClick={onWithdraw} disabled={busy} className="flex-none">
              {busy ? <Spinner /> : <Undo2 aria-hidden="true" />}
              Withdraw to edit
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

// ------------------------------------------------------------- timeline

const STAGE: Record<TimelineStep['stage'], { label: string; Icon: LucideIcon; waiting: string }> = {
  draft: { label: 'Draft started', Icon: PencilLine, waiting: 'Fill in your details' },
  submitted: { label: 'Submitted for review', Icon: Send, waiting: 'Submit when every step is done' },
  under_review: { label: 'In review', Icon: Clock3, waiting: 'Our team checks GST and bank records' },
  decided: { label: 'Approved', Icon: BadgeCheck, waiting: 'A second reviewer approves' },
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;

export function Timeline({ kyc }: { kyc: VendorKyc }) {
  const steps = timeline(kyc);
  return (
    <section className="rounded-card border bg-card p-5 shadow-soft sm:p-6" data-part="timeline">
      <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">Status</h2>
      <p className="mt-0.5 text-[13px] text-muted-foreground">Every move on your KYC, with who made it.</p>
      <ol className="mt-5">
        {steps.map((s, i) => {
          const look = STAGE[s.stage];
          const failed = s.state === 'failed';
          const label = s.stage === 'decided' && s.outcome && s.outcome !== 'approved' ? (s.outcome === 'rejected' ? 'Rejected' : 'Suspended') : look.label;
          const Icon = failed ? XCircle : s.state === 'upcoming' ? CircleDashed : look.Icon;
          return (
            <li key={s.stage} className="relative flex gap-4 pb-6 last:pb-0" data-stage={s.stage} data-state={s.state}>
              {i < steps.length - 1 ? (
                <span className={cn('absolute left-[17px] top-10 bottom-1 w-[2px] rounded-full', s.state === 'done' ? 'bg-primary/60' : 'bg-border')} aria-hidden="true" />
              ) : null}
              <span
                className={cn(
                  'relative grid size-9 flex-none place-items-center rounded-full',
                  s.state === 'done' && 'bg-primary text-white',
                  s.state === 'current' && 'bg-accent text-primary ring-4 ring-primary/10',
                  s.state === 'upcoming' && 'border-2 border-dashed border-border bg-card text-muted-foreground',
                  failed && 'bg-destructive text-white',
                )}
              >
                <Icon className="size-[17px]" aria-hidden="true" />
                {s.state === 'current' ? (
                  <motion.span
                    className="absolute inset-0 rounded-full border-2 border-primary/40"
                    animate={{ scale: [1, 1.35], opacity: [0.8, 0] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                    aria-hidden="true"
                  />
                ) : null}
              </span>
              <div className="min-w-0 pt-1">
                <p className={cn('text-[14px] font-semibold', s.state === 'upcoming' ? 'text-muted-foreground' : 'text-ink', failed && 'text-destructive')}>{label}</p>
                <p className="text-[13px] text-muted-foreground">
                  {s.at ? `${when(s.at)}${s.by ? ` · ${s.by}` : ''}` : s.state === 'current' ? 'You are here' : look.waiting}
                </p>
                {s.reason ? (
                  <p className="mt-2 rounded-[12px] border border-destructive/20 bg-destructive/[0.05] px-3 py-2 text-[13px] leading-relaxed text-destructive">{s.reason}</p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function WhatWeCheck() {
  return (
    <section className="rounded-card border bg-gradient-to-b from-accent/50 to-card p-5 shadow-soft sm:p-6">
      <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">What our team checks</h2>
      <ul className="mt-4 grid gap-3 text-[14px]">
        {[
          ['Your GSTIN is active, and its legal name matches.', ReceiptText],
          ['The PAN is the one the GSTIN carries.', ShieldCheck],
          ['The bank account is the business’s own.', Landmark],
          ['Two different people review and approve.', BadgeCheck],
        ].map(([text, Icon]) => {
          const I = Icon as LucideIcon;
          return (
            <li key={text as string} className="flex items-start gap-3">
              <span className="grid size-7 flex-none place-items-center rounded-[9px] bg-card text-primary shadow-soft">
                <I className="size-3.5" aria-hidden="true" />
              </span>
              <span className="pt-0.5 text-muted-foreground">{text as string}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function KycSkeleton() {
  return (
    <div data-view="kyc" data-state="loading" aria-busy="true">
      <div className="mb-8 grid gap-2.5">
        <Skeleton className="h-5 rounded-full" width={90} />
        <Skeleton className="h-8" width={240} />
        <Skeleton className="h-4" width="60%" />
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="rounded-card border bg-card p-8 shadow-card">
          <div className="grid grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="grid justify-items-center gap-2">
                <Skeleton className="size-10 rounded-full" />
                <Skeleton className="h-3" width="70%" />
              </div>
            ))}
          </div>
          <Skeleton className="mt-10 h-6" width={200} />
          <Skeleton className="mt-6 h-11 rounded-[14px]" />
          <Skeleton className="mt-6 h-28 rounded-[16px]" />
        </div>
        <div className="rounded-card border bg-card p-6 shadow-soft">
          <Skeleton className="h-4" width={80} />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="mt-6 flex gap-4">
              <Skeleton className="size-9 rounded-full" />
              <div className="flex-1">
                <Skeleton className="h-4" width="60%" />
                <Skeleton className="mt-2 h-3" width="80%" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
