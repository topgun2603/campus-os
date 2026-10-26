import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { ProposalsService } from './proposals.service';
import { SubstitutionsService } from './substitutions.service';
import { TimetableService } from './timetable.service';
import {
  AmendEntry,
  AmendPeriod,
  AssignSubstitute,
  CancelSubstitution,
  CreateEntry,
  CreatePeriod,
  GridQuery,
  InfeasibleTimetable,
  Period,
  PeriodList,
  PeriodQuery,
  ProposalList,
  ProposalQuery,
  RaiseSubstitution,
  SolveTimetable,
  SubstituteRanking,
  Substitution,
  SubstitutionList,
  SubstitutionQuery,
  TimetableEntry,
  TimetableGrid,
  TimetableProposal,
} from './timetable.dto';

/**
 * /v1/timetable: the bell schedule, the weekly grid, covers, and the solver.
 *
 * The permission matrix has no timetable module - the handoff's ten are what
 * schools hold - so the timetable sits on the same two cells as the academic
 * structure it is built from, for the same reasons:
 *
 *   reading is student_records:R, which is everybody who works here. A
 *   teacher who cannot read the grid cannot find their own next lesson;
 *
 *   writing is roles_audit:W, which is the principal. Moving the lunch bell,
 *   re-solving the week or sending a teacher to cover a class changes where
 *   every adult in the building stands, which is administration rather than
 *   data entry. Proposals and the substitute ranking are read at roles_audit:R
 *   because they are the screen that leads to those writes.
 *
 * Every route that names a row also declares it, and the guard walks each one
 * to its campus: a lesson, a period, a cover and a proposal are each reached
 * where somebody works, and refused in one sentence otherwise - another
 * campus, another school and an id never issued alike.
 */
@ApiTags('timetable')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'timetable', version: '1' })
export class TimetableController {
  constructor(
    private readonly timetable: TimetableService,
    private readonly substitutions: SubstitutionsService,
    private readonly proposals: ProposalsService,
  ) {}

  // ---------------------------------------------------------------- grid

  @Get()
  @RequirePermission({
    module: 'student_records',
    level: 'R',
    row: { kind: 'branch', from: 'query', key: 'branchId' },
  })
  @ApiOperation({
    operationId: 'getTimetable',
    summary: 'The week: every period of the day and every lesson in it',
    description:
      'One campus and year, optionally one section ("Timetable · 9-B") or one teacher. A lesson ' +
      'with no teacher is a gap, returned rather than hidden.',
  })
  @ApiOkResponse({ type: TimetableGrid })
  @ApiForbiddenResponse({ description: 'No read access, or not at this campus.' })
  grid(@Query() query: GridQuery): Promise<TimetableGrid> {
    return this.timetable.grid(this.tenant(), query);
  }

  @Post('entries')
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'section', from: 'body', key: 'sectionId' },
  })
  @ApiOperation({
    operationId: 'createTimetableEntry',
    summary: 'Put a lesson in the grid',
    description:
      'The lesson’s campus is its section’s. A section, teacher or room already busy then is a ' +
      '409 that says which.',
  })
  @ApiCreatedResponse({ type: TimetableEntry })
  @ApiConflictResponse({ description: 'A clash, a break, or another campus’s period.' })
  createEntry(@Body() body: CreateEntry): Promise<TimetableEntry> {
    return this.timetable.createEntry(body);
  }

  @Patch('entries/:id')
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'timetable_entry', from: 'params', key: 'id' },
  })
  @ApiOperation({
    operationId: 'amendTimetableEntry',
    summary: 'Move a lesson, or change its subject, teacher or room',
    description: 'A field left out is left alone; null clears it. Refused while a cover is arranged.',
  })
  @ApiOkResponse({ type: TimetableEntry })
  @ApiNotFoundResponse({ description: 'No such lesson.' })
  amendEntry(@Param('id') id: string, @Body() body: AmendEntry): Promise<TimetableEntry> {
    return this.timetable.amendEntry(id, body);
  }

  @Delete('entries/:id')
  @HttpCode(204)
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'timetable_entry', from: 'params', key: 'id' },
  })
  @ApiOperation({
    operationId: 'deleteTimetableEntry',
    summary: 'Take a lesson out of the grid',
    description: 'A cover arranged for it keeps its record and loses only the link.',
  })
  @ApiNoContentResponse()
  deleteEntry(@Param('id') id: string): Promise<void> {
    return this.timetable.deleteEntry(id);
  }

  // ------------------------------------------------------------- periods

  @Get('periods')
  @RequirePermission({
    module: 'student_records',
    level: 'R',
    row: { kind: 'branch', from: 'query', key: 'branchId' },
  })
  @ApiOperation({ operationId: 'listPeriods', summary: 'A campus’s bell schedule for a year' })
  @ApiOkResponse({ type: PeriodList })
  async periods(@Query() query: PeriodQuery): Promise<PeriodList> {
    return { items: await this.timetable.periods(this.tenant(), query) };
  }

  @Post('periods')
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'branch', from: 'body', key: 'branchId' },
  })
  @ApiOperation({
    operationId: 'createPeriod',
    summary: 'Add a period to the bell schedule',
    description: 'A break is a period too: the grid draws it and nothing is taught in it.',
  })
  @ApiCreatedResponse({ type: Period })
  @ApiConflictResponse({ description: 'The number is taken, or it overlaps another period.' })
  createPeriod(@Body() body: CreatePeriod): Promise<Period> {
    return this.timetable.createPeriod(body);
  }

  @Patch('periods/:id')
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'period', from: 'params', key: 'id' },
  })
  @ApiOperation({ operationId: 'amendPeriod', summary: 'Move a bell, rename a period, or change its kind' })
  @ApiOkResponse({ type: Period })
  @ApiConflictResponse({ description: 'It would overlap, or a period with lessons would become a break.' })
  amendPeriod(@Param('id') id: string, @Body() body: AmendPeriod): Promise<Period> {
    return this.timetable.amendPeriod(id, body);
  }

  @Delete('periods/:id')
  @HttpCode(204)
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'period', from: 'params', key: 'id' },
  })
  @ApiOperation({ operationId: 'deletePeriod', summary: 'Remove a period nothing is scheduled in' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'Lessons or covers are in it.' })
  deletePeriod(@Param('id') id: string): Promise<void> {
    return this.timetable.deletePeriod(id);
  }

  // ------------------------------------------------------- substitutions

  @Get('substitutions')
  @RequirePermission({
    module: 'student_records',
    level: 'R',
    row: { kind: 'branch', from: 'query', key: 'branchId' },
  })
  @ApiOperation({
    operationId: 'listSubstitutions',
    summary: 'The covers a campus needs on one day',
    description: '"4 substitutions today", and which of them nobody has been assigned to yet.',
  })
  @ApiOkResponse({ type: SubstitutionList })
  async listSubstitutions(@Query() query: SubstitutionQuery): Promise<SubstitutionList> {
    return { items: await this.substitutions.list(this.tenant(), query) };
  }

  @Post('substitutions')
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'timetable_entry', from: 'body', key: 'timetableEntryId' },
  })
  @ApiOperation({
    operationId: 'raiseSubstitution',
    summary: 'Say a lesson needs covering on a day',
    description:
      'Unassigned until a person picks somebody. The absent teacher is the lesson’s own, copied ' +
      'so the record survives a re-solve.',
  })
  @ApiCreatedResponse({ type: Substitution })
  @ApiConflictResponse({ description: 'Wrong weekday, no teacher to cover for, or already raised.' })
  raiseSubstitution(@Body() body: RaiseSubstitution): Promise<Substitution> {
    return this.substitutions.raise(body);
  }

  @Get('substitutions/:id/candidates')
  @RequirePermission({
    module: 'roles_audit',
    level: 'R',
    row: { kind: 'substitution', from: 'params', key: 'id' },
  })
  @ApiOperation({
    operationId: 'rankSubstitutes',
    summary: 'Who could take a cover, best first',
    description:
      '"Ranked by subject fit and current load. AI proposes; you confirm." Only people free at ' +
      'that time and not away are listed. Nothing is assigned by asking.',
  })
  @ApiOkResponse({ type: SubstituteRanking })
  rankSubstitutes(@Param('id') id: string): Promise<SubstituteRanking> {
    return this.substitutions.rank(this.tenant(), id);
  }

  @Post('substitutions/:id/assign')
  @HttpCode(200)
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'substitution', from: 'params', key: 'id' },
  })
  @ApiOperation({
    operationId: 'assignSubstitute',
    summary: 'Confirm who covers',
    description: 'Recorded under the caller’s name. Refused if they are teaching, covering or away then.',
  })
  @ApiOkResponse({ type: Substitution })
  @ApiConflictResponse({ description: 'That person is not free, or the cover was cancelled.' })
  assignSubstitute(@Param('id') id: string, @Body() body: AssignSubstitute): Promise<Substitution> {
    return this.substitutions.assign(id, body);
  }

  @Post('substitutions/:id/cancel')
  @HttpCode(200)
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'substitution', from: 'params', key: 'id' },
  })
  @ApiOperation({ operationId: 'cancelSubstitution', summary: 'Cancel a cover, keeping the record' })
  @ApiOkResponse({ type: Substitution })
  cancelSubstitution(@Param('id') id: string, @Body() body: CancelSubstitution): Promise<Substitution> {
    return this.substitutions.cancel(id, body);
  }

  // ----------------------------------------------------------- proposals

  @Post('proposals')
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'branch', from: 'body', key: 'branchId' },
  })
  @ApiOperation({
    operationId: 'solveTimetable',
    summary: 'Re-solve: ask the solver for a week, without changing the grid',
    description:
      'CP-SAT places every lesson with no section, teacher or room in two places at once, ' +
      'nobody scheduled while away, and no subject more than maxPerDay times a day, evening out ' +
      'each teacher’s busiest day. The result is a proposal; the grid changes only when a person ' +
      'commits it. With no lessons given, the current grid’s lessons are re-placed.',
  })
  @ApiCreatedResponse({ type: TimetableProposal })
  @ApiUnprocessableEntityResponse({
    type: InfeasibleTimetable,
    description: 'No week satisfies every rule, or none was found in time. Says which rules collide.',
  })
  @ApiServiceUnavailableResponse({ description: 'The solver is not answering.' })
  solve(@Body() body: SolveTimetable): Promise<TimetableProposal> {
    return this.proposals.solve(this.tenant(), body);
  }

  @Get('proposals')
  @RequirePermission({
    module: 'roles_audit',
    level: 'R',
    row: { kind: 'branch', from: 'query', key: 'branchId' },
  })
  @ApiOperation({ operationId: 'listTimetableProposals', summary: 'Proposed weeks for a campus, newest first' })
  @ApiOkResponse({ type: ProposalList })
  async listProposals(@Query() query: ProposalQuery): Promise<ProposalList> {
    return { items: await this.proposals.list(this.tenant(), query) };
  }

  @Get('proposals/:id')
  @RequirePermission({
    module: 'roles_audit',
    level: 'R',
    row: { kind: 'timetable_proposal', from: 'params', key: 'id' },
  })
  @ApiOperation({ operationId: 'getTimetableProposal', summary: 'One proposed week, lesson by lesson' })
  @ApiOkResponse({ type: TimetableProposal })
  getProposal(@Param('id') id: string): Promise<TimetableProposal> {
    return this.proposals.get(this.tenant(), id);
  }

  @Post('proposals/:id/commit')
  @HttpCode(200)
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'timetable_proposal', from: 'params', key: 'id' },
  })
  @ApiOperation({
    operationId: 'commitTimetableProposal',
    summary: 'Make a proposed week the timetable',
    description:
      'Replaces the proposal’s sections’ lessons on its days, in one transaction, under the ' +
      'caller’s name. Other waiting proposals for those sections are superseded.',
  })
  @ApiOkResponse({ type: TimetableProposal })
  @ApiConflictResponse({ description: 'Already decided, superseded, or the grid has changed since.' })
  commit(@Param('id') id: string): Promise<TimetableProposal> {
    return this.proposals.commit(id);
  }

  @Post('proposals/:id/discard')
  @HttpCode(200)
  @RequirePermission({
    module: 'roles_audit',
    level: 'W',
    row: { kind: 'timetable_proposal', from: 'params', key: 'id' },
  })
  @ApiOperation({ operationId: 'discardTimetableProposal', summary: 'Decline a proposed week' })
  @ApiOkResponse({ type: TimetableProposal })
  discard(@Param('id') id: string): Promise<TimetableProposal> {
    return this.proposals.discard(id);
  }

  private tenant(): string {
    const context = currentContext();
    if (!context) throw new UnauthorizedException('Sign-in required.');
    return context.tenantId;
  }
}
