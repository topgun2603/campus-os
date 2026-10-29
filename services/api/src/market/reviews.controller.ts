import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { OpenLearningGuard, RequireOpenCell } from '../open/open.guard';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import {
  CreatorReview,
  CreatorReviewPage,
  CreatorReviewQuery,
  HideReviewDto,
  MyReview,
  OwnReview,
  PlatformReview,
  PlatformReviewPage,
  PlatformReviewQuery,
  ReplyToReviewDto,
  WriteReviewDto,
} from './reviews.dto';
import { ReviewsService } from './reviews.service';

/** A buyer's own review of a course they hold, on their purchase (S4-API-34). */
@ApiTags('open learning')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'open/purchases/:purchaseId/review', version: '1' })
@UseGuards(OpenLearningGuard)
export class PurchaseReviewController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @RequireOpenCell({ module: 'open_purchases', level: 'R' })
  @ApiOperation({
    operationId: 'getMyCourseReview',
    summary: 'This purchase’s review, if written, and whether one may be',
  })
  @ApiOkResponse({ type: MyReview })
  @ApiNotFoundResponse({ description: 'No such purchase of this account.' })
  mine(@Param('purchaseId', ParseUUIDPipe) purchaseId: string): Promise<MyReview> {
    return this.reviews.mine(purchaseId);
  }

  @Put()
  @RequireOpenCell({ module: 'open_purchases', level: 'W' })
  @ApiOperation({
    operationId: 'writeCourseReview',
    summary: 'Rate the course: write the review, or change it',
    description: 'One per purchase. Changing it keeps the creator’s reply and marks it edited.',
  })
  @ApiOkResponse({ type: OwnReview })
  @ApiNotFoundResponse({ description: 'No such purchase of this account.' })
  @ApiConflictResponse({ description: 'The purchase was refunded.' })
  write(
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
    @Body() body: WriteReviewDto,
  ): Promise<OwnReview> {
    return this.reviews.write(purchaseId, body);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireOpenCell({ module: 'open_purchases', level: 'W' })
  @ApiOperation({ operationId: 'removeCourseReview', summary: 'Take the review down' })
  @ApiNoContentResponse({ description: 'Removed.' })
  @ApiNotFoundResponse({ description: 'No such purchase, or no review on it.' })
  async remove(@Param('purchaseId', ParseUUIDPipe) purchaseId: string): Promise<void> {
    await this.reviews.remove(purchaseId);
  }
}

/** The creator's reviews across their courses, and their replies. */
@ApiTags('creator')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'creator/reviews', version: '1' })
export class CreatorReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({
    operationId: 'listCreatorReviews',
    summary: 'Reviews of the creator’s courses: filtered, paged, with counts per filter',
    description: 'Hidden ones too, marked. The writer is shown by first name only, as on the course page.',
  })
  @ApiOkResponse({ type: CreatorReviewPage })
  @ApiForbiddenResponse({ description: 'No creator_profile cell: not signed in to a creator tenant.' })
  list(@Query() query: CreatorReviewQuery): Promise<CreatorReviewPage> {
    return this.reviews.forCreator(query);
  }

  @Put(':id/reply')
  @RequirePermission({ module: 'creator_profile', level: 'A' })
  @ApiOperation({
    operationId: 'replyToCourseReview',
    summary: 'Reply to a review in public, or change the reply',
  })
  @ApiOkResponse({ type: CreatorReview })
  @ApiNotFoundResponse({ description: 'No such review of this creator’s courses.' })
  reply(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReplyToReviewDto): Promise<CreatorReview> {
    return this.reviews.reply(id, body);
  }
}

/** Every review, for the platform to hide one, on the market_moderation cell. */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/market/reviews', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @RequirePlatformPermission({ module: 'market_moderation', level: 'R' })
  @ApiOperation({ operationId: 'listPlatformReviews', summary: 'Every course review: filtered, paged, counted' })
  @ApiOkResponse({ type: PlatformReviewPage })
  @ApiForbiddenResponse({ description: 'No R on market_moderation in the platform tenant.' })
  list(@Query() query: PlatformReviewQuery): Promise<PlatformReviewPage> {
    return this.reviews.forPlatform(query);
  }

  @Post(':id/hide')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiOperation({
    operationId: 'hideCourseReview',
    summary: 'Hide a review with a reason: it leaves the course page and the average',
  })
  @ApiOkResponse({ type: PlatformReview })
  @ApiNotFoundResponse({ description: 'No such review.' })
  @ApiConflictResponse({ description: 'Hidden already.' })
  hide(@Param('id', ParseUUIDPipe) id: string, @Body() body: HideReviewDto): Promise<PlatformReview> {
    return this.reviews.hide(id, body);
  }

  @Post(':id/show')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiOperation({ operationId: 'showCourseReview', summary: 'Show a hidden review again' })
  @ApiOkResponse({ type: PlatformReview })
  @ApiNotFoundResponse({ description: 'No such review.' })
  @ApiConflictResponse({ description: 'Not hidden.' })
  show(@Param('id', ParseUUIDPipe) id: string): Promise<PlatformReview> {
    return this.reviews.show(id);
  }
}
