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
 * Both routes require W on `learning_progress`, not on `smart_lms`
 * (S3-API-15). Recording what a learner did is the one write the people the
 * learning belongs to have to make - a pupil on their own phone, a parent
 * holding theirs - and W on smart_lms would also let them author library
 * content, replace a playlist and moderate chat. So recording is a cell of
 * its own, in authz/default-matrix.json, and the preset parent and pupil
 * rows hold W on it.
 *
 * Whose progress is never this file's question, and never the role's. It is
 * the grant's row scope: own_children reaches a parent's children, own_record
 * a pupil's own student row, own_sections a class teacher's sections. A
 * parent's W on this module writes for their own child and for nobody else's
 * because their grant reaches nobody else's - the checkpoint is refused by
 * the guard, the batch drops the packet and records that it did.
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
  @RequirePermission({ module: 'learning_progress', level: 'W' })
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
  @ApiForbiddenResponse({ description: 'No permission to record learning progress.' })
  sync(@Body() body: SyncProgress, @Req() request: Request): Promise<ProgressSyncResult> {
    const { tenantId, userId } = this.caller(request);
    return this.progress.sync(tenantId, userId, body);
  }

  @Post('checkpoint')
  @RequirePermission({
    module: 'learning_progress',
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
