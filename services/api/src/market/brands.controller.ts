import { Body, Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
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
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../auth/public.decorator';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { Brand, BrandCandidateList, BrandHostQuery, BrandList, CreateBrand, PublicBrand, UpdateBrand } from './brands.dto';
import { BrandsService } from './brands.service';
import { MARKET_LIMIT, MARKET_WINDOW_MS } from './market.controller';

/**
 * White-label brands for the LMS operator (S4-PUB-24, ADR-0026), on the
 * white_label cell: R reads, A writes and checks a domain. Every change is
 * audited in the platform's trail.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/brands', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformBrandsController {
  constructor(private readonly brands: BrandsService) {}

  @Get()
  @RequirePlatformPermission({ module: 'white_label', level: 'R' })
  @ApiOperation({ operationId: 'listBrands', summary: 'Every white-label brand, with the TXT record each domain needs' })
  @ApiOkResponse({ type: BrandList })
  @ApiForbiddenResponse({ description: 'Not on the platform, or without white_label R.' })
  list(): Promise<BrandList> {
    return this.brands.list();
  }

  @Get('sellers')
  @RequirePlatformPermission({ module: 'white_label', level: 'R' })
  @ApiOperation({
    operationId: 'listBrandSellers',
    summary: 'Who a brand can be made for: sellers with a course on sale, and schools with nothing on sale yet',
  })
  @ApiOkResponse({ type: BrandCandidateList })
  @ApiForbiddenResponse({ description: 'Not on the platform, or without white_label R.' })
  sellers(): Promise<BrandCandidateList> {
    return this.brands.candidates();
  }

  @Post()
  @RequirePlatformPermission({ module: 'white_label', level: 'A' })
  @ApiOperation({
    operationId: 'createBrand',
    summary: 'Give a seller a brand on the LMS site',
    description: 'Nothing is served for the domain until its TXT record is checked.',
  })
  @ApiOkResponse({ type: Brand })
  @ApiConflictResponse({ description: 'The seller already has a brand, or another brand has the domain.' })
  @ApiUnprocessableEntityResponse({
    description: 'No such seller, neither or both of sellerSlug and sellerTenantId, a domain that is not a host name, or text too light to read.',
  })
  create(@Body() body: CreateBrand): Promise<Brand> {
    return this.brands.create(body);
  }

  @Patch(':id')
  @RequirePlatformPermission({ module: 'white_label', level: 'A' })
  @ApiOperation({
    operationId: 'updateBrand',
    summary: 'Change a brand, pause it, or move it to another domain',
    description: 'A new domain clears the proof and issues a new TXT value.',
  })
  @ApiOkResponse({ type: Brand })
  @ApiNotFoundResponse({ description: 'No such brand.' })
  @ApiConflictResponse({ description: 'Another brand has the domain.' })
  @ApiUnprocessableEntityResponse({ description: 'A domain that is not a host name, or text too light to read.' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateBrand): Promise<Brand> {
    return this.brands.update(id, body);
  }

  @Post(':id/verify')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'white_label', level: 'A' })
  @ApiOperation({
    operationId: 'verifyBrandDomain',
    summary: "Check the domain's TXT record, and serve the brand once it is there",
  })
  @ApiOkResponse({ type: Brand })
  @ApiNotFoundResponse({ description: 'No such brand.' })
  @ApiConflictResponse({ description: 'The brand changed while its domain was checked.' })
  @ApiUnprocessableEntityResponse({ description: 'No domain, or the record is not there yet: the message names it.' })
  verify(@Param('id', ParseUUIDPipe) id: string): Promise<Brand> {
    return this.brands.verify(id);
  }
}

/** What the LMS site wears on a host. Signed out, like the rest of the catalogue. */
@ApiTags('marketplace')
@Controller({ path: 'market/brand', version: '1' })
@UseGuards(ThrottlerGuard)
@Public()
@Throttle({ default: { limit: MARKET_LIMIT, ttl: MARKET_WINDOW_MS } })
export class PublicBrandController {
  constructor(private readonly brands: BrandsService) {}

  @Get()
  @ApiOperation({
    operationId: 'getBrandForHost',
    summary: 'The brand the LMS site wears on a host',
    description: 'Only an active brand whose domain is proven. Any other host is the marketplace itself: 404.',
  })
  @ApiOkResponse({ type: PublicBrand })
  @ApiNotFoundResponse({ description: 'No live brand on that host.' })
  async forHost(@Query() query: BrandHostQuery): Promise<PublicBrand> {
    const brand = await this.brands.forHost(query.host);
    if (!brand) throw new NotFoundException('No brand on that host.');
    return brand;
  }
}
