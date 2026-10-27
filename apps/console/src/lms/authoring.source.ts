import type { ApiClient, components } from '@ai-school/api-client';
import { LmsError, LmsWriteError, reach, said } from './lms.source.js';
import type { ContentItem } from './lms.source.js';
import { apiCoursesSource } from './courses.source.js';
import type { CourseDetail, CoursePage, CoursesSource, Colleague } from './courses.source.js';
import { playlistBody, type Lesson } from './authoring.js';

/**
 * Where course authoring reads and writes (S3-WEB-06).
 *
 * Nothing here is new to the API except the section label on a playlist item.
 * A course, its lessons (the content library), the playlist, the review of a
 * lesson, the price and the publish are S3-API-03, S3-API-11 and S3-API-16's.
 * The list, the course and the colleagues are the Courses screen's own source
 * (S3-WEB-08), reused rather than copied, so the two screens cannot disagree
 * about what a course is.
 *
 * Who may do what is the server's: a lesson and a playlist are W on smart_lms;
 * approving a lesson, publishing and pricing are A. The screen reads the level
 * only to decide what to offer.
 */
export type ContentDetail = components['schemas']['ContentDetail'];
export type CourseListing = components['schemas']['CourseListing'];
export type NewCourse = components['schemas']['CreateCourse'];
export type NewLesson = components['schemas']['CreateContentItem'];
export type ListingTerms = components['schemas']['SetCourseListing'];
export type ReviewDecision = components['schemas']['ContentReviewDecision'];

export interface AuthoringSource {
  courses: CoursesSource['courses'];
  course(id: string): Promise<CourseDetail>;
  colleagues: CoursesSource['colleagues'];
  createCourse(course: NewCourse): Promise<CourseDetail>;
  /** The library's lessons, approved or not - pending ones are visible to a writer. */
  lessons(): Promise<ContentItem[]>;
  createLesson(lesson: NewLesson): Promise<ContentDetail>;
  review(contentId: string, decision: ReviewDecision): Promise<ContentDetail>;
  savePlaylist(courseId: string, lessons: readonly Lesson[]): Promise<CourseDetail>;
  publish(courseId: string): Promise<CourseDetail>;
  /** Null when the course has never been priced - the API answers 404, which is a fact, not a fault. */
  listing(courseId: string): Promise<CourseListing | null>;
  setListing(courseId: string, terms: ListingTerms): Promise<CourseListing>;
}

/** How many library items the picker reads. A bound, not a page: the picker also searches. */
export const LESSON_PICK_SIZE = 100;

export function apiAuthoringSource(client: ApiClient): AuthoringSource {
  const base: CoursesSource = apiCoursesSource(client);

  return {
    courses: (query) => base.courses(query),
    course: (id) => base.course(id),
    colleagues: () => base.colleagues(),

    async createCourse(course) {
      const { data, error, response } = await reach(() => client.POST('/v1/learning/courses', { body: course }));
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },

    async lessons() {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/content', { params: { query: { pageSize: LESSON_PICK_SIZE } } }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data.items;
    },

    async createLesson(lesson) {
      const { data, error, response } = await reach(() => client.POST('/v1/learning/content', { body: lesson }));
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },

    async review(contentId, decision) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/learning/content/{id}/review', { params: { path: { id: contentId } }, body: decision }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },

    async savePlaylist(courseId, lessons) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/learning/courses/{id}/playlist', {
          params: { path: { id: courseId } },
          body: playlistBody(lessons),
        }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },

    async publish(courseId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/learning/courses/{id}/publish', { params: { path: { id: courseId } } }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },

    async listing(courseId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/courses/{id}/listing', { params: { path: { id: courseId } } }),
      );
      if (response.status === 404) return null;
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async setListing(courseId, terms) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/learning/courses/{id}/listing', { params: { path: { id: courseId } }, body: terms }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },
  };
}

export type { CoursePage, CourseDetail, Colleague };
