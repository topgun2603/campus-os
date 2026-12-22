import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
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
import { ScopeService } from '../authz/scope.service';
import { StaffService } from './staff.service';
import { StaffImportResult, ImportStaff, StaffImportService } from './staff-import';
import {
  AddPayslip,
  CreatePayrollRun,
  CreateStaff,
  DeleteStaff,
  DraftedPayroll,
  EndSalaryLine,
  StaffMember,
  UpdateStaff,
  LeaveDecision,
  LeaveQuery,
  LeavePage,
  LeaveRequest,
  LeaveType,
  SalaryComponent,
  PayrollDecision,
  PayrollRun,
  PayrollRunDetail,
  RequestLeave,
  SalaryLine,
  SetSalaryLine,
  StaffPage,
  StaffQuery,
} from './staff.dto';

/*
 * Whose row each route is about.
 *
 * Every route that names a member of staff, their leave or a payroll run
 * declares it, and the guard walks it back to a campus: a payroll clerk
 * granted one campus reaches that campus's people and runs and no other's.
 * Another campus, another school and an id that names nothing are the same
 * 403. The rule itself - why a campus, and why a section-scoped grant reaches
 * nobody - is ScopeService.staffScope's.
 */
const STAFF_IN_PATH = { kind: 'staff', from: 'params', key: 'id' } as const;
const RUN_IN_PATH = { kind: 'payroll_run', from: 'params', key: 'id' } as const;
const OUT_OF_REACH =
  'Not permitted, or not in reach: a member of staff, leave request or payroll run on a ' +
  'campus the caller’s grants do not cover. The same answer for another school and for an ' +
  'id that names nothing.';
const NOT_THIS_CAMPUS = 'No write access, or a campus the caller does not work at.';

/**
 * Staff, payroll and leave.
 *
 * All of it behind staff_hr_payroll, which this item adds to the shipped
 * permission matrix. It is deliberately a module of its own rather than
 * folded into invoicing_payments: a school's accounts clerk raises invoices
 * to parents and has no business reading what the teachers are paid, and a
 * head of department approves leave without touching either.
 *
 * Reading the register is R; opening a run or deciding anything is W; and
 * the levels are what a school edits per module, so this is the axis that
 * matters.
 */
@ApiTags('staff')
@Controller({ path: 'staff', version: '1' })
export class StaffController {
  constructor(
    private readonly staff: StaffService,
    private readonly imports: StaffImportService,
    private readonly scope: ScopeService,
  ) {}

  @Get()
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listStaff',
    summary: 'The staff register',
    description:
      'Narrowed to the campuses the caller reaches. hasLogin says whether the person ' +
      'has an account: most support staff do not, and the register says so rather than ' +
      'implying one that was never created.',
  })
  @ApiOkResponse({ type: StaffPage })
  list(@Query() query: StaffQuery, @Req() request: Request): Promise<StaffPage> {
    const { tenantId, userId } = who(request);
    return this.staff.list(tenantId, userId, query);
  }

  @Post()
  @RequirePermission({
    module: 'staff_hr_payroll',
    level: 'W',
    branchFrom: 'body',
    branchKey: 'branchId',
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'addStaff',
    summary: 'Add somebody to the register',
    description: 'A login is optional. A cook and a driver are on the payroll and never sign in.',
  })
  @ApiConflictResponse({ description: 'That employee number or login is already in use.' })
  @ApiForbiddenResponse({ description: NOT_THIS_CAMPUS })
  add(@Body() body: CreateStaff): Promise<{ id: string }> {
    return this.staff.create(body);
  }

  /*
   * The school's own spreadsheet of staff (S4-WEB-120). The import the
   * platform's import centre runs for a school (S4-PLT-29), now open to the
   * school itself: the same rows, the same all-or-nothing contract, the same
   * dry run. What a school adds is reach - a campus clerk imports onto their
   * own campus only, and a row elsewhere refuses the file.
   */
  @Post('import')
  @HttpCode(200)
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'importStaff',
    summary: 'A spreadsheet of staff, all of it or none of it',
    description:
      'Rows carry the campus by name or code. With dryRun the same work runs and is rolled back, ' +
      'so a preview is the real validation. Any problem anywhere rolls the whole file back and every ' +
      'problem is returned at once, by line.\n\n' +
      'A row on a campus whose staff the caller does not manage is one of those problems, so the file ' +
      'is refused and nothing is written. A row with no campus goes to the only campus the caller can ' +
      'place staff on, and is a problem when there is more than one.',
  })
  @ApiOkResponse({ type: StaffImportResult })
  @ApiForbiddenResponse({ description: 'No write access to staff.' })
  async importStaff(@Body() body: ImportStaff, @Req() request: Request): Promise<StaffImportResult> {
    const { tenantId, userId } = who(request);
    const reach = await this.scope.staffScope(tenantId, userId);
    return this.imports.importStaff(body.rows, body.dryRun ?? false, reach);
  }

  /*
   * The two lookups the forms are made of.
   *
   * Read, not write: choosing what a payslip line may be is a decision a
   * school makes elsewhere, and a clerk filling a run only has to see the
   * list. Both are gated on the same module as the things they fill in -
   * offering the shape of a school's salary structure to somebody who may
   * not see a payslip would leak most of what a payslip says.
   */
  @Get('salary-components')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listSalaryComponents',
    summary: 'What a payslip line may be made of',
    description:
      'In the school’s own display order, earnings before deductions, because that is ' +
      'the order a payslip reads in. statutory separates Provident Fund and professional ' +
      'tax from voluntary deductions.',
  })
  @ApiOkResponse({ type: [SalaryComponent] })
  components(@Req() request: Request): Promise<SalaryComponent[]> {
    const { tenantId } = who(request);
    return this.staff.salaryComponents(tenantId);
  }

  // ------------------------------------------------------ standing salary

  @Get(':id/salary')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStaffSalary',
    summary: 'What one person is paid, per component',
    description:
      'Current and historic lines together, because "why is this payslip different from ' +
      'last month’s" is the question this answers, and the answer is two rows. `current` ' +
      'says which apply today.',
  })
  @ApiOkResponse({ type: [SalaryLine] })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  salary(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<SalaryLine[]> {
    const { tenantId } = who(request);
    return this.staff.salary(tenantId, id);
  }

  @Post(':id/salary')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setStaffSalary',
    summary: 'Add a line to somebody’s standing salary',
    description:
      'A raise is two operations rather than an edit: end the existing line the day ' +
      'before, and add the new one. That is what keeps last month’s payroll correct, ' +
      'and it is why the database refuses two amounts for one component on one day.',
  })
  @ApiOkResponse({ type: [SalaryLine] })
  @ApiConflictResponse({ description: 'That component already has an amount covering those dates.' })
  @ApiUnprocessableEntityResponse({ description: 'The period ends before it starts.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  setSalary(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetSalaryLine,
    @Req() request: Request,
  ): Promise<SalaryLine[]> {
    const { tenantId } = who(request);
    return this.staff.setSalary(tenantId, id, body);
  }

  /*
   * The line is reached through the person: the guard checks the member of
   * staff in the path, and the delete only matches a line that is theirs. A
   * line id borrowed from somebody out of reach, put under somebody in reach,
   * removes nothing and is a 404.
   */
  @Delete(':id/salary/:lineId')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'removeStaffSalary',
    summary: 'Remove a salary line',
    description:
      'Allowed, unlike anything in payroll: a line is a plan rather than a record of ' +
      'money that moved. A line entered against the wrong person has no business being ' +
      'preserved - what must survive is the payslip it produced, and that cannot be ' +
      'deleted at all.',
  })
  @ApiOkResponse({ type: [SalaryLine] })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  removeSalary(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Req() request: Request,
  ): Promise<SalaryLine[]> {
    const { tenantId } = who(request);
    return this.staff.removeSalary(tenantId, id, lineId);
  }

  @Patch(':id/salary/:lineId')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'endStaffSalary',
    summary: 'End a salary line on a day',
    description:
      'How a raise is recorded: end the old figure the day before the new one starts, then ' +
      'add the new one. The months it covered keep drafting as they were paid.',
  })
  @ApiOkResponse({ type: [SalaryLine] })
  @ApiUnprocessableEntityResponse({ description: 'An end before the start.' })
  @ApiConflictResponse({ description: 'The new end would overlap another figure for that component.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  endSalary(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body() body: EndSalaryLine,
    @Req() request: Request,
  ): Promise<SalaryLine[]> {
    const { tenantId } = who(request);
    return this.staff.endSalary(tenantId, id, lineId, body.effectiveTo);
  }

  @Get('leave-types')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listLeaveTypes',
    summary: 'The kinds of leave a school grants',
    description:
      'unpaid says whether a day of it is loss of pay, so somebody applying reads that ' +
      'before they apply rather than on the payslip.',
  })
  @ApiOkResponse({ type: [LeaveType] })
  leaveTypes(@Req() request: Request): Promise<LeaveType[]> {
    const { tenantId } = who(request);
    return this.staff.leaveTypes(tenantId);
  }

  // ------------------------------------------------------------- payroll

  @Get('payroll')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listPayrollRuns',
    summary: 'Payroll runs, newest month first',
    description: 'Narrowed to the campuses whose staff the caller reaches.',
  })
  @ApiOkResponse({ type: [PayrollRun] })
  runs(@Query() query: StaffQuery, @Req() request: Request): Promise<PayrollRun[]> {
    const { tenantId, userId } = who(request);
    return this.staff.runs(tenantId, userId, query.branchId);
  }

  @Get('payroll/:id')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R', row: RUN_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPayrollRun',
    summary: 'One run, with its payslips and their lines',
    description:
      'Totals come from the database, which keeps a payslip as the sum of its lines and ' +
      'a run as the sum of its payslips. Nothing here adds anything up.',
  })
  @ApiOkResponse({ type: PayrollRunDetail })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  run(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<PayrollRunDetail> {
    const { tenantId } = who(request);
    return this.staff.run(tenantId, id);
  }

  @Post('payroll')
  @RequirePermission({
    module: 'staff_hr_payroll',
    level: 'W',
    branchFrom: 'body',
    branchKey: 'branchId',
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'openPayrollRun',
    summary: 'Open a run for a month',
    description: 'One run per campus per month; a second is a 409 rather than a duplicate.',
  })
  @ApiConflictResponse({ description: 'That month already has a run for this campus.' })
  @ApiForbiddenResponse({ description: NOT_THIS_CAMPUS })
  open(@Body() body: CreatePayrollRun): Promise<{ id: string }> {
    return this.staff.openRun(body);
  }

  /*
   * Two rows, both in reach: the run, and the person being put on it. The
   * service then refuses a person from another campus's register, because a
   * run pays one campus and every reach check on a run trusts that it does.
   */
  @Post('payroll/:id/payslips')
  @RequirePermission({
    module: 'staff_hr_payroll',
    level: 'W',
    row: [RUN_IN_PATH, { kind: 'staff', from: 'body', key: 'staffId' }],
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'addPayslip',
    summary: 'Put somebody on a run',
    description:
      'Amounts are always positive; whether a component adds or subtracts is the ' +
      'component’s own kind.',
  })
  @ApiOkResponse({ type: PayrollRunDetail })
  @ApiConflictResponse({ description: 'That person is already on this run, or the run is paid.' })
  @ApiUnprocessableEntityResponse({ description: 'That person is on another campus’s register.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  addPayslip(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddPayslip,
    @Req() request: Request,
  ): Promise<PayrollRunDetail> {
    const { tenantId } = who(request);
    return this.staff.addPayslip(tenantId, id, body);
  }

  @Post('payroll/:id/draft')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: RUN_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'draftPayrollRun',
    summary: 'Put everyone on the run, from what they are paid',
    description:
      'One payslip per person on the campus roll, filled from the salary standing on the ' +
      'first of the month, in one transaction. People already on the run are left as they ' +
      'are, so asking twice adds only who is missing. Nobody is drafted at zero: people ' +
      'with no salary come back in `skipped`, and lines on a retired component in `omitted`.',
  })
  @ApiOkResponse({ type: DraftedPayroll })
  @ApiConflictResponse({ description: 'The run is approved, paid or cancelled.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  draftRun(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<DraftedPayroll> {
    const { tenantId } = who(request);
    return this.staff.draftRun(tenantId, id);
  }

  @Post('payroll/:id/status')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: RUN_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'decidePayrollRun',
    summary: 'Approve, pay or cancel a run',
    description:
      'A paid run is sealed by the database and cannot be edited, un-paid or deleted. ' +
      'This does not check the status first and then write - that is a read and a write ' +
      'with a gap between them. It tries, and turns the refusal into a 409.',
  })
  @ApiOkResponse({ type: PayrollRunDetail })
  @ApiConflictResponse({ description: 'A paid run cannot be changed.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  decideRun(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() decision: PayrollDecision,
    @Req() request: Request,
  ): Promise<PayrollRunDetail> {
    const { tenantId, name } = who(request);
    return this.staff.decideRun(tenantId, id, name, decision);
  }

  // --------------------------------------------------------------- leave

  @Get('leave')
  @RequirePermission({
    module: 'staff_hr_payroll',
    level: 'R',
    row: { kind: 'staff', from: 'query', key: 'staffId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listLeave',
    summary: 'Leave requests, newest first, a page at a time',
    description:
      'Narrowed to the campuses whose staff the caller reaches. Naming one person with ' +
      'staffId asks about them, and somebody out of reach is a 403 rather than an empty list. ' +
      'from and to keep the requests with any day in that range; total counts every match.',
  })
  @ApiOkResponse({ type: LeavePage })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  leave(@Query() query: LeaveQuery, @Req() request: Request): Promise<LeavePage> {
    const { tenantId, userId } = who(request);
    return this.staff.leave(tenantId, userId, query);
  }

  @Post('leave')
  @RequirePermission({
    module: 'staff_hr_payroll',
    level: 'W',
    row: { kind: 'staff', from: 'body', key: 'staffId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'requestLeave',
    summary: 'Ask for leave',
    description:
      'The day count is computed here, inclusive of both ends, because the fourteenth ' +
      'to the sixteenth is three days and a client that sent its own number could send ' +
      'two - which reaches payroll as the wrong deduction.',
  })
  @ApiUnprocessableEntityResponse({ description: 'Leave cannot end before it starts.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  request(@Body() body: RequestLeave): Promise<{ id: string }> {
    return this.staff.requestLeave(body);
  }

  @Post('leave/:id/decision')
  @RequirePermission({
    module: 'staff_hr_payroll',
    level: 'W',
    row: { kind: 'leave_request', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'decideLeave',
    summary: 'Approve or reject leave',
    description:
      'Two approved leaves for one person cannot overlap, and that is an exclusion ' +
      'constraint rather than a check in this handler - two approvers pressing the ' +
      'button at the same moment both see no conflict if it is a SELECT. The loser gets ' +
      'a 409.',
  })
  @ApiOkResponse({ type: LeaveRequest })
  @ApiConflictResponse({ description: 'Approved leave already covers some of those days.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  decideLeave(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() decision: LeaveDecision,
    @Req() request: Request,
  ): Promise<LeaveRequest> {
    const { tenantId, userId, name } = who(request);
    return this.staff.decideLeave(tenantId, userId, id, name, decision);
  }

  /*
   * The routes on a bare :id go last. Nest matches in declaration order, so
   * declared above them /staff/payroll and /staff/leave were read as an id and
   * refused with "id must be a UUID" (found 2026-10-28).
   */
  @Get(':id')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getStaffMember', summary: 'One member of staff' })
  @ApiOkResponse({ type: StaffMember })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  one(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<StaffMember> {
    const { tenantId } = who(request);
    return this.staff.get(tenantId, id);
  }

  @Patch(':id')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updateStaff',
    summary: 'Correct a record, or mark somebody on leave or left',
    description:
      'Only the fields sent change; null clears an optional one. Status left needs leftOn and ' +
      'a statusNote, and ends the login’s role grants in the same transaction.',
  })
  @ApiOkResponse({ type: StaffMember })
  @ApiConflictResponse({ description: 'That employee number or login is already in use.' })
  @ApiUnprocessableEntityResponse({ description: 'Left needs a date and a reason.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateStaff,
    @Req() request: Request,
  ): Promise<StaffMember> {
    const { tenantId } = who(request);
    return this.staff.update(tenantId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission({ module: 'staff_hr_payroll', level: 'A', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'deleteStaff',
    summary: 'Delete an entry made by mistake',
    description:
      'Only while nothing references the person (payslip, salary, leave, timetable). ' +
      'Otherwise 409 and the person should be marked left. The reason is audited.',
  })
  @ApiConflictResponse({ description: 'Records reference this person; mark them left instead.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  async remove(@Param('id', ParseUUIDPipe) id: string, @Body() body: DeleteStaff): Promise<void> {
    await this.staff.remove(id, body);
  }
}

/** The signed-in person, or a 401 rather than a query with no tenant in it. */
function who(request: Request): { tenantId: string; userId: string; name: string | undefined } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub, name: context.actorLabel };
}
