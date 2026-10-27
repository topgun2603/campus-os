import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

/**
 * App logins made from the records a school already keeps.
 *
 * Phone numbers are accepted the way people write them and stored in one
 * form, E.164. A number that cannot be made into one is a 400 that says so.
 */

const toBool = ({ value }: { value: unknown }): unknown =>
  value === 'true' ? true : value === 'false' ? false : value;

/** Whether the welcome went, and if not, why - in a sentence a screen can show. */
export class WelcomeOutcome {
  @ApiProperty({
    enum: ['sent', 'failed', 'not_sent', 'skipped'],
    description:
      '`sent`: handed to the provider (in development, written to the API log instead). ' +
      '`failed`: the provider refused it. `not_sent`: the school cannot send it yet - no ' +
      'approved DLT sender, or the app_welcome template has no operator id - and `reason` ' +
      'says which. `skipped`: the caller asked for no welcome.',
  })
  status!: 'sent' | 'failed' | 'not_sent' | 'skipped';

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'The sms_message row, when one was written.' })
  messageId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'The template app_welcome has no operator id yet…' })
  reason!: string | null;
}

/** One guardian of one student, and the state of their app login. */
export class GuardianAccess {
  @ApiProperty({ format: 'uuid', description: 'The login. What DELETE and the resend name.' })
  userId!: string;

  @ApiProperty({ example: 'Meera Sharma' })
  fullName!: string;

  @ApiPropertyOptional({ nullable: true, example: '+919876543210' })
  phone!: string | null;

  @ApiProperty({ example: 'Mother' })
  relationship!: string;

  @ApiProperty({ example: true })
  isPrimary!: boolean;

  @ApiProperty({
    enum: ['invited', 'signed_in', 'disabled'],
    description:
      '`invited`: the login exists and has never been used. `signed_in`: they have signed ' +
      'in at least once. `disabled`: the school switched the login off.',
  })
  appStatus!: 'invited' | 'signed_in' | 'disabled';

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  lastSignInAt!: string | null;

  @ApiProperty({
    example: true,
    description:
      'Whether they hold the school’s parent role, narrowed to their own children. A ' +
      'guardian without it is linked and cannot open the parent screens.',
  })
  hasParentRole!: boolean;
}

/** A guardian named on the child's admission who has no login for this child yet. */
export class GuardianSuggestion {
  @ApiProperty({ example: 'Meera Sharma' })
  fullName!: string;

  @ApiPropertyOptional({
    nullable: true,
    example: '+919876543210',
    description: 'Normalised. Null when the number on the application cannot be made into one.',
  })
  phone!: string | null;

  @ApiProperty({ example: 'admission', description: 'Where the name and number were read from.' })
  source!: string;
}

export class GuardianAccessList {
  @ApiProperty({ type: [GuardianAccess] })
  guardians!: GuardianAccess[];

  @ApiPropertyOptional({
    type: GuardianSuggestion,
    nullable: true,
    description:
      'The guardian on this child’s admission, when their number is not already one of ' +
      'the logins above - so the form can be prefilled rather than retyped.',
  })
  suggested!: GuardianSuggestion | null;
}

export class GrantGuardianAccess {
  @ApiProperty({ example: 'Meera Sharma' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({
    example: '98765 43210',
    description: 'As typed. A ten-digit Indian mobile, with or without +91 or a leading 0.',
  })
  @IsString()
  @MaxLength(32)
  phone!: string;

  @ApiProperty({ example: 'Mother', description: 'Free text; family shapes are not an enum.' })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  relationship!: string;

  @ApiPropertyOptional({
    example: true,
    description: 'Who the school calls first. At most one per child; setting it moves it.',
  })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isPrimary?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Send the welcome SMS. Default true.' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  sendWelcome?: boolean;
}

export class GuardianGrantResult {
  @ApiProperty({ type: GuardianAccess })
  guardian!: GuardianAccess;

  @ApiProperty({ description: 'A new login was made for this number.' })
  userCreated!: boolean;

  @ApiProperty({
    description:
      'The login was newly linked to this child. False when it already was, in which case ' +
      'the relationship and primary flag were brought up to date and nothing else changed.',
  })
  linked!: boolean;

  @ApiProperty({ type: WelcomeOutcome })
  welcome!: WelcomeOutcome;
}

export class GuardianRemoval {
  @ApiProperty({ description: 'The link to this child was removed.' })
  removed!: boolean;

  @ApiProperty({
    description:
      'They have no other child at the school, so their parent role was revoked as well.',
  })
  parentAccessRevoked!: boolean;

  @ApiProperty({
    description:
      'Their sign-ins were ended. Only when they hold no other role here: a teacher who ' +
      'was also a parent keeps their staff sessions.',
  })
  sessionsRevoked!: boolean;
}

export class BulkGuardianAccess {
  @ApiPropertyOptional({ format: 'uuid', description: 'One class, every section of it.' })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'One section.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({ example: true, description: 'Welcome every new login. Default true.' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  sendWelcome?: boolean;
}

export class BulkGuardianResult {
  @ApiProperty({ example: 412, description: 'Current pupils looked at, within the caller’s reach.' })
  students!: number;

  @ApiProperty({ example: 380, description: 'A new login was made and linked.' })
  created!: number;

  @ApiProperty({
    example: 12,
    description: 'The number already had a login - usually a sibling’s parent - and it was linked to this child.',
  })
  linked!: number;

  @ApiProperty({ example: 15, description: 'Already linked. Nothing was changed.' })
  existing!: number;

  @ApiProperty({
    example: 5,
    description: 'No usable phone on the record: no admission, or a number that is not a mobile.',
  })
  skippedNoPhone!: number;

  @ApiProperty({
    example: 0,
    description: 'The number belongs to a login the school has disabled. Left alone.',
  })
  skippedDisabled!: number;

  @ApiProperty({
    example: 0,
    description:
      'The number is a pupil’s own login here, and a pupil’s login is never also a parent’s. Left alone.',
  })
  skippedPupilLogin!: number;

  @ApiProperty({ example: 380, description: 'Welcome messages handed to the provider.' })
  welcomed!: number;
}

export class SetStaffLoginPhone {
  @ApiProperty({ example: '98765 43210', description: 'As typed; normalised to E.164.' })
  @IsString()
  @MaxLength(32)
  phone!: string;

  @ApiPropertyOptional({ example: true, description: 'Send the welcome SMS. Default true.' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  sendWelcome?: boolean;
}

export class StaffLogin {
  @ApiProperty({ format: 'uuid' })
  staffId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  userId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '+919876543210' })
  phone!: string | null;

  @ApiProperty({
    enum: ['none', 'invited', 'signed_in', 'disabled'],
    description: '`none`: no login at all. Otherwise as a guardian’s appStatus.',
  })
  appStatus!: 'none' | 'invited' | 'signed_in' | 'disabled';

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  lastSignInAt!: string | null;

  @ApiProperty({ description: 'A new login was made for this person by this call.' })
  userCreated!: boolean;

  @ApiProperty({ type: WelcomeOutcome })
  welcome!: WelcomeOutcome;
}

// ------------------------------------------------------------------ pupils

export class SetPupilLogin {
  @ApiProperty({
    example: '98765 43210',
    description:
      'The pupil’s own mobile, as typed; normalised to E.164. It must not already be ' +
      'somebody else’s login at this school - a parent’s, a teacher’s or another pupil’s.',
  })
  @IsString()
  @MaxLength(32)
  phone!: string;

  @ApiPropertyOptional({ example: true, description: 'Send the welcome SMS. Default true.' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  sendWelcome?: boolean;
}

/** A pupil's own app login, read from their student record. */
export class PupilLogin {
  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  userId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '+919876543210' })
  phone!: string | null;

  @ApiProperty({
    enum: ['none', 'invited', 'signed_in', 'disabled'],
    description: '`none`: the pupil has no login of their own. Otherwise as a guardian’s appStatus.',
  })
  appStatus!: 'none' | 'invited' | 'signed_in' | 'disabled';

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  lastSignInAt!: string | null;

  @ApiProperty({
    description:
      'Whether the login holds the school’s pupil role narrowed to their own record. A ' +
      'pupil without it is linked and cannot open the student app’s screens.',
  })
  hasPupilRole!: boolean;

  @ApiProperty({ description: 'A new login was made for this pupil by this call.' })
  userCreated!: boolean;

  @ApiProperty({ type: WelcomeOutcome })
  welcome!: WelcomeOutcome;
}

export class PupilLoginRemoval {
  @ApiProperty({ description: 'The record no longer names a login.' })
  removed!: boolean;

  @ApiProperty({ example: 1, description: 'Pupil role grants revoked with it.' })
  grantsRevoked!: number;

  @ApiProperty({
    description: 'Their sign-ins were ended. Only when the login holds no other role here.',
  })
  sessionsRevoked!: boolean;
}
