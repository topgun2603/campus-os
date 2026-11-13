import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
  MinLength,
  ValidateNested,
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
 * One row of a spreadsheet, as loosely as a spreadsheet actually arrives.
 *
 * Deliberately not CreateStudent. That takes a branch id and a section id,
 * which is what a form with dropdowns can supply and a file exported from
 * whatever the school ran before never does - it has "Anna Nagar" and "8-B" in
 * columns, written by hand, sometimes with a trailing space. Resolving those
 * names is the import's job, and refusing the whole file because a class is
 * spelt "8 B" would be the product blaming the school for its own data.
 */
export class ImportStudentRow {
  @ApiProperty({
    example: 2,
    description:
      'The line this came from in the file, including its header. Carried through so a ' +
      'refusal names the row somebody can go and look at rather than an index into an array.',
  })
  @IsInt()
  @Min(1)
  line!: number;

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

  @ApiPropertyOptional({
    example: 'Anna Nagar Campus',
    description: 'By name. Omitted at a school with one campus, which is most of them.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  campus?: string;

  @ApiPropertyOptional({ example: 'Grade 8', description: 'By name, as the school writes it.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  className?: string;

  @ApiPropertyOptional({ example: 'B', description: 'The section within that class.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  section?: string;
}

export class ImportStudents {
  @ApiProperty({ type: [ImportStudentRow] })
  @IsArray()
  @ArrayMaxSize(2000, { message: 'Import at most 2000 students at a time.' })
  @ValidateNested({ each: true })
  @Type(() => ImportStudentRow)
  rows!: ImportStudentRow[];

  @ApiPropertyOptional({
    default: false,
    description:
      'Validate and roll back rather than commit. What the preview runs, so the count it ' +
      'promises is the count that lands: a preview computed in the browser is a second ' +
      'implementation of these rules, and the drift shows up as an import that previewed ' +
      'clean and failed halfway.',
  })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

/**
 * Prefixed, because a DTO class name is the schema name in the contract.
 *
 * `ImportResult` was already taken by settlement recon, and two classes of that
 * name collapse into one `#/components/schemas/ImportResult` - swagger warns
 * and then picks one, so a generated client would hand the console a payout
 * count where it expected a list of refused rows. The prefix is the whole fix.
 */
export class StudentImportProblem {
  @ApiProperty({ example: 14, description: 'The line in the file.' })
  line!: number;

  @ApiProperty({ example: 'ADM-0042' })
  admissionNo!: string;

  @ApiProperty({ example: 'That admission number is already in use at this school.' })
  message!: string;
}

export class StudentImportRow {
  @ApiProperty({ example: 2, description: 'The line in the file.' })
  line!: number;

  @ApiProperty({ example: 'ADM-0001' })
  admissionNo!: string;

  @ApiProperty({ example: 'Asha Menon' })
  fullName!: string;

  @ApiProperty({ type: String, nullable: true, example: '2014-06-12', description: 'As read: day first, or ISO.' })
  dateOfBirth!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Grade 9 A', description: 'The section the row was placed in.' })
  placedIn!: string | null;
}

export class StudentImportResult {
  @ApiProperty({
    description:
      'Whether anything was written. False for a dry run, and false for a real import that ' +
      'found a problem - the whole file is one transaction, because a spreadsheet that ' +
      'half-imported is worse than one that did not: nobody can tell which half without ' +
      'reading the roster against the file.',
  })
  committed!: boolean;

  @ApiProperty({ example: 412, description: 'Rows that would be, or were, created.' })
  created!: number;

  @ApiProperty({
    type: () => [StudentImportRow],
    description: 'Each row as it was read - the class it was placed in and the date of birth taken - so a wrong read shows before anything is saved (S4-API-88). Empty when the file has a problem.',
  })
  rows!: StudentImportRow[];

  @ApiProperty({ type: [StudentImportProblem] })
  problems!: StudentImportProblem[];
}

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

/** Why an entry is being removed. Audited with the snapshot of what was removed. */
export class DeleteStudent {
  @ApiProperty({ example: 'Entered twice by mistake', minLength: 3, maxLength: 500 })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
