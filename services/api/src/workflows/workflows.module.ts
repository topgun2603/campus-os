import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { StaffModule } from '../staff/staff.module';
import { Workflows } from './temporal.config';
import { WorkflowsController } from './workflows.controller';

/**
 * Long-running work, per the blueprint: payroll runs and settlement
 * cycles, which wait days for a human and must survive a restart.
 *
 * `StaffModule` because the worker's activities are that module's
 * services - the workflow has no privileged path to the database and
 * goes through the same code a request does. `ADR-0010` has the
 * reasoning.
 */
@Module({
  imports: [StaffModule, PaymentsModule],
  controllers: [WorkflowsController],
  providers: [Workflows],
  exports: [Workflows],
})
export class WorkflowsModule {}
