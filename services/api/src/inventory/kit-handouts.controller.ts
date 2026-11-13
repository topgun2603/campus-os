import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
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
import type { Request, Response } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { KitHandoutsService } from './kit-handouts.service';
import { KitParams } from './kits.dto';
import {
  BulkHandoutResult,
  HandOut,
  HandOutBulk,
  HandoutList,
  HandoutListQuery,
  HandoutParams,
  HandoutResult,
  HandoutView,
  KitSheet,
  PendingList,
  SheetQuery,
  UndoHandout,
} from './kit-handouts.dto';

/**
 * Handing kits out (S4-API-86). See KitHandoutsService for the rules.
 *
 * Reads need `inventory` R; handing out and undoing need W and a grant that
 * reaches the kit's campus. Every hand-out moves stock through an S4-API-46
 * issue in the same transaction; none of them makes a fee (S4-API-87).
 */
@ApiTags('inventory')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'inventory', version: '1' })
export class KitHandoutsController {
  constructor(private readonly handouts: KitHandoutsService) {}

  @Get('kits/handouts')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'listInventoryKitHandouts',
    summary: 'What a pupil or member of staff has received from kits, with who collected it and on what day',
    description: 'Newest first. Undone hand-outs are included and marked. Name one of studentId and staffId.',
  })
  @ApiOkResponse({ type: HandoutList })
  @ApiBadRequestResponse({ description: 'Neither or both of studentId and staffId.' })
  @ApiNotFoundResponse({ description: 'No such pupil or member of staff within the caller’s reach.' })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  list(@Query() query: HandoutListQuery, @Req() request: Request): Promise<HandoutList> {
    const { tenantId, userId } = caller(request);
    return this.handouts.list(tenantId, userId, query);
  }

  @Get('kits/:kitId/sheet')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'getInventoryKitSheet',
    summary: 'The hand-out sheet: each pupil of a section (or each member of staff) against each line of the kit',
    description:
      'A cell says how many the person is entitled to, how many they have, how many are pending, and who last ' +
      'collected it and when. Each line carries its totals and the stock on hand, so the screen can warn before a ' +
      'tick is refused. A pupil who has moved section keeps what they hold; the sheet is for the pupils there now.',
  })
  @ApiOkResponse({ type: KitSheet })
  @ApiBadRequestResponse({ description: 'A section the kit does not cover.' })
  @ApiNotFoundResponse({ description: 'No such kit at this school.' })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  sheet(@Param() params: KitParams, @Query() query: SheetQuery, @Req() request: Request): Promise<KitSheet> {
    const { tenantId, userId } = caller(request);
    return this.handouts.sheet(tenantId, userId, params.kitId, query);
  }

  @Get('kits/:kitId/pending')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'getInventoryKitPending',
    summary: 'The pupils (or staff) still owed something from a kit, and what',
  })
  @ApiOkResponse({ type: PendingList })
  @ApiBadRequestResponse({ description: 'A section the kit does not cover.' })
  @ApiNotFoundResponse({ description: 'No such kit at this school.' })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  pending(@Param() params: KitParams, @Query() query: SheetQuery, @Req() request: Request): Promise<PendingList> {
    const { tenantId, userId } = caller(request);
    return this.handouts.pending(tenantId, userId, params.kitId, query);
  }

  @Post('kits/:kitId/handouts')
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'handOutInventoryKit',
    summary: 'Hand some or all of a kit to one pupil or member of staff',
    description:
      'One transaction: each line is an inventory issue (stock falls; a returnable is due at the end of the ' +
      'kit’s academic year), then a hand-out row says who collected it. Never more than is pending. If any line is ' +
      'short of stock the whole request is refused with a sentence naming the item, unless `partial` is true. ' +
      'Audited. The same idempotencyKey answers with the original (200) and moves no stock.',
  })
  @ApiCreatedResponse({ type: HandoutResult })
  @ApiOkResponse({ type: HandoutResult, description: 'A retried key: the original answer, nothing moved.' })
  @ApiBadRequestResponse({
    description:
      'A pupil not in the kit’s class, a guardian who is not the pupil’s, an "other" collector with no name, or a ' +
      'line that is not on this kit.',
  })
  @ApiConflictResponse({ description: 'The kit is switched off, more than is pending, short of stock, or a reused key.' })
  @ApiForbiddenResponse({ description: 'No write access, or the kit is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such kit, pupil or member of staff here.' })
  async handOut(
    @Param() params: KitParams,
    @Body() body: HandOut,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<HandoutResult> {
    const { tenantId, userId } = caller(request);
    const done = await this.handouts.handOut(tenantId, userId, params.kitId, body);
    if (done.replayed) response.status(200);
    return done;
  }

  @Post('kits/:kitId/handouts/bulk')
  @HttpCode(200)
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'handOutInventoryKitBulk',
    summary: 'Hand the same lines to many pupils of a section at once',
    description:
      'One request, one transaction, each pupil behind a savepoint of their own: a pupil short of stock gets ' +
      'nothing (or what stock allows, with `partial`) and is reported, without stopping the rest. Each pupil’s key ' +
      'is derived from the request key, so a replay moves no stock twice. Audited per pupil, plus one line for the run.',
  })
  @ApiOkResponse({ type: BulkHandoutResult })
  @ApiBadRequestResponse({ description: 'A staff kit, a section the kit does not cover, or an "other" collector with no name.' })
  @ApiConflictResponse({ description: 'The kit is switched off.' })
  @ApiForbiddenResponse({ description: 'No write access, or the kit is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such kit at this school.' })
  bulk(@Param() params: KitParams, @Body() body: HandOutBulk, @Req() request: Request): Promise<BulkHandoutResult> {
    const { tenantId, userId } = caller(request);
    return this.handouts.handOutBulk(tenantId, userId, params.kitId, body);
  }

  @Post('kits/handouts/:handoutId/undo')
  @HttpCode(200)
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'undoInventoryKitHandout',
    summary: 'Undo a hand-out made by mistake',
    description:
      'The units go back to stock and the line is pending again; the row stays, marked undone with who and why. ' +
      'Audited. Refused once any of a returnable has come back, been lost or been damaged.',
  })
  @ApiOkResponse({ type: HandoutView })
  @ApiBadRequestResponse({ description: 'No reason given.' })
  @ApiConflictResponse({ description: 'Already undone, or part of it has already come back.' })
  @ApiForbiddenResponse({ description: 'No write access, or the hand-out is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such hand-out at this school.' })
  undo(@Param() params: HandoutParams, @Body() body: UndoHandout, @Req() request: Request): Promise<HandoutView> {
    const { tenantId, userId } = caller(request);
    return this.handouts.undo(tenantId, userId, params.handoutId, body);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
