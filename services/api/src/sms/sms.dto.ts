import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/** DLT's own categories. Promotional needs consent and its own header. */
export const CATEGORIES = [
  'transactional',
  'service_implicit',
  'service_explicit',
  'promotional',
] as const;

export class SenderSetup {
  @ApiProperty({
    example: '110100001234567890',
    description:
      'The principal entity id from the DLT portal. Stored as given: it is an ' +
      'identifier issued by an operator and guessing its format is how a check breaks ' +
      'when they change it.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  dltEntityId!: string;

  @ApiProperty({
    example: 'GRNWDS',
    description: 'The registered header a parent sees. Six characters, as the operator issues.',
  })
  @Matches(/^[A-Z0-9]{6}$/, { message: 'A header is six uppercase letters or digits.' })
  header!: string;
}

export class Sender {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '110100001234567890' })
  dltEntityId!: string;

  @ApiProperty({ example: 'GRNWDS' })
  header!: string;

  @ApiProperty({
    example: false,
    description:
      'Whether the operator has finished approving the registration. A school can be ' +
      'set up here days before it may actually send.',
  })
  approved!: boolean;
}

export class UpsertTemplate {
  @ApiProperty({ example: 'fee_reminder', description: 'Ours, and what the code asks for.' })
  @Matches(/^[a-z][a-z0-9_]{1,47}$/, { message: 'A key is lower case with underscores.' })
  key!: string;

  @ApiProperty({ example: 'Fee reminder' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({
    example: 'Dear {#var#}, fees of Rs {#var#} are due on {#var#}. - Greenwood',
    description:
      'The approved text, with DLT’s own positional {#var#} placeholders. Sent exactly ' +
      'as it stands: nothing trims, rewords or normalises it on the way out, because ' +
      'the operator matches it against its own copy character for character.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  body!: string;

  @ApiProperty({
    type: [String],
    example: ['guardian', 'amount', 'dueDate'],
    description:
      'What each placeholder is, in order. There must be exactly as many as the body ' +
      'has placeholders - a mismatch renders with a hole in it or drops a value.',
  })
  @IsArray()
  @IsString({ each: true })
  variables!: string[];

  @ApiPropertyOptional({
    example: '1207161234567890123',
    description: 'The operator’s id, once approved. Absent means the template cannot be used yet.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  dltTemplateId?: string;

  @ApiPropertyOptional({ enum: CATEGORIES, default: 'service_implicit' })
  @IsOptional()
  @IsIn(CATEGORIES as readonly string[])
  category?: string;
}

export class Template {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'fee_reminder' })
  key!: string;

  @ApiProperty({ example: 'Fee reminder' })
  name!: string;

  @ApiProperty()
  body!: string;

  @ApiProperty({ type: [String] })
  variables!: string[];

  @ApiPropertyOptional({ nullable: true })
  dltTemplateId!: string | null;

  @ApiProperty({ enum: CATEGORIES })
  category!: string;

  @ApiProperty({
    example: true,
    description: 'Whether it has an operator id and can actually be sent.',
  })
  usable!: boolean;

  @ApiProperty({
    example: 1,
    description:
      'Roughly how many messages this will be billed as, with the placeholders at ' +
      'their names’ length. A rupee sign forces the 70-character alphabet and turns ' +
      'one message into three, which is worth knowing while the wording can still ' +
      'be changed.',
  })
  segments!: number;
}

export class SendMessage {
  @ApiProperty({ example: 'fee_reminder', description: 'The template key.' })
  @IsString()
  @MaxLength(48)
  template!: string;

  @ApiProperty({ example: '+919876543210', description: 'E.164. One form is stored.' })
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'A number must be in +91… form.' })
  to!: string;

  @ApiProperty({
    example: { guardian: 'Meera Sharma', amount: '25,000', dueDate: '12 April' },
    description: 'A value for every variable the template names. A missing one is a 422.',
  })
  @IsObject()
  values!: Record<string, string>;

  @ApiProperty({
    example: 'fee_reminder:2026-04-01:student-1',
    description:
      'Names this attempt. A retry with the same key sends nothing and returns the ' +
      'message already sent - an SMS sent twice costs money and annoys a parent, and ' +
      'the thing most likely to send one is a job that ran again after a timeout.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  idempotencyKey!: string;

  @ApiPropertyOptional({ example: 'student', description: 'What it is about.' })
  @IsOptional()
  @Matches(/^[a-z][a-z0-9_]{1,47}$/)
  aboutType?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  aboutId?: string;
}

export class Message {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '+919876543210' })
  to!: string;

  @ApiProperty({ description: 'The text as it went, snapshotted.' })
  body!: string;

  @ApiProperty({ enum: ['queued', 'sent', 'delivered', 'failed'] })
  status!: string;

  @ApiPropertyOptional({ nullable: true })
  provider!: string | null;

  @ApiPropertyOptional({ nullable: true })
  providerRef!: string | null;

  @ApiPropertyOptional({ nullable: true })
  failure!: string | null;

  @ApiPropertyOptional({ nullable: true })
  sentAt!: string | null;
}

export class MessageQuery {
  @ApiPropertyOptional({ enum: ['queued', 'sent', 'delivered', 'failed'] })
  @IsOptional()
  @IsIn(['queued', 'sent', 'delivered', 'failed'])
  status?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'What it was about.' })
  @IsOptional()
  @IsUUID()
  aboutId?: string;
}
