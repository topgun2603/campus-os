import type { ApiClient, components } from '@ai-school/api-client';
import { LmsError, reach } from './lms.source.js';
import type { CourseDetail, CourseLearner } from './courses.source.js';

/**
 * The lesson player's reads and its one write (S3-WEB-04).
 *
 * Everything here is S3-API-03's and S3-API-04's: a course and its playlist,
 * a lesson's signed playback link, its transcript (searched by the database,
 * not by this file), and the batch progress endpoint the phones use. The
 * player is a second client of the same queue, so it inherits the same
 * guarantees - one child and one lesson is one row, a replay cannot rewind a
 * learner, and a packet that did not arrive is simply sent again.
 *
 * Read-only toward the course: nothing here edits a playlist or a lesson.
 * Authoring is S3-WEB-06's and shares only these types.
 */
export type PlaybackGrant = components['schemas']['PlaybackGrant'];
export type LessonTranscript = components['schemas']['LessonTranscript'];
export type TranscriptCue = components['schemas']['TranscriptCue'];
export type LessonDetail = components['schemas']['ContentDetail'];
export type StudentLessons = components['schemas']['StudentLessonProgress'];
export type LessonRow = components['schemas']['LessonProgress'];
export type ProgressPacket = components['schemas']['ProgressPacket'];
export type ProgressRecord = components['schemas']['ProgressRecord'];
export type ProgressSyncResult = components['schemas']['ProgressSyncResult'];

export interface PlayerSource {
  course(courseId: string): Promise<CourseDetail>;
  /** The children on the course this person reaches: whom progress can be recorded for. */
  learners(courseId: string): Promise<CourseLearner[]>;
  /** One child's place in every lesson of the course. */
  lessonsFor(courseId: string, studentId: string): Promise<StudentLessons>;
  lesson(contentItemId: string): Promise<LessonDetail>;
  /** A fresh signed link. Ten minutes long on purpose, so the player asks again. */
  playback(contentItemId: string): Promise<PlaybackGrant>;
  /** The whole transcript, or the cues matching `query` with the total on file. */
  transcript(contentItemId: string, query?: string): Promise<LessonTranscript>;
  /** Idempotent: sending the same packet twice leaves the same row. */
  sync(packets: ProgressPacket[]): Promise<ProgressSyncResult>;
}

/** A write that reached the server and was turned down. 0 is "never got there". */
export class ProgressError extends Error {
  constructor(readonly status: number) {
    super(`The progress API returned ${status}`);
    this.name = 'ProgressError';
  }
}

export function apiPlayerSource(client: ApiClient): PlayerSource {
  return {
    async course(courseId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/courses/{id}', { params: { path: { id: courseId } } }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async learners(courseId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/courses/{id}/progress', { params: { path: { id: courseId } } }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data.students;
    },

    async lessonsFor(courseId, studentId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/courses/{id}/progress/{studentId}', {
          params: { path: { id: courseId, studentId } },
        }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async lesson(contentItemId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/content/{id}', { params: { path: { id: contentItemId } } }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async playback(contentItemId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/content/{id}/playback', { params: { path: { id: contentItemId } } }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async transcript(contentItemId, query) {
      const q = query?.trim();
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/content/{id}/transcript', {
          params: { path: { id: contentItemId }, query: q ? { q } : {} },
        }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async sync(packets) {
      let result;
      try {
        result = await client.POST('/v1/learning/progress', { body: { packets } });
      } catch {
        throw new ProgressError(0);
      }
      if (!result.response.ok || !result.data) throw new ProgressError(result.response.status);
      return result.data;
    },
  };
}
