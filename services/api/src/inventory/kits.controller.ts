import { Body, Controller, Get, Param, Patch, Post, Put, Query, Req, UnauthorizedException } from '@nestjs/common';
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
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { KitsService } from './kits.service';
import {
  CopyKit,
  CreateKit,
  EntitlementQuery,
  Entitlements,
  KitList,
  KitListQuery,
  KitParams,
  KitView,
  SetKitLines,
  UpdateKit,
} from './kits.dto';

/**
 * Inventory kits (S4-API-85). See KitsService for the rules.
 *
 * Reads need `inventory` R and show the campuses the caller's grants reach;
 * writes need W and a grant that reaches the campus the kit is at. A kit is a
 * definition: it moves no stock and makes no fee.
 */
@ApiTags('inventory')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'inventory', version: '1' })
export class KitsController {
  constructor(private readonly kits: KitsService) {}

  @Get('kits')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'listInventoryKits',
    summary: 'Kits for a year, with their lines and what a pupil is charged for each',
    description:
      'Across the campuses the caller reaches, or the one asked for. A class has several kits in a year. ' +
      '`chargedTotalPaise` is the charged lines, price times quantity, for one pupil or member of staff.',
  })
  @ApiOkResponse({ type: KitList })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  list(@Query() query: KitListQuery, @Req() request: Request): Promise<KitList> {
    const { tenantId, userId } = caller(request);
    return this.kits.list(tenantId, userId, query);
  }

  @Get('kits/entitlements')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'getInventoryKitEntitlements',
    summary: 'The kits a pupil or a member of staff is entitled to',
    description:
      'Derived, not stored. A pupil is entitled to every active kit of their class that year and of their own ' +
      'section; a member of staff to the active kits for their designation. Name one of studentId and staffId.',
  })
  @ApiOkResponse({ type: Entitlements })
  @ApiBadRequestResponse({ description: 'Neither or both of studentId and staffId.' })
  @ApiNotFoundResponse({ description: 'No such pupil or member of staff within the caller’s reach.' })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  entitlements(@Query() query: EntitlementQuery, @Req() request: Request): Promise<Entitlements> {
    const { tenantId, userId } = caller(request);
    return this.kits.entitlements(tenantId, userId, query);
  }

  @Post('kits')
  @RequirePermission({ module: 'inventory', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'addInventoryKit',
    summary: 'Add a kit for a class, a section or a staff designation',
    description:
      'Audited. The class must be at the campus and in the year; a section must belong to the class; the term ' +
      'must be one of the campus’s for the year. Lines may be given with it.',
  })
  @ApiCreatedResponse({ type: KitView })
  @ApiBadRequestResponse({ description: 'A class, section, term, item or price that does not fit.' })
  @ApiConflictResponse({ description: 'That class or designation already has a kit with that name this year.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller’s grants do not reach.' })
  add(@Body() body: CreateKit, @Req() request: Request): Promise<KitView> {
    const { tenantId, userId } = caller(request);
    return this.kits.create(tenantId, userId, body);
  }

  @Patch('kits/:kitId')
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'changeInventoryKit',
    summary: 'Rename a kit, move it to another term, change its note, or switch it off',
    description: 'Saving what is already there writes nothing; any other change is audited with what it said before.',
  })
  @ApiOkResponse({ type: KitView })
  @ApiBadRequestResponse({ description: 'A term that is not the campus’s for the kit’s year.' })
  @ApiConflictResponse({ description: 'That class or designation already has a kit with that name this year.' })
  @ApiForbiddenResponse({ description: 'No write access, or the kit is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such kit at this school.' })
  change(@Param() params: KitParams, @Body() body: UpdateKit, @Req() request: Request): Promise<KitView> {
    const { tenantId, userId } = caller(request);
    return this.kits.update(tenantId, userId, params.kitId, body);
  }

  @Put('kits/:kitId/lines')
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'setInventoryKitLines',
    summary: 'Set the whole list of items in a kit',
    description:
      'Replaces the list in one transaction and audits it with the list before and after. Each line is free ' +
      '(no price) or charged (the school’s price, whole paise). An item may appear once, and must be stocked at ' +
      'the kit’s campus.',
  })
  @ApiOkResponse({ type: KitView })
  @ApiBadRequestResponse({ description: 'An item from another campus, a duplicate item, or a price that does not match charged.' })
  @ApiForbiddenResponse({ description: 'No write access, or the kit is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such kit at this school.' })
  setLines(@Param() params: KitParams, @Body() body: SetKitLines, @Req() request: Request): Promise<KitView> {
    const { tenantId, userId } = caller(request);
    return this.kits.setLines(tenantId, userId, params.kitId, body.lines);
  }

  @Post('kits/:kitId/copy')
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'copyInventoryKit',
    summary: 'Copy a kit into another year, or onto another class',
    description:
      'Audited. For a class kit the target is the class given, or the class of the same name at the same campus ' +
      'in that year; a section kit goes to the section of the same name; the term is carried over by name if the ' +
      'campus has it that year. Lines are copied with the same quantities and prices.',
  })
  @ApiCreatedResponse({ type: KitView })
  @ApiBadRequestResponse({ description: 'No such class, or section, to copy onto.' })
  @ApiConflictResponse({ description: 'The target already has a kit with that name that year.' })
  @ApiForbiddenResponse({ description: 'No write access, or the kit is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such kit at this school.' })
  copy(@Param() params: KitParams, @Body() body: CopyKit, @Req() request: Request): Promise<KitView> {
    const { tenantId, userId } = caller(request);
    return this.kits.copy(tenantId, userId, params.kitId, body);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
