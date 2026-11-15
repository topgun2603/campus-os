import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiGatewayTimeoutResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import { ExamsService } from './exams.service';
import { MarksService } from './marks.service';
import { PaperGenerationService } from './paper-generation.service';
import { GeneratePaper, PaperDraft } from './paper-draft.dto';
import { who } from './exams.controller';
import {
  AddPaperItem,
  EnterMarks,
  LockPaperItem,
  MarkSheet,
  PaperDetail,
  PaperSummary,
  Reason,
  SignOffMarks,
  SignOffPaper,
  SwapPaperItem,
} from './exams.dto';

const PAPER = { kind: 'exam_paper', from: 'params', key: 'paperId' } as const;

const NOT_DEPARTMENT =
  'No approve on exams, or the paper’s subject is not the caller’s department - the same ' +
  'answer as for a paper at another campus or one that does not exist.';

/**
 * One paper: its questions, its HOD sign-off, and its marks.
 *
 * Two gates live here and both are the HOD's. The paper is signed off before
 * the exam, which seals its questions; the marks are signed off after it,
 * which locks them and is the only way they reach a parent. The HOD is
 * whoever holds exams_grading at A with a grant naming the paper's subject,
 * or with no narrowing at all.
 */
@ApiTags('exams')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'exams/papers', version: '1' })
export class PapersController {
  constructor(
    private readonly exams: ExamsService,
    private readonly marks: MarksService,
    private readonly generation: PaperGenerationService,
  ) {}

  @Get(':paperId')
  @RequirePermission({ module: 'exams_grading', level: 'R', row: PAPER })
  @ApiOperation({
    operationId: 'getExamPaper',
    summary: 'A paper with its questions and answer keys',
    description:
      'Read by whoever sets it or signs it off. A sealed paper is the most secret thing in ' +
      'the school until the exam: other teachers at the campus and parents are refused.',
  })
  @ApiOkResponse({ type: PaperDetail })
  @ApiForbiddenResponse({ description: 'Not a paper the caller sets or signs off.' })
  get(@Param('paperId', ParseUUIDPipe) paperId: string, @Req() request: Request): Promise<PaperDetail> {
    const { tenantId, userId } = who(request);
    return this.exams.getPaper(tenantId, userId, paperId);
  }

  @Post(':paperId/items')
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({
    operationId: 'addExamPaperItem',
    summary: 'Put a question on a draft paper: from the bank, or typed',
  })
  @ApiOkResponse({ type: PaperDetail })
  @ApiConflictResponse({ description: 'The paper is not a draft. A signed-off paper is sealed.' })
  @ApiUnprocessableEntityResponse({
    description: 'Neither or both of a bank item and a prompt, a retired item, or another subject’s.',
  })
  addItem(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: AddPaperItem,
    @Req() request: Request,
  ): Promise<PaperDetail> {
    return this.exams.addItem(who(request).userId, paperId, body);
  }

  @Delete(':paperId/items/:itemId')
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({
    operationId: 'removeExamPaperItem',
    summary: 'Take a question off a draft paper',
    description: 'A locked question cannot be removed: unlock it first. Audited with the question removed.',
  })
  @ApiOkResponse({ type: PaperDetail })
  @ApiNotFoundResponse({ description: 'No such question on this paper.' })
  @ApiConflictResponse({
    description: 'The question is locked, or the paper is not a draft. A signed-off paper is sealed.',
  })
  removeItem(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Req() request: Request,
  ): Promise<PaperDetail> {
    return this.exams.removeItem(who(request).userId, paperId, itemId);
  }

  @Patch(':paperId/items/:itemId')
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({
    operationId: 'lockExamPaperItem',
    summary: 'Lock a question on a draft paper so a regenerate keeps it, or unlock it',
    description:
      'The state wanted, not a toggle: a replay leaves it as it is. A locked question cannot ' +
      'be swapped or removed. Audited with the state before and after.',
  })
  @ApiOkResponse({ type: PaperDetail })
  @ApiForbiddenResponse({
    description: 'Not a paper the caller sets - the same answer for another school’s and for none.',
  })
  @ApiNotFoundResponse({ description: 'No such question on this paper.' })
  @ApiConflictResponse({ description: 'The paper is not a draft. A signed-off paper is sealed.' })
  lockItem(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: LockPaperItem,
    @Req() request: Request,
  ): Promise<PaperDetail> {
    return this.exams.lockItem(who(request).userId, paperId, itemId, body);
  }

  @Post(':paperId/items/:itemId/swap')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({
    operationId: 'swapExamPaperItem',
    summary: 'Replace a question on a draft paper with a bank item, in place',
    description:
      'One write: the question keeps its number and its marks, becomes the bank item, and ' +
      'remembers the bank item it replaced as swappedFromBankItemId. Audited with the ' +
      'question before and after.',
  })
  @ApiOkResponse({ type: PaperDetail })
  @ApiForbiddenResponse({
    description:
      'Not a paper the caller sets, or a bank item this school does not have - the same answer ' +
      'for another school’s and for none.',
  })
  @ApiNotFoundResponse({ description: 'No such question on this paper.' })
  @ApiConflictResponse({
    description:
      'The question is locked, the bank item is already on the paper, or the paper is not a draft.',
  })
  @ApiUnprocessableEntityResponse({ description: 'The bank item is retired, or for another subject.' })
  swapItem(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: SwapPaperItem,
    @Req() request: Request,
  ): Promise<PaperDetail> {
    return this.exams.swapItem(who(request).userId, paperId, itemId, body);
  }

  @Post(':paperId/generate')
  @HttpCode(201)
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({
    operationId: 'generateExamPaper',
    summary: 'Draft the paper’s unlocked questions: the bank first, Claude for the gaps',
    description:
      'Returns draft items and the blueprint match, unconfirmed. Nothing is on the paper until ' +
      'a person with write on exams who reaches the paper confirms the draft through PATCH ' +
      '/v1/ai/proposals/{proposalId}/confirm, which replaces the unlocked questions and keeps ' +
      'the locked ones. Needs the school’s Claude add-on; the model is the tier it chose. ' +
      'Asking again supersedes the undecided draft before it.',
  })
  @ApiCreatedResponse({ type: PaperDraft })
  @ApiForbiddenResponse({
    description: 'Not a paper the caller sets, or the Claude add-on is not switched on for this school.',
  })
  @ApiConflictResponse({ description: 'The paper is not a draft.' })
  @ApiUnprocessableEntityResponse({
    description:
      'The bank is too small for the blueprint (more than half the marks would be newly written), ' +
      'or the locked questions leave nothing to draw.',
  })
  @ApiBadGatewayResponse({ description: 'The model failed or gave an answer that was refused. Nothing was filed.' })
  @ApiGatewayTimeoutResponse({ description: 'The model did not answer in time. Nothing was filed.' })
  @ApiServiceUnavailableResponse({ description: 'The AI service is not answering.' })
  generate(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: GeneratePaper,
    @Req() request: Request,
  ): Promise<PaperDraft> {
    const { tenantId, userId } = who(request);
    return this.generation.generate(tenantId, userId, paperId, body);
  }

  @Post(':paperId/submit')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({ operationId: 'submitExamPaper', summary: 'Send a draft paper for HOD sign-off' })
  @ApiOkResponse({ type: PaperSummary })
  @ApiConflictResponse({ description: 'It is not a draft.' })
  submit(@Param('paperId', ParseUUIDPipe) paperId: string, @Req() request: Request): Promise<PaperSummary> {
    return this.exams.submitPaper(who(request).userId, paperId);
  }

  @Post(':paperId/return')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A', row: PAPER })
  @ApiOperation({ operationId: 'returnExamPaper', summary: 'Send a paper in review back, saying why' })
  @ApiOkResponse({ type: PaperSummary })
  @ApiForbiddenResponse({ description: NOT_DEPARTMENT })
  returnPaper(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: Reason,
    @Req() request: Request,
  ): Promise<PaperSummary> {
    return this.exams.returnPaper(who(request).userId, paperId, body);
  }

  @Post(':paperId/sign-off')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A', row: PAPER })
  @ApiOperation({
    operationId: 'signOffExamPaper',
    summary: 'The HOD’s sign-off: seal the paper until the exam',
    description:
      'Refused while any question a model drafted is unconfirmed, any bank question is ' +
      'not approved, or the questions do not add up to the total - the database’s rule ' +
      '(0033), returned as a 422 in its own words. No edits after sign-off without a new ' +
      'version.',
  })
  @ApiOkResponse({ type: PaperSummary })
  @ApiConflictResponse({ description: 'It is not in review.' })
  @ApiUnprocessableEntityResponse({ description: 'The paper is not fit to seal, and why.' })
  @ApiForbiddenResponse({ description: NOT_DEPARTMENT })
  signOff(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: SignOffPaper,
    @Req() request: Request,
  ): Promise<PaperSummary> {
    return this.exams.signOffPaper(who(request).userId, paperId, body);
  }

  @Post(':paperId/withdraw')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A', row: PAPER })
  @ApiOperation({
    operationId: 'withdrawExamPaper',
    summary: 'Withdraw a paper, saying why',
    description: 'A signed-off paper keeps its signature. A new version supersedes it.',
  })
  @ApiOkResponse({ type: PaperSummary })
  @ApiForbiddenResponse({ description: NOT_DEPARTMENT })
  withdraw(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: Reason,
    @Req() request: Request,
  ): Promise<PaperSummary> {
    return this.exams.withdrawPaper(who(request).userId, paperId, body);
  }

  // --------------------------------------------------------------- marks

  @Get(':paperId/marks')
  @RequirePermission({ module: 'exams_grading', level: 'R', row: PAPER })
  @ApiOperation({
    operationId: 'getMarkSheet',
    summary: 'The mark sheet, as far as the caller reaches',
    description:
      'The class sitting the paper and each child’s mark. Whoever sets or signs the paper ' +
      'sees the class; a teacher who teaches it to some sections sees those; a class ' +
      'teacher sees their own section. `writable` says which rows the caller may change now.',
  })
  @ApiOkResponse({ type: MarkSheet })
  @ApiForbiddenResponse({ description: 'Nobody on this paper is the caller’s.' })
  sheet(@Param('paperId', ParseUUIDPipe) paperId: string, @Req() request: Request): Promise<MarkSheet> {
    const { tenantId, userId } = who(request);
    return this.marks.sheet(tenantId, userId, paperId);
  }

  @Put(':paperId/marks')
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({
    operationId: 'enterMarks',
    summary: 'Enter or correct marks, all or nothing',
    description:
      'Each child must be one the caller teaches this subject to (or reaches whole) and in ' +
      'the exam’s class. Safe to replay: an unchanged mark is counted, not rewritten. ' +
      'Every changed mark is audited against the child with the value before and after.',
  })
  @ApiOkResponse({ type: MarkSheet })
  @ApiConflictResponse({
    description:
      'The marks are locked - submitted, signed off or published - or the paper was never ' +
      'signed off, or the child has a mark on another set.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'A mark out of range, a mark and absent together, or a child not in the class.',
  })
  @ApiForbiddenResponse({
    description:
      'A child in the batch is not one the caller marks - the same answer for another ' +
      'section, another school and an id that names nobody. Nothing is written.',
  })
  enter(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: EnterMarks,
    @Req() request: Request,
  ): Promise<MarkSheet> {
    return this.marks.enter(who(request).userId, paperId, body);
  }

  @Post(':paperId/marks/submit')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({ operationId: 'submitMarks', summary: 'Hand the marks to the HOD for sign-off' })
  @ApiOkResponse({ type: MarkSheet })
  @ApiConflictResponse({ description: 'The marks are not being entered.' })
  submitMarks(@Param('paperId', ParseUUIDPipe) paperId: string, @Req() request: Request): Promise<MarkSheet> {
    return this.marks.submit(who(request).userId, paperId);
  }

  @Post(':paperId/marks/return')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A', row: PAPER })
  @ApiOperation({ operationId: 'returnMarks', summary: 'Send submitted marks back, saying why' })
  @ApiOkResponse({ type: MarkSheet })
  @ApiForbiddenResponse({ description: NOT_DEPARTMENT })
  returnMarks(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: Reason,
    @Req() request: Request,
  ): Promise<MarkSheet> {
    return this.marks.returnSheet(who(request).userId, paperId, body);
  }

  @Post(':paperId/marks/sign-off')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A', row: PAPER })
  @ApiOperation({
    operationId: 'signOffMarks',
    summary: 'The HOD’s sign-off on the marks, which locks them',
  })
  @ApiOkResponse({ type: MarkSheet })
  @ApiConflictResponse({ description: 'The marks have not been submitted.' })
  @ApiForbiddenResponse({ description: NOT_DEPARTMENT })
  signOffMarks(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: SignOffMarks,
    @Req() request: Request,
  ): Promise<MarkSheet> {
    return this.marks.signOff(who(request).userId, paperId, body);
  }

  @Post(':paperId/marks/publish')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A', row: PAPER })
  @ApiOperation({
    operationId: 'publishMarks',
    summary: 'Publish signed-off marks to students and parents',
  })
  @ApiOkResponse({ type: MarkSheet })
  @ApiConflictResponse({ description: 'Not signed off. Marks are never published without it.' })
  @ApiForbiddenResponse({ description: NOT_DEPARTMENT })
  publish(@Param('paperId', ParseUUIDPipe) paperId: string, @Req() request: Request): Promise<MarkSheet> {
    return this.marks.publish(who(request).userId, paperId);
  }

  @Post(':paperId/marks/release')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({
    operationId: 'releaseMarks',
    summary: 'The teacher publishes the marks to students and parents, in one step',
    description:
      'ADR-0034: no HOD sign-off. For whoever teaches this subject to every section sitting the ' +
      'paper. Refused while any child has neither a mark nor absent. The scale in force is pinned.',
  })
  @ApiOkResponse({ type: MarkSheet })
  @ApiConflictResponse({ description: 'Already published, or the paper was never signed off.' })
  @ApiUnprocessableEntityResponse({ description: 'A child has no mark yet.' })
  @ApiForbiddenResponse({ description: 'The caller does not teach every section sitting the paper.' })
  release(@Param('paperId', ParseUUIDPipe) paperId: string, @Req() request: Request): Promise<MarkSheet> {
    return this.marks.release(who(request).userId, paperId);
  }

  @Post(':paperId/marks/recall')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'W', row: PAPER })
  @ApiOperation({
    operationId: 'recallMarks',
    summary: 'The teacher takes published marks back for a fix, saying why',
    description: 'Families stop seeing them until they are released again.',
  })
  @ApiOkResponse({ type: MarkSheet })
  @ApiConflictResponse({ description: 'The marks are not published.' })
  @ApiForbiddenResponse({ description: 'The caller does not teach every section sitting the paper.' })
  recall(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: Reason,
    @Req() request: Request,
  ): Promise<MarkSheet> {
    return this.marks.recall(who(request).userId, paperId, body);
  }

  @Post(':paperId/marks/reopen')
  @HttpCode(200)
  @RequirePermission({ module: 'exams_grading', level: 'A', row: PAPER })
  @ApiOperation({
    operationId: 'reopenMarks',
    summary: 'Reopen signed-off marks for a fix, saying why',
    description:
      'Takes the sheet back to entering and off parents’ screens. It must be submitted and ' +
      'signed off again before it is published again. Who reopened it and why is on the ' +
      'sheet and in the audit trail.',
  })
  @ApiOkResponse({ type: MarkSheet })
  @ApiConflictResponse({ description: 'The marks are not signed off, so nothing needs reopening.' })
  @ApiForbiddenResponse({ description: NOT_DEPARTMENT })
  reopen(
    @Param('paperId', ParseUUIDPipe) paperId: string,
    @Body() body: Reason,
    @Req() request: Request,
  ): Promise<MarkSheet> {
    return this.marks.reopen(who(request).userId, paperId, body);
  }
}
