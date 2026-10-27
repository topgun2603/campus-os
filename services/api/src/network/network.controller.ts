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
import { PlaybackGrant } from '../learning/learning.dto';
import { NetworkPlaybackService } from './network-playback.service';
import type { Request } from 'express';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { OpenLearningGuard } from '../open/open.guard';
import { ApiAggregatorResponses } from '../payments/aggregator-responses';
import { PlatformGuard } from '../platform/platform.guard';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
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
    summary: 'Offer a course to learners with no school, for AI School’s review',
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
 * Our review of what is offered to the network: platform operators, as for
 * support sessions. The console screen is S3-WEB-14.
 */
@ApiTags('platform')
@Controller({ path: 'platform/network', version: '1' })
@UseGuards(PlatformGuard)
export class NetworkReviewController {
  constructor(private readonly reviews: NetworkReviewService) {}

  @Get('reviews')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'listNetworkReviews', summary: 'Courses offered to the network' })
  @ApiOkResponse({ type: NetworkReview, isArray: true })
  @ApiForbiddenResponse({ description: 'Not a platform operator.' })
  queue(@Query() query: NetworkReviewQuery): Promise<NetworkReview[]> {
    return this.reviews.queue(query);
  }

  @Post('reviews/:id/approve')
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
 * Refund disputes on network purchases: requests outside the promise, which
 * AI School decides and the seller does not (owner decision C7).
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
  ) {}

  @Post('purchases/:id/refund')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'askNetworkRefund',
    summary: 'Ask for the money back on a course this parent bought',
    description:
      'Inside the promise the course was sold with - within the refund window of paying, and ' +
      'under the watch limit - it is refunded at once, from the seller, with a GST credit note ' +
      'against their invoice, and the course stops playing. Outside it, the request goes to ' +
      'AI School to decide, not to the seller. One request per purchase. The reason is kept ' +
      'by AI School; the seller is never told who asked or why.',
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

  @Get('courses')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listNetworkCourses',
    summary: 'Courses on sale to learners with no school',
    description: 'Every one has been reviewed by AI School. Prices include GST in totalPaise.',
  })
  @ApiOkResponse({ type: NetworkCourse, isArray: true })
  catalogue(@Query() query: NetworkCatalogueQuery): Promise<NetworkCourse[]> {
    return this.store.catalogue(userId(), query);
  }

  @Get('courses/:id')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getNetworkCourse', summary: 'One course in the network catalogue' })
  @ApiOkResponse({ type: NetworkCourse })
  @ApiNotFoundResponse({ description: 'No such course.' })
  course(@Param('id', ParseUUIDPipe) id: string): Promise<NetworkCourse> {
    return this.store.course(userId(), id);
  }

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

  @Get('purchases/:id/lessons')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listNetworkLessons',
    summary: 'The lessons of a course this parent bought, with how far they got',
    description:
      'Read through the live seat at the seller, so a refund there is a refund here. Kept when ' +
      'the seller withdraws the course or leaves. Progress is kept by AI School, never by the seller.',
  })
  @ApiOkResponse({ type: NetworkCourseLessons })
  @ApiNotFoundResponse({ description: 'No such purchase of this parent’s.' })
  @ApiResponse({ status: 402, description: 'Not paid yet, or refunded.' })
  lessons(@Param('id', ParseUUIDPipe) id: string): Promise<NetworkCourseLessons> {
    return this.playback.lessons(userId(), id);
  }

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
      'AI School; the seller is never told.',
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
