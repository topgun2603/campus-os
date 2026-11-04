import { Body, Controller, Get, Post, Put, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBadRequestResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { PreTripCheckInput, PreTripCheckList, PreTripCheckQuery, PreTripItems, PreTripItemsInput, RecordedPreTripCheck } from './pre-trip.dto';
import { PreTripService } from './pre-trip.service';

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}

/**
 * The pre-trip check (S4-TRA-06). The crew hold transport W through a grant scoped
 * to their own route: they can read the list and record a check on that route.
 * The list's words and the desk's view are unscoped, so a crew member reads
 * neither other routes' checks nor edits the list, and a parent's own-child grant
 * reaches none of it.
 */
@ApiTags('transport')
@Controller({ path: 'transport/pre-trip', version: '1' })
export class PreTripController {
  constructor(private readonly preTrip: PreTripService) {}

  @Get('items')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({ operationId: 'getPreTripItems', summary: 'The school’s pre-trip list, or the preset until it has saved one' })
  @ApiOkResponse({ type: PreTripItems })
  items(@Req() request: Request): Promise<PreTripItems> {
    return this.preTrip.items(caller(request).tenantId);
  }

  @Put('items')
  @RequirePermission({ module: 'transport', level: 'W', unscoped: true })
  @ApiOperation({ operationId: 'setPreTripItems', summary: 'Save the school’s own pre-trip list. An item left out is retired. Audited.' })
  @ApiOkResponse({ type: PreTripItems })
  @ApiForbiddenResponse({ description: 'A grant scoped to one route cannot change the school’s list.' })
  setItems(@Req() request: Request, @Body() body: PreTripItemsInput): Promise<PreTripItems> {
    return this.preTrip.setItems(caller(request).tenantId, body);
  }

  @Post('checks')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({
    operationId: 'recordPreTripCheck',
    summary: 'Record the crew’s check for a route',
    description: 'A failed item does not stop the trip; it reaches the transport desk. The same key records one check, so a phone may send it again. Audited.',
  })
  @ApiCreatedResponse({ type: RecordedPreTripCheck })
  @ApiBadRequestResponse({ description: 'A check dated in the future, or the same item twice.' })
  @ApiForbiddenResponse({ description: 'Not this person’s route.' })
  record(@Req() request: Request, @Body() body: PreTripCheckInput): Promise<RecordedPreTripCheck> {
    const me = caller(request);
    return this.preTrip.record(me.tenantId, me.userId, body);
  }

  @Get('checks')
  @RequirePermission({ module: 'transport', level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'listPreTripChecks', summary: 'The desk: checks in a date range, and how each item has fared' })
  @ApiOkResponse({ type: PreTripCheckList })
  checks(@Req() request: Request, @Query() query: PreTripCheckQuery): Promise<PreTripCheckList> {
    const me = caller(request);
    return this.preTrip.checks(me.tenantId, me.userId, query);
  }
}
