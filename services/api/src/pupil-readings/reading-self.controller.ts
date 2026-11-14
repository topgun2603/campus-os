import { Controller, Get, Param, ParseUUIDPipe, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { MyChildAiReadings } from './pupil-readings.dto';
import { ReadingSelfService } from './reading-self.service';

/**
 * A guardian's own child's AI readings, as a teacher approved them (S4-MOB-30).
 * Under /v1/me with the rest of "about the caller themselves"; it lives here
 * because it reads the readings' tables.
 *
 * Consent choice (owner, 2026-11-14, "be conservative with children's data"):
 * when the pupil's ai_performance_analysis consent is withdrawn - or none is
 * on file - the route returns no reading at all, not even ones approved while
 * consent stood. See ReadingSelfService.
 */
@ApiTags('me')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'me', version: '1' })
export class ReadingSelfController {
  constructor(private readonly self: ReadingSelfService) {}

  // No @RequirePermission, as /v1/me/children/:id/kit-items has none: the
  // guardian link is the authority, and the service finds the child only
  // through the caller's own student_guardian row.
  @Get('children/:studentId/ai-readings')
  @ApiOperation({
    operationId: 'getMyChildAiReadings',
    summary: 'My child’s AI readings, as their teacher checked them: approved text only, newest first',
    description:
      'For a guardian: up to 10 readings a teacher approved, newest approval first - the model’s words as ' +
      'approved, or the teacher’s own edit. Never a draft or a dropped reading. Each is marked written with ' +
      'AI and checked by the teacher named, with the date. Empty unless the pupil’s ai_performance_analysis ' +
      'consent is in force. Current pupils only, as /v1/me/children.',
  })
  @ApiOkResponse({ type: MyChildAiReadings })
  @ApiNotFoundResponse({
    description:
      'A child the caller is not a guardian of - the same answer for another family’s child, another school’s, ' +
      'an id that names nobody and a pupil who has left.',
  })
  child(@Req() request: Request, @Param('studentId', new ParseUUIDPipe()) studentId: string): Promise<MyChildAiReadings> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return this.self.child(context.tenantId, claims.sub, studentId);
  }
}
