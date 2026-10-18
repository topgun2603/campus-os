import { Body, Controller, Post, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { ProgressService } from './progress.service';
import { MarkCheckpoint, ProgressRecord, ProgressSyncResult, SyncProgress } from './learning.dto';

/**
 * What a phone sends when it gets a signal.
 *
 * Both routes require W on `smart_lms`, because both write. That is worth
 * naming rather than leaving to be discovered: the presets in
 * authz/default-matrix.json give a parent R on smart_lms and there is no
 * student role at all, so on the day a school signs up the only people who can
 * post progress are staff. Either the parent preset needs W on this one module
 * or a school has to author a student role - a matrix change, which is a META
 * PR and not this item. Declaring R here to make the student app work would be
 * a route table that says "read" about an endpoint that writes, and that is the
 * lie the permission declarations exist to prevent.
 */
@ApiTags('learning')
@Controller({ path: 'learning/progress', version: '1' })
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Post()
  /*
   * No `row` on the requirement: a drained queue is many children, and the
   * guard checks one. Reach is applied inside the query that writes them.
   */
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncLearningProgress',
    summary: 'A queue of watch progress, from a device that may have been offline',
    description:
      'Idempotent, and clamping rather than refusing. One child, one lesson is one row, so a ' +
      'device that retries because it never saw our reply produces no duplicates. A packet ' +
      'from earlier in the film than one already recorded cannot rewind a child; a smaller ' +
      'watched total is a device that lost its tally, not a child who un-watched a lesson; ' +
      'finished stays finished; and a position past the end of the media is pulled back to ' +
      'it. The stored row is returned rather than the submitted numbers echoed, because ' +
      'those are different after the clamp. ' +
      'This is the one write in the API that records no audit event, and the reason is in ' +
      '0034: nineteen hundred children watching video would write millions of rows nobody ' +
      'reads. The row keeps when we heard it, what the phone claimed and which packet it ' +
      'was. Packets for children outside this person’s reach are dropped - a background ' +
      'queue cannot fix that by retrying, and refusing the batch would lose the good ' +
      'packets - and the attempt is recorded.',
  })
  @ApiCreatedResponse({ type: ProgressSyncResult })
  @ApiBadRequestResponse({ description: 'The same child and lesson appear twice in one batch.' })
  @ApiForbiddenResponse({ description: 'No write access to the LMS.' })
  sync(@Body() body: SyncProgress, @Req() request: Request): Promise<ProgressSyncResult> {
    const { tenantId, userId } = this.caller(request);
    return this.progress.sync(tenantId, userId, body);
  }

  @Post('checkpoint')
  @RequirePermission({
    module: 'smart_lms',
    level: 'W',
    // One child, so the guard can check reach itself here - unlike the batch
    // above, where it cannot.
    row: { kind: 'student', from: 'body', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'markCheckpoint',
    summary: 'A checkpoint result',
    description:
      'One of the four auditable decisions this module has, and the reason it is audited ' +
      'where the watch heartbeat is not: a score is a judgement about a child somebody may ' +
      'dispute, and there are a handful a term rather than thousands a day. The best attempt ' +
      'stands and every attempt is counted, so a child who scored 40 then 80 has two ' +
      'attempts and an 80. A percentage, because the total differs per checkpoint. These are ' +
      'auto-marked questions inside a lesson, not exam marks - those are a different schema ' +
      'and nothing here reaches them.',
  })
  @ApiCreatedResponse({ type: ProgressRecord })
  @ApiBadRequestResponse({ description: 'That library item is not a checkpoint.' })
  @ApiNotFoundResponse({ description: 'No such child or library item at this school.' })
  checkpoint(@Body() body: MarkCheckpoint, @Req() request: Request): Promise<ProgressRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.progress.markCheckpoint(tenantId, userId, body);
  }

  /** The two things every handler here needs, refused together rather than twice. */
  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
