import type { ApiClient, components } from '@ai-school/api-client';
import { LmsError, reach } from './lms.source.js';

/**
 * A course's sales, as the school that sells it sees them (S2-PAY-17).
 *
 * GET /v1/learning/sales, narrowed to one course. The API decides whose
 * sales a person reads: finance (R on invoicing_payments, unscoped) every
 * sale on its campuses, anybody else the sales they are the creator of. Each
 * sale carries its tax invoice and, once refunded, the credit note that
 * reversed it - or none, on an exempt sale's bill of supply.
 */
export type CourseSale = components['schemas']['CourseSale'];
export type CourseSaleReport = components['schemas']['CourseSaleReport'];

export interface SalesSource {
  sales(courseId: string): Promise<CourseSaleReport>;
}

export function apiSalesSource(client: ApiClient): SalesSource {
  return {
    async sales(courseId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/sales', { params: { query: { courseId } } }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },
  };
}
