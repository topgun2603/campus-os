import { pipeline } from 'node:stream/promises';
import { Controller, Get, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../auth/public.decorator';
import {
  MarketCategoryList,
  MarketCourse,
  MarketCoursePage,
  MarketCoursesQuery,
  MarketCreator,
} from './market.dto';
import { BrandScopeQuery } from './brands.dto';
import { BrandsService } from './brands.service';
import { MarketService } from './market.service';
import { PublicReviewPage, PublicReviewQuery } from './reviews.dto';
import { ReviewsService } from './reviews.service';

/** Reads per address per window. Behind the trusted proxy count, so it is the visitor's address. */
export const MARKET_LIMIT = Number(process.env['MARKET_BROWSE_LIMIT'] ?? 120);
export const MARKET_WINDOW_MS = Number(process.env['MARKET_BROWSE_WINDOW_MS'] ?? 60_000);

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** A slug that cannot match is simply not found; no need to ask the database. */
const slugOrNothing = (slug: string): string => (SLUG_RE.test(slug) && slug.length <= 90 ? slug : '');

/**
 * The marketplace catalogue, signed out. Only approved, on-sale entries in the
 * open tenant, and only public fields.
 */
@ApiTags('marketplace')
@Controller({ path: 'market', version: '1' })
@UseGuards(ThrottlerGuard)
@Public()
@Throttle({ default: { limit: MARKET_LIMIT, ttl: MARKET_WINDOW_MS } })
export class MarketController {
  constructor(
    private readonly market: MarketService,
    private readonly reviews: ReviewsService,
    private readonly brands: BrandsService,
  ) {}

  @Get('courses')
  @ApiOperation({
    operationId: 'listMarketCourses',
    summary: 'Browse and search the marketplace',
    description:
      'No sign-in. Only courses on sale are listed. With q the default order is relevance ' +
      '(full text plus trigram similarity); without it, newest first.',
  })
  @ApiOkResponse({ type: MarketCoursePage })
  @ApiBadRequestResponse({ description: 'A filter or the cursor is not valid.' })
  @ApiTooManyRequestsResponse({ description: 'Too many reads from this address.' })
  async courses(@Query() query: MarketCoursesQuery): Promise<MarketCoursePage> {
    return this.market.courses(query, await this.brands.scope(query.brand));
  }

  @Get('courses/:slug')
  @ApiOperation({ operationId: 'getMarketCourse', summary: 'One course on sale, by its slug' })
  @ApiOkResponse({ type: MarketCourse })
  @ApiNotFoundResponse({ description: 'No such course, or it is not on sale.' })
  async course(@Param('slug') slug: string, @Query() scope: BrandScopeQuery): Promise<MarketCourse> {
    return this.market.course(slugOrNothing(slug), await this.brands.scope(scope.brand));
  }

  @Get('courses/:slug/reviews')
  @ApiOperation({
    operationId: 'listMarketCourseReviews',
    summary: 'A course’s reviews, with its rating summary',
    description:
      'No sign-in. Visible reviews only, newest first unless sorted; the summary counts every ' +
      'visible review whatever the filters (S4-API-34).',
  })
  @ApiOkResponse({ type: PublicReviewPage })
  @ApiNotFoundResponse({ description: 'No such course, or it is not on sale.' })
  courseReviews(@Param('slug') slug: string, @Query() query: PublicReviewQuery): Promise<PublicReviewPage> {
    return this.reviews.forCourse(slugOrNothing(slug), query);
  }

  @Get('categories')
  @ApiOperation({
    operationId: 'listMarketCategories',
    summary: 'The categories, with how many courses each holds',
  })
  @ApiOkResponse({ type: MarketCategoryList })
  async categories(@Query() scope: BrandScopeQuery): Promise<MarketCategoryList> {
    return this.market.categories(await this.brands.scope(scope.brand));
  }

  @Get('creators/:slug')
  @ApiOperation({ operationId: 'getMarketCreator', summary: 'A seller and the courses they have on sale' })
  @ApiOkResponse({ type: MarketCreator })
  @ApiNotFoundResponse({ description: 'No such seller, or nothing of theirs is on sale.' })
  async creator(@Param('slug') slug: string, @Query() scope: BrandScopeQuery): Promise<MarketCreator> {
    return this.market.creator(slugOrNothing(slug), await this.brands.scope(scope.brand));
  }

  @Get('creators/:slug/photo')
  @ApiOperation({
    operationId: 'getMarketCreatorPhoto',
    summary: 'A seller’s photograph, as shown on their teacher page',
    description:
      'Public, like the rest of the teacher page: a photograph the creator chose to show learners (S4-API-25). ' +
      'Only for a seller with a course on sale. Cached for an hour; the page asks with the photo version, so a ' +
      'new photograph is a new address.',
  })
  @ApiOkResponse({ description: 'The bytes.' })
  @ApiNotFoundResponse({ description: 'No such seller, nothing on sale, or no photograph.' })
  async creatorPhoto(@Param('slug') slug: string, @Req() request: Request, @Res() response: Response): Promise<void> {
    const photo = await this.market.creatorPhoto(slugOrNothing(slug));
    response.setHeader('content-type', photo.contentType);
    response.setHeader('content-length', String(photo.size));
    response.setHeader('cache-control', 'public, max-age=3600');
    response.setHeader('etag', photo.etag);
    response.setHeader('x-content-type-options', 'nosniff');
    if (request.fresh) {
      photo.body.destroy();
      response.status(304).end();
      return;
    }
    try {
      await pipeline(photo.body, response);
    } catch {
      // The visitor went away mid-photograph.
    }
  }
}
