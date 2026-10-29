import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Req, UnauthorizedException, UseGuards, UseInterceptors } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { HAND_IN_BODY, handInFiles, readHandIn } from '../learning/assignments.controller';
import {
  AssignmentInboxPage,
  AssignmentInboxQuery,
  AssignmentSubmissionDetail,
  CourseAssignmentForLearner,
  ReviewAssignmentSubmission,
} from '../learning/learning.dto';
import { OpenLearningGuard, RequireOpenCell } from '../open/open.guard';
import { AssignmentInboxService } from './assignment-inbox.service';
import { NetworkPlaybackService } from './network-playback.service';

const userId = (): string => {
  const id = currentContext()?.userId;
  if (!id) throw new UnauthorizedException('Sign-in required.');
  return id;
};

/** A network buyer's assignments (S4-API-33): the seller's brief, their own rounds, kept in the open tenant. */
@ApiTags('open learning')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'open', version: '1' })
@UseGuards(OpenLearningGuard)
export class NetworkAssignmentsController {
  constructor(private readonly playback: NetworkPlaybackService) {}

  @RequireOpenCell({ module: 'open_progress', level: 'R' })
  @Get('purchases/:id/lessons/:lessonId/assignment')
  @ApiOperation({ operationId: 'getNetworkCourseAssignment', summary: 'An assignment of a course this learner bought: the brief and their rounds' })
  @ApiOkResponse({ type: CourseAssignmentForLearner })
  @ApiNotFoundResponse({ description: 'No such purchase, no such assignment in it, or no brief yet.' })
  @ApiResponse({ status: 402, description: 'Not paid yet, or refunded.' })
  assignment(@Param('id', ParseUUIDPipe) id: string, @Param('lessonId', ParseUUIDPipe) lessonId: string): Promise<CourseAssignmentForLearner> {
    return this.playback.assignment(userId(), id, lessonId);
  }

  @RequireOpenCell({ module: 'open_progress', level: 'W' })
  @Post('purchases/:id/lessons/:lessonId/assignment/submissions')
  @UseInterceptors(handInFiles())
  @ApiConsumes('multipart/form-data')
  @ApiBody(HAND_IN_BODY)
  @ApiOperation({
    operationId: 'handInNetworkCourseAssignment',
    summary: 'Hand in work for an assignment of a course this learner bought',
    description: 'Kept here, in the open tenant; the seller sees it by the order\'s buyer reference alone. Audited.',
  })
  @ApiCreatedResponse({ type: CourseAssignmentForLearner })
  @ApiUnprocessableEntityResponse({ description: 'Nothing handed in, or what the assignment does not take.' })
  @ApiConflictResponse({ description: 'Already passed.' })
  handIn(@Param('id', ParseUUIDPipe) id: string, @Param('lessonId', ParseUUIDPipe) lessonId: string, @Req() request: Request): Promise<CourseAssignmentForLearner> {
    return this.playback.handInAssignment(userId(), id, lessonId, readHandIn(request));
  }
}

/** A teacher's assignment inbox (S4-API-33): their school's learners and the network's, one list. */
@ApiTags('learning')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'learning/assignments', version: '1' })
export class AssignmentInboxController {
  constructor(private readonly inbox: AssignmentInboxService) {}

  @Get('submissions')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({
    operationId: 'listAssignmentSubmissions',
    summary: 'Handed-in work to review: filtered, sorted and paged, waiting first by default',
    description:
      'A school\'s own learners by name; a network buyer by their order\'s buyer reference alone (C6). ' +
      'The list contract (page, pageSize, q, sort and filters), with counts per filter (S4-PUB-22).',
  })
  @ApiOkResponse({ type: AssignmentInboxPage })
  list(@Query() query: AssignmentInboxQuery): Promise<AssignmentInboxPage> {
    return this.inbox.page(query);
  }

  @Get('submissions/:id')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({ operationId: 'getAssignmentSubmission', summary: 'One piece of work: the brief, the words, the files and any review' })
  @ApiOkResponse({ type: AssignmentSubmissionDetail })
  @ApiNotFoundResponse({ description: 'No such submission, or not this teacher\'s.' })
  detail(@Param('id', ParseUUIDPipe) id: string): Promise<AssignmentSubmissionDetail> {
    return this.inbox.detail(id);
  }

  @Post('submissions/:id/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({
    operationId: 'reviewAssignmentSubmission',
    summary: 'Review work: passed, or needs work with what to change',
    description: 'Once per round. A pass finishes the lesson for the learner. Audited where the work is kept, and here.',
  })
  @ApiOkResponse({ type: AssignmentSubmissionDetail })
  @ApiUnprocessableEntityResponse({ description: '"Needs work" without saying what.' })
  @ApiConflictResponse({ description: 'Already reviewed.' })
  @ApiNotFoundResponse({ description: 'No such submission, or not this teacher\'s.' })
  review(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReviewAssignmentSubmission): Promise<AssignmentSubmissionDetail> {
    return this.inbox.review(id, body);
  }
}
