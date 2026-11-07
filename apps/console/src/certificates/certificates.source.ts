import type { ApiClient, components } from '@campus-os/api-client';

/**
 * The certificate register, and issuing into it.
 *
 * The document is fetched as text rather than through the generated
 * client's JSON path: `GET /v1/certificates/{id}/document` answers with
 * HTML, and a client that parsed it as JSON would throw on the first
 * angle bracket.
 */
export type CertificateSummary = components['schemas']['CertificateSummary'];
export type CertificateTypeOption = components['schemas']['CertificateTypeOption'];
export type CertificateSeriesOption = components['schemas']['CertificateSeriesOption'];

export interface IssueRequest {
  studentId: string;
  typeId: string;
  period: string;
  particulars?: Record<string, string> | undefined;
}

export interface CertificateSource {
  types(): Promise<CertificateTypeOption[]>;
  list(studentId?: string): Promise<CertificateSummary[]>;
  issue(request: IssueRequest): Promise<CertificateSummary>;
  cancel(id: string, reason: string): Promise<CertificateSummary>;
  /** The document itself, as HTML. */
  document(id: string): Promise<string>;
}

/**
 * Everything but the document goes through the generated client.
 *
 * `token` is the session's own `ensureSession`, passed in rather than
 * imported, so this file has no opinion about what "signed in" means and
 * the tests can hand it a constant. Two places deciding that would
 * disagree on the day somebody signs out.
 */
export function apiCertificateSource(
  client: ApiClient,
  base: string,
  token: () => Promise<string | null>,
): CertificateSource {
  return {
    async types() {
      const r = await client.GET('/v1/certificates/types', {});
      if (!r.response.ok || !r.data) throw new CertificateError(r.response.status);
      return r.data;
    },

    async list(studentId) {
      const r = await client.GET('/v1/certificates', {
        params: { query: { ...(studentId ? { studentId } : {}) } },
      });
      if (!r.response.ok || !r.data) throw new CertificateError(r.response.status);
      return r.data;
    },

    async issue({ studentId, typeId, period, particulars }) {
      const r = await client.POST('/v1/certificates', {
        body: { studentId, typeId, period, ...(particulars ? { particulars } : {}) },
      });
      if (!r.response.ok || !r.data) throw new CertificateError(r.response.status);
      return r.data;
    },

    async cancel(id, reason) {
      const r = await client.POST('/v1/certificates/{id}/cancel', {
        params: { path: { id } },
        body: { reason },
      });
      if (!r.response.ok || !r.data) throw new CertificateError(r.response.status);
      return r.data;
    },

    async document(id) {
      /*
       * Fetched by hand, deliberately.
       *
       * The endpoint answers text/html and the generated client is built
       * for JSON. This is the one call in the console that is not made
       * through it, and it is one line rather than a second client.
       */
      const bearer = await token();
      const response = await fetch(`${base}/v1/certificates/${id}/document`, {
        headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
      });
      if (!response.ok) throw new CertificateError(response.status);
      return response.text();
    },
  };
}

export class CertificateError extends Error {
  constructor(readonly status: number) {
    super(`The certificates API returned ${status}`);
    this.name = 'CertificateError';
  }
}
