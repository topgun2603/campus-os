import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { SmsService } from './sms.service';
import {
  Message,
  MessageQuery,
  SendMessage,
  Sender,
  SenderSetup,
  Template,
  UpsertTemplate,
} from './sms.dto';

/**
 * SMS, which a school sends under its own name.
 *
 * Gated on `roles_audit` rather than on a module of its own. Setting a
 * sender id and approving templates is configuring how the school
 * speaks to parents - closer to who may do what than to any one
 * subject - and there is no `communications` module in the matrix to
 * put it under. Naming that here because it is a judgement rather than
 * an obvious mapping: if a school ever wants an office clerk to edit
 * wording without touching roles, this is the line that has to move.
 */
@ApiTags('sms')
@Controller({ path: 'sms', version: '1' })
export class SmsController {
  constructor(private readonly sms: SmsService) {}

  @Get('sender')
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getSmsSender',
    summary: 'The header this school sends under',
    description:
      'Null until somebody registers one. A school can be set up here days before the ' +
      'operator approves it, and `approved` is the difference between a message that ' +
      'is delivered and one that is dropped.',
  })
  @ApiOkResponse({ type: Sender })
  sender(): Promise<Sender | null> {
    return this.sms.sender_();
  }

  @Put('sender')
  /*
   * `W`, not `A`.
   *
   * It was `A`, and no role in the shipped matrix holds `A` on
   * `roles_audit` - the principal holds `W` - so this route was
   * reachable by nobody at all. `A` means approve in this system, and
   * registering a sender or a template with an operator is a write.
   */
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setSmsSender',
    summary: 'Register the entity and header',
    description:
      'Replaces rather than adds: one sender per school, so that "which header did ' +
      'this go out under" has an answer. A new header is a new registration, so ' +
      'approval does not carry over.',
  })
  @ApiOkResponse({ type: Sender })
  setSender(@Body() body: SenderSetup): Promise<Sender> {
    return this.sms.setSender(body);
  }

  @Get('templates')
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listSmsTemplates',
    summary: 'The approved wording, and what is still waiting',
    description:
      '`usable` says whether the operator has issued an id. `segments` is roughly what ' +
      'it will be billed as - a rupee sign forces the 70-character alphabet and turns ' +
      'one message into three, which is worth knowing while the wording can still change.',
  })
  @ApiOkResponse({ type: [Template] })
  templates(): Promise<Template[]> {
    return this.sms.templates();
  }

  @Put('templates')
  /*
   * `W`, not `A`.
   *
   * It was `A`, and no role in the shipped matrix holds `A` on
   * `roles_audit` - the principal holds `W` - so this route was
   * reachable by nobody at all. `A` means approve in this system, and
   * registering a sender or a template with an operator is a write.
   */
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'upsertSmsTemplate',
    summary: 'Record a template and its operator id',
    description:
      'The body is the approved text with DLT’s positional {#var#} placeholders, and ' +
      'there must be exactly as many variable names as placeholders.',
  })
  @ApiOkResponse({ type: Template })
  @ApiUnprocessableEntityResponse({ description: 'The placeholders and the names disagree.' })
  upsertTemplate(@Body() body: UpsertTemplate): Promise<Template> {
    return this.sms.upsertTemplate(body);
  }

  @Post('send')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'sendSms',
    summary: 'Send one message from an approved template',
    description:
      'Four things must be true or the operator drops it, and each gets its own ' +
      'answer: the school has a sender, the registration is approved, the template ' +
      'has an operator id, and the values fill it exactly. A repeated ' +
      'idempotencyKey sends nothing and returns the message already sent.',
  })
  @ApiCreatedResponse({ type: Message })
  @ApiNotFoundResponse({ description: 'No template by that key.' })
  @ApiUnprocessableEntityResponse({
    description: 'No sender, not approved yet, no operator id, or a missing value.',
  })
  send(@Body() body: SendMessage): Promise<Message> {
    return this.sms.send(body);
  }

  @Get('messages')
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listSmsMessages',
    summary: 'What was sent, newest first',
    description:
      'The body is the text as it went, snapshotted - a template edited since would ' +
      'otherwise answer the wrong question when somebody disputes what they were told.',
  })
  @ApiOkResponse({ type: [Message] })
  messages(@Query() query: MessageQuery): Promise<Message[]> {
    return this.sms.messages(query);
  }

  @Get('messages/:id')
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getSmsMessage', summary: 'One message' })
  @ApiOkResponse({ type: Message })
  message(@Param('id', ParseUUIDPipe) id: string): Promise<Message> {
    return this.sms.get(id);
  }
}
