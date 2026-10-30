import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { OpenLearningGuard, RequireOpenCell } from '../open/open.guard';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import {
  AskDoubtDto,
  CommentOnDoubtDto,
  CreatorDoubtPage,
  CreatorDoubtQuery,
  DoubtPage,
  DoubtQuery,
  DoubtReportPage,
  DoubtReportQuery,
  DoubtThread,
  HideDoubtDto,
  MarkAnswerDto,
  ReportDoubtDto,
} from './doubts.dto';
import { DoubtsService } from './doubts.service';

/** A buyer's doubts on a course they hold (S4-API-35), on their purchase, behind open_discussion. */
@ApiTags('open learning')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'open/purchases/:purchaseId/doubts', version: '1' })
@UseGuards(OpenLearningGuard)
export class PurchaseDoubtsController {
  constructor(private readonly doubts: DoubtsService) {}

  @Get()
  @RequireOpenCell({ module: 'open_discussion', level: 'R' })
  @ApiOperation({
    operationId: 'listCourseDoubts',
    summary: 'The course’s doubts: by lesson, answered or not, mine; searched, sorted, paged',
    description: 'Every buyer of the course sees every doubt on it, and their own even when hidden.',
  })
  @ApiOkResponse({ type: DoubtPage })
  @ApiNotFoundResponse({ description: 'No such paid purchase of this account.' })
  list(@Param('purchaseId', ParseUUIDPipe) purchaseId: string, @Query() query: DoubtQuery): Promise<DoubtPage> {
    return this.doubts.list(purchaseId, query);
  }

  @Post()
  @RequireOpenCell({ module: 'open_discussion', level: 'W' })
  @ApiOperation({
    operationId: 'askCourseDoubt',
    summary: 'Ask a doubt on the course, or about one of its lessons',
    description: 'Replayed under the same idempotency key, it answers the doubt the first one made.',
  })
  @ApiCreatedResponse({ type: DoubtThread })
  @ApiNotFoundResponse({ description: 'No such paid purchase, or the lesson is not in this course.' })
  ask(@Param('purchaseId', ParseUUIDPipe) purchaseId: string, @Body() body: AskDoubtDto): Promise<DoubtThread> {
    return this.doubts.ask(purchaseId, body);
  }

  @Get(':id')
  @RequireOpenCell({ module: 'open_discussion', level: 'R' })
  @ApiOperation({ operationId: 'getCourseDoubt', summary: 'One doubt and its comments, oldest first' })
  @ApiOkResponse({ type: DoubtThread })
  @ApiNotFoundResponse({ description: 'No such doubt on this course.' })
  thread(@Param('purchaseId', ParseUUIDPipe) purchaseId: string, @Param('id', ParseUUIDPipe) id: string): Promise<DoubtThread> {
    return this.doubts.thread(purchaseId, id);
  }

  @Post(':id/comments')
  @RequireOpenCell({ module: 'open_discussion', level: 'W' })
  @ApiOperation({ operationId: 'commentOnCourseDoubt', summary: 'Comment on a doubt' })
  @ApiCreatedResponse({ type: DoubtThread })
  @ApiNotFoundResponse({ description: 'No such doubt on this course.' })
  @ApiConflictResponse({ description: 'The doubt was taken down.' })
  comment(
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CommentOnDoubtDto,
  ): Promise<DoubtThread> {
    return this.doubts.comment(purchaseId, id, body);
  }

  @Post(':id/answer')
  @HttpCode(HttpStatus.OK)
  @RequireOpenCell({ module: 'open_discussion', level: 'W' })
  @ApiOperation({ operationId: 'markCourseDoubtAnswer', summary: 'The asker marks the comment that answered it, or takes the mark off' })
  @ApiOkResponse({ type: DoubtThread })
  @ApiForbiddenResponse({ description: 'Not the asker.' })
  answer(
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: MarkAnswerDto,
  ): Promise<DoubtThread> {
    return this.doubts.markAnswer(purchaseId, id, body);
  }

  @Post(':id/reports')
  @RequireOpenCell({ module: 'open_discussion', level: 'W' })
  @ApiOperation({ operationId: 'reportCourseDoubt', summary: 'Report a doubt, or a comment in it, to the platform' })
  @ApiCreatedResponse({ description: 'Received.' })
  @ApiConflictResponse({ description: 'Reported by this person already.' })
  report(
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReportDoubtDto,
  ): Promise<{ id: string; status: 'open' }> {
    return this.doubts.report(purchaseId, id, body);
  }
}

/** The creator's doubts across their courses: read, comment, mark the answer. */
@ApiTags('creator')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'creator/doubts', version: '1' })
export class CreatorDoubtsController {
  constructor(private readonly doubts: DoubtsService) {}

  @Get()
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({
    operationId: 'listCreatorDoubts',
    summary: 'Doubts on the creator’s courses: by course, lesson, answered, dates; searched, sorted, paged',
  })
  @ApiOkResponse({ type: CreatorDoubtPage })
  @ApiForbiddenResponse({ description: 'No creator_profile cell: not signed in to a creator tenant.' })
  list(@Query() query: CreatorDoubtQuery): Promise<CreatorDoubtPage> {
    return this.doubts.forCreator(query);
  }

  @Get(':id')
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({ operationId: 'getCreatorDoubt', summary: 'One doubt on the creator’s course, with its comments' })
  @ApiOkResponse({ type: DoubtThread })
  @ApiNotFoundResponse({ description: 'No such doubt on this creator’s courses.' })
  thread(@Param('id', ParseUUIDPipe) id: string): Promise<DoubtThread> {
    return this.doubts.creatorThread(id);
  }

  @Post(':id/comments')
  @RequirePermission({ module: 'creator_profile', level: 'A' })
  @ApiOperation({ operationId: 'commentOnCreatorDoubt', summary: 'Answer in the thread, marked as the teacher' })
  @ApiCreatedResponse({ type: DoubtThread })
  @ApiNotFoundResponse({ description: 'No such doubt on this creator’s courses.' })
  comment(@Param('id', ParseUUIDPipe) id: string, @Body() body: CommentOnDoubtDto): Promise<DoubtThread> {
    return this.doubts.creatorComment(id, body);
  }

  @Post(':id/answer')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'creator_profile', level: 'A' })
  @ApiOperation({ operationId: 'markCreatorDoubtAnswer', summary: 'Mark the comment that answered it, or take the mark off' })
  @ApiOkResponse({ type: DoubtThread })
  answer(@Param('id', ParseUUIDPipe) id: string, @Body() body: MarkAnswerDto): Promise<DoubtThread> {
    return this.doubts.creatorMarkAnswer(id, body);
  }
}

/** Reported doubts and comments, for the platform's flagged-content queue. */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/market', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformDoubtsController {
  constructor(private readonly doubts: DoubtsService) {}

  @Get('doubt-reports')
  @RequirePlatformPermission({ module: 'market_moderation', level: 'R' })
  @ApiOperation({ operationId: 'listDoubtReports', summary: 'Reported doubts and comments, oldest first, paged' })
  @ApiOkResponse({ type: DoubtReportPage })
  reports(@Query() query: DoubtReportQuery): Promise<DoubtReportPage> {
    return this.doubts.reports(query);
  }

  @Post('doubt-reports/:id/dismiss')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiOperation({ operationId: 'dismissDoubtReport', summary: 'Dismiss a report, with a reason' })
  dismiss(@Param('id', ParseUUIDPipe) id: string, @Body() body: HideDoubtDto): Promise<{ status: 'dismissed' }> {
    return this.doubts.dismissReport(id, body);
  }

  @Post('doubts/:id/hide')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiOperation({ operationId: 'hideDoubt', summary: 'Take a doubt down, with a reason; its open reports are actioned' })
  hide(@Param('id', ParseUUIDPipe) id: string, @Body() body: HideDoubtDto): Promise<{ hidden: true }> {
    return this.doubts.hide(id, null, body);
  }

  @Post('doubts/:id/comments/:commentId/hide')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiOperation({ operationId: 'hideDoubtComment', summary: 'Take one comment down, with a reason' })
  hideComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @Body() body: HideDoubtDto,
  ): Promise<{ hidden: true }> {
    return this.doubts.hide(id, commentId, body);
  }
}
