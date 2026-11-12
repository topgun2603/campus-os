import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { ObjectStream } from '../storage/storage.service';
import { MAX_UPLOAD_BYTES } from '../storage/clean-upload';
import { StaffService } from './staff.service';
import { StaffFilesService, type UploadedBytes } from './staff-files.service';
import { StaffDocument, StaffFormOptions, UploadStaffDocument } from './staff.dto';

const STAFF_IN_PATH = { kind: 'staff', from: 'params', key: 'id' } as const;
const OUT_OF_REACH =
  'Not permitted, or a member of staff on a campus the caller’s grants do not cover - the same ' +
  'answer for another school and for an id that names nobody. Nothing is read or stored.';

/**
 * The staff form's lists, and a staff record's photograph and documents
 * (S4-API-77, S4-API-78).
 *
 * Every file route declares whose record it is, so the guard walks the staff
 * id to a campus before multer has read a byte: a refused caller's upload is
 * never parsed, stored or audited. Reading is R on staff_hr_payroll, changing
 * is W - a certificate is part of the record, as the phone number is.
 */
@ApiTags('staff')
@Controller({ path: 'staff', version: '1' })
export class StaffFilesController {
  constructor(
    private readonly staff: StaffService,
    private readonly staffFiles: StaffFilesService,
  ) {}

  @Get('form-options')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStaffFormOptions',
    summary: 'The staff form’s dropdowns, from the school’s Settings lists',
    description:
      'Designation, department, employment type, document type, gender and blood group, active ' +
      'options only, in the school’s own order. Gated with the register rather than with ' +
      'Settings, so a payroll clerk can fill the form without reading the student lists.',
  })
  @ApiOkResponse({ type: StaffFormOptions })
  formOptions(@Req() request: Request): Promise<StaffFormOptions> {
    return this.staff.formOptions(tenantOf(request));
  }

  // ---------------------------------------------------------------- photo

  @Post(':id/photo')
  @HttpCode(204)
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: STAFF_IN_PATH })
  @UseInterceptors(
    FileInterceptor('photo', { storage: memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES.photo, files: 1 } }),
  )
  @ApiBearerAuth('tenant-jwt')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { photo: { type: 'string', format: 'binary' } }, required: ['photo'] } })
  @ApiOperation({
    operationId: 'setStaffPhoto',
    summary: 'Upload or replace a staff photograph',
    description:
      'JPEG, PNG or WebP, up to 10 MB; stored as a 600-pixel square JPEG with its metadata ' +
      '(EXIF, GPS) removed. The type is read from the bytes, not the label.',
  })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  async setPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() photo: UploadedBytes | undefined,
    @Req() request: Request,
  ): Promise<void> {
    await this.staffFiles.setPhoto(tenantOf(request), id, photo);
  }

  @Delete(':id/photo')
  @HttpCode(204)
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'removeStaffPhoto', summary: 'Remove a staff photograph' })
  @ApiNotFoundResponse({ description: 'This person has no photograph.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  async removePhoto(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.staffFiles.removePhoto(id);
  }

  @Get(':id/photo')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getStaffPhoto', summary: 'A staff photograph' })
  @ApiNotFoundResponse({ description: 'This person has no photograph.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  async photo(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request, @Res() response: Response): Promise<void> {
    await send(request, response, await this.staffFiles.photo(tenantOf(request), id), null);
  }

  // ------------------------------------------------------------ documents

  @Get(':id/documents')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'listStaffDocuments', summary: 'A staff record’s certificates and documents' })
  @ApiOkResponse({ type: [StaffDocument] })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  documents(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<StaffDocument[]> {
    return this.staffFiles.documents(tenantOf(request), id);
  }

  @Post(':id/documents')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: STAFF_IN_PATH })
  @UseInterceptors(
    FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES.pdf, files: 1 } }),
  )
  @ApiBearerAuth('tenant-jwt')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'docType'],
      properties: {
        file: { type: 'string', format: 'binary', description: 'A PDF (20 MB) or a JPEG, PNG or WebP photo (10 MB).' },
        docType: { type: 'string', maxLength: 80, description: 'One of the Staff document type list.' },
        title: { type: 'string', maxLength: 120, description: 'Defaults to the document type.' },
      },
    },
  })
  @ApiOperation({
    operationId: 'addStaffDocument',
    summary: 'Upload a certificate or other document to a staff record',
    description:
      'A PDF up to 20 MB, or a JPEG, PNG or WebP photo up to 10 MB (re-encoded, metadata ' +
      'removed). docType is one of the school’s Staff document type list. Answers with the ' +
      'record’s documents as they now stand.',
  })
  @ApiOkResponse({ type: [StaffDocument] })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  addDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedBytes | undefined,
    @Body() body: UploadStaffDocument,
    @Req() request: Request,
  ): Promise<StaffDocument[]> {
    return this.staffFiles.addDocument(tenantOf(request), id, file, body);
  }

  @Get(':id/documents/:documentId/file')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStaffDocumentFile',
    summary: 'A staff document’s bytes, to preview or download',
    description: 'Served inline, so a browser previews a PDF or a photo; the file name is the cleaned one.',
  })
  @ApiNotFoundResponse({ description: 'No such document on this record.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  async documentFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { object, fileName } = await this.staffFiles.document(tenantOf(request), id, documentId);
    await send(request, response, object, fileName);
  }

  @Delete(':id/documents/:documentId')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'removeStaffDocument', summary: 'Remove a document from a staff record' })
  @ApiOkResponse({ type: [StaffDocument] })
  @ApiNotFoundResponse({ description: 'No such document on this record.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  removeDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Req() request: Request,
  ): Promise<StaffDocument[]> {
    return this.staffFiles.removeDocument(tenantOf(request), id, documentId);
  }
}

function tenantOf(request: Request): string {
  const claims = (request as Request & { claims?: unknown }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return context.tenantId;
}

/** Streams an object, private and revalidated, inline with a name when it has one. */
async function send(request: Request, response: Response, object: ObjectStream, fileName: string | null): Promise<void> {
  response.setHeader('content-type', object.contentType);
  response.setHeader('content-length', String(object.size));
  // Somebody's face or certificate: no shared cache may hold it.
  response.setHeader('cache-control', 'private, max-age=300');
  response.setHeader('etag', object.etag);
  // A stored PDF is the one thing here that could carry script; a sandboxed
  // response stops a browser running it in the console's origin.
  response.setHeader('content-security-policy', "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
  response.setHeader('x-content-type-options', 'nosniff');
  if (fileName) {
    response.setHeader('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  }
  if (request.fresh) {
    object.body.destroy();
    response.status(304).end();
    return;
  }
  try {
    await pipeline(object.body, response);
  } catch {
    // The client went away mid-file; nobody is left to answer.
  }
}
