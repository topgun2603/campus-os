import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ApiAggregatorResponses } from '../payments/aggregator-responses';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { PurchasesService } from './purchases.service';
import {
  BuyCourse,
  BuyCourseForRoom,
  CourseCheckout,
  CourseEntitlement,
  CourseListing,
  CoursePurchase,
  CourseSaleQuery,
  CourseSaleReport,
  RefundCoursePurchase,
  SetCourseListing,
} from './purchases.dto';

/**
 * Courses that can be bought: the price, the purchase, the refund, the sales.
 *
 * The money moves through the payments module - the same order, webhook and
 * reconciliation a fee uses - and is confirmed only by the aggregator's
 * signed webhook. Nothing on this controller marks anything paid.
 */
@ApiTags('learning')
@Controller({ path: 'learning', version: '1' })
export class PurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  @Get('courses/:id/listing')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getCourseListing',
    summary: 'What a course costs',
    description: 'The price of one seat before and after GST, and who made it.',
  })
  @ApiOkResponse({ type: CourseListing })
  @ApiNotFoundResponse({ description: 'The course is not for sale.' })
  listing(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<CourseListing> {
    const { tenantId } = caller(request);
    return this.purchases.listing(tenantId, id);
  }

  @Put('courses/:id/listing')
  /*
   * A, like publishing. Putting a price on a playlist is putting it in front
   * of families with a bill attached, and the creator's share is a promise of
   * the school's money.
   */
  @RequirePermission({ module: 'smart_lms', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setCourseListing',
    summary: 'Price a course, or take it off sale',
    description:
      'The price is the taxable value of one seat; GST is added on top at the rate given, ' +
      'and the SAC code goes on every invoice. The creator must author LMS content here, and ' +
      'their share is of the taxable value, never of the tax. A course must be published and ' +
      'hold at least one premium lesson to go on sale. Orders already opened keep the terms ' +
      'they were opened at.',
  })
  @ApiOkResponse({ type: CourseListing })
  @ApiNotFoundResponse({ description: 'No such course.' })
  @ApiUnprocessableEntityResponse({
    description: 'Not published, nothing premium in it, or the creator is not an author.',
  })
  setListing(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetCourseListing,
    @Req() request: Request,
  ): Promise<CourseListing> {
    const { tenantId } = caller(request);
    return this.purchases.setListing(tenantId, id, body);
  }

  @Post('purchases')
  /*
   * W on course_purchases, a cell of its own (S3-API-20). It was R on the
   * LMS, which a pupil holds to open the catalogue and play a lesson - so a
   * child with their own login could open an order on themselves. The owner's
   * rule is that only a guardian or staff starts a purchase. That is a cell
   * the parent and staff presets hold and the pupil preset does not, never a
   * test of who the caller is: a school that takes it off the parent row
   * stops parents too, and one that gives it to a pupil role has decided to.
   */
  @RequirePermission({
    module: 'course_purchases',
    level: 'W',
    // The child the seat is for, when there is one. A guardian reaches their
    // own; a class teacher their section's. Absent, the seat is the buyer's.
    row: { kind: 'student', from: 'body', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'buyCourse',
    summary: 'Buy one seat on a course',
    description:
      'For a child the caller reaches, or for the caller themselves. Opens the order and the ' +
      'aggregator order in one transaction and returns what a checkout needs. The amount is ' +
      'the listing’s, never the caller’s. Nothing is granted until the aggregator’s signed ' +
      'webhook confirms the capture; that is also when the tax invoice is numbered. Needs W ' +
      'on course_purchases, which the guardian and staff presets hold and the pupil preset ' +
      'does not: a child does not start a purchase, for themselves or anybody else.',
  })
  @ApiCreatedResponse({ type: CourseCheckout })
  @ApiAggregatorResponses('order')
  @ApiForbiddenResponse({
    description: 'The caller may not start a purchase, or the child is outside their reach.',
  })
  @ApiConflictResponse({ description: 'The seat is already held.' })
  @ApiUnprocessableEntityResponse({
    description: 'Not for sale, or the campus has no invoice series for this financial year.',
  })
  buy(@Body() body: BuyCourse, @Req() request: Request): Promise<CourseCheckout> {
    const { tenantId, userId } = caller(request);
    return this.purchases.buy(tenantId, userId, body);
  }

  @Post('purchases/rooms')
  /*
   * A on the LMS, and reach on the room inside the service: the guard checks
   * one student and a section is forty. The seats are the room's children
   * on the day, minus anybody who already holds the course.
   */
  @RequirePermission({ module: 'smart_lms', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'buyCourseForRoom',
    summary: 'Buy a seat for every child in a section or class',
    description:
      'The school buying for a room it reaches. One order, priced per seat, with one ' +
      'entitlement per child granted when it is paid. The children are fixed on the order: ' +
      'a child moved into the section later is not covered by money paid for the ones who ' +
      'were there.',
  })
  @ApiCreatedResponse({ type: CourseCheckout })
  @ApiAggregatorResponses('order')
  @ApiBadRequestResponse({ description: 'Neither or both of a section and a class.' })
  @ApiForbiddenResponse({ description: 'The room is outside the caller’s reach.' })
  @ApiConflictResponse({ description: 'Everybody in it already has the course.' })
  buyForRoom(@Body() body: BuyCourseForRoom, @Req() request: Request): Promise<CourseCheckout> {
    const { tenantId, userId } = caller(request);
    return this.purchases.buyForRoom(tenantId, userId, body);
  }

  @Get('purchases')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'listMyCoursePurchases', summary: 'What I have bought' })
  @ApiOkResponse({ type: [CoursePurchase] })
  mine(@Req() request: Request): Promise<CoursePurchase[]> {
    const { tenantId, userId } = caller(request);
    return this.purchases.mine(tenantId, userId);
  }

  @Get('purchases/:id')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getCoursePurchase',
    summary: 'One purchase',
    description:
      'For the person who made it, or finance: R on invoicing_payments through a grant ' +
      'with no scope - a guardian’s R, narrowed to their own children, is not finance. ' +
      'A checkout polls this after the aggregator’s screen closes: paid means the webhook has arrived.',
  })
  @ApiOkResponse({ type: CoursePurchase })
  @ApiNotFoundResponse({ description: 'No such purchase that this person may see.' })
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<CoursePurchase> {
    const { tenantId, userId } = caller(request);
    return this.purchases.get(tenantId, userId, id);
  }

  @Post('purchases/:id/refund')
  // A, on the money module. Returning a payment is a finance decision, not a
  // teaching one, and it is the same level that reconciles payments.
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'refundCoursePurchase',
    summary: 'Refund a purchase and take its seats back',
    description:
      'Asks the aggregator to return the whole amount first; only once it agrees is the ' +
      'payment marked refunded, every seat the order granted revoked and the creator’s share ' +
      'reversed - in one commit. If the aggregator refuses, nothing changes. The reason is ' +
      'required and goes on the audit trail.',
  })
  @ApiCreatedResponse({ type: CoursePurchase })
  @ApiConflictResponse({ description: 'Not paid, or already refunded.' })
  @ApiBadGatewayResponse({ description: 'The aggregator refused the refund; nothing changed.' })
  @ApiServiceUnavailableResponse({
    description:
      'The aggregator did not answer within the deadline. Nothing changed here; whether the ' +
      'refund went through is settled by the aggregator’s own notice. Check before trying again.',
  })
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RefundCoursePurchase,
    @Req() request: Request,
  ): Promise<CoursePurchase> {
    const { tenantId, userId } = caller(request);
    return this.purchases.refund(tenantId, userId, id, body);
  }

  @Get('sales')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listCourseSales',
    summary: 'Sales, and each one’s split',
    description:
      'Finance (R on invoicing_payments through a grant with no scope) sees every sale on its ' +
      'campuses; anybody else, a guardian included, sees the sales they are the ' +
      'creator of. Each carries the creator’s and the school’s share to the paisa and where ' +
      'the creator’s share is: held by the aggregator, owed by the school once settled, or ' +
      'reversed by a refund. The school pays its creators outside the payment rail (ADR-0009).',
  })
  @ApiOkResponse({ type: CourseSaleReport })
  sales(@Query() query: CourseSaleQuery, @Req() request: Request): Promise<CourseSaleReport> {
    const { tenantId, userId } = caller(request);
    return this.purchases.sales(tenantId, userId, query);
  }

  @Get('entitlements')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listCourseEntitlements',
    summary: 'The paid courses I, or my children, hold',
  })
  @ApiOkResponse({ type: [CourseEntitlement] })
  entitlements(@Req() request: Request): Promise<CourseEntitlement[]> {
    const { tenantId, userId } = caller(request);
    return this.purchases.entitlements(tenantId, userId);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
