import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { MIN_PUPILS, WITHHELD } from './disclosure';
import type { Withheld } from './disclosure';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const WITHHELD_DESCRIPTION =
  `Why there is no figure, when there is none. too_few_pupils: every day, paper or month it ` +
  `would be built from had fewer than ${MIN_PUPILS} pupils behind it, so it would come close to ` +
  'describing one of them. no_data: nothing was recorded in the period. Null when the figure is shown.';

export class GroupBenchmarkQuery {
  @ApiPropertyOptional({
    example: '2026-08',
    description:
      'The first calendar month of the period, YYYY-MM. Omitted, two months before `to`. Whole ' +
      'months only: a range a caller could slide by a day is a way to isolate one day.',
  })
  @IsOptional()
  @Matches(MONTH, { message: 'from must be YYYY-MM' })
  from?: string;

  @ApiPropertyOptional({
    example: '2026-10',
    description: "The last calendar month of the period, YYYY-MM. Omitted, this month in the school's timezone.",
  })
  @IsOptional()
  @Matches(MONTH, { message: 'to must be YYYY-MM' })
  to?: string;
}

export class BenchmarkFigure {
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 91.4,
    description: 'The figure, as a percentage to one decimal place. Null when withheld.',
  })
  percent!: number | null;

  @ApiProperty({ type: String, enum: WITHHELD, nullable: true, description: WITHHELD_DESCRIPTION })
  withheld!: Withheld | null;
}

export class GroupFigure extends BenchmarkFigure {
  @ApiProperty({
    example: 3,
    description:
      'How many of the campuses below the group figure is computed over: the ones whose own ' +
      'figure is shown. A withheld campus is never inside it, or it could be worked out.',
  })
  branchesCounted!: number;
}

export class BranchBenchmark {
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'S59' }) code!: string;
  @ApiProperty({ example: 'Sector 59 (flagship)' }) name!: string;
  @ApiProperty({ example: 'active', enum: ['active', 'suspended', 'closed'] }) status!: string;

  @ApiProperty({ example: 1842, description: 'Pupils enrolled at the campus today. A campus fact, not a figure size.' })
  pupilsEnrolled!: number;

  @ApiProperty({
    type: BenchmarkFigure,
    description:
      'Share of pupil-days at school, on the days in the period with at least the minimum of ' +
      'pupils on the register. A day mark wins; otherwise all periods absent is absent, some is half a day.',
  })
  attendance!: BenchmarkFigure;

  @ApiProperty({
    type: BenchmarkFigure,
    description:
      'Paid over billed, for issued bills falling due in the period (net of concessions; void and ' +
      'draft bills are not bills). Months with fewer than the minimum of pupils billed are left out.',
  })
  feeCollection!: BenchmarkFigure;

  @ApiProperty({
    type: BenchmarkFigure,
    description:
      'The average percentage on published papers of exams starting in the period. Absent pupils ' +
      'are not in it, and a paper fewer than the minimum of pupils sat is left out.',
  })
  marksAverage!: BenchmarkFigure;
}

export class GroupBenchmarkTotals {
  @ApiProperty({ type: GroupFigure }) attendance!: GroupFigure;
  @ApiProperty({ type: GroupFigure }) feeCollection!: GroupFigure;
  @ApiProperty({ type: GroupFigure }) marksAverage!: GroupFigure;
}

export class GroupBenchmark {
  @ApiProperty({ example: '2026-08' }) from!: string;
  @ApiProperty({ example: '2026-10' }) to!: string;
  @ApiProperty({ example: '2026-08-01', description: 'The first day of the period.' }) periodStart!: string;

  @ApiProperty({
    example: '2026-10-28',
    description: "The last day of the period: the last month's last day, or today if that is sooner.",
  })
  periodEnd!: string;

  @ApiProperty({
    example: MIN_PUPILS,
    description: 'The fewest pupils a day, a paper or a month of bills may have behind it to count.',
  })
  minimumPupils!: number;

  @ApiProperty({
    type: [BranchBenchmark],
    description:
      'The campuses the caller’s group_benchmarking grant reaches whole, by name. Only this school’s; ' +
      'a campus outside the grant is not listed at all.',
  })
  branches!: BranchBenchmark[];

  @ApiProperty({ type: GroupBenchmarkTotals, description: 'The group figure for each metric, over the campuses shown.' })
  group!: GroupBenchmarkTotals;
}
