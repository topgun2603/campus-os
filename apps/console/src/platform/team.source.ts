import type { ApiClient, components } from '@ai-school/api-client';

/** The platform's own team (S4-PLT-15): `/v1/platform/team`. */
export type Team = components['schemas']['Team'];
export type TeamMember = components['schemas']['TeamMember'];
export type InviteMember = components['schemas']['InviteMember'];
export type InvitedMember = components['schemas']['InvitedMember'];
export type TeamRoleKey = InviteMember['roles'][number];

export interface TeamSource {
  list(): Promise<Team>;
  invite(body: InviteMember): Promise<InvitedMember>;
  setRoles(id: string, roles: TeamRoleKey[]): Promise<TeamMember>;
  setStatus(id: string, status: 'active' | 'disabled', reason: string): Promise<TeamMember>;
  resetTwoFactor(id: string, reason: string): Promise<TeamMember>;
}

/** 0 never reached the server; 409 an email already on the team or an unchanged status; 422 yourself. */
export class TeamError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The team API returned ${status}`);
    this.name = 'TeamError';
  }
}

async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new TeamError(0);
  }
  if (!result.response.ok || !result.data) {
    const body = result.error as { message?: string | string[] } | undefined;
    throw new TeamError(result.response.status, Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? ''));
  }
  return result.data;
}

export function apiTeamSource(client: ApiClient): TeamSource {
  return {
    list: () => call(() => client.GET('/v1/platform/team')),
    invite: (body) => call(() => client.POST('/v1/platform/team', { body })),
    setRoles: (id, roles) => call(() => client.PUT('/v1/platform/team/{id}/roles', { params: { path: { id } }, body: { roles } })),
    resetTwoFactor: (id, reason) =>
      call(() => client.POST('/v1/platform/team/{id}/two-factor/reset', { params: { path: { id } }, body: { reason } })),
    setStatus: (id, status, reason) =>
      call(() => client.POST('/v1/platform/team/{id}/status', { params: { path: { id } }, body: { status, reason } })),
  };
}
