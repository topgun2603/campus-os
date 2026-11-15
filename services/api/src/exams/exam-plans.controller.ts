import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import { who } from './exams.controller';
import { ExamPlansService } from './exam-plans.service';
import { ChangeDateSheet, CreateExamPlan, DateSheet, ExamPlanQuery, ExamPlanView } from './exam-plans.dto';

const EXAM = { kind: 'exam', from: 'params', key: 'examId' } as const;

/**
 * The exam planner (S4-API-105, ADR-0034): plans, and each class's date sheet.
 *
 * Reading is exams_grading R, as every exam read is. Writing is A through a
 * grant that reaches a campus whole - the exam coordinator or the principal -
 * because a plan and a date sheet are about a whole class's sitting, not one
 * subject's paper; a subject HOD narrowed to their subjects reads them and
 * signs their own Studio papers as before.
 *
 * Its own path, `exam-plans`, rather than `exams/plans`: ExamsController's
 * `exams/:examId` would take "plans" for an exam id.
 */
@ApiTags('exams')
@ApiBearerAuth('tenant-jwt')
@Controller({ version: '1' })
export class ExamPlansController {
  constructor(private readonly plans: ExamPlansService) {}

  @Get('exam-plans')
  @RequirePermission({ module: 'exams_grading', level: 'R' })
  @ApiOperation({
    operationId: 'listExamPlans',
    summary: 'Exam plans at the campuses the caller works at, each class with its progress',
  })
  @ApiOkResponse({ type: [ExamPlanView] })
  list(@Query() query: ExamPlanQuery, @Req() request: Request): Promise<ExamPlanView[]> {
    const { tenantId, userId } = who(request);
    return this.plans.list(tenantId, userId, query);
  }

  @Post('exam-plans')
  @RequirePermission({ module: 'exams_grading', level: 'A', unscoped: true })
  @ApiOperation({
    operationId: 'createExamPlan',
    summary: 'Plan one exam for many classes',
    description:
      'Each class gets an exam and a marks-only paper for every subject it takes, at the ' +
      'maximum, duration and pass mark given. Days are set on each class’s date sheet.',
  })
  @ApiCreatedResponse({ type: ExamPlanView })
  @ApiConflictResponse({ description: 'A plan, or a class’s exam, of that name exists this year.' })
  @ApiUnprocessableEntityResponse({
    description: 'A class not of this campus and year, a class with no subjects, a bad window or term.',
  })
  @ApiForbiddenResponse({ description: 'No A on exams across this campus.' })
  create(@Body() body: CreateExamPlan, @Req() request: Request): Promise<ExamPlanView> {
    const { tenantId, userId } = who(request);
    return this.plans.create(tenantId, userId, body);
  }

  @Get('exams/:examId/date-sheet')
  @RequirePermission({ module: 'exams_grading', level: 'R', row: EXAM })
  @ApiOperation({
    operationId: 'getDateSheet',
    summary: 'One class’s date sheet: each paper’s day, time, maximum and pass mark',
  })
  @ApiOkResponse({ type: DateSheet })
  @ApiForbiddenResponse({ description: 'At another campus, or no such exam.' })
  dateSheet(@Param('examId', ParseUUIDPipe) examId: string, @Req() request: Request): Promise<DateSheet> {
    return this.plans.dateSheet(who(request).tenantId, examId);
  }

  @Put('exams/:examId/date-sheet')
  @RequirePermission({ module: 'exams_grading', level: 'A', unscoped: true, row: EXAM })
  @ApiOperation({
    operationId: 'changeDateSheet',
    summary: 'Change rows of a date sheet, all or nothing',
    description:
      'Maximum and duration while a paper is a draft; day, time and pass mark until its marks ' +
      'are handed in. `drop` takes a draft marks-only paper off the sheet.',
  })
  @ApiOkResponse({ type: DateSheet })
  @ApiConflictResponse({ description: 'A sealed maximum, or a sitting whose marks are handed in.' })
  @ApiUnprocessableEntityResponse({ description: 'A day outside the exam, or a pass mark above the maximum.' })
  change(
    @Param('examId', ParseUUIDPipe) examId: string,
    @Body() body: ChangeDateSheet,
  ): Promise<DateSheet> {
    return this.plans.changeDateSheet(examId, body);
  }

  @Post('exams/:examId/date-sheet/publish')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A', unscoped: true, row: EXAM })
  @ApiOperation({
    operationId: 'publishDateSheet',
    summary: 'Publish the date sheet: sign off its marks-only papers so marks can be entered',
  })
  @ApiOkResponse({ type: DateSheet })
  @ApiConflictResponse({ description: 'Nothing waiting to be published.' })
  @ApiUnprocessableEntityResponse({ description: 'A paper with no day.' })
  publish(@Param('examId', ParseUUIDPipe) examId: string): Promise<DateSheet> {
    return this.plans.publishDateSheet(examId);
  }
}
