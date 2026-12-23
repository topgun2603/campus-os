import type { ApiClient, components } from '@campus-os/api-client';
import type { StudentRecord } from '../students.source.js';
import type { ConsentSource, PupilConsent } from '../../consent/consent.source.js';
import type { CertificateSource, CertificateSummary } from '../../certificates/certificates.source.js';

/**
 * Everything the student profile reads (S4-WEB-94), one method per endpoint.
 *
 * One method per endpoint rather than one per tab, because the tabs are not
 * the unit of permission - the endpoints are. A teacher may read a child's
 * marks and not their fees, and a tab with four parts must be able to draw
 * three of them and say "no access" in the fourth. So every method fails on
 * its own, with the status: 403 is refused, 0 is never reached the server.
 *
 * Consent and certificates go through the console's existing sources for
 * those screens rather than a second copy of the same request.
 */
export type AttendanceComparison = components['schemas']['AttendanceComparison'];
export type StudentInvoice = components['schemas']['StudentInvoice'];
export type StudentReceipt = components['schemas']['StudentReceipt'];
export type StudentPaymentInProgress = components['schemas']['StudentPaymentInProgress'];
export type Mandate = components['schemas']['Mandate'];
export type RecordCounterPayment = components['schemas']['RecordCounterPayment'];
export type CounterPayment = components['schemas']['CounterPayment'];
export type BounceCheque = components['schemas']['BounceCheque'];
export type BouncedCheque = components['schemas']['BouncedCheque'];
export type ExamResult = components['schemas']['ExamResult'];
export type ExamComparison = components['schemas']['ExamComparison'];
export type HomeworkForStudent = components['schemas']['HomeworkForStudent'];
export type LearningStreak = components['schemas']['LearningStreak'];
export type PracticeSummary = components['schemas']['PracticeSummary'];
export type AwardView = components['schemas']['AwardView'];
export type CreateAward = components['schemas']['CreateAward'];
export type UpdateAward = components['schemas']['UpdateAward'];
export type PupilTransport = components['schemas']['PupilTransport'];
export type RidingRequests = components['schemas']['RidingRequests'];
export type LoanView = components['schemas']['LoanView'];
export type ChildTimetable = components['schemas']['ChildTimetable'];
export type AuditEntry = components['schemas']['AuditEntry'];
export type { StudentRecord, PupilConsent, CertificateSummary };
import { printPath, type PrintDoc, type PrintOptions } from './print-doc.js';
export { PRINT_COPIES, PRINT_LANGUAGES, printPath } from './print-doc.js';
export type { PrintDoc, PrintOptions } from './print-doc.js';

export interface ProfileSource {
  student(id: string): Promise<StudentRecord>;
  /** Where the photograph lives; fetched with the token by StudentPhoto. */
  photoUrl(id: string): string;
  attendance(id: string): Promise<AttendanceComparison>;
  invoices(id: string): Promise<StudentInvoice[]>;
  receipts(id: string): Promise<StudentReceipt[]>;
  paymentsInProgress(id: string): Promise<StudentPaymentInProgress[]>;
  mandates(id: string): Promise<Mandate[]>;
  results(id: string): Promise<ExamResult[]>;
  examComparison(id: string): Promise<ExamComparison>;
  homework(id: string): Promise<HomeworkForStudent[]>;
  streak(id: string): Promise<LearningStreak>;
  practice(id: string): Promise<PracticeSummary>;
  awards(id: string): Promise<AwardView[]>;
  /** Writes to a pupil's awards (S4-WEB-95); each throws AwardWriteError with the API's sentence. */
  addAward(id: string, body: CreateAward): Promise<AwardView>;
  updateAward(id: string, awardId: string, body: UpdateAward): Promise<AwardView>;
  removeAward(id: string, awardId: string): Promise<void>;
  /** Multipart, field `file`: the API checks type and size again. */
  setAwardCertificate(id: string, awardId: string, file: File): Promise<AwardView>;
  /** The certificate's bytes, fetched with the session's token for the preview. */
  awardCertificate(id: string, awardId: string): Promise<Blob>;
  transport(id: string): Promise<PupilTransport>;
  riding(id: string): Promise<RidingRequests>;
  consent(id: string): Promise<PupilConsent>;
  certificates(id: string): Promise<CertificateSummary[]>;
  loans(id: string): Promise<LoanView[]>;
  /** One week, inclusive; ISO days. */
  timetable(id: string, from: string, to: string): Promise<ChildTimetable>;
  history(id: string): Promise<AuditEntry[]>;
  /**
   * A printable page as HTML (S4-WEB-148): one bill, every bill of a pupil's
   * year, or one receipt. Throws ProfileError with the status, 0 when the
   * request never reached the server.
   */
  printable(doc: PrintDoc, options: PrintOptions): Promise<string>;
  /** Money taken at the counter against one bill (S3-API-60); throws FeeWriteError with the API's sentence. */
  recordCounterPayment(invoiceId: string, body: RecordCounterPayment): Promise<CounterPayment>;
  /** A counter cheque the bank returned unpaid (S4-API-140). */
  bounceCheque(paymentId: string, body: BounceCheque): Promise<BouncedCheque>;
}


/** 0 is "never reached the server"; 403 refused; 404 nobody by that id within reach. */
export class ProfileError extends Error {
  constructor(readonly status: number) {
    super(`The student profile read returned ${status}`);
    this.name = 'ProfileError';
  }
}

/**
 * The status of anything a read threw.
 *
 * The reused sources throw their own error classes, all of which carry a
 * numeric status; a fetch that never left the device throws a TypeError.
 */
export function statusOf(error: unknown): number {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return status;
  return error instanceof TypeError ? 0 : 500;
}

/**
 * A write the server refused or never received, with its own words.
 *
 * The message is the API's sentence when it sent one ("An award cannot be
 * dated in the future."), and empty when it did not - the dialog then says
 * something general rather than inventing a reason. 0 is never reached it.
 */
/** A fee write the API refused, with its status (0 when it never arrived) and its own sentence. */
export class FeeWriteError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'FeeWriteError';
  }
}

export class AwardWriteError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'AwardWriteError';
  }
}

function sentence(body: unknown): string {
  const message = (body as { message?: unknown } | null | undefined)?.message;
  if (Array.isArray(message)) return message.filter((m) => typeof m === 'string').join('. ');
  return typeof message === 'string' ? message : '';
}

type Written<T> = { data?: T; error?: unknown; response: Response };

async function write<T>(call: () => Promise<Written<T>>): Promise<T> {
  let answer: Written<T>;
  try {
    answer = await call();
  } catch {
    throw new AwardWriteError(0, '');
  }
  if (!answer.response.ok || answer.data === undefined) throw new AwardWriteError(answer.response.status, sentence(answer.error));
  return answer.data;
}

type Answer<T> = { data?: T; response: Response };

async function read<T>(call: () => Promise<Answer<T>>): Promise<T> {
  let answer: Answer<T>;
  try {
    answer = await call();
  } catch {
    throw new ProfileError(0);
  }
  if (!answer.response.ok || answer.data === undefined) throw new ProfileError(answer.response.status);
  return answer.data;
}

export function apiProfileSource(
  client: ApiClient,
  reuse: {
    consent: ConsentSource;
    certificates: CertificateSource;
    photoUrl: (id: string) => string;
    /** The session's own fetch, for the multipart upload and the file read. */
    fetch: (path: string, init?: RequestInit) => Promise<Response>;
  },
): ProfileSource {
  const award = (id: string, awardId: string) => ({ params: { path: { id, awardId } } });
  const q = (studentId: string) => ({ params: { query: { studentId } } });
  return {
    student: (id) => read(() => client.GET('/v1/students/{id}', { params: { path: { id } } }) as Promise<Answer<StudentRecord>>),
    photoUrl: (id) => reuse.photoUrl(id),
    attendance: (id) => read(() => client.GET('/v1/attendance/class-comparison', q(id)) as Promise<Answer<AttendanceComparison>>),
    invoices: (id) => read(() => client.GET('/v1/finance/invoices', q(id)) as Promise<Answer<StudentInvoice[]>>),
    receipts: (id) => read(() => client.GET('/v1/finance/receipts', q(id)) as Promise<Answer<StudentReceipt[]>>),
    paymentsInProgress: (id) =>
      read(() => client.GET('/v1/finance/payments-in-progress', q(id)) as Promise<Answer<StudentPaymentInProgress[]>>),
    mandates: (id) => read(() => client.GET('/v1/mandates', q(id)) as Promise<Answer<Mandate[]>>),
    results: (id) => read(() => client.GET('/v1/exams/results', q(id)) as Promise<Answer<ExamResult[]>>),
    examComparison: (id) => read(() => client.GET('/v1/exams/class-comparison', q(id)) as Promise<Answer<ExamComparison>>),
    homework: (id) => read(() => client.GET('/v1/homework', q(id)) as Promise<Answer<HomeworkForStudent[]>>),
    streak: (id) => read(() => client.GET('/v1/learning/progress/streak', q(id)) as Promise<Answer<LearningStreak>>),
    practice: (id) => read(() => client.GET('/v1/learning/practice/summary', q(id)) as Promise<Answer<PracticeSummary>>),
    awards: async (id) =>
      (
        await read(
          () =>
            client.GET('/v1/students/{id}/awards', { params: { path: { id } } }) as Promise<
              Answer<components['schemas']['AwardList']>
            >,
        )
      ).items,
    addAward: (id, body) =>
      write(() => client.POST('/v1/students/{id}/awards', { params: { path: { id } }, body }) as Promise<Written<AwardView>>),
    updateAward: (id, awardId, body) =>
      write(() => client.PATCH('/v1/students/{id}/awards/{awardId}', { ...award(id, awardId), body }) as Promise<Written<AwardView>>),
    removeAward: async (id, awardId) => {
      await write(
        () =>
          client.DELETE('/v1/students/{id}/awards/{awardId}', award(id, awardId)) as Promise<
            Written<components['schemas']['AwardRemoval']>
          >,
      );
    },
    setAwardCertificate: async (id, awardId, file) => {
      const form = new FormData();
      form.append('file', file);
      let response: Response;
      try {
        response = await reuse.fetch(`/v1/students/${id}/awards/${awardId}/certificate`, { method: 'POST', body: form });
      } catch {
        throw new AwardWriteError(0, '');
      }
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok || !body) throw new AwardWriteError(response.status, sentence(body));
      return body as AwardView;
    },
    awardCertificate: async (id, awardId) => {
      const response = await reuse.fetch(`/v1/students/${id}/awards/${awardId}/certificate`);
      if (!response.ok) throw new ProfileError(response.status);
      return response.blob();
    },
    transport: (studentId) =>
      read(
        () =>
          client.GET('/v1/transport/students/{studentId}', { params: { path: { studentId } } }) as Promise<
            Answer<PupilTransport>
          >,
      ),
    riding: (studentId) =>
      read(
        () =>
          client.GET('/v1/transport/students/{studentId}/riding', { params: { path: { studentId } } }) as Promise<
            Answer<RidingRequests>
          >,
      ),
    consent: (id) => reuse.consent.pupil(id),
    certificates: (id) => reuse.certificates.list(id),
    loans: async (studentId) =>
      (
        await read(
          () =>
            client.GET('/v1/library/loans', {
              params: { query: { studentId, status: 'all', pageSize: 100 } },
            }) as Promise<Answer<components['schemas']['LoanPage']>>,
        )
      ).items,
    timetable: (studentId, from, to) =>
      read(
        () =>
          client.GET('/v1/me/children/{studentId}/timetable', {
            params: { path: { studentId }, query: { from, to } },
          }) as Promise<Answer<ChildTimetable>>,
      ),
    history: async (entityId) =>
      (
        await read(
          () =>
            client.GET('/v1/audit', { params: { query: { entity: 'student', entityId, limit: 100 } } }) as Promise<
              Answer<components['schemas']['AuditPage']>
            >,
        )
      ).items,
    async recordCounterPayment(invoiceId, body) {
      try {
        return await write(
          () =>
            client.POST('/v1/finance/invoices/{invoiceId}/counter-payments', {
              params: { path: { invoiceId } },
              body,
            }) as Promise<Written<CounterPayment>>,
        );
      } catch (e) {
        throw e instanceof AwardWriteError ? new FeeWriteError(e.status, e.message) : e;
      }
    },
    async bounceCheque(paymentId, body) {
      try {
        return await write(
          () =>
            client.POST('/v1/finance/payments/{paymentId}/bounce', {
              params: { path: { paymentId } },
              body,
            }) as Promise<Written<BouncedCheque>>,
        );
      } catch (e) {
        throw e instanceof AwardWriteError ? new FeeWriteError(e.status, e.message) : e;
      }
    },
    // Fetched by hand: the page is text/html and the generated client reads JSON.
    async printable(doc, options) {
      let response: Response;
      try {
        response = await reuse.fetch(printPath(doc, options));
      } catch {
        throw new ProfileError(0);
      }
      if (!response.ok) throw new ProfileError(response.status);
      return response.text();
    },
  };
}
