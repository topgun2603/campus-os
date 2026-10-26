import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { DoubtsService } from './doubts.service';
import { ChatDoubtPage, ChatDoubtQuery } from './doubts.dto';

/**
 * The doubts a teacher should answer (S3-API-37).
 *
 * smart_lms R, the cell every chat read requires (see ChatController for why
 * chat sits there at R). Nothing about the caller's role narrows the answer:
 * the seat they hold in each class channel and the sections their grants and
 * the timetable give them do. A pupil or a parent holds no staff seat and gets
 * an empty page, not a refusal - the same way a channel list is empty for
 * somebody in no channels.
 */
@ApiTags('chat')
@Controller({ path: 'chat/doubts', version: '1' })
export class DoubtsController {
  constructor(private readonly doubts: DoubtsService) {}

  @Get('unanswered')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listUnansweredChatDoubts',
    summary: 'The doubts this teacher should answer',
    description:
      'A pupil’s question in a class channel - a top-level message from a pupil’s seat, not ' +
      'taken back - with no standing reply to it from anybody seated there as staff. Only ' +
      'channels the caller can answer in (a current staff seat that is not an observer’s, or ' +
      'moderating it) for sections that are theirs (reached by their grants, their class, or ' +
      'the timetable), and only messages their seat reads (chat_seat_reads): a seat reads ' +
      'what was said while it was held. A message held for quiet hours is shown to the ' +
      'moderator alone. Newest first, paged by keyset; total is the badge.',
  })
  @ApiOkResponse({ type: ChatDoubtPage })
  @ApiForbiddenResponse({ description: 'No access to chat.' })
  unanswered(@Query() query: ChatDoubtQuery, @Req() request: Request): Promise<ChatDoubtPage> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return this.doubts.unanswered(context.tenantId, claims.sub, query);
  }
}
