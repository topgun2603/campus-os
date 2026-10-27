import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ATTACHMENT_KINDS, MAX_VOICE_MS } from './media';
import type { AttachmentKind } from './media';

/** The form fields beside the file on POST /v1/chat/channels/{id}/attachments. */
export class ChatAttachmentUpload {
  @ApiProperty({
    enum: ATTACHMENT_KINDS,
    description:
      'image: JPEG, PNG or WebP up to 10 MB, re-encoded with its metadata (EXIF location ' +
      'included) removed. document: PDF or Office, up to 20 MB. voice: m4a/AAC, MP3, Ogg or ' +
      'WebM audio up to 10 MB and five minutes. The bytes decide the type, not the label.',
  })
  @IsIn(ATTACHMENT_KINDS)
  kind!: AttachmentKind;

  @ApiPropertyOptional({
    description:
      'Ignored. A voice note\u2019s length is measured by the server from the file; this is ' +
      'accepted only so older apps keep working.',
    deprecated: true,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_VOICE_MS)
  durationMs?: number;
}

/**
 * One file, as a message carries it and as an upload answers.
 *
 * The message's `attachments` hold exactly these objects, written by the
 * database from the upload's row - not what the client sent.
 */
export class ChatAttachmentRecord {
  @ApiProperty({ format: 'uuid', description: 'Send it as {"id": …} in a message’s attachments.' })
  id!: string;

  @ApiProperty({ enum: ATTACHMENT_KINDS })
  kind!: AttachmentKind;

  @ApiProperty({ example: 'image/jpeg' })
  contentType!: string;

  @ApiProperty({ description: 'Size as stored - after a photograph was re-encoded.' })
  bytes!: number;

  @ApiProperty({ example: 'worksheet.pdf' })
  fileName!: string;

  @ApiPropertyOptional({ description: 'Voice notes only.' })
  durationMs?: number;

  @ApiPropertyOptional({ description: 'Images only, as stored.' })
  width?: number;

  @ApiPropertyOptional({
    enum: ['clean', 'unscannable'],
    description:
      'Documents only. clean: scanned and nothing found. unscannable: could not be scanned ' +
      '(encrypted, damaged or too large to unpack) and is flagged - treat it with care. A ' +
      'document with a macro, script or launch action is refused at upload and never appears.',
  })
  scanStatus?: 'clean' | 'unscannable';

  @ApiPropertyOptional({ description: 'Images only, as stored.' })
  height?: number;
}
