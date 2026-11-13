import { Controller, Get, Param, ParseUUIDPipe, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { MyKitItems } from './kit-self.dto';
import { KitSelfService } from './kit-self.service';

/**
 * A person's own kit items (S4-MOB-29): what a parent's child or a member of
 * staff was given, what is still to come, what is due back, and what was
 * charged. Under /v1/me with the rest of "about the caller themselves"; it
 * lives here because it reads inventory's tables.
 */
@ApiTags('me')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'me', version: '1' })
export class KitSelfController {
  constructor(private readonly self: KitSelfService) {}

  // No @RequirePermission, as /v1/me/timetable has none: being the member of
  // staff (staff.user_id) is the authority, and nothing in the request can
  // name anybody else.
  @Get('kit-items')
  @ApiOperation({
    operationId: 'getMyKitItems',
    summary: 'My items: the kits a member of staff is entitled to, line by line, and what they hold',
    description:
      'Each kit line says how many the kit gives, how many were received and how many are still to come, with ' +
      'who collected it last and when. Returnables still held carry their due day and whether they are overdue. ' +
      'Whose items they are comes from the login alone; a login that is no member of staff’s gets 404.',
  })
  @ApiOkResponse({ type: MyKitItems })
  @ApiNotFoundResponse({ description: 'This login is not a member of staff’s own.' })
  mine(@Req() request: Request): Promise<MyKitItems> {
    const { tenantId, userId } = caller(request);
    return this.self.mine(tenantId, userId);
  }

  // No @RequirePermission, as /v1/me/children has none: the guardian link is
  // the authority. A parent holds no inventory cell, and the service finds the
  // child only through the caller's own student_guardian row.
  @Get('children/:studentId/kit-items')
  @ApiOperation({
    operationId: 'getMyChildKitItems',
    summary: 'My child’s books and kit: received, still to come, due back, and charged',
    description:
      'For a guardian: the kits the child is entitled to, line by line, with who collected each and when; the ' +
      'returnables the child still holds with their due day; and the charged items with their amount and the ' +
      'invoice they were added to. Current pupils only, as /v1/me/children.',
  })
  @ApiOkResponse({ type: MyKitItems })
  @ApiNotFoundResponse({
    description:
      'A child the caller is not a guardian of - the same answer for another family’s child, another school’s, ' +
      'an id that names nobody and a pupil who has left.',
  })
  child(@Req() request: Request, @Param('studentId', new ParseUUIDPipe()) studentId: string): Promise<MyKitItems> {
    const { tenantId, userId } = caller(request);
    return this.self.child(tenantId, userId, studentId);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
