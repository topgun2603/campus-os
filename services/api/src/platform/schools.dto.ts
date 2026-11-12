import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export const BOARDS = ['cbse', 'icse', 'state', 'ib', 'igcse', 'other'] as const;
export type Board = (typeof BOARDS)[number];

/** What the platform types to open a school (S4-PLT-10). */
export class CreateSchool {
  @ApiProperty({ example: 'Sunrise International School' })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'sunrise-intl', description: 'Its address: lower case letters, digits and hyphens.' })
  @Matches(/^[a-z0-9][a-z0-9-]{2,39}$/, { message: 'slug is 3 to 40 lower case letters, digits and hyphens.' })
  slug!: string;

  @ApiPropertyOptional({ enum: BOARDS })
  @IsOptional()
  @IsIn(BOARDS)
  board?: Board;

  @ApiPropertyOptional({ example: 'Chennai' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @ApiPropertyOptional({ example: '33', description: 'The GST state code, two digits.' })
  @IsOptional()
  @Matches(/^\d{2}$/)
  stateCode?: string;

  @ApiPropertyOptional({ example: 'Main Campus' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  campusName?: string;

  @ApiProperty({ example: 'Anita Krishnan', description: 'The school’s first administrator, its principal.' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  adminName!: string;

  @ApiProperty({ example: '+919876543210' })
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'adminPhone is in international form, +91 and the number.' })
  adminPhone!: string;

  @ApiPropertyOptional({ example: 'principal@sunrise.example' })
  @IsOptional()
  @IsEmail()
  @MaxLength(200)
  adminEmail?: string;

  @ApiProperty({
    format: 'uuid',
    description:
      'The package the school opens on, from now (ADR-0033: every school is on one). Its products decide what the ' +
      'school opens, and its price is what the school is billed.',
  })
  @IsUUID()
  planId!: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 90, default: 30, description: 'Days of trial; 0 for none.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  trialDays?: number;

  @ApiPropertyOptional({
    description:
      "Set up the board template's classes, subjects and grading scale, and the state's holidays, for this academic year (S4-PLT-38). On unless false.",
  })
  @IsOptional()
  @IsBoolean()
  applyTemplate?: boolean;
}

export class CreatedSchool {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ description: 'What the administrator signs in with: their email, or their phone for a code.' })
  adminLogin!: string;
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Shown once, never stored in the clear. Null when no email was given: the admin signs in with a phone code.',
  })
  temporaryPassword!: string | null;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) trialEndsAt!: string | null;
}

export const SCHOOL_STATUSES = ['active', 'suspended'] as const;

export class SetSchoolStatus {
  @ApiProperty({ enum: SCHOOL_STATUSES })
  @IsIn(SCHOOL_STATUSES)
  status!: (typeof SCHOOL_STATUSES)[number];

  @ApiProperty({ description: 'Why: the school reads it in its trail.' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class SchoolCounts {
  @ApiProperty() students!: number;
  @ApiProperty() staff!: number;
  @ApiProperty() users!: number;
  @ApiProperty() campuses!: number;
  @ApiProperty() classes!: number;
}

export class SchoolAdmin {
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String }) email!: string | null;
  @ApiProperty({ nullable: true, type: String }) phone!: string | null;
}

/** One school for the platform's school page (S4-PLT-11). */
export class SchoolProfile {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['active', 'suspended', 'closed'] }) status!: 'active' | 'suspended' | 'closed';
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ nullable: true, enum: BOARDS }) board!: Board | null;
  @ApiProperty({ nullable: true, type: String }) city!: string | null;
  @ApiProperty({ nullable: true, type: String }) stateCode!: string | null;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) trialEndsAt!: string | null;
  @ApiProperty() isSandbox!: boolean;
  @ApiProperty({ type: SchoolCounts }) counts!: SchoolCounts;
  @ApiProperty({ type: [SchoolAdmin], description: 'Who holds the principal role.' }) admins!: SchoolAdmin[];
  @ApiProperty({ nullable: true, type: String, format: 'date-time', description: 'The latest audited change in the school.' })
  lastActivityAt!: string | null;
}

/** One school's state, for the platform home (S4-PLT-13). */
export class SchoolState {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['active', 'suspended', 'closed'] }) status!: 'active' | 'suspended' | 'closed';
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) trialEndsAt!: string | null;
}

/** One thing the platform did, from its own trail or a school's (S4-PLT-14). */
export class PlatformAuditEntry {
  @ApiProperty() id!: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
  @ApiProperty({ example: 'school.suspended' }) action!: string;
  @ApiProperty() summary!: string;
  @ApiProperty({ nullable: true, type: String }) reason!: string | null;
  @ApiProperty({ description: 'Who did it, as they were called then.' }) actor!: string;
  @ApiProperty({ enum: ['platform', 'school'], description: 'Whose trail it is recorded in.' }) trail!: 'platform' | 'school';
  @ApiProperty({ nullable: true, type: String, format: 'uuid' }) schoolId!: string | null;
  @ApiProperty({ nullable: true, type: String }) schoolName!: string | null;
}
