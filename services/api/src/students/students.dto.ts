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
  Matches,
  MinLength,
  ValidateBy,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator';
import { DETAIL_MESSAGES, SOCIAL_CATEGORIES, aadhaarValid, digitsOnly, indianPhone } from './student-details';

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
    description:
      'Restrict to the children sitting in sections of one academic year, and those placed in ' +
      'no section, who belong to no year. Omitted means every year.',
    example: '2024-25',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/, { message: 'An academic year looks like 2026-27.' })
  academicYear?: string;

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

  /*
   * The details of the whole child (S4-WEB-93), every one optional.
   *
   * Loose text here, deliberately: a PIN of five digits on line 14 is a
   * problem on line 14, and a decorator refusing it would refuse the whole
   * file with a 400 that names an array index. The import checks each with
   * readDetail, the same rules and the same sentences as an admission, and
   * resolves the blood group against the school's list by value or label.
   * A masked field in any row refuses the file, as a masked field on a form
   * refuses the form.
   */
  @ApiPropertyOptional({ example: '14, 2nd Cross Street, Anna Nagar' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  addressLine?: string;

  @ApiPropertyOptional({ example: 'Chennai' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  city?: string;

  @ApiPropertyOptional({ example: 'Tamil Nadu' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  state?: string;

  @ApiPropertyOptional({ example: '600 040', description: 'Six digits, not starting with 0.' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  pinCode?: string;

  @ApiPropertyOptional({ example: 'Lakshmi Menon' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  emergencyContactName?: string;

  @ApiPropertyOptional({ example: '98400 12345', description: 'An Indian phone number.' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  emergencyContactPhone?: string;

  @ApiPropertyOptional({
    example: 'O+',
    description: 'A value or a label of the school’s Blood group list. Masked with medicalNotes.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  bloodGroup?: string;

  @ApiPropertyOptional({ example: 'Peanuts', description: 'Masked with medicalNotes.' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  allergies?: string;

  @ApiPropertyOptional({
    example: '2341 2341 2346',
    description: 'All twelve digits, passing the Verhoeff check. Masked for roles that may not read it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  aadhaar?: string;

  @ApiPropertyOptional({ example: '123456789012', description: 'Twelve digits.' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  apaarId?: string;

  @ApiPropertyOptional({ example: '21234567890' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  pen?: string;

  @ApiPropertyOptional({ example: '14' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  rollNumber?: string;

  @ApiPropertyOptional({ example: 'Hindu' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  religion?: string;

  @ApiPropertyOptional({ example: 'OBC', description: 'General, OBC, SC, ST or EWS, in any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  socialCategory?: string;

  @ApiPropertyOptional({ example: 'Tamil' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  motherTongue?: string;

  @ApiPropertyOptional({ example: 'Indian' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  nationality?: string;

  @ApiPropertyOptional({ example: '12-06-2024', description: 'Day first or ISO, like the date of birth. S4-API-101.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  admittedOn?: string;

  @ApiPropertyOptional({ example: 'St. Mary’s Primary School, Madurai' })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  previousSchool?: string;
}

export class ImportStudents {
  @ApiProperty({ type: [ImportStudentRow] })
  @IsArray()
  @ArrayMaxSize(5000, { message: 'Import at most 5000 students at a time.' })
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

  @ApiPropertyOptional({
    description:
      'The year whose classes and sections the rows are matched against. Omitted means the ' +
      'newest year. A school starting its records in an earlier year imports that year’s roll ' +
      'and promotes it forward.',
    example: '2024-25',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/, { message: 'An academic year looks like 2026-27.' })
  academicYear?: string;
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

// ------------------------------------------------------- the whole child

/** Trimmed, and a blank is null: an emptied box on a form means "none". */
const blankIsNull = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** As blankIsNull, then with the spaces and hyphens a card is printed with taken out. */
const blankOrDigits = ({ value }: { value: unknown }): unknown => {
  const v = blankIsNull({ value });
  return typeof v === 'string' ? digitsOnly(v) : v;
};

/** As blankIsNull, then as +91 and ten digits where it is an Indian number. */
const blankOrPhone = ({ value }: { value: unknown }): unknown => {
  const v = blankIsNull({ value });
  return typeof v === 'string' ? indianPhone(v) : v;
};

/** Twelve digits, not starting 0 or 1, with a Verhoeff check digit. */
function IsAadhaar(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isAadhaar',
      validator: {
        validate: (value: unknown) => typeof value === 'string' && aadhaarValid(value),
        defaultMessage: () => DETAIL_MESSAGES.aadhaar,
      },
    },
    options,
  );
}

/**
 * Everything a student record holds beyond its register line (S4-API-97).
 *
 * One class that both the admission and the amendment extend, so the two
 * cannot drift. Every field optional. On an amendment, absent leaves a field
 * alone and null - or an empty string - clears it, because "this child no
 * longer has an allergy" is a correction somebody has to be able to make. On
 * an admission, null is the same as not saying.
 *
 * Masked fields - `bloodGroup`, `allergies`, `aadhaar` - are refused, not
 * ignored, for a role whose field mask hides them, exactly as `medicalNotes`
 * is: a curtain on the way out and a lock on the way in.
 *
 * The spreadsheet import takes them too (S4-WEB-93), on its own row shape:
 * ImportStudentRow accepts each as loose text and the import checks it with
 * readDetail, so a bad PIN is a problem on its line rather than a 400 for
 * the whole file.
 */
export class StudentDetailFields {
  @ApiPropertyOptional({ type: String, nullable: true, example: '14, 2nd Cross Street, Anna Nagar' })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(300)
  addressLine?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Chennai' })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(80)
  city?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Tamil Nadu' })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(80)
  state?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '600040',
    description: 'Six digits, not starting with 0. A space inside, as "600 040", is accepted and removed.',
  })
  @IsOptional()
  @Transform(blankOrDigits)
  @Matches(/^[1-9][0-9]{5}$/, { message: DETAIL_MESSAGES.pinCode })
  pinCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Lakshmi Menon' })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(120)
  emergencyContactName?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '+919840012345',
    description:
      'An Indian mobile or landline: ten digits, with or without +91 or a leading 0, spaces and ' +
      'hyphens allowed. Stored and returned as +91 and ten digits.',
  })
  @IsOptional()
  @Transform(blankOrPhone)
  @Matches(/^\+91[0-9]{10}$/, { message: DETAIL_MESSAGES.emergencyContactPhone })
  emergencyContactPhone?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'o_pos',
    description: 'A value of the school’s Blood group list, as the staff record holds it. Masked with medicalNotes.',
  })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(40)
  bloodGroup?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'Peanuts; carries an EpiPen',
    description: 'Masked with medicalNotes.',
  })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(500)
  allergies?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '234123412346',
    description:
      'All twelve digits; spaces or hyphens are accepted and removed. Must pass the Verhoeff ' +
      'check. Refused for a role whose field mask hides it.',
  })
  @IsOptional()
  @Transform(blankOrDigits)
  @IsAadhaar()
  aadhaar?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '123456789012', description: 'APAAR ID: twelve digits.' })
  @IsOptional()
  @Transform(blankOrDigits)
  @Matches(/^[0-9]{12}$/, { message: DETAIL_MESSAGES.apaarId })
  apaarId?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '21234567890',
    description: 'UDISE+ Permanent Education Number, as the portal shows it.',
  })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(20)
  pen?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '14' })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(20)
  rollNumber?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Hindu' })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(60)
  religion?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, enum: SOCIAL_CATEGORIES, description: 'As UDISE+ records it.' })
  @IsOptional()
  @Transform(blankIsNull)
  @IsIn(SOCIAL_CATEGORIES)
  socialCategory?: (typeof SOCIAL_CATEGORIES)[number] | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Tamil' })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(60)
  motherTongue?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Indian' })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(60)
  nationality?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'St. Mary’s Primary School, Madurai' })
  @IsOptional()
  @Transform(blankIsNull)
  @IsString()
  @MaxLength(160)
  previousSchool?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2024-06-12',
    description:
      'The day they were admitted (S4-API-101). Decides whether a fee for new admissions applies to them; ' +
      'null is never a new admission.',
  })
  @IsOptional()
  @Transform(blankIsNull)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: DETAIL_MESSAGES.admittedOn })
  @IsISO8601({ strict: true }, { message: DETAIL_MESSAGES.admittedOn })
  admittedOn?: string | null;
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
export class CreateStudent extends StudentDetailFields {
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
export class UpdateStudent extends StudentDetailFields {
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
 * A summary plus `withheldFields` and the details of the whole child
 * (S4-API-97). The list and the record still mask with the same field mask and
 * the same `withheldFields`, so a client cannot learn from the detail view
 * what the list refused to tell it; the record simply carries columns a roster
 * row does not need.
 *
 * How a withheld field is withheld:
 *
 *   medicalNotes, counsellorNotes, bloodGroup, allergies - absent from the
 *   body, and named in withheldFields.
 *
 *   aadhaar - present as "XXXX-XXXX-1234" (null when none is recorded), and
 *   named in withheldFields. The one masked field shown rather than removed:
 *   the last four is what an office needs to match a card to a child, and a
 *   class teacher who can see that a number is on file need not see the
 *   number. Its name in withheldFields is what tells a client the value is the
 *   mask rather than the number, and that the field is not theirs to edit.
 */
export class StudentRecord extends StudentSummary {
  @ApiProperty({
    type: [String],
    example: ['medicalNotes', 'counsellorNotes', 'bloodGroup', 'allergies', 'aadhaar'],
    description:
      'Fields this caller’s role withholds. Absent from the body above and named here - except ' +
      'aadhaar, which is present as XXXX-XXXX-1234 and named here so a client knows it is masked.',
  })
  withheldFields!: string[];

  @ApiProperty({ type: String, nullable: true, format: 'date', example: '2014-06-12' })
  dateOfBirth!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'female' })
  gender!: string | null;

  @ApiProperty({ format: 'uuid', description: 'The campus the student is enrolled at.' })
  branchId!: string;

  @ApiProperty({ example: 'Anna Nagar Campus', description: 'That campus, by name.' })
  campusName!: string;

  @ApiProperty({
    format: 'date',
    example: '2026-06-03',
    description:
      'The day the record was created; there is no separate admission date. For a child ' +
      'admitted on this product it is the day of admission; for a roll imported when the ' +
      'school arrived, the day of the import.',
  })
  enrolledOn!: string;

  @ApiProperty({ type: String, nullable: true })
  addressLine!: string | null;

  @ApiProperty({ type: String, nullable: true })
  city!: string | null;

  @ApiProperty({ type: String, nullable: true })
  state!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '600040' })
  pinCode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  emergencyContactName!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '+919840012345' })
  emergencyContactPhone!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Absent when withheld, as medicalNotes is.' })
  bloodGroup?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Absent when withheld, as medicalNotes is.' })
  allergies?: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'XXXX-XXXX-2346',
    description:
      'All twelve digits for a role that may read it; otherwise XXXX-XXXX and the last four, ' +
      'with aadhaar named in withheldFields. Null when none is recorded.',
  })
  aadhaar!: string | null;

  @ApiProperty({ type: String, nullable: true })
  apaarId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  pen!: string | null;

  @ApiProperty({ type: String, nullable: true })
  rollNumber!: string | null;

  @ApiProperty({ type: String, nullable: true })
  religion!: string | null;

  @ApiProperty({ type: String, nullable: true, enum: SOCIAL_CATEGORIES })
  socialCategory!: string | null;

  @ApiProperty({ type: String, nullable: true })
  motherTongue!: string | null;

  @ApiProperty({ type: String, nullable: true })
  nationality!: string | null;

  @ApiProperty({ type: String, nullable: true })
  previousSchool!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'The day they were admitted; null when the school has not said.' })
  admittedOn!: string | null;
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
