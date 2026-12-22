import {
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { DeviceInfo } from '../auth/auth.service';
import { OTP_TTL_SECONDS } from '../auth/otp';
import { cleanFileName, detectType } from '../chat/media';
import { UploadScanner } from '../chat/files/scanner';
import { DatabaseService } from '../database/database.service';
import { OpenLearningService } from '../open/open.service';
import { OpenTenant } from '../open/open-tenant';
import { cleanPortrait, sniffUpload } from '../storage/clean-upload';
import { FileStore, objectKey, tenantOf } from '../storage/storage.service';
import type { ObjectStream } from '../storage/storage.service';
import { checkAnswers, summaryOf } from './careers-board';
import type { JobSummary } from './careers-board';
import { CareersNetworkService } from './careers-network.service';
import { derive, experienceProblem } from './careers-profile';
import type { EducationEntry, ExperienceEntry, TrainingEntry } from './careers-profile';
import type { ApplicationDto, ApplicationListDto, ApplyDto, CandidateDto, CareersFirebaseSignInDto, CareersSignInDto, CareersSignInResultDto, PostingReportReceivedDto, ReportPostingDto, SaveProfileDto } from './careers.dto';

/**
 * What an account is called until its owner says. A phone code proves a number
 * and not a name; a person who has not given one has not finished a profile, and
 * applies to nobody under this.
 */
const UNNAMED = 'New candidate';
const NO_FAMILY_NAME = 'My family';

export const RESUME_MAX_BYTES = 5 * 1024 * 1024;

/** As uploaded: a phone camera's photograph. What is stored is a 600 px square, tens of KB. */
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;

const RESUME_TYPES: readonly string[] = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

interface PersonRow {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
}

interface CandidateRow {
  id: string;
  branch_id: string;
  headline: string;
  city: string;
  experience_years: number;
  subjects: string[];
  boards: string[];
  qualifications: string[];
  about: string;
  expected_monthly: number | null;
  notice_days: number;
  resume_key: string | null;
  resume_file_name: string | null;
  resume_type: string | null;
  resume_size_bytes: number | null;
  resume_uploaded_at: Date | null;
  photo_key: string | null;
  photo_type: string | null;
  photo_updated_at: Date | null;
  education: EducationEntry[];
  training: TrainingEntry[];
  experience: ExperienceEntry[];
  gender: string | null;
  date_of_birth: string | null;
  languages: string[];
  skills: string[];
  preferred_roles: string[];
  preferred_job_types: string[];
  preferred_cities: string[];
  willing_to_relocate: boolean;
  current_monthly: number | null;
  highest_education: string | null;
  training_kinds: string[];
  current_school: string | null;
  current_title: string | null;
}

/** A date column read as the calendar date it is, not as midnight somewhere. */
const DATE_TEXT = "to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth";

/** At least 18 on the day they save. */
function adultOn(dateOfBirth: string, now: Date): boolean {
  const [y, m, d] = dateOfBirth.split('-').map(Number) as [number, number, number];
  const born = new Date(Date.UTC(y, m - 1, d));
  if (born.getUTCMonth() !== m - 1) return false;
  return new Date(Date.UTC(y + 18, m - 1, d)) <= now;
}

interface ApplicationRow {
  id: string;
  job: JobSummary;
  status: string;
  submitted_at: Date;
  interview_at: Date | null;
  cover_note: string;
  posting_removed_at: Date | null;
}

const APPLICATION_COLUMNS = 'id, job, status, submitted_at, interview_at, cover_note, posting_removed_at';

/**
 * A candidate's own account, profile and applications (S4-API-49).
 *
 * Runs inside the open learning tenant, so no query here can name a school's
 * row. Row level security stops at the tenant; inside it every statement names
 * the candidate, as every open learning service does, because two strangers
 * share this tenant.
 *
 * Signing in is the open learning sign-up, not a copy of it: a teacher with an
 * LMS account is the same person here, and the code, the adult confirmation, the
 * preset and the audit trail are one implementation.
 */
@Injectable()
export class CareersCandidateService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly openLearning: OpenLearningService,
    private readonly network: CareersNetworkService,
    private readonly store: FileStore,
    private readonly scanner: UploadScanner,
  ) {}

  // --------------------------------------------------------------- sign-in

  async requestCode(phone: string): Promise<{ accepted: boolean; expiresInSeconds: number }> {
    await this.openLearning.requestCode(phone);
    return { accepted: true, expiresInSeconds: OTP_TTL_SECONDS };
  }

  signIn(body: CareersSignInDto, device: DeviceInfo): Promise<CareersSignInResultDto> {
    return this.openLearning.signUp({ ...body, fullName: UNNAMED, familyName: NO_FAMILY_NAME }, device);
  }

  signInWithFirebase(body: CareersFirebaseSignInDto, device: DeviceInfo): Promise<CareersSignInResultDto> {
    return this.openLearning.signUpWithFirebase({ ...body, fullName: UNNAMED, familyName: NO_FAMILY_NAME }, device);
  }

  // --------------------------------------------------------------- profile

  private async person(client: PoolClient, userId: string): Promise<PersonRow> {
    const { rows } = await client.query<PersonRow>('SELECT id, full_name, email, phone FROM app_user WHERE id = $1', [userId]);
    if (!rows[0]) throw new NotFoundException('No such account.');
    return rows[0];
  }

  private async candidateOf(client: PoolClient, userId: string): Promise<CandidateRow | undefined> {
    const { rows } = await client.query<CandidateRow>(`SELECT *, ${DATE_TEXT} FROM careers_candidate WHERE user_id = $1`, [userId]);
    return rows[0];
  }

  private view(person: PersonRow, row: CandidateRow | undefined): CandidateDto {
    return {
      id: person.id,
      fullName: person.full_name === UNNAMED ? '' : person.full_name,
      email: person.email,
      phone: person.phone,
      headline: row?.headline ?? '',
      city: row?.city ?? '',
      experienceYears: row?.experience_years ?? 0,
      subjects: row?.subjects ?? [],
      boards: row?.boards ?? [],
      qualifications: row?.qualifications ?? [],
      about: row?.about ?? '',
      expectedMonthly: row?.expected_monthly ?? null,
      noticeDays: row?.notice_days ?? 0,
      education: row?.education ?? [],
      training: row?.training ?? [],
      experience: row?.experience ?? [],
      gender: row?.gender ?? null,
      dateOfBirth: row?.date_of_birth ?? null,
      languages: row?.languages ?? [],
      skills: row?.skills ?? [],
      preferences: {
        roles: row?.preferred_roles ?? [],
        jobTypes: row?.preferred_job_types ?? [],
        cities: row?.preferred_cities ?? [],
        willingToRelocate: row?.willing_to_relocate ?? false,
      },
      currentMonthly: row?.current_monthly ?? null,
      currentSchool: row?.current_school ?? null,
      currentTitle: row?.current_title ?? null,
      highestEducation: row?.highest_education ?? null,
      trainingKinds: row?.training_kinds ?? [],
      resume:
        row?.resume_key && row.resume_file_name && row.resume_uploaded_at
          ? { fileName: row.resume_file_name, sizeBytes: row.resume_size_bytes ?? 0, uploadedAt: row.resume_uploaded_at.toISOString() }
          : null,
      photo: row?.photo_key && row.photo_updated_at ? { updatedAt: row.photo_updated_at.toISOString() } : null,
    };
  }

  me(userId: string): Promise<CandidateDto> {
    return this.db.withCurrentTenant(async (client) => this.view(await this.person(client, userId), await this.candidateOf(client, userId)));
  }

  /**
   * The whole profile, entries and all. The rules that span entries are
   * checked here (one current job, months in order, a TET that names its
   * state), and the columns filters read are derived from the entries in the
   * same statement, so they never disagree with them.
   */
  async saveProfile(userId: string, body: SaveProfileDto): Promise<CandidateDto> {
    const now = new Date();
    const education = body.education as EducationEntry[];
    const training = body.training as TrainingEntry[];
    const experience = body.experience as ExperienceEntry[];
    const wrong = (field: string, message: string) => new UnprocessableEntityException({ statusCode: 422, message, field });
    const problem = experienceProblem(experience, now);
    if (problem) throw wrong(`experience.${problem.index}`, problem.message);
    const unnamed = training.findIndex((t) => (t.kind === 'state_tet' || t.kind === 'other') && t.name === '');
    if (unnamed >= 0) throw wrong(`training.${unnamed}.name`, 'Say which test or course this is: for a TET, the state and the paper.');
    const undated = [...education, ...training].findIndex((e) => !e.pursuing && e.year === null);
    if (undated >= 0) {
      const field = undated < education.length ? `education.${undated}.year` : `training.${undated - education.length}.year`;
      throw wrong(field, 'Add the year it was completed, or mark it as pursuing.');
    }
    if (body.dateOfBirth && !adultOn(body.dateOfBirth, now)) throw wrong('dateOfBirth', 'Check the date of birth: a candidate is at least 18.');
    const derived = derive(education, training, experience, now);
    const { tenantId, branchId } = await this.open.ids();
    return this.db.mutate(async (client, audit) => {
      const before = await this.person(client, userId);
      const named = await client.query<PersonRow>(
        `UPDATE app_user SET full_name = $2, updated_at = now() WHERE id = $1
         RETURNING id, full_name, email, phone`,
        [userId, body.fullName],
      );
      const { rows } = await client.query<CandidateRow>(
        `INSERT INTO careers_candidate
           (tenant_id, branch_id, user_id, headline, city, experience_years, subjects, boards,
            qualifications, about, expected_monthly, notice_days, education, training, experience,
            gender, date_of_birth, languages, skills, preferred_roles, preferred_job_types,
            preferred_cities, willing_to_relocate, current_monthly, highest_education,
            training_kinds, current_school, current_title)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::jsonb, $15::jsonb,
                 $16, $17::date, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28)
         ON CONFLICT (tenant_id, user_id) DO UPDATE
           SET headline = EXCLUDED.headline, city = EXCLUDED.city,
               experience_years = EXCLUDED.experience_years, subjects = EXCLUDED.subjects,
               boards = EXCLUDED.boards, qualifications = EXCLUDED.qualifications,
               about = EXCLUDED.about, expected_monthly = EXCLUDED.expected_monthly,
               notice_days = EXCLUDED.notice_days, education = EXCLUDED.education,
               training = EXCLUDED.training, experience = EXCLUDED.experience,
               gender = EXCLUDED.gender, date_of_birth = EXCLUDED.date_of_birth,
               languages = EXCLUDED.languages, skills = EXCLUDED.skills,
               preferred_roles = EXCLUDED.preferred_roles, preferred_job_types = EXCLUDED.preferred_job_types,
               preferred_cities = EXCLUDED.preferred_cities, willing_to_relocate = EXCLUDED.willing_to_relocate,
               current_monthly = EXCLUDED.current_monthly, highest_education = EXCLUDED.highest_education,
               training_kinds = EXCLUDED.training_kinds, current_school = EXCLUDED.current_school,
               current_title = EXCLUDED.current_title, updated_at = now()
         RETURNING *, ${DATE_TEXT}`,
        [
          tenantId,
          branchId,
          userId,
          body.headline,
          body.city,
          derived.experienceYears,
          body.subjects,
          body.boards,
          derived.qualifications,
          body.about,
          body.expectedMonthly ?? null,
          body.noticeDays,
          JSON.stringify(education),
          JSON.stringify(training),
          JSON.stringify(experience),
          body.gender ?? null,
          body.dateOfBirth ?? null,
          body.languages,
          body.skills,
          body.preferences.roles,
          body.preferences.jobTypes,
          body.preferences.cities,
          body.preferences.willingToRelocate,
          body.currentMonthly ?? null,
          derived.highestEducation,
          derived.trainingKinds,
          derived.currentSchool,
          derived.currentTitle,
        ],
      );
      const row = rows[0] as CandidateRow;
      // That it changed, and not what to: a profile is personal data, and the
      // audit trail has no need of a second copy of it.
      audit({
        action: 'careers_candidate.saved',
        entityType: 'careers_candidate',
        entityId: row.id,
        branchId,
        summary: 'Saved their careers profile',
        ...(before.full_name !== body.fullName ? { after: { nameChanged: true } } : {}),
      });
      return this.view(named.rows[0] as PersonRow, row);
    });
  }

  /**
   * A resume, PDF or Word, up to 5 MB. The bytes decide the type, and a document
   * with a macro or script in it is refused: this is a file a stranger hands to
   * a school's office, who will open it.
   *
   * A new upload writes a new object. Schools already applied to keep the resume
   * that went with their application; only later applications send this one.
   */
  async uploadResume(
    userId: string,
    file: { buffer: Buffer; originalname: string; mimetype: string; size: number } | undefined,
  ): Promise<CandidateDto> {
    if (!file || file.size === 0) throw new UnprocessableEntityException('A resume file is required.');
    if (file.size > RESUME_MAX_BYTES) throw new PayloadTooLargeException('A resume can be at most 5 MB.');
    const contentType = detectType('document', file.buffer, file.mimetype, file.originalname);
    if (!contentType || !RESUME_TYPES.includes(contentType)) {
      throw new UnsupportedMediaTypeException('A resume is a PDF or Word document.');
    }
    const scan = await this.scanner.scan({ bytes: file.buffer, contentType, fileName: file.originalname });
    if (scan.verdict !== 'clean') {
      throw new UnprocessableEntityException('This document could not be accepted. Save it as a plain PDF and try again.');
    }

    const { tenantId, branchId } = await this.open.ids();
    const fileName = cleanFileName(file.originalname, 'document', contentType);
    const key = objectKey(tenantId, 'careers-resume', userId);
    await this.store.put(key, file.buffer, contentType);

    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<CandidateRow>(
        `INSERT INTO careers_candidate
           (tenant_id, branch_id, user_id, resume_key, resume_file_name, resume_type, resume_size_bytes, resume_uploaded_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (tenant_id, user_id) DO UPDATE
           SET resume_key = EXCLUDED.resume_key, resume_file_name = EXCLUDED.resume_file_name,
               resume_type = EXCLUDED.resume_type, resume_size_bytes = EXCLUDED.resume_size_bytes,
               resume_uploaded_at = now(), updated_at = now()
         RETURNING *, ${DATE_TEXT}`,
        [tenantId, branchId, userId, key, fileName, contentType, file.size],
      );
      const row = rows[0] as CandidateRow;
      audit({
        action: 'careers_candidate.resume_uploaded',
        entityType: 'careers_candidate',
        entityId: row.id,
        branchId,
        summary: 'Uploaded a resume',
        after: { contentType, sizeBytes: file.size },
      });
      return this.view(await this.person(client, userId), row);
    });
  }

  /**
   * A photograph, optional. The bytes decide whether it is a picture, and only
   * a re-encoded copy is stored: cropped to a square and with every metadata
   * block gone, the GPS position a phone writes into each photo among them.
   *
   * The photo is live on every application the candidate has sent (0272):
   * a school sees the face the candidate has now, not the one they had when
   * they applied. Unlike the resume, which stays as it was sent.
   */
  async uploadPhoto(userId: string, file: { buffer: Buffer; size: number } | undefined): Promise<CandidateDto> {
    if (!file || file.size === 0) throw new UnprocessableEntityException('A photo file is required.');
    if (file.size > PHOTO_MAX_BYTES) throw new PayloadTooLargeException('A photo can be at most 8 MB.');
    if (sniffUpload(file.buffer)?.kind !== 'photo') throw new UnsupportedMediaTypeException('A photo is a JPEG, PNG or WebP picture.');
    let clean: Awaited<ReturnType<typeof cleanPortrait>>;
    try {
      clean = await cleanPortrait(file.buffer);
    } catch {
      // Starts like a picture and is not one.
      throw new UnsupportedMediaTypeException('A photo is a JPEG, PNG or WebP picture.');
    }

    const { tenantId, branchId } = await this.open.ids();
    const key = objectKey(tenantId, 'careers-photo', userId);
    await this.store.put(key, clean.bytes, clean.contentType);

    return this.db.mutate(async (client, audit) => {
      const before = await this.candidateOf(client, userId);
      const { rows } = await client.query<CandidateRow>(
        `INSERT INTO careers_candidate (tenant_id, branch_id, user_id, photo_key, photo_type, photo_updated_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (tenant_id, user_id) DO UPDATE
           SET photo_key = EXCLUDED.photo_key, photo_type = EXCLUDED.photo_type,
               photo_updated_at = now(), updated_at = now()
         RETURNING *, ${DATE_TEXT}`,
        [tenantId, branchId, userId, key, clean.contentType],
      );
      const row = rows[0] as CandidateRow;
      await this.photoOnApplications(client, row.id, key, clean.contentType);
      audit({
        action: before?.photo_key ? 'careers_candidate.photo_replaced' : 'careers_candidate.photo_added',
        entityType: 'careers_candidate',
        entityId: row.id,
        branchId,
        summary: before?.photo_key ? 'Replaced their careers photo' : 'Added a careers photo',
        after: { sizeBytes: clean.bytes.length },
      });
      return this.view(await this.person(client, userId), row);
    });
  }

  /**
   * The photograph goes, from the profile and from every application sent:
   * no school sees it after this. The object is left in the store.
   */
  async removePhoto(userId: string): Promise<CandidateDto> {
    const none = await this.db.withCurrentTenant(async (client) => {
      const row = await this.candidateOf(client, userId);
      return row?.photo_key ? null : this.view(await this.person(client, userId), row);
    });
    if (none) return none;
    return this.db.mutate(async (client, audit) => {
      const before = await this.candidateOf(client, userId);
      if (!before?.photo_key) throw new ConflictException('The photo was removed at the same moment; reload.');
      const { rows } = await client.query<CandidateRow>(
        `UPDATE careers_candidate SET photo_key = NULL, photo_type = NULL, photo_updated_at = NULL, updated_at = now()
          WHERE id = $1 RETURNING *, ${DATE_TEXT}`,
        [before.id],
      );
      await this.photoOnApplications(client, before.id, null, null);
      audit({
        action: 'careers_candidate.photo_removed',
        entityType: 'careers_candidate',
        entityId: before.id,
        branchId: before.branch_id,
        summary: 'Removed their careers photo',
      });
      return this.view(await this.person(client, userId), rows[0]);
    });
  }

  /** Every application this candidate has sent shows this photo, or none. */
  private async photoOnApplications(client: PoolClient, candidateId: string, key: string | null, type: string | null): Promise<void> {
    await client.query(
      `UPDATE careers_application SET photo_key = $2, photo_type = $3, updated_at = now()
        WHERE candidate_id = $1 AND candidate_tenant_id = app_current_tenant_id()`,
      [candidateId, key, type],
    );
  }

  /** The candidate's own photograph. */
  async photo(userId: string): Promise<ObjectStream> {
    const row = await this.db.withCurrentTenant((client) => this.candidateOf(client, userId));
    const { tenantId } = await this.open.ids();
    if (!row?.photo_key || tenantOf(row.photo_key) !== tenantId) throw new NotFoundException('No photo.');
    const object = await this.store.open(row.photo_key);
    if (!object) throw new NotFoundException('No photo.');
    return object;
  }

  // ---------------------------------------------------------- applications

  private async toApplication(client: PoolClient, row: ApplicationRow): Promise<ApplicationDto> {
    const { rows } = await client.query<{ status: string; at: Date; note: string | null }>(
      'SELECT status, at, note FROM careers_application_step WHERE application_id = $1 ORDER BY at, id',
      [row.id],
    );
    return {
      id: row.id,
      job: row.job,
      status: row.status,
      submittedAt: row.submitted_at.toISOString(),
      timeline: rows.map((s) => ({ status: s.status, at: s.at.toISOString(), note: s.note })),
      interviewAt: row.interview_at?.toISOString() ?? null,
      coverNote: row.cover_note,
      postingRemovedAt: row.posting_removed_at?.toISOString() ?? null,
    };
  }

  applications(userId: string): Promise<ApplicationListDto> {
    return this.db.withCurrentTenant(async (client) => {
      const candidate = await this.candidateOf(client, userId);
      if (!candidate) return { items: [] };
      const { rows } = await client.query<ApplicationRow>(
        `SELECT ${APPLICATION_COLUMNS} FROM careers_application
          WHERE candidate_id = $1 ORDER BY submitted_at DESC`,
        [candidate.id],
      );
      const items: ApplicationDto[] = [];
      for (const row of rows) items.push(await this.toApplication(client, row));
      return { items };
    });
  }

  /**
   * Applying. The same idempotency key twice is one application; a second
   * application to the same job, on a new key, is a 409 naming the first.
   *
   * What is sent is copied onto the application: from then on the school reads
   * that copy, and never this person's profile.
   */
  async apply(userId: string, slug: string, body: ApplyDto): Promise<ApplicationDto> {
    const replay = await this.db.withCurrentTenant(async (client) => {
      const candidate = await this.candidateOf(client, userId);
      if (!candidate) return null;
      const { rows } = await client.query<ApplicationRow>(
        `SELECT ${APPLICATION_COLUMNS} FROM careers_application WHERE candidate_id = $1 AND idempotency_key = $2`,
        [candidate.id, body.idempotencyKey],
      );
      return rows[0] ? { ...(await this.toApplication(client, rows[0])), replayed: true } : null;
    });
    if (replay) return replay;

    const job = await this.network.findOpen(slug);
    if (!job) throw new NotFoundException('That job is not open.');
    const answers = checkAnswers(job.questions, body.answers);
    if ('wrong' in answers) throw new UnprocessableEntityException(`The answer to question ${answers.wrong} is missing or not one of its choices.`);

    const { tenantId: openTenant } = await this.open.ids();
    try {
      return await this.db.mutate(async (client, audit) => {
        const person = await this.person(client, userId);
        const candidate = await this.candidateOf(client, userId);
        if (!candidate || person.full_name === UNNAMED) {
          throw new UnprocessableEntityException({ statusCode: 422, message: 'Finish your profile before applying.', reason: 'profile_incomplete' });
        }
        const inserted = await this.insertUnlessTaken(client, [
          job.tenantId,
          job.branchId,
          job.id,
          openTenant,
          candidate.id,
          body.idempotencyKey,
          body.coverNote,
          body.expectedMonthly ?? null,
          body.noticeDays,
          JSON.stringify(answers.ok),
          person.full_name,
          person.email,
          person.phone,
          candidate.headline,
          candidate.city,
          candidate.experience_years,
          candidate.subjects,
          candidate.boards,
          candidate.qualifications,
          candidate.about,
          JSON.stringify(summaryOf(job)),
          candidate.resume_key,
          candidate.resume_file_name,
          candidate.resume_type,
          candidate.photo_key,
          candidate.photo_type,
          JSON.stringify(candidate.education),
          JSON.stringify(candidate.training),
          JSON.stringify(candidate.experience),
          candidate.gender,
          candidate.date_of_birth,
          candidate.languages,
          candidate.skills,
          candidate.preferred_cities,
          candidate.willing_to_relocate,
          candidate.current_monthly,
          candidate.highest_education,
          candidate.training_kinds,
          candidate.current_school,
          candidate.current_title,
        ]);
        if (!inserted) {
          const live = await client.query<{ id: string }>(
            `SELECT id FROM careers_application WHERE posting_id = $1 AND candidate_id = $2 AND status <> 'withdrawn'`,
            [job.id, candidate.id],
          );
          throw new ConflictException({ statusCode: 409, message: 'You have already applied to this job.', applicationId: live.rows[0]?.id });
        }
        audit({
          action: 'careers_application.submitted',
          entityType: 'careers_application',
          entityId: inserted.id,
          summary: `Applied to posting ${job.id}`,
          after: { postingId: job.id, school: job.school.slug },
        });
        return this.toApplication(client, inserted);
      });
    } catch (error) {
      // The guard's own word that the posting closed under the form.
      if ((error as { code?: string }).code === '23514') throw new ConflictException('That job is no longer open.');
      throw error;
    }
  }

  private async insertUnlessTaken(client: PoolClient, values: unknown[]): Promise<ApplicationRow | null> {
    await client.query('SAVEPOINT careers_apply');
    try {
      const { rows } = await client.query<ApplicationRow>(
        `INSERT INTO careers_application
           (tenant_id, branch_id, posting_id, candidate_tenant_id, candidate_id, idempotency_key,
            cover_note, expected_monthly, notice_days, answers, applicant_name, applicant_email,
            applicant_phone, applicant_headline, applicant_city, applicant_experience,
            applicant_subjects, applicant_boards, applicant_qualifications, applicant_about, job,
            resume_key, resume_file_name, resume_type, photo_key, photo_type, applicant_education,
            applicant_training, applicant_experience_entries, applicant_gender, applicant_date_of_birth,
            applicant_languages, applicant_skills, applicant_preferred_cities, applicant_relocate,
            applicant_current_monthly, applicant_highest_education, applicant_training_kinds,
            applicant_current_school, applicant_current_title)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15, $16, $17, $18,
                 $19, $20, $21::jsonb, $22, $23, $24, $25, $26, $27::jsonb, $28::jsonb, $29::jsonb, $30,
                 $31::date, $32, $33, $34, $35, $36, $37, $38, $39, $40)
         RETURNING ${APPLICATION_COLUMNS}`,
        values,
      );
      await client.query('RELEASE SAVEPOINT careers_apply');
      return rows[0] ?? null;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        await client.query('ROLLBACK TO SAVEPOINT careers_apply');
        return null;
      }
      throw error;
    }
  }

  /** Withdrawing twice is one withdrawal. Past an offer it is a conversation, not a button. */
  async withdraw(userId: string, id: string): Promise<ApplicationDto> {
    const notYours = () => new NotFoundException('No such application.');
    const current = await this.db.withCurrentTenant(async (client) => {
      const candidate = await this.candidateOf(client, userId);
      if (!candidate) throw notYours();
      const { rows } = await client.query<ApplicationRow>(
        `SELECT ${APPLICATION_COLUMNS} FROM careers_application WHERE id = $1 AND candidate_id = $2`,
        [id, candidate.id],
      );
      if (!rows[0]) throw notYours();
      return rows[0].status === 'withdrawn' ? this.toApplication(client, rows[0]) : null;
    });
    if (current) return current;

    return this.db.mutate(async (client, audit) => {
      const candidate = await this.candidateOf(client, userId);
      if (!candidate) throw notYours();
      const { rows } = await client.query<ApplicationRow>(
        `UPDATE careers_application
            SET status = 'withdrawn', status_note = NULL, interview_at = NULL, updated_at = now()
          WHERE id = $1 AND candidate_id = $2 AND status IN ('submitted', 'viewed', 'shortlisted', 'interview')
          RETURNING ${APPLICATION_COLUMNS}`,
        [id, candidate.id],
      );
      if (!rows[0]) throw new ConflictException('This application can no longer be withdrawn.');
      audit({
        action: 'careers_application.withdrawn',
        entityType: 'careers_application',
        entityId: rows[0].id,
        summary: 'Withdrew an application',
      });
      return this.toApplication(client, rows[0]);
    });
  }

  // --------------------------------------------------------------- reporting

  /**
   * A candidate reports a posting to Realtime Schools (S4-PLT-04). One open report per
   * person per posting; only a job on the board, or one they applied to, which
   * they can still see and may have reason to report after it closed.
   *
   * The row is in the open tenant, where no school reads, and nothing about it
   * reaches the school: not the reporter, and not that a report exists.
   */
  async report(userId: string, slug: string, body: ReportPostingDto): Promise<PostingReportReceivedDto> {
    const { branchId } = await this.open.ids();
    const job = await this.network.findOpen(slug);
    return this.db.mutate(async (client, audit) => {
      const target = job ? { posting_id: job.id, tenant_id: job.tenantId } : await this.appliedTo(client, userId, slug);
      if (!target) throw new NotFoundException('No such job.');
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO careers_posting_report (tenant_id, branch_id, reporter_user_id, school_tenant_id, posting_id, reason, details)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, posting_id, reporter_user_id) WHERE status = 'open' DO NOTHING
         RETURNING id`,
        [branchId, userId, target.tenant_id, target.posting_id, body.reason, body.details?.trim() || null],
      );
      const id = rows[0]?.id;
      if (!id) throw new ConflictException('You have already reported this job; we are looking at it.');
      audit({
        action: 'careers_posting_report.filed',
        entityType: 'careers_posting_report',
        entityId: id,
        branchId,
        summary: `Reported a posting: ${body.reason}`,
        after: { postingId: target.posting_id, reason: body.reason },
      });
      return { id, status: 'open' as const };
    });
  }

  private async appliedTo(client: PoolClient, userId: string, slug: string): Promise<{ posting_id: string; tenant_id: string } | undefined> {
    const { rows } = await client.query<{ posting_id: string; tenant_id: string }>(
      `SELECT a.posting_id, a.tenant_id
         FROM careers_application a
         JOIN careers_candidate c ON c.id = a.candidate_id
        WHERE c.user_id = $1 AND a.job ->> 'slug' = $2
        LIMIT 1`,
      [userId, slug],
    );
    return rows[0];
  }
}
