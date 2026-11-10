/**
 * A creator's KYC, as the studio reads and checks it (S4-PUB-05 on S4-PAY-01).
 *
 * Pure: the same checks run in the browser, as the creator types, and on this
 * site's server, before anything is sent to the API. The API checks again;
 * these exist so a typo is caught on the field it is in, not as a refusal.
 *
 * What comes back from the API is copied field by field into `StudioKyc`, so
 * nothing the API adds later reaches the page by accident. The API never
 * returns the full PAN or account number - it does not keep them - and the
 * page never shows back what was typed: after a submission the form is
 * emptied and only the masked facts are drawn.
 */

export const KYC_STATES = ['draft', 'submitted', 'active', 'needs_info', 'rejected', 'suspended'] as const;
export type KycState = (typeof KYC_STATES)[number];

export interface StudioKyc {
  state: KycState;
  canSell: boolean;
  revision: number;
  legalName: string | null;
  panMasked: string | null;
  bankIfsc: string | null;
  bankAccountLast4: string | null;
  routeStatus: string | null;
  routeError: string | null;
  routeSetUp: boolean;
  reason: string | null;
  submittedAt: string | null;
  activatedAt: string | null;
  stateChangedAt: string | null;
}

export interface StudioProfile {
  displayName: string;
  legalName: string;
  stateName: string;
  phone: string;
  createdAt: string;
  bio: string | null;
  subjects: string[];
  /** When the photograph last changed, or null when there is none: a cache-busting version. */
  photoUpdatedAt: string | null;
}

/** What the profile form may change (S4-PUB-09). */
export interface ProfileForm {
  displayName: string;
  bio: string;
  subjects: string[];
}

export const PROFILE_LIMITS = { displayName: 120, bio: 600, subjects: 8, subject: 40 } as const;

/** The form's problems, field by field, before a round trip. Empty when it may be sent. */
export function checkProfile(form: ProfileForm): Partial<Record<keyof ProfileForm, 'required' | 'long' | 'many'>> {
  const problems: Partial<Record<keyof ProfileForm, 'required' | 'long' | 'many'>> = {};
  const name = form.displayName.trim();
  if (!name) problems.displayName = 'required';
  else if (name.length > PROFILE_LIMITS.displayName) problems.displayName = 'long';
  if (form.bio.trim().length > PROFILE_LIMITS.bio) problems.bio = 'long';
  const subjects = form.subjects.map((x) => x.trim()).filter(Boolean);
  if (subjects.length > PROFILE_LIMITS.subjects) problems.subjects = 'many';
  else if (subjects.some((x) => x.length > PROFILE_LIMITS.subject)) problems.subjects = 'long';
  return problems;
}

const str =(v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** The API's KYC, reduced to what the studio draws. Null when it is not a KYC at all. */
export function readKyc(raw: unknown): StudioKyc | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const state = r['state'];
  if (typeof state !== 'string' || !(KYC_STATES as readonly string[]).includes(state)) return null;
  const pan = str(r['panMasked']);
  const last4 = str(r['bankAccountLast4']);
  return {
    state: state as KycState,
    canSell: r['canSell'] === true,
    revision: typeof r['revision'] === 'number' ? r['revision'] : 0,
    legalName: str(r['legalName']),
    // Belt and braces: only ever a masked PAN and four digits, whatever arrives.
    panMasked: pan && /^X{6}[0-9A-Z]{4}$/i.test(pan) ? pan.toUpperCase() : null,
    bankIfsc: str(r['bankIfsc'])?.toUpperCase() ?? null,
    bankAccountLast4: last4 && /^[0-9]{4}$/.test(last4) ? last4 : null,
    routeStatus: str(r['routeStatus']),
    routeError: str(r['routeError']),
    routeSetUp: r['routeSetUp'] === true,
    reason: str(r['reason']),
    submittedAt: str(r['submittedAt']),
    activatedAt: str(r['activatedAt']),
    stateChangedAt: str(r['stateChangedAt']),
  };
}

export function readProfile(raw: unknown): StudioProfile | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const displayName = str(r['displayName']);
  if (!displayName) return null;
  return {
    displayName,
    legalName: str(r['legalName']) ?? displayName,
    stateName: str(r['stateName']) ?? '',
    phone: str(r['phone']) ?? '',
    createdAt: str(r['createdAt']) ?? '',
    bio: str(r['bio']),
    subjects: Array.isArray(r['subjects']) ? r['subjects'].filter((x): x is string => typeof x === 'string' && x.length > 0) : [],
    photoUpdatedAt: str(r['photoUpdatedAt']),
  };
}

/** "+919876543210" -> "+91 ••••• •3210": enough to recognise, not to copy. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 4 ? `+91 ••••• •${digits.slice(-4)}` : '';
}

// --------------------------------------------------------------- the form

export interface KycForm {
  legalName: string;
  pan: string;
  accountNumber: string;
  accountConfirm: string;
  ifsc: string;
  email: string;
  street: string;
  city: string;
  postalCode: string;
}

export type KycField = keyof KycForm;
export type KycProblem = 'required' | 'pan' | 'account' | 'accountMatch' | 'ifsc' | 'email' | 'postalCode' | 'tooLong';
export type KycErrors = Partial<Record<KycField, KycProblem>>;

export const emptyKycForm = (legalName = ''): KycForm => ({
  legalName,
  pan: '',
  accountNumber: '',
  accountConfirm: '',
  ifsc: '',
  email: '',
  street: '',
  city: '',
  postalCode: '',
});

export const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT = /^[0-9]{9,18}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PIN = /^[1-9][0-9]{5}$/;

/** What the creator typed, tidied: capitals for PAN and IFSC, no spaces in numbers. */
export function tidyKyc(form: KycForm): KycForm {
  const squash = (s: string) => s.trim().replace(/\s+/g, ' ');
  return {
    legalName: squash(form.legalName),
    pan: form.pan.replace(/\s/g, '').toUpperCase(),
    accountNumber: form.accountNumber.replace(/[\s-]/g, ''),
    accountConfirm: form.accountConfirm.replace(/[\s-]/g, ''),
    ifsc: form.ifsc.replace(/\s/g, '').toUpperCase(),
    email: form.email.trim(),
    street: squash(form.street),
    city: squash(form.city),
    postalCode: form.postalCode.replace(/\s/g, ''),
  };
}

/** The steps of the form, and which fields each one holds. */
export const KYC_STEPS = [
  { key: 'identity', fields: ['legalName', 'pan'] },
  { key: 'bank', fields: ['accountNumber', 'accountConfirm', 'ifsc'] },
  { key: 'contact', fields: ['email', 'street', 'city', 'postalCode'] },
] as const satisfies readonly { key: string; fields: readonly KycField[] }[];

export type KycStepKey = (typeof KYC_STEPS)[number]['key'];

/** Every problem with the form, or only those in the given fields. */
export function checkKyc(input: KycForm, only?: readonly KycField[]): KycErrors {
  const f = tidyKyc(input);
  const errors: KycErrors = {};
  const set = (field: KycField, problem: KycProblem) => {
    if (!only || only.includes(field)) errors[field] ??= problem;
  };
  if (!f.legalName) set('legalName', 'required');
  else if (f.legalName.length > 160) set('legalName', 'tooLong');
  if (!f.pan) set('pan', 'required');
  else if (!PAN.test(f.pan)) set('pan', 'pan');
  if (!f.accountNumber) set('accountNumber', 'required');
  else if (!ACCOUNT.test(f.accountNumber)) set('accountNumber', 'account');
  if (!f.accountConfirm) set('accountConfirm', 'required');
  else if (f.accountConfirm !== f.accountNumber) set('accountConfirm', 'accountMatch');
  if (!f.ifsc) set('ifsc', 'required');
  else if (!IFSC.test(f.ifsc)) set('ifsc', 'ifsc');
  if (!f.email) set('email', 'required');
  else if (!EMAIL.test(f.email) || f.email.length > 200) set('email', 'email');
  if (!f.street) set('street', 'required');
  else if (f.street.length > 200) set('street', 'tooLong');
  if (!f.city) set('city', 'required');
  else if (f.city.length > 80) set('city', 'tooLong');
  if (!f.postalCode) set('postalCode', 'required');
  else if (!PIN.test(f.postalCode)) set('postalCode', 'postalCode');
  return errors;
}

/** The body the API takes. The confirmation is the form's, not the API's. */
export function kycBody(form: KycForm): Record<string, unknown> {
  const f = tidyKyc(form);
  return {
    legalName: f.legalName,
    pan: f.pan,
    accountNumber: f.accountNumber,
    ifsc: f.ifsc,
    email: f.email,
    address: { street: f.street, city: f.city, postalCode: f.postalCode },
  };
}

// ------------------------------------------------------------ the journey

export type StageStatus = 'done' | 'current' | 'waiting' | 'blocked';

export interface Stage {
  key: 'details' | 'bank' | 'review' | 'sell';
  status: StageStatus;
}

/**
 * The four stages a creator walks through, and where this KYC stands on them:
 * send your details, Route verifies the bank account, the platform approves,
 * and you are on sale.
 */
export function kycStages(kyc: StudioKyc): Stage[] {
  const s = (key: Stage['key'], status: StageStatus): Stage => ({ key, status });
  switch (kyc.state) {
    case 'draft':
      return [s('details', 'current'), s('bank', 'waiting'), s('review', 'waiting'), s('sell', 'waiting')];
    case 'submitted':
      return kyc.routeSetUp
        ? [s('details', 'done'), s('bank', 'done'), s('review', 'current'), s('sell', 'waiting')]
        : [s('details', 'done'), s('bank', kyc.routeError ? 'blocked' : 'current'), s('review', 'waiting'), s('sell', 'waiting')];
    case 'needs_info':
      return [s('details', 'blocked'), s('bank', 'waiting'), s('review', 'waiting'), s('sell', 'waiting')];
    case 'rejected':
      return [s('details', 'done'), s('bank', 'done'), s('review', 'blocked'), s('sell', 'waiting')];
    case 'suspended':
      return [s('details', 'done'), s('bank', 'done'), s('review', 'done'), s('sell', 'blocked')];
    case 'active':
      return [s('details', 'done'), s('bank', 'done'), s('review', 'done'), s('sell', 'done')];
  }
}

/**
 * What the KYC screen says about payouts while the details are saved but not
 * set up at Route. `notConfigured`: this deployment has no Route keys, nobody's
 * fault, and one button connects the saved details later. `refused`: Route said
 * no, and the creator corrects the form. Null: nothing to say.
 */
export type PayoutsView = 'notConfigured' | 'refused' | null;

/** True for the API's "Route is not configured on this deployment" (any case). */
export const routeNotConfigured = (routeError: string | null): boolean => routeError !== null && /route is not configured/i.test(routeError);

export function payoutsView(kyc: StudioKyc): PayoutsView {
  if (kyc.state !== 'submitted' || kyc.routeSetUp || !kyc.routeError) return null;
  return routeNotConfigured(kyc.routeError) ? 'notConfigured' : 'refused';
}

/**
 * Whether the form is open. A refusal opens it; "not configured" keeps it shut
 * (nothing more to type) unless the creator chose to send again, or the API
 * said the saved details were not kept.
 */
export function kycFormOpen(kyc: StudioKyc, opts: { changing: boolean; resubmit: boolean }): boolean {
  if (!canSubmit(kyc.state)) return false;
  if (kyc.state === 'draft' || kyc.state === 'needs_info') return true;
  if (kyc.state === 'active') return opts.changing;
  const view = payoutsView(kyc);
  return view === 'refused' || (view === 'notConfigured' && opts.resubmit);
}

/** Whether the creator can (re)submit the form from this state. */
export const canSubmit = (state: KycState): boolean => state === 'draft' || state === 'needs_info' || state === 'submitted' || state === 'active';
