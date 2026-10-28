import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { FINANCE_LINES, FINANCE_SECTIONS } from './group-finance.lines';
import type { FinanceLineKey, FinanceSection } from './group-finance.lines';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export class GroupFinanceQuery {
  @ApiPropertyOptional({
    example: '2026-08',
    description: 'The first calendar month, YYYY-MM. Omitted, two months before `to`.',
  })
  @IsOptional()
  @Matches(MONTH, { message: 'from must be YYYY-MM' })
  from?: string;

  @ApiPropertyOptional({
    example: '2026-10',
    description:
      "The last calendar month, YYYY-MM. Omitted, this month in the school's timezone. Months after this one are " +
      'not listed: nothing has happened in them yet.',
  })
  @IsOptional()
  @Matches(MONTH, { message: 'to must be YYYY-MM' })
  to?: string;
}

export class FinanceLine {
  @ApiProperty({
    enum: FINANCE_LINES,
    description:
      'fees_collected: fee payments that succeeded (cash, cheque, transfer or online), in the month they were paid; ' +
      'a refunded payment is in no month. course_sales: the school’s own share of paid course orders, net of the ' +
      'creator’s share and of GST, in the month paid. other_income: the school keeps no dated record of any other ' +
      'income (a library fine settled at the counter carries no date of collection), so it is never recorded. ' +
      'payroll: the gross of approved and paid payroll runs, in the month the run is for. platform_commission: the ' +
      'platform’s commission and its GST on network course sales. other_expenses: the school keeps no record of ' +
      'any other expense (no vouchers, and nothing posts to the journal), so it is never recorded. ' +
      'donations_campaign and donations_general: donations received, for a campaign or for the general fund, in ' +
      'the month received - restricted funds, never in income or net.',
  })
  key!: FinanceLineKey;

  @ApiProperty({ enum: FINANCE_SECTIONS }) section!: FinanceSection;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 482000000,
    description:
      'Paise, an integer. Null is "not recorded": the category has no source at all, or the campus had recorded ' +
      'nothing of it yet by this month. Never a zero standing in for an absence; a zero is a month with records ' +
      'and nothing in them.',
  })
  paise!: number | null;

  @ApiProperty({
    example: 3,
    description: 'How many campuses recorded this line: 1 or 0 for one campus, up to all of them consolidated.',
  })
  branchesRecorded!: number;
}

export class FinanceTotals {
  @ApiProperty({ type: [FinanceLine] }) lines!: FinanceLine[];

  @ApiProperty({ example: 482000000, description: 'Paise: the income lines that are recorded, added up.' })
  incomePaise!: number;

  @ApiProperty({ example: 241000000, description: 'Paise: the expense lines that are recorded, added up.' })
  expensesPaise!: number;

  @ApiProperty({
    example: 241000000,
    description:
      'Paise: income less expenses, over recorded lines only, so a line that is not recorded is not counted as a ' +
      'zero. Donations are restricted funds and are not in it.',
  })
  netPaise!: number;
}

export class FinanceMonth extends FinanceTotals {
  @ApiProperty({ example: '2026-09' }) month!: string;
}

export class Receivables {
  @ApiProperty({ example: '2026-10-28', description: 'The day the ages are counted at: the period’s last day.' })
  asOf!: string;

  @ApiProperty({ description: 'Paise owed on bills not yet due.' }) notDuePaise!: number;
  @ApiProperty({ description: 'Paise owed 1 to 30 days past due.' }) days1To30Paise!: number;
  @ApiProperty({ description: 'Paise owed 31 to 60 days past due.' }) days31To60Paise!: number;
  @ApiProperty({ description: 'Paise owed 61 to 90 days past due.' }) days61To90Paise!: number;
  @ApiProperty({ description: 'Paise owed more than 90 days past due.' }) over90Paise!: number;
  @ApiProperty({ description: 'Paise owed in all: the five buckets added up.' }) totalPaise!: number;
}

export class BranchFinance {
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'S59' }) code!: string;
  @ApiProperty({ example: 'Sector 59 (flagship)' }) name!: string;
  @ApiProperty({ example: 'active', enum: ['active', 'suspended', 'closed'] }) status!: string;
  @ApiProperty({ type: [FinanceMonth] }) months!: FinanceMonth[];
  @ApiProperty({ type: FinanceTotals, description: 'The period: each line added up over its months.' })
  total!: FinanceTotals;

  @ApiProperty({
    type: Receivables,
    nullable: true,
    description:
      'Issued bills still owed at the period’s end, by days past due: the bill less the payments made by then. ' +
      'Null when the campus had issued no bill by then - not recorded, not nothing owed.',
  })
  receivables!: Receivables | null;
}

export class Elimination {
  @ApiProperty({ example: '2026-09' }) month!: string;
  @ApiProperty({ enum: FINANCE_LINES }) key!: FinanceLineKey;
  @ApiProperty({ description: 'Paise taken out of the consolidated line.' }) paise!: number;
}

export class Eliminations {
  @ApiProperty({
    description:
      'Whether the books record any movement between the campuses. They do not: no table holds one campus ' +
      'paying, lending to or charging another, and every payment, order, payroll run and donation belongs to ' +
      'exactly one campus. So there is nothing to eliminate, and `entries` is empty.',
  })
  recorded!: boolean;

  @ApiProperty({
    description:
      'How the consolidation would treat one: both legs of an inter-campus movement are taken out of the ' +
      'consolidated line, so the group does not count money moving inside itself as income or expense.',
  })
  method!: string;

  @ApiProperty({ type: [Elimination] }) entries!: Elimination[];
}

export class GroupConsolidated {
  @ApiProperty({ type: [FinanceMonth], description: 'Each month: the campuses added up, less eliminations.' })
  months!: FinanceMonth[];

  @ApiProperty({ type: FinanceTotals }) total!: FinanceTotals;

  @ApiProperty({
    type: Receivables,
    nullable: true,
    description: 'The campuses’ receivables added up. Null when no campus had issued a bill.',
  })
  receivables!: Receivables | null;
}

export class GroupFinance {
  @ApiProperty({ example: '2026-08' }) from!: string;
  @ApiProperty({ example: '2026-10' }) to!: string;
  @ApiProperty({ example: '2026-08-01' }) periodStart!: string;

  @ApiProperty({ example: '2026-10-28', description: "The last month's last day, or today if that is sooner." })
  periodEnd!: string;

  @ApiProperty({ type: [String], example: ['2026-08', '2026-09', '2026-10'], description: 'The months listed, in order.' })
  months!: string[];

  @ApiProperty({
    type: [BranchFinance],
    description:
      'The campuses the caller’s group_finance grant reaches, by name. Only this school’s; a campus outside the ' +
      'grant is not listed at all.',
  })
  branches!: BranchFinance[];

  @ApiProperty({ type: GroupConsolidated }) consolidated!: GroupConsolidated;
  @ApiProperty({ type: Eliminations }) eliminations!: Eliminations;
}
