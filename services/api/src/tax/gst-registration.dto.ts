import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { GST_STATE_CODES } from './gstin';

/*
 * Every class here starts with "Gst", because @nestjs/swagger keys schemas by
 * class name and two DTOs with one name collapse into one schema.
 */

/** A school's, or one campus's, GST registration as it is recorded. */
export class SetGstRegistration {
  @ApiPropertyOptional({
    nullable: true,
    example: '33AAATG0001A1ZZ',
    description:
      'The GSTIN, as on the registration certificate. Spaces and case are forgiven; the ' +
      'format, the state and the check character are not. Null or omitted records no ' +
      'registration - right for a school that makes only exempt supplies, and a school ' +
      'without one cannot sell anything taxable.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  gstin?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    enum: GST_STATE_CODES,
    example: '33',
    description:
      'The two-digit GST state code. Omitted with a GSTIN, it is the GSTIN’s own first two ' +
      'digits; given with one, it has to agree with them. Without a GSTIN it records where ' +
      'the school or campus is, which is the place of supply when a buyer’s is not known.',
  })
  @IsOptional()
  @IsIn(GST_STATE_CODES)
  stateCode?: string | null;
}

export class GstSchoolRegistration {
  @ApiPropertyOptional({ nullable: true, example: '33AAATG0001A1ZZ' })
  gstin!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '33' })
  stateCode!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Tamil Nadu' })
  stateName!: string | null;
}

export class GstCampusRegistration {
  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ example: 'MAIN' })
  code!: string;

  @ApiProperty({ example: 'Main campus' })
  name!: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'The campus’s own GSTIN, when it is registered separately. Null uses the school’s.',
  })
  gstin!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'The campus’s own state, when it is not the school’s. Null uses the school’s.',
  })
  stateCode!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '33AAATG0001A1ZZ',
    description:
      'The GSTIN its invoices carry: its own, or the school’s when the campus is in the ' +
      'school’s registered state. A registration does not cross a state border.',
  })
  effectiveGstin!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '33' })
  effectiveStateCode!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Tamil Nadu' })
  effectiveStateName!: string | null;

  @ApiProperty({
    description:
      'Whether this campus can issue a taxable invoice. False until it has a GSTIN, and a ' +
      'taxable sale there is refused rather than invoiced without one.',
  })
  canInvoiceTaxable!: boolean;
}

export class GstRegistration {
  @ApiProperty({ type: GstSchoolRegistration })
  school!: GstSchoolRegistration;

  @ApiProperty({
    type: [GstCampusRegistration],
    description: 'The campuses this person reaches, each with the registration that covers it.',
  })
  campuses!: GstCampusRegistration[];
}
