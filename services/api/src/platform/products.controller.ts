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
import { ModuleSwitchesService } from './module-switches.service';
import { isPlugInModuleKey, PLUG_IN_MODULE_KEYS } from './plug-in-modules';
import { isProductKey, PRODUCT_KEYS } from './products';
import {
  ChangeProduct,
  ModuleCatalogue,
  ModuleSwitch,
  PlugInModuleDto,
  Product,
  ProductChange,
  ProductOverview,
  SchoolModules,
  SchoolProductHistory,
  SetProductPrice,
  SwitchModule,
} from './products.dto';
import { ProductsService } from './products.service';

/**
 * The five products for the platform console (S4-API-37, ADR-0026), and the
 * fourteen plug-in modules inside them (S4-API-41, ADR-0029), switched per
 * school (S4-API-42).
 *
 * On the same cell as plans, platform_tenants: what a school is sold is one
 * job. R reads, A writes. A school is refused whatever cells it authors,
 * because the guard refuses every tenant that is not the platform.
 */
@ApiTags('platform')
@Controller({ path: 'platform', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly switches: ModuleSwitchesService,
  ) {}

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
    description:
      'The catalogue is code (ADR-0029); it is the same for every school. An optional module carries its ' +
      'per-student price, which is data (DEC-10).',
  })
  @ApiOkResponse({ type: ModuleCatalogue })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  modules(): Promise<ModuleCatalogue> {
    return this.switches.catalogue();
  }

  @Put('modules/:key/price')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiParam({ name: 'key', enum: PLUG_IN_MODULE_KEYS })
  @ApiOperation({ operationId: 'setModulePrice', summary: "Set an optional module's per-student monthly list price" })
  @ApiOkResponse({ type: PlugInModuleDto })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such module.' })
  @ApiUnprocessableEntityResponse({ description: "A core module: it is in its product's base price." })
  setModulePrice(@Param('key') key: string, @Body() body: SetProductPrice): Promise<PlugInModuleDto> {
    if (!isPlugInModuleKey(key)) throw new NotFoundException('No such module.');
    return this.switches.setPrice(key, body);
  }

  @Get('tenants/:id/modules')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listSchoolModules',
    summary: "One school's fourteen modules: included, on, off or not held, scheduled switches, and the price",
  })
  @ApiOkResponse({ type: SchoolModules })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  schoolModules(@Param('id', ParseUUIDPipe) id: string): Promise<SchoolModules> {
    return this.switches.ofSchool(id);
  }

  @Post('tenants/:id/modules')
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'switchSchoolModule',
    summary: "Switch one of a school's optional modules on or off, from now or from a date",
    description:
      'Audited in the platform trail; insert-only. Off hides and gates; nothing is deleted. Refused with the ' +
      'modules named when another module on needs it (needed_by_other_modules) or it needs one that is off ' +
      '(needs_other_modules).',
  })
  @ApiCreatedResponse({ type: ModuleSwitch })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  @ApiConflictResponse({
    description:
      'Already in that state at that moment, the moment is taken, a dependency, or keys with data unacknowledged ' +
      '(closes_modules_with_data).',
  })
  @ApiUnprocessableEntityResponse({
    description: 'A core module, a school on a plan, a product not held, or a time in the past or beyond a year.',
  })
  switchModule(@Param('id', ParseUUIDPipe) id: string, @Body() body: SwitchModule): Promise<ModuleSwitch> {
    return this.switches.switch(id, body);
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

  @Get('tenants/:id/products')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'schoolProductHistory',
    summary: 'Every product change for one school, newest first: what, from when, why and by whom',
  })
  @ApiOkResponse({ type: SchoolProductHistory })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  history(@Param('id', ParseUUIDPipe) id: string): Promise<SchoolProductHistory> {
    return this.products.history(id);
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
