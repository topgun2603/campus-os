import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class DashQuery {
  @ApiPropertyOptional({
    description: 'One campus. Omitted means every campus this person acts in.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    default: 14,
    maximum: 90,
    description: 'School days in the attendance series. The design system asks for 14.',
  })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

export class Kpi {
  @ApiProperty({ example: 'attendance_today' })
  key!: string;

  @ApiProperty({ example: 'Attendance today' })
  label!: string;

  @ApiProperty({ example: '94.2%' })
  value!: string;

  @ApiProperty({
    example: '1,735 of 1,842 present',
    description:
      'The denominator or the comparison. Never absent: a number alone is not a metric, ' +
      'and the console makes this a required property for the same reason.',
  })
  note!: string;

  @ApiPropertyOptional({
    example: '+1.8%',
    description:
      'The change against the span before, short enough for a pill. Attendance compares ' +
      'with the previous day that has marks; fees compare the month so far with the same ' +
      'days of the month before and name that month ("+12.4% vs Aug"). Null when there is ' +
      'nothing honest to compare with.',
  })
  delta?: string | null;

  @ApiPropertyOptional({
    enum: ['good', 'bad', 'neutral'],
    description:
      'Whether the delta is good news. Said rather than inferred from the sign, because ' +
      'two fewer at-risk students is good news wearing a minus.',
  })
  deltaTone?: 'good' | 'bad' | 'neutral' | null;

  @ApiPropertyOptional({
    type: () => [KpiPart],
    description:
      'The figures the value is one of, when one number is not the whole answer: teachers ' +
      'today are available or on leave, and a principal needs both. The part marked ' +
      'highlight is the one the value repeats. Absent on a KPI that is a single number.',
  })
  parts?: KpiPart[];
}

export class KpiPart {
  @ApiProperty({ example: 'available' })
  key!: string;

  @ApiProperty({ example: 'Available' })
  label!: string;

  @ApiProperty({ example: '38' })
  value!: string;

  @ApiProperty({
    example: true,
    description: 'The figure this KPI is about, drawn to be seen first.',
  })
  highlight!: boolean;
}

export class AttendancePoint {
  @ApiProperty({ example: '2026-09-07' })
  date!: string;

  @ApiProperty({ example: 1735 })
  present!: number;

  @ApiProperty({ example: 1842, description: 'Marks recorded that day, not the school roll.' })
  marked!: number;

  @ApiProperty({ example: 94.2, description: 'Percent, one decimal.' })
  rate!: number;
}

export class UnavailablePanel {
  @ApiProperty({ example: 'fees_collected' })
  key!: string;

  @ApiProperty({ example: 'Fees collected' })
  label!: string;

  @ApiProperty({
    example: 'no_data_yet',
    enum: ['no_data_yet', 'no_permission', 'module_off', 'not_marked_today'],
    description:
      'Why this panel is missing. A dashboard that draws a zero where a number belongs is ' +
      'a dashboard that lies; one that says which of these it is can be acted on. ' +
      "not_marked_today is attendance with no register taken today in the school's " +
      'timezone: the chart may hold earlier days, but none of them is today.',
  })
  reason!: 'no_data_yet' | 'no_permission' | 'module_off' | 'not_marked_today';

  @ApiPropertyOptional({
    example: 'S2-API-02',
    description: 'The item that will build it, when the reason is that nothing has yet.',
  })
  item?: string | null;
}

export class DashSummary {
  @ApiProperty({
    example: '2026-09-07',
    description: "Today in the school's timezone (Asia/Kolkata). Every number is as at this day.",
  })
  asOf!: string;

  @ApiProperty({
    type: [Kpi],
    description: 'Only the ones this person may see and that have data behind them.',
  })
  kpis!: Kpi[];

  @ApiProperty({
    type: [AttendancePoint],
    description: 'Oldest first, one point per day that has any marks. Empty is a valid answer.',
  })
  attendance!: AttendancePoint[];

  @ApiProperty({
    type: [UnavailablePanel],
    description:
      'What the dashboard is not showing, and why: a module this person may not read, a ' +
      'register not yet taken today, or a panel nothing in this build computes yet ' +
      '(at-risk students). Saying so is better than drawing a zero.',
  })
  unavailable!: UnavailablePanel[];
}
