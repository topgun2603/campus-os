import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

/** "2026-27", which is what `class.academic_year` and `subject.academic_year` hold. */
const YEAR_SHAPE = /^\d{4}-\d{2}$/;

/** A calendar day, "2026-04-01". IsDateString alone would also let a timestamp in. */
const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

// ------------------------------------------------------------------- reading

export class AcademicSection {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'A' })
  name!: string;

  @ApiPropertyOptional({ example: 'Room 14' })
  room?: string | null;

  @ApiPropertyOptional({ example: 40 })
  capacity?: number | null;

  @ApiPropertyOptional({ format: 'uuid', description: 'The class teacher, if one is assigned.' })
  classTeacherId?: string | null;

  @ApiProperty()
  active!: boolean;

  @ApiProperty({
    description:
      'Enrolled students sitting in this section. Zero is a real answer here and not a ' +
      'reason to hide the row — a section exists before anybody is placed in it.',
  })
  studentCount!: number;
}

export class AcademicClass {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Grade 8' })
  name!: string;

  @ApiProperty({ example: 8, description: 'Sort order. "Grade 10" sorts before "Grade 2".' })
  ordinal!: number;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty()
  active!: boolean;

  @ApiProperty({ type: [AcademicSection] })
  sections!: AcademicSection[];
}

export class AcademicSubject {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'MATH', description: 'What gets printed, where the name will not fit.' })
  code!: string;

  @ApiProperty({ example: 'Mathematics' })
  name!: string;

  @ApiProperty({ example: 0 })
  ordinal!: number;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty()
  active!: boolean;

  @ApiProperty({
    description:
      'The school may hold no exam in it (S4-API-120): its paper is on every date sheet, and one ' +
      'left without a day is not held - the date sheet publishes without it and no marks are owed.',
  })
  examOptional!: boolean;

  @ApiProperty({
    type: [String],
    description: 'The classes that take this subject, as ids of classes in the same year.',
  })
  classIds!: string[];
}

/**
 * Everything the academic settings screen draws, in one response.
 *
 * One request rather than three, because the screen is useless holding any one
 * of them: subjects are shown against classes, and a class is shown with its
 * sections. Three requests would give three loading states for one panel and a
 * window in which the subject list names a class the class list has not got.
 */
export class AcademicBranch {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Greenwood Public School — Main' })
  name!: string;
}

export class BulkSections {
  @ApiProperty({ example: 'A', minLength: 1, maxLength: 10, description: 'The section name to add to every class.' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(10)
  name!: string;

  @ApiPropertyOptional({ example: 40, description: 'Seats in each new section; none when left out.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number;
}

export class BulkSectionsResult {
  @ApiProperty({ description: 'Sections made.' })
  created!: number;

  @ApiProperty({ description: 'Classes skipped because they already had a section of that name.' })
  skipped!: number;
}

export class AcademicYearView {
  @ApiProperty({ example: '2026-27', description: 'The year these rows belong to.' })
  academicYear!: string;

  @ApiProperty({
    type: [AcademicBranch],
    description:
      'The school’s campuses. Returned so a screen can tell two classes apart: "Grade 6" is ' +
      'unique within a campus and a year, not across them, and a multi-campus school otherwise ' +
      'shows two identical rows.',
  })
  branches!: AcademicBranch[];

  @ApiProperty({
    type: [String],
    description:
      'Every year this school has classes or subjects in, newest first. The screen offers ' +
      'these to switch between, and the newest is what it opens on.',
  })
  years!: string[];

  @ApiProperty({ type: [AcademicClass] })
  classes!: AcademicClass[];

  @ApiProperty({ type: [AcademicSubject] })
  subjects!: AcademicSubject[];

  @ApiProperty({
    type: () => [AcademicTerm],
    description: 'The terms the school runs this year, per campus, in their order.',
  })
  terms!: AcademicTerm[];
}

/**
 * A term of one campus in one year (0277), with the dates it runs between when
 * the school has given them (0301). Exams, kits and report cards name a term
 * by this id.
 */
export class AcademicTerm {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Term 1' })
  name!: string;

  @ApiProperty({ example: 1, description: 'Position in the year, from 1.' })
  ordinal!: number;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ type: String, nullable: true, example: '2026-04-01', description: 'Both dates or neither.' })
  startsOn!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '2026-09-30' })
  endsOn!: string | null;
}

export class AcademicQuery {
  @ApiPropertyOptional({ example: '2026-27', description: 'Defaults to the newest year on record.' })
  @IsOptional()
  @IsString()
  @Matches(YEAR_SHAPE, { message: 'An academic year looks like 2026-27.' })
  academicYear?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      'Only the sections the caller may place a student in, by the rule enrolling and ' +
      'admitting a child are refused by (ScopeService.canPlace): the whole school, the ' +
      'section’s campus, or the section itself through own_sections or class_ids. A class ' +
      'left with no such section is left out. What an enrolment form offers, so it does not ' +
      'offer a room the server will refuse.',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  placeable?: boolean;
}

// ------------------------------------------------------------------- writing

export class CreateClass {
  @ApiProperty({ example: 'Grade 8', description: 'What the school calls it: "VIII", "Std 8".' })
  @IsString()
  @MaxLength(60)
  name!: string;

  @ApiProperty({ example: '2026-27' })
  @IsString()
  @Matches(YEAR_SHAPE, { message: 'An academic year looks like 2026-27.' })
  academicYear!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Defaults to the school’s first campus, which is the only one at most schools.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: 8 })
  @IsOptional()
  @IsInt()
  @Min(0)
  ordinal?: number;
}

export class AmendClass {
  @ApiPropertyOptional({ example: 'Grade VIII' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ example: 8 })
  @IsOptional()
  @IsInt()
  @Min(0)
  ordinal?: number;

  @ApiPropertyOptional({
    description: 'False retires it: the class leaves every picker and keeps its history.',
  })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class CreateSection {
  @ApiProperty({ example: 'A' })
  @IsString()
  @MaxLength(40)
  name!: string;

  @ApiPropertyOptional({ example: 'Room 14' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  room?: string;

  @ApiPropertyOptional({ example: 40 })
  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  classTeacherId?: string;
}

/** One person who may be made a section's class teacher (S4-WEB-121). */
export class ClassTeacherOption {
  @ApiProperty({ format: 'uuid', description: 'Their login: what classTeacherId names.' })
  userId!: string;

  @ApiProperty({ example: 'Meera Iyer' })
  fullName!: string;

  @ApiProperty({ nullable: true, type: String, example: 'EMP-0041', description: 'Null for a login with no staff record.' })
  employeeNo!: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'Trained Graduate Teacher (TGT) - Science' })
  designation!: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'teaching' })
  category!: string | null;

  @ApiProperty({ description: 'Holds the class teacher role, in force, at this campus or for the whole school.' })
  holdsRole!: boolean;

  @ApiProperty({ type: [String], example: ['Grade 6 A'], description: 'Other sections of the same year they are already class teacher of.' })
  classTeacherOf!: string[];
}

export class ClassTeacherOptions {
  @ApiProperty({ type: [ClassTeacherOption], description: 'Teaching staff first, then the rest, each by name.' })
  items!: ClassTeacherOption[];

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'uuid',
    description: "The school's class teacher role, to grant to somebody who lacks it. Null when the school has none.",
  })
  classTeacherRoleId!: string | null;
}

export class AmendSection {
  @ApiPropertyOptional({ example: 'B' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  name?: string;

  @ApiPropertyOptional({ example: 'Room 15', description: 'An empty string clears it.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  room?: string;

  @ApiPropertyOptional({ example: 44, description: 'Null clears it: the room stops being capped.' })
  // IsOptional skips null as well as undefined, which is what lets a clear
  // through the same rule that validates a number.
  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number | null;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Null clears it, because a class teacher leaving must not delete the section.',
  })
  @IsOptional()
  @IsUUID()
  classTeacherId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class CreateSubject {
  @ApiProperty({ example: 'MATH' })
  @IsString()
  @MaxLength(20)
  code!: string;

  @ApiProperty({ example: 'Mathematics' })
  @IsString()
  @MaxLength(80)
  name!: string;

  @ApiProperty({ example: '2026-27' })
  @IsString()
  @Matches(YEAR_SHAPE, { message: 'An academic year looks like 2026-27.' })
  academicYear!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  ordinal?: number;

  @ApiPropertyOptional({ description: 'Optional in exams; false when not given.' })
  @IsOptional()
  @IsBoolean()
  examOptional?: boolean;
}

export class AmendSubject {
  @ApiPropertyOptional({ example: 'MATHS' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  code?: string;

  @ApiPropertyOptional({ example: 'Mathematics' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @Min(0)
  ordinal?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({ description: 'Optional in exams: a paper left without a day is not held.' })
  @IsOptional()
  @IsBoolean()
  examOptional?: boolean;
}

/**
 * The classes of one year and campus, in the order the school wants them.
 *
 * Sent whole, like ReplaceOptions on the lookup lists, and for the same
 * reason: the screen reorders by dragging, which moves one row and shifts
 * every row between where it was and where it landed. Sending that as a PATCH
 * per class is a dozen requests for one gesture, a dozen audit rows describing
 * a single decision, and a window in which a browser that closes halfway
 * leaves an order nobody chose.
 *
 * The set has to be complete for its year and campus. A partial list would
 * renumber some classes and leave others holding ordinals from the old scheme,
 * which is a list that looks sorted and is not.
 */
export class ReorderClasses {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description:
      'Every class of one academic year at one campus, in the new order. Ordinals are ' +
      'assigned from this, so the array is the answer rather than a hint.',
  })
  @IsArray()
  @ArrayMaxSize(200)
  // No version pinned: ids are uuid_generate_v7 and IsUUID('4') refuses them.
  @IsUUID(undefined, { each: true })
  ids!: string[];
}

/**
 * Which classes take a subject, sent whole.
 *
 * The same reasoning as ReplaceOptions on the lookup lists: the screen edits
 * this as one set of ticks, and sending each tick as its own request means a
 * browser closed halfway leaves a subject taught by a set nobody chose.
 */
export class SetSubjectClasses {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMaxSize(200)
  // No version pinned: ids here are uuid_generate_v7, and IsUUID('4') would
  // refuse every real one.
  @IsUUID(undefined, { each: true })
  classIds!: string[];
}

// ------------------------------------------------------------------ terms

export class CreateTerm {
  @ApiProperty({ example: 'Term 1' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @ApiProperty({ example: '2026-27' })
  @IsString()
  @Matches(YEAR_SHAPE, { message: 'An academic year looks like 2026-27.' })
  academicYear!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'The school’s first campus when left out.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: '2026-04-01', description: 'With endsOn, or not at all.' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(DAY_SHAPE, { message: 'A date looks like 2026-04-01.' })
  startsOn?: string;

  @ApiPropertyOptional({ example: '2026-09-30' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(DAY_SHAPE, { message: 'A date looks like 2026-09-30.' })
  endsOn?: string;
}

export class AmendTerm {
  @ApiPropertyOptional({ example: 'Half-yearly' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2026-04-01',
    description: 'Null, with endsOn null, clears the dates.',
  })
  // IsOptional skips null as well as undefined, which is what lets a clear
  // through the same rule that validates a date.
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(DAY_SHAPE, { message: 'A date looks like 2026-04-01.' })
  startsOn?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2026-09-30' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(DAY_SHAPE, { message: 'A date looks like 2026-09-30.' })
  endsOn?: string | null;
}

/** The terms of one year and campus, in the new order. Sent whole, like ReorderClasses. */
export class ReorderTerms {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMaxSize(20)
  // No version pinned: ids are uuid_generate_v7 and IsUUID('4') refuses them.
  @IsUUID(undefined, { each: true })
  ids!: string[];
}

/**
 * Starts a year by copying another's setup (S4-WEB-129): its classes, their
 * sections, its subjects with each class's periods a week and each section's
 * own subjects, and its terms by name. Dates, class teachers and children are
 * not copied - a new year has new ones.
 */
export class CopyYear {
  @ApiProperty({ example: '2026-27', description: 'The year whose setup is copied.' })
  @IsString()
  @Matches(YEAR_SHAPE, { message: 'An academic year looks like 2026-27.' })
  from!: string;

  @ApiProperty({ example: '2025-26', description: 'The year to start: earlier or later.' })
  @IsString()
  @Matches(YEAR_SHAPE, { message: 'An academic year looks like 2026-27.' })
  to!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'One campus; every campus of the source year when not given.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
