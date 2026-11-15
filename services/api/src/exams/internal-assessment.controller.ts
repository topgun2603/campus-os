import { Body, Controller, Get, HttpCode, Post, Put, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import { who } from './exams.controller';
import { InternalAssessmentService } from './internal-assessment.service';
import {
  InternalSheetQuery,
  InternalSheetView,
  RecallInternalSheet,
  SaveInternalMarks,
} from './internal-assessment.dto';

/**
 * Internal assessment (S4-API-108, ADR-0034): a section's attendance,
 * homework and manual marks for a subject and term. Read with exams_grading
 * R by whoever teaches or class-teaches the section; written, published and
 * recalled with W by whoever teaches it the subject. Reach is asked of the
 * section and subject in the service, which the guard's one row id cannot.
 */
@ApiTags('exams')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'internal-assessment', version: '1' })
export class InternalAssessmentController {
  constructor(private readonly internal: InternalAssessmentService) {}

  @Get()
  @RequirePermission({ module: 'exams_grading', level: 'R' })
  @ApiOperation({
    operationId: 'getInternalSheet',
    summary: 'A section’s internal marks for a subject and term, with each calculated figure and its inputs',
  })
  @ApiOkResponse({ type: InternalSheetView })
  @ApiNotFoundResponse({ description: 'No assessment scheme for the class and term yet.' })
  @ApiForbiddenResponse({ description: 'Not a section the caller teaches or class-teaches.' })
  sheet(@Query() query: InternalSheetQuery, @Req() request: Request): Promise<InternalSheetView> {
    const { tenantId, userId } = who(request);
    return this.internal.sheet(tenantId, userId, query);
  }

  @Put()
  @RequirePermission({ module: 'exams_grading', level: 'W' })
  @ApiOperation({
    operationId: 'saveInternalMarks',
    summary: 'Confirm, override, enter or clear internal marks, all or nothing',
  })
  @ApiOkResponse({ type: InternalSheetView })
  @ApiConflictResponse({ description: 'The sheet is published.' })
  @ApiUnprocessableEntityResponse({
    description: 'A figure above its maximum, an override with no reason, a child or component not on the sheet.',
  })
  save(@Body() body: SaveInternalMarks, @Req() request: Request): Promise<InternalSheetView> {
    return this.internal.save(who(request).userId, body);
  }

  @Post('confirm-all')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'W' })
  @ApiOperation({
    operationId: 'confirmAllInternalMarks',
    summary: 'Keep every calculated figure that can be worked out and is not yet kept',
  })
  @ApiOkResponse({ type: InternalSheetView })
  @ApiConflictResponse({ description: 'Nothing left to confirm, or the sheet is published.' })
  confirmAll(@Body() body: InternalSheetQuery, @Req() request: Request): Promise<InternalSheetView> {
    const { tenantId, userId } = who(request);
    return this.internal.confirmAll(tenantId, userId, body);
  }

  @Post('publish')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'W' })
  @ApiOperation({
    operationId: 'publishInternalSheet',
    summary: 'The teacher publishes the internal marks: every mark kept first',
  })
  @ApiOkResponse({ type: InternalSheetView })
  @ApiConflictResponse({ description: 'Already published.' })
  @ApiUnprocessableEntityResponse({ description: 'A mark still to be kept, or one above its maximum.' })
  publish(@Body() body: InternalSheetQuery, @Req() request: Request): Promise<InternalSheetView> {
    return this.internal.publish(who(request).userId, body);
  }

  @Post('recall')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'W' })
  @ApiOperation({
    operationId: 'recallInternalSheet',
    summary: 'Take published internal marks back for a fix, saying why',
  })
  @ApiOkResponse({ type: InternalSheetView })
  @ApiConflictResponse({ description: 'Not published.' })
  recall(@Body() body: RecallInternalSheet, @Req() request: Request): Promise<InternalSheetView> {
    return this.internal.recall(who(request).userId, body);
  }
}
