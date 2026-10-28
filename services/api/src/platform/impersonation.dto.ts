import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

/** The handoff's assumption is an hour; the default is half that, and an hour is the hard box. */
export const ACTING_AS_DEFAULT_MINUTES = 30;
export const ACTING_AS_MAX_MINUTES = 60;

/**
 * Acting as one user of a school (S4-PLT-03, ADR-0021): the handoff's
 * `POST /platform/tenants/:id/impersonate`.
 */
export class StartActingAs {
  @ApiPropertyOptional({ format: 'uuid', description: 'The user, by id. Give this or `login`, not both.' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({
    example: 'head@greenwood.example',
    description: 'The user, by the email or phone they sign in with - what a support ticket carries.',
  })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(254)
  login?: string;

  @ApiProperty({
    example: 'Head teacher says the attendance screen is empty for 8B, ticket 431.',
    description: 'Why. Required, a sentence, and the school reads it in its own audit.',
  })
  @IsString()
  @MinLength(8, { message: 'A reason is a sentence, not a word.' })
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({
    example: 30,
    description: 'Minutes. Omitted is thirty; sixty is the most there is, and the database refuses more.',
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(ACTING_AS_MAX_MINUTES)
  minutes?: number;
}

export class ActingAsSession {
  @ApiProperty({ format: 'uuid', description: 'The grant; ending it ends the session.' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  schoolId!: string;

  @ApiProperty({ example: 'Greenwood Public School' })
  schoolName!: string;

  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ example: 'Lakshmi Raghavan' })
  userName!: string;

  @ApiProperty({
    example: false,
    description: 'A parent’s or a pupil’s account: everything can be read as them and nothing written.',
  })
  readOnly!: boolean;

  @ApiProperty({
    description:
      'An access token for that school as that user, naming the operator too. It expires before ' +
      'the session; asking again for the same user while it is live mints another on the same grant.',
  })
  accessToken!: string;

  @ApiProperty({ example: 900, description: 'Seconds until the token expires.' })
  expiresIn!: number;

  @ApiProperty({ description: 'When the session itself stops working, whatever anybody does.' })
  expiresAt!: string;

  @ApiProperty()
  reason!: string;
}

export class EndActingAs {
  @ApiPropertyOptional({ example: 'Found it: the section had no timetable.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ActingAsEnded {
  @ApiProperty({ example: 1, description: 'How many live sessions this ended: one, or none.' })
  ended!: number;
}

/** The school's own say (owner question, default allowed and always logged). */
export class ImpersonationPolicy {
  @ApiProperty({
    example: true,
    description:
      'Whether a platform operator may act as one of this school’s users. Every session is in ' +
      'this school’s audit either way. It does not affect the whole-school support session.',
  })
  allowed!: boolean;
}

export class SetImpersonationPolicy {
  @ApiProperty({ example: false })
  @IsBoolean()
  allowed!: boolean;
}
