import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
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
import { MarketService } from './market.service';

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
  constructor(private readonly market: MarketService) {}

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
  courses(@Query() query: MarketCoursesQuery): Promise<MarketCoursePage> {
    return this.market.courses(query);
  }

  @Get('courses/:slug')
  @ApiOperation({ operationId: 'getMarketCourse', summary: 'One course on sale, by its slug' })
  @ApiOkResponse({ type: MarketCourse })
  @ApiNotFoundResponse({ description: 'No such course, or it is not on sale.' })
  course(@Param('slug') slug: string): Promise<MarketCourse> {
    return this.market.course(slugOrNothing(slug));
  }

  @Get('categories')
  @ApiOperation({
    operationId: 'listMarketCategories',
    summary: 'The categories, with how many courses each holds',
  })
  @ApiOkResponse({ type: MarketCategoryList })
  categories(): Promise<MarketCategoryList> {
    return this.market.categories();
  }

  @Get('creators/:slug')
  @ApiOperation({ operationId: 'getMarketCreator', summary: 'A seller and the courses they have on sale' })
  @ApiOkResponse({ type: MarketCreator })
  @ApiNotFoundResponse({ description: 'No such seller, or nothing of theirs is on sale.' })
  creator(@Param('slug') slug: string): Promise<MarketCreator> {
    return this.market.creator(slugOrNothing(slug));
  }
}
