import type { ApiClient, components } from '@ai-school/api-client';

/**
 * Fee-default risk, from `/v1/finance/fee-risk` (S4-AI-06; the screen is
 * S4-WEB-10).
 *
 * The model only proposes. This file runs a scoring pass, lists the open nudge
 * proposals, and carries a person's decision to the one route that commits:
 * `/v1/ai/proposals/{id}/confirm` queues the ordinary fee reminder through the
 * outbox, `/reject` records why not. Each proposal is decided on its own and
 * the API audits each one.
 */
export type FeeRiskList = components['schemas']['FeeRiskList'];
export type FeeRiskItem = components['schemas']['FeeRiskItem'];
export type FeeRiskReason = components['schemas']['FeeRiskReason'];
export type FeeRiskRun = components['schemas']['FeeRiskRun'];
export type FeeNudgeRecipient = components['schemas']['FeeNudgeRecipient'];
export type AiProposalDecision = components['schemas']['AiProposalDecision'];

export interface FeeRiskSource {
  list(): Promise<FeeRiskList>;
  run(): Promise<FeeRiskRun>;
  confirm(proposalId: string): Promise<AiProposalDecision>;
  reject(proposalId: string, reason: string): Promise<AiProposalDecision>;
}

/**
 * 0 is "never reached the server"; 403 no write access; 409 already decided or
 * the bill changed; 410 expired, reject only; 422 nobody can be reached;
 * 503 the AI service is down.
 */
export class FeeRiskError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The fee-risk API returned ${status}`);
    this.name = 'FeeRiskError';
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
    throw new FeeRiskError(0);
  }
}

export function apiFeeRiskSource(client: ApiClient): FeeRiskSource {
  return {
    async list() {
      const { data, response } = await reach(() => client.GET('/v1/finance/fee-risk'));
      if (!response.ok || !data) throw new FeeRiskError(response.status);
      return data;
    },
    async run() {
      const { data, error, response } = await reach(() => client.POST('/v1/finance/fee-risk/run', { body: {} }));
      if (!response.ok || !data) throw new FeeRiskError(response.status, said(error));
      return data;
    },
    async confirm(proposalId) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/ai/proposals/{id}/confirm', { params: { path: { id: proposalId } }, body: {} }),
      );
      if (!response.ok || !data) throw new FeeRiskError(response.status, said(error));
      return data;
    },
    async reject(proposalId, reason) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/ai/proposals/{id}/reject', { params: { path: { id: proposalId } }, body: { reason } }),
      );
      if (!response.ok || !data) throw new FeeRiskError(response.status, said(error));
      return data;
    },
  };
}
