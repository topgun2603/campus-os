import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { AwardsService } from './awards.service';
import { AwardList, AwardParams, AwardRemoval, AwardView, CreateAward, UpdateAward } from './awards.dto';

const STUDENT_IN_PATH = { kind: 'student', from: 'params', key: 'id' } as const;

const OUT_OF_REACH =
  'No access to student records at this level, or a student outside this person’s reach - ' +
  'which includes a student at another school and an id that names nobody.';

/** A PDF or an image a browser shows safely; the same list is a CHECK in 0291. */
const CERTIFICATE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
/** 5 MB: a phone photograph of a certificate, or a scanned PDF. */
const MAX_CERTIFICATE_BYTES = 5 * 1024 * 1024;

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}

/**
 * A pupil's awards and achievements (S4-API-98), on their student record.
 *
 * Reached the way the record is: every route declares `row` on the student in
 * the path, so a class teacher reads and writes their own sections' children,
 * a principal the school's, a parent their own child's if their role reads
 * student records.
 */
@ApiTags('students')
@Controller({ path: 'students', version: '1' })
export class AwardsController {
  constructor(private readonly awards: AwardsService) {}

  @Get(':id/awards')
  @RequirePermission({ module: 'student_records', level: 'R', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listStudentAwards',
    summary: 'A pupil’s awards and achievements, newest first',
    description: 'Each with its category, level, the day and academic year, and whether a certificate is attached.',
  })
  @ApiOkResponse({ type: AwardList })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  list(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<AwardList> {
    return this.awards.list(caller(request).tenantId, id);
  }

  @Post(':id/awards')
  @RequirePermission({ module: 'student_records', level: 'W', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'addStudentAward',
    summary: 'Record an award or achievement for a pupil',
    description:
      'Recorded at the pupil’s campus. A certificate is attached afterwards, with the certificate route.',
  })
  @ApiCreatedResponse({ type: AwardView })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  @ApiUnprocessableEntityResponse({ description: 'A blank title, or a day in the future.' })
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateAward,
    @Req() request: Request,
  ): Promise<AwardView> {
    caller(request);
    return this.awards.create(id, body);
  }

  @Patch(':id/awards/:awardId')
  @RequirePermission({ module: 'student_records', level: 'W', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updateStudentAward',
    summary: 'Correct an award',
    description: 'Any of its fields. `note: null` clears the note. The certificate is changed with its own route.',
  })
  @ApiOkResponse({ type: AwardView })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  @ApiNotFoundResponse({ description: 'No such award for this pupil.' })
  @ApiUnprocessableEntityResponse({ description: 'A blank title, or a day in the future.' })
  update(@Param() params: AwardParams, @Body() body: UpdateAward, @Req() request: Request): Promise<AwardView> {
    caller(request);
    return this.awards.update(params.id, params.awardId, body);
  }

  @Delete(':id/awards/:awardId')
  @RequirePermission({ module: 'student_records', level: 'W', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'removeStudentAward',
    summary: 'Remove an award entered by mistake',
    description: 'With its certificate. The audit trail keeps what it said.',
  })
  @ApiOkResponse({ type: AwardRemoval })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  @ApiNotFoundResponse({ description: 'No such award for this pupil.' })
  remove(@Param() params: AwardParams, @Req() request: Request): Promise<AwardRemoval> {
    caller(request);
    return this.awards.remove(params.id, params.awardId);
  }

  @Post(':id/awards/:awardId/certificate')
  @HttpCode(200)
  /*
   * The guard runs before the upload is read, so a refused caller's file is
   * never parsed, stored or audited - as with the student photograph.
   */
  @RequirePermission({ module: 'student_records', level: 'W', row: STUDENT_IN_PATH })
  @UseInterceptors(
    FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_CERTIFICATE_BYTES, files: 1 } }),
  )
  @ApiBearerAuth('tenant-jwt')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } },
  })
  @ApiOperation({
    operationId: 'setStudentAwardCertificate',
    summary: 'Attach or replace the certificate of an award',
    description: 'A PDF, JPEG, PNG or WebP, up to 5 MB. Replacing one removes the old file.',
  })
  @ApiOkResponse({ type: AwardView })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  @ApiNotFoundResponse({ description: 'No such award for this pupil.' })
  setCertificate(
    @Param() params: AwardParams,
    @UploadedFile() file: { buffer: Buffer; mimetype: string; size: number; originalname?: string } | undefined,
    @Req() request: Request,
  ): Promise<AwardView> {
    const { tenantId } = caller(request);
    if (!file) throw new BadRequestException('No certificate was sent.');
    if (!CERTIFICATE_TYPES.includes(file.mimetype)) {
      throw new UnsupportedMediaTypeException('A certificate must be a PDF, JPEG, PNG or WebP.');
    }
    return this.awards.setCertificate(tenantId, params.id, params.awardId, file);
  }

  @Get(':id/awards/:awardId/certificate')
  @RequirePermission({ module: 'student_records', level: 'R', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStudentAwardCertificate',
    summary: 'The certificate of an award',
    description:
      'Served through the API rather than as a link to the store, so every request is checked again, reach included.',
  })
  @ApiOkResponse({ description: 'The file, with its own content type.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  @ApiNotFoundResponse({ description: 'No such award for this pupil, or it has no certificate.' })
  async certificate(@Param() params: AwardParams, @Req() request: Request, @Res() response: Response): Promise<void> {
    const { tenantId } = caller(request);
    const { object, name } = await this.awards.certificate(tenantId, params.id, params.awardId);
    response.setHeader('content-type', object.contentType);
    response.setHeader('content-length', String(object.size));
    response.setHeader('cache-control', 'private, max-age=300');
    response.setHeader('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
    response.setHeader('x-content-type-options', 'nosniff');
    try {
      await pipeline(object.body, response);
    } catch {
      // The client went away mid-file; nobody is left to answer.
    }
  }
}
