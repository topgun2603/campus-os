import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { CoursesService } from './courses.service';
import { ChatService } from '../chat/chat.service';
import { ChatChannelDetail } from '../chat/chat.dto';
import { ProgressService } from './progress.service';
import {
  CourseDetail,
  CourseEnrolmentResult,
  CourseListQuery,
  CoursePage,
  CourseProgressReport,
  CreateCourse,
  EnrolInCourse,
  OpenCourseDiscussion,
  ReplacePlaylist,
  SetCourseCategory,
  StudentLessonProgress,
  UpdateCourse,
} from './learning.dto';

/** The playlist a class works through, and who is on it. */
@ApiTags('learning')
@Controller({ path: 'learning/courses', version: '1' })
export class CoursesController {
  constructor(
    private readonly courses: CoursesService,
    private readonly chat: ChatService,
    private readonly lessons: ProgressService,
  ) {}

  @Get()
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listCourses',
    summary: 'The course catalogue',
    description:
      'Narrowed to the campuses this person works at. Published courses first, then drafts: ' +
      'the catalogue a teacher opens is the live ones, and work in progress belongs below ' +
      'them.',
  })
  @ApiOkResponse({ type: CoursePage })
  @ApiForbiddenResponse({ description: 'No access to the LMS.' })
  list(@Query() query: CourseListQuery, @Req() request: Request): Promise<CoursePage> {
    const { tenantId, userId } = this.caller(request);
    return this.courses.list(tenantId, userId, query);
  }

  @Post()
  @RequirePermission({ module: 'smart_lms', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createCourse',
    summary: 'Start a course',
    description:
      'Created as a draft. A course is a course in a year: next July is a different set of ' +
      'children, and reusing the row would rewrite the progress of the ones who already ' +
      'finished it.',
  })
  @ApiCreatedResponse({ type: CourseDetail })
  @ApiConflictResponse({ description: 'That title is already taken for that class and year.' })
  create(@Body() body: CreateCourse, @Req() request: Request): Promise<CourseDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.courses.create(tenantId, userId, body);
  }

  @Get(':id')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getCourse',
    summary: 'One course and its playlist',
    description:
      'The playlist in position order, with each item’s "Locked" flag and whether finishing ' +
      'the course requires finishing it - and the course’s moderated discussion when one has ' +
      'been opened: its channel, its moderator, and the seat this person holds in it now.',
  })
  @ApiOkResponse({ type: CourseDetail })
  @ApiNotFoundResponse({ description: 'No such course at this school.' })
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<CourseDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.courses.get(tenantId, id, userId);
  }

  @Patch(':id')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updateCourse',
    summary: 'Change a course’s title, summary or language',
    description:
      'Only the fields sent change; a send that changes nothing writes nothing. A change to ' +
      'a course already offered to the network sends it back for review, as a lesson change ' +
      'does (S4-PUB-06).',
  })
  @ApiOkResponse({ type: CourseDetail })
  @ApiBadRequestResponse({ description: 'A blank title, or a language that is not an ISO 639 code.' })
  @ApiNotFoundResponse({ description: 'No such course here.' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCourse,
    @Req() request: Request,
  ): Promise<CourseDetail> {
    const { tenantId } = this.caller(request);
    return this.courses.update(tenantId, id, body);
  }

  @Post(':id/discussion')
  /*
   * W, like opening any other channel. The course's campus is checked in the
   * service against this person's reach - the guard has no branch to read
   * until the course is loaded.
   */
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'openCourseDiscussion',
    summary: 'Open the course’s moderated discussion',
    description:
      'One per course, moderated by the member of staff named here, who is seated as its ' +
      'moderator. Every child on the course - holding a seat or an enrolment - is seated in ' +
      'the same transaction as a student when they have a login of their own, and their ' +
      'guardians as observers, who read and do not post. From then on the database keeps the ' +
      'roster: a refund, a withdrawal or a child leaving the school ends the seat in the ' +
      'transaction that did it, and a new seat or enrolment adds one. Everything chat holds a ' +
      'group to holds here - an adult from the school is always in it, every seat proves what ' +
      'it claims, and nobody not on the course and not staff can be seated in it.',
  })
  @ApiCreatedResponse({ type: ChatChannelDetail })
  @ApiNotFoundResponse({ description: 'No such course at this school.' })
  @ApiForbiddenResponse({
    description: 'The moderator is not on the staff register, or the course is on another campus.',
  })
  @ApiConflictResponse({ description: 'That course already has its discussion.' })
  openDiscussion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: OpenCourseDiscussion,
    @Req() request: Request,
  ): Promise<ChatChannelDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.chat.openCourseDiscussion(tenantId, userId, id, body);
  }

  @Put(':id/category')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setCourseCategory',
    summary: 'File a course under a marketplace category',
    description:
      'Sets category_slug, which the marketplace filters by. A creator names one before ' +
      'submitting to the network. Changing it on a course already offered to the network ' +
      'sends it back for review.',
  })
  @ApiOkResponse({ type: CourseDetail })
  @ApiNotFoundResponse({ description: 'No such course here.' })
  @ApiUnprocessableEntityResponse({ description: 'No such marketplace category.' })
  setCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetCourseCategory,
    @Req() request: Request,
  ): Promise<CourseDetail> {
    const { tenantId } = this.caller(request);
    return this.courses.setCategory(tenantId, id, body.categorySlug);
  }

  @Put(':id/playlist')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'replaceCoursePlaylist',
    summary: 'Set the playlist, in order',
    description:
      'The list is the order: positions are assigned 1..n from it rather than sent, so a ' +
      'reorder is a list and not arithmetic every client has to get right. Unapproved ' +
      'content is refused by the database, not by this handler - nothing stops a teacher ' +
      'from asking, and nothing lets it through.',
  })
  @ApiOkResponse({ type: CourseDetail })
  @ApiBadRequestResponse({ description: 'The same lesson appears twice.' })
  @ApiUnprocessableEntityResponse({
    description: 'A lesson this school has not approved, or one that does not exist here.',
  })
  setPlaylist(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReplacePlaylist,
    @Req() request: Request,
  ): Promise<CourseDetail> {
    const { tenantId } = this.caller(request);
    return this.courses.setPlaylist(tenantId, id, body);
  }

  @Post(':id/publish')
  /*
   * A, like approving content. Publishing is putting a playlist in front of a
   * class, which is the same kind of act as approving what is in it - and the
   * matrix gives A on smart_lms to the HOD and the principal.
   */
  @RequirePermission({ module: 'smart_lms', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'publishCourse',
    summary: 'Publish a draft course',
    description:
      'An empty course is refused: a class would open onto an empty playlist. An archived ' +
      'one is refused too - last year’s completions are explained by the date it went live, ' +
      'so it is copied into a new course rather than republished.',
  })
  @ApiOkResponse({ type: CourseDetail })
  @ApiConflictResponse({ description: 'Already published, or archived.' })
  @ApiUnprocessableEntityResponse({ description: 'Nothing in the playlist.' })
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<CourseDetail> {
    const { tenantId } = this.caller(request);
    return this.courses.publish(tenantId, id);
  }

  @Post(':id/enrolments')
  /*
   * No `row` on the requirement, and that is deliberate rather than an
   * omission: the guard checks one student and a section is forty. Reach is
   * checked for every child inside the query that writes them, which is the
   * only place it cannot drift between the check and the write.
   */
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'enrolInCourse',
    summary: 'Put children on a course',
    description:
      'Idempotent: one row per child per course, so "assign to 8-C" pressed twice on a bad ' +
      'connection enrols each child once and says so. A child who was withdrawn is ' +
      'reinstated rather than inserted - the row is never deleted, because a child who was ' +
      'never enrolled and one whose row was removed would otherwise look the same. ' +
      'Children outside this person’s reach are not enrolled and not counted.',
  })
  @ApiCreatedResponse({ type: CourseEnrolmentResult })
  @ApiBadRequestResponse({ description: 'Neither a list of children nor a section.' })
  @ApiNotFoundResponse({ description: 'No such course at this school.' })
  enrol(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: EnrolInCourse,
    @Req() request: Request,
  ): Promise<CourseEnrolmentResult> {
    const { tenantId, userId } = this.caller(request);
    return this.courses.enrol(tenantId, userId, id, body);
  }

  @Get(':id/progress')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getCourseProgress',
    summary: 'How far each child got',
    description:
      'Computed as a join rather than read from a column: progress is keyed on the child ' +
      'and the lesson, not on the enrolment, because the same video sits in two courses and ' +
      '"did this child watch it" has one answer. So finishing a course is every required ' +
      'item having a completed progress row - and a child who watched a lesson in another ' +
      'course has watched it here too. Only the children this person reaches, which for a ' +
      'parent is their own.',
  })
  @ApiOkResponse({ type: CourseProgressReport })
  @ApiNotFoundResponse({ description: 'No such course at this school.' })
  progress(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<CourseProgressReport> {
    const { tenantId, userId } = this.caller(request);
    return this.courses.progress(tenantId, userId, id);
  }

  @Get(':id/progress/:studentId')
  /*
   * R on learning_progress, the module that records it (S3-API-15), and the
   * child declared as the row: the guard asks whether the caller reaches this
   * student before anything is read - a parent their own child, a pupil their
   * own record, a class teacher their sections. A classmate, another family's
   * child and an id at another school are all refused in the same words.
   */
  @RequirePermission({
    module: 'learning_progress',
    level: 'R',
    row: { kind: 'student', from: 'params', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStudentCourseProgress',
    summary: 'How far one child got, lesson by lesson',
    description:
      'Every lesson in the playlist in order, each with the stored progress row for this ' +
      'child - or null where nothing has been recorded - and whether the lesson is open: one ' +
      'marked "locked until the previous is complete" opens once the lesson before it has a ' +
      'completed row. Rows are keyed on the child and the lesson, not the course, so a lesson ' +
      'finished in another course counts here too.',
  })
  @ApiOkResponse({ type: StudentLessonProgress })
  @ApiForbiddenResponse({ description: 'Not permitted for this student.' })
  @ApiNotFoundResponse({ description: 'No such course at this school.' })
  studentProgress(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Req() request: Request,
  ): Promise<StudentLessonProgress> {
    const { tenantId } = this.caller(request);
    return this.lessons.lessons(tenantId, id, studentId);
  }

  /** The two things every handler here needs, refused together rather than twice. */
  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
