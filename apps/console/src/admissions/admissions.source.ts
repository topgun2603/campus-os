import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Where the admissions pipeline comes from.
 *
 * Two reads and one write. The pipeline counts and the applicant list are
 * separate calls because the strip is the shape of the whole funnel and the
 * list is one slice of it - filtering the list must not change the counts
 * above it, or the strip stops being a funnel and becomes a description of
 * whatever is on screen.
 */
export type Pipeline = components['schemas']['Pipeline'];
export type StageCount = components['schemas']['StageCount'];
export type PipelinePage = components['schemas']['PipelinePage'];
export type Applicant = components['schemas']['Applicant'];
export type ApplicantDetail = components['schemas']['ApplicantDetail'];
export type AllowedMove = components['schemas']['AllowedMove'];
export type TimelineEntry = components['schemas']['TimelineEntry'];

export interface PipelineQuery {
  branchId?: string | undefined;
  stage?: string | undefined;
  q?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

/** What the office types at the counter. See CreateApplication in the API. */
export type NewApplication = components['schemas']['CreateApplication'];

export interface AdmissionsSource {
  /**
   * Enters an application.
   *
   * The staff door, not the public enquiry form: that one is rate limited to
   * five an hour by address, which is right against the open internet and
   * stops a registrar on their fifth entry of the morning.
   */
  create(application: NewApplication): Promise<ApplicantDetail>;
  /** Counts per stage, for the strip. Never narrowed by the stage filter. */
  pipeline(scope: { branchId?: string | undefined }): Promise<Pipeline>;
  list(query: PipelineQuery): Promise<PipelinePage>;
  get(id: string): Promise<ApplicantDetail>;
  advance(id: string, stage: string, reason?: string): Promise<ApplicantDetail>;
  /**
   * The last step: the application becomes a student.
   *
   * Separate from `advance` because it is the one move that needs something
   * the application does not already hold - the school's own admission number.
   * No stage move on its own can reach `enrolled`: the database requires an
   * enrolled application to name the student it created, so the two have to
   * happen in one transaction or neither does.
   */
  enrol(id: string, body: { admissionNo?: string; sectionId?: string }): Promise<ApplicantDetail>;
  /**
   * The number an enrolment that names none would take now, in the school's
   * own pattern (S4-API-141). A suggestion shown in the form, not a hold.
   */
  nextAdmissionNo(): Promise<string>;
  /**
   * The sections at one campus the caller may place a child in, as "Grade 6 A".
   *
   * Asked of the server rather than worked out here: it is the rule the
   * enrolment itself is refused by (ScopeService.canPlace), and a console
   * copy of a role's reach is how a form ends up offering a room the server
   * turns down.
   */
  placeableSections(branchId: string): Promise<PlaceOption[]>;
}

/** One section an enrolment can put a child in. */
export interface PlaceOption {
  id: string;
  label: string;
}

export function apiAdmissionsSource(client: ApiClient): AdmissionsSource {
  return {
    async pipeline({ branchId }) {
      const { data, response } = await client.GET('/v1/admissions/pipeline', {
        params: { query: { ...(branchId ? { branchId } : {}) } },
      });
      if (!response.ok || !data) throw new AdmissionsError(response.status);
      return data;
    },

    async list({ branchId, stage, q, page, pageSize }) {
      const { data, response } = await client.GET('/v1/admissions', {
        params: {
          query: {
            ...(branchId ? { branchId } : {}),
            ...(stage ? { stage } : {}),
            ...(q ? { q } : {}),
            ...(page ? { page } : {}),
            ...(pageSize ? { pageSize } : {}),
          },
        },
      });
      if (!response.ok || !data) throw new AdmissionsError(response.status);
      return data;
    },

    async get(id) {
      const { data, response } = await client.GET('/v1/admissions/{id}', {
        params: { path: { id } },
      });
      if (!response.ok || !data) throw new AdmissionsError(response.status);
      return data;
    },

    async create(application) {
      const { data, error, response } = await client.POST('/v1/admissions', {
        body: application as never,
      });
      /*
       * The server's own sentence, carried through.
       *
       * "That campus or class does not exist at this school" is something the
       * person at the counter can act on; a status code is not. Same reasoning
       * as the student form - a refusal that names the field beats one that
       * names a number.
       */
      if (!response.ok || !data) {
        const body = error as { message?: string | string[] } | undefined;
        const message = Array.isArray(body?.message)
          ? body.message.join('. ')
          : (body?.message ?? '');
        throw new AdmissionsWriteError(response.status, message);
      }
      return data;
    },

    async nextAdmissionNo() {
      const { data, response } = await client.GET('/v1/admissions/next-admission-number', {});
      if (!response.ok || !data) throw new AdmissionsError(response.status);
      return data.admissionNo;
    },

    async enrol(id, body) {
      const { data, error, response } = await client.POST('/v1/admissions/{id}/enrol', {
        params: { path: { id } },
        body: body as never,
      });
      // The server's own sentence: "ADM-0042 is already in use at this school"
      // is something a registrar can act on, and a status code is not.
      if (!response.ok || !data) {
        const body = error as { message?: string | string[] } | undefined;
        const said = Array.isArray(body?.message)
          ? body.message.join('. ')
          : (body?.message ?? '');
        throw new AdmissionsWriteError(response.status, said);
      }
      return data;
    },

    async placeableSections(branchId) {
      const { data, response } = await client.GET('/v1/academic', {
        params: { query: { branchId, placeable: true } },
      });
      if (!response.ok || !data) throw new AdmissionsError(response.status);
      // A retired class or section is not one a child can be placed in.
      return data.classes
        .filter((k) => k.active)
        .flatMap((k) =>
          k.sections.filter((s) => s.active).map((s) => ({ id: s.id, label: `${k.name} ${s.name}` })),
        );
    },

    async advance(id, stage, reason) {
      const { data, error, response } = await client.POST('/v1/admissions/{id}/stage', {
        params: { path: { id } },
        body: { stage, ...(reason ? { reason } : {}) },
      });
      /*
       * The server's own sentence, carried through - for the same reason as
       * create(), and because of a bug this fixes.
       *
       * The screen used to read only the status, and 422 there meant one
       * thing: the move needs a reason. But the pipeline refuses a second
       * thing with 422 - enrolling without the student record that enrolment
       * creates - so somebody who had typed a perfectly good reason was told
       * to give a reason. A refusal that argues with what the reader just
       * did is worse than no refusal at all.
       */
      if (!response.ok || !data) {
        const body = error as { message?: string | string[] } | undefined;
        const said = Array.isArray(body?.message)
          ? body.message.join('. ')
          : (body?.message ?? '');
        throw new AdmissionsWriteError(response.status, said);
      }
      return data;
    },
  };
}

/**
 * The status, carried through.
 *
 * Three of them mean different things here and the screen shows three
 * different faces: 409 is a move the pipeline does not allow, 422 is a
 * move that needed a reason, and 403 is somebody who may read the funnel
 * and not push anybody along it.
 */
export class AdmissionsError extends Error {
  constructor(readonly status: number) {
    super(`The admissions API returned ${status}`);
    this.name = 'AdmissionsError';
  }
}

/**
 * A write that was refused, carrying what the server said about it.
 *
 * Separate from the error above because a failed list is a screen state and a
 * failed save is a sentence beside the field somebody just typed in.
 */
export class AdmissionsWriteError extends AdmissionsError {
  /**
   * What the server actually said, or `''` when it said nothing useful.
   *
   * Kept apart from `message`, which falls back to the status line so the
   * error still reads in a log. A caller deciding whether to show the
   * server's words needs to know whether there are any.
   */
  readonly said: string;

  constructor(status: number, said: string) {
    super(status);
    this.name = 'AdmissionsWriteError';
    this.said = said;
    if (said) this.message = said;
  }
}
