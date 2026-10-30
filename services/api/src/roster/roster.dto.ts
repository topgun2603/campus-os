import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { STATUSES } from '../students/students.dto';

/**
 * The roster import (S4-API-38, ADR-0026).
 *
 * A school running another vendor's ERP fills our roster from that system's
 * export, and re-imports it every term or every week. Two things follow, and
 * they are the difference from the plain student import:
 *
 *  - Every row may carry the other system's own id for the person
 *    (`externalId`). A re-import matches on it and updates the person rather
 *    than adding them again, and says what it added, changed and left alone.
 *  - Nobody is deleted because a row is missing. A file is often one class,
 *    or this week's joiners, and reading absence as departure would empty a
 *    school. Leavers are marked by the `status` column.
 */

/** What a staff status may be, mirroring staff_status_known (0014). */
export const STAFF_STATUSES = ['active', 'on_leave', 'suspended', 'left'] as const;

const EXTERNAL_ID = {
  example: 'SIS-10442',
  description:
    "The other system's own id for this person. A re-import matches on it and updates instead " +
    'of adding. Without one a row is matched on the school’s own number - the admission or ' +
    'employee number - or, for a guardian, their phone.',
};

const LINE = {
  example: 2,
  description:
    'The line this came from in the file, including its header, so a refusal names a row ' +
    'somebody can go and look at.',
};

export class RosterStudentRow {
  @ApiProperty(LINE)
  @IsInt()
  @Min(1)
  line!: number;

  @ApiPropertyOptional(EXTERNAL_ID)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  externalId?: string;

  @ApiProperty({ example: 'ADM-0042' })
  @IsString()
  @MaxLength(40)
  admissionNo!: string;

  @ApiProperty({ example: 'Asha Menon' })
  @IsString()
  @MaxLength(120)
  fullName!: string;

  @ApiPropertyOptional({ example: '2014-06-12', format: 'date' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  dateOfBirth?: string;

  @ApiPropertyOptional({ example: 'female' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  gender?: string;

  @ApiPropertyOptional({ example: 'Anna Nagar Campus', description: 'By name or code.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  campus?: string;

  @ApiPropertyOptional({ example: 'Grade 8', description: 'By name, as the school writes it.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  className?: string;

  @ApiPropertyOptional({ example: 'B' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  section?: string;

  @ApiPropertyOptional({
    enum: STATUSES,
    description:
      'How a leaver is marked: withdrawn or alumni. Omitted leaves a known student as they ' +
      'are, and enrols a new one.',
  })
  @IsOptional()
  @IsIn(STATUSES)
  status?: (typeof STATUSES)[number];
}

export class RosterGuardianRow {
  @ApiProperty(LINE)
  @IsInt()
  @Min(1)
  line!: number;

  @ApiPropertyOptional(EXTERNAL_ID)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  externalId?: string;

  @ApiProperty({ example: 'Lakshmi Menon' })
  @IsString()
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({
    example: '98400 12345',
    description: 'Their mobile, which is their login. Ten digits, with or without +91.',
  })
  @IsString()
  @MaxLength(20)
  phone!: string;

  @ApiPropertyOptional({ example: 'Mother', default: 'Guardian' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  relationship?: string;

  @ApiProperty({
    type: [String],
    example: ['SIS-10442', 'ADM-0043'],
    description:
      'The children they are a guardian of, each by its external id or admission number. A ' +
      'child may be on this file or already on the roster. A child missing from the list is ' +
      'not unlinked: the school removes a guardian from the student screen.',
  })
  @IsArray()
  @ArrayMinSize(1, { message: 'A guardian row names at least one student.' })
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  students!: string[];
}

export class ImportRoster {
  @ApiPropertyOptional({ type: [RosterStudentRow], default: [] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000, { message: 'Import at most 2000 students at a time.' })
  @ValidateNested({ each: true })
  @Type(() => RosterStudentRow)
  students?: RosterStudentRow[];

  @ApiPropertyOptional({ type: [RosterGuardianRow], default: [] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4000, { message: 'Import at most 4000 guardians at a time.' })
  @ValidateNested({ each: true })
  @Type(() => RosterGuardianRow)
  guardians?: RosterGuardianRow[];

  @ApiPropertyOptional({
    default: false,
    description: 'Validate and roll back rather than commit. The preview is the real run, unwound.',
  })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class RosterStaffRow {
  @ApiProperty(LINE)
  @IsInt()
  @Min(1)
  line!: number;

  @ApiPropertyOptional(EXTERNAL_ID)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  externalId?: string;

  @ApiProperty({ example: 'EMP-017' })
  @IsString()
  @MaxLength(40)
  employeeNo!: string;

  @ApiProperty({ example: 'Murugan S' })
  @IsString()
  @MaxLength(120)
  fullName!: string;

  @ApiPropertyOptional({
    example: '98400 54321',
    description:
      'Their mobile, which becomes their login to the teacher app. Omitted leaves any login ' +
      'they have alone.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @ApiPropertyOptional({
    example: 'Driver',
    description:
      'What they do, as the school writes it: stored as their designation. It grants no app ' +
      'role - who may do what is decided on the roles screen, never by a spreadsheet.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  role?: string;

  @ApiPropertyOptional({ example: 'transport', description: 'How the school groups its register.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  category?: string;

  @ApiPropertyOptional({ example: 'Anna Nagar Campus', description: 'By name or code.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  campus?: string;

  @ApiPropertyOptional({
    example: '2024-06-01',
    format: 'date',
    description: 'Required for somebody new to the register; payroll counts from it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  joinedOn?: string;

  @ApiPropertyOptional({
    enum: STAFF_STATUSES,
    description: 'How a leaver is marked: left, with leftOn. Omitted leaves a known person as they are.',
  })
  @IsOptional()
  @IsIn(STAFF_STATUSES)
  status?: (typeof STAFF_STATUSES)[number];

  @ApiPropertyOptional({ example: '2026-10-31', format: 'date', description: 'With a status of left.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  leftOn?: string;
}

export class ImportRosterStaff {
  @ApiProperty({ type: [RosterStaffRow] })
  @IsArray()
  @ArrayMaxSize(2000, { message: 'Import at most 2000 staff at a time.' })
  @ValidateNested({ each: true })
  @Type(() => RosterStaffRow)
  rows!: RosterStaffRow[];

  @ApiPropertyOptional({ default: false, description: 'Validate and roll back rather than commit.' })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class RosterCounts {
  @ApiProperty({ example: 12, description: 'People new to the roster.' })
  added!: number;

  @ApiProperty({ example: 3, description: 'People already here, whom the file changed.' })
  changed!: number;

  @ApiProperty({ example: 397, description: 'People already here, exactly as the file has them.' })
  unchanged!: number;
}

export class RosterImportProblem {
  @ApiProperty({ enum: ['students', 'guardians', 'staff'] })
  sheet!: 'students' | 'guardians' | 'staff';

  @ApiProperty({ example: 14 })
  line!: number;

  @ApiProperty({
    example: 'SIS-10442',
    description: 'Who the row is about: its external id, else its own number, name or phone.',
  })
  key!: string;

  @ApiProperty({ example: 'There is no class called "Grade 13" this year.' })
  message!: string;
}

export class RosterImportResult {
  @ApiProperty({
    description:
      'Whether anything was written. False for a dry run, and for a file with any problem in ' +
      'it: the whole file is one transaction.',
  })
  committed!: boolean;

  @ApiProperty({ type: RosterCounts })
  students!: RosterCounts;

  @ApiProperty({ type: RosterCounts })
  guardians!: RosterCounts;

  @ApiProperty({ type: [RosterImportProblem] })
  problems!: RosterImportProblem[];
}

export class RosterStaffImportResult {
  @ApiProperty({ description: 'Whether anything was written.' })
  committed!: boolean;

  @ApiProperty({ type: RosterCounts })
  staff!: RosterCounts;

  @ApiProperty({ type: [RosterImportProblem] })
  problems!: RosterImportProblem[];
}
