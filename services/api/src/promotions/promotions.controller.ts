import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { PromotionsService } from './promotions.service';
import {
  PromotionBoard,
  PromotionBoardQuery,
  PromotionChildrenPage,
  PromotionChildrenQuery,
  PromotionMoveBody,
  PromotionPlanBody,
  PromotionPreview,
  PromotionResult,
} from './promotions.dto';

/**
 * Moving a whole class into next year (S4-WEB-46).
 *
 * All of it is student_records W, reads included: this is a tool for moving
 * children, and whoever cannot move one by hand has no business with it.
 */
const WRITE = { module: 'student_records', level: 'W' } as const;

@ApiTags('promotions')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'promotions', version: '1' })
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }

  @Get()
  @RequirePermission(WRITE)
  @ApiOperation({
    operationId: 'getPromotionBoard',
    summary: 'This year’s classes and sections, next year’s, and how many children have moved',
    description: 'Only the sections this person reaches. year is the one closing, as 2026-27.',
  })
  @ApiOkResponse({ type: PromotionBoard })
  @ApiForbiddenResponse({ description: 'No write access to student records.' })
  board(@Query() query: PromotionBoardQuery, @Req() request: Request): Promise<PromotionBoard> {
    const { tenantId, userId } = this.caller(request);
    return this.promotions.board(tenantId, userId, query.year);
  }

  @Get('classes/:classId/children')
  @RequirePermission(WRITE)
  @ApiOperation({
    operationId: 'listPromotionChildren',
    summary: 'The enrolled children of one class, a page at a time, with what each owes',
    description: 'Fee figures only for someone who may read fees; everyone else gets null.',
  })
  @ApiOkResponse({ type: PromotionChildrenPage })
  @ApiForbiddenResponse({ description: 'No write access to student records.' })
  @ApiNotFoundResponse({ description: 'No such class within reach. Another school’s class is answered the same way.' })
  children(
    @Param('classId', ParseUUIDPipe) classId: string,
    @Query() query: PromotionChildrenQuery,
    @Req() request: Request,
  ): Promise<PromotionChildrenPage> {
    const { tenantId, userId } = this.caller(request);
    return this.promotions.children(tenantId, userId, classId, query);
  }

  @Post('preview')
  @HttpCode(200)
  @RequirePermission(WRITE)
  @ApiOperation({
    operationId: 'previewPromotion',
    summary: 'Who would move where, who stays and why, and whether the seats are there',
    description: 'Writes nothing. The fingerprint it returns goes back with the move.',
  })
  @ApiOkResponse({ type: PromotionPreview })
  @ApiForbiddenResponse({ description: 'No write access, or a section is outside this person’s reach.' })
  @ApiNotFoundResponse({ description: 'No such class within reach.' })
  @ApiUnprocessableEntityResponse({
    description: 'A target that is not of next year, on another campus or retired; a child held back who is not in the class.',
  })
  preview(@Body() body: PromotionPlanBody, @Req() request: Request): Promise<PromotionPreview> {
    const { tenantId, userId } = this.caller(request);
    return this.promotions.preview(tenantId, userId, body);
  }

  @Post()
  @HttpCode(200)
  @RequirePermission(WRITE)
  @ApiOperation({
    operationId: 'promoteClass',
    summary: 'Move the class in one transaction, with the trail, or move nobody',
  })
  @ApiOkResponse({ type: PromotionResult })
  @ApiForbiddenResponse({ description: 'No write access, or a section is outside this person’s reach.' })
  @ApiNotFoundResponse({ description: 'No such class within reach.' })
  @ApiConflictResponse({ description: 'The children who would move are not the ones previewed. Nothing was moved.' })
  @ApiUnprocessableEntityResponse({ description: 'As the preview; also a target with too few seats, or nobody to move. Nothing was moved.' })
  move(@Body() body: PromotionMoveBody, @Req() request: Request): Promise<PromotionResult> {
    const { tenantId, userId } = this.caller(request);
    return this.promotions.move(tenantId, userId, body);
  }
}
