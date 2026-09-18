import {
  Body,
  Controller,
  Delete,
  Get,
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
import { StaffService } from './staff.service';
import {
  AddPayslip,
  CreatePayrollRun,
  CreateStaff,
  LeaveDecision,
  LeaveQuery,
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
  constructor(private readonly staff: StaffService) {}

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
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'addStaff',
    summary: 'Add somebody to the register',
    description: 'A login is optional. A cook and a driver are on the payroll and never sign in.',
  })
  @ApiConflictResponse({ description: 'That employee number or login is already in use.' })
  add(@Body() body: CreateStaff): Promise<{ id: string }> {
    return this.staff.create(body);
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
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R' })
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
  salary(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<SalaryLine[]> {
    const { tenantId } = who(request);
    return this.staff.salary(tenantId, id);
  }

  @Post(':id/salary')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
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
  setSalary(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetSalaryLine,
    @Req() request: Request,
  ): Promise<SalaryLine[]> {
    const { tenantId } = who(request);
    return this.staff.setSalary(tenantId, id, body);
  }

  @Delete(':id/salary/:lineId')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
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
  removeSalary(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Req() request: Request,
  ): Promise<SalaryLine[]> {
    const { tenantId } = who(request);
    return this.staff.removeSalary(tenantId, id, lineId);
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
  @ApiOperation({ operationId: 'listPayrollRuns', summary: 'Payroll runs, newest month first' })
  @ApiOkResponse({ type: [PayrollRun] })
  runs(@Query() query: StaffQuery, @Req() request: Request): Promise<PayrollRun[]> {
    const { tenantId } = who(request);
    return this.staff.runs(tenantId, query.branchId);
  }

  @Get('payroll/:id')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPayrollRun',
    summary: 'One run, with its payslips and their lines',
    description:
      'Totals come from the database, which keeps a payslip as the sum of its lines and ' +
      'a run as the sum of its payslips. Nothing here adds anything up.',
  })
  @ApiOkResponse({ type: PayrollRunDetail })
  run(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<PayrollRunDetail> {
    const { tenantId } = who(request);
    return this.staff.run(tenantId, id);
  }

  @Post('payroll')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'openPayrollRun',
    summary: 'Open a run for a month',
    description: 'One run per campus per month; a second is a 409 rather than a duplicate.',
  })
  @ApiConflictResponse({ description: 'That month already has a run for this campus.' })
  open(@Body() body: CreatePayrollRun): Promise<{ id: string }> {
    return this.staff.openRun(body);
  }

  @Post('payroll/:id/payslips')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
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
  addPayslip(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddPayslip,
    @Req() request: Request,
  ): Promise<PayrollRunDetail> {
    const { tenantId } = who(request);
    return this.staff.addPayslip(tenantId, id, body);
  }

  @Post('payroll/:id/status')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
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
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'listLeave', summary: 'Leave requests, newest first' })
  @ApiOkResponse({ type: [LeaveRequest] })
  leave(@Query() query: LeaveQuery, @Req() request: Request): Promise<LeaveRequest[]> {
    const { tenantId } = who(request);
    return this.staff.leave(tenantId, query);
  }

  @Post('leave')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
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
  request(@Body() body: RequestLeave): Promise<{ id: string }> {
    return this.staff.requestLeave(body);
  }

  @Post('leave/:id/decision')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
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
  @ApiForbiddenResponse({ description: 'No write access to staff, HR and payroll.' })
  decideLeave(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() decision: LeaveDecision,
    @Req() request: Request,
  ): Promise<LeaveRequest> {
    const { tenantId, name } = who(request);
    return this.staff.decideLeave(tenantId, id, name, decision);
  }
}

/** The signed-in person, or a 401 rather than a query with no tenant in it. */
function who(request: Request): { tenantId: string; userId: string; name: string | undefined } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub, name: context.actorLabel };
}
