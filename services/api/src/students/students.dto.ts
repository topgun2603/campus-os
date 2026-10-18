import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * The columns a caller may order by.
 *
 * A closed list, and it is closed for two reasons. One is that a sort column
 * reaches an ORDER BY, and anything a caller can put there is something a
 * caller can put there. The other is that a screen offering to sort by
 * something the database cannot order cheaply is a screen that gets slower the
 * larger the school.
 */
export const SORTS = ['name', 'admissionNo', 'class'] as const;

/**
 * The chips the handoff specifies: `?q=&class=&risk=&page=`.
 *
 * `risk` is absent. It filters on a score the student risk model produces
 * (S4-AI-03), and there is no model yet - accepting the parameter and ignoring
 * it would mean a filter chip that silently does nothing, which is worse than
 * one that is not offered. It arrives with S4-WEB-01, the screen that shows it.
 */
export class ListStudentsQuery {
  @ApiPropertyOptional({
    description: 'Free text over name and admission number.',
    example: 'asha',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ description: 'Restrict to one class.', format: 'uuid' })
  @IsOptional()
  @IsUUID()
  class?: string;

  @ApiPropertyOptional({
    description: 'Restrict to one section. Narrower than class; both may be given.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  section?: string;

  @ApiPropertyOptional({ description: 'One-based.', example: 1, default: 1 })
  @IsOptional()
  // Query strings are text; without this the validator sees "2" and rejects it.
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({
    enum: SORTS,
    description:
      'Ordered by the database, not by the page. Sorting the rows a client already holds ' +
      'would order ten students out of nineteen hundred and look exactly like a sort.',
  })
  @IsOptional()
  @IsIn(SORTS)
  sort?: (typeof SORTS)[number];

  @ApiPropertyOptional({ description: 'Descending. Ascending is the default and the useful one.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  desc?: boolean;

  @ApiPropertyOptional({ example: 50, default: 50, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  // Capped, because the page size is a number a caller chooses and the
  // database is the one that pays for it.
  @Max(200)
  pageSize?: number;
}

/** What `status` may be, mirroring the CHECK constraint 0006 put on the column. */
export const STATUSES = ['enrolled', 'suspended', 'withdrawn', 'alumni'] as const;

/**
 * A new student.
 *
 * `branchId` is required and `admissionNo` is the school's own format - ours to
 * keep unique within a school, theirs to decide the shape of. Neither is
 * defaulted: a student created on the wrong campus is a student the wrong
 * people can see, and an admission number we invented is a number that does not
 * match the register the office actually keeps.
 *
 * The two notes are accepted here and refused by the service for a role whose
 * field mask hides them. They are on the create DTO rather than left to a later
 * amend because an admission interview is exactly when a medical note is taken.
 */
export class CreateStudent {
  @ApiProperty({ format: 'uuid', description: 'The campus this student is admitted to.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'ADM-0042', description: "The school's own number. Unique per school." })
  @IsString()
  @MaxLength(40)
  admissionNo!: string;

  @ApiProperty({ example: 'Asha Menon' })
  @IsString()
  @MaxLength(120)
  fullName!: string;

  @ApiPropertyOptional({ example: '2014-06-12', format: 'date' })
  @IsOptional()
  @IsISO8601()
  dateOfBirth?: string;

  @ApiPropertyOptional({
    example: 'female',
    description: 'Free text, deliberately. A fixed list tells a child their identity is not on it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  gender?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Where they sit. Omitted for a student admitted but not yet placed.',
  })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({ description: 'Withheld from roles whose field mask denies it.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  medicalNotes?: string;

  @ApiPropertyOptional({ description: 'Subject to the same mask as medicalNotes.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  counsellorNotes?: string;
}

/**
 * An amendment.
 *
 * Every field optional, and an absent field means "leave it alone" rather than
 * "set it to null" - the difference between correcting a spelling and erasing a
 * date of birth. `branchId` and `admissionNo` are absent on purpose: moving a
 * student between campuses changes who can see them and renumbering them breaks
 * every paper record that points at the old number. Both are operations a
 * school should have to ask for by name, and neither is this endpoint.
 *
 * `status` lives here instead of behind a DELETE. A student who leaves becomes
 * withdrawn or alumni and keeps their marks, invoices and attendance; there is
 * no row to remove that would not orphan something or erase a child's history.
 */
export class UpdateStudent {
  @ApiPropertyOptional({ example: 'Asha Menon' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional({ example: '2014-06-12', format: 'date' })
  @IsOptional()
  @IsISO8601()
  dateOfBirth?: string;

  @ApiPropertyOptional({ example: 'female' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  gender?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Moving a student between sections.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({ enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: (typeof STATUSES)[number];

  @ApiPropertyOptional({ description: 'Refused, not ignored, for a role that may not read it.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  medicalNotes?: string;

  @ApiPropertyOptional({ description: 'Subject to the same mask as medicalNotes.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  counsellorNotes?: string;
}

export class StudentSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'ADM-0042' })
  admissionNo!: string;

  @ApiProperty({ example: 'Asha Menon' })
  fullName!: string;

  @ApiProperty({ example: 'enrolled', enum: ['enrolled', 'suspended', 'withdrawn', 'alumni'] })
  status!: string;

  @ApiPropertyOptional({ example: 'Grade 8', description: 'Null for a student not yet placed.' })
  className?: string | null;

  @ApiPropertyOptional({ example: 'A' })
  sectionName?: string | null;

  @ApiPropertyOptional({
    description:
      'Present only when the caller may see it. A role whose field mask denies a field ' +
      'gets the record without it, rather than being refused the record.',
  })
  medicalNotes?: string | null;

  @ApiPropertyOptional({ description: 'Subject to the same field mask as medicalNotes.' })
  counsellorNotes?: string | null;

  @ApiPropertyOptional({
    format: 'date-time',
    description:
      'When the photograph was last set, or null for a student who has none. Given so a ' +
      'client knows whether to ask for the image at all rather than firing a request per ' +
      'row and collecting 404s.',
  })
  photoUpdatedAt?: string | null;
}

/**
 * One student, as returned by create, amend and read.
 *
 * A summary plus its own `withheldFields`, rather than a richer shape. The list
 * and the record answer with the same fields masked the same way, so a client
 * cannot learn from the detail view what the list refused to tell it.
 */
export class StudentRecord extends StudentSummary {
  @ApiProperty({
    type: [String],
    example: ['medicalNotes'],
    description: 'Fields this caller’s role withholds. Absent from the body above, named here.',
  })
  withheldFields!: string[];
}

/**
 * Where a child came from, for a child who came through admissions.
 *
 * Its own resource rather than a field on StudentRecord, and that is a
 * decision worth stating because the obvious thing was to add one. The comment
 * above StudentRecord says the record is the summary plus `withheldFields`
 * "rather than a richer shape", so that the list and the detail mask
 * identically - a client must not be able to learn from one what the other
 * refused. Hanging a joined entity off the record would start unpicking that,
 * and the next person would hang a second one off it.
 *
 * It is also the honest shape. Most reads of a student do not want this, a
 * student imported from a spreadsheet has no application at all, and `create`
 * and `amend` return StudentRecord too - none of which should be paying for a
 * join into the admissions pipeline.
 */
export class StudentAdmission {
  @ApiProperty({ format: 'uuid', description: 'The application, to link back to.' })
  applicationId!: string;

  @ApiProperty({
    example: 'APP-2026-0117',
    description: 'What the family was told to quote, and what the pipeline screen shows.',
  })
  reference!: string;

  @ApiProperty({ example: 'enrolled', description: 'Always enrolled today, since only an enrolled application has a student. Returned rather than assumed, because the pipeline may grow a stage after it.' })
  stage!: string;

  @ApiPropertyOptional({
    nullable: true,
    example: 'referral',
    description: 'Where the family came from. Null where nobody recorded it.',
  })
  source!: string | null;

  @ApiProperty({
    format: 'date-time',
    description: 'When the application was taken - the start of however long the school took.',
  })
  appliedOn!: string;

  @ApiProperty({
    example: 34,
    description:
      'Days from the application arriving to the child being enrolled. Computed here rather ' +
      'than in three clients, each of which would get the timezone slightly differently.',
  })
  daysToEnrol!: number;
}

export class StudentPage {
  @ApiProperty({ type: [StudentSummary] })
  items!: StudentSummary[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 50 })
  pageSize!: number;

  @ApiProperty({
    example: 156,
    description: 'Total within this caller’s reach and filters, not the school roll.',
  })
  total!: number;

  @ApiProperty({
    type: [String],
    example: ['medicalNotes'],
    description:
      'Fields withheld from this caller by their role. Given so a client can show that ' +
      'something is hidden rather than that it is empty.',
  })
  withheldFields!: string[];
}
