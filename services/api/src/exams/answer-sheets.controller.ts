import { pipeline } from 'node:stream/promises';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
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
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { RequirePermission } from '../authz/permission.decorator';
import { MAX_UPLOAD_BYTES } from '../storage/clean-upload';
import { who } from './exams.controller';
import { AnswerSheetsService } from './answer-sheets.service';
import type { UploadedSheet } from './answer-sheets.service';
import {
  AnswerSheetQueue,
  AnswerSheetReadResult,
  AnswerSheetScan,
  ReadAnswerSheets,
  UploadAnswerSheet,
} from './answer-sheets.dto';

const PAPER = { kind: 'exam_paper', from: 'params', key: 'paperId' } as const;

/**
 * Scanned answer sheets and the review queue of what Claude read from them
 * (S4-AI-05, ADR-0017). Confirming a read is PATCH /v1/ai/proposals/:id/confirm.
 */
@ApiTags('exams')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'exams', version: '1' })
export class AnswerSheetsController {
  constructor(private readonly sheets: AnswerSheetsService) {}

  @Post('papers/:paperId/scans')
  @HttpCode(201)
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: Math.max(...Object.values(MAX_UPLOAD_BYTES)), files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'studentId'],
      properties: {
        file: { type: 'string', format: 'binary' },
        studentId: { type: 'string', format: 'uuid' },
      },
    },
  })
  @ApiOperation({
    operationId: 'uploadAnswerSheetScan',
    summary: 'Upload one pupil’s scanned, hand-marked answer sheet for a paper',
    description:
      'Multipart: file (a photo up to 10 MB, re-encoded without EXIF, or a PDF up to 20 MB) and ' +
      'studentId. The paper is signed off and the pupil in its class and the caller’s reach. A ' +
      'scan is a child’s data: kept in the school’s private store, served only through this API. ' +
      'Scanning again adds a newer scan. Audited.',
  })
  @ApiCreatedResponse({ type: AnswerSheetScan })
  @ApiBadRequestResponse({ description: 'No file was sent.' })
  @ApiForbiddenResponse({ description: 'Not a paper or a pupil the caller marks.' })
  @ApiConflictResponse({ description: 'The paper is not signed off.' })
  @ApiUnprocessableEntityResponse({ description: 'The pupil is not in the class that sat the paper.' })
  @ApiPayloadTooLargeResponse({ description: 'Over 10 MB for a photo or 20 MB for a PDF.' })
  @ApiUnsupportedMediaTypeResponse({ description: 'Not a JPEG, PNG, WebP or PDF.' })
  upload(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: UploadAnswerSheet,
    @UploadedFile() file: UploadedSheet | undefined,
    @Req() request: Request,
  ): Promise<AnswerSheetScan> {
    const { tenantId, userId } = who(request);
    return this.sheets.upload(tenantId, userId, paperId, body.studentId, file);
  }

  @Post('papers/:paperId/scans/read')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({
    operationId: 'readAnswerSheets',
    summary: 'Have Claude read scanned sheets into marks, one proposal per sheet',
    description:
      'Reads up to 40 sheets: the newest scan of every pupil with no open or confirmed read, or ' +
      'the scans named. Each read is an unconfirmed proposal with a mark and a confidence per ' +
      'question and the region of the page it was read from; low-confidence questions and a ' +
      'total that disagrees with the sheet are flagged for review. A pupil without guardian ' +
      'consent to AI reading is skipped with that reason. Needs the school’s Claude add-on; the ' +
      'model is the tier it chose, and every read counts against its monthly cap.',
  })
  @ApiOkResponse({ type: AnswerSheetReadResult })
  @ApiForbiddenResponse({
    description: 'Not a paper the caller marks, or the add-on is off or this month’s cap is reached.',
  })
  @ApiConflictResponse({ description: 'The paper is not signed off, or its mark sheet has moved on.' })
  @ApiNotFoundResponse({ description: 'A named scan is not this paper’s.' })
  @ApiServiceUnavailableResponse({ description: 'The AI service is not answering.' })
  read(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: ReadAnswerSheets,
    @Req() request: Request,
  ): Promise<AnswerSheetReadResult> {
    const { tenantId, userId } = who(request);
    return this.sheets.read(tenantId, userId, paperId, body);
  }

  @Get('papers/:paperId/scans/review')
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({
    operationId: 'getAnswerSheetReviewQueue',
    summary: 'The review queue: undecided answer-sheet reads, flagged ones first',
    description:
      'The reads of this paper nobody has decided, for pupils in the caller’s reach. Confirm each ' +
      'at PATCH /v1/ai/proposals/{proposalId}/confirm with a correction for every flagged question, ' +
      'and the total when the sheet’s own total disagreed; or reject it and enter the mark by hand.',
  })
  @ApiOkResponse({ type: AnswerSheetQueue })
  @ApiForbiddenResponse({ description: 'Not a paper the caller marks.' })
  queue(@Param('paperId', ParseUUIDPipe) paperId: string, @Req() request: Request): Promise<AnswerSheetQueue> {
    const { tenantId, userId } = who(request);
    return this.sheets.queue(tenantId, userId, paperId);
  }

  @Get('scans/:scanId/image')
  @RequirePermission({ module: 'exams_grading', level: 'R' })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  @ApiOperation({
    operationId: 'getAnswerSheetScanImage',
    summary: 'A scanned answer sheet’s bytes',
    description: 'For whoever reaches the pupil on that paper. Every refusal is a 404. Never cached by a shared cache.',
  })
  @ApiOkResponse({ description: 'The scan.' })
  @ApiNotFoundResponse({ description: 'No such scan, or not one this person may see.' })
  async image(
    @Param('scanId', ParseUUIDPipe) scanId: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId, userId } = who(request);
    const { object } = await this.sheets.image(tenantId, userId, scanId);
    response.setHeader('content-type', object.contentType);
    response.setHeader('content-length', String(object.size));
    response.setHeader('content-disposition', 'inline');
    response.setHeader('cache-control', 'private, no-store');
    response.setHeader('x-content-type-options', 'nosniff');
    try {
      await pipeline(object.body, response);
    } catch {
      // The client went away mid-file; pipeline has closed the store's stream.
    }
  }
}
