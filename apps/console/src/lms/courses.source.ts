import type { ApiClient, components } from '@campus-os/api-client';
import { LmsError, LmsWriteError, reach, said, type ChatChannelDetail } from './lms.source.js';

/**
 * Courses and their moderated discussions (S3-WEB-08), from the API.
 *
 * The catalogue and one course are S3-API-11's; the discussion is S3-API-17's
 * `POST /v1/learning/courses/{id}/discussion`, and who is seated in it is the
 * chat channel's own roster. The learners on the course come from the progress
 * report, which is the only place the API lists the children on a course by
 * name - and that is what "who is waiting" is read against.
 *
 * The same refusal shapes as the rest of Smart LMS (`LmsError`,
 * `LmsWriteError`), because it is the same module and the same cell.
 */
export type CourseSummary = components['schemas']['CourseSummary'];
export type CoursePage = components['schemas']['CoursePage'];
export type CourseDetail = components['schemas']['CourseDetail'];
export type CourseDiscussion = components['schemas']['CourseDiscussion'];
export type CourseLearner = components['schemas']['StudentCourseProgress'];

export interface CourseQuery {
  branchId?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

/** A member of staff who can be named as a moderator: a login, and the name to show. */
export interface Colleague {
  userId: string;
  name: string;
}

export interface NewCourseDiscussion {
  moderatorUserId: string;
  name?: string | undefined;
  topic?: string | undefined;
}

export interface CoursesSource {
  courses(query: CourseQuery): Promise<CoursePage>;
  course(id: string): Promise<CourseDetail>;
  /** The children on the course this person reaches, by name. */
  learners(courseId: string): Promise<CourseLearner[]>;
  /** The discussion's channel with its roster - seats that ended included. */
  roster(channelId: string): Promise<ChatChannelDetail>;
  /**
   * Staff this person can name as a moderator, besides themselves.
   *
   * See `apiCoursesSource` for where these come from today and why it is not
   * the staff register.
   */
  colleagues(): Promise<Colleague[]>;
  openDiscussion(courseId: string, discussion: NewCourseDiscussion): Promise<ChatChannelDetail>;
}

/** How many classroom channels are read for colleagues. A bound, not a page. */
export const COLLEAGUE_CHANNELS = 12;

/** ChannelPanel's CLASSROOM_KINDS, restated so a source does not import a component. */
const ROOMS: readonly string[] = ['section', 'group', 'announcement'];

export function apiCoursesSource(client: ApiClient): CoursesSource {
  return {
    async courses({ branchId, page, pageSize }) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/courses', {
          params: {
            query: {
              ...(branchId ? { branchId } : {}),
              ...(page ? { page } : {}),
              ...(pageSize ? { pageSize } : {}),
            },
          },
        }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async course(id) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/courses/{id}', { params: { path: { id } } }),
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

    async roster(channelId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/chat/channels/{id}', { params: { path: { id: channelId } } }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    /*
     * Not the staff register, because the API offers none a teacher can use:
     * `GET /v1/staff` needs staff_hr_payroll, which a teacher does not hold,
     * and it answers with a staff id and "hasLogin" but never the login itself
     * - and a moderator is a login. So the colleagues offered are the staff
     * seated in the classroom channels this person reads, which are logins the
     * database has already proved are on the register. The server checks the
     * one chosen either way. When the API grows a staff directory for smart_lms
     * (proposed alongside S3-WEB-08), only this function changes.
     */
    async colleagues() {
      const { data, response } = await reach(() => client.GET('/v1/chat/channels'));
      if (!response.ok || !data) throw new LmsError(response.status);
      const rooms = data.items.filter((c) => ROOMS.includes(c.kind)).slice(0, COLLEAGUE_CHANNELS);
      const details = await Promise.all(
        rooms.map(async (c) => {
          const found = await reach(() =>
            client.GET('/v1/chat/channels/{id}', { params: { path: { id: c.id } } }),
          );
          return found.response.ok && found.data ? found.data.members : [];
        }),
      );
      return staffIn(details.flat());
    },

    async openDiscussion(courseId, { moderatorUserId, name, topic }) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/learning/courses/{id}/discussion', {
          params: { path: { id: courseId } },
          body: {
            moderatorUserId,
            ...(name ? { name } : {}),
            ...(topic ? { topic } : {}),
          },
        }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },
  };
}

/** Staff with a current seat and a name, once each, in name order. */
export function staffIn(members: readonly ChatChannelDetail['members'][number][]): Colleague[] {
  const byId = new Map<string, Colleague>();
  for (const m of members) {
    if (m.partyKind !== 'staff' || m.leftAt || !m.label) continue;
    if (!byId.has(m.userId)) byId.set(m.userId, { userId: m.userId, name: m.label });
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}
