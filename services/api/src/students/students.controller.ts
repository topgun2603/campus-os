import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { StudentsService } from './students.service';
import { ListStudentsQuery, StudentPage } from './students.dto';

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
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    return this.students.list(context.tenantId, claims.sub, query);
  }
}
