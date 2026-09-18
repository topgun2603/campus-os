import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { StudentsService } from './students.service';
import {
  CreateStudent,
  ListStudentsQuery,
  StudentPage,
  StudentRecord,
  UpdateStudent,
} from './students.dto';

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

  /** The two things every handler here needs, refused together rather than twice. */
  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
