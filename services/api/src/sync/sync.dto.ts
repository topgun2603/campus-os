import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ChatMessageRecord } from '../chat/chat.dto';
import type { SchoolModule } from '../platform/school-modules';

export const DEFAULT_SYNC_LIMIT = 200;
export const MAX_SYNC_LIMIT = 1000;

/**
 * Each feed and the module its route declares (held-modules test holds this to
 * the controller's decorators). What GET /v1/sync/feeds answers from.
 */
export const SYNC_FEEDS: readonly { readonly feed: string; readonly module: SchoolModule }[] = [
  { feed: 'students', module: 'student_records' },
  { feed: 'sections', module: 'student_records' },
  { feed: 'classes', module: 'student_records' },
  { feed: 'attendance-marks', module: 'attendance' },
  { feed: 'timetable-entries', module: 'student_records' },
  { feed: 'exam-results', module: 'exams_grading' },
  { feed: 'chat-channels', module: 'chat' },
  { feed: 'chat-messages', module: 'chat' },
  { feed: 'content-items', module: 'smart_lms' },
  { feed: 'events', module: 'events' },
  { feed: 'content-progress', module: 'learning_progress' },
];

export class SyncFeeds {
  @ApiProperty({
    type: [String],
    description:
      'The feeds this school holds a module for. A feed not listed would answer 403, so a phone drops ' +
      "that table's rows as it does on a 403 and does not ask. Listed is not a promise: this person's " +
      'own grants can still refuse one.',
  })
  feeds!: string[];
}

export class SyncQuery {
  @ApiPropertyOptional({
    description:
      'The `next` of the previous page, exactly as it was returned. Omitted on a first sync. ' +
      'Opaque: its contents are not a contract, and a cursor from one table is not one for ' +
      'another.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  since?: string;

  @ApiPropertyOptional({ example: 200, default: DEFAULT_SYNC_LIMIT, maximum: MAX_SYNC_LIMIT })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(MAX_SYNC_LIMIT)
  limit?: number;
}

const OP_DESCRIPTION =
  '`upsert`: store `row` under `id`, replacing what is there. `delete`: remove the row with ' +
  '`id` - it was deleted, or is no longer this person’s to hold.';

// ------------------------------------------------------------------- rows

export class StudentSyncRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) sectionId!: string | null;
  @ApiProperty({ example: 'ADM-2026-0142' }) admissionNo!: string;
  @ApiProperty({ example: 'Asha Menon' }) fullName!: string;
  @ApiProperty({ format: 'date', nullable: true, type: String }) dateOfBirth!: string | null;
  @ApiProperty({ nullable: true, type: String }) gender!: string | null;
  @ApiProperty({ enum: ['enrolled', 'suspended', 'withdrawn', 'alumni'] }) status!: string;
  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  photoUpdatedAt!: string | null;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Absent, not null, when this person’s role may not read it - as on the roster.',
  })
  medicalNotes?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Absent when withheld.' })
  counsellorNotes?: string | null;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class SectionSyncRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) classId!: string;
  @ApiProperty({ example: 'A' }) name!: string;
  @ApiProperty({ nullable: true, type: String }) room!: string | null;
  @ApiProperty({ nullable: true, type: Number }) capacity!: number | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) classTeacherId!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class ClassSyncRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ example: 'Grade 8' }) name!: string;
  @ApiProperty({ example: 8 }) ordinal!: number;
  @ApiProperty() active!: boolean;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class AttendanceMarkSyncRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ format: 'date' }) attendanceDate!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) periodId!: string | null;
  @ApiProperty({ enum: ['present', 'absent', 'late'] }) state!: string;
  @ApiProperty({ enum: ['teacher', 'rfid', 'bus'] }) source!: string;
  @ApiProperty({ nullable: true, type: String }) note!: string | null;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

// ---------------------------------------------------------------- changes

export class StudentSyncChange {
  @ApiProperty({ enum: ['upsert', 'delete'], description: OP_DESCRIPTION }) op!: 'upsert' | 'delete';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiPropertyOptional({ type: StudentSyncRow }) row?: StudentSyncRow;
}

export class SectionSyncChange {
  @ApiProperty({ enum: ['upsert'], description: OP_DESCRIPTION }) op!: 'upsert';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: SectionSyncRow }) row!: SectionSyncRow;
}

export class ClassSyncChange {
  @ApiProperty({ enum: ['upsert'], description: OP_DESCRIPTION }) op!: 'upsert';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: ClassSyncRow }) row!: ClassSyncRow;
}

export class AttendanceMarkSyncChange {
  @ApiProperty({
    enum: ['upsert', 'delete', 'evict'],
    description:
      OP_DESCRIPTION +
      ' `evict`: remove every mark held for `studentId` - the child has left this ' +
      'person’s reach, and their marks with them.',
  })
  op!: 'upsert' | 'delete' | 'evict';
  @ApiPropertyOptional({ format: 'uuid', description: 'Absent on `evict`.' }) id?: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiPropertyOptional({ type: AttendanceMarkSyncRow }) row?: AttendanceMarkSyncRow;
}

// ------------------------------------------------------------------ pages

export class SyncPageBase {
  @ApiProperty({
    description:
      'Start this table over. Set when there was no cursor, or when what this person may see ' +
      'has changed since the cursor was issued - a grant narrowed, a section reassigned, a ' +
      'child unlinked, a field mask tightened. The client marks every row it holds for the ' +
      'table as stale, applies this page and the ones after it, and when a page arrives with ' +
      '`hasMore: false` deletes every row still stale. That is how a row that left this ' +
      'person’s reach without changing is evicted.',
  })
  reset!: boolean;

  @ApiProperty({ description: 'The cursor to send as `since` next time, whatever this page held.' })
  next!: string;

  @ApiProperty({
    description:
      'More changes are ready now. Ask again straight away; when false, the client is current ' +
      'and should wait before asking again.',
  })
  hasMore!: boolean;
}

export class StudentSyncPage extends SyncPageBase {
  @ApiProperty({ type: [StudentSyncChange] }) changes!: StudentSyncChange[];
}

export class SectionSyncPage extends SyncPageBase {
  @ApiProperty({ type: [SectionSyncChange] }) changes!: SectionSyncChange[];
}

export class ClassSyncPage extends SyncPageBase {
  @ApiProperty({ type: [ClassSyncChange] }) changes!: ClassSyncChange[];
}

export class AttendanceMarkSyncPage extends SyncPageBase {
  @ApiProperty({ type: [AttendanceMarkSyncChange] }) changes!: AttendanceMarkSyncChange[];
}

// ------------------------------------------------- S3-MOB-13: classroom feeds

export class TimetableEntrySyncRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) sectionId!: string;
  @ApiProperty({ format: 'uuid' }) periodId!: string;
  @ApiProperty({ minimum: 1, maximum: 7, description: 'ISO: Monday is 1.' }) dayOfWeek!: number;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) subjectId!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) teacherStaffId!: string | null;
  @ApiProperty({ nullable: true, type: String }) room!: string | null;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class ExamResultSyncRow {
  @ApiProperty({ format: 'uuid', description: 'The mark.' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ format: 'uuid' }) examId!: string;
  @ApiProperty({ example: 'Term 1' }) examName!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ example: 'Mathematics' }) subjectName!: string;
  @ApiProperty({ nullable: true, type: Number }) marks!: number | null;
  @ApiProperty() absent!: boolean;
  @ApiProperty() totalMarks!: number;
  @ApiProperty({ nullable: true, type: Number }) percentage!: number | null;
  @ApiProperty({ nullable: true, type: String }) grade!: string | null;
  @ApiProperty({ nullable: true, type: Number }) gradePoint!: number | null;
  @ApiProperty({ nullable: true, type: Boolean }) passed!: boolean | null;
  @ApiProperty({ nullable: true, type: String }) remark!: string | null;
  @ApiProperty() signedOffBy!: string;
  @ApiProperty({ format: 'date-time' }) publishedAt!: string;
}

export class ChatChannelSyncRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'class_group' }) kind!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) sectionId!: string | null;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    enum: ['parents', 'pupils'],
    description: 'For a class group (kind section), whose it is; null otherwise (0306).',
  })
  audience?: string | null;
  @ApiProperty({ description: 'For a direct conversation, the other person’s name.' }) name!: string;
  @ApiProperty({ nullable: true, type: String }) topic!: string | null;
  @ApiProperty({ example: 'active' }) status!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) moderatorUserId!: string | null;
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'This person’s seat, or null when they moderate without one.',
  })
  memberRole!: string | null;
  @ApiProperty({ description: 'Their seat has ended: the record stays readable, closed.' })
  left!: boolean;
  @ApiProperty({ format: 'date-time', nullable: true, type: String }) archivedAt!: string | null;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class ContentItemSyncRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'Null: every campus.' })
  branchId!: string | null;
  @ApiProperty({ example: 'video' }) kind!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ nullable: true, type: String }) description!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) classId!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) subjectId!: string | null;
  @ApiProperty({ example: 'staff' }) origin!: string;
  @ApiProperty({ example: 'en' }) language!: string;
  @ApiProperty({ example: 'school' }) visibility!: string;
  @ApiProperty({ nullable: true, type: Number }) durationSeconds!: number | null;
  @ApiProperty({ enum: ['pending', 'approved', 'rejected'] }) reviewState!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class ContentProgressSyncRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ format: 'uuid' }) contentItemId!: string;
  @ApiProperty() furthestPositionMs!: number;
  @ApiProperty() watchedMs!: number;
  @ApiProperty({ format: 'date-time', nullable: true, type: String }) completedAt!: string | null;
  @ApiProperty({ nullable: true, type: Number }) scorePercent!: number | null;
  @ApiProperty() attempts!: number;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

const EVICT_DESCRIPTION =
  OP_DESCRIPTION +
  ' `evict`: remove every row held for `studentId` - the child has left this person’s ' +
  'reach, and their rows with them.';

export class TimetableEntrySyncChange {
  @ApiProperty({ enum: ['upsert', 'delete'], description: OP_DESCRIPTION }) op!: 'upsert' | 'delete';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiPropertyOptional({ type: TimetableEntrySyncRow }) row?: TimetableEntrySyncRow;
}

export class ExamResultSyncChange {
  @ApiProperty({ enum: ['upsert', 'delete', 'evict'], description: EVICT_DESCRIPTION })
  op!: 'upsert' | 'delete' | 'evict';
  @ApiPropertyOptional({ format: 'uuid', description: 'Absent on `evict`.' }) id?: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiPropertyOptional({ type: ExamResultSyncRow }) row?: ExamResultSyncRow;
}

export class ChatChannelSyncChange {
  @ApiProperty({ enum: ['upsert'], description: OP_DESCRIPTION }) op!: 'upsert';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: ChatChannelSyncRow }) row!: ChatChannelSyncRow;
}

export class ChatMessageSyncChange {
  @ApiProperty({
    enum: ['upsert'],
    description:
      OP_DESCRIPTION +
      ' A withdrawn message is its own tombstone: an upsert with `withdrawn: true` and no ' +
      'body or files, which replaces whatever the phone held.',
  })
  op!: 'upsert';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: ChatMessageRecord }) row!: ChatMessageRecord;
}

export class ContentItemSyncChange {
  @ApiProperty({ enum: ['upsert', 'delete'], description: OP_DESCRIPTION }) op!: 'upsert' | 'delete';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiPropertyOptional({ type: ContentItemSyncRow }) row?: ContentItemSyncRow;
}

export class ContentProgressSyncChange {
  @ApiProperty({ enum: ['upsert', 'delete', 'evict'], description: EVICT_DESCRIPTION })
  op!: 'upsert' | 'delete' | 'evict';
  @ApiPropertyOptional({ format: 'uuid', description: 'Absent on `evict`.' }) id?: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiPropertyOptional({ type: ContentProgressSyncRow }) row?: ContentProgressSyncRow;
}

export class TimetableEntrySyncPage extends SyncPageBase {
  @ApiProperty({ type: [TimetableEntrySyncChange] }) changes!: TimetableEntrySyncChange[];
}

export class ExamResultSyncPage extends SyncPageBase {
  @ApiProperty({ type: [ExamResultSyncChange] }) changes!: ExamResultSyncChange[];
}

export class ChatChannelSyncPage extends SyncPageBase {
  @ApiProperty({ type: [ChatChannelSyncChange] }) changes!: ChatChannelSyncChange[];
}

export class ChatMessageSyncPage extends SyncPageBase {
  @ApiProperty({ type: [ChatMessageSyncChange] }) changes!: ChatMessageSyncChange[];
}

export class ContentItemSyncPage extends SyncPageBase {
  @ApiProperty({ type: [ContentItemSyncChange] }) changes!: ContentItemSyncChange[];
}

export class ContentProgressSyncPage extends SyncPageBase {
  @ApiProperty({ type: [ContentProgressSyncChange] }) changes!: ContentProgressSyncChange[];
}

// ------------------------------------------------------------ events (S4-API-04)

export class SchoolEventSyncRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ nullable: true, type: String }) description!: string | null;
  @ApiProperty({ nullable: true, type: String }) location!: string | null;
  @ApiProperty({ example: '2026-12-12' }) startsOn!: string;
  @ApiProperty({ example: '2026-12-12' }) endsOn!: string;
  @ApiProperty({ nullable: true, type: String, example: '09:00', description: 'School time; null with endsAt for an all-day event.' })
  startsAt!: string | null;
  @ApiProperty({ nullable: true, type: String, example: '13:30' }) endsAt!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'Set: for one class. Both null: the whole campus.' })
  classId!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'Set: for one section.' })
  sectionId!: string | null;
  @ApiProperty({ format: 'date-time' }) publishedAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class SchoolEventSyncChange {
  @ApiProperty({
    enum: ['upsert', 'delete'],
    description: OP_DESCRIPTION + ' A cancelled event is a `delete`: the feed holds published events only.',
  })
  op!: 'upsert' | 'delete';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiPropertyOptional({ type: SchoolEventSyncRow }) row?: SchoolEventSyncRow;
}

export class SchoolEventSyncPage extends SyncPageBase {
  @ApiProperty({ type: [SchoolEventSyncChange] }) changes!: SchoolEventSyncChange[];
}
