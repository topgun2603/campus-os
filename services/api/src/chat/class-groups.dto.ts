import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { CHAT_GROUP_AUDIENCES, ChatChannelDetail } from './chat.dto';
import type { ChatGroupAudience } from './chat.dto';

/*
 * S4-API-111: a teacher's classes and their two class groups. Chat-prefixed,
 * as everything in chat.dto.ts is, and in a file of its own so the branches
 * writing chat can change it without colliding.
 */

/** One of a section's two groups, as its teacher's list shows it. */
export class ChatClassGroupState {
  @ApiPropertyOptional({
    format: 'uuid',
    type: String,
    nullable: true,
    description:
      'The group’s channel, or null while nobody has opened it. Open it with ' +
      'POST /v1/chat/sections/{sectionId}/groups.',
  })
  channelId!: string | null;

  @ApiProperty({
    description:
      'Messages after the caller’s watermark, counted as the channel list counts them. 0 when ' +
      'the group is not open or the caller has no seat in it.',
  })
  unreadCount!: number;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'When the last message the caller may read landed.',
  })
  lastMessageAt!: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'The first 140 characters of that message, as the caller is shown it (its latest edit). ' +
      'Null when there is none, when it carried only files, and when it was withdrawn - a ' +
      'withdrawn message’s text is never previewed, whoever is reading.',
  })
  lastMessagePreview!: string | null;
}

export class ChatClassGroups {
  @ApiProperty({
    type: ChatClassGroupState,
    description: '"<section> Parents": the section’s teachers and the guardians of its pupils.',
  })
  parents!: ChatClassGroupState;

  @ApiProperty({
    type: ChatClassGroupState,
    description: '"<section> Pupils": the section’s teachers and its pupils who have a login.',
  })
  pupils!: ChatClassGroupState;
}

export class ChatMyClass {
  @ApiProperty({ format: 'uuid' }) sectionId!: string;

  @ApiProperty({
    example: 'Grade 9-B',
    description: 'The class and section together, as the teacher’s timetable (GET /v1/me/timetable) labels it.',
  })
  sectionName!: string;

  @ApiProperty({ example: 'Grade 9' }) className!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;

  @ApiProperty({
    type: [String],
    example: ['Science'],
    description: 'What the timetable has the caller teaching this section, by name. Empty for a class teacher with no lesson in it.',
  })
  subjects!: string[];

  @ApiProperty({ description: 'The caller is this section’s class teacher, and so moderates its groups.' })
  isClassTeacher!: boolean;

  @ApiProperty({ example: 38, description: 'Pupils placed in the section, enrolled or suspended.' })
  pupilCount!: number;

  @ApiProperty({
    example: 61,
    description: 'Distinct guardian logins of those pupils - who the Parents group seats.',
  })
  guardianCount!: number;

  @ApiProperty({ type: ChatClassGroups })
  groups!: ChatClassGroups;
}

export class ChatMyClasses {
  @ApiProperty({
    type: [ChatMyClass],
    description:
      'Every section the caller teaches - its class teacher, or timetabled in it, while on ' +
      'the staff register (chat_section_teacher, 0306) - on a campus within their reach. ' +
      'Empty for anybody who teaches nothing, a parent and a pupil included.',
  })
  classes!: ChatMyClass[];
}

export class OpenChatClassGroup {
  @ApiProperty({
    enum: CHAT_GROUP_AUDIENCES,
    description: 'Which of the section’s two groups: its parents’, or its pupils’.',
  })
  @IsIn(CHAT_GROUP_AUDIENCES)
  audience!: ChatGroupAudience;
}

export class ChatClassGroupResult {
  @ApiProperty({
    description:
      'True when this request opened the group; false when it was already open and is ' +
      'returned. Asking twice never makes two.',
  })
  created!: boolean;

  @ApiProperty({ type: ChatChannelDetail })
  channel!: ChatChannelDetail;
}
