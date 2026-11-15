import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import { who } from './exams.controller';
import { AssessmentSchemesService } from './assessment-schemes.service';
import {
  AssessmentPreset,
  AssessmentSchemeQuery,
  AssessmentSchemeView,
  CopyAssessmentScheme,
  SaveAssessmentScheme,
} from './assessment-schemes.dto';

/**
 * Assessment schemes (S4-API-107, ADR-0034): what a subject's total is made
 * of, per class and term. Read with exams_grading R; written with A across a
 * campus, like the exam planner.
 */
@ApiTags('exams')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'assessment-schemes', version: '1' })
export class AssessmentSchemesController {
  constructor(private readonly schemes: AssessmentSchemesService) {}

  @Get()
  @RequirePermission({ module: 'exams_grading', level: 'R' })
  @ApiOperation({ operationId: 'listAssessmentSchemes', summary: 'Schemes at the campuses the caller works at' })
  @ApiOkResponse({ type: [AssessmentSchemeView] })
  list(@Query() query: AssessmentSchemeQuery, @Req() request: Request): Promise<AssessmentSchemeView[]> {
    const { tenantId, userId } = who(request);
    return this.schemes.list(tenantId, userId, query);
  }

  @Get('presets')
  @RequirePermission({ module: 'exams_grading', level: 'R' })
  @ApiOperation({
    operationId: 'listAssessmentPresets',
    summary: 'Ready-made schemes to start from: CBSE 80 + 20, and attendance with homework',
  })
  @ApiOkResponse({ type: [AssessmentPreset] })
  presets(): readonly AssessmentPreset[] {
    return this.schemes.presets();
  }

  @Put()
  @RequirePermission({ module: 'exams_grading', level: 'A', unscoped: true })
  @ApiOperation({
    operationId: 'saveAssessmentScheme',
    summary: 'Save a class’s scheme for a term, or one subject’s, whole',
  })
  @ApiOkResponse({ type: AssessmentSchemeView })
  @ApiUnprocessableEntityResponse({
    description: 'A component without what it needs, bands out of order, or a term or subject not the class’s.',
  })
  @ApiForbiddenResponse({ description: 'No A on exams across this campus.' })
  save(@Body() body: SaveAssessmentScheme, @Req() request: Request): Promise<AssessmentSchemeView> {
    const { tenantId, userId } = who(request);
    return this.schemes.save(tenantId, userId, body);
  }

  @Post(':schemeId/copy')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A', unscoped: true })
  @ApiOperation({
    operationId: 'copyAssessmentScheme',
    summary: 'Copy a scheme to other classes of its campus and year, replacing theirs for that term',
  })
  @ApiOkResponse({ type: [AssessmentSchemeView] })
  @ApiNotFoundResponse({ description: 'No such scheme.' })
  copy(
    @Param('schemeId', ParseUUIDPipe) schemeId: string,
    @Body() body: CopyAssessmentScheme,
    @Req() request: Request,
  ): Promise<AssessmentSchemeView[]> {
    const { tenantId, userId } = who(request);
    return this.schemes.copy(tenantId, userId, schemeId, body);
  }

  @Delete(':schemeId')
  @HttpCode(204)
  @RequirePermission({ module: 'exams_grading', level: 'A', unscoped: true })
  @ApiOperation({ operationId: 'deleteAssessmentScheme', summary: 'Remove a scheme' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such scheme.' })
  remove(@Param('schemeId', ParseUUIDPipe) schemeId: string, @Req() request: Request): Promise<void> {
    const { tenantId, userId } = who(request);
    return this.schemes.remove(tenantId, userId, schemeId);
  }
}
