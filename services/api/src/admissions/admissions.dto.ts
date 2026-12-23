import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/**
 * The admissions pipeline, and the one door into it that is open to anybody.
 *
 * Two audiences in one file. Everything except EnquiryIntake is for a member
 * of staff holding a token; EnquiryIntake is what a parent posts from a
 * school's public website, with no account and no session, and every field
 * on it is hostile input until proven otherwise.
 */

export class PipelineQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    example: 'offered',
    description: 'One stage. Omitted means every stage, which is what the pipeline draws.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  stage?: string;

  @ApiPropertyOptional({ description: 'Name, reference or guardian phone.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 25 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  pageSize?: number;
}

export class Applicant {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'ADM-2026-0042' })
  reference!: string;

  @ApiProperty({ example: 'Aarav Sharma' })
  fullName!: string;

  @ApiPropertyOptional({ nullable: true, example: '2019-04-12' })
  dateOfBirth!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Grade 1' })
  seekingClass!: string | null;

  @ApiProperty({ example: 'Meera Sharma' })
  guardianName!: string;

  @ApiProperty({ example: '+919876500000' })
  guardianPhone!: string;

  @ApiProperty({ example: 'applied' })
  stage!: string;

  @ApiPropertyOptional({ nullable: true, example: 'website' })
  source!: string | null;

  @ApiProperty({ example: '2026-04-02T08:15:00.000Z' })
  createdAt!: string;
}

export class PipelinePage {
  @ApiProperty({ type: [Applicant] })
  items!: Applicant[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 25 })
  pageSize!: number;

  @ApiProperty({ example: 87 })
  total!: number;
}

export class StageCount {
  @ApiProperty({ example: 'offered' })
  stage!: string;

  @ApiProperty({ example: 'Offered' })
  label!: string;

  @ApiProperty({ example: 12 })
  count!: number;

  @ApiProperty({
    example: 50,
    description: 'Where the stage sits in a pipeline drawn left to right.',
  })
  ordinal!: number;
}

export class Pipeline {
  @ApiProperty({ type: [StageCount] })
  stages!: StageCount[];

  @ApiProperty({
    example: 87,
    description: 'Every application in scope, across every stage.',
  })
  total!: number;
}

export class StageMove {
  @ApiProperty({ example: 'offered', description: 'The stage to move to.' })
  @IsString()
  @MaxLength(32)
  stage!: string;

  @ApiPropertyOptional({
    description:
      'Why. Required by the database for the moves a family asks about - a rejection ' +
      'and a waitlisting - and refused with a 422 rather than a 500 when it is missing.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class TimelineEntry {
  @ApiPropertyOptional({ nullable: true, example: 'applied' })
  fromStage!: string | null;

  @ApiProperty({ example: 'assessment' })
  toStage!: string;

  @ApiPropertyOptional({ nullable: true, example: 'Lakshmi Raghavan' })
  actor!: string | null;

  @ApiPropertyOptional({ nullable: true })
  reason!: string | null;

  @ApiProperty({ example: '2026-04-09T05:30:00.000Z' })
  occurredAt!: string;
}

export class AllowedMove {
  @ApiProperty({ example: 'rejected' })
  stage!: string;

  @ApiProperty({ example: 'Rejected', description: 'The stage’s own word, from admission_stage.' })
  label!: string;

  @ApiProperty({
    example: true,
    description:
      'Whether the move needs somebody to say why. Refusing a child and waitlisting a ' +
      'family are decisions a parent may ask about later, and the trigger refuses those ' +
      'without a reason. It travels here so a screen can require one before the press ' +
      'rather than learn it from a 422 afterwards - and so that the pair of stages is ' +
      'not copied into a console, where it would go stale the day a school edits the ' +
      'transition graph.',
  })
  needsReason!: boolean;

  @ApiProperty({ example: 70, description: 'Where the destination sits in the pipeline.' })
  ordinal!: number;
}

/**
 * Enrolling an accepted application.
 *
 * Its own body rather than a field on the stage move, because it needs the one
 * thing no other move does: the number the school will write on everything.
 * Schools number their own way, so a number is never invented in a format of
 * ours: omitted, it is the next in the school's own pattern (S4-API-141).
 */
export class EnrolApplicant {
  @ApiPropertyOptional({
    example: 'ADM-2026-0042',
    description:
      'The school’s own number for this child. Unique across the school. Omitted, the ' +
      'next number in the school’s own pattern is assigned inside the enrolment, so two ' +
      'registrars enrolling at once are never handed the same one - GET ' +
      '/v1/admissions/next-admission-number shows what it would be.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  admissionNo?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Where they will sit. Omitted for a child who is enrolled before anyone has decided, ' +
      'which is an ordinary state and not a mistake - and which only somebody who reaches ' +
      'the whole campus may do, because a child in no section is in nobody’s section.',
  })
  @IsOptional()
  @IsUUID()
  sectionId?: string;
}

export class NextAdmissionNumber {
  @ApiProperty({
    example: 'ADM-2026-0043',
    description:
      'The number the next enrolment would take if none is given: one past the school’s ' +
      'highest with the prefix of its latest, at the same width. A suggestion, not a ' +
      'reservation - an enrolment that omits the number takes whatever is next by then.',
  })
  admissionNo!: string;
}

export class ApplicantDetail extends Applicant {
  @ApiProperty({
    format: 'uuid',
    description:
      'The campus this application belongs to: where it is enrolled, and so which sections an ' +
      'enrolment form may offer.',
  })
  branchId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'The student this application became, once it is enrolled. Null at every earlier ' +
      'stage — the CHECK in 0013 keeps those two facts from disagreeing.',
  })
  studentId!: string | null;

  /*
   * The number and the name, not only the id.
   *
   * A uuid is not something a person can read out, check against a register,
   * or search the roster for. The admission number is the one the school
   * writes on everything and the one a parent quotes on the phone - and it was
   * typed into the enrolment form on this very screen, then never shown again.
   * Joined rather than copied onto the application, so renaming a child in the
   * roster does not leave a stale name behind in admissions.
   */
  @ApiPropertyOptional({
    example: 'ADM-2026-0042',
    description: 'The number the child was admitted under. Null until this application is enrolled.',
  })
  admissionNo!: string | null;

  @ApiPropertyOptional({
    example: 'Aarav Khanna',
    description:
      'The child\u2019s name as the roster holds it now, which is not always the name on the ' +
      'application \u2014 a school corrects a spelling after admitting somebody.',
  })
  studentName!: string | null;

  @ApiProperty({
    type: [TimelineEntry],
    description:
      'Every move this application made. Written by the database rather than by a ' +
      'handler, so it has no gaps in it.',
  })
  timeline!: TimelineEntry[];

  @ApiProperty({
    type: [AllowedMove],
    description:
      'Where it may go from here, read from the transition table and in pipeline order. ' +
      'The screen greys everything else rather than offering a move the database will ' +
      'refuse.',
  })
  allowedNext!: AllowedMove[];
}

/**
 * An application typed at the counter.
 *
 * Deliberately close to EnquiryIntake below, and deliberately not the same
 * class. That one is filled in by a parent on the open internet and carries a
 * tenant slug because nobody is signed in; this one is filled in by the office
 * and takes its school from the session. Sharing a class would mean one of the
 * two carrying a field that makes no sense for it.
 */
export class CreateApplication {
  @ApiProperty({ format: 'uuid', description: 'The campus this child is applying to.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'Aarav Sharma' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  fullName!: string;

  @ApiPropertyOptional({ example: '2015-04-18', format: 'date' })
  @IsOptional()
  @IsISO8601()
  dateOfBirth?: string;

  @ApiPropertyOptional({
    example: 'male',
    description: 'From the school’s own gender list in Settings, not a fixed set.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  gender?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'The class being applied for.' })
  @IsOptional()
  @IsUUID()
  seekingClassId?: string;

  @ApiProperty({ example: 'Meera Sharma' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  guardianName!: string;

  @ApiProperty({
    example: '+919876500000',
    description: 'E.164. Indian mobiles arrive written a dozen ways; one of them is stored.',
  })
  @IsString()
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'guardianPhone must be in +91… form.' })
  guardianPhone!: string;

  @ApiPropertyOptional({ example: 'meera@example.com' })
  @IsOptional()
  @IsEmail()
  @MaxLength(160)
  guardianEmail?: string;

  @ApiPropertyOptional({
    enum: ['walk_in', 'phone', 'website', 'referral', 'event'],
    default: 'walk_in',
    description: 'How the school heard from this family.',
  })
  @IsOptional()
  @IsIn(['walk_in', 'phone', 'website', 'referral', 'event'])
  source?: string;

  @ApiPropertyOptional({
    enum: ['enquiry', 'applied'],
    default: 'enquiry',
    description:
      'Only the first two. A registrar typing up a form that came in the post has genuinely ' +
      'received an application, so "applied" is honest — anything past that is a decision the ' +
      'school has not made yet, and the stage endpoint is where decisions are made and recorded.',
  })
  @IsOptional()
  @IsIn(['enquiry', 'applied'])
  stage?: string;

  @ApiPropertyOptional({ description: 'Anything the office wants on the record.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

/**
 * What a parent posts from a school's public website.
 *
 * No token, no session, no account. Every field is hostile input, the whole
 * thing is rate limited by address, and it can only ever create an
 * application at the first stage - there is no field here that chooses a
 * stage, because a public form that could write 'offered' would be a public
 * form that admits children.
 */
export class EnquiryIntake {
  @ApiProperty({
    example: 'greenwood-public',
    description: 'The school, from its own subdomain. Resolved server-side.',
  })
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]{1,62}$/, { message: 'tenantSlug is not a school address.' })
  tenantSlug!: string;

  @ApiProperty({ example: 'Aarav Sharma' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({ example: 'Meera Sharma' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  guardianName!: string;

  @ApiProperty({
    example: '+919876500000',
    description: 'E.164. Indian mobiles arrive written a dozen ways; one of them is stored.',
  })
  @IsString()
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'guardianPhone must be in +91… form.' })
  guardianPhone!: string;

  @ApiPropertyOptional({ example: 'meera@example.com' })
  @IsOptional()
  @IsEmail()
  @MaxLength(160)
  guardianEmail?: string;

  @ApiPropertyOptional({ example: '2019-04-12' })
  @IsOptional()
  @IsISO8601()
  dateOfBirth?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The class being applied for, if the form offered a list.',
  })
  @IsOptional()
  @IsUUID()
  seekingClassId?: string;

  @ApiPropertyOptional({
    enum: ['website', 'walk_in', 'referral', 'campaign'],
    description:
      'Constrained on this endpoint even though the column is free text. A public form ' +
      'may not invent its own attribution, or the conversion report becomes whatever an ' +
      'automated submitter decided to type.',
  })
  @IsOptional()
  @IsIn(['website', 'walk_in', 'referral', 'campaign'])
  source?: string;
}

export class EnquiryAccepted {
  @ApiProperty({
    example: 'ADM-2026-0042',
    description: 'What the family quotes on the telephone. The only thing returned.',
  })
  reference!: string;

  @ApiProperty({ example: 'enquiry' })
  stage!: string;
}
