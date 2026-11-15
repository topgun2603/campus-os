import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ChatAttachmentRecord } from './media.dto';

/*
 * Every class in this file is named Chat-something, and that is not decoration.
 *
 * The contract has one schema namespace: two DTOs with the same class name
 * collapse into one OpenAPI schema, and the generated client then returns the
 * wrong shape for whichever module lost. `Message` and `SendMessage` are
 * already taken - by SMS - and a chat module that reached for the obvious names
 * would have silently redefined them for every caller of the SMS endpoints.
 */

export const CHANNEL_KINDS = ['direct', 'section', 'group', 'announcement'] as const;
export const PARTY_KINDS = ['staff', 'student', 'guardian'] as const;
export const MEMBER_ROLES = ['member', 'moderator', 'observer'] as const;
export const CHANNEL_STATUSES = ['pending_moderator', 'open', 'archived'] as const;
/** Whose class group a section channel is (0306): its pupils', or their guardians'. */
export const CHAT_GROUP_AUDIENCES = ['parents', 'pupils'] as const;

export type ChannelKind = (typeof CHANNEL_KINDS)[number];
export type PartyKind = (typeof PARTY_KINDS)[number];
export type MemberRole = (typeof MEMBER_ROLES)[number];
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];
export type ChatGroupAudience = (typeof CHAT_GROUP_AUDIENCES)[number];

/** A seat on a channel, as a caller asks for it. */
export class ChatMemberInput {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId!: string;

  @ApiProperty({
    enum: PARTY_KINDS,
    description:
      'Who this is to the school: somebody it employs, a pupil, or a pupil’s guardian. ' +
      'The safeguarding rules are written in terms of this, so it is the most ' +
      'consequential field on the request. A guardian seat is checked against the ' +
      'child’s guardians and refused if it is not one of them. A staff seat and a pupil ' +
      'seat are declarations: there is no row anywhere in this schema joining a pupil to ' +
      'a login, so the database cannot be shown that a given account is a child.',
  })
  @IsIn(PARTY_KINDS)
  partyKind!: PartyKind;

  @ApiPropertyOptional({
    enum: MEMBER_ROLES,
    default: 'member',
    description:
      'observer is the seat a guardian takes in their child’s thread with a teacher: they ' +
      'read it and may not write in it, which a trigger on the message enforces rather ' +
      'than a handler. moderator is the staff seat accountable for the channel.',
  })
  @IsOptional()
  @IsIn(MEMBER_ROLES)
  memberRole?: MemberRole;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The child this seat is about - themselves for a pupil, their child for a guardian, ' +
      'and absent for staff. It is what makes "every channel that concerns this child" a ' +
      'query, which is the first thing asked when a complaint arrives.',
  })
  @IsOptional()
  @IsUUID()
  onBehalfOfStudentId?: string;
}

export class CreateChatChannel {
  @ApiProperty({ enum: CHANNEL_KINDS })
  @IsIn(CHANNEL_KINDS)
  kind!: ChannelKind;

  @ApiProperty({
    format: 'uuid',
    description:
      'The campus. A conversation belongs to one, deliberately: a message visible across ' +
      'branches would cross the scope every grant in this system is written in terms of.',
  })
  @IsUUID()
  branchId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The class group this is, for kind=section and for nothing else.',
  })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({
    enum: CHAT_GROUP_AUDIENCES,
    default: 'pupils',
    description:
      'For kind=section only: whose class group this is. A section has one parents group and ' +
      'one pupils group; a pupils group seats only that section’s pupils and a parents group ' +
      'only their guardians (beside staff), whoever writes the seat. Omitted, a section ' +
      'channel is the pupils group. Ignored for every other kind. ' +
      'POST /v1/chat/sections/{sectionId}/groups opens either with the roster kept by the register.',
  })
  @IsOptional()
  @IsIn(CHAT_GROUP_AUDIENCES)
  audience?: ChatGroupAudience;

  @ApiProperty({ example: 'Board practice · Class 10' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'Weekend revision for the Term 2 board pattern' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  topic?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The staff member accountable for this channel. Naming one opens the channel; ' +
      'omitting one leaves it waiting for a teacher, in which state it carries no ' +
      'messages at all.',
  })
  @IsOptional()
  @IsUUID()
  moderatorUserId?: string;

  @ApiPropertyOptional({
    type: [ChatMemberInput],
    description:
      'The roster, written in the same transaction as the channel. That is not an ' +
      'optimisation: a channel with a child in it and nobody from the school is refused ' +
      'at commit, so the adult and the child have to arrive together.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ChatMemberInput)
  members?: ChatMemberInput[];
}

export class RequestChatChannel {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'Board practice · Class 10' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'Students want a weekend board-practice group' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  topic?: string;
}

export class NameChatModerator {
  @ApiProperty({
    format: 'uuid',
    description:
      'The staff member taking the channel on. They are given a moderator seat in the ' +
      'same transaction, so accepting a channel and being in it are one act.',
  })
  @IsUUID()
  userId!: string;
}

export class UpdateChatRoster {
  @ApiPropertyOptional({
    type: [ChatMemberInput],
    description: 'Seats to add, or to restore for somebody who had left.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ChatMemberInput)
  add?: ChatMemberInput[];

  @ApiPropertyOptional({
    type: [String],
    description:
      'Users whose seat ends. The row is not deleted - leaving sets a date, because who ' +
      'could read a message when it was sent is part of the record. Removing the last ' +
      'staff member from a channel that still has a child in it is refused; name the ' +
      'replacement in `add` on the same request and both happen in one transaction.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  // 'all', not '4'. Every id in this schema is a v7 - minted on a handset and
  // ordered by time - and a validator that only knows v4 would refuse every one
  // of them.
  @IsUUID('all', { each: true })
  remove?: string[];
}

export class PostChatMessage {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The id, when the handset minted one. Offline-first: a phone writes the message ' +
      'into its own queue before the server has ever seen it. Not trusted for ordering - ' +
      'the feed sorts by when we took delivery, because a device with a wrong clock mints ' +
      'an id that sorts into last Tuesday.',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiPropertyOptional({ example: 'Aarav has his geometry box, thank you.' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  body?: string;

  @ApiPropertyOptional({
    type: [Object],
    description:
      'Files uploaded to this conversation first (POST /v1/chat/channels/{id}/attachments), ' +
      'named as {"id": "<upload id>"} - at most 10, one of them a voice note. The database ' +
      'replaces each with the upload’s own facts and attaches it to this message, once. A ' +
      'message says something or carries something: an empty body with no attachment is ' +
      'refused, because to a reader it looks like the other person said nothing on purpose.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsObject({ each: true })
  attachments?: Record<string, unknown>[];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  replyToMessageId?: string;

  @ApiProperty({
    example: '2026-10-18T21:40:00.000Z',
    description:
      'When the device says it was written. Recorded and never trusted, exactly as on an ' +
      'attendance mark: it is a phone’s clock, nothing is ordered by it, and a parent ' +
      'disputing a thread needs to see what their own handset claimed.',
  })
  @IsISO8601()
  clientTs!: string;

  @ApiProperty({
    example: 'thread-9b-bhatia-0041',
    description:
      'What the handset calls this send. The natural key of a message: unique per sender, ' +
      'so the same send arriving four times because the phone never saw our reply is one ' +
      'row and one message. Stable across retries, or it is a request id and not an ' +
      'idempotency key.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  idempotencyKey!: string;
}

export class WithdrawChatMessage {
  @ApiProperty({
    example: 'Posted a parent’s phone number into a class group',
    description:
      'Why it was taken back. Required, and not a formality: a withdrawal with no reason ' +
      'is the row a safeguarding review cannot use, and the database refuses one.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(280)
  reason!: string;
}

export class MarkChatRead {
  @ApiProperty({
    format: 'uuid',
    description: 'The last message this person has read. The watermark unread counts off.',
  })
  @IsUUID()
  messageId!: string;
}

export class ChatFeedQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Page backwards from this message, exclusive. Keyset rather than an offset, on the ' +
      '(received_at, id) the feed is indexed by, so a message arriving mid-scroll cannot ' +
      'make a page skip or repeat one.',
  })
  @IsOptional()
  @IsUUID()
  before?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 200, default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

/**
 * The six reactions (S3-API-27), by name: a name survives every encoding
 * between the database and a budget phone, and the handset draws the emoji.
 */
export const REACTIONS = ['thumbs_up', 'heart', 'laugh', 'wow', 'sad', 'thanks'] as const;
export type Reaction = (typeof REACTIONS)[number];

export class ChatReactionCount {
  @ApiProperty({ enum: REACTIONS }) emoji!: Reaction;
  @ApiProperty({ example: 3 }) count!: number;
}

export const RECEIPT_STATES = ['sent', 'delivered', 'read'] as const;
export type ReceiptState = (typeof RECEIPT_STATES)[number];

/**
 * The ticks on a message its reader wrote.
 *
 * Counts over the people it was for: the live roster, less the author, less
 * observers (a guardian watching their child's thread with a teacher is not
 * who the teacher wrote to), less anybody whose seat does not read it.
 */
export class ChatReceiptSummary {
  @ApiProperty({ example: 3, description: 'How many people this message was for, now.' })
  recipients!: number;

  @ApiProperty({ example: 2, description: 'How many of them it has reached.' })
  delivered!: number;

  @ApiProperty({ example: 1, description: 'How many of them have read it.' })
  read!: number;

  @ApiProperty({
    enum: RECEIPT_STATES,
    description:
      'One tick, two grey, two blue: read when every recipient has read it, delivered when ' +
      'it has reached every one, sent otherwise - including when there is nobody to send it to.',
  })
  state!: ReceiptState;
}

/** One message, as a thread renders it. */
export class ChatMessageRecord {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  channelId!: string;

  @ApiProperty({ format: 'uuid' })
  authorUserId!: string;

  @ApiProperty({
    description:
      'What the author was called when they sent it. Kept beside the id, not instead of ' +
      'it: "message from 4f3a-…" is not something a safeguarding panel can work with.',
  })
  authorLabel!: string;

  @ApiPropertyOptional({
    description:
      'The text. Absent - the key is not there at all - on a withdrawn message, unless ' +
      'this reader’s role holds the field grant for a withdrawn body. The body is never ' +
      'removed from the record; what varies is who may read it. See withheldFields on the ' +
      'page.',
  })
  body?: string;

  @ApiProperty({
    type: () => [ChatAttachmentRecord],
    description:
      'The files, as the database wrote them from their uploads (0060) - fetch each from GET ' +
      '/v1/chat/attachments/{id}. Empty on a withdrawn message for a reader its body is masked ' +
      'from: a file goes where the words go.',
  })
  attachments!: Record<string, unknown>[];

  @ApiPropertyOptional({ format: 'uuid' })
  replyToMessageId?: string | null;

  @ApiProperty({ description: 'The device’s claim about when it was written.' })
  clientTs!: string;

  @ApiProperty({ description: 'When we took delivery. Ours, and the order of the feed.' })
  receivedAt!: string;

  @ApiPropertyOptional({
    description:
      'Not before this, when the message is held for quiet hours. Null once it is ' +
      'deliverable, which is a read-time question rather than a job: the hold is a column, ' +
      'so it survives a restart and needs nobody to release it.',
  })
  deliverAfter?: string | null;

  @ApiProperty({
    description:
      'Still held. Only the author and the people accountable for the channel see a held ' +
      'message, so the sender can be shown that it will go out in the morning.',
  })
  held!: boolean;

  @ApiProperty({ description: 'Taken back. The message stays in the thread as a tombstone.' })
  withdrawn!: boolean;

  @ApiPropertyOptional() withdrawnAt?: string | null;
  @ApiPropertyOptional() withdrawnReason?: string | null;
  @ApiPropertyOptional({ format: 'uuid' }) withdrawnByUserId?: string | null;

  @ApiPropertyOptional({
    description:
      'The text shown is an edit. Only the author edits, within fifteen minutes; the original ' +
      'is kept for the record and is not what the thread shows. To a seat that has ended, the ' +
      'version it read before it ended.',
  })
  edited?: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'When the version shown was written.' })
  editedAt?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Pinned to the top of the conversation by its moderator, or null.',
  })
  pinnedAt?: string | null;

  @ApiPropertyOptional({
    type: [ChatReactionCount],
    description: 'How many of each reaction, most first. None on a withdrawn message.',
  })
  reactions?: ChatReactionCount[];

  @ApiPropertyOptional({ enum: REACTIONS, nullable: true, description: 'This reader’s own.' })
  myReaction?: Reaction | null;

  @ApiPropertyOptional({
    type: ChatReceiptSummary,
    description:
      'The ticks, on a message this reader wrote, in the feed and the catch-up. Absent on ' +
      'anybody else’s: who has read what a classmate wrote is not a classmate’s business.',
  })
  receipt?: ChatReceiptSummary;
}

export class ChatFeed {
  @ApiProperty({ format: 'uuid' })
  channelId!: string;

  @ApiProperty({
    type: [ChatMessageRecord],
    description:
      'Newest first. Withdrawn messages are here as tombstones rather than missing: a ' +
      'thread with holes in it reads as a thread somebody edited.',
  })
  messages!: ChatMessageRecord[];

  @ApiProperty({
    type: [String],
    description:
      'What this reader’s role may not see on these messages - `withdrawnBody` when ' +
      'withdrawn bodies are masked for them. An absent key and an empty value are ' +
      'different facts, and a screen should be able to say which.',
  })
  withheldFields!: string[];

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Pass as `before` for the next page back, or null at the beginning of the thread.',
  })
  nextBefore?: string | null;
}

export class ChatSendResult {
  @ApiProperty({ type: ChatMessageRecord })
  message!: ChatMessageRecord;

  @ApiProperty({
    description:
      'True when this exact send had already landed. The phone retried because it never ' +
      'saw our reply; it is told so it can clear its queue honestly rather than on a 200.',
  })
  replayed!: boolean;

  @ApiProperty({
    description:
      'True when quiet hours hold it. Accepted, persisted, and not delivered until the ' +
      'morning - which a sender is shown rather than left to wonder about.',
  })
  held!: boolean;
}

export class ChatMemberSummary {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiPropertyOptional() label?: string | null;
  @ApiProperty({ enum: PARTY_KINDS }) partyKind!: PartyKind;
  @ApiProperty({ enum: MEMBER_ROLES }) memberRole!: MemberRole;
  @ApiPropertyOptional({ format: 'uuid' }) onBehalfOfStudentId?: string | null;
  @ApiProperty() joinedAt!: string;

  @ApiPropertyOptional({
    description: 'When their seat ended, or null while they are in it. The row is never deleted.',
  })
  leftAt?: string | null;
}

export class ChatChannelSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: CHANNEL_KINDS }) kind!: ChannelKind;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiPropertyOptional({
    format: 'uuid',
    type: String,
    nullable: true,
    description: 'The section, for a class group (kind=section); null for every other kind.',
  })
  sectionId?: string | null;

  @ApiPropertyOptional({
    enum: CHAT_GROUP_AUDIENCES,
    nullable: true,
    description:
      'For a class group, whose it is: "parents" (the section’s guardians and its teachers) ' +
      'or "pupils" (its pupils with a login and its teachers). Null for every other kind.',
  })
  audience?: ChatGroupAudience | null;

  @ApiProperty() name!: string;
  @ApiPropertyOptional() topic?: string | null;

  @ApiProperty({
    enum: CHANNEL_STATUSES,
    description:
      'pending_moderator is a channel somebody asked for and no teacher has accepted. It ' +
      'is visible, and it carries no messages.',
  })
  status!: ChannelStatus;

  @ApiPropertyOptional({ format: 'uuid' }) moderatorUserId?: string | null;

  @ApiPropertyOptional({
    enum: MEMBER_ROLES,
    description: 'This reader’s own seat, or null when they are watching over it rather than in it.',
  })
  myRole?: MemberRole | null;

  @ApiProperty({
    description:
      'Messages after this reader’s watermark, counted the way the feed is ordered rather ' +
      'than by id - a badge that disagrees with the list under it is worse than no badge.',
  })
  unreadCount!: number;

  @ApiPropertyOptional({ description: 'When the last deliverable message landed.' })
  lastMessageAt?: string | null;

  @ApiPropertyOptional({ description: 'Notifications silenced, by this reader, for now.' })
  muted?: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, description: '"infinity" for always.' })
  mutedUntil?: string | null;

  @ApiPropertyOptional({ description: 'Pinned to the top of this reader’s own list.' })
  pinned?: boolean;

  @ApiPropertyOptional({ description: 'In this reader’s archive rather than their main list.' })
  archived?: boolean;
}

export class ChatChannelList {
  @ApiProperty({ type: [ChatChannelSummary] })
  items!: ChatChannelSummary[];
}

export class ChatChannelDetail extends ChatChannelSummary {
  @ApiProperty({
    type: [ChatMemberSummary],
    description:
      'The roster, including seats that have ended. To a reader whose own seat has ended, ' +
      'the room as it stood when they left: nobody seated afterwards, and no leaving date ' +
      'later than theirs.',
  })
  members!: ChatMemberSummary[];
}

export class ChatRosterResult {
  @ApiProperty({ format: 'uuid' }) channelId!: string;
  @ApiProperty({ example: 2 }) added!: number;
  @ApiProperty({ example: 1 }) removed!: number;
  @ApiProperty({ type: [ChatMemberSummary] }) members!: ChatMemberSummary[];
}

export class ChatWithdrawnList {
  @ApiProperty({ format: 'uuid' }) channelId!: string;

  @ApiProperty({
    type: [ChatMessageRecord],
    description:
      'What has been taken back in this channel, newest first. The moderation review list, ' +
      'and the reason a withdrawal keeps its body: a school answering a complaint six ' +
      'months later cannot be told the message is gone.',
  })
  messages!: ChatMessageRecord[];

  @ApiProperty({ type: [String] })
  withheldFields!: string[];
}

// ------------------------------------------------------------------- reports

export class ReportChatMessage {
  @ApiProperty({
    example: 'He asked me to message him on WhatsApp instead',
    description:
      'What was wrong, in the reporter’s own words. Required: a report the school cannot ' +
      'read the reason for is a report nobody can act on.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class ChatReportRecord {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) messageId!: string;
  @ApiProperty({ format: 'uuid' }) channelId!: string;
  @ApiProperty({ format: 'uuid' }) messageAuthorUserId!: string;
  @ApiProperty({ format: 'uuid' }) reporterUserId!: string;
  @ApiProperty({ type: String, nullable: true }) reporterLabel!: string | null;
  @ApiProperty() reason!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class ChatReportResult {
  @ApiProperty({ type: ChatReportRecord })
  report!: ChatReportRecord;

  @ApiProperty({
    description:
      'True when this person had already reported this message. One report per person per ' +
      'message: a second tap is the same concern, and the answer is the first report.',
  })
  replayed!: boolean;
}

export class ChatReportList {
  @ApiProperty({ format: 'uuid' }) channelId!: string;

  @ApiProperty({
    type: [ChatReportRecord],
    description: 'Reports on messages in this conversation, newest first.',
  })
  items!: ChatReportRecord[];
}

export class ChatReadResult {
  @ApiProperty({ format: 'uuid' }) channelId!: string;
  @ApiProperty({ format: 'uuid' }) lastReadMessageId!: string;
  @ApiProperty({ example: 0 }) unreadCount!: number;
}

// --------------------------------------------------- conveniences (S3-API-27)

export class ReactToChatMessage {
  @ApiProperty({
    enum: REACTIONS,
    description:
      'One of six, by name - the handset draws the emoji. One per person per message: ' +
      'reacting again replaces it.',
  })
  @IsIn(REACTIONS)
  emoji!: Reaction;
}

export class ChatReactionResult {
  @ApiProperty({ format: 'uuid' }) messageId!: string;
  @ApiProperty({ type: [ChatReactionCount] }) reactions!: ChatReactionCount[];
  @ApiPropertyOptional({ enum: REACTIONS, nullable: true }) myReaction!: Reaction | null;
}

export class ChatReactor {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) label!: string | null;
  @ApiProperty({ enum: REACTIONS }) emoji!: Reaction;
  @ApiProperty({ format: 'date-time' }) reactedAt!: string;
}

export class ChatReactorList {
  @ApiProperty({ format: 'uuid' }) messageId!: string;
  @ApiProperty({ type: [ChatReactor] }) items!: ChatReactor[];
}

export class EditChatMessage {
  @ApiProperty({
    example: 'Board practice at 4.30, not 4.',
    description:
      'The new text. Within fifteen minutes of sending, by the author, while the message ' +
      'stands. The original is kept for the record and is not what the thread shows.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  body!: string;
}

export class ChatMessageVersion {
  @ApiPropertyOptional({ description: 'Absent when the message is withdrawn and the body is masked for this reader.' })
  body?: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
}

export class ChatEditHistory {
  @ApiProperty({ format: 'uuid' }) messageId!: string;
  @ApiProperty({ type: ChatMessageVersion, description: 'What was first sent.' })
  original!: ChatMessageVersion;
  @ApiProperty({ type: [ChatMessageVersion], description: 'Every edit, oldest first.' })
  edits!: ChatMessageVersion[];
  @ApiProperty({ type: [String] }) withheldFields!: string[];
}

export const MUTE_FOR = ['8h', '1w', 'always', 'off'] as const;
export type MuteFor = (typeof MUTE_FOR)[number];

export class UpdateChatPreferences {
  @ApiPropertyOptional({
    enum: MUTE_FOR,
    description: 'Silence notifications from this conversation for 8 hours, a week, always, or not at all.',
  })
  @IsOptional()
  @IsIn(MUTE_FOR)
  mute?: MuteFor;

  @ApiPropertyOptional({ description: 'Keep it at the top of my list.' })
  @IsOptional()
  @IsBoolean()
  pinned?: boolean;

  @ApiPropertyOptional({ description: 'Move it out of my main list, into my archive.' })
  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

export class ChatPreferences {
  @ApiProperty({ format: 'uuid' }) channelId!: string;
  @ApiPropertyOptional({ type: String, nullable: true, description: '"infinity" for always.' })
  mutedUntil!: string | null;
  @ApiProperty() muted!: boolean;
  @ApiProperty() pinned!: boolean;
  @ApiProperty() archived!: boolean;
}

export class ChatChannelListQuery {
  @ApiPropertyOptional({ description: 'true for my archive; otherwise my main list.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  archived?: boolean;
}

export class ChatSearchQuery {
  @ApiProperty({ minLength: 2, maxLength: 100 })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  q!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Within one conversation.' })
  @IsOptional()
  @IsUUID()
  channelId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Page back from this message, exclusive.' })
  @IsOptional()
  @IsUUID()
  before?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ChatSearchHit {
  @ApiProperty({ type: ChatMessageRecord }) message!: ChatMessageRecord;
  @ApiProperty() channelName!: string;
}

export class ChatSearchResult {
  @ApiProperty({ type: [ChatSearchHit] }) items!: ChatSearchHit[];
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) nextBefore!: string | null;
}

// --------------------------------------------------------- real time (S3-API-25)

export class MarkChatDelivered {
  @ApiProperty({
    format: 'uuid',
    description:
      'The newest message that has reached this handset. A watermark, like read: it only ' +
      'moves forward, so a late acknowledgement for an older message changes nothing.',
  })
  @IsUUID()
  messageId!: string;
}

export class ChatDeliveredResult {
  @ApiProperty({ format: 'uuid' }) channelId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Where the delivered watermark stands now - which is not behind the read one.',
  })
  lastDeliveredMessageId!: string;

  @ApiProperty({
    description:
      'False when the watermark was already at or past this message. Nothing was written, ' +
      'so nothing was recorded.',
  })
  moved!: boolean;
}

export class ChatChangesQuery {
  @ApiPropertyOptional({
    description:
      'The cursor from the last answer. Absent, the answer is the cursor for now and no ' +
      'messages: take it before loading anything, and every change after it is yours to ' +
      'catch up on.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  since?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 500, default: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export class ChatChanges {
  @ApiProperty({
    type: [ChatMessageRecord],
    description:
      'Messages sent, withdrawn, edited, pinned or unpinned, reacted to, or released from ' +
      'quiet hours since the cursor, in every ' +
      'conversation this person has a seat in - bounded by what each seat reads, exactly as ' +
      'the feed is. A message already held is sent again as it is now: the record replaces ' +
      'the one on the handset, by id.',
  })
  messages!: ChatMessageRecord[];

  @ApiProperty({ type: [String] })
  withheldFields!: string[];

  @ApiProperty({ description: 'Pass as `since` next time. Opaque.' })
  cursor!: string;

  @ApiProperty({ description: 'True when there is more to fetch now, with the new cursor.' })
  more!: boolean;
}

export class ChatReceiptMember {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) label!: string | null;
  @ApiProperty({ enum: PARTY_KINDS }) partyKind!: PartyKind;
  @ApiProperty() delivered!: boolean;
  @ApiProperty() read!: boolean;
}

export class ChatMessageReceipts {
  @ApiProperty({ format: 'uuid' }) messageId!: string;
  @ApiProperty({ format: 'uuid' }) channelId!: string;
  @ApiProperty({ type: ChatReceiptSummary }) summary!: ChatReceiptSummary;

  @ApiProperty({
    type: [ChatReceiptMember],
    description:
      'Each person the message was for, and whether it has reached them and been read. ' +
      'Whether, not when: a watermark records how far somebody has got, and a time beside it ' +
      'would be when they last moved, which is not when they reached this message.',
  })
  members!: ChatReceiptMember[];
}
