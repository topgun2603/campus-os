import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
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
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import {
  CatalogueEntry,
  CatalogueItem,
  OfferedSku,
  PutCatalogueItem,
  StoreCampusQuery,
  StoreOrder,
  VendorOrder,
} from './marketplace.dto';
import { StoreService } from './store.service';
import { VENDOR_PORTAL_MODULE, VendorPortalService } from './vendor-portal.service';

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

/**
 * A vendor's own orders (S4-MKT-01), for the vendor portal's "Orders &
 * fulfilment". `vendor_portal` R in the platform tenant opens it; the caller's
 * vendor_user link decides whose orders. What comes back is the delivery
 * minimum - see VendorPortalService.
 */
@ApiTags('vendor')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'vendor', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class VendorPortalController {
  constructor(private readonly portal: VendorPortalService) {}

  @Get('orders')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listVendorOrders', summary: 'The caller’s vendor’s paid orders, at every school' })
  @ApiOkResponse({ type: [VendorOrder] })
  @ApiForbiddenResponse({ description: 'Not holding vendor_portal, or acting for no vendor.' })
  orders(): Promise<VendorOrder[]> {
    return this.portal.orders();
  }

  @Get('orders/:id')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getVendorOrder', summary: 'One of the caller’s vendor’s orders' })
  @ApiOkResponse({ type: VendorOrder })
  @ApiForbiddenResponse({ description: 'Not holding vendor_portal, or acting for no vendor.' })
  @ApiNotFoundResponse({ description: 'Not this vendor’s order - another vendor’s is not found.' })
  order(@Param('id', ParseUUIDPipe) id: string): Promise<VendorOrder> {
    return this.portal.order(id);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  const userId = context?.userId ?? claims?.sub;
  if (!context?.tenantId || !userId) throw new UnauthorizedException();
  return { tenantId: context.tenantId, userId };
}
