import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { CourseStorePage, CourseStoreQuery } from './store.dto';
import { StoreService } from './store.service';

/** The course store's shelf: what can be bought, at what price, by name. */
@ApiTags('learning')
@Controller({ path: 'learning/store', version: '1' })
export class StoreController {
  constructor(private readonly store: StoreService) {}

  @Get()
  @RequirePermission({
    // R on the LMS, as listCourses - and nothing else. The class and subject
    // names come with the courses, so a parent who may not read the school's
    // academic structure still sees what the chips say.
    module: 'smart_lms',
    level: 'R',
    // The child `held` is asked about, when one is named. A guardian reaches
    // their own; asking about anybody else's child is refused, not answered.
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listCourseStore',
    summary: 'The course store: what is on sale, at what price',
    description:
      'Published courses whose listing is on sale, on the campuses this person works at, each ' +
      'with its class and subject names, the price of one seat before and after GST, and ' +
      'whether the seat is already held - by the child named, or by the caller. Filter by ' +
      'class, subject and words; the class and subject chips come back with every page and ' +
      'are not narrowed by the filters. A draft, an archived course and a listing taken off ' +
      'sale are never on the shelf.',
  })
  @ApiOkResponse({ type: CourseStorePage })
  @ApiBadRequestResponse({ description: 'An id that is not a UUID, or a query too long.' })
  @ApiForbiddenResponse({ description: 'No access to the LMS, or the child is out of reach.' })
  list(@Query() query: CourseStoreQuery, @Req() request: Request): Promise<CourseStorePage> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return this.store.shelf(context.tenantId, claims.sub, query);
  }
}
