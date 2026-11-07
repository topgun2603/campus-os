import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Claude usage across the schools, for the platform's usage page
 * (`/v1/platform/claude-addon/usage`, owner 2026-11-01).
 */
export type ClaudeUsage = components['schemas']['ClaudeUsage'];
export type UsageSchool = components['schemas']['UsageSchool'];
export type UsageSlice = components['schemas']['UsageSlice'];
export type UsageDay = components['schemas']['UsageDay'];
export type UsageWindow = 7 | 30 | 90;
/** The last 7, 30 or 90 days, or a custom span of whole days (YYYY-MM-DD). */
export type UsageRange = { days: UsageWindow } | { from: string; to: string };

export interface ClaudeUsageSource {
  usage(range: UsageRange): Promise<ClaudeUsage>;
}

/** 0 is "never reached the server"; 403 is a caller without platform_ai_addon. */
export class UsageError extends Error {
  constructor(readonly status: number) {
    super(`The usage API returned ${status}`);
    this.name = 'UsageError';
  }
}

export function apiClaudeUsageSource(client: ApiClient): ClaudeUsageSource {
  return {
    async usage(range) {
      let result;
      try {
        result = await client.GET('/v1/platform/claude-addon/usage', { params: { query: range } });
      } catch {
        throw new UsageError(0);
      }
      if (!result.response.ok || !result.data) throw new UsageError(result.response.status);
      return result.data;
    },
  };
}
