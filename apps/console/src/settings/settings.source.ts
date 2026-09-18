import type { ApiClient, components } from '@ai-school/api-client';

/**
 * The lists a school picks from.
 *
 * Every dropdown in the console that is not an application state reads from
 * here: gender, category, blood group, designation. The alternative - literals
 * in a component - is what this replaces, and it is why adding "Diploma" to a
 * qualification list used to mean a deploy.
 */
export type LookupList = components['schemas']['LookupList'];
export type LookupOption = components['schemas']['LookupOption'];

/** What the editor sends back. `id` absent means a new option. */
export interface OptionDraft {
  id?: string | undefined;
  value: string;
  label: string;
  ordinal?: number | undefined;
  active?: boolean | undefined;
}

export interface SettingsSource {
  /** Every list. `includeRetired` is what the settings screen asks for. */
  lists(includeRetired?: boolean): Promise<LookupList[]>;
  /** One list, for a form that needs only its own dropdown. */
  list(key: string): Promise<LookupList>;
  saveOptions(key: string, options: OptionDraft[]): Promise<LookupList>;
  createList(body: { key: string; name: string; description?: string }): Promise<LookupList>;
  deleteList(key: string): Promise<void>;
  /**
   * Removes one option for good.
   *
   * Separate from `saveOptions`, which retires anything left out. That is the
   * ordinary way to take an option out of a dropdown and it keeps every record
   * readable; this is the escape hatch for a row typed by mistake, and it
   * cannot be undone.
   */
  deleteOption(key: string, optionId: string): Promise<LookupList>;
}

export function apiSettingsSource(client: ApiClient): SettingsSource {
  return {
    /*
     * Not destructured, deliberately.
     *
     * openapi-fetch types `error` as `never` for an operation whose contract
     * declares only a 200, and destructuring then narrows `response` to `never`
     * inside the failure branch - which does not compile, and which would be a
     * lie anyway: a 403 from the guard is a real response the contract simply
     * does not enumerate.
     */
    async lists(includeRetired = false) {
      const result = await client.GET('/v1/settings/lists', {
        params: { query: includeRetired ? { includeRetired: 'true' } : {} },
      });
      if (!result.data) throw new SettingsError(result.response.status, messageFrom(result.error));
      return result.data.items;
    },

    async list(key) {
      const result = await client.GET('/v1/settings/lists/{key}', {
        params: { path: { key } },
      });
      if (!result.data) throw new SettingsError(result.response.status, messageFrom(result.error));
      return result.data;
    },

    async saveOptions(key, options) {
      const result = await client.PUT('/v1/settings/lists/{key}/options', {
        params: { path: { key } },
        body: { options } as never,
      });
      if (!result.data) throw new SettingsError(result.response.status, messageFrom(result.error));
      return result.data;
    },

    async createList(body) {
      const result = await client.POST('/v1/settings/lists', { body: body as never });
      if (!result.data) throw new SettingsError(result.response.status, messageFrom(result.error));
      return result.data;
    },

    async deleteOption(key, optionId) {
      const result = await client.DELETE('/v1/settings/lists/{key}/options/{id}', {
        params: { path: { key, id: optionId } },
      });
      if (!result.data) throw new SettingsError(result.response.status, messageFrom(result.error));
      return result.data;
    },

    async deleteList(key) {
      const result = await client.DELETE('/v1/settings/lists/{key}', {
        params: { path: { key } },
      });
      // 204 carries no body, so `data` says nothing here. The status is the
      // only answer: a system list refuses with 409.
      if (!result.response.ok) {
        throw new SettingsError(result.response.status, messageFrom(result.error));
      }
    },
  };
}

export class SettingsError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message || `Settings returned ${status}`);
    this.name = 'SettingsError';
  }
}

function messageFrom(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  if (Array.isArray(body?.message)) return body.message.join('. ');
  return body?.message ?? '';
}

/**
 * A value's label, for showing a stored value on a record.
 *
 * Falls back to the value itself rather than to an empty cell: a record holding
 * an option somebody deleted from a list before this screen existed should read
 * as `obc`, which is ugly and true, rather than as blank, which is neither.
 */
export function labelFor(list: LookupList | undefined, value: string | null | undefined): string {
  if (!value) return '';
  return list?.options.find((o) => o.value === value)?.label ?? value;
}
