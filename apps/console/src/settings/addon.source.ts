import type { ApiClient, components } from '@campus-os/api-client';

/**
 * The Claude add-on (S4-API-03): the school's own setting from `/v1/ai/addon`
 * and the platform's switch from `/v1/platform/tenants/{id}/claude-addon`.
 */
export type ClaudeAddon = components['schemas']['ClaudeAddon'];
export type AddonSwitch = components['schemas']['AddonSwitch'];
export type TierOption = components['schemas']['TierOption'];
export type ChooseClaudeAddon = components['schemas']['ChooseClaudeAddon'];
export type SwitchClaudeAddon = components['schemas']['SwitchClaudeAddon'];
export type AddonTier = ChooseClaudeAddon['tier'];
export type School = components['schemas']['School'];

export interface AddonSource {
  get(): Promise<ClaudeAddon>;
  choose(body: ChooseClaudeAddon): Promise<ClaudeAddon>;
}

export interface PlatformAddonSource {
  schools(): Promise<School[]>;
  get(schoolId: string): Promise<ClaudeAddon>;
  switchTo(schoolId: string, body: SwitchClaudeAddon): Promise<ClaudeAddon>;
}

/**
 * 0 is "never reached the server". 403 is a missing cell, or (school side)
 * `code: addon_disabled`, the add-on not being bought. 409 is a change that
 * lost a race: switched off between the check and the write, or already in
 * that state at that moment (`addon_unchanged`).
 */
export class AddonError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
    readonly code: string | null = null,
  ) {
    super(said || `The add-on API returned ${status}`);
    this.name = 'AddonError';
  }
}

const parse = (status: number, error: unknown): AddonError => {
  const body = error as { message?: string | string[]; code?: string } | undefined;
  const said = Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
  return new AddonError(status, said, body?.code ?? null);
};

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new AddonError(0);
  }
}

export function apiAddonSource(client: ApiClient): AddonSource {
  return {
    async get() {
      const { data, error, response } = await reach(() => client.GET('/v1/ai/addon'));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async choose(body) {
      const { data, error, response } = await reach(() => client.PUT('/v1/ai/addon', { body }));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
  };
}

export function apiPlatformAddonSource(client: ApiClient): PlatformAddonSource {
  return {
    async schools() {
      const { data, error, response } = await reach(() => client.GET('/v1/platform/schools'));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async get(schoolId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/platform/tenants/{id}/claude-addon', { params: { path: { id: schoolId } } }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async switchTo(schoolId, body) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/tenants/{id}/claude-addon', { params: { path: { id: schoolId } }, body }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
  };
}
