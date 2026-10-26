import {
  Body,
  Controller,
  Get,
  ForbiddenException,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { Workflows } from './temporal.config';
import {
  PayrollRunStarted,
  PayrollRunState,
  SettlementCycleStarted,
  StartPayrollRun,
} from './workflows.dto';

/**
 * Starting the monthly payroll run.
 *
 * One endpoint to begin it and one to ask what it is doing. Approving
 * the run is not here and will not be: that happens on the payroll
 * endpoint a person already uses, which knows nothing about workflows -
 * so approving payroll cannot fail because a workflow engine is down.
 *
 * And the school's settlement cycle, which is about every family's money and
 * no one child's: both its routes need their level through a grant that
 * names no scope (S2-PAY-10).
 */
@ApiTags('staff')
@Controller({ path: 'workflows', version: '1' })
export class WorkflowsController {
  constructor(private readonly workflows: Workflows) {}

  // The campus is checked against the caller's own, as opening a run by hand
  // is: drafting a month of another campus's payslips is editing its payroll.
  @Post('payroll')
  @RequirePermission({
    module: 'staff_hr_payroll',
    level: 'W',
    branchFrom: 'body',
    branchKey: 'branchId',
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'startPayrollRun',
    summary: 'Draft a month of payslips, then wait for somebody to approve them',
    description:
      'Opens the run and drafts a payslip for every active member of staff from their ' +
      'standing salary. Then it waits - for days, if that is how long approval takes - ' +
      'and marks the run paid once somebody approves it. It approves nothing itself. ' +
      'Asking twice for the same campus and month is the same request: the workflow id ' +
      'is the tenant, the campus and the month, and a duplicate is refused by the engine ' +
      'rather than by a check here.',
  })
  @ApiCreatedResponse({ type: PayrollRunStarted })
  @ApiServiceUnavailableResponse({
    description: 'The workflow engine is unreachable. Nothing was drafted.',
  })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not work at.' })
  start(@Body() body: StartPayrollRun): Promise<PayrollRunStarted> {
    const { tenantId, actorLabel } = who();
    return this.workflows.startPayrollRun({
      tenantId,
      branchId: body.branchId,
      period: body.period,
      requestedBy: actorLabel,
    });
  }

  @Post('settlement')
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'startSettlementCycle',
    summary: 'Make sure this school’s settlement cycle is running',
    description:
      'A daily pass that asks the aggregator what it has paid out, records it, and ' +
      'matches payments into their payout. One per school, for as long as the school ' +
      'exists - asking again when it is already running is not a second cycle, and ' +
      '`started` says which happened. Two cycles would import the same payouts twice.',
  })
  @ApiCreatedResponse({ type: SettlementCycleStarted })
  @ApiServiceUnavailableResponse({ description: 'The workflow engine is unreachable.' })
  startSettlement(): Promise<SettlementCycleStarted> {
    const { tenantId } = who();
    return this.workflows.startSettlementCycle({ tenantId });
  }

  @Get('settlement')
  @RequirePermission({ module: 'invoicing_payments', level: 'R', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getSettlementCycleState',
    summary: 'Whether this school’s settlement cycle is running',
    description:
      'NOT_STARTED where nobody has begun one, which is a state rather than an error: ' +
      'a school whose payouts are not being imported should be able to see that.',
  })
  @ApiOkResponse({ type: PayrollRunState })
  settlementState(): Promise<PayrollRunState> {
    // Scoped by the caller's tenant rather than by an id from the URL:
    // there is one cycle per school and its id is the tenant, so there
    // is nothing here to guess.
    const { tenantId } = who();
    return this.workflows.settlementCycleStatus(tenantId);
  }

  @Get('payroll/:workflowId')
  // The workflow is the run's monthly draft, so its state is reached as the
  // run is: the guard walks the id to the payroll run for that campus and
  // month, and asks whether the caller reaches the run's campus.
  @RequirePermission({
    module: 'staff_hr_payroll',
    level: 'R',
    row: { kind: 'payroll_run', from: 'params', key: 'workflowId', via: 'payroll_workflow' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPayrollRunState',
    summary: 'What a started run is doing',
    description:
      'RUNNING while it is drafting or waiting for approval; COMPLETED once the run is ' +
      'paid, cancelled, or abandoned after a month with nobody deciding. Reached as the ' +
      'payroll run it drafts is: a workflow for a campus the caller does not reach, at ' +
      'another school, or whose run has not been drafted yet is the same 403.',
  })
  @ApiOkResponse({ type: PayrollRunState })
  @ApiForbiddenResponse({
    description: 'No read access, or a run out of reach, at another school, or not drafted.',
  })
  state(@Param('workflowId') workflowId: string): Promise<PayrollRunState> {
    const { tenantId } = who();

    /*
     * A workflow id is not a tenant-scoped row. Temporal is a second store
     * with no row level security: a bare `getHandle(workflowId)` would hand
     * one school the state of another school's run for the cost of guessing
     * an id. The guard has already resolved the id to a run of this school's
     * (ScopeService.payrollRunOfWorkflow checks the tenant field), so this
     * cannot fail - it is kept because nothing else stands between this
     * handler and Temporal if the declaration above is ever removed.
     */
    if (!workflowId.startsWith(`payroll:${tenantId}:`)) {
      throw new ForbiddenException('Not permitted for this payroll run.');
    }

    return this.workflows.payrollRunStatus(workflowId);
  }
}

/** The signed-in person, or a 401 rather than a workflow with no school. */
function who(): { tenantId: string; actorLabel: string | undefined } {
  const context = currentContext();
  if (!context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, actorLabel: context.actorLabel };
}
