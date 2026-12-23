import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { BounceCheque, BouncedCheque } from './counter-payments.dto';
import { CounterPaymentsService } from './counter-payments.service';

/** What the office does to a counter payment after it was recorded (S4-API-140). */
@ApiTags('payments')
@Controller({ path: 'finance/payments', version: '1' })
export class CounterPaymentsController {
  constructor(private readonly counter: CounterPaymentsService) {}

  @Post(':paymentId/bounce')
  @HttpCode(200)
  /*
   * The same pen that recorded the cheque, and the payment is a row the guard
   * walks to its bill: a clerk on one campus marks nothing on another's.
   */
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'W',
    row: { kind: 'payment', from: 'params', key: 'paymentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'bounceCheque',
    summary: 'Mark a cheque taken at the counter as returned unpaid by the bank',
    description:
      'The payment becomes failed, so the bill owes the cheque’s amount again, in one ' +
      'transaction with its audit event. The receipt number is kept and the printed history ' +
      'shows the cheque struck through. Only a counter cheque that is still counted can be ' +
      'returned; a cheque re-presented and cleared is recorded again as a new counter payment. ' +
      'Needs W on invoicing_payments.',
  })
  @ApiBody({ type: BounceCheque })
  @ApiOkResponse({ type: BouncedCheque })
  @ApiBadRequestResponse({ description: 'No reason, or a malformed date.' })
  @ApiForbiddenResponse({
    description:
      'The caller may not take fees, or the payment is out of their reach - the same answer for ' +
      'another campus’s, another school’s, and an id that names no payment.',
  })
  @ApiConflictResponse({ description: 'The cheque is already marked returned.' })
  @ApiUnprocessableEntityResponse({
    description: 'Not a counter cheque, already refunded, or a return date before it was handed in or in the future.',
  })
  bounce(
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() body: BounceCheque,
    @Req() request: Request,
  ): Promise<BouncedCheque> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    if (!claims || !currentContext()) throw new UnauthorizedException('Sign-in required.');
    return this.counter.bounce(paymentId, body);
  }
}
