import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsInt, IsString, IsUUID, Max, Min } from 'class-validator';

/* Every class here starts with "InvoiceSeries", because swagger keys schemas by class name. */

export const SERIES_SUPPLIES = ['exempt', 'taxable'] as const;

export class InvoiceSeriesCreate {
  @ApiProperty({ format: 'uuid', description: 'The campus the series numbers invoices for.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({
    enum: SERIES_SUPPLIES,
    description: 'Exempt supplies (tuition) and taxable ones are counted in separate series.',
  })
  @IsIn(SERIES_SUPPLIES)
  supply!: (typeof SERIES_SUPPLIES)[number];

  @ApiProperty({ example: '2026-27', description: 'The financial year, April to March.' })
  @IsString()
  financialYear!: string;

  @ApiProperty({
    example: 'INV',
    description:
      'One to five capital letters, digits or hyphens. Case is forgiven. The whole printed ' +
      'number may not exceed sixteen characters (Rule 46(b)).',
  })
  @IsString()
  prefix!: string;

  @ApiProperty({ example: 5, minimum: 1, maximum: 9, description: 'Digits the counter is padded to.' })
  @IsInt()
  @Min(1)
  @Max(9)
  width!: number;
}

export class InvoiceSeries {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ example: 'MAIN' })
  branchCode!: string;

  @ApiProperty({ enum: SERIES_SUPPLIES })
  supply!: string;

  @ApiProperty({ example: '2026-27' })
  financialYear!: string;

  @ApiProperty({ example: 'INV' })
  prefix!: string;

  @ApiProperty()
  width!: number;

  @ApiProperty({ description: 'The serial the next invoice will take.' })
  nextNumber!: number;

  @ApiProperty({ example: 'INV/2627/00001', description: 'What the next invoice will be numbered.' })
  nextInvoiceNumber!: string;
}

export class InvoiceSeriesList {
  @ApiProperty({ type: [InvoiceSeries], description: 'The series at the campuses this person reaches.' })
  items!: InvoiceSeries[];
}
