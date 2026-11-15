import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { ChatService } from './chat.service';
import {
  ChatChannelListQuery,
  ChatEditHistory,
  ChatPreferences,
  ChatReactionResult,
  ChatReactorList,
  ChatSearchQuery,
  ChatSearchResult,
  EditChatMessage,
  ReactToChatMessage,
  UpdateChatPreferences,
  ChatChanges,
  ChatChangesQuery,
  ChatChannelDetail,
  ChatChannelList,
  ChatDeliveredResult,
  ChatMessageReceipts,
  MarkChatDelivered,
  ChatFeed,
  ChatFeedQuery,
  ChatMessageRecord,
  ChatReadResult,
  ChatReportList,
  ChatReportResult,
  ChatRosterResult,
  ChatSendResult,
  ChatWithdrawnList,
  CreateChatChannel,
  MarkChatRead,
  NameChatModerator,
  PostChatMessage,
  ReportChatMessage,
  RequestChatChannel,
  UpdateChatRoster,
  WithdrawChatMessage,
} from './chat.dto';

/**
 * Chat and doubts.
 *
 * ## The module these routes name, and why it is the one it is
 *
 * `chat`, its own cell, owned by the School ERP (ADR-0035, S4-API-110).
 *
 * The handoff's permission matrix has ten modules and chat is not one of them;
 * the prototype files it inside Smart LMS ("Upload, moderate, classroom chat"),
 * and until 2026-11-15 these routes named `smart_lms`. But only the LMS product
 * opens `smart_lms`, so a school holding the School ERP without the LMS had no
 * chat at all - no teacher could message a parent. The owner decided that a
 * school with the ERP has chat, and that the LMS must not be given away to get
 * it. So chat is a cell of its own, in the ERP; 0305 wrote it, at the same level
 * and mask, on every role that held `smart_lms`, so nobody gained or lost chat.
 *
 * ## R to take part, W to moderate, A to read what one is not in
 *
 * The levels mean what they meant on `smart_lms`, and it is worth stating in
 * full because it looks wrong at a glance - a POST that requires R.
 *
 * Chat connects a teacher, a pupil, a parent and the school. In the presets a
 * parent and a pupil hold `chat` at R. Requiring W to post would mean no parent
 * and no child could ever reply to a teacher, and widening their cell to W
 * would hand them moderation - building rosters, taking other people's
 * messages down - because one cell governs both.
 *
 * So the module level answers "do these people have chat at all", and the
 * authority to put a message in a *particular* conversation is the seat on that
 * channel - which `chat_message_author_may_post` enforces on the table. A
 * stranger, an observer and a channel nobody has accepted are refused by the
 * database on every path, including paths written after this file.
 *
 * Everything that moderates requires W: creating a channel, accepting one,
 * changing its roster, archiving it, reading what has been withdrawn in it,
 * taking somebody else's message down. In the presets that is staff, and only
 * staff.
 *
 * Reading a conversation one is not in requires A - the principal and the HOD -
 * because that is what answering a safeguarding complaint is, and a class
 * teacher at W should not be able to read a counselling thread they have
 * nothing to do with.
 *
 * ## And in real time
 *
 * The socket (chat.gateway.ts, S3-API-25) pushes what these routes do, after
 * they commit; it never writes a message itself. What it adds here is the
 * delivered acknowledgement, the catch-up a handset runs on every reconnect,
 * and the per-person ticks on one's own message. The README beside this file
 * is the contract the mobile apps build against.
 */
@ApiTags('chat')
@Controller({ path: 'chat', version: '1' })
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  // ------------------------------------------------------------- the lists

  @Get('channels')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listChatChannels',
    summary: 'The conversations this person is in',
    description:
      'Current seats only, this person’s pinned conversations first and then newest message ' +
      'first; their archive is `?archived=true` and is left out otherwise. Each carries their ' +
      'own muted, pinned and archived. A conversation somebody has left stays ' +
      'readable by id - the record does not close - but is not in the list they open every ' +
      'morning. Unread is counted the way the feed is ordered, so the badge and the list ' +
      'underneath it agree.',
  })
  @ApiOkResponse({ type: ChatChannelList })
  channels(
    @Query() query: ChatChannelListQuery,
    @Req() request: Request,
  ): Promise<ChatChannelList> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.myChannels(tenantId, userId, query.archived ?? false);
  }

  @Get('channels/awaiting-moderator')
  @RequirePermission({ module: 'chat', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listChatChannelsAwaitingModerator',
    summary: 'Groups nobody from the school has taken on yet',
    description:
      'The "needs a teacher" queue. A requested group is visible to staff, carries no ' +
      'messages at all until somebody accepts it, and is the whole of this product’s ' +
      '"requesting a moderator" - the state is the channel’s own rather than a flag on a ' +
      'second table. Narrowed to the campuses this person works in.',
  })
  @ApiOkResponse({ type: ChatChannelList })
  awaiting(@Req() request: Request): Promise<ChatChannelList> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.awaitingModerator(tenantId, userId);
  }

  @Get('channels/:id')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getChatChannel',
    summary: 'One conversation and its roster',
    description:
      'Including seats that have ended, because who could read a message when it was sent ' +
      'is part of the record. A conversation this person has no seat in and no standing ' +
      'over is 404 rather than 403: distinguishing them would turn this into a way of ' +
      'asking whether two particular people have a conversation.',
  })
  @ApiOkResponse({ type: ChatChannelDetail })
  @ApiNotFoundResponse({ description: 'No such channel, or not this person’s to see.' })
  channel(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ChatChannelDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.channel(tenantId, userId, id);
  }

  // ---------------------------------------------------------- the channels

  @Post('channels')
  /*
   * branchFrom, so the guard checks the campus against the token's grants
   * before a channel can be stood up in one this person does not work in. The
   * composite foreign key refuses another school's campus outright; this
   * refuses another campus of the same school, which is a permission question
   * rather than a schema one.
   */
  @RequirePermission({
    module: 'chat',
    level: 'W',
    branchFrom: 'body',
    branchKey: 'branchId',
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createChatChannel',
    summary: 'A conversation, with its roster, in one transaction',
    description:
      'One transaction because a channel holding a child and nobody from the school is ' +
      'refused at commit: the adult and the child have to be written together, so a ' +
      'roster is part of creating a channel rather than three requests afterwards. ' +
      'Naming a moderator opens the channel and seats them in it; naming none leaves it ' +
      'waiting for a teacher, carrying no messages. A guardian seat is refused unless ' +
      'that person is one of the named child’s guardians.',
  })
  @ApiOkResponse({ type: ChatChannelDetail })
  @ApiBadRequestResponse({ description: 'A seat or a kind the rules do not allow.' })
  @ApiConflictResponse({
    description:
      'A second child in a one-to-one channel, a channel of children with no adult, or a ' +
      'section that already has its group.',
  })
  create(@Body() body: CreateChatChannel, @Req() request: Request): Promise<ChatChannelDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.create(tenantId, userId, body);
  }

  @Post('channels/requests')
  @RequirePermission({
    module: 'chat',
    level: 'R',
    branchFrom: 'body',
    branchKey: 'branchId',
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'requestChatChannel',
    summary: 'Ask the school for a group',
    description:
      'The pupils’ half of "requesting a moderator". Creates a named, visible, empty ' +
      'channel waiting for a teacher, with the requester recorded as its creator - empty ' +
      'deliberately, because a group of children with no member of staff in it is refused ' +
      'at commit and an empty channel is not. It carries no messages until somebody from ' +
      'the school accepts it, which is the point of the state rather than a limitation of it.',
  })
  @ApiOkResponse({ type: ChatChannelDetail })
  request(@Body() body: RequestChatChannel, @Req() request: Request): Promise<ChatChannelDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.request(tenantId, userId, body);
  }

  @Post('channels/:id/moderator')
  @RequirePermission({ module: 'chat', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'nameChatModerator',
    summary: 'A member of staff takes the conversation on',
    description:
      'Accepting a channel and being in it are one act: the moderator is seated in the ' +
      'same transaction, because a channel answerable to somebody who is not in it is the ' +
      'state "needs a teacher" exists to prevent. A channel waiting for a teacher opens ' +
      'here; an archived one stays archived. A pupil named as moderator is refused by the ' +
      'database, not by this handler.',
  })
  @ApiOkResponse({ type: ChatChannelDetail })
  @ApiForbiddenResponse({ description: 'Not this person’s conversation to administer.' })
  moderator(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: NameChatModerator,
    @Req() request: Request,
  ): Promise<ChatChannelDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.nameModerator(tenantId, userId, id, body);
  }

  @Patch('channels/:id/members')
  @RequirePermission({ module: 'chat', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updateChatRoster',
    summary: 'Seats added and seats ended, together',
    description:
      'One request rather than two endpoints, for the case the schema was built around: ' +
      'the group whose only teacher resigns. Removing them is refused while children are ' +
      'still in the channel, so the replacement has to be named in the same breath - which ' +
      'is what `add` and `remove` on one request means. A removal never deletes the row; ' +
      'leaving sets a date, because who could read a message when it was sent is part of ' +
      'the record. The refusal is recorded even though nothing was written.',
  })
  @ApiOkResponse({ type: ChatRosterResult })
  @ApiConflictResponse({
    description:
      'The change would leave parents or pupils in the channel with nobody from the ' +
      'school, or would unseat the member of staff accountable for it.',
  })
  roster(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateChatRoster,
    @Req() request: Request,
  ): Promise<ChatRosterResult> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.updateRoster(tenantId, userId, id, body);
  }

  @Post('channels/:id/archive')
  @RequirePermission({ module: 'chat', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'archiveChatChannel',
    summary: 'Finish a conversation without ending its record',
    description:
      'There is no delete. An archived channel keeps every message, stays readable, and ' +
      'still accepts a late sync from a phone that was offline when the term ended - ' +
      'because a message queued on the 30th was really sent on the 30th.',
  })
  @ApiOkResponse({ type: ChatChannelDetail })
  archive(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ChatChannelDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.archive(tenantId, userId, id);
  }

  // ------------------------------------------------ conveniences (S3-API-27)

  @Patch('channels/:id/preferences')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updateChatPreferences',
    summary: 'Mute, pin or archive a conversation in my own list',
    description:
      'This person’s own view of their list, and nobody else’s: muting silences their ' +
      'notifications, pinning keeps it at the top, archiving moves it out of the main list. ' +
      'Nothing anybody reads changes. A live seat only. Recorded.',
  })
  @ApiOkResponse({ type: ChatPreferences })
  @ApiNotFoundResponse({ description: 'Not a conversation in this person’s list.' })
  preferences(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateChatPreferences,
    @Req() request: Request,
  ): Promise<ChatPreferences> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.setPreferences(tenantId, userId, id, body);
  }

  @Get('channels/:id/pins')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listChatPins',
    summary: 'The messages pinned to the top of a conversation',
    description:
      'Newest pin first, as this reader’s seat reads them: a seat that has ended does not see ' +
      'what was pinned after it ended.',
  })
  @ApiOkResponse({ type: ChatFeed })
  @ApiNotFoundResponse({ description: 'No such channel, or not this person’s to read.' })
  pins(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<ChatFeed> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.pins(tenantId, userId, id);
  }

  @Put('messages/:id/pin')
  @RequirePermission({ module: 'chat', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'pinChatMessage',
    summary: 'Pin a message to the top of its conversation',
    description:
      'The moderator’s - the school saying "this matters". A withdrawn message, or one quiet ' +
      'hours still hold, is not pinned; withdrawing a pinned message unpins it. Recorded.',
  })
  @ApiOkResponse({ type: ChatMessageRecord })
  @ApiForbiddenResponse({ description: 'Not moderating this conversation.' })
  pin(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<ChatMessageRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.pin(tenantId, userId, id, true);
  }

  @Delete('messages/:id/pin')
  @RequirePermission({ module: 'chat', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'unpinChatMessage', summary: 'Unpin a message' })
  @ApiOkResponse({ type: ChatMessageRecord })
  @ApiForbiddenResponse({ description: 'Not moderating this conversation.' })
  unpin(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<ChatMessageRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.pin(tenantId, userId, id, false);
  }

  @Put('messages/:id/reaction')
  /*
   * R, like posting: the authority to react in a particular conversation is a
   * seat that may write in it, which the database checks.
   */
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'reactToChatMessage',
    summary: 'React to a message, or change my reaction',
    description:
      'One of six, one per person per message. Held to the rules a message is held to: a live ' +
      'seat that may write - not an observer - in an open conversation, on a message this seat ' +
      'reads that stands and has been delivered. Recorded.',
  })
  @ApiOkResponse({ type: ChatReactionResult })
  @ApiForbiddenResponse({ description: 'An observer, or a seat that has ended.' })
  @ApiNotFoundResponse({ description: 'No such message, or not one this person reads.' })
  react(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReactToChatMessage,
    @Req() request: Request,
  ): Promise<ChatReactionResult> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.react(tenantId, userId, id, body.emoji);
  }

  @Delete('messages/:id/reaction')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'removeChatReaction',
    summary: 'Take my reaction back',
    description: 'Never refused once the message is readable, and never a delete: the reaction is dated.',
  })
  @ApiOkResponse({ type: ChatReactionResult })
  unreact(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ChatReactionResult> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.react(tenantId, userId, id, null);
  }

  @Get('messages/:id/reactions')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listChatReactions',
    summary: 'Who reacted to a message, and how',
    description: 'Bounded by the seat as the message is: nothing reacted after this seat ended.',
  })
  @ApiOkResponse({ type: ChatReactorList })
  reactions(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ChatReactorList> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.reactors(tenantId, userId, id);
  }

  @Patch('messages/:id')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'editChatMessage',
    summary: 'Correct my own message, within fifteen minutes',
    description:
      'Never an overwrite: the original is kept for the record and every edit is a row of its ' +
      'own; the thread shows the latest. The author only, within fifteen minutes of the server ' +
      'receiving it, while it stands and while they could still post here. Recorded like a ' +
      'withdrawal, and a refused attempt on somebody else’s message is recorded too.',
  })
  @ApiOkResponse({ type: ChatMessageRecord })
  @ApiForbiddenResponse({ description: 'Not the author, or no longer able to write here.' })
  @ApiConflictResponse({ description: 'Past the window, withdrawn, or unchanged.' })
  edit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: EditChatMessage,
    @Req() request: Request,
  ): Promise<ChatMessageRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.edit(tenantId, userId, id, body.body);
  }

  @Get('messages/:id/edits')
  @RequirePermission({ module: 'chat', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listChatMessageEdits',
    summary: 'Every version of a message',
    description:
      'What was sent, then each edit. A safeguarding read at A within the reviewer’s ' +
      'campuses, as reports are; the withdrawn mask holds.',
  })
  @ApiOkResponse({ type: ChatEditHistory })
  edits(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<ChatEditHistory> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.editHistory(tenantId, userId, id);
  }

  @Get('search')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'searchChat',
    summary: 'Search my conversations',
    description:
      'Within what this person’s seats read and nowhere else: never past the end of a seat, ' +
      'never a withdrawn message, never one still held for quiet hours unless they sent it, ' +
      'and the text matched is the version they are shown. Newest first.',
  })
  @ApiOkResponse({ type: ChatSearchResult })
  search(@Query() query: ChatSearchQuery, @Req() request: Request): Promise<ChatSearchResult> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.search(tenantId, userId, query);
  }

  // ---------------------------------------------------------- the messages

  @Get('channels/:id/messages')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getChatFeed',
    summary: 'The thread, newest first',
    description:
      'Withdrawn messages are present as tombstones rather than missing - a thread with ' +
      'holes in it reads as a thread somebody edited - and their text is omitted unless ' +
      'this reader’s role holds the field grant for a withdrawn body. A message held for ' +
      'quiet hours is visible to its author and to whoever is accountable for the channel, ' +
      'and to nobody else: the sender needs to know it is queued, and the recipient’s ' +
      'evening is the point of the hold. A seat that has ended reads what was delivered ' +
      'up to the moment it ended and nothing after, and a seat given back does not read ' +
      'what was said in between; the moderator and a safeguarding review at A read it ' +
      'all. Paged by keyset on the order the feed is indexed in, so a message arriving ' +
      'mid-scroll cannot make a page skip or repeat one.',
  })
  @ApiOkResponse({ type: ChatFeed })
  @ApiNotFoundResponse({ description: 'No such channel, or not this person’s to read.' })
  feed(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ChatFeedQuery,
    @Req() request: Request,
  ): Promise<ChatFeed> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.feed(tenantId, userId, id, query);
  }

  @Post('channels/:id/messages')
  /*
   * R, and the long reason is at the head of this class. In short: the seat on
   * the channel is the authority to post, the database holds it, and requiring
   * W here would silence every parent and pupil in the product.
   */
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'postChatMessage',
    summary: 'A send, from a device that may have been offline for days',
    description:
      'Idempotent on the key the handset minted: the same send arriving four times ' +
      'because the phone never saw our reply is one row and one message, and the caller is ' +
      'told which it was so it can clear its queue honestly rather than on a 200. Outside ' +
      'the school’s waking hours a message to a channel a child or a parent can read is ' +
      'accepted and held until morning - a column, so the decision survives a restart - ' +
      'and the sender is told. Whether this person may post here at all is the database’s ' +
      'answer: a stranger, an observer and a channel nobody has accepted are refused on ' +
      'the table itself.',
  })
  @ApiOkResponse({ type: ChatSendResult })
  @ApiForbiddenResponse({
    description:
      'Not in this conversation, an observer in it - a guardian reads, and does not post - or ' +
      'a seat that has ended. An ended seat posts nothing written after the end, and a message ' +
      'written before it only when it arrives within 15 minutes of the end, by the server’s ' +
      'clock. Final: a client drops such a send from its queue rather than retrying it.',
  })
  @ApiConflictResponse({
    description:
      'The channel is still waiting for a teacher, or the idempotency key already belongs ' +
      'to a message in another conversation.',
  })
  send(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PostChatMessage,
    @Req() request: Request,
  ): Promise<ChatSendResult> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.send(tenantId, userId, id, body);
  }

  @Post('channels/:id/read')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'markChatRead',
    summary: 'How far this person has read',
    description:
      'Recorded like every other mutation, and the record earns its noise: "was the parent ' +
      'ever shown this message" is a question a school is asked, and a watermark with no ' +
      'history answers only where they are now.',
  })
  @ApiOkResponse({ type: ChatReadResult })
  @ApiNotFoundResponse({ description: 'Not in this conversation, or that message is not in it.' })
  read(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: MarkChatRead,
    @Req() request: Request,
  ): Promise<ChatReadResult> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.markRead(tenantId, userId, id, body.messageId);
  }

  @Post('channels/:id/delivered')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'markChatDelivered',
    summary: 'How far messages have reached this person’s handset',
    description:
      'The second grey tick on the sender’s screen. A watermark like read, and like read it ' +
      'only moves forward: an acknowledgement for a message already passed writes nothing and ' +
      'says so. Recorded when it moves. The socket’s `delivered` event does the same; this is ' +
      'for a handset acknowledging what a catch-up brought.',
  })
  @ApiOkResponse({ type: ChatDeliveredResult })
  @ApiNotFoundResponse({ description: 'Not in this conversation, or that message is not in it.' })
  delivered(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: MarkChatDelivered,
    @Req() request: Request,
  ): Promise<ChatDeliveredResult> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.markDelivered(tenantId, userId, id, body.messageId);
  }

  @Get('changes')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getChatChanges',
    summary: 'Everything that changed in my conversations since a cursor',
    description:
      'What a handset runs on every reconnect so nothing the socket said while it was away is ' +
      'lost: messages sent, withdrawn, edited, pinned, reacted to, or released from quiet ' +
      'hours since the cursor, each as it is now, across ' +
      'every conversation this person has a seat in, bounded by what each seat reads. Paged in ' +
      'the order the writes committed, held back behind any write still in flight, so a slow ' +
      'send can never land behind a cursor already handed out. Without a cursor, the answer is ' +
      'the cursor for now: take it before loading anything.',
  })
  @ApiOkResponse({ type: ChatChanges })
  @ApiBadRequestResponse({ description: 'since is not a cursor this endpoint issued.' })
  changes(@Query() query: ChatChangesQuery, @Req() request: Request): Promise<ChatChanges> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.changes(tenantId, userId, query);
  }

  @Get('messages/:id/receipts')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getChatMessageReceipts',
    summary: 'Who my message has reached and who has read it',
    description:
      'For the message’s author only - who has read a message is the sender’s business, and ' +
      'to anybody else it is somebody’s reading habits. The people it was for, each with ' +
      'delivered and read: whether, not when, because a watermark records how far somebody ' +
      'has got rather than when they passed this message. Observers are not counted: a ' +
      'guardian watching a thread is not who it was written to.',
  })
  @ApiOkResponse({ type: ChatMessageReceipts })
  @ApiNotFoundResponse({ description: 'No such message of yours.' })
  receipts(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ChatMessageReceipts> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.receipts(tenantId, userId, id);
  }

  @Get('channels/:id/withdrawn')
  @RequirePermission({ module: 'chat', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listWithdrawnChatMessages',
    summary: 'What has been taken back in this conversation',
    description:
      'The moderation review list, and the reason a withdrawal keeps its body: a school ' +
      'answering a complaint six months later cannot be told the message is gone. A role ' +
      'whose mask hides a withdrawn body still sees the tombstones, the reasons and who ' +
      'acted - most of what a review needs - and not the text.',
  })
  @ApiOkResponse({ type: ChatWithdrawnList })
  withdrawn(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ChatWithdrawnList> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.withdrawn(tenantId, userId, id);
  }

  @Post('messages/:id/withdraw')
  /*
   * R, because withdrawing one's own message is not moderation - a parent who
   * posted the wrong child's name should be able to take it back. Withdrawing
   * somebody else's requires moderating the channel, which requires W, and the
   * service checks both. Neither is a role name.
   */
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'withdrawChatMessage',
    summary: 'Take a message back, without taking it away',
    description:
      'The body is never touched. A reason, who did it and when are a tombstone beside an ' +
      'intact message, and the text stays readable to a role holding the field grant for ' +
      'it - because "the sender deleted it" is not an answer to a safeguarding complaint, ' +
      'and a hard delete would make the person being complained about the one who decides ' +
      'what the evidence is. One-way: there is no reinstating. An edit (fifteen minutes, the ' +
      'author, the original kept) is the only other change a message takes. Your own, or any ' +
      'message in a channel you moderate; ' +
      'a refused attempt is recorded.',
  })
  @ApiOkResponse({ type: ChatMessageRecord })
  @ApiForbiddenResponse({ description: 'Neither the author nor moderating this conversation.' })
  @ApiConflictResponse({ description: 'Already withdrawn. A withdrawal is one-way.' })
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: WithdrawChatMessage,
    @Req() request: Request,
  ): Promise<ChatMessageRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.withdraw(tenantId, userId, id, body.reason);
  }

  @Post('messages/:id/report')
  /*
   * R, like posting: reporting is what a child does when something is wrong,
   * and the authority to do it from a particular conversation is having been
   * in it - which the database checks.
   */
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'reportChatMessage',
    summary: 'Say that a message was wrong',
    description:
      'Filed by somebody who was in the conversation, on a message their seat read - a ' +
      'seat that has ended reports what came before it ended - kept as a row that is ' +
      'never edited or removed, and audited. One per person per message; a second ' +
      'answers with the first. The reports are read by a safeguarding reviewer at A - ' +
      'not by the channel’s moderator, who may be the person reported.',
  })
  @ApiOkResponse({ type: ChatReportResult })
  @ApiNotFoundResponse({ description: 'No such message, or not one this person can see.' })
  @ApiForbiddenResponse({ description: 'Never in the conversation the message is in.' })
  report(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReportChatMessage,
    @Req() request: Request,
  ): Promise<ChatReportResult> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.report(tenantId, userId, id, body.reason);
  }

  @Get('channels/:id/reports')
  @RequirePermission({ module: 'chat', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listChatReports',
    summary: 'The reports filed on messages in a conversation',
    description:
      'For a safeguarding review, and therefore at A within the reviewer’s campuses. A ' +
      'moderator at W does not see it: the adult a report is about is very often the one ' +
      'moderating the channel.',
  })
  @ApiOkResponse({ type: ChatReportList })
  reports(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ChatReportList> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.reports(tenantId, userId, id);
  }

  /** The two things every handler needs, refused in one place rather than twelve. */
  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
