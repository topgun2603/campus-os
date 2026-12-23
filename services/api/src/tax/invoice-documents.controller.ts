import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiNotImplementedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { InvoiceDocumentsService } from './invoice-documents.service';
import { FeeBillDocumentQuery, InvoiceDocumentQuery, StudentBillsDocumentQuery } from './invoice-documents.dto';

/**
 * The printable invoice (S2-PAY-09), served to the school and the payer and
 * never at a public address: both routes need a signed-in caller who passes the
 * same check as reading the thing itself, and the response is `private,
 * no-store` so no shared cache keeps a family's bill.
 */
@ApiTags('finance')
@Controller({ version: '1' })
export class InvoiceDocumentsController {
  constructor(private readonly documents: InvoiceDocumentsService) {}

  @Get('finance/invoices/:invoiceId/document')
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'R',
    row: { kind: 'invoice', from: 'params', key: 'invoiceId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('text/html', 'application/pdf')
  @ApiOperation({
    operationId: 'renderFeeInvoice',
    summary: 'One bill, printable: a tax invoice or a bill of supply',
    description:
      'A tax invoice when the supply is taxable and a bill of supply when it is exempt ' +
      '(tuition), carrying the number from its series, the supplier’s GSTIN where the ' +
      'school has one, and on a tax invoice the place of supply and the CGST and SGST ' +
      'or IGST split. English by default, Tamil with ?lang=ta, Hindi with ?lang=hi. HTML by default, which ' +
      'prints from any browser; PDF needs Chromium, which this image does not ship, ' +
      'and answers 501 with a sentence. A guardian reads their own children’s, staff ' +
      'the children they reach. A draft is not a bill and is not found.',
  })
  @ApiOkResponse({ description: 'The document.' })
  @ApiNotImplementedResponse({ description: 'PDF rendering is not available in this deployment.' })
  @ApiNotFoundResponse({ description: 'No such bill, or it is still a draft.' })
  @ApiForbiddenResponse({
    description:
      'No read access to invoicing and payments, or the bill is not a child of the ' +
      'caller’s reach - the same answer for another family’s bill, another school’s and ' +
      'an id that names nothing.',
  })
  async feeInvoice(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Query() query: FeeBillDocumentQuery,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId } = who(request);
    const doc = await this.documents.feeInvoice(
      tenantId,
      invoiceId,
      query.lang ?? 'en',
      query.format ?? 'html',
      query.copies ?? 'one',
    );
    send(response, doc);
  }

  @Get('finance/students/:studentId/bills/document')
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'R',
    row: { kind: 'student', from: 'params', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('text/html', 'application/pdf')
  @ApiOperation({
    operationId: 'renderStudentBills',
    summary: 'Every bill of one pupil’s academic year, printable, a page each',
    description:
      'The same page as one bill, for each of the pupil’s bills in the year, oldest instalment ' +
      'first (S4-API-132). The reach is the pupil’s: a guardian their own children, staff the ' +
      'children they reach. Drafts are left out; a year with no bills is not found.',
  })
  @ApiOkResponse({ description: 'The document.' })
  @ApiNotImplementedResponse({ description: 'PDF rendering is not available in this deployment.' })
  @ApiNotFoundResponse({ description: 'No bills for this pupil in that academic year.' })
  @ApiForbiddenResponse({ description: 'No read access to invoicing and payments, or the pupil is out of reach.' })
  async studentBills(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Query() query: StudentBillsDocumentQuery,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId } = who(request);
    const doc = await this.documents.studentBills(
      tenantId,
      studentId,
      query.academicYear,
      query.lang ?? 'en',
      query.format ?? 'html',
      query.copies ?? 'one',
    );
    send(response, doc);
  }

  @Get('finance/payments/:paymentId/receipt')
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'R',
    row: { kind: 'payment', from: 'params', key: 'paymentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('text/html', 'application/pdf')
  @ApiOperation({
    operationId: 'renderFeeReceipt',
    summary: 'A fee receipt for one payment, printable',
    description:
      'What a family is handed for money paid (S4-API-133): the receipt number and date, the pupil, ' +
      'the bill it was paid against, the amount in figures and words, how it was paid, and what the ' +
      'bill still owed after it. Only a payment that succeeded, or was later refunded, and carries a ' +
      'receipt number is a receipt. The reach is the payment’s, as for reading it.',
  })
  @ApiOkResponse({ description: 'The document.' })
  @ApiNotImplementedResponse({ description: 'PDF rendering is not available in this deployment.' })
  @ApiNotFoundResponse({ description: 'No such receipt: no payment, or one that failed, is pending, or has no number.' })
  @ApiForbiddenResponse({ description: 'No read access to invoicing and payments, or the payment is out of reach.' })
  async feeReceipt(
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Query() query: FeeBillDocumentQuery,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId } = who(request);
    const doc = await this.documents.receipt(tenantId, paymentId, query.lang ?? 'en', query.format ?? 'html', query.copies ?? 'one');
    send(response, doc);
  }

  @Get('learning/purchases/:id/document')
  @RequirePermission({ module: 'course_purchases', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('text/html', 'application/pdf')
  @ApiOperation({
    operationId: 'renderCoursePurchaseInvoice',
    summary: 'One course purchase’s invoice, printable',
    description:
      'For the person who bought, or finance (R on invoicing_payments through a grant with ' +
      'no scope). The same document, the same languages and the same formats as a fee ' +
      'bill. A purchase that has not been paid has no invoice yet and is not found.',
  })
  @ApiOkResponse({ description: 'The document.' })
  @ApiNotImplementedResponse({ description: 'PDF rendering is not available in this deployment.' })
  @ApiNotFoundResponse({ description: 'No such purchase that this person may see, or not yet invoiced.' })
  async coursePurchase(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: InvoiceDocumentQuery,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId, userId } = who(request);
    const doc = await this.documents.coursePurchase(
      tenantId,
      userId,
      id,
      query.lang ?? 'en',
      query.format ?? 'html',
    );
    send(response, doc);
  }
}

function send(response: Response, doc: { contentType: string; body: Buffer; filename: string }): void {
  response.setHeader('content-type', doc.contentType);
  response.setHeader('content-disposition', `inline; filename="${doc.filename}"`);
  response.setHeader('cache-control', 'private, no-store');
  response.send(doc.body);
}

function who(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
