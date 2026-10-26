import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export const DEFAULT_SYNC_LIMIT = 200;
export const MAX_SYNC_LIMIT = 1000;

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
