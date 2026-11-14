import type { ApiClient, components } from '@campus-os/api-client';

/**
 * AI readings a teacher approves before a family sees them (S4-WEB-96), from
 * `/v1/ai-readings`.
 *
 * Every decision is the API's confirm or reject of the reading's proposal -
 * the one path that commits AI output - so this file only carries the
 * teacher's choice: approve as written, approve their own wording, drop with a
 * reason, or approve a class's drafts that were on the screen.
 */
export type ReadingReviewQueue = components['schemas']['ReadingReviewQueue'];
export type ReadingReviewItem = components['schemas']['ReadingReviewItem'];
export type ReadingReviewSection = components['schemas']['ReadingReviewSection'];
export type ReadingFigureChange = components['schemas']['ReadingFigureChange'];
export type ApproveEditedReading = components['schemas']['ApproveEditedReading'];
export type ClassReadingsApproved = components['schemas']['ClassReadingsApproved'];
export type ReviewedReading = components['schemas']['PupilReadingView'];

/** The three decisions on one reading: the queue's and the profile card's. */
export interface ReadingDecider {
  approve(readingId: string): Promise<ReviewedReading>;
  approveEdited(readingId: string, body: ApproveEditedReading): Promise<ReviewedReading>;
  drop(readingId: string, reason: string): Promise<ReviewedReading>;
}

export interface ReadingReviewSource extends ReadingDecider {
  queue(sectionId?: string): Promise<ReadingReviewQueue>;
  approveClass(sectionId: string, readingIds: readonly string[]): Promise<ClassReadingsApproved>;
}

/**
 * 0 never reached the server; 403 no write on marks; 404 not a reading this
 * person may decide; 409 decided already or replaced; 410 too old; 422 a point
 * cites a figure the reading was not written from.
 */
export class ReadingReviewError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The AI readings API returned ${status}`);
    this.name = 'ReadingReviewError';
  }
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

type Answer<T> = { data?: T; error?: unknown; response: Response };

async function ask<T>(call: () => Promise<Answer<T>>): Promise<T> {
  let answer: Answer<T>;
  try {
    answer = await call();
  } catch {
    throw new ReadingReviewError(0);
  }
  if (!answer.response.ok || answer.data === undefined) {
    throw new ReadingReviewError(answer.response.status, said(answer.error));
  }
  return answer.data;
}

export function apiReadingDecider(client: ApiClient): ReadingDecider {
  const at = (id: string) => ({ path: { id } });
  return {
    approve: (id) =>
      ask(() => client.POST('/v1/ai-readings/{id}/approve', { params: at(id), body: {} }) as Promise<Answer<ReviewedReading>>),
    approveEdited: (id, body) =>
      ask(
        () =>
          client.POST('/v1/ai-readings/{id}/approve-edited', { params: at(id), body }) as Promise<Answer<ReviewedReading>>,
      ),
    drop: (id, reason) =>
      ask(
        () =>
          client.POST('/v1/ai-readings/{id}/drop', { params: at(id), body: { reason } }) as Promise<Answer<ReviewedReading>>,
      ),
  };
}

export function apiReadingReviewSource(client: ApiClient): ReadingReviewSource {
  return {
    ...apiReadingDecider(client),
    queue: (sectionId) =>
      ask(
        () =>
          client.GET('/v1/ai-readings/review', {
            params: { query: sectionId ? { sectionId } : {} },
          }) as Promise<Answer<ReadingReviewQueue>>,
      ),
    approveClass: (sectionId, readingIds) =>
      ask(
        () =>
          client.POST('/v1/ai-readings/sections/{sectionId}/approve-all', {
            params: { path: { sectionId } },
            body: { readingIds: [...readingIds] },
          }) as Promise<Answer<ClassReadingsApproved>>,
      ),
  };
}
