import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Req, UnauthorizedException, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { memoryStorage } from 'multer';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { AssignmentsService, MAX_HANDED_IN_BYTES, MAX_HANDED_IN_FILES } from './assignments.service';
import type { HandIn } from './assignments.service';
import { CourseAssignmentForAuthor, CourseAssignmentForLearner, SetCourseAssignment } from './learning.dto';

/** The multipart a hand-in is: words, files and the attempt's key. */
export const HAND_IN_BODY = {
  schema: {
    type: 'object',
    required: ['idempotencyKey'],
    properties: {
      body: { type: 'string', maxLength: 20000, description: 'The learner\'s words, where the assignment takes them.' },
      idempotencyKey: { type: 'string', maxLength: 200, description: 'Stable across retries of one hand-in.' },
      files: { type: 'array', items: { type: 'string', format: 'binary' }, description: 'Up to 5: PDF, Word, PowerPoint or pictures, 20 MB each.' },
    },
  },
};

export const handInFiles = () =>
  FilesInterceptor('files', MAX_HANDED_IN_FILES, { storage: memoryStorage(), limits: { fileSize: MAX_HANDED_IN_BYTES, files: MAX_HANDED_IN_FILES } });

/** A multipart hand-in, read into what the service takes. */
export function readHandIn(request: Request): HandIn {
  const files = (request as Request & { files?: HandIn['files'] }).files;
  const fields = (request.body ?? {}) as Record<string, unknown>;
  const body = fields['body'];
  const key = fields['idempotencyKey'];
  return {
    body: typeof body === 'string' ? body : null,
    files: Array.isArray(files) ? files : [],
    idempotencyKey: typeof key === 'string' ? key : '',
  };
}

/**
 * Course assignments in a school's own library (S4-API-33): the brief on
 * smart_lms W, handing in by whoever may open the lesson. A network buyer's
 * hand-in, and the teacher's inbox and review, are in NetworkAssignmentsController.
 */
@ApiTags('learning')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'learning/content', version: '1' })
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentsService) {}

  private caller(request: Request): { tenantId: string; userId: string; label: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub, label: context.actorLabel ?? 'A learner' };
  }

  @Get(':id/assignment')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiOperation({ operationId: 'getCourseAssignment', summary: 'An assignment: its brief, and the caller\'s rounds of work with feedback' })
  @ApiOkResponse({ type: CourseAssignmentForLearner })
  @ApiNotFoundResponse({ description: 'No such assignment, or nobody has written its brief yet.' })
  @ApiResponse({ status: 402, description: 'A premium assignment in a course the caller does not hold.' })
  forLearner(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<CourseAssignmentForLearner> {
    const { tenantId, userId } = this.caller(request);
    return this.assignments.forLearner(tenantId, userId, id);
  }

  @Post(':id/assignment/submissions')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @UseInterceptors(handInFiles())
  @ApiConsumes('multipart/form-data')
  @ApiBody(HAND_IN_BODY)
  @ApiOperation({
    operationId: 'handInCourseAssignment',
    summary: 'Hand in work: words and files',
    description: 'Before review it replaces the current round; after "needs work" it starts the next. A replayed key changes nothing. Audited.',
  })
  @ApiCreatedResponse({ type: CourseAssignmentForLearner })
  @ApiUnprocessableEntityResponse({ description: 'Nothing handed in, or what the assignment does not take.' })
  @ApiConflictResponse({ description: 'Already passed.' })
  handIn(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<CourseAssignmentForLearner> {
    const { tenantId, userId, label } = this.caller(request);
    return this.assignments.handIn(tenantId, userId, label, id, readHandIn(request));
  }

  @Get(':id/assignment/edit')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({ operationId: 'getCourseAssignmentForAuthor', summary: 'The assignment as its author edits it' })
  @ApiOkResponse({ type: CourseAssignmentForAuthor })
  forAuthor(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<CourseAssignmentForAuthor> {
    const { tenantId, userId } = this.caller(request);
    return this.assignments.forAuthor(tenantId, userId, id);
  }

  @Put(':id/assignment')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({
    operationId: 'setCourseAssignment',
    summary: 'Write or rewrite an assignment\'s brief and what it takes',
    description: 'The brief is sanitised as a text lesson is. Each change is a version; a reviewed assignment goes back to review. Audited.',
  })
  @ApiOkResponse({ type: CourseAssignmentForAuthor })
  @ApiUnprocessableEntityResponse({ description: 'Not an assignment, an empty brief, or one that takes nothing.' })
  save(@Param('id', ParseUUIDPipe) id: string, @Body() body: SetCourseAssignment, @Req() request: Request): Promise<CourseAssignmentForAuthor> {
    const { tenantId, userId } = this.caller(request);
    return this.assignments.save(tenantId, userId, id, body);
  }
}
