import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotImplementedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { CertificatesService } from './certificates.service';
import {
  CancelCertificate,
  CertificateQuery,
  CertificateSummary,
  CertificateTypeOption,
  IssueCertificate,
  RenderQuery,
} from './certificates.dto';

/**
 * Certificates.
 *
 * Gated on student_records: a certificate states facts about a child from
 * the child's record, and whoever may read the record is who may say what
 * it contains. Issuing is W, because issuing one consumes a number from a
 * register that can never skip and never reuse.
 *
 * And reached as the child is. Whoever may read records may read the
 * records of the children their grant covers - a class teacher their own
 * sections - so every route that names a child, or a certificate about one,
 * declares that row, and the guard answers one 403 for a child out of reach,
 * a child at another school and an id that names nobody. The register
 * without a child named is the reachable children's certificates only.
 */
@ApiTags('certificates')
@Controller({ path: 'certificates', version: '1' })
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @Get()
  @RequirePermission({
    module: 'student_records',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listCertificates',
    summary: 'The register, newest first',
    description:
      'Cancelled certificates are listed too, with their reason. They keep their ' +
      'numbers and are never deleted, so the paper somebody is holding still matches a ' +
      'row. Only the certificates of students the caller reaches are listed; naming a ' +
      'student outside that reach is refused.',
  })
  @ApiOkResponse({ type: [CertificateSummary] })
  @ApiForbiddenResponse({
    description:
      'No read access to student records, or the named student is not one the caller ' +
      'reaches - the same answer for another section, another school and an id that ' +
      'names nobody.',
  })
  list(@Query() query: CertificateQuery, @Req() request: Request): Promise<CertificateSummary[]> {
    const { tenantId, userId } = who(request);
    return this.certificates.list(tenantId, userId, query);
  }

  /*
   * Declared before ':id/document' matters less here than it looks - Nest
   * matches static segments first - but it is written above the parameterised
   * routes anyway, because a reader checking whether 'types' could be
   * swallowed by ':id' should not have to know that.
   */
  @Get('types')
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listCertificateTypes',
    summary: 'What a school issues, and which years it has numbers for',
    description:
      'A form asking for a typeId has to be able to offer the list. Each type carries ' +
      'the periods it has a numbering series open for and what the next number will ' +
      'look like, so the screen can show the shape of the document before anybody ' +
      'commits to it, and can say plainly when a year has no series rather than ' +
      'offering it and answering 422.',
  })
  @ApiOkResponse({ type: [CertificateTypeOption] })
  types(@Req() request: Request): Promise<CertificateTypeOption[]> {
    const { tenantId } = who(request);
    return this.certificates.types(tenantId);
  }

  @Post()
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    // A replacement names the certificate it replaces, and that has to be in
    // reach too: otherwise a class teacher could mark another section's
    // certificate superseded by issuing one of their own. Absent, it names
    // nothing and is not asked about.
    row: [
      { kind: 'student', from: 'body', key: 'studentId' },
      { kind: 'certificate', from: 'body', key: 'supersedesId' },
    ],
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'issueCertificate',
    summary: 'Issue one, taking the next number in its series',
    description:
      'The number is allocated inside the same transaction that writes the ' +
      'certificate, so a failure returns it rather than burning it - which is the whole ' +
      'reason the series is a counter row and not a sequence. A school with no series ' +
      'for the year is told so rather than having one invented: the prefix and the ' +
      'width are its decisions. A replacement (`supersedesId`) replaces a certificate ' +
      'of the same student, and one the caller reaches.',
  })
  @ApiOkResponse({ type: CertificateSummary })
  @ApiUnprocessableEntityResponse({
    description:
      'No series for that year at that campus, or `supersedesId` is another student’s ' +
      'certificate.',
  })
  @ApiForbiddenResponse({
    description:
      'No write access to student records, or the student - or the certificate being ' +
      'replaced - is not one the caller reaches, including one that does not exist. ' +
      'Nothing is allocated or written.',
  })
  issue(@Body() body: IssueCertificate, @Req() request: Request): Promise<CertificateSummary> {
    const { name } = who(request);
    return this.certificates.issue(body, name);
  }

  @Post(':id/cancel')
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    row: { kind: 'certificate', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'cancelCertificate',
    summary: 'Cancel one, keeping its number',
    description:
      'The only way to undo an issue: the application has no DELETE on this table at ' +
      'all. Numbers are never skipped and never reused, which is what makes the ' +
      'register answerable.',
  })
  @ApiOkResponse({ type: CertificateSummary })
  @ApiConflictResponse({ description: 'Already cancelled.' })
  @ApiForbiddenResponse({
    description:
      'No write access to student records, or the certificate is about a student the ' +
      'caller does not reach - the same answer as for an id that names no certificate.',
  })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CancelCertificate,
  ): Promise<CertificateSummary> {
    return this.certificates.cancel(id, body);
  }

  @Get(':id/document')
  @RequirePermission({
    module: 'student_records',
    level: 'R',
    row: { kind: 'certificate', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('text/html', 'application/pdf')
  @ApiOperation({
    operationId: 'renderCertificate',
    summary: 'The document, as HTML or PDF',
    description:
      'HTML by default and it is the real document - the same markup a browser would ' +
      'print. PDF needs Chromium, which this image does not ship: a browser is about ' +
      '400MB on top of a 449MB image and a second process competing for the task’s ' +
      '512MB. Asking for PDF without it answers 501 with a sentence rather than ' +
      'pretending.',
  })
  @ApiNotImplementedResponse({ description: 'PDF rendering is not available in this deployment.' })
  @ApiForbiddenResponse({
    description:
      'No read access to student records, or the certificate is about a student the caller ' +
      'does not reach - the same answer as for an id that names no certificate.',
  })
  async document(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: RenderQuery,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId } = who(request);
    const doc = await this.certificates.render(tenantId, id, query.format ?? 'html');

    response.setHeader('content-type', doc.contentType);
    /*
     * inline, not attachment.
     *
     * A clerk checking a certificate wants to look at it; a download that
     * lands in a folder and has to be opened is a worse version of the same
     * thing. The filename is still there for when they do save it.
     */
    response.setHeader('content-disposition', `inline; filename="${doc.filename}"`);
    response.send(doc.body);
  }
}

function who(request: Request): { tenantId: string; userId: string; name: string | undefined } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub, name: context.actorLabel };
}
