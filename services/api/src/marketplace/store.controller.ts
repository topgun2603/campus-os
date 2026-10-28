import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query, Req, UnauthorizedException } from '@nestjs/common';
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
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import {
  CatalogueEntry,
  CatalogueItem,
  OfferedSku,
  PutCatalogueItem,
  StoreCampusQuery,
  StoreOrder,
} from './marketplace.dto';
import { StoreService } from './store.service';

/**
 * A school's store (S4-MKT-01): what the platform lets it offer, what it puts
 * on sale per campus, and its parents' orders. `school_store` R reads the
 * catalogue and orders - a grant narrowed to one's own children reads one's
 * own orders, a grant with no scope every order at its campuses; W chooses
 * what is on sale. Checkout is not here (S4-MKT-03).
 */
@ApiTags('store')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'store', version: '1' })
export class StoreController {
  constructor(private readonly store: StoreService) {}

  @Get('offer')
  @RequirePermission({ module: 'school_store', level: 'W' })
  @ApiOperation({
    operationId: 'listStoreOffer',
    summary: 'Every live SKU from vendors the platform approved for this school',
    description: 'What the school may put on sale. A suspended vendor, a revoked approval or a retired SKU is not here.',
  })
  @ApiOkResponse({ type: [OfferedSku] })
  @ApiForbiddenResponse({ description: 'No write access to the school store.' })
  offer(@Req() request: Request): Promise<OfferedSku[]> {
    return this.store.offer(caller(request).tenantId);
  }

  @Get('catalogue')
  @RequirePermission({ module: 'school_store', level: 'R', branchFrom: 'query', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'listStoreCatalogue',
    summary: 'The catalogue parents at a campus see',
    description: 'On sale at the campus, from a vendor approved and approved for this school, SKU active.',
  })
  @ApiOkResponse({ type: [CatalogueItem] })
  @ApiForbiddenResponse({ description: 'No read access to the school store, or a campus the caller does not reach.' })
  catalogue(@Query() query: StoreCampusQuery, @Req() request: Request): Promise<CatalogueItem[]> {
    return this.store.catalogue(caller(request).tenantId, query.branchId);
  }

  @Put('catalogue')
  @RequirePermission({ module: 'school_store', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'putStoreCatalogueItem',
    summary: 'Put a SKU on sale at a campus, or take it off',
    description: 'Only a SKU the platform offers this school goes on sale. Audited.',
  })
  @ApiOkResponse({ type: CatalogueEntry })
  @ApiForbiddenResponse({ description: 'No write access to the school store, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'Taking off sale a SKU that was never on sale here.' })
  @ApiConflictResponse({ description: 'Already in that state.' })
  @ApiUnprocessableEntityResponse({ description: 'A SKU the platform does not offer this school.' })
  put(@Body() body: PutCatalogueItem, @Req() request: Request): Promise<CatalogueEntry> {
    const { tenantId, userId } = caller(request);
    const label = currentContext()?.actorLabel ?? userId;
    return this.store.put(tenantId, { userId, label }, body);
  }

  @Get('orders')
  @RequirePermission({ module: 'school_store', level: 'R' })
  @ApiOperation({
    operationId: 'listStoreOrders',
    summary: 'Store orders: one’s own, or every one at the campuses a grant with no scope covers',
  })
  @ApiOkResponse({ type: [StoreOrder] })
  @ApiForbiddenResponse({ description: 'No read access to the school store.' })
  orders(@Req() request: Request): Promise<StoreOrder[]> {
    const { tenantId, userId } = caller(request);
    return this.store.orders(tenantId, userId);
  }

  @Get('orders/:id')
  @RequirePermission({ module: 'school_store', level: 'R' })
  @ApiOperation({ operationId: 'getStoreOrder', summary: 'One store order, with its lines' })
  @ApiOkResponse({ type: StoreOrder })
  @ApiForbiddenResponse({ description: 'No read access to the school store.' })
  @ApiNotFoundResponse({ description: 'No such order the caller reaches - another family’s is not found.' })
  order(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<StoreOrder> {
    const { tenantId, userId } = caller(request);
    return this.store.order(tenantId, userId, id);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  const userId = context?.userId ?? claims?.sub;
  if (!context?.tenantId || !userId) throw new UnauthorizedException();
  return { tenantId: context.tenantId, userId };
}
