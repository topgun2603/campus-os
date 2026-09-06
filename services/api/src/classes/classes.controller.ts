import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { ClassesService } from './classes.service';
import { ClassList, ListClassesQuery } from './classes.dto';

@ApiTags('classes')
@Controller({ path: 'classes', version: '1' })
export class ClassesController {
  constructor(private readonly classes: ClassesService) {}

  @Get()
  // The same module as the student list, because it is the same data narrowed
  // the same way. A separate "classes" module would be a second permission for
  // one fact, and a school would eventually set the two differently.
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listClasses',
    summary: 'The classes and sections this person reaches',
    description:
      'What a filter chip is made of. Narrowed exactly as the student list is: a class ' +
      'teacher gets their own sections, a parent the classes their children sit in, a ' +
      'principal the school. A section this person reaches no student in is not returned, ' +
      'because a chip that opens an empty list reads as a broken screen rather than as a ' +
      'permission.',
  })
  @ApiOkResponse({ type: ClassList })
  @ApiForbiddenResponse({ description: 'No read access to student records.' })
  list(@Query() query: ListClassesQuery, @Req() request: Request): Promise<ClassList> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    return this.classes.list(context.tenantId, claims.sub, query);
  }
}
