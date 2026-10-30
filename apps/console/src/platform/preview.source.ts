import type { ApiClient, components } from '@ai-school/api-client';
import { LmsError, reach } from '../lms/lms.source.js';
import type { CourseDetail } from '../lms/courses.source.js';
import { ProgressError } from '../lms/player.source.js';
import type { PlayerSource } from '../lms/player.source.js';

/**
 * The lesson player, fed by a reviewer's preview (S3-API-53).
 *
 * The review screen used to preview a course by opening the seller's whole
 * school as a support session. The preview endpoint is the narrow door: one
 * course's lessons and their ten-minute playback links, read-only, for as long
 * as the preview lasts. This turns it into the PlayerSource the lesson player
 * already reads, so a reviewer sees what a learner sees without the console
 * ever becoming the school's.
 *
 * What the preview does not offer, this does not fake: there are no learners
 * (so progress is never recorded), no lesson detail beyond the list, and no
 * transcript - the player shows a lesson with none.
 */
export type NetworkPreview = components['schemas']['NetworkPreview'];

export function previewCourse(preview: NetworkPreview): CourseDetail {
  return {
    id: preview.courseId,
    // Not the school's: the preview names neither, and the player reads neither.
    branchId: '',
    academicYear: '',
    // Nor its language (S4-PUB-06): the player does not read it.
    language: 'en',
    title: preview.courseTitle,
    status: 'published',
    itemCount: preview.lessons.length,
    activeEnrolments: 0,
    items: preview.lessons.map((lesson) => ({
      id: lesson.contentItemId,
      contentItemId: lesson.contentItemId,
      position: lesson.position,
      sectionTitle: lesson.sectionTitle ?? null,
      title: lesson.title,
      kind: lesson.kind,
      durationSeconds: lesson.durationSeconds ?? null,
      isRequired: lesson.required,
      lockedUntilPreviousComplete: lesson.lockedUntilPreviousComplete,
    })),
  };
}

/** A player source over one review's preview. The player's course id is ignored: the review names the course. */
export function apiPreviewPlayerSource(client: ApiClient, reviewId: string): PlayerSource {
  return {
    async course() {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/network/reviews/{id}/preview', { params: { path: { id: reviewId } } }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return previewCourse(data);
    },

    learners() {
      return Promise.resolve([]);
    },

    lessonsFor() {
      return Promise.reject(new LmsError(404));
    },

    lesson() {
      return Promise.reject(new LmsError(404));
    },

    async playback(contentItemId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/network/reviews/{id}/preview/lessons/{lessonId}/playback', {
          params: { path: { id: reviewId, lessonId: contentItemId } },
        }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    transcript(contentItemId) {
      return Promise.resolve({ contentItemId, cues: [], query: null, totalCues: 0 });
    },

    sync() {
      // A preview records nothing for anybody.
      return Promise.reject(new ProgressError(403));
    },
  };
}
