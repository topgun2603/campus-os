import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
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
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { PracticeService } from './practice.service';
import {
  AcceptPracticeSuggestion,
  CreatePracticeSet,
  PracticeAttemptRecord,
  PracticeSectionReport,
  PracticeSetCreated,
  PracticeSetOffer,
  PracticeStudentQuery,
  PracticeSuggestion,
  PracticeSuggestionQuery,
  PracticeSummary,
  RecordPracticeAttempt,
  RejectPracticeSuggestion,
  WithdrawPracticeSet,
} from './practice.dto';

const STUDENT_IN_QUERY = { kind: 'student', from: 'query', key: 'studentId' } as const;

/**
 * Practice (S3-API-36): the sets a pupil may take, and the attempts kept on
 * the server so a streak follows the child to another phone.
 *
 * The learner's routes are learning_progress, the cell a pupil and a guardian
 * already hold for checkpoints; whose learner is the grant's row scope, and
 * every one of them names the student so the guard checks reach. The staff
 * routes are smart_lms W - authoring for the class - and the service also
 * asks for exams_grading R, because the questions and their answer keys come
 * out of the bank. See PracticeService for the reasoning, and for why a
 * suggested set exists only after a teacher accepts it.
 *
 * Static paths are declared before `:setId` so that `summary`, `sections`,
 * `suggestions` and `sets` are never read as a set id.
 */
@ApiTags('learning')
@Controller({ path: 'learning/practice', version: '1' })
export class PracticeController {
  constructor(private readonly practice: PracticeService) {}

  // ------------------------------------------------------------ the learner

  @Get()
  @RequirePermission({ module: 'learning_progress', level: 'R', row: STUDENT_IN_QUERY })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listPracticeSets',
    summary: 'The practice sets offered to a pupil',
    description:
      'Their section’s sets, then the suggestions a teacher accepted for them, each with this ' +
      'pupil’s attempts and best score. Approved bank questions only, and no answers or ' +
      'explanations - those come back with an attempt. A question the bank retired is no ' +
      'longer asked, and a set with nothing left to ask is not offered.',
  })
  @ApiOkResponse({ type: [PracticeSetOffer] })
  @ApiForbiddenResponse({ description: 'No access to this learner’s progress.' })
  offered(@Query() query: PracticeStudentQuery, @Req() request: Request): Promise<PracticeSetOffer[]> {
    const { tenantId } = caller(request);
    return this.practice.offered(tenantId, query.studentId);
  }

  @Get('summary')
  @RequirePermission({ module: 'learning_progress', level: 'R', row: STUDENT_IN_QUERY })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPracticeSummary',
    summary: 'How a pupil has practised: attempts, right answers by week, days, best per set',
    description:
      'What a guardian reads about their child. No questions and no answers. Weeks and days ' +
      'are by server time in the school’s time zone, never the phone’s clock.',
  })
  @ApiOkResponse({ type: PracticeSummary })
  @ApiForbiddenResponse({ description: 'No access to this learner’s progress.' })
  summary(@Query() query: PracticeStudentQuery, @Req() request: Request): Promise<PracticeSummary> {
    const { tenantId } = caller(request);
    return this.practice.summary(tenantId, query.studentId);
  }

  @Get('sections/:sectionId')
  @RequirePermission({ module: 'learning_progress', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPracticeSectionReport',
    summary: 'A section’s practice: its sets and each pupil’s attempts',
    description:
      'For a teacher of the section - reached as a place: the school, its campus, or a section ' +
      'of one’s own. A guardian’s grant reaches their child, not the room, and finds nothing.',
  })
  @ApiOkResponse({ type: PracticeSectionReport })
  @ApiNotFoundResponse({ description: 'No such section, or not one the caller reaches.' })
  section(
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Req() request: Request,
  ): Promise<PracticeSectionReport> {
    const { tenantId, userId } = caller(request);
    return this.practice.section(tenantId, userId, sectionId);
  }

  // -------------------------------------------------------------- the staff

  @Get('suggestions')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listPracticeSuggestions',
    summary: 'A model’s practice suggestions about pupils the caller teaches',
    description:
      'Each one an ai_proposal of kind practice, with its evidence and every question resolved ' +
      'from the bank - answer included, for the person deciding. Undecided ones by default, ' +
      'oldest first. Nothing here has reached a pupil. Needs exams_grading R as well.',
  })
  @ApiOkResponse({ type: [PracticeSuggestion] })
  @ApiForbiddenResponse({ description: 'Not an author of LMS content, or no access to the question bank.' })
  suggestions(
    @Query() query: PracticeSuggestionQuery,
    @Req() request: Request,
  ): Promise<PracticeSuggestion[]> {
    const { tenantId, userId } = caller(request);
    return this.practice.suggestions(tenantId, userId, query);
  }

  @Post('suggestions/:proposalId/accept')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'acceptPracticeSuggestion',
    summary: 'Accept a suggested practice set, which then reaches the pupil',
    description:
      'The decision and the set it becomes are one transaction, audited twice: the proposal ' +
      'names who accepted it, and the set points back at the proposal. Accepted as the model ' +
      'proposed it or not at all - a teacher who wants other questions writes a set of their ' +
      'own. Every question must still be approved and practisable.',
  })
  @ApiCreatedResponse({ type: PracticeSetCreated })
  @ApiNotFoundResponse({ description: 'No such suggestion about a pupil the caller reaches.' })
  @ApiConflictResponse({ description: 'Already accepted, rejected or superseded.' })
  @ApiUnprocessableEntityResponse({ description: 'The suggestion cannot be practised as it stands.' })
  accept(
    @Param('proposalId', ParseUUIDPipe) proposalId: string,
    @Body() body: AcceptPracticeSuggestion,
    @Req() request: Request,
  ): Promise<PracticeSetCreated> {
    const { tenantId, userId } = caller(request);
    return this.practice.accept(tenantId, userId, proposalId, body);
  }

  @Post('suggestions/:proposalId/reject')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'rejectPracticeSuggestion',
    summary: 'Turn a suggested practice set down, saying why',
    description: 'Audited, with the reason. Nothing reaches the pupil.',
  })
  @ApiCreatedResponse({ type: PracticeSuggestion })
  @ApiNotFoundResponse({ description: 'No such suggestion about a pupil the caller reaches.' })
  @ApiConflictResponse({ description: 'Already accepted, rejected or superseded.' })
  reject(
    @Param('proposalId', ParseUUIDPipe) proposalId: string,
    @Body() body: RejectPracticeSuggestion,
    @Req() request: Request,
  ): Promise<PracticeSuggestion> {
    const { tenantId, userId } = caller(request);
    return this.practice.reject(tenantId, userId, proposalId, body);
  }

  @Post('sets')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createPracticeSet',
    summary: 'Write a practice set for a section, from approved bank questions',
    description:
      'Multiple choice questions of the subject, approved, from the school’s bank or the ' +
      'campus’s, each with an answer key that names exactly one option - which is what lets ' +
      'the server mark an attempt. A set cannot be edited afterwards, only withdrawn. Audited. ' +
      'Needs exams_grading R as well.',
  })
  @ApiCreatedResponse({ type: PracticeSetCreated })
  @ApiNotFoundResponse({ description: 'No such section, or not one the caller reaches.' })
  @ApiUnprocessableEntityResponse({ description: 'A question that cannot be practised, or a subject of another campus.' })
  create(@Body() body: CreatePracticeSet, @Req() request: Request): Promise<PracticeSetCreated> {
    const { tenantId, userId } = caller(request);
    return this.practice.create(tenantId, userId, body);
  }

  @Post('sets/:setId/withdraw')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'withdrawPracticeSet',
    summary: 'Take a practice set off the pupils’ tab',
    description:
      'The set and every attempt at it stay; it is no longer offered. An attempt made offline ' +
      'before the withdrawal still lands when the phone syncs. Audited, with the reason.',
  })
  @ApiCreatedResponse({ type: PracticeSetCreated })
  @ApiNotFoundResponse({ description: 'No such set for a section or pupil the caller reaches.' })
  @ApiConflictResponse({ description: 'Already withdrawn.' })
  withdraw(
    @Param('setId', ParseUUIDPipe) setId: string,
    @Body() body: WithdrawPracticeSet,
    @Req() request: Request,
  ): Promise<PracticeSetCreated> {
    const { tenantId, userId } = caller(request);
    return this.practice.withdraw(tenantId, userId, setId, body);
  }

  // ---------------------------------------------------------- the attempts

  @Post(':setId/attempts')
  @RequirePermission({
    module: 'learning_progress',
    level: 'W',
    row: { kind: 'student', from: 'body', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'recordPracticeAttempt',
    summary: 'One go at a practice set, marked by the server and kept once',
    description:
      'The phone sends the option chosen for each question; the server marks them against the ' +
      'bank and returns every question with its answer and explanation. Idempotent on the ' +
      'pupil and the key: the outbox replaying it gets the same attempt back with replayed ' +
      'set, and nothing is counted twice. The day it counts towards is when the server heard ' +
      'it. Audited.',
  })
  @ApiCreatedResponse({ type: PracticeAttemptRecord })
  @ApiBadRequestResponse({ description: 'A question answered twice.' })
  @ApiNotFoundResponse({ description: 'No such practice set for this pupil.' })
  @ApiConflictResponse({ description: 'The key was already used for an attempt at another set.' })
  @ApiUnprocessableEntityResponse({ description: 'A question not in the set, or an option it does not have.' })
  attempt(
    @Param('setId', ParseUUIDPipe) setId: string,
    @Body() body: RecordPracticeAttempt,
    @Req() request: Request,
  ): Promise<PracticeAttemptRecord> {
    const { tenantId, userId } = caller(request);
    return this.practice.attempt(tenantId, userId, setId, body);
  }

  @Get(':setId/attempts')
  @RequirePermission({ module: 'learning_progress', level: 'R', row: STUDENT_IN_QUERY })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listPracticeAttempts',
    summary: 'A pupil’s attempts at one set, newest first, with the answers',
    description: 'The review after the fact: each question, what was chosen, the answer and the explanation.',
  })
  @ApiOkResponse({ type: [PracticeAttemptRecord] })
  @ApiNotFoundResponse({ description: 'No such practice set.' })
  attempts(
    @Param('setId', ParseUUIDPipe) setId: string,
    @Query() query: PracticeStudentQuery,
    @Req() request: Request,
  ): Promise<PracticeAttemptRecord[]> {
    const { tenantId } = caller(request);
    return this.practice.attempts(tenantId, setId, query.studentId);
  }
}

/** The two things every handler here needs, refused together rather than twice. */
function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
