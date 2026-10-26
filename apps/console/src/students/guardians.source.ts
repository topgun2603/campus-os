import type { ApiClient, components } from '@ai-school/api-client';

/**
 * A guardian's app login, made from the student's record (S3-API-13).
 *
 * The parent app signs in by phone and reaches a child through the guardian
 * link, and nothing in the console used to make either. This is the source
 * the student's "Parent app access" section and the roster's bulk action
 * read and write through.
 */
export type GuardianAccessList = components['schemas']['GuardianAccessList'];
export type GuardianAccess = components['schemas']['GuardianAccess'];
export type GuardianSuggestion = components['schemas']['GuardianSuggestion'];
export type GuardianGrantResult = components['schemas']['GuardianGrantResult'];
export type GuardianRemoval = components['schemas']['GuardianRemoval'];
export type WelcomeOutcome = components['schemas']['WelcomeOutcome'];
export type BulkGuardianResult = components['schemas']['BulkGuardianResult'];

export interface GuardianDraft {
  fullName: string;
  phone: string;
  relationship: string;
  isPrimary: boolean;
  sendWelcome: boolean;
}

export interface GuardianSource {
  list(studentId: string): Promise<GuardianAccessList>;
  grant(studentId: string, draft: GuardianDraft): Promise<GuardianGrantResult>;
  remove(studentId: string, userId: string): Promise<GuardianRemoval>;
  resend(studentId: string, userId: string): Promise<WelcomeOutcome>;
  /** Every guardian with a phone in a class, a section, or everything the caller reaches. */
  bulk(scope: { classId?: string | undefined; sectionId?: string | undefined; sendWelcome: boolean }): Promise<BulkGuardianResult>;
}

/**
 * A refusal or a failure, with the status kept.
 *
 * 403 is the no-permission state, 0 is a request that never left the device,
 * and the server's own sentence is carried for a write - "that number belongs
 * to a disabled login" is something the person at the keyboard can act on.
 */
export class GuardianError extends Error {
  constructor(
    readonly status: number,
    message = '',
  ) {
    super(message);
    this.name = 'GuardianError';
  }
}

function messageFrom(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  if (Array.isArray(body?.message)) return body.message.join('. ');
  return body?.message ?? '';
}

/** A fetch that never reached the server is status 0, which the screen reads as offline. */
async function attempt<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof GuardianError) throw error;
    throw new GuardianError(0);
  }
}

export function apiGuardianSource(client: ApiClient): GuardianSource {
  return {
    list: (studentId) =>
      attempt(async () => {
        const { data, error, response } = await client.GET('/v1/students/{id}/guardians', {
          params: { path: { id: studentId } },
        });
        if (error || !data) throw new GuardianError(response.status, messageFrom(error));
        return data;
      }),

    grant: (studentId, draft) =>
      attempt(async () => {
        const { data, error, response } = await client.POST('/v1/students/{id}/guardians', {
          params: { path: { id: studentId } },
          body: draft,
        });
        if (error || !data) throw new GuardianError(response.status, messageFrom(error));
        return data;
      }),

    remove: (studentId, userId) =>
      attempt(async () => {
        const { data, error, response } = await client.DELETE('/v1/students/{id}/guardians/{userId}', {
          params: { path: { id: studentId, userId } },
        });
        if (error || !data) throw new GuardianError(response.status, messageFrom(error));
        return data;
      }),

    resend: (studentId, userId) =>
      attempt(async () => {
        const { data, error, response } = await client.POST(
          '/v1/students/{id}/guardians/{userId}/welcome',
          { params: { path: { id: studentId, userId } } },
        );
        if (error || !data) throw new GuardianError(response.status, messageFrom(error));
        return data;
      }),

    bulk: ({ classId, sectionId, sendWelcome }) =>
      attempt(async () => {
        const { data, error, response } = await client.POST('/v1/students/guardians/bulk', {
          body: {
            ...(classId ? { classId } : {}),
            ...(sectionId ? { sectionId } : {}),
            sendWelcome,
          },
        });
        if (error || !data) throw new GuardianError(response.status, messageFrom(error));
        return data;
      }),
  };
}
