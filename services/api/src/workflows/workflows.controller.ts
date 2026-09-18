import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { Workflows } from './temporal.config';
import { PayrollRunStarted, PayrollRunState, StartPayrollRun } from './workflows.dto';

/**
 * Starting the monthly payroll run.
 *
 * One endpoint to begin it and one to ask what it is doing. Approving
 * the run is not here and will not be: that happens on the payroll
 * endpoint a person already uses, which knows nothing about workflows -
 * so approving payroll cannot fail because a workflow engine is down.
 */
@ApiTags('staff')
@Controller({ path: 'workflows', version: '1' })
export class WorkflowsController {
  constructor(private readonly workflows: Workflows) {}

  @Post('payroll')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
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
  start(@Body() body: StartPayrollRun): Promise<PayrollRunStarted> {
    const { tenantId, actorLabel } = who();
    return this.workflows.startPayrollRun({
      tenantId,
      branchId: body.branchId,
      period: body.period,
      requestedBy: actorLabel,
    });
  }

  @Get('payroll/:workflowId')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPayrollRunState',
    summary: 'What a started run is doing',
    description:
      'RUNNING while it is drafting or waiting for approval; COMPLETED once the run is ' +
      'paid, cancelled, or abandoned after a month with nobody deciding.',
  })
  @ApiOkResponse({ type: PayrollRunState })
  @ApiNotFoundResponse({ description: 'No such run, or not this school’s.' })
  state(@Param('workflowId') workflowId: string): Promise<PayrollRunState> {
    const { tenantId } = who();

    /*
     * A workflow id is not a tenant-scoped row, so nothing else checks
     * this.
     *
     * Everything else in this API reaches the database through a
     * transaction that has declared its tenant, and row level security
     * does the rest. Temporal is a second store with no such policy: a
     * bare `getHandle(workflowId)` would hand one school the state of
     * another school's payroll run for the cost of guessing an id. The
     * tenant is the first field of the id precisely so that this check
     * is possible, and a mismatch is a 404 rather than a 403 - whether
     * that run exists is itself not this caller's business.
     */
    if (!workflowId.startsWith(`payroll:${tenantId}:`)) {
      throw new NotFoundException('No such payroll run.');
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
