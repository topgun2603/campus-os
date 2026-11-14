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
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiGoneResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import {
  ApproveClassReadings,
  ApproveEditedReading,
  ApproveReading,
  ClassReadingsApproved,
  DropReading,
  PupilReadingView,
  ReadingReviewQuery,
  ReadingReviewQueue,
} from './pupil-readings.dto';
import { DECIDE_READINGS } from './pupil-readings.service';
import { ReadingReviewService } from './reading-review.service';

const REFUSED =
  'No write access to marks (exams_grading W) - which includes a pupil’s family - or a support session, ' +
  'which decides nothing.';
const NOT_HERE =
  'No such reading, or one about a pupil outside the reach of the caller’s exams_grading W grants - a ' +
  'teacher of another section, a reading at another school.';
const DECIDED = 'Already approved or dropped, or replaced by a newer reading before anybody decided it.';

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}

/**
 * Teachers approve AI readings before a family sees them (S4-WEB-96).
 *
 * Every route needs exams_grading W (DECIDE_READINGS); which readings is the
 * reach of the grants that carry it, as staff, checked per reading in the
 * confirm path (ReadingApprovalApplier) and applied to the queue and to a
 * class in their queries. A reading id names a proposal, not a person, so
 * the guard declares no `row`: reach is the applier's, as for every proposal.
 */
@ApiTags('students')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'ai-readings', version: '1' })
export class ReadingReviewController {
  constructor(private readonly review: ReadingReviewService) {}

  @Get('review')
  @RequirePermission(DECIDE_READINGS)
  @ApiOperation({
    operationId: 'listAiReadingsToReview',
    summary: 'AI readings waiting for a teacher: the drafts for the classes in my reach, newest first',
    description:
      'Each draft with the pupil, their class, and what changed in its figures since the pupil’s previous ' +
      'decided reading; and the classes the drafts are in, for approving a class at once.',
  })
  @ApiOkResponse({ type: ReadingReviewQueue })
  @ApiForbiddenResponse({ description: REFUSED })
  queue(@Query() query: ReadingReviewQuery, @Req() request: Request): Promise<ReadingReviewQueue> {
    const { tenantId, userId } = caller(request);
    return this.review.queue(tenantId, userId, query.sectionId);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission(DECIDE_READINGS)
  @ApiOperation({
    operationId: 'approveAiReading',
    summary: 'Approve an AI reading as written: families see it from now',
    description:
      'The human decision on the proposal, through the confirm path (S4-AI-02): accepted, naming the ' +
      'teacher, and the text written for families - audited in the same transaction.',
  })
  @ApiOkResponse({ type: PupilReadingView })
  @ApiForbiddenResponse({ description: REFUSED })
  @ApiNotFoundResponse({ description: NOT_HERE })
  @ApiConflictResponse({ description: DECIDED })
  @ApiGoneResponse({ description: 'Older than a reading may wait (30 days). Drop it; a new one comes overnight.' })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ApproveReading,
    @Req() request: Request,
  ): Promise<PupilReadingView> {
    const { tenantId, userId } = caller(request);
    return this.review.approve(tenantId, userId, id, body);
  }

  @Post(':id/approve-edited')
  @HttpCode(200)
  @RequirePermission(DECIDE_READINGS)
  @ApiOperation({
    operationId: 'approveEditedAiReading',
    summary: 'Edit an AI reading, then approve it: families see the teacher’s words',
    description:
      'The teacher’s wording is stored beside the proposal; the AI draft is kept unchanged for the audit ' +
      'trail. A point may cite only figures the reading was written from.',
  })
  @ApiOkResponse({ type: PupilReadingView })
  @ApiForbiddenResponse({ description: REFUSED })
  @ApiNotFoundResponse({ description: NOT_HERE })
  @ApiConflictResponse({ description: DECIDED })
  @ApiUnprocessableEntityResponse({ description: 'A point cites a figure the reading was not written from.' })
  approveEdited(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ApproveEditedReading,
    @Req() request: Request,
  ): Promise<PupilReadingView> {
    const { tenantId, userId } = caller(request);
    return this.review.approveEdited(tenantId, userId, id, body);
  }

  @Post(':id/drop')
  @HttpCode(200)
  @RequirePermission(DECIDE_READINGS)
  @ApiOperation({
    operationId: 'dropAiReading',
    summary: 'Drop an AI reading, saying why: no family sees it',
  })
  @ApiOkResponse({ type: PupilReadingView })
  @ApiForbiddenResponse({ description: REFUSED })
  @ApiNotFoundResponse({ description: NOT_HERE })
  @ApiConflictResponse({ description: DECIDED })
  drop(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: DropReading,
    @Req() request: Request,
  ): Promise<PupilReadingView> {
    const { tenantId, userId } = caller(request);
    return this.review.drop(tenantId, userId, id, body);
  }

  @Post('sections/:sectionId/approve-all')
  @HttpCode(200)
  @RequirePermission(DECIDE_READINGS)
  @ApiOperation({
    operationId: 'approveClassAiReadings',
    summary: 'Approve a class’s AI readings at once, after reading them',
    description:
      'Only the drafts sent - the ones the teacher was shown - still drafts, in this class, in the caller’s ' +
      'reach. Each goes through the confirm path and is audited; all in one transaction, or none.',
  })
  @ApiOkResponse({ type: ClassReadingsApproved })
  @ApiForbiddenResponse({ description: `${REFUSED} Or a class outside the caller’s reach.` })
  approveClass(
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Body() body: ApproveClassReadings,
    @Req() request: Request,
  ): Promise<ClassReadingsApproved> {
    const { tenantId, userId } = caller(request);
    return this.review.approveClass(tenantId, userId, sectionId, body.readingIds);
  }
}
