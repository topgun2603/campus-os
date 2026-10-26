import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { ChatChannelDetail } from './chat.dto';
import { CONTACT_RELATIONS } from './contacts.dto';
import type { ContactRelation } from './contacts.dto';

/*
 * S3-API-29. Chat-prefixed, as everything in chat.dto.ts is, and in a file of
 * its own so the branches writing chat can change it without colliding.
 */

/**
 * Which contact, and which reason - exactly what one entry of
 * GET /v1/chat/contacts says. The seats are not sent: the server takes them
 * from the same row, so a client cannot ask for a seat the picker did not
 * offer.
 */
export class OpenChatDirect {
  @ApiProperty({
    format: 'uuid',
    description: 'The contact’s login: `userId` of an entry in GET /v1/chat/contacts.',
  })
  @IsUUID()
  contactUserId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    type: String,
    nullable: true,
    description:
      'The child the line is about: `studentId` of the reason being acted on. A one-to-one ' +
      'with a teacher is about one child, so a parent whose two children share a teacher has ' +
      'two lines with them. Omit (or null) for a colleague.',
  })
  @IsOptional()
  @IsUUID()
  studentId?: string | null;

  @ApiPropertyOptional({
    enum: CONTACT_RELATIONS,
    description:
      'The reason’s `relation`. Needed only when the same person is offered twice for the same ' +
      'child - somebody who both teaches and guards them - and the answer would otherwise be ' +
      'a guess about which seat to take. Refused with 400 naming the choices when it is needed.',
  })
  @IsOptional()
  @IsIn(CONTACT_RELATIONS)
  relation?: ContactRelation;
}

export class ChatDirectResult {
  @ApiProperty({
    description:
      'True when this request opened the line; false when it already existed and is returned ' +
      'as it is. Either way the caller lands in the same conversation - asking twice, from ' +
      'either end, never makes two.',
  })
  created!: boolean;

  @ApiProperty({ type: ChatChannelDetail })
  channel!: ChatChannelDetail;
}
