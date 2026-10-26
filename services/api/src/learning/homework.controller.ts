import { pipeline } from 'node:stream/promises';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { MAX_UPLOAD_BYTES } from '../storage/clean-upload';
import { HomeworkService } from './homework.service';
import { HomeworkFilesService } from './homework-files.service';
import type { UploadedHomeworkFile } from './homework-files.service';
import {
  HandInHomework,
  HomeworkForStudent,
  HomeworkHandInResult,
  HomeworkListQuery,
  HomeworkMarkingEntry,
  HomeworkMarkResult,
  HomeworkRosterEntry,
  HomeworkSetResult,
  HomeworkSetSummary,
  HomeworkUploadResult,
  MarkHomework,
  SetHomework,
} from './homework.dto';

/**
 * Homework: set it, hand it in, mark it (S3-API-35). The client contract is
 * HOMEWORK.md beside this file.
 *
 * Three cells, and the grant's reach for whose:
 *
 *   smart_lms R             read homework, hand-ins and marks
 *   smart_lms W             set homework, mark it, send it back
 *   homework_submissions W  hand it in (the pupil preset; a school may add it
 *                           to its parent role to let guardians hand in)
 */
@ApiTags('homework')
@Controller({ path: 'homework', version: '1' })
export class HomeworkController {
  constructor(
    private readonly homework: HomeworkService,
    private readonly files: HomeworkFilesService,
  ) {}

  @Get()
  @RequirePermission({
    module: 'smart_lms',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listHomeworkForStudent',
    summary: 'Everything set for one pupil, with where they stand on each',
    description:
      'The pupil’s own section’s homework, and any they have handed in elsewhere, newest due ' +
      'first (at most 500). Each comes with the pupil’s standing: not_started, missing (due and ' +
      'nothing handed in), submitted, returned (sent back with a note) or marked, whether the ' +
      'current hand-in was late, its text and files, and the mark. For a pupil their own ' +
      'record, a guardian their own children, a teacher their sections.',
  })
  @ApiOkResponse({ type: [HomeworkForStudent] })
  @ApiForbiddenResponse({
    description:
      'No read access to the LMS, or a pupil outside this person’s reach - including one at ' +
      'another school and an id that names nobody.',
  })
  forStudent(@Query() query: HomeworkListQuery, @Req() request: Request): Promise<HomeworkForStudent[]> {
    const { tenantId } = this.caller(request);
    return this.homework.forStudent(tenantId, query.studentId);
  }

  @Get('mine')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listMyHomework',
    summary: 'What the signed-in teacher set, with how each section is getting on',
    description:
      'Newest due first, for sections still in this person’s reach. submittedCount - ' +
      'markedCount is what waits to be marked; missingCount counts only once the due time has ' +
      'passed; oldestUnmarkedAt is the longest-waiting hand-in.',
  })
  @ApiOkResponse({ type: [HomeworkSetSummary] })
  mine(@Req() request: Request): Promise<HomeworkSetSummary[]> {
    const { tenantId, userId } = this.caller(request);
    return this.homework.mine(tenantId, userId);
  }

  @Post()
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setHomework',
    summary: 'Set homework for one or more sections',
    description:
      'One piece per section, all on one campus, each section in this person’s reach - a class ' +
      'teacher their own, a campus grant its campus. Idempotent on idempotencyKey: a replay ' +
      'answers with the homework it made and replayed true. Attachments are the teacher’s own ' +
      'unused uploads, shared by every section. Audited, one event per section.',
  })
  @ApiCreatedResponse({ type: HomeworkSetResult })
  @ApiBadRequestResponse({
    description:
      'Due before it was set; sections on two campuses; a subject not taught at that campus; an ' +
      'attachment that is not an unused upload of this person’s.',
  })
  @ApiForbiddenResponse({
    description: 'No write access to the LMS, or a section out of reach or that names nothing.',
  })
  @ApiConflictResponse({ description: 'The idempotency key already set homework for other sections.' })
  set(@Body() body: SetHomework, @Req() request: Request): Promise<HomeworkSetResult> {
    const { tenantId, userId } = this.caller(request);
    return this.homework.set(tenantId, userId, body);
  }

  @Post('uploads')
  /*
   * smart_lms R at the door, because both people who upload hold it; the
   * service then requires one of the two writes that can attach a file. The
   * file is held in memory and never written to disk by multer: the file
   * store decides where bytes land.
   */
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: Math.max(...Object.values(MAX_UPLOAD_BYTES)), files: 1 },
    }),
  )
  @ApiBearerAuth('tenant-jwt')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({
    operationId: 'uploadHomeworkFile',
    summary: 'Upload one photo or PDF for a hand-in or for new homework',
    description:
      'Multipart, one part named file. A photo (JPEG, PNG or WebP, up to 10 MB) is re-encoded ' +
      'without its EXIF, location included, and at most 2560 px on its longest edge; a PDF (up ' +
      'to 20 MB) is stored as sent. The type is read from the bytes, never from the label. ' +
      'Returns uploadId, which a hand-in or new homework names; until then the file is this ' +
      'person’s alone. Needs W on homework_submissions or on smart_lms. Audited.',
  })
  @ApiCreatedResponse({ type: HomeworkUploadResult })
  @ApiBadRequestResponse({ description: 'No file was sent.' })
  @ApiForbiddenResponse({ description: 'Neither handing in nor setting homework is permitted.' })
  @ApiPayloadTooLargeResponse({ description: 'Over 10 MB for a photo or 20 MB for a PDF.' })
  @ApiUnsupportedMediaTypeResponse({ description: 'Not a JPEG, PNG, WebP or PDF.' })
  upload(
    @UploadedFile() file: UploadedHomeworkFile | undefined,
    @Req() request: Request,
  ): Promise<HomeworkUploadResult> {
    const { tenantId, userId } = this.caller(request);
    return this.files.upload(tenantId, userId, file);
  }

  @Get('files/:fileId')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  @ApiOperation({
    operationId: 'getHomeworkFile',
    summary: 'A homework file’s bytes',
    description:
      'Asked again on every request. A hand-in’s files are read by whoever reaches that pupil; ' +
      'a teacher’s attachment by whoever can see the homework; an unattached upload by its ' +
      'uploader only. Every refusal is a 404.',
  })
  @ApiOkResponse({ description: 'The file.' })
  @ApiNotFoundResponse({ description: 'No such file, or not one this person may see.' })
  async file(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId, userId } = this.caller(request);
    const { info, object } = await this.files.open(tenantId, userId, fileId);

    response.setHeader('content-type', object.contentType);
    response.setHeader('content-length', String(object.size));
    response.setHeader(
      'content-disposition',
      `inline; filename*=UTF-8''${encodeURIComponent(info.name)}`,
    );
    // A child's work: no shared cache holds it.
    response.setHeader('cache-control', 'private, max-age=300');
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('etag', object.etag);
    if (request.fresh) {
      object.body.destroy();
      response.status(304).end();
      return;
    }
    try {
      await pipeline(object.body, response);
    } catch {
      // The client went away mid-file; pipeline has closed the store's stream.
    }
  }

  @Post(':homeworkId/submissions')
  @HttpCode(200)
  @RequirePermission({
    module: 'homework_submissions',
    level: 'W',
    row: { kind: 'student', from: 'body', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'handInHomework',
    summary: 'Hand homework in, from a phone that may have been offline',
    description:
      'Idempotent on idempotencyKey: a replay writes nothing and answers with where things ' +
      'stand now and replayed true. Text and/or files - the files this person uploaded and has ' +
      'not used - in the formats the homework accepts. A later hand-in, before marking or after ' +
      'the work was sent back, is the next attempt. Late is decided from clientTs, believed ' +
      'between when the homework was set and when this arrived. Audited.',
  })
  @ApiOkResponse({ type: HomeworkHandInResult })
  @ApiBadRequestResponse({
    description:
      'Nothing in it; a format the homework does not accept; a file that is not an unused ' +
      'upload of this person’s.',
  })
  @ApiForbiddenResponse({
    description: 'No permission to hand homework in, or a pupil outside this person’s reach.',
  })
  @ApiNotFoundResponse({ description: 'No such homework for this pupil.' })
  @ApiConflictResponse({
    description:
      'Already marked (the teacher sends it back to reopen it), or the key already handed in ' +
      'other work.',
  })
  handIn(
    @Param('homeworkId', ParseUUIDPipe) homeworkId: string,
    @Body() body: HandInHomework,
    @Req() request: Request,
  ): Promise<HomeworkHandInResult> {
    const { tenantId, userId } = this.caller(request);
    return this.homework.handIn(tenantId, userId, homeworkId, body);
  }

  @Get(':homeworkId/submissions')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listHomeworkSubmissions',
    summary: 'The hand-ins for one piece of homework: the marking stack',
    description:
      'In the order they came, each the current attempt, for the pupils in this person’s reach.',
  })
  @ApiOkResponse({ type: [HomeworkMarkingEntry] })
  @ApiNotFoundResponse({ description: 'No such homework, or none this person can see.' })
  submissions(
    @Param('homeworkId', ParseUUIDPipe) homeworkId: string,
    @Req() request: Request,
  ): Promise<HomeworkMarkingEntry[]> {
    const { tenantId, userId } = this.caller(request);
    return this.homework.submissions(tenantId, userId, homeworkId);
  }

  @Get(':homeworkId/roster')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listHomeworkRoster',
    summary: 'Every pupil the homework is for, missing ones included',
    description:
      'The pupils enrolled in the section now and anybody who handed in, in reach, each with ' +
      'not_started, missing, submitted, returned or marked.',
  })
  @ApiOkResponse({ type: [HomeworkRosterEntry] })
  @ApiNotFoundResponse({ description: 'No such homework, or none this person can see.' })
  roster(
    @Param('homeworkId', ParseUUIDPipe) homeworkId: string,
    @Req() request: Request,
  ): Promise<HomeworkRosterEntry[]> {
    const { tenantId, userId } = this.caller(request);
    return this.homework.roster(tenantId, userId, homeworkId);
  }

  @Post('submissions/:submissionId/mark')
  @HttpCode(200)
  /*
   * No `row`: the id is a submission's, and the guard knows no such kind. The
   * service applies the same reach to the hand-in's pupil, and answers 404
   * for one out of reach.
   */
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'markHomework',
    summary: 'Mark a hand-in, correct a mark, or send it back with a note',
    description:
      'Scored homework takes marks (0 to its maximum) and optional feedback; checked-not-scored ' +
      'takes feedback only; returnForRedo takes a note and no mark. attempt, when sent, must be ' +
      'the current hand-in. Idempotent on idempotencyKey. Audited, with the mark before and after.',
  })
  @ApiOkResponse({ type: HomeworkMarkResult })
  @ApiBadRequestResponse({ description: 'A mark missing, over the maximum, or on unscored work.' })
  @ApiNotFoundResponse({ description: 'No such hand-in, or a pupil out of reach.' })
  @ApiConflictResponse({
    description:
      'Sent back and waiting for the pupil; a newer hand-in than the one named; or the key ' +
      'already marked another hand-in.',
  })
  mark(
    @Param('submissionId', ParseUUIDPipe) submissionId: string,
    @Body() body: MarkHomework,
    @Req() request: Request,
  ): Promise<HomeworkMarkResult> {
    const { tenantId, userId } = this.caller(request);
    return this.homework.mark(tenantId, userId, submissionId, body);
  }

  /** The two things every handler here needs, refused together rather than twice. */
  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
