import { Controller, Get, Param, ParseUUIDPipe, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../auth/public.decorator';
import { ShopProduct, ShopProductPage, ShopProductsQuery } from './marketplace.dto';
import { ShopService } from './shop.service';
import { sendImage } from './vendor-portal.controller';

/**
 * Reads per address per window: the LMS catalogue's limit and its settings
 * (MarketController), since the storefront is the same kind of open browse.
 * Behind the trusted proxy count, so it is the visitor's address.
 */
export const SHOP_LIMIT = Number(process.env['MARKET_BROWSE_LIMIT'] ?? 120);
export const SHOP_WINDOW_MS = Number(process.env['MARKET_BROWSE_WINDOW_MS'] ?? 60_000);

/**
 * The marketplace storefront's catalogue, signed out (S4-MKT-05): approved
 * sellers' active products only, and only what a shopper should see. Nothing
 * here writes, and nothing names a buyer.
 */
@ApiTags('shop')
@Controller({ path: 'shop', version: '1' })
@UseGuards(ThrottlerGuard)
@Public()
@Throttle({ default: { limit: SHOP_LIMIT, ttl: SHOP_WINDOW_MS } })
export class ShopController {
  constructor(private readonly shop: ShopService) {}

  @Get('products')
  @ApiOperation({
    operationId: 'listShopProducts',
    summary: 'Browse the marketplace’s products',
    description:
      'No sign-in. Approved sellers’ active products only. Filter by words, category and unit price with GST; ' +
      'facets count every category under the other filters, and price bands under the category filter.',
  })
  @ApiOkResponse({ type: ShopProductPage })
  @ApiBadRequestResponse({ description: 'A filter is not valid.' })
  @ApiTooManyRequestsResponse({ description: 'Too many reads from this address.' })
  products(@Query() query: ShopProductsQuery): Promise<ShopProductPage> {
    return this.shop.products(query);
  }

  @Get('products/:id')
  @ApiOperation({
    operationId: 'getShopProduct',
    summary: 'One product: description, specifications, photographs, variants and bulk prices',
  })
  @ApiOkResponse({ type: ShopProduct })
  @ApiNotFoundResponse({ description: 'No such product, or it is not on sale.' })
  product(@Param('id', ParseUUIDPipe) id: string): Promise<ShopProduct> {
    return this.shop.product(id);
  }

  @Get('products/:id/images/:imageId')
  @ApiOperation({
    operationId: 'getShopProductImage',
    summary: 'A product photograph',
    description: 'Public, for a product on sale. Cached for an hour; a new photograph is a new address.',
  })
  @ApiOkResponse({ description: 'The bytes.' })
  @ApiNotFoundResponse({ description: 'No such photograph, or the product is not on sale.' })
  async image(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    await sendImage(request, response, await this.shop.image(id, imageId), 'public');
  }
}
