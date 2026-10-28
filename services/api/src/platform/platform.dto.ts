import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsString, Max, MaxLength, Min, MinLength, IsOptional } from 'class-validator';

/**
 * The ops console: a door into a school, not a second copy of it.
 *
 * Support does not get its own CRUD. It gets a list of schools and a
 * way to open one - time-boxed, logged, and visible in that school's
 * own audit trail - and then uses the school's own console, with the
 * school's own rules.
 */

export class School {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'greenwood-public' })
  slug!: string;

  @ApiProperty({ example: 'Greenwood Public School' })
  name!: string;

  @ApiProperty({ description: 'When the school was created on this deployment.' })
  createdAt!: string;

  @ApiProperty({
    example: false,
    description: 'Whether this operator already has a session open in it.',
  })
  open!: boolean;
}

export class OpenSchool {
  @ApiProperty({
    example: 'Fee structure showing the wrong total, ticket 412.',
    description:
      'Why this school is being opened. Required, and not from a list: a support ' +
      'session with no stated reason is the one nobody can justify afterwards, and a ' +
      'dropdown would produce "Other" on every row. The school reads this.',
  })
  @IsString()
  @MinLength(8, { message: 'A reason is a sentence, not a word.' })
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({
    description:
      'Minutes. Omitted is sixty, which is the handoff’s own figure, and ninety is the ' +
      'most this will issue - a support session that needs longer needs a second one, ' +
      'with a second reason.',
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(90)
  minutes?: number;
}

export class SupportSession {
  @ApiProperty({ format: 'uuid', description: 'The grant. Ending it is what closes the session.' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  schoolId!: string;

  @ApiProperty({ example: 'Greenwood Public School' })
  schoolName!: string;

  @ApiProperty({
    description:
      'An access token for that school, carrying the operator’s name. It expires long ' +
      'before the session does; asking to open the school again while the session is ' +
      'live mints another rather than starting a second session.',
  })
  accessToken!: string;

  @ApiProperty({ example: 900, description: 'Seconds until the token expires.' })
  expiresIn!: number;

  @ApiProperty({ description: 'When the session itself stops working.' })
  expiresAt!: string;

  @ApiProperty({ example: 'Fee structure showing the wrong total, ticket 412.' })
  reason!: string;
}

export class CloseSession {
  @ApiPropertyOptional({ example: 'Fixed; invoice regenerated.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class SessionRecord {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Gowtham (platform support)' })
  operator!: string;

  @ApiProperty({ example: 'Fee structure showing the wrong total, ticket 412.' })
  reason!: string;

  @ApiProperty()
  startedAt!: string;

  @ApiProperty()
  expiresAt!: string;

  @ApiPropertyOptional({ nullable: true })
  endedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  endedReason!: string | null;

  @ApiProperty({ example: false, description: 'Whether somebody is inside the school now.' })
  live!: boolean;

  @ApiProperty({
    nullable: true,
    type: String,
    example: 'Lakshmi Raghavan',
    description:
      'The user the operator acted as (S4-PLT-03), or null for a whole-school support session. ' +
      'Every event in the audit trail during it names both.',
  })
  actingAs!: string | null;

  @ApiProperty({ example: false, description: 'Acting as a parent or a pupil: read-only.' })
  readOnly!: boolean;
}
