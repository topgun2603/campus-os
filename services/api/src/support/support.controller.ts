import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiExtraModels,
  getSchemaPath,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { AdoptionOverview, AdoptionService, SchoolAdoption } from './adoption.service';
import { ModuleUsageOverview } from './module-usage';
import { ResetSandbox, SandboxReset, SandboxService } from './sandbox.service';
import {
  AddSupportNote,
  AssignSupportTicket,
  CloseSupportTicket,
  ReopenSupportTicket,
  SavedReply,
  SaveReply,
  SetSupportPriority,
  PlatformSupportTicket,
  RaiseSupportTicket,
  RateSupportTicket,
  ReplyToSupportTicket,
  SupportQueue,
  SupportTicket,
  SupportTicketList,
} from './support.dto';
import { SupportService, type AttachmentFile } from './support.service';
import { MAX_ATTACHMENTS_PER_MESSAGE, type UploadedImage } from './support-attachments';
import { MAX_UPLOAD_BYTES } from '../storage/clean-upload';

/**
 * The images field of a multipart message. One more than the limit is let
 * through on purpose, so a sixth image is answered with a sentence (422) by
 * the service rather than with multer's bare 400.
 */
const imagesInterceptor = () =>
  FilesInterceptor('images', MAX_ATTACHMENTS_PER_MESSAGE + 1, {
    storage: memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES.photo, files: MAX_ATTACHMENTS_PER_MESSAGE + 1 },
  });

const IMAGES_FIELD = {
  type: 'array',
  maxItems: MAX_ATTACHMENTS_PER_MESSAGE,
  items: { type: 'string', format: 'binary' },
  description: 'Up to 5 images (JPEG, PNG or WebP, 10 MB each), typed by their bytes. Optional.',
} as const;

const multipartBody = (fields: Record<string, object>, required: string[]) => ({
  schema: { type: 'object', required, properties: { ...fields, images: IMAGES_FIELD } },
});

/** Streams an attachment: private, never cached by anything shared, never sniffed into another type. */
async function sendAttachment(response: Response, file: AttachmentFile): Promise<void> {
  response.setHeader('content-type', file.contentType);
  response.setHeader('content-length', String(file.object.size));
  response.setHeader('cache-control', 'private, no-store');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('content-security-policy', "sandbox; default-src 'none'; img-src 'self'");
  response.setHeader('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  try {
    await pipeline(file.object.body, response);
  } catch {
    // The client went away mid-file; nobody is left to answer.
  }
}

/**
 * The school's half of the support desk (S4-API-22): raise a ticket, follow
 * the thread, reply. Behind the school's own `support` cell, and the rows are
 * the school's own under row level security: another school's ticket id is a
 * 404, never a ticket.
 */
@ApiTags('support')
@ApiExtraModels(RaiseSupportTicket, ReplyToSupportTicket)
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'support/tickets', version: '1' })
export class SchoolSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  @RequirePermission({ module: 'support', level: 'R' })
  @ApiOperation({ operationId: 'listSupportTickets', summary: 'The school’s own support tickets, newest activity first' })
  @ApiOkResponse({ type: SupportTicketList })
  @ApiForbiddenResponse({ description: 'No support R.' })
  list(): Promise<SupportTicketList> {
    return this.support.mine();
  }

  @Get(':id')
  @RequirePermission({ module: 'support', level: 'R' })
  @ApiOperation({ operationId: 'getSupportTicket', summary: 'One of the school’s tickets with its thread' })
  @ApiOkResponse({ type: SupportTicket })
  @ApiForbiddenResponse({ description: 'No support R.' })
  @ApiNotFoundResponse({ description: 'No such ticket - including a ticket of another school.' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<SupportTicket> {
    return this.support.mineOne(id);
  }

  @Get(':id/attachments/:attachmentId')
  @RequirePermission({ module: 'support', level: 'R' })
  @ApiOperation({
    operationId: 'getSupportAttachment',
    summary: 'One image on a message of the school’s own ticket',
    description: 'Streamed inline, private and never cached; the same permission as reading the ticket.',
  })
  @ApiForbiddenResponse({ description: 'No support R.' })
  @ApiNotFoundResponse({ description: 'No such ticket or image - including another school’s.' })
  async attachment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Res() response: Response,
  ): Promise<void> {
    await sendAttachment(response, await this.support.attachmentOfSchool(id, attachmentId));
  }

  @Post()
  @RequirePermission({ module: 'support', level: 'W' })
  @UseInterceptors(imagesInterceptor())
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      oneOf: [
        { $ref: getSchemaPath(RaiseSupportTicket) },
        multipartBody(
          {
            subject: { type: 'string', maxLength: 200 },
            body: { type: 'string', maxLength: 5000 },
            category: { type: 'string' },
            priority: { type: 'string' },
          },
          ['subject', 'body'],
        ).schema,
      ],
    },
  })
  @ApiOperation({
    operationId: 'raiseSupportTicket',
    summary: 'Raise a ticket with the platform',
    description:
      'Audited in the school’s trail. JSON for a text-only ticket, or multipart with up to 5 images in the ' +
      '`images` field (415 not an image, 413 over 10 MB, 422 more than 5); one audit event per image.',
  })
  @ApiCreatedResponse({ type: SupportTicket })
  @ApiForbiddenResponse({ description: 'No support W.' })
  raise(@Body() body: RaiseSupportTicket, @UploadedFiles() images?: UploadedImage[]): Promise<SupportTicket> {
    return this.support.raise(body, images ?? []);
  }

  @Post(':id/replies')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission({ module: 'support', level: 'W' })
  @UseInterceptors(imagesInterceptor())
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      oneOf: [
        { $ref: getSchemaPath(ReplyToSupportTicket) },
        multipartBody({ body: { type: 'string', maxLength: 5000 } }, ['body']).schema,
      ],
    },
  })
  @ApiOperation({
    operationId: 'replyToSupportTicket',
    summary: 'Add to the thread',
    description: 'Audited. A closed ticket takes no reply. JSON, or multipart with up to 5 images in `images`.',
  })
  @ApiCreatedResponse({ type: SupportTicket })
  @ApiForbiddenResponse({ description: 'No support W.' })
  @ApiNotFoundResponse({ description: 'No such ticket.' })
  @ApiConflictResponse({ description: 'The ticket is closed (code ticket_closed).' })
  reply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReplyToSupportTicket,
    @UploadedFiles() images?: UploadedImage[],
  ): Promise<SupportTicket> {
    return this.support.replyAsSchool(id, body, images ?? []);
  }

  @Post(':id/rating')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'support', level: 'W' })
  @ApiOperation({ operationId: 'rateSupportTicket', summary: 'How the help was, 1 to 5, once the ticket is closed - once', description: 'Audited.' })
  @ApiOkResponse({ type: SupportTicket })
  @ApiConflictResponse({ description: 'Not closed yet, or already rated.' })
  rate(@Param('id', ParseUUIDPipe) id: string, @Body() body: RateSupportTicket): Promise<SupportTicket> {
    return this.support.rate(id, body);
  }
}

/**
 * The platform's half: the queue across schools, and triage. Behind
 * platform_support in the platform tenant (R reads, W assigns and replies, A
 * closes) - a permission row, never the operator role's name. A school,
 * whatever cells it authors for itself, is refused by the guard.
 */
@ApiTags('platform')
@ApiExtraModels(ReplyToSupportTicket)
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/support', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformSupportController {
  constructor(private readonly support: SupportService) {}

  @Get('tickets')
  @RequirePlatformPermission({ module: 'platform_support', level: 'R' })
  @ApiOperation({
    operationId: 'getSupportQueue',
    summary: 'Every school’s tickets: open work first, with the counts by status',
    description: 'Headers only; open a ticket to read its thread.',
  })
  @ApiOkResponse({ type: SupportQueue })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_support.' })
  queue(): Promise<SupportQueue> {
    return this.support.queue();
  }

  @Get('schools/:schoolId/tickets/:id')
  @RequirePlatformPermission({ module: 'platform_support', level: 'R' })
  @ApiOperation({ operationId: 'getSchoolSupportTicket', summary: 'One ticket with its thread' })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_support.' })
  @ApiNotFoundResponse({ description: 'No such school or ticket.' })
  get(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PlatformSupportTicket> {
    return this.support.ticketOf(schoolId, id);
  }

  @Get('schools/:schoolId/tickets/:id/attachments/:attachmentId')
  @RequirePlatformPermission({ module: 'platform_support', level: 'R' })
  @ApiOperation({
    operationId: 'getSchoolSupportAttachment',
    summary: 'One image on a message of a school’s ticket',
    description: 'Streamed inline, private and never cached; the same permission as reading the ticket.',
  })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_support.' })
  @ApiNotFoundResponse({ description: 'No such school, ticket or image.' })
  async attachment(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Res() response: Response,
  ): Promise<void> {
    await sendAttachment(response, await this.support.attachmentOfDesk(schoolId, id, attachmentId));
  }

  @Post('schools/:schoolId/tickets/:id/assign')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({
    operationId: 'assignSupportTicket',
    summary: 'Assign a ticket to an operator (yourself when none is named)',
    description: 'Audited in the school’s trail under the operator’s name. An open ticket becomes in progress.',
  })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding W on platform_support.' })
  @ApiNotFoundResponse({ description: 'No such school or ticket.' })
  @ApiConflictResponse({ description: 'The ticket is closed (code ticket_closed).' })
  @ApiUnprocessableEntityResponse({ description: 'The named person is not an active member of the support desk.' })
  assign(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AssignSupportTicket,
  ): Promise<PlatformSupportTicket> {
    return this.support.assign(schoolId, id, body);
  }

  @Post('schools/:schoolId/tickets/:id/replies')
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @UseInterceptors(imagesInterceptor())
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      oneOf: [
        { $ref: getSchemaPath(ReplyToSupportTicket) },
        multipartBody({ body: { type: 'string', maxLength: 5000 } }, ['body']).schema,
      ],
    },
  })
  @ApiOperation({
    operationId: 'replyToSchoolSupportTicket',
    summary: 'Answer a school',
    description:
      'Audited in the school’s trail. The ticket waits on the school. JSON, or multipart with up to 5 images in `images`.',
  })
  @ApiCreatedResponse({ type: PlatformSupportTicket })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding W on platform_support.' })
  @ApiNotFoundResponse({ description: 'No such school or ticket.' })
  @ApiConflictResponse({ description: 'The ticket is closed (code ticket_closed).' })
  reply(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReplyToSupportTicket,
    @UploadedFiles() images?: UploadedImage[],
  ): Promise<PlatformSupportTicket> {
    return this.support.replyAsOperator(schoolId, id, body, images ?? []);
  }

  // ------------------------------------------------- more desk actions (S4-PLT-35)

  @Post('schools/:schoolId/tickets/:id/notes')
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'addSupportNote', summary: 'An internal note on a ticket: operators read it, the school never does. Audited.' })
  @ApiCreatedResponse({ type: PlatformSupportTicket })
  note(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddSupportNote,
  ): Promise<PlatformSupportTicket> {
    return this.support.note(schoolId, id, body);
  }

  @Put('schools/:schoolId/tickets/:id/priority')
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'setSupportPriority', summary: 'Change a ticket’s priority. Audited.' })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiConflictResponse({ description: 'The ticket is closed.' })
  setPriority(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetSupportPriority,
  ): Promise<PlatformSupportTicket> {
    return this.support.setPriority(schoolId, id, body);
  }

  @Post('schools/:schoolId/tickets/:id/waiting')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'markSupportWaiting', summary: 'The ticket waits on the school, without a reply. Audited.' })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiConflictResponse({ description: 'The ticket is closed.' })
  waiting(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Param('id', ParseUUIDPipe) id: string): Promise<PlatformSupportTicket> {
    return this.support.waitOnSchool(schoolId, id);
  }

  @Post('schools/:schoolId/tickets/:id/reopen')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_support', level: 'A' })
  @ApiOperation({
    operationId: 'reopenSupportTicket',
    summary: 'Open a closed ticket again, saying why',
    description: 'The reason is kept as an internal note; a rating given to the unfinished help is cleared. Audited.',
  })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiConflictResponse({ description: 'The ticket is not closed.' })
  reopen(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReopenSupportTicket,
  ): Promise<PlatformSupportTicket> {
    return this.support.reopen(schoolId, id, body);
  }

  @Get('replies')
  @RequirePlatformPermission({ module: 'platform_support', level: 'R' })
  @ApiOperation({ operationId: 'listSavedReplies', summary: 'The desk’s saved replies' })
  @ApiOkResponse({ type: [SavedReply] })
  replies(): Promise<SavedReply[]> {
    return this.support.replies();
  }

  @Post('replies')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'createSavedReply', summary: 'Save a reply for the desk to reuse. Audited.' })
  @ApiOkResponse({ type: [SavedReply] })
  createReply(@Body() body: SaveReply): Promise<SavedReply[]> {
    return this.support.saveReply(null, body);
  }

  @Put('replies/:replyId')
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'updateSavedReply', summary: 'Change a saved reply. Audited.' })
  @ApiOkResponse({ type: [SavedReply] })
  updateReply(@Param('replyId', ParseUUIDPipe) replyId: string, @Body() body: SaveReply): Promise<SavedReply[]> {
    return this.support.saveReply(replyId, body);
  }

  @Delete('replies/:replyId')
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'deleteSavedReply', summary: 'Delete a saved reply. Audited.' })
  @ApiOkResponse({ type: [SavedReply] })
  deleteReply(@Param('replyId', ParseUUIDPipe) replyId: string): Promise<SavedReply[]> {
    return this.support.deleteReply(replyId);
  }

  @Post('schools/:schoolId/tickets/:id/close')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_support', level: 'A' })
  @ApiOperation({
    operationId: 'closeSupportTicket',
    summary: 'Close a ticket, with an optional last message',
    description: 'Audited. Closing a closed ticket is refused: it would overwrite who closed it, and when.',
  })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_support.' })
  @ApiNotFoundResponse({ description: 'No such school or ticket.' })
  @ApiConflictResponse({ description: 'Already closed (code ticket_closed).' })
  close(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CloseSupportTicket,
  ): Promise<PlatformSupportTicket> {
    return this.support.close(schoolId, id, body);
  }
}

/**
 * Adoption health and the sandbox reset, on the schools the platform runs.
 * Health is a read behind platform_tenants R (the roster it extends); the
 * reset is its own cell, platform_sandbox A.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformHealthController {
  constructor(
    private readonly adoption: AdoptionService,
    private readonly sandbox: SandboxService,
  ) {}

  @Get('adoption')
  @RequirePlatformPermission({ module: 'platform_tenants', level: 'R' })
  @ApiOperation({
    operationId: 'getAdoptionHealth',
    summary: 'Every school’s adoption health: one score, and the four components it is made of',
    description:
      'Counted from what each school already recorded in the last 30 days - sign-ins, attendance marked, ' +
      'fees collected online, homework set. A component with nothing to measure is left out, not zero.',
  })
  @ApiOkResponse({ type: AdoptionOverview })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  overview(): Promise<AdoptionOverview> {
    return this.adoption.overview();
  }

  @Get('adoption/modules')
  @RequirePlatformPermission({ module: 'platform_tenants', level: 'R' })
  @ApiOperation({
    operationId: 'getModuleUsage',
    summary: 'Per school and plug-in module: actions, people and active days over 30 days; unused and daily flagged',
    description:
      'Counted from each school’s own audit trail and sign-ins (S4-PLT-40). A module held with no action in 30 ' +
      'days is flagged unused; one active on 20 or more of the days, daily.',
  })
  @ApiOkResponse({ type: ModuleUsageOverview })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  moduleUsage(): Promise<ModuleUsageOverview> {
    return this.adoption.moduleUsage();
  }

  @Get('tenants/:id/adoption')
  @RequirePlatformPermission({ module: 'platform_tenants', level: 'R' })
  @ApiOperation({ operationId: 'getSchoolAdoptionHealth', summary: 'One school’s adoption health' })
  @ApiOkResponse({ type: SchoolAdoption })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  school(@Param('id', ParseUUIDPipe) id: string): Promise<SchoolAdoption> {
    return this.adoption.forSchool(id);
  }

  @Post('tenants/:id/sandbox-reset')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_sandbox', level: 'A' })
  @ApiOperation({
    operationId: 'resetSandboxSchool',
    summary: 'Put a sandbox school back to its seed data',
    description:
      'Refused (403, code not_a_sandbox) for any school not flagged as a sandbox - a flag fixed at creation. ' +
      'The body must carry the school’s slug (422, confirmation_mismatch). All or nothing, in one ' +
      'transaction, and audited in the school’s own trail, which a reset never empties.',
  })
  @ApiOkResponse({ type: SandboxReset })
  @ApiForbiddenResponse({ description: 'No platform_sandbox A, or the school is not a sandbox (code not_a_sandbox).' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  @ApiConflictResponse({ description: 'The sandbox holds records that cannot be deleted (code reset_blocked).' })
  @ApiUnprocessableEntityResponse({ description: 'The slug typed does not match.' })
  reset(@Param('id', ParseUUIDPipe) id: string, @Body() body: ResetSandbox): Promise<SandboxReset> {
    return this.sandbox.reset(id, body);
  }
}
