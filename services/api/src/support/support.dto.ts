import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const SOMETHING = { message: 'must contain something other than spaces.' };

export const TICKET_CATEGORIES = ['billing', 'bug', 'how_to', 'data', 'other'] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_PRIORITIES = ['low', 'normal', 'urgent'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_STATUSES = ['open', 'in_progress', 'waiting_on_school', 'closed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export class RaiseSupportTicket {
  @ApiProperty({ maxLength: 200, example: 'Fee receipts show the wrong campus' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(/\S/, SOMETHING)
  subject!: string;

  @ApiProperty({ minLength: 1, maxLength: 5000, description: 'What happened, in the school’s words. The first message of the thread.' })
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  @Matches(/\S/, SOMETHING)
  body!: string;

  @ApiPropertyOptional({ enum: TICKET_CATEGORIES, default: 'other' })
  @IsOptional()
  @IsIn(TICKET_CATEGORIES)
  category?: TicketCategory;

  @ApiPropertyOptional({ enum: TICKET_PRIORITIES, default: 'normal' })
  @IsOptional()
  @IsIn(TICKET_PRIORITIES)
  priority?: TicketPriority;
}

/** How the school found the help, once the ticket is closed (S4-PLT-33). */
export class RateSupportTicket {
  @ApiProperty({ minimum: 1, maximum: 5 }) @IsInt() @Min(1) @Max(5) rating!: number;
  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class ReplyToSupportTicket {
  @ApiProperty({ minLength: 1, maxLength: 5000 })
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  @Matches(/\S/, SOMETHING)
  body!: string;
}

export class AssignSupportTicket {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'A platform user to assign it to. Leave out to take it yourself.',
  })
  @IsOptional()
  @IsUUID()
  assigneeId?: string;
}

/** The desk's actions beyond reply and close (S4-PLT-35). */
export class AddSupportNote {
  @ApiProperty({ minLength: 1, maxLength: 5000, description: 'Seen by operators only.' })
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  body!: string;
}

export class SetSupportPriority {
  @ApiProperty({ enum: ['low', 'normal', 'urgent'] }) @IsIn(['low', 'normal', 'urgent']) priority!: 'low' | 'normal' | 'urgent';
}

export class ReopenSupportTicket {
  @ApiProperty({ minLength: 8, maxLength: 1000, description: 'Why it is open again; kept as an internal note.' })
  @IsString()
  @MinLength(8)
  @MaxLength(1000)
  reason!: string;
}

export class SavedReply {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() body!: string;
  @ApiProperty() updatedBy!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class SaveReply {
  @ApiProperty({ maxLength: 80 }) @IsString() @MinLength(2) @MaxLength(80) title!: string;
  @ApiProperty({ maxLength: 5000 }) @IsString() @MinLength(2) @MaxLength(5000) body!: string;
}

export class CloseSupportTicket {
  @ApiPropertyOptional({ maxLength: 5000, description: 'Added to the thread as the last message when given.' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  note?: string;
}

export class SupportAttachment {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'receipt-screen.png' }) fileName!: string;
  @ApiProperty({ enum: ['image/jpeg', 'image/png', 'image/webp'] }) contentType!: string;
  @ApiProperty({ description: 'Bytes, as stored.' }) byteSize!: number;
  @ApiProperty({ type: Number, nullable: true }) width!: number | null;
  @ApiProperty({ type: Number, nullable: true }) height!: number | null;
}

export class SupportTicketMessage {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['school', 'operator'] })
  side!: 'school' | 'operator';

  @ApiProperty({ example: 'Lakshmi Raghavan' })
  author!: string;

  @ApiProperty()
  body!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ description: 'An operator-only note: never shown to the school (S4-PLT-35).' })
  internal!: boolean;

  @ApiProperty({ type: [SupportAttachment], description: 'Images on this message, up to five (S4-API-84).' })
  attachments!: SupportAttachment[];
}

/** A ticket as a list shows it: no thread. */
export class SupportTicketSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'What a person quotes on the phone; 1, 2, 3 ... within the school.' })
  number!: number;

  @ApiProperty()
  subject!: string;

  @ApiProperty({ enum: TICKET_CATEGORIES })
  category!: TicketCategory;

  @ApiProperty({ enum: TICKET_PRIORITIES })
  priority!: TicketPriority;

  @ApiProperty({ enum: TICKET_STATUSES })
  status!: TicketStatus;

  @ApiProperty()
  raisedBy!: string;

  @ApiProperty({ nullable: true, type: String })
  assignedTo!: string | null;

  @ApiProperty({ format: 'date-time' })
  lastActivityAt!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class SupportTicket extends SupportTicketSummary {
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  closedAt!: string | null;

  @ApiProperty({ type: Number, nullable: true, description: 'How the school rated the help, 1 to 5, once closed (S4-PLT-33).' })
  rating!: number | null;

  @ApiProperty({ type: String, nullable: true })
  ratingComment!: string | null;

  @ApiProperty({ type: String, nullable: true })
  closedBy!: string | null;

  @ApiProperty({ type: [SupportTicketMessage], description: 'Oldest first.' })
  messages!: SupportTicketMessage[];
}

export class SupportTicketList {
  @ApiProperty({ type: [SupportTicketSummary], description: 'Newest activity first.' })
  items!: SupportTicketSummary[];
}

/** One row of the platform's queue: a ticket and the school it came from. */
export class QueuedSupportTicket extends SupportTicketSummary {
  @ApiProperty({ format: 'uuid' })
  schoolId!: string;

  @ApiProperty()
  schoolName!: string;

  @ApiProperty()
  schoolSlug!: string;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  assignedToId!: string | null;
}

export class SupportQueueCounts {
  @ApiProperty() open!: number;
  @ApiProperty() inProgress!: number;
  @ApiProperty() waitingOnSchool!: number;
  @ApiProperty() closed!: number;
}

export class SupportQueue {
  @ApiProperty({ type: [QueuedSupportTicket], description: 'Most recently active first; closed tickets last.' })
  items!: QueuedSupportTicket[];

  @ApiProperty({ type: SupportQueueCounts })
  counts!: SupportQueueCounts;
}

/** A ticket opened by the platform: the same thread, with the school it belongs to. */
export class PlatformSupportTicket extends SupportTicket {
  @ApiProperty({ format: 'uuid' })
  schoolId!: string;

  @ApiProperty()
  schoolName!: string;
}
