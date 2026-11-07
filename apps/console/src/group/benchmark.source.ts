import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Group benchmarking, from `GET /v1/group/benchmark` (S4-API-12; the screen
 * is S4-GRP-01).
 *
 * One read. The API decides which campuses the caller's grant reaches and
 * which figures stand on enough pupils to be shown; this file only carries
 * the period there and the answer back.
 */
export type GroupBenchmark = components['schemas']['GroupBenchmark'];
export type BranchBenchmark = components['schemas']['BranchBenchmark'];
export type BenchmarkFigure = components['schemas']['BenchmarkFigure'];
export type GroupFigure = components['schemas']['GroupFigure'];

export interface BenchmarkPeriod {
  readonly from: string;
  readonly to: string;
}

export interface BenchmarkSource {
  read(period: BenchmarkPeriod): Promise<GroupBenchmark>;
}

/** 0 is "never reached the server"; 400 a period the API refused; 403 no group_benchmarking R. */
export class BenchmarkError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The benchmark API returned ${status}`);
    this.name = 'BenchmarkError';
  }
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

export function apiBenchmarkSource(client: ApiClient): BenchmarkSource {
  return {
    async read(period) {
      let result;
      try {
        result = await client.GET('/v1/group/benchmark', { params: { query: { from: period.from, to: period.to } } });
      } catch {
        throw new BenchmarkError(0);
      }
      const { data, error, response } = result;
      if (!response.ok || !data) throw new BenchmarkError(response.status, said(error));
      return data;
    },
  };
}
