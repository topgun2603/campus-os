import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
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
import { GradingScalesService } from './grading-scales.service';
import {
  CreateGradingScale,
  GradingPresetView,
  GradingScaleQuery,
  GradingScaleView,
  ReviseGradingScale,
} from './grading.dto';
import { Reason } from './exams.dto';

const NOT_WHOLE_SCHOOL =
  'No approve on exams, or the caller’s grant covers one campus or one department rather than ' +
  'the school.';

/**
 * The school's grading scales: what a percentage is called here.
 *
 * Read at exams_grading R - a grade on a result is explained by its scale -
 * and written at A by a grant covering the whole school. A scale is never
 * edited in place: revising writes the next revision and supersedes this one,
 * and every result already published keeps the revision it was published
 * under. Grading a published result on a newer scale is a reopen of its mark
 * sheet, with a reason, and nothing here does it.
 *
 * `presets` is declared before `:scaleId`, so it is never read as an id.
 */
@ApiTags('settings')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'settings/grading-scales', version: '1' })
export class GradingScalesController {
  constructor(private readonly scales: GradingScalesService) {}

  @Get()
  @RequirePermission({ module: 'exams_grading', level: 'R' })
  @ApiOperation({
    operationId: 'listGradingScales',
    summary: 'The school’s grading scales, active revisions unless asked for history',
  })
  @ApiOkResponse({ type: [GradingScaleView] })
  list(@Query() query: GradingScaleQuery, @Req() request: Request): Promise<GradingScaleView[]> {
    return this.scales.list(who(request).tenantId, query);
  }

  @Get('presets')
  @RequirePermission({ module: 'exams_grading', level: 'R' })
  @ApiOperation({
    operationId: 'listGradingPresets',
    summary: 'The scales the product ships, to clone',
    description: 'Never applied by themselves: a school that has written no scale has no grades.',
  })
  @ApiOkResponse({ type: [GradingPresetView] })
  presets(): GradingPresetView[] {
    return this.scales.presets();
  }

  @Get(':scaleId')
  @RequirePermission({ module: 'exams_grading', level: 'R' })
  @ApiOperation({ operationId: 'getGradingScale', summary: 'One revision of a grading scale' })
  @ApiOkResponse({ type: GradingScaleView })
  @ApiNotFoundResponse({ description: 'No such scale at this school.' })
  get(@Param('scaleId', ParseUUIDPipe) scaleId: string, @Req() request: Request): Promise<GradingScaleView> {
    return this.scales.get(who(request).tenantId, scaleId);
  }

  @Post()
  @RequirePermission({ module: 'exams_grading', level: 'A' })
  @ApiOperation({
    operationId: 'createGradingScale',
    summary: 'Write a grading scale, from a preset or from bands of the school’s own',
    description:
      'Bands include their lower bound and exclude their upper, except the top band, which ' +
      'includes 100. Sorted, they run from 0 to 100 with no gap and no overlap, and once a band ' +
      'passes every band above it passes.',
  })
  @ApiCreatedResponse({ type: GradingScaleView })
  @ApiUnprocessableEntityResponse({ description: 'The bands have a gap or an overlap, or miss 0 or 100.' })
  @ApiConflictResponse({ description: 'An active scale already grades some of these classes this year.' })
  @ApiForbiddenResponse({ description: NOT_WHOLE_SCHOOL })
  create(@Body() body: CreateGradingScale, @Req() request: Request): Promise<GradingScaleView> {
    const { tenantId, userId } = who(request);
    return this.scales.create(tenantId, userId, body);
  }

  @Post(':scaleId/revisions')
  @RequirePermission({ module: 'exams_grading', level: 'A' })
  @ApiOperation({
    operationId: 'reviseGradingScale',
    summary: 'Write the next revision, saying why',
    description:
      'The current revision is superseded, not changed. Results already published keep it; ' +
      'marks published from now on are graded on the new one.',
  })
  @ApiCreatedResponse({ type: GradingScaleView })
  @ApiConflictResponse({ description: 'That revision is no longer the current one.' })
  @ApiUnprocessableEntityResponse({ description: 'The bands have a gap or an overlap, or nothing changed.' })
  @ApiForbiddenResponse({ description: NOT_WHOLE_SCHOOL })
  @ApiNotFoundResponse({ description: 'No such scale at this school.' })
  revise(
    @Param('scaleId', ParseUUIDPipe) scaleId: string,
    @Body() body: ReviseGradingScale,
    @Req() request: Request,
  ): Promise<GradingScaleView> {
    const { tenantId, userId } = who(request);
    return this.scales.revise(tenantId, userId, scaleId, body);
  }

  @Post(':scaleId/retire')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A' })
  @ApiOperation({
    operationId: 'retireGradingScale',
    summary: 'Take a scale out of force, saying why',
    description: 'Results published under it keep it. Marks published afterwards carry no grade until a scale is set.',
  })
  @ApiOkResponse({ type: GradingScaleView })
  @ApiConflictResponse({ description: 'It is already superseded or retired.' })
  @ApiForbiddenResponse({ description: NOT_WHOLE_SCHOOL })
  @ApiNotFoundResponse({ description: 'No such scale at this school.' })
  retire(
    @Param('scaleId', ParseUUIDPipe) scaleId: string,
    @Body() body: Reason,
    @Req() request: Request,
  ): Promise<GradingScaleView> {
    const { tenantId, userId } = who(request);
    return this.scales.retire(tenantId, userId, scaleId, body);
  }
}
