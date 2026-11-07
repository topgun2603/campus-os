import type { ApiClient, components } from '@campus-os/api-client';

/**
 * The platform's creator KYC queue (S4-WEB-14), on S4-PAY-01's API.
 *
 * `GET /v1/platform/creators/kyc?state=` lists one state, `GET .../{id}` reads
 * one creator, and `POST .../{id}/decision` approves, asks for information,
 * rejects or suspends. All three sit on the platform tenant's `creator_kyc`
 * cell: R to read, A to decide.
 *
 * The API keeps the PAN masked and only the bank account's last four and IFSC;
 * the full PAN and account number went to Route and are stored nowhere. This
 * module passes on exactly what the API returned and nothing more, so there is
 * no path from here to a full PAN even by mistake.
 */
export type CreatorKycReview = components['schemas']['CreatorKycReview'];
export type CreatorKycState = CreatorKycReview['state'];
export type CreatorKycDecisionKind = components['schemas']['CreatorKycDecision']['decision'];

/** Queue order: the work waiting first, then what is live, then what is closed. */
export const KYC_STATES: readonly CreatorKycState[] = [
  'submitted',
  'needs_info',
  'active',
  'suspended',
  'rejected',
  'draft',
];

/**
 * The state machine's moves, as S4-PAY-01's service holds them. The screen
 * offers only what the API would accept; the API refuses the rest anyway, with
 * a 409 the screen shows as stale.
 */
export const KYC_MOVES: Record<
  CreatorKycDecisionKind,
  { from: readonly CreatorKycState[]; revision: boolean; reason: boolean }
> = {
  approve: { from: ['submitted', 'suspended'], revision: true, reason: false },
  ask_for_info: { from: ['submitted', 'active'], revision: true, reason: true },
  reject: { from: ['submitted', 'needs_info'], revision: true, reason: true },
  suspend: { from: ['submitted', 'active', 'needs_info'], revision: false, reason: true },
};

/** The decisions open from a state, in the order the screen offers them. */
export const movesFrom = (state: CreatorKycState): CreatorKycDecisionKind[] =>
  (['approve', 'ask_for_info', 'reject', 'suspend'] as const).filter((d) => KYC_MOVES[d].from.includes(state));

/** The pill each state wears, the same on the creator list and beside a creator's course. */
export const KYC_TONE: Record<CreatorKycState, 'paid' | 'pending' | 'highRisk' | 'selected' | 'skipped'> = {
  submitted: 'pending',
  needs_info: 'selected',
  active: 'paid',
  suspended: 'highRisk',
  rejected: 'highRisk',
  draft: 'skipped',
};

/** Route's word for a linked account it has activated; approving needs it. */
export const ROUTE_ACTIVATED = 'activated';

/** The shortest reason the screen sends. The API's floor is "not blank"; a word is not a reason. */
export const REASON_MIN = 8;

export interface CreatorKycSource {
  queue(state: CreatorKycState): Promise<CreatorKycReview[]>;
  read(id: string): Promise<CreatorKycReview>;
  decide(
    id: string,
    decision: { decision: CreatorKycDecisionKind; revision?: number; reason?: string },
  ): Promise<CreatorKycReview>;
}

/**
 * 0 is "never reached the server". 403 is a caller without the cell. 404 is no
 * such creator. 409 is a stale revision or a move the state machine refuses.
 * 422 is a missing reason, or Route has not activated the account yet; `said`
 * carries the API's own sentence for it.
 */
export class CreatorKycError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The creator KYC API returned ${status}`);
    this.name = 'CreatorKycError';
  }
}

const said = (error: unknown): string => {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
};

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new CreatorKycError(0);
  }
}

export function apiCreatorKycSource(client: ApiClient): CreatorKycSource {
  return {
    async queue(state) {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/creators/kyc', { params: { query: { state } } }),
      );
      if (!response.ok || !data) throw new CreatorKycError(response.status);
      return data;
    },

    async read(id) {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/creators/kyc/{id}', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new CreatorKycError(response.status);
      return data;
    },

    async decide(id, decision) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/creators/kyc/{id}/decision', {
          params: { path: { id } },
          body: decision,
        }),
      );
      if (!response.ok || !data) throw new CreatorKycError(response.status, said(error));
      return data;
    },
  };
}

/**
 * Every creator the caller may read, keyed by their tenant, for the review
 * queue's "KYC state beside a creator course". One call per state because the
 * queue lists one state at a time; a state that fails is left out rather than
 * failing the review screen, which works without it.
 *
 * Null when the caller does not hold the cell at all: the review screen then
 * shows no KYC column instead of an empty one that reads as "not started".
 */
export async function kycByCreator(source: CreatorKycSource): Promise<Map<string, CreatorKycReview> | null> {
  const settled = await Promise.allSettled(KYC_STATES.map((state) => source.queue(state)));
  if (settled.every((r) => r.status === 'rejected')) return null;
  const map = new Map<string, CreatorKycReview>();
  for (const r of settled) {
    if (r.status === 'fulfilled') for (const row of r.value) map.set(row.creatorTenantId, row);
  }
  return map;
}
