import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsISO8601,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/**
 * People and access (S4-API-63): everybody at a school with a login that is
 * not app access - staff, office, leadership - and the roles they hold.
 *
 * Parents and pupils are given their logins from the student record (app
 * access); this is where everybody else is given theirs.
 */

export class PeopleQuery {
  @ApiPropertyOptional({ example: 'meera', description: 'Matches name, phone or email, ignoring case.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({
    example: '2026-04-01',
    description:
      'A person is dated by their most recent grant - when the latest role was given to them, ended or not - ' +
      'or, if they were never given one, by when their login was made. Only people dated on or after this ' +
      '(an ISO date or date-time).',
  })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({
    example: '2026-05-01',
    description: 'Only people dated before this (exclusive; an ISO date or date-time). See `from` for what dates a person.',
  })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ enum: ['active', 'disabled'], description: 'Only logins that can, or cannot, sign in.' })
  @IsOptional()
  @IsIn(['active', 'disabled'])
  status?: 'active' | 'disabled';

  @ApiPropertyOptional({ description: 'From a previous response. Paging is by cursor, not page number.' })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  cursor?: string;

  @ApiPropertyOptional({ example: 50, default: 50, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === '' ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

/** The filters of the download: the list's, without the paging. */
export class PeopleExportQuery extends PickType(PeopleQuery, ['q', 'from', 'to', 'status'] as const) {}

/** One role a person holds, and how far it reaches. */
export class Grant {
  @ApiProperty({ format: 'uuid', description: 'The grant. What DELETE names.' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  roleId!: string;

  @ApiProperty({ example: 'class_teacher' })
  roleKey!: string;

  @ApiProperty({ example: 'Class teacher' })
  roleName!: string;

  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'Null: the whole school.' })
  campusId!: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'Main Campus' })
  campusName!: string | null;

  @ApiProperty({ type: [String], description: 'Narrowed to these classes. Empty: not narrowed by class.' })
  classIds!: string[];

  @ApiProperty({ type: [String], description: 'Narrowed to these subjects. Empty: not narrowed by subject.' })
  subjectIds!: string[];

  @ApiProperty({ description: 'Narrowed to the sections they teach or are class teacher of.' })
  ownSections!: boolean;

  @ApiProperty({ nullable: true, type: String, description: 'When it ends. Null: until somebody ends it.' })
  validUntil!: string | null;

  @ApiProperty({ description: 'When it came into force.' })
  grantedAt!: string;
}

export class Person {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ example: 'Meera Sharma' })
  name!: string;

  @ApiProperty({ nullable: true, type: String, example: '+919876543210' })
  phone!: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'meera@school.example' })
  email!: string | null;

  @ApiProperty({ enum: ['active', 'disabled'], description: 'An invited login that has not signed in yet is active.' })
  status!: 'active' | 'disabled';

  @ApiProperty({ nullable: true, type: String, description: 'Their most recent sign-in.' })
  lastSignInAt!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'The staff record this login is, if any.' })
  staffId!: string | null;

  @ApiProperty({ type: [Grant], description: 'Grants in force: not ended, or ending in the future.' })
  grants!: Grant[];
}

/**
 * A login just added (S4-API-66): the person, and - when they sign in by
 * email - the temporary password they will use the first time. Shown once:
 * only its hash is kept, and nothing else ever returns it.
 */
export class AddedPerson extends Person {
  @ApiProperty({
    nullable: true,
    type: String,
    example: 'ab3K-9pQr-Tx7m',
    description:
      'Shown once, never again. Null for a login by phone alone, which signs in with a one-time code.',
  })
  temporaryPassword!: string | null;
}

/** A password reset by somebody else (S4-API-66). */
export class PasswordReset {
  @ApiProperty({ example: 'ab3K-9pQr-Tx7m', description: 'Shown once, never again. Every session they had has ended.' })
  temporaryPassword!: string;

  @ApiProperty({ example: 'meera@school.example', description: 'The email it signs in with.' })
  login!: string;
}

export class PeoplePage {
  @ApiProperty({ type: [Person] })
  items!: Person[];

  @ApiProperty({ nullable: true, type: String, description: 'Pass as `cursor` for the next page. Null at the end.' })
  nextCursor!: string | null;
}

export class GrantableRole {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'accounts' })
  key!: string;

  @ApiProperty({ example: 'Accounts' })
  name!: string;

  @ApiProperty({ nullable: true, type: String })
  description!: string | null;

  @ApiProperty({ description: 'Whether the caller may give it: every level it carries is at most their own.' })
  grantable!: boolean;

  @ApiProperty({
    nullable: true,
    type: String,
    example: 'It gives write on fee_payments; you hold read.',
    description: 'Why not, in a sentence a screen can show. Null when grantable.',
  })
  why!: string | null;
}

export class GrantableRoleList {
  @ApiProperty({ type: [GrantableRole] })
  items!: GrantableRole[];
}

/** How far a grant reaches. Nothing at all: the whole school. */
export class Reach {
  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String, description: 'A campus, or null for the whole school.' })
  @IsOptional()
  @IsUUID()
  campusId?: string | null;

  @ApiPropertyOptional({ type: [String], description: 'Only these classes (stored as scope.class_ids).' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  classIds?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Only these subjects (stored as scope.subject_ids).' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  subjectIds?: string[];

  @ApiPropertyOptional({ description: 'Only the sections they teach (stored as scope.own_sections).' })
  @IsOptional()
  @IsBoolean()
  ownSections?: boolean;
}

export class AddPerson {
  @ApiProperty({ example: 'Meera Sharma', minLength: 2, maxLength: 120 })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: '+919876543210', description: 'E.164; an Indian number as typed is normalised.' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @ApiPropertyOptional({ example: 'meera@school.example' })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'The staff record this login is. It must have no login yet.' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A role to grant at once, in the same transaction.' })
  @IsOptional()
  @IsUUID()
  roleId?: string;

  @ApiPropertyOptional({ type: Reach })
  @IsOptional()
  @ValidateNested()
  @Type(() => Reach)
  reach?: Reach;
}

export class GrantRole {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  roleId!: string;

  @ApiPropertyOptional({ type: Reach })
  @IsOptional()
  @ValidateNested()
  @Type(() => Reach)
  reach?: Reach;

  @ApiPropertyOptional({
    example: '2027-03-31',
    description:
      'When it ends, in the future. A date alone means through the end of that day, India time.',
  })
  @IsOptional()
  @IsISO8601()
  validUntil?: string;
}

/**
 * A person's name and sign-in identifiers (S4-API-65). Only the fields sent
 * change; `null` clears a phone or an email. One of the two must remain.
 */
export class UpdatePerson {
  @ApiPropertyOptional({ example: 'Meera Sharma', minLength: 2, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({
    example: '+919876543210',
    nullable: true,
    type: String,
    description: 'E.164; an Indian number as typed is normalised. Null clears it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @ApiPropertyOptional({
    example: 'meera@school.example',
    nullable: true,
    type: String,
    description: 'Stored lowercased. Null clears it.',
  })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;
}
