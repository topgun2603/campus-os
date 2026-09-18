import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsUUID } from 'class-validator';

export class StartPayrollRun {
  @ApiProperty({ format: 'uuid', description: 'The campus. One run per campus per month.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({
    example: '2026-04-01',
    description: 'Any date in the month; it is truncated to the first.',
  })
  @IsISO8601()
  period!: string;
}

export class PayrollRunStarted {
  @ApiProperty({
    example: 'payroll:1f2e…:9a8b…:2026-04',
    description:
      'The tenant, the campus and the month. Asking again with the same three is the ' +
      'same request rather than a second run.',
  })
  workflowId!: string;

  @ApiProperty({ description: 'The engine’s id for this execution, for its own console.' })
  runId!: string;
}

export class PayrollRunState {
  @ApiProperty({
    example: 'RUNNING',
    description: 'RUNNING while drafting or waiting for approval; COMPLETED once decided.',
  })
  status!: string;

  @ApiPropertyOptional({
    description:
      'Present once it has finished: the run it drafted, how many payslips, who was ' +
      'skipped for having no salary structure, and whether it ended paid, cancelled or ' +
      'abandoned.',
  })
  result?: unknown;
}
