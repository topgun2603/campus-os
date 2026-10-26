import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** "2026-27", as period.academic_year and class.academic_year hold it. */
const YEAR_SHAPE = /^\d{4}-\d{2}$/;
/** "08:40". Seconds are not something a bell schedule has. */
const TIME_SHAPE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const PERIOD_KINDS = ['teaching', 'break', 'assembly', 'activity'] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];

// ---------------------------------------------------------------- periods

export class PeriodQuery {
  @ApiProperty({ format: 'uuid', description: 'The campus whose bell schedule this is.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: '2026-27' })
  @Matches(YEAR_SHAPE, { message: 'academicYear must look like 2026-27' })
  academicYear!: string;
}

export class Period {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({ example: 3, description: 'The school’s own numbering: "periods 3 and 6".' })
  ordinal!: number;

  @ApiProperty({ example: 'Period 3' })
  name!: string;

  @ApiProperty({ example: '10:20' })
  startsAt!: string;

  @ApiProperty({ example: '11:10' })
  endsAt!: string;

  @ApiProperty({
    enum: PERIOD_KINDS,
    enumName: 'PeriodKind',
    description: 'Only a teaching period can hold a lesson. The grid draws the others.',
  })
  kind!: PeriodKind;
}

export class PeriodList {
  @ApiProperty({ type: [Period], description: 'The day, in bell order.' })
  items!: Period[];
}

export class CreatePeriod {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: '2026-27' })
  @Matches(YEAR_SHAPE, { message: 'academicYear must look like 2026-27' })
  academicYear!: string;

  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(1)
  @Max(30)
  ordinal!: number;

  @ApiProperty({ example: 'Period 3' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @ApiProperty({ example: '10:20' })
  @Matches(TIME_SHAPE, { message: 'startsAt must be HH:MM' })
  startsAt!: string;

  @ApiProperty({ example: '11:10' })
  @Matches(TIME_SHAPE, { message: 'endsAt must be HH:MM' })
  endsAt!: string;

  // No `default` here: the Dart generator emits `const ._(...)` for an enum default, which
  // is not valid Dart. The service defaults an omitted kind to 'teaching'.
  @ApiPropertyOptional({
    enum: PERIOD_KINDS,
    enumName: 'PeriodKind',
    description: 'Defaults to teaching when omitted.',
  })
  @IsOptional()
  @IsIn(PERIOD_KINDS)
  kind?: PeriodKind;
}

export class AmendPeriod {
  @ApiPropertyOptional({ example: 3 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  ordinal?: number;

  @ApiPropertyOptional({ example: 'Period 3' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ example: '10:20' })
  @IsOptional()
  @Matches(TIME_SHAPE, { message: 'startsAt must be HH:MM' })
  startsAt?: string;

  @ApiPropertyOptional({ example: '11:10' })
  @IsOptional()
  @Matches(TIME_SHAPE, { message: 'endsAt must be HH:MM' })
  endsAt?: string;

  @ApiPropertyOptional({ enum: PERIOD_KINDS, enumName: 'PeriodKind' })
  @IsOptional()
  @IsIn(PERIOD_KINDS)
  kind?: PeriodKind;
}

// ------------------------------------------------------------------ grid

export class GridQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: '2026-27' })
  @Matches(YEAR_SHAPE, { message: 'academicYear must look like 2026-27' })
  academicYear!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'One section’s week: "Timetable · 9-B".' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'One teacher’s week.' })
  @IsOptional()
  @IsUUID()
  teacherStaffId?: string;
}

export class TimetableEntry {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ format: 'uuid' })
  sectionId!: string;

  @ApiProperty({ example: '9-B', description: 'The class and section, as the grid prints it.' })
  sectionLabel!: string;

  @ApiProperty({ format: 'uuid' })
  periodId!: string;

  @ApiProperty({ example: 1, description: 'ISO weekday: Monday 1, Saturday 6.' })
  dayOfWeek!: number;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  subjectId!: string | null;

  @ApiPropertyOptional({ example: 'Science', nullable: true, type: String })
  subjectName!: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    type: String,
    description: 'Null is a gap: a lesson nobody is assigned to teach.',
  })
  teacherStaffId!: string | null;

  @ApiPropertyOptional({ example: 'Ramesh Iyer', nullable: true, type: String })
  teacherName!: string | null;

  @ApiPropertyOptional({ example: 'Lab 2', nullable: true, type: String })
  room!: string | null;
}

export class TimetableGrid {
  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({ type: [Period], description: 'Every period of the day, breaks included.' })
  periods!: Period[];

  @ApiProperty({ type: [TimetableEntry] })
  entries!: TimetableEntry[];
}

export class CreateEntry {
  @ApiProperty({ format: 'uuid', description: 'The lesson’s campus is this section’s.' })
  @IsUUID()
  sectionId!: string;

  @ApiProperty({ format: 'uuid', description: 'A teaching period of the section’s campus.' })
  @IsUUID()
  periodId!: string;

  @ApiProperty({ example: 1, minimum: 1, maximum: 7 })
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek!: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  teacherStaffId?: string;

  @ApiPropertyOptional({ example: 'Lab 2' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  room?: string;
}

export class AmendEntry {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  periodId?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 7 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek?: number;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  @IsOptional()
  @IsUUID()
  subjectId?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    type: String,
    description: 'Null unassigns the teacher, which leaves a gap rather than removing the lesson.',
  })
  @IsOptional()
  @IsUUID()
  teacherStaffId?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  room?: string | null;
}

// --------------------------------------------------------- substitutions

export const SUBSTITUTION_STATUSES = ['unassigned', 'assigned', 'cancelled'] as const;
export type SubstitutionStatus = (typeof SUBSTITUTION_STATUSES)[number];

export class SubstitutionQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: '2026-10-19', description: 'The day the covers are for.' })
  @IsISO8601({ strict: true })
  onDate!: string;
}

export class Substitution {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    type: String,
    description: 'The lesson, while it still exists. A re-solve can remove it; the cover stays.',
  })
  timetableEntryId!: string | null;

  @ApiProperty({ format: 'uuid' })
  sectionId!: string;

  @ApiProperty({ example: '9-C' })
  sectionLabel!: string;

  @ApiProperty({ format: 'uuid' })
  periodId!: string;

  @ApiProperty({ example: 'Period 3' })
  periodName!: string;

  @ApiProperty({ example: '10:20' })
  startsAt!: string;

  @ApiProperty({ example: '2026-10-19' })
  onDate!: string;

  @ApiPropertyOptional({ example: 'Science', nullable: true, type: String })
  subjectName!: string | null;

  @ApiPropertyOptional({ example: 'Lab 2', nullable: true, type: String })
  room!: string | null;

  @ApiProperty({ format: 'uuid' })
  absentStaffId!: string;

  @ApiProperty({ example: 'Ramesh Iyer' })
  absentName!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  substituteStaffId!: string | null;

  @ApiPropertyOptional({ example: 'Anita Nair', nullable: true, type: String })
  substituteName!: string | null;

  @ApiProperty({ enum: SUBSTITUTION_STATUSES, enumName: 'SubstitutionStatus' })
  status!: SubstitutionStatus;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'The human who confirmed the cover. Never a model.',
  })
  confirmedBy!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'date-time' })
  confirmedAt!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  note!: string | null;
}

export class SubstitutionList {
  @ApiProperty({ type: [Substitution] })
  items!: Substitution[];
}

export class RaiseSubstitution {
  @ApiProperty({ format: 'uuid', description: 'The lesson that needs covering.' })
  @IsUUID()
  timetableEntryId!: string;

  @ApiProperty({ example: '2026-10-20', description: 'Must fall on the lesson’s weekday.' })
  @IsISO8601({ strict: true })
  onDate!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'The absent teacher’s leave, if they filed one.' })
  @IsOptional()
  @IsUUID()
  leaveRequestId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  note?: string;
}

export class AssignSubstitute {
  @ApiProperty({ format: 'uuid', description: 'Who will cover, chosen by a person.' })
  @IsUUID()
  substituteStaffId!: string;

  @ApiPropertyOptional({ description: 'Why this person - the sentence the next admin reads.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  note?: string;
}

export class CancelSubstitution {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  note?: string;
}

export const SUBJECT_FITS = ['subject', 'section', 'none'] as const;
export type SubjectFit = (typeof SUBJECT_FITS)[number];

export class SubstituteCandidate {
  @ApiProperty({ format: 'uuid' })
  staffId!: string;

  @ApiProperty({ example: 'Anita Nair' })
  fullName!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  designation!: string | null;

  @ApiProperty({ description: 'Works at the campus the lesson is at.' })
  sameCampus!: boolean;

  @ApiProperty({
    enum: SUBJECT_FITS,
    enumName: 'SubjectFit',
    description:
      '"subject" teaches the lesson’s subject somewhere in the grid; "section" teaches these ' +
      'children something else; "none" is neither.',
  })
  subjectFit!: SubjectFit;

  @ApiProperty({ example: 16, description: 'Their own lessons a week, in this year’s grid.' })
  weeklyPeriods!: number;

  @ApiProperty({ example: 1, description: 'Covers already assigned to them in the same week.' })
  coversThisWeek!: number;

  @ApiProperty({
    example: 1,
    description:
      'Of the absent teacher’s other open covers that day, how many this person is also free ' +
      'for - "free both periods".',
  })
  alsoFreeFor!: number;

  @ApiProperty({ example: 'Best fit · free both periods · 16 h load' })
  reason!: string;
}

export class SubstituteRanking {
  @ApiProperty({ type: Substitution })
  substitution!: Substitution;

  @ApiProperty({
    type: [SubstituteCandidate],
    description:
      'Free at that time, not away, best first: subject fit, then the lightest load. A ' +
      'proposal - nothing is assigned until a person picks one.',
  })
  candidates!: SubstituteCandidate[];
}

// ------------------------------------------------------------ proposals

export class LessonPlan {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  sectionId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  subjectId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Omitted leaves the lesson a gap to fill.' })
  @IsOptional()
  @IsUUID()
  teacherStaffId?: string;

  @ApiPropertyOptional({
    description: 'Defaults to the periods a week the class plans for that subject.',
    minimum: 1,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(40)
  periodsPerWeek?: number;

  @ApiPropertyOptional({ example: 'Lab 2', description: 'Defaults to the section’s own room.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  room?: string;
}

export class TeacherAway {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  teacherStaffId!: string;

  @ApiProperty({ minimum: 1, maximum: 7 })
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek!: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'Omitted is the whole day.' })
  @IsOptional()
  @IsUUID()
  periodId?: string;
}

export class SolveTimetable {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: '2026-27' })
  @Matches(YEAR_SHAPE, { message: 'academicYear must look like 2026-27' })
  academicYear!: string;

  @ApiPropertyOptional({
    type: [Number],
    example: [1, 2, 3, 4, 5],
    description: 'The teaching days, ISO weekdays. Defaults to Monday to Friday.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  days?: number[];

  @ApiPropertyOptional({
    type: [String],
    description: 'The sections to solve. Defaults to every active section of the campus that year.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  sectionIds?: string[];

  @ApiPropertyOptional({
    type: [LessonPlan],
    description:
      'Who teaches what to whom, and how often. Omitted re-solves the lessons the current grid ' +
      'already has - same teachers, same counts, new slots.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3000)
  @ValidateNested({ each: true })
  @Type(() => LessonPlan)
  lessons?: LessonPlan[];

  @ApiPropertyOptional({ type: [TeacherAway], description: 'Standing absences: "no Wednesdays".' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => TeacherAway)
  unavailable?: TeacherAway[];

  @ApiPropertyOptional({
    default: 2,
    description: 'Subject spacing: the most periods of one subject a section takes in a day.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  maxPerDay?: number;

  @ApiPropertyOptional({ default: 10, maximum: 30, description: 'The solver stops after this long.' })
  @IsOptional()
  @IsNumber()
  @Min(0.5)
  @Max(30)
  timeLimitSeconds?: number;
}

export const PROPOSAL_STATUSES = ['proposed', 'committed', 'discarded', 'superseded'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export class ProposedEntry {
  @ApiProperty({ format: 'uuid' })
  sectionId!: string;

  @ApiProperty({ format: 'uuid' })
  periodId!: string;

  @ApiProperty()
  dayOfWeek!: number;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  subjectId!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  teacherStaffId!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  room!: string | null;
}

export class TimetableProposal {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({ enum: PROPOSAL_STATUSES, enumName: 'TimetableProposalStatus' })
  status!: ProposalStatus;

  @ApiProperty({
    enum: ['optimal', 'feasible'],
    enumName: 'TimetableProposalOutcome',
    description: '"optimal": proven the most even week. "feasible": valid, found within the time limit.',
  })
  outcome!: 'optimal' | 'feasible';

  @ApiProperty({ type: [String] })
  sectionIds!: string[];

  @ApiProperty({ type: [Number] })
  days!: number[];

  @ApiProperty({ type: [ProposedEntry] })
  entries!: ProposedEntry[];

  @ApiPropertyOptional({ nullable: true, type: Number })
  objective!: number | null;

  @ApiProperty()
  solveMs!: number;

  @ApiPropertyOptional({ nullable: true, type: String })
  proposedBy!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  committedBy!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'date-time' })
  committedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class ProposalList {
  @ApiProperty({ type: [TimetableProposal] })
  items!: TimetableProposal[];
}

export class ProposalQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiPropertyOptional({ example: '2026-27' })
  @IsOptional()
  @Matches(YEAR_SHAPE, { message: 'academicYear must look like 2026-27' })
  academicYear?: string;
}

export class SolverConflict {
  @ApiProperty({
    example: 'teacher_overloaded',
    description:
      'teacher_overloaded, section_overloaded, room_overloaded, spacing, or combination - ' +
      'rules that each hold alone and cannot all hold together.',
  })
  kind!: string;

  @ApiProperty({ example: 'Ramesh Iyer has 14 periods to teach and is free for 6.' })
  message!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'The section it is about, when it is about one.' })
  sectionId?: string | undefined;

  @ApiPropertyOptional({ format: 'uuid' })
  teacherStaffId?: string | undefined;

  @ApiPropertyOptional({ format: 'uuid' })
  subjectId?: string | undefined;

  @ApiPropertyOptional({ example: 'lab 2' })
  room?: string | undefined;
}

export class InfeasibleTimetable {
  @ApiProperty({ example: 422 })
  statusCode!: number;

  @ApiProperty({ example: 'No timetable satisfies every rule.' })
  message!: string;

  @ApiProperty({ enum: ['infeasible', 'timeout'], enumName: 'TimetableSolveFailure' })
  outcome!: 'infeasible' | 'timeout';

  @ApiProperty({ type: [SolverConflict] })
  conflicts!: SolverConflict[];
}
