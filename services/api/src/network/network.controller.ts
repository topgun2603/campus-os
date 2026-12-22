import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { BrandScopeQuery } from '../market/brands.dto';
import { BrandsService } from '../market/brands.service';
import { CourseQuizForLearner, CourseQuizResult, PlaybackGrant, SubmitCourseQuizAttempt, TextLesson } from '../learning/learning.dto';
import { NetworkPlaybackService } from './network-playback.service';
import type { Request } from 'express';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { OpenLearningGuard, RequireOpenCell } from '../open/open.guard';
import { ApiAggregatorResponses } from '../payments/aggregator-responses';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { NetworkPreviewService } from './network-preview.service';
import { NetworkRefundService } from './network-refund.service';
import { NetworkReviewService } from './network-review.service';
import { NetworkStoreService } from './network-store.service';
import {
  NetworkBuy,
  NetworkCatalogueQuery,
  NetworkCheckout,
  NetworkCourse,
  NetworkCourseLessons,
  NetworkListingStatus,
  NetworkPreview,
  NetworkPreviewOpen,
  NetworkProgressResult,
  NetworkProgressSync,
  NetworkPurchase,
  NetworkRefundAsk,
  NetworkRefundDecision,
  NetworkRefundDispute,
  NetworkRefundQuery,
  NetworkRefundRequest,
  NetworkReview,
  NetworkReviewDecision,
  NetworkReviewQuery,
} from './network.dto';

/**
 * A school offering its courses to learners with no school (S3-API-16).
 *
 * A on smart_lms, the cell that prices a course: offering it to strangers is
 * the same decision made bigger.
 */
@ApiTags('learning')
@Controller({ path: 'learning', version: '1' })
export class NetworkListingController {
  constructor(private readonly reviews: NetworkReviewService) {}

  @Get('courses/:id/listing/network')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getCourseNetworkStatus',
    summary: 'Where a course stands with the network review',
  })
  @ApiOkResponse({ type: NetworkListingStatus })
  @ApiNotFoundResponse({ description: 'The course is not for sale.' })
  status(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<NetworkListingStatus> {
    return this.reviews.status(tenantOf(request), id);
  }

  @Post('courses/:id/listing/network')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'smart_lms', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'offerCourseToNetwork',
    summary: 'Offer a course to learners with no school, for Realtime Schools’s review',
    description:
      'The course must be published and on sale, and the school must have a GSTIN for the ' +
      'campus, an active payout account (its KYC done) and an invoice series for this year. ' +
      'Each offer is a new revision; any later change to the lessons or the price takes the ' +
      'course off the network until it is offered and reviewed again.',
  })
  @ApiOkResponse({ type: NetworkListingStatus })
  @ApiNotFoundResponse({ description: 'The course has no listing.' })
  @ApiConflictResponse({ description: 'Already approved.' })
  @ApiUnprocessableEntityResponse({ description: 'Not on sale, or the school lacks a prerequisite.' })
  submit(@Param('id', ParseUUIDPipe) id: string): Promise<NetworkListingStatus> {
    return this.reviews.submit(id);
  }

  @Post('courses/:id/listing/network/withdraw')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'smart_lms', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'withdrawCourseFromNetwork',
    summary: 'Take a course off the network',
    description: 'Learners who bought it keep it.',
  })
  @ApiOkResponse({ type: NetworkListingStatus })
  @ApiConflictResponse({ description: 'The course is not on the network.' })
  withdraw(@Param('id', ParseUUIDPipe) id: string): Promise<NetworkListingStatus> {
    return this.reviews.withdraw(id);
  }
}

/**
 * Our review of what is offered to the network. The console screen is
 * S3-WEB-14.
 *
 * Asked of role_permission in the platform tenant - R on network_review to
 * read the queue, A to decide - rather than of the operator role's name, so
 * the LMS operator who holds the Learn marketplace cells decides reviews and
 * a school support role without them does not (S4-PLT-06, ADR-0025).
 */
@ApiTags('platform')
@Controller({ path: 'platform/network', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class NetworkReviewController {
  constructor(private readonly reviews: NetworkReviewService) {}

  @Get('reviews')
  @RequirePlatformPermission({ module: 'network_review', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'listNetworkReviews', summary: 'Courses offered to the network' })
  @ApiOkResponse({ type: NetworkReview, isArray: true })
  @ApiForbiddenResponse({ description: 'Not on the platform, or without network_review R.' })
  queue(@Query() query: NetworkReviewQuery): Promise<NetworkReview[]> {
    return this.reviews.queue(query);
  }

  @Post('reviews/:id/approve')
  @RequirePlatformPermission({ module: 'network_review', level: 'A' })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'approveNetworkReview',
    summary: 'Approve a course for the network, and list it',
    description: 'Refused if the course changed after it was offered. Repeating it is safe.',
  })
  @ApiOkResponse({ type: NetworkReview })
  @ApiConflictResponse({ description: 'Decided already, or the course changed since.' })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: NetworkReviewDecision,
  ): Promise<NetworkReview> {
    return this.reviews.approve(id, body.note);
  }

  @Post('reviews/:id/reject')
  @RequirePlatformPermission({ module: 'network_review', level: 'A' })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'rejectNetworkReview',
    summary: 'Turn a course down for the network, saying why',
  })
  @ApiOkResponse({ type: NetworkReview })
  @ApiConflictResponse({ description: 'Decided already, or the course changed since.' })
  @ApiUnprocessableEntityResponse({ description: 'No note.' })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: NetworkReviewDecision,
  ): Promise<NetworkReview> {
    return this.reviews.reject(id, body.note);
  }
}

/**
 * A reviewer's preview of a course under review (S3-API-53): that course's
 * lessons and media, read-only, time-boxed, and written into the school's own
 * audit trail with the reviewer's reason. Instead of a whole-school support
 * session.
 *
 * Asked of role_permission in the platform tenant - R on network_review -
 * rather than of a role's name.
 */
@ApiTags('platform')
@Controller({ path: 'platform/network/reviews/:id/preview', version: '1' })
@UseGuards(PlatformPermissionGuard)
@RequirePlatformPermission({ module: 'network_review', level: 'R' })
export class NetworkPreviewController {
  constructor(private readonly previews: NetworkPreviewService) {}

  @Post()
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'openNetworkPreview',
    summary: 'Preview a course under review, with a reason the school will read',
    description:
      'Records the preview in the seller’s tenant, with its audit event, in one transaction, ' +
      'and returns the lessons of the revision under review. Reaches that course and nothing ' +
      'else of the school. Expires on its own; refused once the review is decided or the ' +
      'school withdraws or changes the course.',
  })
  @ApiCreatedResponse({ type: NetworkPreview })
  @ApiForbiddenResponse({ description: 'No R on network_review in the platform tenant.' })
  @ApiNotFoundResponse({ description: 'No such submission.' })
  @ApiConflictResponse({ description: 'Decided, withdrawn, or changed since it was offered.' })
  start(@Param('id', ParseUUIDPipe) id: string, @Body() body: NetworkPreviewOpen): Promise<NetworkPreview> {
    return this.previews.start(id, body);
  }

  @Get()
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getNetworkPreview',
    summary: 'This reviewer’s live preview of a course, with its lessons as they are now',
  })
  @ApiOkResponse({ type: NetworkPreview })
  @ApiConflictResponse({ description: 'Decided, withdrawn, or changed since it was offered.' })
  @ApiResponse({ status: 410, description: 'No live preview: it ran out, or was never opened.' })
  current(@Param('id', ParseUUIDPipe) id: string): Promise<NetworkPreview> {
    return this.previews.current(id);
  }

  @Get('lessons/:lessonId/playback')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getNetworkPreviewPlayback',
    summary: 'A short-lived URL for one lesson of the course being previewed',
    description: 'The library’s usual ten-minute grant. A lesson of any other course is not found.',
  })
  @ApiOkResponse({ type: PlaybackGrant })
  @ApiNotFoundResponse({ description: 'Not a lesson of this course, or nothing to play.' })
  @ApiConflictResponse({ description: 'Decided, withdrawn, changed, or the video is still processing.' })
  @ApiResponse({ status: 410, description: 'The preview has ended.' })
  play(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ): Promise<PlaybackGrant> {
    return this.previews.play(id, lessonId);
  }
}

/**
 * Refund disputes on network purchases: requests outside the promise, which
 * Realtime Schools decides and the seller does not (owner decision C7).
 *
 * Who decides is a cell on the platform tenant's role_permission -
 * network_disputes, R to read the queue and A to decide - not the operator
 * role that opens schools for support.
 */
@ApiTags('platform')
@Controller({ path: 'platform/network', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class NetworkRefundDisputeController {
  constructor(private readonly refunds: NetworkRefundService) {}

  @Get('refunds')
  @RequirePlatformPermission({ module: 'network_disputes', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'listNetworkRefundDisputes', summary: 'Refund disputes, oldest first' })
  @ApiOkResponse({ type: NetworkRefundDispute, isArray: true })
  @ApiForbiddenResponse({ description: 'Not permitted to read refund disputes.' })
  queue(@Query() query: NetworkRefundQuery): Promise<NetworkRefundDispute[]> {
    return this.refunds.disputes(query);
  }

  @Post('refunds/:id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'network_disputes', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'approveNetworkRefundDispute',
    summary: 'Refund a disputed network purchase in full',
    description:
      'Refunded from the seller’s account, as the seller, with a GST credit note against their ' +
      'invoice. Deciding twice is refused.',
  })
  @ApiOkResponse({ type: NetworkRefundDispute })
  @ApiNotFoundResponse({ description: 'No such dispute.' })
  @ApiConflictResponse({ description: 'Decided already.' })
  @ApiForbiddenResponse({ description: 'Not permitted to decide refund disputes.' })
  @ApiAggregatorResponses('refund')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: NetworkRefundDecision,
  ): Promise<NetworkRefundDispute> {
    return this.refunds.approve(id, body.note);
  }

  @Post('refunds/:id/decline')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'network_disputes', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'declineNetworkRefundDispute',
    summary: 'Turn a refund dispute down, saying why',
  })
  @ApiOkResponse({ type: NetworkRefundDispute })
  @ApiNotFoundResponse({ description: 'No such dispute.' })
  @ApiConflictResponse({ description: 'Decided already.' })
  @ApiForbiddenResponse({ description: 'Not permitted to decide refund disputes.' })
  @ApiUnprocessableEntityResponse({ description: 'No note.' })
  decline(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: NetworkRefundDecision,
  ): Promise<NetworkRefundDispute> {
    return this.refunds.decline(id, body.note);
  }
}

/** The network catalogue, for a parent signed into open learning. */
@ApiTags('open learning')
@Controller({ path: 'open', version: '1' })
@UseGuards(OpenLearningGuard)
export class NetworkStoreController {
  constructor(
    private readonly store: NetworkStoreService,
    private readonly playback: NetworkPlaybackService,
    private readonly refunds: NetworkRefundService,
    private readonly brands: BrandsService,
  ) {}

  @RequireOpenCell({ module: 'open_purchases', level: 'W' })
  @Post('purchases/:id/refund')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'askNetworkRefund',
    summary: 'Ask for the money back on a course this parent bought',
    description:
      'Inside the promise the course was sold with - within the refund window of paying, and ' +
      'under the watch limit - it is refunded at once, from the seller, with a GST credit note ' +
      'against their invoice, and the course stops playing. Outside it, the request goes to ' +
      'Realtime Schools to decide, not to the seller. One request per purchase. The reason is kept ' +
      'by Realtime Schools; the seller is never told who asked or why.',
  })
  @ApiCreatedResponse({ type: NetworkRefundRequest })
  @ApiNotFoundResponse({ description: 'No such purchase of this parent’s.' })
  @ApiConflictResponse({ description: 'Already refunded, or a refund was already asked for.' })
  @ApiUnprocessableEntityResponse({ description: 'Never paid for.' })
  @ApiAggregatorResponses('refund')
  askRefund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: NetworkRefundAsk,
  ): Promise<NetworkRefundRequest> {
    return this.refunds.ask(userId(), id, body.reason);
  }

  @RequireOpenCell({ module: 'open_purchases', level: 'R' })
  @Get('purchases/:id/refund')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getNetworkRefund',
    summary: 'Where this parent’s refund request on a purchase stands',
  })
  @ApiOkResponse({ type: NetworkRefundRequest })
  @ApiNotFoundResponse({ description: 'No such purchase of this parent’s, or no refund asked for.' })
  refund(@Param('id', ParseUUIDPipe) id: string): Promise<NetworkRefundRequest> {
    return this.refunds.mine(userId(), id);
  }

  @RequireOpenCell({ module: 'open_catalogue', level: 'R' })
  @Get('courses')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listNetworkCourses',
    summary: 'Courses on sale to learners with no school',
    description: 'Every one has been reviewed by Realtime Schools. Prices include GST in totalPaise.',
  })
  @ApiOkResponse({ type: NetworkCourse, isArray: true })
  async catalogue(@Query() query: NetworkCatalogueQuery): Promise<NetworkCourse[]> {
    return this.store.catalogue(userId(), query, await this.brands.scope(query.brand));
  }

  @RequireOpenCell({ module: 'open_catalogue', level: 'R' })
  @Get('courses/:id')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getNetworkCourse', summary: 'One course in the network catalogue' })
  @ApiOkResponse({ type: NetworkCourse })
  @ApiNotFoundResponse({ description: 'No such course.' })
  async course(@Param('id', ParseUUIDPipe) id: string, @Query() scope: BrandScopeQuery): Promise<NetworkCourse> {
    return this.store.course(userId(), id, await this.brands.scope(scope.brand));
  }

  @RequireOpenCell({ module: 'open_purchases', level: 'W' })
  @Post('courses/:id/purchases')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'buyNetworkCourse',
    summary: 'Buy a course from the network catalogue',
    description:
      'Opens the order with the seller, who is the supplier on the tax invoice, and returns the ' +
      'checkout. The seller is told a number and the billing state, never who is buying. Paid ' +
      'only when the aggregator confirms it.',
  })
  @ApiCreatedResponse({ type: NetworkCheckout })
  @ApiNotFoundResponse({ description: 'No such course, or no such child in this family.' })
  @ApiConflictResponse({ description: 'Already bought.' })
  @ApiUnprocessableEntityResponse({
    description: 'Being reviewed again after a change, or the seller cannot sell right now.',
  })
  @ApiAggregatorResponses('order')
  buy(@Param('id', ParseUUIDPipe) id: string, @Body() body: NetworkBuy): Promise<NetworkCheckout> {
    return this.store.buy(userId(), id, body);
  }

  @RequireOpenCell({ module: 'open_purchases', level: 'R' })
  @Get('purchases')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listNetworkPurchases',
    summary: 'Courses this parent bought from the network',
    description:
      'Brought up to date with each seller first. A paid course stays theirs if the seller ' +
      'withdraws it or leaves; refundable says whether the refund policy alone covers it now.',
  })
  @ApiOkResponse({ type: NetworkPurchase, isArray: true })
  mine(): Promise<NetworkPurchase[]> {
    return this.store.mine(userId());
  }

  @RequireOpenCell({ module: 'open_progress', level: 'R' })
  @Get('purchases/:id/lessons')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listNetworkLessons',
    summary: 'The lessons of a course this parent bought, with how far they got',
    description:
      'Read through the live seat at the seller, so a refund there is a refund here. Kept when ' +
      'the seller withdraws the course or leaves. Progress is kept by Realtime Schools, never by the seller.',
  })
  @ApiOkResponse({ type: NetworkCourseLessons })
  @ApiNotFoundResponse({ description: 'No such purchase of this parent’s.' })
  @ApiResponse({ status: 402, description: 'Not paid yet, or refunded.' })
  lessons(@Param('id', ParseUUIDPipe) id: string): Promise<NetworkCourseLessons> {
    return this.playback.lessons(userId(), id);
  }

  @RequireOpenCell({ module: 'open_progress', level: 'R' })
  @Get('purchases/:id/lessons/:lessonId/playback')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getNetworkPlaybackGrant',
    summary: 'A short-lived URL for one lesson of a course this parent bought',
    description:
      'The same ten-minute grant as the library’s, for the seller’s media. A player that gets ' +
      'a 403 mid-lesson should ask again rather than stop.',
  })
  @ApiOkResponse({ type: PlaybackGrant })
  @ApiNotFoundResponse({ description: 'No such purchase, no such lesson in it, or nothing to play.' })
  @ApiConflictResponse({ description: 'The video is still being processed.' })
  @ApiResponse({ status: 402, description: 'Not paid yet, or refunded.' })
  play(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ): Promise<PlaybackGrant> {
    return this.playback.play(userId(), id, lessonId);
  }

  @RequireOpenCell({ module: 'open_progress', level: 'R' })
  @Get('purchases/:id/lessons/:lessonId/quiz')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getNetworkCourseQuiz',
    summary: 'A quiz of a course this learner bought: its questions without the key, and their attempts',
  })
  @ApiOkResponse({ type: CourseQuizForLearner })
  @ApiNotFoundResponse({ description: 'No such purchase, no such quiz in it, or nobody has written it yet.' })
  @ApiResponse({ status: 402, description: 'Not paid yet, or refunded.' })
  quiz(@Param('id', ParseUUIDPipe) id: string, @Param('lessonId', ParseUUIDPipe) lessonId: string): Promise<CourseQuizForLearner> {
    return this.playback.quiz(userId(), id, lessonId);
  }

  @RequireOpenCell({ module: 'open_progress', level: 'W' })
  @Post('purchases/:id/lessons/:lessonId/quiz/attempts')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'submitNetworkCourseQuizAttempt',
    summary: 'Hand in an attempt at a quiz of a course this learner bought',
    description:
      'Marked against the seller’s key and kept here, in the open tenant. A replay with the same key is the same ' +
      'attempt. The first pass finishes the lesson. Audited.',
  })
  @ApiOkResponse({ type: CourseQuizResult })
  @ApiConflictResponse({ description: 'Every attempt the quiz allows has been used.' })
  @ApiResponse({ status: 402, description: 'Not paid yet, or refunded.' })
  submitQuiz(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() body: SubmitCourseQuizAttempt,
  ): Promise<CourseQuizResult> {
    return this.playback.submitQuiz(userId(), id, lessonId, body);
  }

  @RequireOpenCell({ module: 'open_progress', level: 'R' })
  @Get('purchases/:id/lessons/:lessonId/text')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getNetworkTextLesson',
    summary: 'A text lesson of a course this learner bought: its body, and links to its pictures',
  })
  @ApiOkResponse({ type: TextLesson })
  @ApiNotFoundResponse({ description: 'No such purchase, or no such text lesson in it.' })
  @ApiResponse({ status: 402, description: 'Not paid yet, or refunded.' })
  text(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ): Promise<TextLesson> {
    return this.playback.text(userId(), id, lessonId);
  }

  @RequireOpenCell({ module: 'open_progress', level: 'W' })
  @Post('purchases/:id/progress')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncNetworkProgress',
    summary: 'Watch progress for a course this parent bought, from a device that may have been offline',
    description:
      'Idempotent and clamping, like the school’s own sync: one row per lesson, positions never ' +
      'rewind, finished stays finished. A lesson no longer in the course is dropped. Returns the ' +
      'share of the course watched, which the refund promise reads and which only rises. Kept by ' +
      'Realtime Schools; the seller is never told.',
  })
  @ApiOkResponse({ type: NetworkProgressResult })
  @ApiBadRequestResponse({ description: 'The same lesson twice in one batch.' })
  @ApiNotFoundResponse({ description: 'No such purchase of this parent’s.' })
  @ApiResponse({ status: 402, description: 'Not paid yet, or refunded.' })
  progress(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: NetworkProgressSync,
  ): Promise<NetworkProgressResult> {
    return this.playback.record(userId(), id, body);
  }
}

function tenantOf(request: Request): string {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return context.tenantId;
}

function userId(): string {
  const id = currentContext()?.userId;
  if (!id) throw new UnauthorizedException('Sign-in required.');
  return id;
}
