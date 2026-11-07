import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Alumni and donations, from `/v1/alumni` and `/v1/donations` (S4-API-09; the
 * screen is S4-WEB-06).
 *
 * Two modules. `alumni` is the opt-in register and what alumni give back;
 * `donations` is money - campaigns, donations, 80G receipts, Form 10BD - and
 * every route on it needs a grant with no scope. A donor's PAN arrives masked
 * unless the person holds the finance permission; the API decides, and this
 * file never unmasks anything.
 *
 * `error` is read for the API's own sentence on a 400, 403, 409 or 422 - "an
 * 80G receipt above Rs 2,000 needs the donor's PAN" is the API's to say.
 */
export type AlumniOverview = components['schemas']['AlumniOverview'];
export type AlumniPage = components['schemas']['AlumniPage'];
export type AlumnusView = components['schemas']['AlumnusView'];
export type GiveBackSummary = components['schemas']['GiveBackSummary'];
export type GiveBackView = components['schemas']['GiveBackView'];
export type DonationsOverview = components['schemas']['DonationsOverview'];
export type CampaignView = components['schemas']['CampaignView'];
export type DonationView = components['schemas']['DonationView'];
export type DonationPage = components['schemas']['DonationPage'];
export type ReceiptView = components['schemas']['ReceiptView'];
export type RegistrationView = components['schemas']['RegistrationView'];
export type DonationCheckout = components['schemas']['DonationCheckout'];
export type OptInSource = AlumnusView['optInSource'];
export type GiveBackKind = GiveBackView['kind'];
export type OfflineMode = 'cash' | 'cheque' | 'bank_transfer';
export type DonationType = CampaignView['donationType'];

export interface AlumnusDraft {
  branchId: string;
  fullName: string;
  batchYear: number;
  optInSource: OptInSource;
  contactConsent: boolean;
  email?: string;
  phone?: string;
  city?: string;
  occupation?: string;
}

export interface GiveBackDraft {
  kind: GiveBackKind;
  note: string;
  happenedOn: string;
}

export interface CampaignDraft {
  branchId: string;
  name: string;
  purpose?: string;
  goalPaise?: number;
  startsOn: string;
  endsOn?: string;
  donationType: DonationType;
}

export interface DonorDraft {
  campaignId?: string;
  branchId?: string;
  alumnusId?: string;
  donorName: string;
  donorEmail?: string;
  donorPhone?: string;
  donorAddress?: string;
  donorPan?: string;
  amountPaise: number;
  wants80g: boolean;
  idempotencyKey: string;
}

export interface DonationDraft extends DonorDraft {
  mode: OfflineMode;
  instrumentRef?: string;
  receivedOn?: string;
}

export interface RegistrationDraft {
  trustName: string;
  trustPan: string;
  trustAddress?: string;
  registrationNo: string;
  validFrom: string;
  validUntil: string;
}

/** What the giving tab shows at once. */
export interface GivingSnapshot {
  overview: DonationsOverview;
  campaigns: CampaignView[];
  donations: DonationPage;
  registration: RegistrationView | null;
}

/** What the register tab shows at once. */
export interface RegisterSnapshot {
  overview: AlumniOverview;
  alumni: AlumniPage;
  giveBack: GiveBackSummary;
}

export interface AlumniSource {
  // alumni (module `alumni`)
  register(query: string): Promise<RegisterSnapshot>;
  addAlumnus(draft: AlumnusDraft): Promise<AlumnusView>;
  setContactConsent(alumnusId: string, given: boolean): Promise<AlumnusView>;
  optOut(alumnusId: string, note: string): Promise<AlumnusView>;
  addGiveBack(alumnusId: string, draft: GiveBackDraft): Promise<GiveBackView>;
  // donations (module `donations`)
  giving(): Promise<GivingSnapshot>;
  addCampaign(draft: CampaignDraft): Promise<CampaignView>;
  closeCampaign(campaignId: string): Promise<CampaignView>;
  record(draft: DonationDraft): Promise<DonationView>;
  checkout(draft: DonorDraft): Promise<DonationCheckout>;
  refund(donationId: string, note: string): Promise<DonationView>;
  setRegistration(draft: RegistrationDraft): Promise<RegistrationView | null>;
  /** The Form 10BD CSV for a financial year, as text. Finance permission only. */
  form10bd(financialYear: string): Promise<string>;
}

/** 0 is "never reached the server"; 403 no grant, no reach or no finance permission; 409/422 refused as stated. */
export class AlumniError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The alumni API returned ${status}`);
    this.name = 'AlumniError';
  }
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new AlumniError(0);
  }
}

export function apiAlumniSource(client: ApiClient): AlumniSource {
  return {
    async register(query) {
      const q = query.trim();
      const [overview, alumni, giveBack] = await Promise.all([
        reach(() => client.GET('/v1/alumni/overview')),
        reach(() => client.GET('/v1/alumni', { params: { query: { ...(q ? { query: q } : {}), status: 'active', pageSize: 50 } } })),
        reach(() => client.GET('/v1/alumni/give-back')),
      ]);
      for (const part of [overview, alumni, giveBack]) {
        if (!part.response.ok) throw new AlumniError(part.response.status);
      }
      if (!overview.data || !alumni.data || !giveBack.data) throw new AlumniError(overview.response.status);
      return { overview: overview.data, alumni: alumni.data, giveBack: giveBack.data };
    },
    async addAlumnus(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/alumni', { body: draft }));
      if (!response.ok || !data) throw new AlumniError(response.status, said(error));
      return data;
    },
    async setContactConsent(alumnusId, given) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/alumni/{alumnusId}/contact-consent', { params: { path: { alumnusId } }, body: { given } }),
      );
      if (!response.ok || !data) throw new AlumniError(response.status, said(error));
      return data;
    },
    async optOut(alumnusId, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/alumni/{alumnusId}/opt-out', {
          params: { path: { alumnusId } },
          body: note.trim() ? { note: note.trim() } : {},
        }),
      );
      if (!response.ok || !data) throw new AlumniError(response.status, said(error));
      return data;
    },
    async addGiveBack(alumnusId, draft) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/alumni/{alumnusId}/give-back', { params: { path: { alumnusId } }, body: draft }),
      );
      if (!response.ok || !data) throw new AlumniError(response.status, said(error));
      return data;
    },
    async giving() {
      const [overview, campaigns, donations, registration] = await Promise.all([
        reach(() => client.GET('/v1/donations/overview')),
        reach(() => client.GET('/v1/donations/campaigns')),
        reach(() => client.GET('/v1/donations', { params: { query: { pageSize: 50 } } })),
        reach(() => client.GET('/v1/donations/registration')),
      ]);
      for (const part of [overview, campaigns, donations, registration]) {
        if (!part.response.ok) throw new AlumniError(part.response.status);
      }
      if (!overview.data || !campaigns.data || !donations.data || !registration.data) {
        throw new AlumniError(overview.response.status);
      }
      return {
        overview: overview.data,
        campaigns: campaigns.data.items,
        donations: donations.data,
        registration: registration.data.registration,
      };
    },
    async addCampaign(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/donations/campaigns', { body: draft }));
      if (!response.ok || !data) throw new AlumniError(response.status, said(error));
      return data;
    },
    async closeCampaign(campaignId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/donations/campaigns/{campaignId}/close', { params: { path: { campaignId } }, body: {} }),
      );
      if (!response.ok || !data) throw new AlumniError(response.status, said(error));
      return data;
    },
    async record(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/donations', { body: draft }));
      if (!response.ok || !data) throw new AlumniError(response.status, said(error));
      return data;
    },
    async checkout(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/donations/checkout', { body: draft }));
      if (!response.ok || !data) throw new AlumniError(response.status, said(error));
      return data;
    },
    async refund(donationId, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/donations/{donationId}/refund', { params: { path: { donationId } }, body: { note } }),
      );
      if (!response.ok || !data) throw new AlumniError(response.status, said(error));
      return data;
    },
    async setRegistration(draft) {
      const { data, error, response } = await reach(() => client.PUT('/v1/donations/registration', { body: draft }));
      if (!response.ok || !data) throw new AlumniError(response.status, said(error));
      return data.registration;
    },
    async form10bd(financialYear) {
      // The CSV is not JSON, so it is read as text through the same client.
      const { data, error, response } = await reach(() =>
        client.GET('/v1/donations/form-10bd/csv', { params: { query: { financialYear } }, parseAs: 'text' }),
      );
      if (!response.ok || typeof data !== 'string') throw new AlumniError(response.status, said(error));
      return data;
    },
  };
}
