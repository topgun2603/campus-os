import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import {
  CourseQuizForAuthor,
  CourseQuizForLearner,
  CourseQuizResult,
  CourseQuizStats,
  SetCourseQuiz,
  SubmitCourseQuizAttempt,
} from './learning.dto';
import { QuizzesService } from './quizzes.service';

/**
 * Course quizzes in a school's own library (S4-API-32): written by authors
 * on smart_lms W, taken by whoever may play the lesson. A network buyer takes
 * the seller's quiz through /v1/open/purchases (NetworkController).
 */
@ApiTags('learning')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'learning/content', version: '1' })
export class QuizzesController {
  constructor(private readonly quizzes: QuizzesService) {}

  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }

  @Get(':id/quiz')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiOperation({
    operationId: 'getCourseQuiz',
    summary: 'A quiz to take: its questions without the key, and the caller\'s attempts so far',
  })
  @ApiOkResponse({ type: CourseQuizForLearner })
  @ApiNotFoundResponse({ description: 'No such quiz, or nobody has written it yet.' })
  @ApiResponse({ status: 402, description: 'A premium quiz in a course the caller does not hold.' })
  forLearner(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<CourseQuizForLearner> {
    const { tenantId, userId } = this.caller(request);
    return this.quizzes.forLearner(tenantId, userId, id);
  }

  @Post(':id/quiz/attempts')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiOperation({
    operationId: 'submitCourseQuizAttempt',
    summary: 'Hand in an attempt: marked here, kept, and answered with the result and the key',
    description: 'A replay with the same idempotency key is the same attempt, counted once. Audited.',
  })
  @ApiOkResponse({ type: CourseQuizResult })
  @ApiConflictResponse({ description: 'Every attempt the quiz allows has been used.' })
  @ApiResponse({ status: 402, description: 'A premium quiz in a course the caller does not hold.' })
  submit(@Param('id', ParseUUIDPipe) id: string, @Body() body: SubmitCourseQuizAttempt, @Req() request: Request): Promise<CourseQuizResult> {
    const { tenantId, userId } = this.caller(request);
    return this.quizzes.submit(tenantId, userId, id, body);
  }

  @Get(':id/quiz/edit')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({ operationId: 'getCourseQuizForAuthor', summary: 'The quiz as its author edits it, the key included' })
  @ApiOkResponse({ type: CourseQuizForAuthor })
  @ApiForbiddenResponse({ description: 'Not an author or reviewer.' })
  forAuthor(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<CourseQuizForAuthor> {
    const { tenantId, userId } = this.caller(request);
    return this.quizzes.forAuthor(tenantId, userId, id);
  }

  @Put(':id/quiz')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({
    operationId: 'setCourseQuiz',
    summary: 'Write or rewrite a quiz: questions, the pass mark, attempts and shuffling',
    description:
      'Checked whole: a question with no right answer, a one-answer question with two, options out of range ' +
      'are refused with the question named. Each change is a new version and a reviewed quiz goes back to review. Audited.',
  })
  @ApiOkResponse({ type: CourseQuizForAuthor })
  @ApiUnprocessableEntityResponse({ description: 'Not a quiz lesson, or a question that cannot be.' })
  save(@Param('id', ParseUUIDPipe) id: string, @Body() body: SetCourseQuiz, @Req() request: Request): Promise<CourseQuizForAuthor> {
    const { tenantId, userId } = this.caller(request);
    return this.quizzes.save(tenantId, userId, id, body);
  }

  @Get(':id/quiz/stats')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({
    operationId: 'getCourseQuizStats',
    summary: 'How each question went: attempts and right answers, over the school\'s learners and the network\'s',
  })
  @ApiOkResponse({ type: CourseQuizStats })
  @ApiForbiddenResponse({ description: 'Not an author or reviewer.' })
  stats(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<CourseQuizStats> {
    const { tenantId, userId } = this.caller(request);
    return this.quizzes.stats(tenantId, userId, id);
  }
}
