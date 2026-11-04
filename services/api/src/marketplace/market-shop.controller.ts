import { Controller, Get, Headers, Param, Query, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../auth/public.decorator';
import { MarketShopService, type MarketProductQuery } from './market-shop.service';
import { parseNear } from './shop-place';
import { SHOP_LIMIT, SHOP_WINDOW_MS } from './shop.controller';

const SHAPED = { description: 'In the shape apps/market/src/market-api.ts declares.', schema: { type: 'object', additionalProperties: true } };

/**
 * The storefront's open reads (S4-MKT-11). Beside the LMS's own /v1/market
 * routes, which are courses and creators; nothing here overlaps them.
 */
@ApiTags('marketplace')
@Controller({ path: 'market', version: '1' })
@UseGuards(ThrottlerGuard)
@Public()
@Throttle({ default: { limit: SHOP_LIMIT, ttl: SHOP_WINDOW_MS } })
export class MarketShopController {
  constructor(private readonly shop: MarketShopService) {}

  @Get('products')
  @ApiOperation({ operationId: 'listMarketProducts', summary: 'The storefront catalogue: approved sellers’ products, searched, filtered and sorted' })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'category', required: false })
  @ApiQuery({ name: 'seller', required: false })
  @ApiQuery({ name: 'price', required: false })
  @ApiQuery({ name: 'stock', required: false })
  @ApiQuery({ name: 'bulk', required: false })
  @ApiQuery({ name: 'sort', required: false })
  @ApiQuery({ name: 'within', required: false, description: 'Kilometres from the place in x-buyer-near.' })
  @ApiHeader({ name: 'x-buyer-near', required: false, description: 'lat,lng of the buyer. A header so that it is never written to a log; not stored.' })
  @ApiQuery({ name: 'page', required: false })
  @ApiOkResponse(SHAPED)
  products(@Query() query: MarketProductQuery, @Headers('x-buyer-near') near?: string) {
    return this.shop.products(query, parseNear(near));
  }

  @Get('products/:slug')
  @ApiOperation({ operationId: 'getMarketProduct', summary: 'One product on the storefront' })
  @ApiOkResponse(SHAPED)
  @ApiNotFoundResponse({ description: 'No such product, or it is not on sale.' })
  product(@Param('slug') slug: string) {
    return this.shop.product(slug);
  }

  @Get('sellers')
  @ApiOperation({ operationId: 'listMarketSellers', summary: 'Approved sellers on the storefront' })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'kind', required: false })
  @ApiQuery({ name: 'open', required: false })
  @ApiQuery({ name: 'within', required: false, description: 'Kilometres from the place in x-buyer-near.' })
  @ApiQuery({ name: 'page', required: false })
  @ApiHeader({ name: 'x-buyer-near', required: false, description: 'lat,lng of the buyer. A header so that it is never written to a log; not stored.' })
  @ApiOkResponse(SHAPED)
  sellers(@Headers('x-buyer-near') near: string | undefined, @Query('q') q?: string, @Query('kind') kind?: string, @Query('open') open?: string, @Query('within') within?: string, @Query('page') page?: string) {
    return this.shop.sellers(parseNear(near), { q, kind, open, within, page });
  }

  @Get('sellers/:slug')
  @ApiOperation({ operationId: 'getMarketSeller', summary: 'One approved seller and their products' })
  @ApiOkResponse(SHAPED)
  @ApiNotFoundResponse({ description: 'No such seller, or not approved.' })
  seller(@Param('slug') slug: string) {
    return this.shop.seller(slug);
  }

  @Get('home')
  @ApiOperation({ operationId: 'getMarketHome', summary: 'The storefront’s home page, from the live catalogue' })
  @ApiOkResponse(SHAPED)
  home() {
    return this.shop.home();
  }
}
