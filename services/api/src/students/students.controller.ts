import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { etagFor } from '../storage/storage.service';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { StudentsService } from './students.service';
import {
  CreateStudent,
  ImportResult,
  ImportStudents,
  ListStudentsQuery,
  StudentAdmission,
  StudentPage,
  StudentRecord,
  UpdateStudent,
} from './students.dto';

/**
 * What a photograph may be.
 *
 * Three types a browser renders everywhere, and SVG deliberately absent: it is
 * a document that can carry script, so a school photograph that can run
 * JavaScript would be a stored XSS with a face on it. The same list is a CHECK
 * constraint in 0026 — the database refuses what this refuses, so a second
 * writer cannot store what this endpoint would not accept.
 */
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * 5 MB, and the console shrinks before it ever gets here.
 *
 * It was 2 MB on the reasoning that a passport photograph is 40 KB, which is
 * true of a scanned one and not of anything else. A phone camera and an image
 * generator both routinely produce more, and the first real photograph anybody
 * tried was refused with "File too large" - reported by the form as "the
 * photograph did not upload", which gave the reader nothing to do next.
 *
 * The console now resizes to a long edge of 1200px before uploading, so this
 * is a backstop rather than the thing anybody meets. Raising it alone would
 * have moved the failure to the next larger file and made every roster slower
 * to paint, because these images are served to draw a 40px avatar.
 */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

@ApiTags('students')
@Controller({ path: 'students', version: '1' })
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @Get()
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listStudents',
    summary: 'The student list behind the roster screen',
    description:
      'Narrowed three times over: to this school by row level security, to the students ' +
      'this person reaches by their grants and guardianships, and to the fields their ' +
      'role may see. A class teacher gets their own sections; a parent gets their own ' +
      'children; a principal gets the school.',
  })
  @ApiOkResponse({ type: StudentPage })
  @ApiForbiddenResponse({ description: 'No read access to student records.' })
  list(@Query() query: ListStudentsQuery, @Req() request: Request): Promise<StudentPage> {
    const { tenantId, userId } = this.caller(request);
    return this.students.list(tenantId, userId, query);
  }

  @Get(':id')
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStudent',
    summary: 'One student record',
    description: 'Masked exactly as the list is: a field the list withholds is withheld here too.',
  })
  @ApiOkResponse({ type: StudentRecord })
  @ApiNotFoundResponse({ description: 'No such student at this school.' })
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<StudentRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.students.get(tenantId, userId, id);
  }

  @Get(':id/admission')
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStudentAdmission',
    summary: 'The application this child came from',
    description:
      'The other end of the join enrolment writes. `null` for a child who never had an ' +
      'application \u2014 a school arriving with a roll already, a direct admission, a ' +
      'spreadsheet import \u2014 which is an ordinary state and not a missing record, so it ' +
      'is 200 with a null body rather than a 404. A 404 here means no such student.\n\n' +
      'Its own resource rather than a field on the student record, because that record is ' +
      'deliberately the list row plus its withheld fields and nothing else, so the two mask ' +
      'identically.',
  })
  @ApiOkResponse({ type: StudentAdmission })
  @ApiNotFoundResponse({ description: 'No such student at this school.' })
  admission(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<StudentAdmission | null> {
    const { tenantId } = this.caller(request);
    return this.students.admission(tenantId, id);
  }

  @Post()
  @RequirePermission({ module: 'student_records', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createStudent',
    summary: 'Admit a student directly',
    description:
      'The register beside the admissions pipeline, not instead of it. A school moving onto ' +
      'this product has a roll already, and a child who joined in March did not come through ' +
      'an enquiry form. Writing a note a role may not read is refused rather than ignored.',
  })
  @ApiCreatedResponse({ type: StudentRecord })
  @ApiConflictResponse({ description: 'That admission number is already in use.' })
  @ApiForbiddenResponse({ description: 'No write access, or a masked field was sent.' })
  create(@Body() body: CreateStudent, @Req() request: Request): Promise<StudentRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.students.create(tenantId, userId, body);
  }

  @Patch(':id')
  @RequirePermission({ module: 'student_records', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updateStudent',
    summary: 'Correct a student record, or change its status',
    description:
      'An absent field is left alone. Status lives here rather than behind a DELETE: a student ' +
      'who leaves becomes withdrawn or alumni and keeps every mark, invoice and attendance row ' +
      'that refers to them. There is no endpoint that removes the row.',
  })
  @ApiOkResponse({ type: StudentRecord })
  @ApiNotFoundResponse({ description: 'No such student at this school.' })
  @ApiForbiddenResponse({ description: 'No write access, or a masked field was sent.' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateStudent,
    @Req() request: Request,
  ): Promise<StudentRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.students.update(tenantId, userId, id, body);
  }

  @Post('import')
  @RequirePermission({ module: 'student_records', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'importStudents',
    summary: 'A spreadsheet of students, all of it or none of it',
    description:
      'Rows carry campus, class and section by name, because that is what a school’s own ' +
      'export holds. With dryRun the same work runs and is rolled back, so a preview is the ' +
      'real validation rather than a second implementation of it that can drift. Any problem ' +
      'anywhere rolls the whole file back and every problem is returned at once: a ' +
      'half-imported spreadsheet cannot be told from a whole one without reading the roster ' +
      'against the file.',
  })
  @ApiOkResponse({ type: ImportResult })
  @ApiForbiddenResponse({ description: 'No write access, or a field the caller may not write.' })
  importStudents(@Body() body: ImportStudents, @Req() request: Request): Promise<ImportResult> {
    const { tenantId, userId } = this.caller(request);
    return this.students.importStudents(tenantId, userId, body.rows, body.dryRun ?? false);
  }

  @Post(':id/photo')
  @RequirePermission({ module: 'student_records', level: 'W' })
  @UseInterceptors(
    FileInterceptor('photo', {
      // In memory, not on disk. The file store is what decides where bytes
      // land, and multer writing a temp file first would mean two places a
      // photograph exists and one of them nobody cleans up.
      storage: memoryStorage(),
      limits: { fileSize: MAX_PHOTO_BYTES, files: 1 },
    }),
  )
  @ApiBearerAuth('tenant-jwt')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    operationId: 'setStudentPhoto',
    summary: "Upload or replace a student's photograph",
    description:
      'JPEG, PNG or WebP, up to 2 MB. Replacing one removes the old object after the record ' +
      'points at the new one. Write access to the record is write access to its photograph.',
  })
  @ApiOkResponse({ type: StudentRecord })
  setPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() photo: { buffer: Buffer; mimetype: string; size: number } | undefined,
    @Req() request: Request,
  ): Promise<StudentRecord> {
    const { tenantId, userId } = this.caller(request);
    if (!photo) throw new BadRequestException('No photograph was sent.');
    if (!ALLOWED_PHOTO_TYPES.includes(photo.mimetype)) {
      throw new UnsupportedMediaTypeException('A photograph must be a JPEG, PNG or WebP.');
    }
    return this.students.setPhoto(tenantId, userId, id, photo.buffer, photo.mimetype);
  }

  @Get(':id/photo')
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStudentPhoto',
    summary: "A student's photograph",
    description:
      'Served through the API rather than as a link to the store, so that every request is ' +
      'checked again. A link would outlive the permission that produced it.',
  })
  @ApiNotFoundResponse({ description: 'No photograph, or no such student at this school.' })
  async photo(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId, userId } = this.caller(request);
    const { body, contentType } = await this.students.photo(tenantId, userId, id);

    response.setHeader('content-type', contentType);
    // Private: it is a child's face, and a shared cache must not hold it.
    response.setHeader('cache-control', 'private, max-age=300');
    response.setHeader('etag', etagFor(body));
    response.send(body);
  }

  /** The two things every handler here needs, refused together rather than twice. */
  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
