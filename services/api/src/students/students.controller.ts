import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { StudentsService } from './students.service';
import {
  CreateStudent,
  DeleteStudent,
  StudentImportResult,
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

/** 2 MB. A passport photograph is 40 KB; this is room for a phone camera. */
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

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
  /*
   * With `row`: the record behind a roster row is reached the way the row
   * is. A class teacher's list is their own sections, and so is what they
   * can open by id - otherwise the list is a filter in front of an open door.
   */
  @RequirePermission({
    module: 'student_records',
    level: 'R',
    row: { kind: 'student', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStudent',
    summary: 'One student record',
    description:
      'Masked exactly as the list is, and reached exactly as the list is: a field the list ' +
      'withholds is withheld here too, and a student the list does not show is not here either.',
  })
  @ApiOkResponse({ type: StudentRecord })
  @ApiForbiddenResponse({
    description:
      'No read access to student records, or a student outside this person’s reach - which ' +
      'includes a student at another school and an id that names nobody, so the answer cannot ' +
      'be used to ask whether a child exists.',
  })
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<StudentRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.students.get(tenantId, userId, id);
  }

  @Get(':id/admission')
  // With `row`, as the record has: where a child came from is a fact about
  // the child, and as private as they are.
  @RequirePermission({
    module: 'student_records',
    level: 'R',
    row: { kind: 'student', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStudentAdmission',
    summary: 'The application this child came from',
    description:
      'The other end of the join enrolment writes. `null` for a child who never had an ' +
      'application — a school arriving with a roll already, a direct admission, a ' +
      'spreadsheet import — which is an ordinary state and not a missing record, so it ' +
      'is 200 with a null body rather than an error.\n\n' +
      'Its own resource rather than a field on the student record, because that record is ' +
      'deliberately the list row plus its withheld fields and nothing else, so the two mask ' +
      'identically.',
  })
  @ApiOkResponse({ type: StudentAdmission })
  @ApiForbiddenResponse({
    description:
      'No read access to student records, or a student outside this person’s reach - which ' +
      'includes a student at another school and an id that names nobody, so the answer cannot ' +
      'be used to ask whether a child exists.',
  })
  admission(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<StudentAdmission | null> {
    const { tenantId } = this.caller(request);
    return this.students.admission(tenantId, id);
  }

  @Post()
  /*
   * With `placement`: a class teacher who may write records may admit a child
   * into their own section, and the guard asks before anything is written.
   * No section means the whole campus has to be theirs, because a child
   * admitted unplaced is in nobody's section - including the person who
   * admitted them.
   */
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    placement: { from: 'body', sectionKey: 'sectionId', branchKey: 'branchId' },
  })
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
  @ApiForbiddenResponse({
    description:
      'No write access, a masked field was sent, or the section - or, with no section, the ' +
      'campus - is outside this person’s reach. A section at another school and an id that ' +
      'names nothing are answered the same way. Nothing is written or recorded.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'The section is on another campus than branchId: a student sits in a section of the ' +
      'campus they are enrolled at, and the database refuses the pair. Asked after reach, so ' +
      'only about a section the caller may place children in. Nothing is written or recorded.',
  })
  create(@Body() body: CreateStudent, @Req() request: Request): Promise<StudentRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.students.create(tenantId, userId, body);
  }

  @Patch(':id')
  /*
   * Both ends of a move: the student has to be within reach where they are
   * (`row`), and the section they are moved to has to be within reach too
   * (`placement`). Either alone lets a class teacher hand a child to a room
   * that is not theirs, or take one from it.
   */
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    row: { kind: 'student', from: 'params', key: 'id' },
    placement: { from: 'body', sectionKey: 'sectionId' },
  })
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
  @ApiForbiddenResponse({
    description:
      'No write access, a masked field was sent, or the student - or the section they are ' +
      'being moved to - is outside this person’s reach. A student at another school and an ' +
      'id that names nobody are answered the same way. Nothing is written or recorded.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'The section is on another campus than the student: moving a child to another campus is ' +
      'not a section change, and the database refuses it. Asked after reach. Nothing is ' +
      'written or recorded.',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateStudent,
    @Req() request: Request,
  ): Promise<StudentRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.students.update(tenantId, userId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  /*
   * W with `row`, as the amendment has: no role holds A on student records, and
   * a class teacher who may write their own sections' records may remove an
   * entry they made by mistake there, not anyone else's.
   */
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    row: { kind: 'student', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'deleteStudent',
    summary: 'Delete a student entered by mistake',
    description:
      'Only while nothing but admission setup refers to the child (guardian links, a bus seat ' +
      'nobody has ridden, a photograph). A student with attendance, marks, invoices, homework, ' +
      'library loans or any other history is refused with 409 `student_has_history` and a ' +
      '`history` list of kinds and counts: withdraw them instead (PATCH status). The reason is ' +
      'audited with a snapshot of the record.',
  })
  @ApiNoContentResponse({ description: 'Deleted.' })
  @ApiConflictResponse({
    description: 'The student has history; the body lists it. Withdraw instead.',
  })
  @ApiNotFoundResponse({ description: 'No such student at this school.' })
  @ApiForbiddenResponse({ description: 'No write access, or a student outside this person’s reach.' })
  async remove(@Param('id', ParseUUIDPipe) id: string, @Body() body: DeleteStudent): Promise<void> {
    await this.students.remove(id, body);
  }

  @Post('import')
  @RequirePermission({ module: 'student_records', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'importStudents',
    summary: 'A spreadsheet of students, all of it or none of it',
    description:
      "Rows carry campus, class and section by name, because that is what a school's own " +
      'export holds. With dryRun the same work runs and is rolled back, so a preview is the ' +
      'real validation rather than a second implementation of it that can drift. Any problem ' +
      'anywhere rolls the whole file back and every problem is returned at once: a ' +
      'half-imported spreadsheet cannot be told from a whole one without reading the roster ' +
      'against the file.\n\n' +
      'A row placed outside this person’s reach - a section that is not theirs, or no section ' +
      'at a campus they do not reach whole - is one of those problems, reported against its ' +
      'line like any other, so the file is refused and nothing is written. So is a row whose ' +
      'campus and class disagree: a student sits in a section of the campus they are enrolled at.',
  })
  @ApiOkResponse({ type: StudentImportResult })
  @ApiForbiddenResponse({ description: 'No write access, or a field the caller may not write.' })
  importStudents(
    @Body() body: ImportStudents,
    @Req() request: Request,
  ): Promise<StudentImportResult> {
    const { tenantId, userId } = this.caller(request);
    return this.students.importStudents(tenantId, userId, body.rows, body.dryRun ?? false, body.academicYear);
  }

  @Post(':id/photo')
  /*
   * With `row`: a photograph belongs to one child, and this says whose. A
   * class teacher who may write records may write their own sections' faces,
   * not the school's. The guard runs before the upload is read, so a refused
   * caller's file is never parsed, never stored, and never audited.
   */
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    row: { kind: 'student', from: 'params', key: 'id' },
  })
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
      'points at the new one. Write access to the record is write access to its photograph, ' +
      'for the students this person reaches: a class teacher their own sections, a principal ' +
      'the school.',
  })
  @ApiOkResponse({ type: StudentRecord })
  @ApiForbiddenResponse({
    description:
      'No write access to student records, or a student outside this person’s reach - which ' +
      'includes a student at another school and an id that names nobody, so the answer cannot ' +
      'be used to ask whether a child exists. Nothing is stored or recorded.',
  })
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
  /*
   * With `row`, as the upload has: the most identifying thing the system holds
   * about a child is as private as the child. Reading the roster is not
   * reading every face on it.
   */
  @RequirePermission({
    module: 'student_records',
    level: 'R',
    row: { kind: 'student', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStudentPhoto',
    summary: "A student's photograph",
    description:
      'Served through the API rather than as a link to the store, so that every request is ' +
      'checked again, reach included: a class teacher sees their own sections’ faces, a ' +
      'parent their own child’s. A link would outlive the permission that produced it.',
  })
  @ApiForbiddenResponse({
    description:
      'No read access to student records, or a student outside this person’s reach - which ' +
      'includes a student at another school and an id that names nobody, so the answer cannot ' +
      'be used to ask whether a child exists.',
  })
  @ApiNotFoundResponse({ description: 'This student has no photograph.' })
  async photo(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId, userId } = this.caller(request);
    const photo = await this.students.photo(tenantId, userId, id);

    response.setHeader('content-type', photo.contentType);
    response.setHeader('content-length', String(photo.size));
    // Private: it is a child's face, and a shared cache must not hold it.
    response.setHeader('cache-control', 'private, max-age=300');
    // The store's own validator. A photograph is never rewritten in place -
    // a replacement is a new key - so it changes exactly when the face does.
    response.setHeader('etag', photo.etag);

    // A request whose copy is current gets 304 and the store's stream is
    // closed unread: the point of the etag is a roster that does not re-fetch.
    if (request.fresh) {
      photo.body.destroy();
      response.status(304).end();
      return;
    }

    try {
      await pipeline(photo.body, response);
    } catch {
      // The client went away mid-photograph. pipeline has closed the store's
      // stream; there is nobody left to answer.
    }
  }

  /** The two things every handler here needs, refused together rather than twice. */
  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
