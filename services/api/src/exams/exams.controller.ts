import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { ExamsService } from './exams.service';
import { MarksService } from './marks.service';
import { ClassComparisonService } from '../class-comparison/class-comparison.service';
import { ExamComparison, ExamComparisonQuery } from '../class-comparison/class-comparison.dto';
import {
  BankItemView,
  BankQuery,
  CreateBankItem,
  CreateExam,
  CreatePaper,
  ExamDetail,
  ExamQuery,
  ChildDateSheet,
  ExamResult,
  MyMarkingPaper,
  ExamSummary,
  PaperSummary,
  Reason,
  ResultQuery,
} from './exams.dto';

/**
 * Exams, the question bank, and a child's published results.
 *
 * Gated on exams_grading: R to read, W to set papers and enter marks, A to
 * sign off, approve and publish - the handoff's matrix, where the class
 * teacher holds W and the HOD and principal A. An exam is reached by its
 * class's campus; everything narrower than that - which papers' questions,
 * which children's marks, which subjects' sign-off - is the service's, and
 * is described on each route.
 *
 * Static routes are declared before `:examId` so that `bank` and `results`
 * are never read as an exam's id.
 */
@ApiTags('exams')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'exams', version: '1' })
export class ExamsController {
  constructor(
    private readonly exams: ExamsService,
    private readonly marks: MarksService,
    private readonly comparison: ClassComparisonService,
  ) {}

  @Get()
  @RequirePermission({
    module: 'exams_grading',
    level: 'R',
    row: { kind: 'class', from: 'query', key: 'classId' },
  })
  @ApiOperation({
    operationId: 'listExams',
    summary: 'Exams at the campuses the caller works at, newest first',
  })
  @ApiOkResponse({ type: [ExamSummary] })
  list(@Query() query: ExamQuery, @Req() request: Request): Promise<ExamSummary[]> {
    const { tenantId, userId } = who(request);
    return this.exams.list(tenantId, userId, query);
  }

  @Post()
  @RequirePermission({
    module: 'exams_grading',
    level: 'W',
    row: { kind: 'class', from: 'body', key: 'classId' },
  })
  @ApiOperation({ operationId: 'createExam', summary: 'Schedule an exam for one class' })
  @ApiOkResponse({ type: ExamSummary })
  @ApiConflictResponse({ description: 'The class already has an exam by that name this year.' })
  @ApiUnprocessableEntityResponse({ description: 'It ends before it starts.' })
  @ApiForbiddenResponse({ description: 'No write on exams, or the class is at another campus.' })
  create(@Body() body: CreateExam): Promise<ExamSummary> {
    return this.exams.create(body);
  }

  // ------------------------------------------------------- question bank

  @Get('bank')
  @RequirePermission({ module: 'exams_grading', level: 'R' })
  @ApiOperation({
    operationId: 'listBankItems',
    summary: 'One subject’s question bank',
    description:
      'Retired items are left out unless asked for. The bank holds answer keys, so it is ' +
      'read by whoever sets or signs off papers in the subject - a teacher the timetable ' +
      'says teaches it, an HOD whose department it is, a grant with no narrowing - and ' +
      'never by a parent.',
  })
  @ApiOkResponse({ type: [BankItemView] })
  @ApiForbiddenResponse({ description: 'The subject is not one the caller sets papers in.' })
  listBank(@Query() query: BankQuery, @Req() request: Request): Promise<BankItemView[]> {
    const { tenantId, userId } = who(request);
    return this.exams.listBank(tenantId, userId, query);
  }

  @Post('bank')
  @RequirePermission({ module: 'exams_grading', level: 'W' })
  @ApiOperation({
    operationId: 'createBankItem',
    summary: 'Write a question into the bank, as a draft',
    description:
      'A person’s question: school-authored or imported. It enters as a draft and is not ' +
      'used on a paper anybody sits until an HOD approves it. Model-drafted items do not ' +
      'arrive here; they are proposals (S4-AI-04).',
  })
  @ApiOkResponse({ type: BankItemView })
  @ApiForbiddenResponse({ description: 'The subject is not one the caller sets papers in.' })
  createBank(@Body() body: CreateBankItem, @Req() request: Request): Promise<BankItemView> {
    return this.exams.createBankItem(who(request).userId, body);
  }

  @Post('bank/:itemId/approve')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A' })
  @ApiOperation({ operationId: 'approveBankItem', summary: 'Approve a draft question, by name' })
  @ApiOkResponse({ type: BankItemView })
  @ApiConflictResponse({ description: 'It is not a draft.' })
  @ApiForbiddenResponse({ description: 'Not the caller’s department, or no such question.' })
  approveBank(
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Req() request: Request,
  ): Promise<BankItemView> {
    return this.exams.approveBankItem(who(request).userId, itemId);
  }

  @Post('bank/:itemId/retire')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A' })
  @ApiOperation({
    operationId: 'retireBankItem',
    summary: 'Retire a question, saying why',
    description: 'Kept, not deleted: a past paper points at it.',
  })
  @ApiOkResponse({ type: BankItemView })
  @ApiForbiddenResponse({ description: 'Not the caller’s department, or no such question.' })
  retireBank(
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: Reason,
    @Req() request: Request,
  ): Promise<BankItemView> {
    return this.exams.retireBankItem(who(request).userId, itemId, body);
  }

  // ------------------------------------------------------------- results

  @Get('results')
  @RequirePermission({
    module: 'exams_grading',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiOperation({
    operationId: 'listExamResults',
    summary: 'A child’s published results',
    description:
      'Only marks an HOD has signed off and published. A parent reads their own child’s; ' +
      'staff read the children they reach. Marks still being entered, awaiting sign-off, ' +
      'or reopened for a fix are not here for anybody.',
  })
  @ApiOkResponse({ type: [ExamResult] })
  @ApiForbiddenResponse({
    description:
      'The child is not one the caller reaches - the same answer for another family’s ' +
      'child, another school’s and an id that names nobody.',
  })
  results(@Query() query: ResultQuery, @Req() request: Request): Promise<ExamResult[]> {
    return this.marks.results(who(request).tenantId, query.studentId);
  }

  @Get('date-sheets')
  @RequirePermission({
    module: 'exams_grading',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiOperation({
    operationId: 'listChildDateSheets',
    summary: 'A child’s published date sheets, for the parent and student apps',
    description:
      'Every exam of the class the child sits in, newest first, with each paper that is signed ' +
      'off and given a day - its day, time, duration, maximum and pass mark. Only the subjects ' +
      'the child’s section takes. Read as their results are: a parent their own child, a ' +
      'student themselves, staff the children they reach.',
  })
  @ApiOkResponse({ type: [ChildDateSheet] })
  @ApiForbiddenResponse({
    description:
      'The child is not one the caller reaches - the same answer for another family’s ' +
      'child, another school’s and an id that names nobody.',
  })
  dateSheets(@Query() query: ResultQuery, @Req() request: Request): Promise<ChildDateSheet[]> {
    return this.marks.childDateSheets(who(request).tenantId, query.studentId);
  }

  @Get('class-comparison')
  @RequirePermission({
    module: 'exams_grading',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiOperation({
    operationId: 'getExamClassComparison',
    summary: 'A child’s published results beside their class’s average, never a classmate’s mark',
    description:
      'One row per subject of every exam the child has a published result in - the rows of ' +
      '/v1/exams/results - with the average percentage of everybody who sat it: the class ' +
      'the exam was set for, every section, which is fixed once the marks are published. ' +
      'Rounded to a whole percent, absent children left out, only published marks. Withheld ' +
      'when fewer than minimumOthers of the children in it are ones the caller cannot read; ' +
      'the caller’s own children, and a teacher’s own section, do not count towards that, so ' +
      'nobody is shown an average that is one child’s mark with their own taken away.',
  })
  @ApiOkResponse({ type: ExamComparison })
  @ApiForbiddenResponse({
    description:
      'The child is not one the caller reaches - the same answer for another family’s ' +
      'child, another school’s and an id that names nobody.',
  })
  classComparison(
    @Query() query: ExamComparisonQuery,
    @Req() request: Request,
  ): Promise<ExamComparison> {
    const { tenantId, userId } = who(request);
    return this.comparison.exams(tenantId, userId, query);
  }

  // ------------------------------------------------------------ marking

  @Get('marking')
  @RequirePermission({ module: 'exams_grading', level: 'W' })
  @ApiOperation({
    operationId: 'listMyMarking',
    summary: 'The papers whose marks the caller enters, for the teacher app',
    description:
      'Every signed-off paper of the newest year in a subject the timetable has the caller ' +
      'teach to a section of its class, with those sections and how many of their children ' +
      'have a mark. Open sheets first. Entering is PUT /v1/exams/papers/{paperId}/marks, as ' +
      'on the web.',
  })
  @ApiOkResponse({ type: [MyMarkingPaper] })
  marking(@Req() request: Request): Promise<MyMarkingPaper[]> {
    const { tenantId, userId } = who(request);
    return this.marks.myMarking(tenantId, userId);
  }

  // ---------------------------------------------------------- one exam

  @Get(':examId')
  @RequirePermission({
    module: 'exams_grading',
    level: 'R',
    row: { kind: 'exam', from: 'params', key: 'examId' },
  })
  @ApiOperation({
    operationId: 'getExam',
    summary: 'One exam and its papers',
    description: 'The papers’ status and marks status, not their questions.',
  })
  @ApiOkResponse({ type: ExamDetail })
  @ApiForbiddenResponse({ description: 'At another campus, or no such exam.' })
  get(@Param('examId', ParseUUIDPipe) examId: string, @Req() request: Request): Promise<ExamDetail> {
    return this.exams.get(who(request).tenantId, examId);
  }

  @Post(':examId/papers')
  @RequirePermission({
    module: 'exams_grading',
    level: 'W',
    row: { kind: 'exam', from: 'params', key: 'examId' },
  })
  @ApiOperation({
    operationId: 'createExamPaper',
    summary: 'Set a paper: the blueprint, as a draft',
    description:
      'For a subject the caller teaches this class (the timetable), or reaches whole. A ' +
      'paper for a subject and set that already has a signed-off or withdrawn one is its ' +
      'next version.',
  })
  @ApiOkResponse({ type: PaperSummary })
  @ApiConflictResponse({ description: 'That set already has a paper being drafted.' })
  @ApiUnprocessableEntityResponse({
    description: 'The difficulty mix or chapter weightage does not add up to 100, or no such subject.',
  })
  @ApiForbiddenResponse({ description: 'Not a subject the caller teaches this class.' })
  createPaper(
    @Param('examId', ParseUUIDPipe) examId: string,
    @Body() body: CreatePaper,
    @Req() request: Request,
  ): Promise<PaperSummary> {
    return this.exams.createPaper(who(request).userId, examId, body);
  }
}

export function who(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
