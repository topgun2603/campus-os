import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { FinanceService } from './finance.service';
import { StudentFeesService } from './student-fees.service';
import {
  CollectionSummary,
  FinanceQuery,
  OutstandingPage,
  OutstandingQuery,
  SettlementSummary,
  StudentFeesQuery,
  StudentInvoice,
  StudentPaymentInProgress,
  StudentReceipt,
} from './finance.dto';

/**
 * Three endpoints rather than one finance blob.
 *
 * They are asked at different moments by different people: a head asks for
 * the collection summary every morning, an accounts clerk works from the
 * outstanding list all day, and settlements are reconciled against a bank
 * statement once a week. One endpoint returning all three would make the
 * cheapest question pay for the most expensive one.
 *
 * All three are gated on invoicing_payments, which is the module a school
 * grants to its accounts staff and withholds from its teachers - and the
 * outstanding list is additionally narrowed to the students the caller may
 * see, so a class teacher with the module granted sees their own class's
 * arrears rather than the school's. The settlements are narrowed to nobody -
 * they are the school's escrow - so they need R through a grant with no scope,
 * and a parent's grant, narrowed to their own children, does not carry it
 * (S2-PAY-10). The collection summary and the outstanding list narrow to
 * whoever the caller reaches, so a parent sees their own children's.
 *
 * Three more, per child, for the family's own view (S2-API-21, S2-PAY-12):
 * one child's bills, receipts and payments still in progress, reached through the guard's row check
 * rather than a list filter, so a parent names a child and is refused
 * every child but their own.
 */
@ApiTags('finance')
@Controller({ path: 'finance', version: '1' })
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly studentFees: StudentFeesService,
  ) {}

  @Get('collection')
  @RequirePermission({ module: 'invoicing_payments', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getCollectionSummary',
    summary: 'Billed, collected and outstanding for an academic year',
    description:
      'Computed by the database over every matching invoice, not over a page of them. ' +
      'Void invoices are excluded: a voided invoice is one the school decided should not ' +
      'have existed, and leaving it in makes the collection rate look worse than it is ' +
      'and the arrears a debt nobody owes.',
  })
  @ApiOkResponse({ type: CollectionSummary })
  @ApiForbiddenResponse({ description: 'No read access to invoicing and payments.' })
  collection(@Query() query: FinanceQuery, @Req() request: Request): Promise<CollectionSummary> {
    const { tenantId, userId } = who(request);
    return this.finance.collection(tenantId, userId, query);
  }

  @Get('outstanding')
  @RequirePermission({ module: 'invoicing_payments', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getOutstanding',
    summary: 'Who owes what, biggest debt first',
    description:
      'Grouped by student rather than by invoice, because the call an accounts clerk ' +
      'makes is to a family and not to a document. Paged and sorted by the server: ' +
      'ordering one page of twenty out of ninety-six would look like a sort and not be ' +
      'one. The totals describe the whole result, not the page.',
  })
  @ApiOkResponse({ type: OutstandingPage })
  @ApiForbiddenResponse({ description: 'No read access to invoicing and payments.' })
  outstanding(@Query() query: OutstandingQuery, @Req() request: Request): Promise<OutstandingPage> {
    const { tenantId, userId } = who(request);
    return this.finance.outstanding(tenantId, userId, query);
  }

  @Get('settlements')
  // The school's money as a whole, narrowed to nobody: R through a grant that
  // names no scope (S2-PAY-10). The parent preset's R is narrowed to its own
  // children, and reads their bills and receipts, not the school's escrow.
  @RequirePermission({ module: 'invoicing_payments', level: 'R', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getSettlements',
    summary: 'Where the money is, in the escrow sense',
    description:
      'Funds never rest with the platform - the aggregator splits at settlement - so ' +
      'collected from a parent and arrived in the school account are different facts. ' +
      'The gap between them is what a bursar reconciles against a bank statement. The ' +
      'provider is reported only when the data has exactly one; DEC-02 is still open and ' +
      'nothing here assumes its answer.',
  })
  @ApiOkResponse({ type: SettlementSummary })
  @ApiForbiddenResponse({ description: 'No read access to invoicing and payments.' })
  settlements(@Query() query: FinanceQuery, @Req() request: Request): Promise<SettlementSummary> {
    const { tenantId } = who(request);
    return this.finance.settlements(tenantId, query);
  }

  /*
   * One child's bills and receipts (S2-API-21).
   *
   * R on invoicing_payments, and the child named in the query is a row the
   * guard asks about: a guardian reaches their own children through
   * student_guardian whatever their role, a bursar their campus, the
   * principal the school. Another family's child, another school's and an
   * id that names nobody all get the same 403, so the route cannot be used
   * to ask whether a child attends. The parent preset holds R here already
   * (it is how the Fees tab reads what each child owes); what it lacked was
   * a route that lists the bills themselves.
   */
  @Get('invoices')
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listStudentInvoices',
    summary: 'One child’s bills, newest due first',
    description:
      'Every issued, part-paid, paid or voided invoice of one child; drafts are not ' +
      'bills yet and are left out. A guardian reads their own children’s, staff the ' +
      'children they reach. Every amount is the database’s - net after concessions, ' +
      'paid from money that arrived, and owed the difference, zero on a voided bill.',
  })
  @ApiOkResponse({ type: [StudentInvoice] })
  @ApiForbiddenResponse({
    description:
      'No read access to invoicing and payments, or the child is not one the caller ' +
      'reaches - the same answer for another family’s child, another school’s and an ' +
      'id that names nobody.',
  })
  invoices(@Query() query: StudentFeesQuery, @Req() request: Request): Promise<StudentInvoice[]> {
    return this.studentFees.invoices(who(request).tenantId, query);
  }

  @Get('receipts')
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listStudentReceipts',
    summary: 'Money that arrived against one child’s bills, newest first',
    description:
      'Succeeded and refunded payments against the child’s invoices, with how and when ' +
      'each was paid and the reference a bank or the office asks for. A pending ' +
      'checkout and a failed attempt are not receipts and are not listed; nor is the ' +
      'rupee that registers a UPI mandate, or a course purchase.',
  })
  @ApiOkResponse({ type: [StudentReceipt] })
  @ApiForbiddenResponse({
    description:
      'No read access to invoicing and payments, or the child is not one the caller ' +
      'reaches - the same answer for another family’s child, another school’s and an ' +
      'id that names nobody.',
  })
  receipts(@Query() query: StudentFeesQuery, @Req() request: Request): Promise<StudentReceipt[]> {
    return this.studentFees.receipts(who(request).tenantId, query);
  }

  @Get('payments-in-progress')
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listStudentPaymentsInProgress',
    summary: 'Payments started against one child’s bills that have not finished',
    description:
      'Checkouts opened against the child’s invoices - by the family in the app, or by ' +
      'the office - that the bank has not yet confirmed or refused, oldest first. These ' +
      'are the payments that hold part of a bill, so what is left to pay on an invoice ' +
      'is what it owes less these. A failed attempt took nothing and is never listed; ' +
      'a confirmed one is a receipt.',
  })
  @ApiOkResponse({ type: [StudentPaymentInProgress] })
  @ApiForbiddenResponse({
    description:
      'No read access to invoicing and payments, or the child is not one the caller ' +
      'reaches - the same answer for another family’s child, another school’s and an ' +
      'id that names nobody.',
  })
  inProgress(
    @Query() query: StudentFeesQuery,
    @Req() request: Request,
  ): Promise<StudentPaymentInProgress[]> {
    return this.studentFees.inProgress(who(request).tenantId, query);
  }
}

/** The signed-in person, or a 401 rather than a query with no tenant in it. */
function who(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
