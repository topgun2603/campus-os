import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { PupilConsentService } from './consent.service';
import {
  ConsentGapPage,
  ConsentGapQuery,
  ConsentPupilParams,
  ConsentRecorded,
  PupilConsent,
  RecordConsentGrant,
  RecordConsentWithdrawal,
} from './consent.dto';

const PUPIL = { kind: 'student', from: 'params', key: 'studentId' } as const;

/**
 * Consent evidence (S4-API-06, ADR-0018). See PupilConsentService.
 *
 * Every route needs the `consent` module and reaches only the pupils the
 * caller's grant reaches: a class teacher their own sections, a principal the
 * school. Parents hold no preset cell; a school that gives a guardian one
 * reaches only their own children.
 */
@ApiTags('consent')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'consent', version: '1' })
export class ConsentController {
  constructor(private readonly consent: PupilConsentService) {}

  @Get('gaps')
  @RequirePermission({ module: 'consent', level: 'R' })
  @ApiOperation({
    operationId: 'listConsentGaps',
    summary: 'Pupils with no consent in force for a purpose',
    description:
      'Enrolled pupils in the caller’s reach whose latest record for the purpose is a withdrawal, or who have ' +
      'none on record. The school closes these; the platform resolves none of them.',
  })
  @ApiOkResponse({ type: ConsentGapPage })
  @ApiForbiddenResponse({ description: 'No read access to consent.' })
  gaps(@Query() query: ConsentGapQuery, @Req() request: Request): Promise<ConsentGapPage> {
    const { tenantId, userId } = caller(request);
    return this.consent.gaps(tenantId, userId, query);
  }

  @Get('pupils/:studentId')
  @RequirePermission({ module: 'consent', level: 'R', row: PUPIL })
  @ApiOperation({
    operationId: 'getPupilConsent',
    summary: 'A pupil’s consent: where each purpose stands, and every record',
  })
  @ApiOkResponse({ type: PupilConsent })
  @ApiForbiddenResponse({ description: 'No read access to consent, or a pupil outside the caller’s reach.' })
  @ApiNotFoundResponse({ description: 'No such pupil at this school.' })
  pupil(@Param() params: ConsentPupilParams, @Req() request: Request): Promise<PupilConsent> {
    const { tenantId } = caller(request);
    return this.consent.pupil(tenantId, params.studentId);
  }

  @Post('pupils/:studentId/grants')
  @HttpCode(201)
  @RequirePermission({ module: 'consent', level: 'W', row: PUPIL })
  @ApiOperation({
    operationId: 'recordConsentGrant',
    summary: 'Record the consent a guardian gave',
    description:
      'The evidence the school collected: who, how it was verified, when, the notice version and the school’s own ' +
      'record. Appended to the history and audited in the same transaction. A repeated idempotency key records ' +
      'nothing and answers with the first.',
  })
  @ApiCreatedResponse({ type: ConsentRecorded })
  @ApiConflictResponse({
    description: 'A later record is already on file for this purpose, or the idempotency key recorded something else.',
  })
  @ApiForbiddenResponse({ description: 'No write access to consent, a pupil outside reach, or a support session.' })
  @ApiNotFoundResponse({ description: 'No such pupil at this school.' })
  @ApiUnprocessableEntityResponse({ description: 'Dated in the future, or a guardian who is not this pupil’s.' })
  grant(
    @Param() params: ConsentPupilParams,
    @Body() body: RecordConsentGrant,
    @Req() request: Request,
  ): Promise<ConsentRecorded> {
    const { tenantId, userId } = caller(request);
    return this.consent.grant(tenantId, userId, params.studentId, body);
  }

  @Post('pupils/:studentId/withdrawals')
  @HttpCode(201)
  @RequirePermission({ module: 'consent', level: 'W', row: PUPIL })
  @ApiOperation({
    operationId: 'recordConsentWithdrawal',
    summary: 'Record that a guardian withdrew consent',
    description:
      'Takes effect the moment it is recorded: processing that needs this consent is refused from then on. ' +
      'Appended to the history and audited in the same transaction. Replay-safe on the idempotency key.',
  })
  @ApiCreatedResponse({ type: ConsentRecorded })
  @ApiConflictResponse({
    description: 'A later record is already on file for this purpose, or the idempotency key recorded something else.',
  })
  @ApiForbiddenResponse({ description: 'No write access to consent, a pupil outside reach, or a support session.' })
  @ApiNotFoundResponse({ description: 'No such pupil at this school.' })
  @ApiUnprocessableEntityResponse({ description: 'Dated in the future, or a guardian who is not this pupil’s.' })
  withdraw(
    @Param() params: ConsentPupilParams,
    @Body() body: RecordConsentWithdrawal,
    @Req() request: Request,
  ): Promise<ConsentRecorded> {
    const { tenantId, userId } = caller(request);
    return this.consent.withdraw(tenantId, userId, params.studentId, body);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
