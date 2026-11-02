import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';
import { PLUG_IN_MODULES } from './plug-in-modules';
import { isProductKey, PRODUCT_KEYS, PRODUCTS } from './products';
import {
  ChangeProduct,
  ModuleCatalogue,
  Product,
  ProductChange,
  ProductOverview,
  SetProductPrice,
} from './products.dto';
import { ProductsService } from './products.service';

/** The plug-in module catalogue as the console reads it, with each module's dependants worked out. */
export function catalogue(): ModuleCatalogue {
  return {
    items: PLUG_IN_MODULES.map((m) => ({
      key: m.key,
      name: m.name,
      product: m.product,
      core: m.core,
      everyProduct: m.everyProduct,
      permissionKeys: [...m.permissionKeys],
      plannedKeys: [...m.plannedKeys],
      needs: m.needs.map((n) => ({ ...n })),
      neededBy: PLUG_IN_MODULES.filter((other) => other.needs.some((n) => n.module === m.key)).map((o) => o.key),
    })),
    products: PRODUCT_KEYS.map((key) => ({ key, name: PRODUCTS[key].name })),
  };
}

/**
 * The five products for the platform console (S4-API-37, ADR-0026), and the
 * fourteen plug-in modules inside them (S4-API-41, ADR-0029).
 *
 * On the same cell as plans, platform_tenants: what a school is sold is one
 * job. R reads, A writes. A school is refused whatever cells it authors,
 * because the guard refuses every tenant that is not the platform.
 */
@ApiTags('platform')
@Controller({ path: 'platform', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get('products')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listProducts',
    summary: 'The five products, their prices, which school holds which, and the MRR by product',
    description: 'The MRR is students x list prices and says so. It is not billing.',
  })
  @ApiOkResponse({ type: ProductOverview })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  list(): Promise<ProductOverview> {
    return this.products.overview();
  }

  @Get('modules')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listPlugInModules',
    summary: 'The fourteen plug-in modules: permission keys, product, core or optional, and what each needs',
    description: 'The catalogue is code (ADR-0029); it is the same for every school.',
  })
  @ApiOkResponse({ type: ModuleCatalogue })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  modules(): ModuleCatalogue {
    return catalogue();
  }

  @Put('products/:key/price')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiParam({ name: 'key', enum: PRODUCT_KEYS })
  @ApiOperation({ operationId: 'setProductPrice', summary: "Set a product's per-student monthly list price" })
  @ApiOkResponse({ type: Product })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such product.' })
  setPrice(@Param('key') key: string, @Body() body: SetProductPrice): Promise<Product> {
    if (!isProductKey(key)) throw new NotFoundException('No such product.');
    return this.products.setPrice(key, body);
  }

  @Post('tenants/:id/products')
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'changeSchoolProduct',
    summary: 'A school starts or stops holding a product, from now or from a date',
    description:
      'Audited in the platform trail. Insert-only; a future date is scheduled and the gate reads it ' +
      'when the moment arrives. Once a school holds products it is gated by them, not by its plan.',
  })
  @ApiCreatedResponse({ type: ProductChange })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  @ApiConflictResponse({
    description:
      'Already holds (or does not hold) it at that moment, the moment is taken, or the change closes a ' +
      'module the school holds data in (code closes_modules_with_data) and was not acknowledged.',
  })
  @ApiUnprocessableEntityResponse({ description: 'A time in the past or beyond a year.' })
  change(@Param('id', ParseUUIDPipe) id: string, @Body() body: ChangeProduct): Promise<ProductChange> {
    return this.products.change(id, body);
  }
}
