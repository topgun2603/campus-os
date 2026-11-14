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
export type ExamResult = components['schemas']['ExamResult'];
export type ExamComparison = components['schemas']['ExamComparison'];
export type HomeworkForStudent = components['schemas']['HomeworkForStudent'];
export type LearningStreak = components['schemas']['LearningStreak'];
export type PracticeSummary = components['schemas']['PracticeSummary'];
export type AwardView = components['schemas']['AwardView'];
export type PupilTransport = components['schemas']['PupilTransport'];
export type RidingRequests = components['schemas']['RidingRequests'];
export type LoanView = components['schemas']['LoanView'];
export type ChildTimetable = components['schemas']['ChildTimetable'];
export type AuditEntry = components['schemas']['AuditEntry'];
export type { StudentRecord, PupilConsent, CertificateSummary };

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
  transport(id: string): Promise<PupilTransport>;
  riding(id: string): Promise<RidingRequests>;
  consent(id: string): Promise<PupilConsent>;
  certificates(id: string): Promise<CertificateSummary[]>;
  loans(id: string): Promise<LoanView[]>;
  /** One week, inclusive; ISO days. */
  timetable(id: string, from: string, to: string): Promise<ChildTimetable>;
  history(id: string): Promise<AuditEntry[]>;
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
  reuse: { consent: ConsentSource; certificates: CertificateSource; photoUrl: (id: string) => string },
): ProfileSource {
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
  };
}
