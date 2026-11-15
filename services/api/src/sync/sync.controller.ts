import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import { DatabaseService } from '../database/database.service';
import { readHeldModules } from '../platform/held-modules';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { SyncService } from './sync.service';
import {
  AttendanceMarkSyncPage,
  ChatChannelSyncPage,
  ChatMessageSyncPage,
  ClassSyncPage,
  ContentItemSyncPage,
  ContentProgressSyncPage,
  ExamResultSyncPage,
  SchoolEventSyncPage,
  SectionSyncPage,
  StudentSyncPage,
  SYNC_FEEDS,
  SyncFeeds,
  SyncQuery,
  TimetableEntrySyncPage,
} from './sync.dto';

const FEED =
  'One page of the change feed the mobile apps sync through (ADR 0011). Changes since ' +
  '`since`, oldest first, at most `limit` of them; `next` is where the following page ' +
  'starts. Narrowed exactly as the console is - to this school by row level security, to ' +
  'what this person reaches by their grants and guardianships - and a row that leaves ' +
  'their reach is sent as a removal rather than going quiet. A change committed by a ' +
  'transaction still running elsewhere waits for it, so a cursor never passes a row that ' +
  'has yet to commit.';

/**
 * One route per table rather than one multiplexed `/sync?table=`, so that
 * each declares its own module on @RequirePermission where the guard and the
 * route-table test can read it. A multiplexed route would have to choose the
 * module inside the handler, and a permission check written in the body of a
 * method is invisible from the route table.
 *
 * None declares `row:`. No route here names a row; every page is narrowed by
 * the caller's reach inside the query, with the same studentFilter the
 * console's lists use.
 */
@ApiTags('sync')
@Controller({ path: 'sync', version: '1' })
export class SyncController {
  constructor(
    private readonly sync: SyncService,
    private readonly db: DatabaseService,
  ) {}

  // No @RequirePermission: it says which modules the caller's school holds, and
  // somebody with none of them still has to be told. ADR-0029.
  @Get('feeds')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncFeeds',
    summary: 'Which feeds are worth asking for at this school',
    description:
      'The change feeds of the modules this school holds (ADR-0029), so a phone at a school without ' +
      'a module does not spend a refused request on its feed at every sync. It decides nothing: ' +
      'every feed still answers for itself.',
  })
  @ApiOkResponse({ type: SyncFeeds })
  async feeds(@Req() request: Request): Promise<SyncFeeds> {
    const held = await readHeldModules(this.db, this.caller(request).tenantId);
    return { feeds: SYNC_FEEDS.filter((f) => held.holds(f.module)).map((f) => f.feed) };
  }

  @Get('students')
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncStudents',
    summary: 'Students changed since a cursor',
    description: `${FEED} Field masks apply as on the roster: a withheld note is absent.`,
  })
  @ApiOkResponse({ type: StudentSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to student records. Drop the table.' })
  students(@Query() query: SyncQuery, @Req() request: Request): Promise<StudentSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.students(tenantId, userId, query);
  }

  @Get('sections')
  // The module GET /v1/classes reads under, for the same rows.
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncSections',
    summary: 'Sections changed since a cursor',
    description: `${FEED} A section is held when an enrolled child this person reaches sits in it.`,
  })
  @ApiOkResponse({ type: SectionSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to student records. Drop the table.' })
  sections(@Query() query: SyncQuery, @Req() request: Request): Promise<SectionSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.sections(tenantId, userId, query);
  }

  @Get('classes')
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncClasses',
    summary: 'Classes changed since a cursor',
    description: `${FEED} A class is held when one of its sections is.`,
  })
  @ApiOkResponse({ type: ClassSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to student records. Drop the table.' })
  classes(@Query() query: SyncQuery, @Req() request: Request): Promise<ClassSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.classes(tenantId, userId, query);
  }

  @Get('attendance-marks')
  @RequirePermission({ module: 'attendance', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncAttendanceMarks',
    summary: 'Attendance marks changed since a cursor',
    description:
      `${FEED} A child who moves out of reach is sent as one \`evict\` for all their marks; ` +
      'one who moves in brings theirs.',
  })
  @ApiOkResponse({ type: AttendanceMarkSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to attendance. Drop the table.' })
  attendanceMarks(
    @Query() query: SyncQuery,
    @Req() request: Request,
  ): Promise<AttendanceMarkSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.attendanceMarks(tenantId, userId, query);
  }

  // ------------------------------------------------------------ S3-MOB-13

  @Get('timetable-entries')
  // getTimetable's module, for a part of the same rows.
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncTimetableEntries',
    summary: 'Lessons changed since a cursor',
    description:
      `${FEED} The lessons of the sections this person holds, and the ones they teach. A ` +
      'lesson deleted, moved to another section or handed to another teacher is a removal.',
  })
  @ApiOkResponse({ type: TimetableEntrySyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to student records. Drop the table.' })
  timetableEntries(@Query() query: SyncQuery, @Req() request: Request): Promise<TimetableEntrySyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.timetableEntries(tenantId, userId, query);
  }

  @Get('exam-results')
  // listExamResults' module: a child's published results.
  @RequirePermission({ module: 'exams_grading', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncExamResults',
    summary: 'Published results changed since a cursor',
    description:
      `${FEED} Only marks on a published sheet. A sheet published sends its marks; one ` +
      'reopened takes them back; a child who moves out of reach is one `evict`.',
  })
  @ApiOkResponse({ type: ExamResultSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to exams. Drop the table.' })
  examResults(@Query() query: SyncQuery, @Req() request: Request): Promise<ExamResultSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.examResults(tenantId, userId, query);
  }

  @Get('chat-channels')
  // The module every chat read is under (ADR-0035).
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncChatChannels',
    summary: 'Conversations changed since a cursor',
    description:
      `${FEED} Conversations this person has or had a seat in, or moderates. A seat given, ` +
      'ended or changed starts the table over.',
  })
  @ApiOkResponse({ type: ChatChannelSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to chat. Drop the table.' })
  chatChannels(@Query() query: SyncQuery, @Req() request: Request): Promise<ChatChannelSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.chatChannels(tenantId, userId, query);
  }

  @Get('chat-messages')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncChatMessages',
    summary: 'Messages changed since a cursor',
    description:
      `${FEED} Read through chat's own catch-up (getChatChanges): each message as this ` +
      'person’s seat reads it, held ones only once released. A withdrawn message comes back ' +
      'as its tombstone, with no body. `limit` above 500 is taken as 500.',
  })
  @ApiOkResponse({ type: ChatMessageSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to chat. Drop the table.' })
  chatMessages(@Query() query: SyncQuery, @Req() request: Request): Promise<ChatMessageSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.chatMessages(tenantId, userId, query);
  }

  @Get('content-items')
  // The library's module.
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncContentItems',
    summary: 'Library items changed since a cursor',
    description:
      `${FEED} As the library lists them: this person’s campuses and the school-wide ` +
      'items, approved ones only unless they review.',
  })
  @ApiOkResponse({ type: ContentItemSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to the library. Drop the table.' })
  contentItems(@Query() query: SyncQuery, @Req() request: Request): Promise<ContentItemSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.contentItems(tenantId, userId, query);
  }

  @Get('events')
  // The events read's module. A parent's and a pupil's grants hold it at R.
  @RequirePermission({ module: 'events', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncSchoolEvents',
    summary: 'Published school events changed since a cursor',
    description:
      `${FEED} Published events for the campuses, classes and sections this person’s children, ` +
      'own record or grants reach (S4-API-04). A cancelled event, or one moved to an audience ' +
      'they do not reach, is a removal. Holidays and closures stay on GET /v1/calendar.',
  })
  @ApiOkResponse({ type: SchoolEventSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to events. Drop the table.' })
  schoolEvents(@Query() query: SyncQuery, @Req() request: Request): Promise<SchoolEventSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.schoolEvents(tenantId, userId, query);
  }

  @Get('content-progress')
  // The lesson-progress read's module.
  @RequirePermission({ module: 'learning_progress', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncContentProgress',
    summary: 'Lesson progress changed since a cursor',
    description: `${FEED} For the children this person reaches; a child who moves out of reach is one \`evict\`.`,
  })
  @ApiOkResponse({ type: ContentProgressSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to lesson progress. Drop the table.' })
  contentProgress(
    @Query() query: SyncQuery,
    @Req() request: Request,
  ): Promise<ContentProgressSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.contentProgress(tenantId, userId, query);
  }

  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
