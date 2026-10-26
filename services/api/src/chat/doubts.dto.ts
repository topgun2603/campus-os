import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

/*
 * Named ChatDoubt*, for the reason learning.dto.ts gives: @nestjs/swagger keys
 * schemas by class name and two classes with one name collapse silently.
 * Checked against contracts/openapi.json.
 */

export class ChatDoubtQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this section’s class channel.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Page backwards from this doubt, exclusive: the nextBefore of the previous page. Keyset ' +
      'on (received_at, id), the order the feed is indexed in, so a doubt asked mid-scroll ' +
      'cannot make a page skip or repeat one.',
  })
  @IsOptional()
  @IsUUID()
  before?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ChatDoubt {
  @ApiProperty({ format: 'uuid', description: 'The question: a chat message, by its id.' })
  messageId!: string;

  @ApiProperty({ format: 'uuid' }) channelId!: string;
  @ApiProperty({ example: '10-A' }) channelName!: string;
  @ApiProperty({ format: 'uuid' }) sectionId!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;

  @ApiProperty({ format: 'uuid' }) authorUserId!: string;
  @ApiProperty({ example: 'Asha Menon' }) authorLabel!: string;

  @ApiProperty({ example: 'Why is the discriminant b² − 4ac?' })
  body!: string;

  @ApiProperty({ type: [Object] })
  attachments!: Record<string, unknown>[];

  @ApiProperty({ description: 'The device’s claim about when it was written.' })
  clientTs!: string;

  @ApiProperty({ description: 'When the school received it. The order of this list.' })
  receivedAt!: string;

  @ApiProperty({
    description:
      'Held for quiet hours and not yet delivered. Only the channel’s moderator is shown one.',
  })
  held!: boolean;

  @ApiProperty({
    description:
      'Replies so far that do not answer it: a classmate’s, or a staff reply since taken back. ' +
      'A classmate’s answer is welcome and does not close a doubt; the promise is that a ' +
      'teacher looks.',
  })
  otherReplies!: number;
}

export class ChatDoubtPage {
  @ApiProperty({ type: [ChatDoubt], description: 'Newest question first.' })
  items!: ChatDoubt[];

  @ApiProperty({
    description: 'Every unanswered doubt this list would page through - the teacher’s badge.',
  })
  total!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    format: 'uuid',
    description: 'Pass as before for the next page; null on the last one.',
  })
  nextBefore!: string | null;
}
