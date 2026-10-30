import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { PageQuery } from '../common/paging';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/*
 * Every class in this file is named with a word the rest of the contract does
 * not use - Content, Lesson, Course, Playlist, Playback, Checkpoint, Progress.
 * That is not style. @nestjs/swagger keys components.schemas by class name, so
 * two DTOs called `ImportResult` in two modules silently collapse into one
 * schema and the generated client hands half its callers the wrong shape. That
 * exact collision shipped in this repository, between a student import and a
 * settlement, which is why the names here were checked against the whole of
 * contracts/openapi.json before being written.
 */

/** The five kinds the library's cards actually show, as 0034 constrains them. */
export const CONTENT_KINDS = ['video', 'notes', 'question_bank', 'pack', 'checkpoint', 'text', 'quiz', 'assignment'] as const;
export const CONTENT_ORIGINS = ['staff', 'student', 'ai', 'vendor'] as const;
export const CONTENT_VISIBILITIES = ['school', 'network', 'premium'] as const;
export const SCHOOL_REVIEW_STATES = ['pending', 'approved', 'rejected'] as const;
export const NETWORK_REVIEW_STATES = ['not_submitted', 'pending', 'approved', 'rejected'] as const;
export const COURSE_STATUSES = ['draft', 'published', 'archived'] as const;
export const ENROLMENT_SOURCES = ['section', 'manual', 'self'] as const;
export const CUE_SOURCES = ['asr', 'human'] as const;

// ------------------------------------------------------------------ the library

export class CreateContentItem {
  @ApiProperty({ enum: CONTENT_KINDS })
  @IsIn(CONTENT_KINDS)
  kind!: (typeof CONTENT_KINDS)[number];

  @ApiProperty({ example: 'Quadratics · completing the square' })
  @IsString()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The campus this belongs to. Omitted means the school: 0034 uses a null branch for ' +
      'content shared across every campus, the same convention role_grant.branch_id uses.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'What year group this is pitched at.' })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional({
    enum: CONTENT_ORIGINS,
    default: 'staff',
    description:
      'What kind of thing made this. Declared rather than inferred from the uploader, ' +
      'because the one the model wrote is the one that must never reach a child ' +
      'unreviewed - and it starts pending whatever this says.',
  })
  @IsOptional()
  @IsIn(CONTENT_ORIGINS)
  origin?: (typeof CONTENT_ORIGINS)[number];

  @ApiPropertyOptional({
    default: 'en',
    example: 'hi',
    description: 'BCP 47, lower case. English and Hindi at launch.',
  })
  @IsOptional()
  @Matches(/^[a-z]{2}(-[a-z0-9]{2,8})*$/, {
    message: 'language must be a lower-case BCP 47 tag, such as en or hi-in',
  })
  language?: string;

  @ApiPropertyOptional({
    example: 842,
    description:
      'The length of the media, in seconds. Required for a video and refused for anything ' +
      'else: without it the player cannot draw a progress bar and there is nothing for the ' +
      'high-water mark to clamp against, and a page of notes with a length in seconds is a ' +
      'number some report will eventually average.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  durationSeconds?: number;
}

export class UpdateContentItem {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional({ example: 'hi' })
  @IsOptional()
  @Matches(/^[a-z]{2}(-[a-z0-9]{2,8})*$/)
  language?: string;
}

export class ContentReviewDecision {
  @ApiProperty({
    enum: ['approve', 'reject'],
    description:
      'The named human act. 0034 refuses an approved row with no reviewer, so there is no ' +
      'path from a model to approved content whatever a handler believes it is doing.',
  })
  @IsIn(['approve', 'reject'])
  decision!: 'approve' | 'reject';

  @ApiPropertyOptional({
    example: 'Audio drops out from 6:10; refilm the worked example.',
    description:
      'Why. Required on a rejection - the teacher whose video was turned down gets told ' +
      'why, and the database refuses a rejection without one.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class ContentSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: CONTENT_KINDS })
  kind!: (typeof CONTENT_KINDS)[number];

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  description?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Null means school-wide.' })
  branchId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  classId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  subjectId?: string | null;

  @ApiProperty({ enum: CONTENT_ORIGINS })
  origin!: (typeof CONTENT_ORIGINS)[number];

  @ApiPropertyOptional({ nullable: true, description: 'Whose byline, or null if they have left.' })
  authorName?: string | null;

  @ApiProperty()
  language!: string;

  @ApiProperty({ enum: CONTENT_VISIBILITIES })
  visibility!: (typeof CONTENT_VISIBILITIES)[number];

  @ApiProperty({ enum: SCHOOL_REVIEW_STATES })
  schoolReviewState!: (typeof SCHOOL_REVIEW_STATES)[number];

  @ApiProperty({ enum: NETWORK_REVIEW_STATES })
  networkReviewState!: (typeof NETWORK_REVIEW_STATES)[number];

  @ApiPropertyOptional({ nullable: true, example: 842 })
  durationSeconds?: number | null;

  @ApiProperty({
    description:
      'Whether an object has been uploaded. The key itself is never returned: it is ' +
      'tenant-prefixed and opaque, and a client that held one would be a client that ' +
      'could ask for it directly.',
  })
  hasMedia!: boolean;

  @ApiProperty({ example: '2026-10-18T06:15:00.000Z' })
  createdAt!: string;
}

export const VIDEO_STATUSES = ['awaiting_upload', 'processing', 'ready', 'errored'] as const;

/** A ready film's shape (S4-PUB-12, ADR-0024). */
export const VIDEO_ORIENTATIONS = ['vertical', 'horizontal'] as const;

/** Vertical when taller than wide; null while the size is unknown. */
export function orientationOf(width: number | null | undefined, height: number | null | undefined): (typeof VIDEO_ORIENTATIONS)[number] | null {
  if (!width || !height) return null;
  return height > width ? 'vertical' : 'horizontal';
}

/** Where a Mux-hosted lesson is in processing. ADR-0013. */
export class ContentVideoState {
  @ApiProperty({ enum: ['mux'] })
  provider!: 'mux';

  @ApiProperty({
    enum: VIDEO_STATUSES,
    description:
      'awaiting_upload until the browser has sent the file, processing while Mux encodes ' +
      'it, ready once it can be played, errored with a reason if it cannot.',
  })
  status!: (typeof VIDEO_STATUSES)[number];

  @ApiPropertyOptional({ nullable: true, description: 'Why it failed, for the teacher.' })
  failureReason?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'en',
    description:
      'The language captions were generated in, or null when none were - which is the ' +
      'answer for a Hindi lesson, because Mux does not generate Hindi captions.',
  })
  captionLanguage?: string | null;

  @ApiProperty({ description: 'Whether the generated transcript has been stored for search.' })
  hasTranscript!: boolean;
}

/** A one-time URL the teacher's browser uploads a lesson to, straight to Mux. */
export class ContentVideoUpload {
  @ApiProperty({ format: 'uuid' })
  contentItemId!: string;

  @ApiProperty({
    description:
      'PUT the file here, from the browser. It goes to Mux and never through this API. ' +
      'Single use; ask again for a new one.',
  })
  uploadUrl!: string;

  @ApiProperty({ example: '2026-10-19T07:00:00.000Z' })
  expiresAt!: string;

  @ApiProperty({ enum: VIDEO_STATUSES, example: 'awaiting_upload' })
  status!: (typeof VIDEO_STATUSES)[number];

  @ApiPropertyOptional({ nullable: true, example: 'en' })
  captionLanguage?: string | null;
}

export class ContentDetail extends ContentSummary {
  @ApiPropertyOptional({
    type: ContentVideoState,
    nullable: true,
    description: 'Present when the media is hosted on the video service rather than our store.',
  })
  video?: ContentVideoState | null;

  @ApiPropertyOptional({ nullable: true, description: 'Who approved or turned this down.' })
  reviewedByName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  reviewedAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  reviewNote?: string | null;

  @ApiProperty({
    example: 0,
    description: 'Transcript cues on file. Zero on a lesson nobody has captioned.',
  })
  cueCount!: number;

  @ApiProperty({
    example: 2,
    description:
      'How many playlists this sits in. Asked before anything is retired, because 0034 ' +
      'refuses to delete content a course depends on.',
  })
  usedInCourses!: number;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'The text of notes written in the app - a model’s notes, once a person confirmed them ' +
      '(S4-AI-07). Markdown. Null for anything uploaded as a file.',
  })
  body?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    format: 'uuid',
    description: 'The lesson these notes were made from, when they were made from one.',
  })
  derivedFromId?: string | null;
}

export class ContentPage {
  @ApiProperty({ type: [ContentSummary] })
  items!: ContentSummary[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 50 })
  pageSize!: number;

  @ApiProperty({
    example: 1840,
    description: 'Within this caller’s campuses and filters, not the whole library.',
  })
  total!: number;
}

export class LibraryQuery {
  @ApiPropertyOptional({ description: 'Free text over the title and description.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ enum: CONTENT_KINDS, description: 'Videos, notes, question banks.' })
  @IsOptional()
  @IsIn(CONTENT_KINDS)
  kind?: (typeof CONTENT_KINDS)[number];

  @ApiPropertyOptional({
    enum: CONTENT_VISIBILITIES,
    description:
      'The library screen’s tabs - Network, School, Premium - which the handoff draws as ' +
      'who an item is shared with rather than what it is. Filtered here and not on the ' +
      'page, because a tab that filtered one page of fifty would report a total it never ' +
      'drew.',
  })
  @IsOptional()
  @IsIn(CONTENT_VISIBILITIES)
  visibility?: (typeof CONTENT_VISIBILITIES)[number];

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'One campus. School-wide content - the rows with no branch - is always included, ' +
      'because content that belongs to the school belongs to each of its campuses.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional({
    enum: SCHOOL_REVIEW_STATES,
    description: 'Set to pending for the administrator’s approval queue.',
  })
  @IsOptional()
  @IsIn(SCHOOL_REVIEW_STATES)
  reviewState?: (typeof SCHOOL_REVIEW_STATES)[number];

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  // Query strings are text; without this the validator sees "2" and rejects it.
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 50, default: 50, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

// --------------------------------------------------------------- the transcript

export class TranscriptCueInput {
  @ApiProperty({ example: 262000, description: 'Milliseconds from the start of the media.' })
  @IsInt()
  @Min(0)
  startsAtMs!: number;

  @ApiProperty({ example: 266500 })
  @IsInt()
  @Min(1)
  endsAtMs!: number;

  @ApiPropertyOptional({
    example: 'Ms. Bhatia',
    description: 'Where diarisation produced one. Absent on a pinned note.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  speaker?: string;

  @ApiProperty({ example: 'So the discriminant tells you how many roots there are.' })
  @IsString()
  @MaxLength(2000)
  body!: string;

  @ApiProperty({
    enum: CUE_SOURCES,
    description:
      'asr is the model, human is somebody who typed or corrected it. A machine cue must ' +
      'carry a confidence, because the one place a model’s output lands in a tenant table ' +
      'is the one place a reader should see how much to trust it.',
  })
  @IsIn(CUE_SOURCES)
  source!: (typeof CUE_SOURCES)[number];

  @ApiPropertyOptional({ example: 0.93, minimum: 0, maximum: 1 })
  @IsOptional()
  @Min(0)
  @Max(1)
  confidence?: number;
}

export class ReplaceTranscript {
  @ApiProperty({
    type: [TranscriptCueInput],
    description:
      'The whole transcript, not a patch. 0034 made these rows mutable on purpose: a ' +
      'transcript is a machine’s best reading of a sound file and the sound file is the ' +
      'thing of record, so a better model or a teacher correcting a word replaces it ' +
      'wholesale. Sending an empty list removes the transcript.',
  })
  @IsArray()
  // An hour of speech is roughly nine hundred cues; four thousand covers a
  // long lecture and still bounds one request.
  @ArrayMaxSize(4000)
  @ValidateNested({ each: true })
  @Type(() => TranscriptCueInput)
  cues!: TranscriptCueInput[];

  @ApiPropertyOptional({
    example: 'whisper-large-v3',
    description:
      'What produced this, for the audit record. "Regenerated by" is the first question ' +
      'when a search starts returning the wrong timecodes.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  producedBy?: string;
}

export class TranscriptCue {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 262000 })
  startsAtMs!: number;

  @ApiProperty({ example: 266500 })
  endsAtMs!: number;

  @ApiPropertyOptional({ nullable: true })
  speaker?: string | null;

  @ApiProperty()
  body!: string;

  @ApiProperty({ enum: CUE_SOURCES })
  source!: (typeof CUE_SOURCES)[number];

  @ApiPropertyOptional({ nullable: true, example: 0.93 })
  confidence?: number | null;
}

export class LessonTranscript {
  @ApiProperty({ format: 'uuid' })
  contentItemId!: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'The phrase these cues were matched against, or null for the whole transcript.',
  })
  query?: string | null;

  @ApiProperty({
    type: [TranscriptCue],
    description: 'In timecode order, which is the order the player seeks through.',
  })
  cues!: TranscriptCue[];

  @ApiProperty({
    example: 412,
    description:
      'Cues on file, whatever the query matched. A search that returns nothing out of four ' +
      'hundred is "nothing in this lesson matches"; out of zero it is "this lesson has no ' +
      'transcript", and the empty state the design draws is different for each.',
  })
  totalCues!: number;
}

export class TranscriptSearchQuery {
  @ApiPropertyOptional({
    example: 'discriminant',
    description:
      'Search inside this lesson. Matched by the database’s own index over the cue bodies, ' +
      'with the simple configuration 0034 chose - English stemming applied to Hindi ' +
      'produces tokens that match nothing while looking like it worked.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
}

// ----------------------------------------------------------------- the playback

export class PlaybackGrant {
  @ApiProperty({ format: 'uuid' })
  contentItemId!: string;

  @ApiProperty({
    example: '/v1/learning/media/eyJ0IjoiLi4uIn0.Zm9vYmFy',
    description:
      'Where to point a <video>. Relative, because the host a school reaches this API on is ' +
      'the host its own console was served from and baking an absolute one in is how a ' +
      'staging link ends up in production.',
  })
  url!: string;

  @ApiProperty({
    example: '2026-10-18T06:25:00.000Z',
    description:
      'After this the link is refused and a fresh one must be fetched. A player that gets a ' +
      '403 mid-lesson should ask again rather than stop: ten minutes is short on purpose, ' +
      'because a signed URL is not re-checked against permissions when it is redeemed.',
  })
  expiresAt!: string;

  @ApiProperty({ example: 600 })
  expiresInSeconds!: number;

  @ApiProperty({ example: 'video/mp4' })
  contentType!: string;

  @ApiPropertyOptional({ nullable: true, example: 842 })
  durationSeconds?: number | null;

  @ApiProperty({
    enum: ['file', 'mux'],
    description:
      'file: url is our own signed media route. mux: url is a Mux HLS stream with a signed ' +
      'token in it, and playbackId and playbackToken are the same thing in the two pieces ' +
      'Mux Player takes.',
  })
  provider!: 'file' | 'mux';

  @ApiPropertyOptional({ nullable: true })
  playbackId?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'A Mux signed playback JWT.' })
  playbackToken?: string | null;
}

// ------------------------------------------------------------------ the course

const CATEGORY_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** ISO 639 code, as the marketplace catalogue stores it (0167): "en", "hi", "kn". */
const COURSE_LANGUAGE = /^[a-z]{2,3}$/;

export class CreateCourse {
  @ApiProperty({ format: 'uuid', description: 'A course belongs to one campus.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'Grade 10 Maths · Quadratics' })
  @IsString()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  summary?: string;

  @ApiProperty({
    example: '2026-27',
    description:
      'A course is a course in a year. Next July is a different set of children, and ' +
      'reusing the row would rewrite the progress of the ones who already finished it.',
  })
  @Matches(/^\d{4}-\d{2}$/, { message: 'academicYear must look like 2026-27' })
  academicYear!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Omitted for a course not tied to one class - a remedial track, a club.',
  })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional({
    example: 'coding-technology',
    description:
      'The marketplace category (S4-API-17), set while authoring. A creator must name one ' +
      'before submitting the course to the network.',
  })
  @IsOptional()
  @Matches(CATEGORY_SLUG, { message: 'categorySlug must be a lowercase slug' })
  categorySlug?: string;

  @ApiPropertyOptional({
    example: 'hi',
    description:
      'The language the course is taught in (S4-PUB-06), an ISO 639 code; English when ' +
      'omitted. The marketplace shows it and filters by it once the course is approved.',
  })
  @IsOptional()
  @Matches(COURSE_LANGUAGE, { message: 'language must be an ISO 639 code like en or hi' })
  language?: string;
}

/**
 * The course's own words, changed after it was made (S4-PUB-06). Each field is
 * optional and only what is sent changes. On a course already offered to the
 * network the change sends it back for review, as a lesson change does: the
 * reviewer approved the title and summary learners were going to read.
 */
export class UpdateCourse {
  @ApiPropertyOptional({ example: 'Spoken Hindi in 30 days', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/\S/, { message: 'title must say something' })
  title?: string;

  @ApiPropertyOptional({ maxLength: 2000, nullable: true, description: 'Null or empty clears it.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  summary?: string | null;

  @ApiPropertyOptional({ example: 'hi', description: 'An ISO 639 code.' })
  @IsOptional()
  @Matches(COURSE_LANGUAGE, { message: 'language must be an ISO 639 code like en or hi' })
  language?: string;
}

export class SetCourseCategory {
  @ApiProperty({
    example: 'coding-technology',
    nullable: true,
    description: 'A category slug from the marketplace, or null to clear it.',
  })
  @ValidateIf((_o, v) => v !== null)
  @Matches(CATEGORY_SLUG, { message: 'categorySlug must be a lowercase slug' })
  categorySlug!: string | null;
}

export class PlaylistEntryInput {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  contentItemId!: string;

  @ApiPropertyOptional({
    default: true,
    description: 'Whether finishing the course requires finishing this.',
  })
  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @ApiPropertyOptional({
    default: false,
    description:
      'The playlist’s "Locked" badge: you do not sit the checkpoint before watching the ' +
      'lesson. A flag rather than a graph of prerequisites, because sequential is the only ' +
      'gate the design shows.',
  })
  @IsOptional()
  @IsBoolean()
  lockedUntilPreviousComplete?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    maxLength: 120,
    example: 'Foundations',
    description:
      'The section this lesson sits in. A section is a run of consecutive lessons that ' +
      'carry the same title, so reordering sections is reordering the runs; a title that ' +
      'appears in two separate runs is refused. Omitted or null is no section.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Matches(/\S/, { message: 'sectionTitle must say something' })
  sectionTitle?: string | null;
}

export class ReplacePlaylist {
  @ApiProperty({
    type: [PlaylistEntryInput],
    description:
      'The playlist in order, first to last. Positions are assigned from this order rather ' +
      'than sent, so a reorder is a list and not arithmetic the client has to get right.',
  })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PlaylistEntryInput)
  items!: PlaylistEntryInput[];
}

export class PlaylistEntry {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  contentItemId!: string;

  @ApiProperty({ example: 1, description: 'One-based, and the order the player walks.' })
  position!: number;

  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: CONTENT_KINDS })
  kind!: (typeof CONTENT_KINDS)[number];

  @ApiPropertyOptional({ nullable: true, example: 842 })
  durationSeconds?: number | null;

  @ApiProperty()
  isRequired!: boolean;

  @ApiProperty()
  lockedUntilPreviousComplete!: boolean;

  @ApiPropertyOptional({
    nullable: true,
    example: 'Foundations',
    description: 'The section this lesson sits in, or null when the course is not sectioned.',
  })
  sectionTitle?: string | null;

  @ApiPropertyOptional({
    enum: VIDEO_STATUSES,
    nullable: true,
    description:
      'Where the lesson’s film stands on the video service (S4-PUB-06), so an authoring ' +
      'screen can show a film still processing or one that failed without asking lesson by ' +
      'lesson. Null when the lesson is not hosted there. Set by GET /learning/courses/{id}.',
  })
  videoStatus?: (typeof VIDEO_STATUSES)[number] | null;

  @ApiPropertyOptional({ nullable: true, description: 'Why the film failed, when it did.' })
  videoFailureReason?: string | null;

  @ApiPropertyOptional({
    enum: VIDEO_ORIENTATIONS,
    nullable: true,
    description: 'The film’s shape, once it is ready (S4-PUB-12): vertical is taller than wide. Null until the video service has measured it.',
  })
  orientation?: (typeof VIDEO_ORIENTATIONS)[number] | null;
}

export class CourseSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  classId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  subjectId?: string | null;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  summary?: string | null;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({ enum: COURSE_STATUSES })
  status!: (typeof COURSE_STATUSES)[number];

  @ApiPropertyOptional({ nullable: true })
  publishedAt?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'coding-technology' })
  categorySlug?: string | null;

  @ApiProperty({ example: 'en', description: 'The language it is taught in, an ISO 639 code (S4-PUB-06).' })
  language!: string;

  @ApiProperty({ example: 4 })
  itemCount!: number;

  @ApiProperty({ example: 38 })
  activeEnrolments!: number;
}

export const DISCUSSION_SEATS = ['member', 'moderator', 'observer'] as const;

/**
 * The course's moderated discussion, as the course screen names it.
 *
 * Only what the screen needs to draw the row and open the thread. The thread
 * itself is read through /v1/chat/channels/{channelId}, where whether this
 * person may read it is decided the same way as for every other conversation.
 */
export class CourseDiscussion {
  @ApiProperty({ format: 'uuid', description: 'Open it at /v1/chat/channels/{channelId}.' })
  channelId!: string;

  @ApiProperty({ example: 'Algebra foundations · Discussion' })
  name!: string;

  @ApiProperty({ enum: ['open', 'archived'] })
  status!: 'open' | 'archived';

  @ApiProperty({ format: 'uuid', description: 'The member of staff accountable for it.' })
  moderatorUserId!: string;

  @ApiPropertyOptional({ nullable: true, example: 'Ms Iyer' })
  moderatorName?: string | null;

  @ApiPropertyOptional({
    enum: DISCUSSION_SEATS,
    nullable: true,
    description:
      'The seat this person holds in it now: member (a learner, or staff), moderator, or ' +
      'observer (a guardian, who reads and does not post). Null for no current seat - not on ' +
      'the course, or the seat ended with a refund or a withdrawal.',
  })
  mySeat?: (typeof DISCUSSION_SEATS)[number] | null;
}

export class CourseDetail extends CourseSummary {
  @ApiPropertyOptional({ nullable: true })
  ownerName?: string | null;

  @ApiProperty({ type: [PlaylistEntry] })
  items!: PlaylistEntry[];

  @ApiPropertyOptional({
    type: CourseDiscussion,
    nullable: true,
    description: 'The course’s discussion, or null when nobody from the school has opened one.',
  })
  discussion?: CourseDiscussion | null;
}

export class OpenCourseDiscussion {
  @ApiProperty({
    format: 'uuid',
    description:
      'The member of staff who moderates it - on this school’s staff register, which the ' +
      'database checks. They are seated as its moderator in the same transaction.',
  })
  @IsUUID()
  moderatorUserId!: string;

  @ApiPropertyOptional({
    example: 'Algebra foundations · Discussion',
    description: 'Defaults to the course title followed by "· Discussion".',
  })
  @IsOptional()
  @IsString()
  @Matches(/\S/, { message: 'name must say something' })
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 'Questions on this week’s lessons' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  topic?: string;
}

export class CourseStatusCounts {
  @ApiProperty() draft!: number;
  @ApiProperty() published!: number;
  @ApiProperty() archived!: number;
}

export class CourseFacets {
  @ApiProperty({ type: CourseStatusCounts }) status!: CourseStatusCounts;
}

export class CoursePage {
  @ApiProperty({ type: [CourseSummary] })
  items!: CourseSummary[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 50 })
  pageSize!: number;

  @ApiProperty({ example: 12 })
  total!: number;

  @ApiPropertyOptional({
    type: CourseFacets,
    description: 'How many courses each status would leave, with every other filter applied (S4-PUB-22).',
  })
  facets?: CourseFacets;
}

export const COURSE_SORTS = ['newest', 'oldest', 'title_asc', 'title_desc', 'lessons'] as const;

export class CourseListQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ example: '2026-27' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/)
  academicYear?: string;

  @ApiPropertyOptional({ enum: COURSE_STATUSES })
  @IsOptional()
  @IsIn(COURSE_STATUSES)
  status?: (typeof COURSE_STATUSES)[number];

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 50, default: 50, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;

  @ApiPropertyOptional({
    type: String,
    example: 'draft,published',
    description: 'Several statuses, comma separated (S4-PUB-22). With status, both apply.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',').map((v) => v.trim()).filter(Boolean) : value,
  )
  @IsIn(COURSE_STATUSES, { each: true })
  statuses?: (typeof COURSE_STATUSES)[number][];

  @ApiPropertyOptional({ example: 'en', description: 'The language the course is taught in.' })
  @IsOptional()
  @Matches(/^[a-z]{2,3}$/)
  language?: string;

  @ApiPropertyOptional({ example: 'school-subjects' })
  @IsOptional()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  @MaxLength(60)
  categorySlug?: string;

  @ApiPropertyOptional({ maxLength: 100, description: 'Words in the title or summary.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({
    enum: COURSE_SORTS,
    description: 'Without one: published first, then newest - the catalogue a teacher opens.',
  })
  @IsOptional()
  @IsIn(COURSE_SORTS)
  sort?: (typeof COURSE_SORTS)[number];
}

// --------------------------------------------------------------- the enrolment

export class EnrolInCourse {
  @ApiPropertyOptional({
    type: [String],
    description:
      'Children to enrol by id. Give this or sectionId; both together is accepted and ' +
      'de-duplicated, because "the whole class and these two from next door" is a real ' +
      'thing a teacher does.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  studentIds?: string[];

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Every active child in one section, which is the "assign to 8-C" button.',
  })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({
    enum: ENROLMENT_SOURCES,
    default: 'section',
    description:
      'How they came to be enrolled. A course with forty section enrolments and no ' +
      'self-enrolments is compulsory, and the reverse is one nobody was told to do.',
  })
  @IsOptional()
  @IsIn(ENROLMENT_SOURCES)
  source?: (typeof ENROLMENT_SOURCES)[number];
}

export class CourseEnrolmentResult {
  @ApiProperty({ format: 'uuid' })
  courseId!: string;

  @ApiProperty({ example: 38, description: 'Children who were not enrolled and now are.' })
  enrolled!: number;

  @ApiProperty({
    example: 2,
    description:
      'Children already on the course. One row per child per course, so the button pressed ' +
      'twice on a bad connection lands here rather than duplicating anybody.',
  })
  alreadyEnrolled!: number;

  @ApiProperty({
    example: 1,
    description:
      'Withdrawn enrolments put back to active. The row is never deleted, so re-enrolling a ' +
      'child who was taken off keeps the fact that they were on it before.',
  })
  reinstated!: number;
}

// ---------------------------------------------------------------- the progress

export class ProgressPacket {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  contentItemId!: string;

  @ApiPropertyOptional({
    example: 184000,
    default: 0,
    description:
      'The furthest point reached, in milliseconds. A high-water mark: a packet from ' +
      'earlier in the film than one already recorded cannot rewind a child, and a position ' +
      'past the end of the media is clamped to it rather than refused.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  furthestPositionMs?: number;

  @ApiPropertyOptional({
    example: 201000,
    default: 0,
    description:
      'Time actually spent, which is a different number and the one the dashboard reports. ' +
      'It may exceed the media’s length: a child who watches the hard part three times has ' +
      'spent that time. Accumulates - a device re-sending a smaller total is a device that ' +
      'lost its local tally, not a child who un-watched a lesson.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  watchedMs?: number;

  @ApiPropertyOptional({
    description:
      'Whether the lesson is finished. Once true it stays true: a stale packet from before ' +
      'the end cannot un-complete it.',
  })
  @IsOptional()
  @IsBoolean()
  completed?: boolean;

  @ApiProperty({
    example: '2026-10-17T19:40:00.000Z',
    description:
      'When the device says this happened. Recorded and never trusted - it is a phone’s ' +
      'clock, nothing is ordered by it, and a child or a teacher disputing a record needs ' +
      'to see what their own device claimed.',
  })
  @IsISO8601()
  clientTs!: string;

  @ApiProperty({
    example: 'lesson-4b2-asha-2026-10-17T19:40',
    description:
      'What the device calls this packet. Stable across retries. It is not what prevents ' +
      'the duplicate - one child, one lesson is one row whatever key arrives - it is what ' +
      'tells "the same packet again" from "the child watched more" when somebody is ' +
      'reading the trail during a dispute.',
  })
  @IsString()
  @MaxLength(200)
  idempotencyKey!: string;
}

export class SyncProgress {
  @ApiProperty({
    type: [ProgressPacket],
    description:
      'A queue drained in one request. One packet per child per lesson; the same pair twice ' +
      'in one batch is refused, because which of the two is meant is the client’s question ' +
      'and not ours.',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ProgressPacket)
  packets!: ProgressPacket[];
}

export class ProgressRecord {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ format: 'uuid' })
  contentItemId!: string;

  @ApiProperty({ example: 184000, description: 'After clamping, which is what was stored.' })
  furthestPositionMs!: number;

  @ApiProperty({ example: 201000 })
  watchedMs!: number;

  @ApiProperty()
  firstOpenedAt!: string;

  @ApiPropertyOptional({ nullable: true })
  completedAt?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 80 })
  scorePercent?: number | null;

  @ApiProperty({ example: 1 })
  attempts!: number;
}

export class ProgressSyncResult {
  @ApiProperty({
    type: [ProgressRecord],
    description:
      'The row as it now stands, one per accepted packet, in the order sent. The stored ' +
      'position is returned rather than echoed back, because the database clamps: a player ' +
      'that reported a position past the end of the film needs to be told where it really ' +
      'is instead of drawing 110% watched.',
  })
  records!: ProgressRecord[];

  @ApiProperty({
    example: 0,
    description:
      'Packets for children outside this caller’s reach. Dropped rather than refusing the ' +
      'batch: a device draining a queue cannot fix a reach problem by retrying, and ' +
      'rejecting the lot would lose the packets that were fine. The attempt is recorded.',
  })
  skipped!: number;
}

export class MarkCheckpoint {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiProperty({ format: 'uuid', description: 'The checkpoint. Must be a content item of that kind.' })
  @IsUUID()
  contentItemId!: string;

  @ApiProperty({
    example: 80,
    minimum: 0,
    maximum: 100,
    description:
      'A percentage rather than a mark out of the paper’s total, because the total differs ' +
      'per checkpoint and the only cross-checkpoint question anybody asks is how the child ' +
      'did. The best attempt stands: a lower score than the one on file is kept as an ' +
      'attempt and does not replace it.',
  })
  @IsInt()
  @Min(0)
  @Max(100)
  scorePercent!: number;

  @ApiProperty({ example: '2026-10-17T19:55:00.000Z' })
  @IsISO8601()
  clientTs!: string;

  @ApiProperty({ example: 'checkpoint-4b2-asha-attempt-1' })
  @IsString()
  @MaxLength(200)
  idempotencyKey!: string;
}

export class StudentCourseProgress {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ example: 'Asha Menon' })
  studentName!: string;

  @ApiProperty({ enum: ['active', 'completed', 'withdrawn'] })
  enrolmentStatus!: 'active' | 'completed' | 'withdrawn';

  @ApiProperty({ example: 3, description: 'Required items with a completed progress row.' })
  requiredComplete!: number;

  @ApiProperty({ example: 4 })
  requiredTotal!: number;

  @ApiProperty({
    example: 164000,
    description: 'Time spent across every item in this playlist.',
  })
  watchedMs!: number;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'When the whole course was finished, or null. Computed from the join 0034 points at ' +
      'rather than kept as a second copy: progress is keyed on the child and the lesson, ' +
      'not on the enrolment, so completion is every required item being done.',
  })
  completedAt?: string | null;
}

export class CourseProgressReport {
  @ApiProperty({ format: 'uuid' })
  courseId!: string;

  @ApiProperty({ example: 4 })
  requiredTotal!: number;

  @ApiProperty({
    type: [StudentCourseProgress],
    description: 'Only the children this caller reaches, which for a parent is their own.',
  })
  students!: StudentCourseProgress[];
}

/** One lesson of a playlist, and how far one child got through it. */
export class LessonProgress extends PlaylistEntry {
  @ApiProperty({
    example: true,
    description:
      'Whether the player should let this child open it now. A lesson that is not ' +
      '"locked until the previous is complete" is always open; one that is opens once the ' +
      'lesson before it in the playlist has a completed row for this child. The first ' +
      'lesson has nothing before it and is always open. Computed from the stored rows, so ' +
      'a phone shows the lock truthfully instead of guessing from its own tallies. It is ' +
      'a statement, not an enforcement: progress for a locked lesson is still recorded, ' +
      'because a packet queued offline describes something the child already did.',
  })
  open!: boolean;

  @ApiProperty({
    type: ProgressRecord,
    nullable: true,
    description:
      'The stored row for this child and this lesson, as POST /v1/learning/progress returns ' +
      'it, or null when nothing has been recorded. Keyed on the child and the lesson rather ' +
      'than the course, so a lesson watched in another course shows here too.',
  })
  progress!: ProgressRecord | null;
}

export class StudentLessonProgress {
  @ApiProperty({ format: 'uuid' })
  courseId!: string;

  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({
    type: [LessonProgress],
    description: 'Every lesson in the playlist, in position order, whether or not it was started.',
  })
  lessons!: LessonProgress[];
}

export class LearningStreakQuery {
  @ApiProperty({ format: 'uuid', description: 'The learner: a pupil’s own record, or a parent’s own child.' })
  @IsUUID()
  studentId!: string;

  @ApiPropertyOptional({
    default: 7,
    minimum: 1,
    maximum: 90,
    description: 'How many days, ending today, `days` answers for. The streak card draws seven.',
  })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

export class LearningStreakDay {
  @ApiProperty({ example: '2026-10-23' })
  date!: string;

  @ApiProperty({ description: 'Something the learner did moved forward on this day.' })
  learned!: boolean;

  @ApiProperty({
    description:
      'The campus never opens on this weekday (S3-API-46). Draw it as a rest day, not as a miss.',
  })
  off!: boolean;
}

export class LearningStreak {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({
    example: '2026-10-23',
    description: 'Today at the school - the day every other field is counted from.',
  })
  today!: string;

  @ApiProperty({
    example: 'Asia/Kolkata',
    description: 'Whose days these are: the school’s, on the server’s clock - never the phone’s.',
  })
  timeZone!: string;

  @ApiProperty({
    example: 4,
    description:
      'Days in a row up to today - or up to yesterday while today has nothing yet, so a ' +
      'streak is not broken at breakfast. 0 when the last learning day was before yesterday.',
  })
  current!: number;

  @ApiProperty({ example: 9, description: 'The longest run of days in a row there has ever been.' })
  best!: number;

  @ApiProperty()
  learnedToday!: boolean;

  @ApiProperty({ type: String, nullable: true, example: '2026-10-23' })
  lastLearnedOn!: string | null;

  @ApiProperty({
    type: [Number],
    example: [7],
    description:
      'The ISO weekdays (Monday 1 to Sunday 7) the learner’s campus never opens. They do not ' +
      'break a streak: Saturday and Monday are in a row when Sunday is off.',
  })
  offDays!: number[];

  @ApiProperty({
    type: [LearningStreakDay],
    description: 'The last `days` days, oldest first, the last being today: the streak card’s dots.',
  })
  days!: LearningStreakDay[];
}

// ------------------------------------------------------------- text lessons

/** A text lesson's body, as its author sends it (S4-API-31). */
export class SetTextLesson {
  @ApiProperty({
    maxLength: 100000,
    description:
      'Markdown: headings, lists, tables, emphasis, links, code, and LaTeX formulas between $ signs. ' +
      'Pictures are this lesson\'s own uploads, written ![alt](image:<id>). HTML, remote pictures and ' +
      'links other than http, https and mailto are removed.',
  })
  @IsString()
  @MaxLength(100000)
  body!: string;
}

export class TextLessonImage {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'A short-lived link to the picture, as for a lesson\'s media.' })
  url!: string;
}

export class TextLesson {
  @ApiProperty({ format: 'uuid' })
  contentItemId!: string;

  @ApiProperty({ description: 'The sanitised Markdown. Empty for a lesson nobody has written yet.' })
  body!: string;

  @ApiProperty({ description: 'One more on every saved edit.' })
  version!: number;

  @ApiProperty()
  wordCount!: number;

  @ApiProperty({ type: [TextLessonImage], description: 'The pictures the body names, each with a link.' })
  images!: TextLessonImage[];

  @ApiProperty({ format: 'date-time', nullable: true })
  updatedAt!: string | null;
}

export class SavedTextLesson extends TextLesson {
  @ApiProperty({
    description: 'What sanitising took out of what was sent: HTML tags, pictures that are not this lesson\'s, unsafe links.',
  })
  removed!: { html: number; images: number; links: number };
}

export class TextImageUploaded extends TextLessonImage {
  @ApiProperty({ example: '![](image:01a1...)', description: 'What to put in the body to show it.' })
  markdown!: string;
}

// ------------------------------------------------------------ course quizzes

const QUESTION_KIND_VALUES = ['single', 'multiple', 'true_false', 'short'] as const;

/** One question as its author sends and reads it (S4-API-32). Checked whole by quiz.ts. */
export class CourseQuizQuestionInput {
  @ApiPropertyOptional({ description: 'Kept across edits so per-question results follow it. Lowercase letters and digits.' })
  id?: string;

  @ApiProperty({ enum: QUESTION_KIND_VALUES, description: 'One right answer, several, true or false, or a short typed answer.' })
  kind!: (typeof QUESTION_KIND_VALUES)[number];

  @ApiProperty({ maxLength: 2000 })
  prompt!: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 2000, description: 'Shown with the result, after an attempt.' })
  explanation?: string | null;

  @ApiPropertyOptional({ type: [String], description: 'single and multiple: 2 to 10 options.' })
  options?: string[];

  @ApiPropertyOptional({ type: [Number], description: 'single and multiple: the right options, by position from 0.' })
  correctOptions?: number[];

  @ApiPropertyOptional({ nullable: true, description: 'true_false: the answer.' })
  correctAnswer?: boolean | null;

  @ApiPropertyOptional({ type: [String], description: 'short: 1 to 20 accepted answers; case, spacing and a final full stop do not count.' })
  acceptedAnswers?: string[];

  @ApiPropertyOptional({ minimum: 1, maximum: 10, default: 1 })
  points?: number;
}

export class SetCourseQuiz {
  @ApiProperty({ minimum: 0, maximum: 100, example: 60, description: 'The score that passes, in per cent.' })
  @IsInt()
  @Min(0)
  @Max(100)
  passMarkPct!: number;

  @ApiPropertyOptional({ nullable: true, minimum: 1, maximum: 50, description: 'Attempts a learner has; none for as many as they like.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(50)
  maxAttempts?: number | null;

  @ApiPropertyOptional({ default: false, description: 'Questions and options in a new order for each learner.' })
  @IsOptional()
  @IsBoolean()
  shuffle?: boolean;

  @ApiProperty({ type: [CourseQuizQuestionInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  questions!: CourseQuizQuestionInput[];
}

/** The quiz as its author edits it: the key included. */
export class CourseQuizForAuthor {
  @ApiProperty({ format: 'uuid' }) contentItemId!: string;
  @ApiProperty({ description: '0 for a quiz nobody has written yet.' }) version!: number;
  @ApiProperty() passMarkPct!: number;
  @ApiPropertyOptional({ nullable: true }) maxAttempts!: number | null;
  @ApiProperty() shuffle!: boolean;
  @ApiProperty({ type: [CourseQuizQuestionInput] }) questions!: CourseQuizQuestionInput[];
}

export class CourseQuizOption {
  @ApiProperty({ example: 'a' }) id!: string;
  @ApiProperty() text!: string;
}

/** A question as a learner sees it: no key, no explanation. */
export class CourseQuizLearnerQuestion {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: QUESTION_KIND_VALUES }) kind!: (typeof QUESTION_KIND_VALUES)[number];
  @ApiProperty() prompt!: string;
  @ApiProperty({ type: [CourseQuizOption] }) options!: CourseQuizOption[];
  @ApiProperty() points!: number;
}

export class CourseQuizBest {
  @ApiProperty() scorePct!: number;
  @ApiProperty() passed!: boolean;
}

export class CourseQuizForLearner {
  @ApiProperty({ format: 'uuid' }) contentItemId!: string;
  @ApiProperty() version!: number;
  @ApiProperty() passMarkPct!: number;
  @ApiPropertyOptional({ nullable: true }) maxAttempts!: number | null;
  @ApiProperty() attemptsUsed!: number;
  @ApiPropertyOptional({ nullable: true, description: 'Null when there is no limit.' }) attemptsLeft!: number | null;
  @ApiPropertyOptional({ type: CourseQuizBest, nullable: true }) best!: CourseQuizBest | null;
  @ApiProperty({ type: [CourseQuizLearnerQuestion] }) questions!: CourseQuizLearnerQuestion[];
}

export class SubmitCourseQuizAttempt {
  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: { q1: 'a', q2: ['a', 'c'], q3: true, q4: 'photosynthesis' },
    description: 'By question id: an option id, a list of them, true or false, or the typed answer.',
  })
  @IsObject()
  answers!: Record<string, unknown>;

  @ApiProperty({ maxLength: 200, description: 'Stable across retries: a replay is the same attempt, counted once.' })
  @IsString()
  @MaxLength(200)
  @Matches(/\S/)
  idempotencyKey!: string;
}

export class CourseQuizRevealed {
  @ApiProperty() id!: string;
  @ApiProperty() right!: boolean;
  @ApiPropertyOptional({ nullable: true, description: 'What was handed in.' }) yourAnswer!: unknown;
  @ApiProperty({ type: [String] }) correctOptions!: string[];
  @ApiPropertyOptional({ nullable: true }) correctAnswer!: boolean | null;
  @ApiProperty({ type: [String] }) acceptedAnswers!: string[];
  @ApiPropertyOptional({ nullable: true }) explanation!: string | null;
}

export class CourseQuizResult {
  @ApiProperty({ format: 'uuid' }) attemptId!: string;
  @ApiProperty() scorePct!: number;
  @ApiProperty() earned!: number;
  @ApiProperty() total!: number;
  @ApiProperty() passed!: boolean;
  @ApiPropertyOptional({ nullable: true }) attemptsLeft!: number | null;
  @ApiProperty({ type: [CourseQuizRevealed], description: 'Each question: right or not, the key and the explanation.' })
  questions!: CourseQuizRevealed[];
}

export class CourseQuizQuestionStat {
  @ApiProperty() id!: string;
  @ApiProperty() prompt!: string;
  @ApiProperty({ description: 'Attempts that included it.' }) attempts!: number;
  @ApiProperty({ description: 'Of those, answered right.' }) right!: number;
}

export class CourseQuizStats {
  @ApiProperty({ description: 'Every attempt: the school\'s own learners and the network\'s.' }) attempts!: number;
  @ApiProperty() passed!: number;
  @ApiProperty({ type: [CourseQuizQuestionStat] }) questions!: CourseQuizQuestionStat[];
}

// -------------------------------------------------------- course assignments

export const SUBMISSION_STATES = ['submitted', 'needs_work', 'passed'] as const;

export class SetCourseAssignment {
  @ApiProperty({
    maxLength: 20000,
    description: 'What to do, as Markdown - sanitised as a text lesson is. Pictures are this lesson\'s own uploads.',
  })
  @IsString()
  @MaxLength(20000)
  brief!: string;

  @ApiPropertyOptional({ default: true, description: 'A learner may hand in words.' })
  @IsOptional()
  @IsBoolean()
  acceptsText?: boolean;

  @ApiPropertyOptional({ default: true, description: 'A learner may hand in files: PDF, Word, PowerPoint or pictures, up to 5 of 20 MB.' })
  @IsOptional()
  @IsBoolean()
  acceptsFiles?: boolean;

  @ApiPropertyOptional({ nullable: true, minimum: 1, maximum: 365, description: 'A suggestion shown to the learner; never enforced.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(365)
  suggestedDays?: number | null;
}

export class CourseAssignmentImage {
  @ApiProperty() id!: string;
  @ApiProperty({ description: 'A short-lived link.' }) url!: string;
}

export class CourseAssignmentForAuthor {
  @ApiProperty({ format: 'uuid' }) contentItemId!: string;
  @ApiProperty({ description: '0 for an assignment nobody has written yet.' }) version!: number;
  @ApiProperty() brief!: string;
  @ApiProperty() acceptsText!: boolean;
  @ApiProperty() acceptsFiles!: boolean;
  @ApiPropertyOptional({ nullable: true }) suggestedDays!: number | null;
  @ApiProperty({ type: [CourseAssignmentImage] }) images!: CourseAssignmentImage[];
}

export class AssignmentHandedFile {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() contentType!: string;
  @ApiProperty() size!: number;
  @ApiProperty({ description: 'A short-lived link.' }) url!: string;
}

/** One round of a learner's work, as the learner reads it. */
export class AssignmentRound {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() round!: number;
  @ApiProperty({ enum: SUBMISSION_STATES }) state!: (typeof SUBMISSION_STATES)[number];
  @ApiPropertyOptional({ nullable: true }) body!: string | null;
  @ApiProperty({ type: [AssignmentHandedFile] }) files!: AssignmentHandedFile[];
  @ApiProperty({ format: 'date-time' }) submittedAt!: string;
  @ApiPropertyOptional({ nullable: true }) feedback!: string | null;
  @ApiPropertyOptional({ nullable: true }) scorePct!: number | null;
  @ApiPropertyOptional({ nullable: true, format: 'date-time' }) reviewedAt!: string | null;
}

export class CourseAssignmentForLearner {
  @ApiProperty({ format: 'uuid' }) contentItemId!: string;
  @ApiProperty() brief!: string;
  @ApiProperty({ type: [CourseAssignmentImage] }) images!: CourseAssignmentImage[];
  @ApiProperty() acceptsText!: boolean;
  @ApiProperty() acceptsFiles!: boolean;
  @ApiPropertyOptional({ nullable: true }) suggestedDays!: number | null;
  @ApiProperty({ enum: ['not_started', ...SUBMISSION_STATES], description: 'Where this learner is: the latest round\'s state.' })
  state!: 'not_started' | (typeof SUBMISSION_STATES)[number];
  @ApiProperty({ type: [AssignmentRound], description: 'Every round, latest first.' }) rounds!: AssignmentRound[];
}

/** A submission in a teacher's inbox. A network learner is their order's buyer reference, nothing more (C6). */
export class AssignmentInboxItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['school', 'network'] }) source!: 'school' | 'network';
  @ApiProperty({ format: 'uuid' }) assignmentId!: string;
  @ApiProperty() assignmentTitle!: string;
  @ApiProperty({ description: 'A school\'s own learner by name; a network buyer by the buyer reference.' }) learner!: string;
  @ApiProperty() round!: number;
  @ApiProperty({ enum: SUBMISSION_STATES }) state!: (typeof SUBMISSION_STATES)[number];
  @ApiProperty() fileCount!: number;
  @ApiProperty({ format: 'date-time' }) submittedAt!: string;
  @ApiPropertyOptional({ nullable: true, format: 'date-time' }) reviewedAt!: string | null;
}

export const INBOX_SORTS = ['waiting_first', 'newest', 'oldest', 'title'] as const;

export class AssignmentInboxQuery extends PageQuery {
  @ApiPropertyOptional({ enum: ['waiting', 'reviewed'], description: 'Waiting for review, or reviewed. Both when left out.' })
  @IsOptional()
  @IsIn(['waiting', 'reviewed'])
  state?: 'waiting' | 'reviewed';

  @ApiPropertyOptional({ type: String, example: 'submitted,needs_work', description: 'Several states, comma separated (S4-PUB-22).' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',').map((v) => v.trim()).filter(Boolean) : value,
  )
  @IsIn(SUBMISSION_STATES, { each: true })
  states?: (typeof SUBMISSION_STATES)[number][];

  @ApiPropertyOptional({ enum: ['school', 'network'], description: 'A school\'s own learners, or marketplace buyers.' })
  @IsOptional()
  @IsIn(['school', 'network'])
  source?: 'school' | 'network';

  @ApiPropertyOptional({ format: 'date', description: 'Handed in on or after, India time.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Handed in on or before, India time.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @ApiPropertyOptional({ enum: INBOX_SORTS, description: 'Defaults to waiting first, oldest waiting first.' })
  @IsOptional()
  @IsIn(INBOX_SORTS)
  sort?: (typeof INBOX_SORTS)[number];
}

export class InboxStateCounts {
  @ApiProperty() submitted!: number;
  @ApiProperty() needs_work!: number;
  @ApiProperty() passed!: number;
}

export class InboxSourceCounts {
  @ApiProperty() school!: number;
  @ApiProperty() network!: number;
}

export class InboxFacets {
  @ApiProperty({ type: InboxStateCounts }) state!: InboxStateCounts;
  @ApiProperty({ type: InboxSourceCounts }) source!: InboxSourceCounts;
}

export class AssignmentInboxPage {
  @ApiProperty({ type: [AssignmentInboxItem] }) items!: AssignmentInboxItem[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: InboxFacets, description: 'Each count with every filter but its own.' }) facets!: InboxFacets;
}

export class AssignmentSubmissionDetail extends AssignmentInboxItem {
  @ApiProperty() brief!: string;
  @ApiPropertyOptional({ nullable: true }) body!: string | null;
  @ApiProperty({ type: [AssignmentHandedFile] }) files!: AssignmentHandedFile[];
  @ApiPropertyOptional({ nullable: true }) feedback!: string | null;
  @ApiPropertyOptional({ nullable: true }) scorePct!: number | null;
  @ApiPropertyOptional({ nullable: true }) reviewedBy!: string | null;
}

export class ReviewAssignmentSubmission {
  @ApiProperty({ enum: ['passed', 'needs_work'] })
  @IsIn(['passed', 'needs_work'])
  decision!: 'passed' | 'needs_work';

  @ApiPropertyOptional({ maxLength: 5000, description: 'Required when it needs work: what to change.' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  feedback?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  scorePct?: number;
}
