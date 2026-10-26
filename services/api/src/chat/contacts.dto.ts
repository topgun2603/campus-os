import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PARTY_KINDS } from './chat.dto';
import type { PartyKind } from './chat.dto';

/*
 * Chat-prefixed, as everything in chat.dto.ts is: the contract has one schema
 * namespace, and a bare `Contact` or `StaffMember` would collide with whatever
 * module reaches for the obvious name next.
 */

export const CONTACT_RELATIONS = ['pupil', 'guardian', 'colleague', 'class_teacher', 'teacher'] as const;
export type ContactRelation = (typeof CONTACT_RELATIONS)[number];

export const UNSEATED_REASONS = [
  'no_login',
  'no_adult',
  'archived',
  'seat_ended',
  'not_seated',
] as const;
export type UnseatedReason = (typeof UNSEATED_REASONS)[number];

export class ChatContactQuery {
  @ApiPropertyOptional({
    description: 'Narrows by the person’s name, or the name of the child the line would be about.',
    example: 'Bhatia',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

/** A seat, as POST /v1/chat/channels takes one in `members`. */
export class ChatContactSeat {
  @ApiProperty({ enum: PARTY_KINDS })
  partyKind!: PartyKind;

  @ApiPropertyOptional({
    format: 'uuid',
    type: String,
    nullable: true,
    description: 'The child the seat names - the pupil themselves, or a guardian’s child. Null for staff.',
  })
  onBehalfOfStudentId!: string | null;
}

/** One reason this person is offered: one child, or being a colleague. */
export class ChatContactReason {
  @ApiProperty({
    enum: CONTACT_RELATIONS,
    description:
      'What they are to the caller. pupil and guardian: offered to a member of staff who ' +
      'teaches the child. class_teacher and teacher: offered to a guardian or a pupil. ' +
      'colleague: staff to staff, on the same campus.',
  })
  relation!: ContactRelation;

  @ApiPropertyOptional({ format: 'uuid', type: String, nullable: true })
  studentId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Aarav Sharma' })
  studentLabel!: string | null;

  @ApiProperty({
    type: [String],
    description: 'For a teacher: what they are timetabled to teach this child’s section. Else empty.',
    example: ['Mathematics'],
  })
  subjects!: string[];

  @ApiProperty({ type: ChatContactSeat, description: 'The seat this person would take.' })
  theirSeat!: ChatContactSeat;

  @ApiProperty({ type: ChatContactSeat, description: 'The seat the caller would take.' })
  mySeat!: ChatContactSeat;
}

export class ChatContact {
  @ApiProperty({ format: 'uuid', description: 'Their login.' })
  userId!: string;

  @ApiProperty({ example: 'Ms. Bhatia' })
  label!: string;

  @ApiProperty({ enum: PARTY_KINDS, description: 'Who they are to the school.' })
  partyKind!: PartyKind;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'TGT Mathematics' })
  designation!: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    type: String,
    nullable: true,
    description: 'The campus they are on staff at. Null for a pupil or a guardian.',
  })
  branchId!: string | null;

  @ApiProperty({
    type: [ChatContactReason],
    description:
      'Every reason they are offered - a teacher of two of a parent’s children is one person ' +
      'with two reasons, because a one-to-one is about one child.',
  })
  reasons!: ChatContactReason[];
}

export class ChatContactList {
  @ApiProperty({ type: [ChatContact] })
  items!: ChatContact[];
}

// ------------------------------------------------------------ staff directory

export class ChatStaffDirectoryQuery {
  @ApiPropertyOptional({ description: 'Narrows by name or designation.', example: 'Rao' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Only this campus.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ChatStaffMember {
  @ApiProperty({ format: 'uuid', description: 'Their login - what a moderator is named by.' })
  userId!: string;

  @ApiProperty({ example: 'Ms. Rao' })
  label!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'HOD Science' })
  designation!: string | null;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ example: 'Main campus' })
  branchName!: string;
}

export class ChatStaffDirectory {
  @ApiProperty({ type: [ChatStaffMember] })
  items!: ChatStaffMember[];
}

// ------------------------------------------------ a course discussion, waiting

export class ChatUnseatedPerson {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ example: 'Aarav Sharma' })
  studentLabel!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    type: String,
    nullable: true,
    description: 'Their login. Null for a child with no login of their own.',
  })
  userId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  label!: string | null;

  @ApiProperty({ enum: ['student', 'guardian'], description: 'The seat they would take.' })
  partyKind!: 'student' | 'guardian';

  @ApiProperty({
    enum: UNSEATED_REASONS,
    description:
      'Why they are not seated. no_login: a child without a login of their own is not seated ' +
      '- their guardians observe for them. no_adult: the discussion has no member of staff on ' +
      'the register in it, so nobody is seated until one is (name a moderator). archived: the ' +
      'discussion is finished. seat_ended: their seat was ended by hand while they are still ' +
      'on the course. not_seated: none of those - the next change to the course seats them.',
  })
  reason!: UnseatedReason;
}

export class ChatUnseatedList {
  @ApiProperty({ format: 'uuid' }) channelId!: string;
  @ApiProperty({ format: 'uuid' }) courseId!: string;

  @ApiProperty({ type: [ChatUnseatedPerson] })
  items!: ChatUnseatedPerson[];
}
