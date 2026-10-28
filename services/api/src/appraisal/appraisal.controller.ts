import { Body, Controller, Get, Param, Post, Put, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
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
import { AppraisalService } from './appraisal.service';
import {
  AcknowledgeBody,
  AppraisalListQuery,
  AppraisalOptions,
  AppraisalOptionsQuery,
  CycleDetail,
  CycleList,
  CycleParams,
  FinaliseBody,
  OpenCycle,
  ScoreBody,
  ScoreParams,
  SelfReview,
} from './appraisal.dto';

/**
 * Teacher appraisal (S4-API-08). See AppraisalService for the rules.
 *
 * R is a teacher reading their own appraisal; W an appraiser; A the chain
 * above, which opens cycles. The route's cell only opens the door: who may
 * see or change a given cycle is decided per cycle, and a cycle that is not
 * the caller's to see is 404.
 */
@ApiTags('appraisal')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'appraisals', version: '1' })
export class AppraisalController {
  constructor(private readonly appraisals: AppraisalService) {}

  @Get()
  @RequirePermission({ module: 'appraisal', level: 'R' })
  @ApiOperation({
    operationId: 'listAppraisals',
    summary: 'The appraisals the caller may see',
    description: 'Their own, those they are named appraiser on, and every one at the campuses an A grant reaches whole.',
  })
  @ApiOkResponse({ type: CycleList })
  @ApiForbiddenResponse({ description: 'No read access to appraisal.' })
  list(@Query() query: AppraisalListQuery, @Req() request: Request): Promise<CycleList> {
    const { tenantId, userId } = caller(request);
    return this.appraisals.list(tenantId, userId, query);
  }

  @Get('options')
  @RequirePermission({ module: 'appraisal', level: 'A' })
  @ApiOperation({
    operationId: 'getAppraisalOptions',
    summary: 'Teachers and appraisers to open a cycle with',
    description: 'Names only. Nothing from the HR or payroll register.',
  })
  @ApiOkResponse({ type: AppraisalOptions })
  @ApiForbiddenResponse({ description: 'Not appraisal A.' })
  options(@Query() query: AppraisalOptionsQuery, @Req() request: Request): Promise<AppraisalOptions> {
    const { tenantId, userId } = caller(request);
    return this.appraisals.options(tenantId, userId, query);
  }

  @Post()
  @RequirePermission({ module: 'appraisal', level: 'A' })
  @ApiOperation({
    operationId: 'openAppraisalCycle',
    summary: 'Open an appraisal cycle for a teacher',
    description: 'Names the appraiser, who may not be the teacher. One cycle per teacher and period. Audited.',
  })
  @ApiCreatedResponse({ type: CycleDetail })
  @ApiBadRequestResponse({ description: 'The appraiser holds no appraisal cell at the teacher’s campus, or the period is wrong.' })
  @ApiConflictResponse({ description: 'The teacher already has a cycle for that period.' })
  @ApiForbiddenResponse({ description: 'Not appraisal A, or the teacher is named as their own appraiser.' })
  @ApiNotFoundResponse({ description: 'No such teacher at a campus the caller reaches.' })
  open(@Body() body: OpenCycle, @Req() request: Request): Promise<CycleDetail> {
    const { tenantId, userId } = caller(request);
    return this.appraisals.open(tenantId, userId, body);
  }

  @Get(':cycleId')
  @RequirePermission({ module: 'appraisal', level: 'R' })
  @ApiOperation({
    operationId: 'getAppraisal',
    summary: 'One appraisal: evidence, scores, self-review',
    description: 'Evidence is computed from the ERP while the cycle is open and frozen once it is finalised.',
  })
  @ApiOkResponse({ type: CycleDetail })
  @ApiForbiddenResponse({ description: 'No read access to appraisal.' })
  @ApiNotFoundResponse({ description: 'No such appraisal, or not one the caller may see.' })
  get(@Param() params: CycleParams, @Req() request: Request): Promise<CycleDetail> {
    const { tenantId, userId } = caller(request);
    return this.appraisals.detail(tenantId, userId, params.cycleId);
  }

  @Put(':cycleId/self-review')
  @RequirePermission({ module: 'appraisal', level: 'R' })
  @ApiOperation({ operationId: 'saveAppraisalSelfReview', summary: 'The teacher writes their self-review', description: 'Audited.' })
  @ApiOkResponse({ type: CycleDetail })
  @ApiConflictResponse({ description: 'The appraisal is finalised and locked.' })
  @ApiForbiddenResponse({ description: 'Not the teacher this appraisal is about.' })
  @ApiNotFoundResponse({ description: 'No such appraisal, or not one the caller may see.' })
  selfReview(@Param() params: CycleParams, @Body() body: SelfReview, @Req() request: Request): Promise<CycleDetail> {
    const { tenantId, userId } = caller(request);
    return this.appraisals.selfReview(tenantId, userId, params.cycleId, body);
  }

  @Put(':cycleId/scores/:competency')
  @RequirePermission({ module: 'appraisal', level: 'W' })
  @ApiOperation({
    operationId: 'scoreAppraisalCompetency',
    summary: 'The appraiser scores one competency, 1 to 5, with a comment',
    description: 'Only the named appraiser; never the teacher. Re-scoring is allowed until the cycle is finalised. Audited.',
  })
  @ApiOkResponse({ type: CycleDetail })
  @ApiConflictResponse({ description: 'The appraisal is finalised and locked.' })
  @ApiForbiddenResponse({ description: 'The caller is the teacher, or not the named appraiser.' })
  @ApiNotFoundResponse({ description: 'No such appraisal, or not one the caller may see.' })
  score(@Param() params: ScoreParams, @Body() body: ScoreBody, @Req() request: Request): Promise<CycleDetail> {
    const { tenantId, userId } = caller(request);
    return this.appraisals.score(tenantId, userId, params.cycleId, params.competency, body);
  }

  @Post(':cycleId/finalise')
  @RequirePermission({ module: 'appraisal', level: 'W' })
  @ApiOperation({
    operationId: 'finaliseAppraisal',
    summary: 'Finalise and lock the appraisal',
    description:
      'Needs all five competencies scored. Freezes the computed evidence and the overall score, then locks ' +
      'everything but the teacher’s acknowledgement. Not repeatable. Audited.',
  })
  @ApiCreatedResponse({ type: CycleDetail })
  @ApiConflictResponse({ description: 'Already finalised, or a competency is unscored.' })
  @ApiForbiddenResponse({ description: 'The caller is the teacher, or not in the appraiser chain.' })
  @ApiNotFoundResponse({ description: 'No such appraisal, or not one the caller may see.' })
  finalise(@Param() params: CycleParams, @Body() body: FinaliseBody, @Req() request: Request): Promise<CycleDetail> {
    const { tenantId, userId } = caller(request);
    return this.appraisals.finalise(tenantId, userId, params.cycleId, body);
  }

  @Post(':cycleId/acknowledge')
  @RequirePermission({ module: 'appraisal', level: 'R' })
  @ApiOperation({
    operationId: 'acknowledgeAppraisal',
    summary: 'The teacher acknowledges a finalised appraisal',
    description: 'Once. It records that they have read it, not that they agree. Audited.',
  })
  @ApiCreatedResponse({ type: CycleDetail })
  @ApiConflictResponse({ description: 'Not yet finalised, or already acknowledged.' })
  @ApiForbiddenResponse({ description: 'Not the teacher this appraisal is about.' })
  @ApiNotFoundResponse({ description: 'No such appraisal, or not one the caller may see.' })
  acknowledge(@Param() params: CycleParams, @Body() body: AcknowledgeBody, @Req() request: Request): Promise<CycleDetail> {
    const { tenantId, userId } = caller(request);
    return this.appraisals.acknowledge(tenantId, userId, params.cycleId, body);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
