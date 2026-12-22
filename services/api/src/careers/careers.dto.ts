import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsDefined,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { BOARDS, CAMPUS_KINDS, EXPERIENCE_BANDS, JOB_TYPES, MEDIUMS, PERK_KEYS, POSTED_WITHIN, ROLE_FAMILIES, ROLES, SCHOOL_PUPILS, SORTS } from './careers-board';
import { APPLICANT_SORTS, FIT_KEYS } from './careers-pipeline';
import { EDUCATION_LEVELS, GENDERS, MONTH, STUDY_MODES, TRAINING_KINDS } from './careers-profile';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PHONE = /^\+[1-9][0-9]{7,14}$/;

const trimmed = () => Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));

// ---------------------------------------------------------------- the board

export class JobSearchQuery {
  @ApiPropertyOptional({ description: 'Words, all of which must appear.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ROLES })
  @IsOptional()
  @IsIn(ROLES)
  role?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  subject?: string;

  @ApiPropertyOptional({ enum: BOARDS })
  @IsOptional()
  @IsIn(BOARDS)
  board?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  city?: string;

  @ApiPropertyOptional({ enum: Object.keys(EXPERIENCE_BANDS) })
  @IsOptional()
  @IsIn(Object.keys(EXPERIENCE_BANDS))
  experience?: string;

  @ApiPropertyOptional({ enum: JOB_TYPES })
  @IsOptional()
  @IsIn(JOB_TYPES)
  type?: string;

  @ApiPropertyOptional({ enum: MEDIUMS, description: 'Taught in this medium.' })
  @IsOptional()
  @IsIn(MEDIUMS)
  medium?: string;

  @ApiPropertyOptional({ enum: CAMPUS_KINDS })
  @IsOptional()
  @IsIn(CAMPUS_KINDS)
  campus?: string;

  @ApiPropertyOptional({ enum: SCHOOL_PUPILS })
  @IsOptional()
  @IsIn(SCHOOL_PUPILS)
  pupils?: string;

  @ApiPropertyOptional({ enum: PERK_KEYS, description: 'Offers this perk.' })
  @IsOptional()
  @IsIn(PERK_KEYS)
  perk?: string;

  @ApiPropertyOptional({ enum: POSTED_WITHIN, description: 'Published within this many days.' })
  @IsOptional()
  @IsIn(POSTED_WITHIN)
  posted?: string;

  @ApiPropertyOptional({ enum: ['true'], description: 'Urgent postings only.' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value))
  @IsIn([true])
  urgent?: boolean;

  @ApiPropertyOptional({ description: 'Monthly rupees: jobs whose band reaches at least this.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  minSalary?: number;

  @ApiPropertyOptional({ enum: SORTS })
  @IsOptional()
  @IsIn(SORTS)
  sort?: string;

  @ApiPropertyOptional({ description: 'Opaque: nextCursor from the page before.' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,100}$/)
  cursor?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class SlugParams {
  @ApiProperty({ example: 'pgt-physics-greenwood-3f9a1c' })
  @Matches(SLUG)
  @MaxLength(120)
  slug!: string;
}

export class CrestDto {
  @ApiProperty() initials!: string;
  @ApiProperty({ minimum: 0, maximum: 5 }) palette!: number;
}

export class SchoolRefDto {
  @ApiProperty() slug!: string;
  @ApiProperty() name!: string;
  @ApiProperty() city!: string;
  @ApiProperty() state!: string;
  @ApiProperty({ enum: BOARDS }) board!: string;
  @ApiProperty({ type: CrestDto }) crest!: CrestDto;
}

export class SalaryBandDto {
  @ApiProperty({ description: 'Whole rupees a month.' }) minMonthly!: number;
  @ApiProperty({ description: 'Whole rupees a month.' }) maxMonthly!: number;
}

export class ExperienceDto {
  @ApiProperty() minYears!: number;
  @ApiProperty({ type: Number, nullable: true }) maxYears!: number | null;
}

export class JobSummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: ROLES }) role!: string;
  @ApiProperty({ enum: ROLE_FAMILIES }) family!: string;
  @ApiProperty({ type: String, nullable: true }) subject!: string | null;
  @ApiProperty({ type: String, nullable: true }) level!: string | null;
  @ApiProperty({ type: SchoolRefDto }) school!: SchoolRefDto;
  @ApiProperty({ enum: JOB_TYPES }) type!: string;
  @ApiProperty({ type: SalaryBandDto }) salary!: SalaryBandDto;
  @ApiProperty({ type: ExperienceDto }) experience!: ExperienceDto;
  @ApiProperty() openings!: number;
  @ApiProperty() postedAt!: string;
  @ApiProperty({ type: String, nullable: true }) closesAt!: string | null;
  @ApiProperty({ type: [String] }) perks!: string[];
  @ApiProperty() urgent!: boolean;
  @ApiProperty({ enum: MEDIUMS, isArray: true }) mediums!: string[];
  @ApiProperty({ enum: TRAINING_KINDS, isArray: true, description: 'Teacher training or tests the job asks for.' }) requiredTraining!: string[];
  @ApiProperty({ enum: CAMPUS_KINDS }) campus!: string;
  @ApiProperty({ enum: SCHOOL_PUPILS }) pupils!: string;
  @ApiProperty({ enum: PERK_KEYS, isArray: true }) perkKeys!: string[];
}

export class ApplyQuestionDto {
  @ApiProperty()
  @Matches(/^[A-Za-z0-9_-]{1,40}$/)
  id!: string;

  @ApiProperty()
  @IsString()
  @Length(1, 200)
  label!: string;

  @ApiProperty({ enum: ['text', 'choice'] })
  @IsIn(['text', 'choice'])
  kind!: 'text' | 'choice';

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  options?: string[];

  @ApiProperty()
  @IsBoolean()
  required!: boolean;
}

export class JobDto extends JobSummaryDto {
  @ApiProperty() summary!: string;
  @ApiProperty({ type: [String] }) about!: string[];
  @ApiProperty({ type: [String] }) responsibilities!: string[];
  @ApiProperty({ type: [String] }) requirements!: string[];
  @ApiProperty({ type: [String] }) benefits!: string[];
  @ApiProperty() hours!: string;
  @ApiProperty() startDate!: string;
  @ApiProperty({ type: [ApplyQuestionDto] }) questions!: ApplyQuestionDto[];
}

export class FacetDto {
  @ApiProperty() value!: string;
  @ApiProperty() count!: number;
}

export class SalaryRangeDto {
  @ApiProperty() min!: number;
  @ApiProperty() max!: number;
}

export class JobFacetsDto {
  @ApiProperty({ type: [FacetDto] }) role!: FacetDto[];
  @ApiProperty({ type: [FacetDto] }) subject!: FacetDto[];
  @ApiProperty({ type: [FacetDto] }) board!: FacetDto[];
  @ApiProperty({ type: [FacetDto] }) city!: FacetDto[];
  @ApiProperty({ type: [FacetDto] }) experience!: FacetDto[];
  @ApiProperty({ type: [FacetDto] }) type!: FacetDto[];
  @ApiProperty({ type: [FacetDto] }) medium!: FacetDto[];
  @ApiProperty({ type: [FacetDto] }) campus!: FacetDto[];
  @ApiProperty({ type: [FacetDto] }) pupils!: FacetDto[];
  @ApiProperty({ type: [FacetDto] }) perk!: FacetDto[];
  @ApiProperty({ type: [FacetDto], description: 'Value is 1, 7 or 30 days.' }) posted!: FacetDto[];
  @ApiProperty({ description: 'Urgent jobs, every other filter applied.' }) urgent!: number;
  @ApiProperty({ type: SalaryRangeDto }) salary!: SalaryRangeDto;
}

export class JobPageDto {
  @ApiProperty({ type: [JobSummaryDto] }) items!: JobSummaryDto[];
  @ApiProperty() total!: number;
  @ApiProperty({ type: JobFacetsDto }) facets!: JobFacetsDto;
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}

export class SchoolFactDto {
  @ApiProperty()
  @IsString()
  @Length(1, 60)
  label!: string;

  @ApiProperty()
  @IsString()
  @Length(1, 120)
  value!: string;
}

export class SchoolDto extends SchoolRefDto {
  @ApiProperty() tagline!: string;
  @ApiProperty({ type: [String] }) about!: string[];
  @ApiProperty({ type: Number, nullable: true }) founded!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'As the school states it.' }) students!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'As the school states it.' }) staff!: number | null;
  @ApiProperty() classes!: string;
  @ApiProperty() address!: string;
  @ApiProperty({ type: [SchoolFactDto] }) facts!: SchoolFactDto[];
  @ApiProperty({ type: [JobSummaryDto] }) jobs!: JobSummaryDto[];
}

export class SchoolListItemDto extends SchoolRefDto {
  @ApiProperty() openJobs!: number;
}

export class SchoolListDto {
  @ApiProperty({ type: [SchoolListItemDto] }) items!: SchoolListItemDto[];
}

export class CareersStatsDto {
  @ApiProperty() openJobs!: number;
  @ApiProperty() schools!: number;
  @ApiProperty() cities!: number;
  @ApiProperty() newThisWeek!: number;
}

// ------------------------------------------------------------------ sign-in

export class CareersCodeDto {
  @ApiProperty({ example: '+919876543210' })
  @Matches(PHONE)
  phone!: string;
}

export class CareersSignInDto extends CareersCodeDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  code!: string;

  @ApiProperty({
    description: 'The candidate’s own word that they are 18 or older. Anything but true is refused (422) before the code is spent.',
  })
  @IsDefined({ message: 'adultConfirmed is required: only adults sign up.' })
  @IsBoolean()
  adultConfirmed!: boolean;
}

export class CareersFirebaseSignInDto {
  @ApiProperty({ description: 'A Firebase ID token from the browser.' })
  @IsString()
  @Length(1, 4096)
  idToken!: string;

  @ApiProperty({ description: 'As for a phone code.' })
  @IsDefined({ message: 'adultConfirmed is required: only adults sign up.' })
  @IsBoolean()
  adultConfirmed!: boolean;
}

/** The ways into the careers site (S4-PUB-37): no email link, as the owner asked. */
export class CareersSignInMethodsDto {
  @ApiProperty({ description: 'A one-time code to a phone. Always.' })
  phone!: boolean;

  @ApiProperty({ description: 'Continue with Google, through Firebase. Off until FIREBASE_PROJECT_ID is set.' })
  google!: boolean;

  @ApiProperty({
    description:
      'Email and password, through Firebase, on the address Firebase has verified: a new account confirms it first. Off until FIREBASE_PROJECT_ID is set.',
  })
  password!: boolean;
}

export class CareersSignInResultDto {
  @ApiProperty() accessToken!: string;
  @ApiProperty() refreshToken!: string;
  @ApiProperty() expiresIn!: number;
  @ApiProperty({ description: 'This proof opened a new account.' }) created!: boolean;
}

// ------------------------------------------------- a profile in entries (S4-API-58)

export class EducationEntryDto {
  @ApiProperty({ enum: EDUCATION_LEVELS })
  @IsIn(EDUCATION_LEVELS)
  level!: string;

  @ApiProperty({ description: 'B.Sc., M.A., Class 12' })
  @trimmed()
  @IsString()
  @Length(1, 80)
  degree!: string;

  @ApiProperty({ description: 'Physics; empty where it does not apply.' })
  @trimmed()
  @IsString()
  @MaxLength(80)
  specialisation!: string;

  @ApiProperty()
  @trimmed()
  @IsString()
  @MaxLength(120)
  institution!: string;

  @ApiProperty({ description: 'The university or board that awarded it.' })
  @trimmed()
  @IsString()
  @MaxLength(120)
  university!: string;

  @ApiProperty({ type: Number, nullable: true, description: 'The year it was completed; null while pursuing.' })
  @IsOptional()
  @IsInt()
  @Min(1950)
  @Max(2100)
  year!: number | null;

  @ApiProperty()
  @IsBoolean()
  pursuing!: boolean;

  @ApiProperty({ description: '78% or 8.2 CGPA, as written on the marksheet.' })
  @trimmed()
  @IsString()
  @MaxLength(20)
  score!: string;

  @ApiProperty({ enum: STUDY_MODES, nullable: true })
  @IsOptional()
  @IsIn(STUDY_MODES)
  mode!: string | null;
}

export class TrainingEntryDto {
  @ApiProperty({ enum: TRAINING_KINDS })
  @IsIn(TRAINING_KINDS)
  kind!: string;

  @ApiProperty({ description: 'Required for a state TET (which state and paper) and for other.' })
  @trimmed()
  @IsString()
  @MaxLength(80)
  name!: string;

  @ApiProperty()
  @trimmed()
  @IsString()
  @MaxLength(120)
  institution!: string;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1950)
  @Max(2100)
  year!: number | null;

  @ApiProperty()
  @IsBoolean()
  pursuing!: boolean;

  @ApiProperty({ description: 'A score or percentile, as the certificate states it.' })
  @trimmed()
  @IsString()
  @MaxLength(20)
  score!: string;

  @ApiProperty({ type: String, nullable: true, description: 'YYYY-MM, for a certificate that lapses.' })
  @IsOptional()
  @Matches(MONTH)
  validUntil!: string | null;
}

export class ExperienceEntryDto {
  @ApiProperty({ description: 'The school or organisation.' })
  @trimmed()
  @IsString()
  @Length(1, 120)
  school!: string;

  @ApiProperty()
  @trimmed()
  @IsString()
  @MaxLength(60)
  city!: string;

  @ApiProperty({ description: 'The designation as the school called it: PGT Physics, Head of Science.' })
  @trimmed()
  @IsString()
  @Length(1, 80)
  title!: string;

  @ApiProperty({ enum: ROLES, nullable: true, description: 'The nearest role on the board, for filtering.' })
  @IsOptional()
  @IsIn(ROLES)
  role!: string | null;

  @ApiProperty({ enum: JOB_TYPES })
  @IsIn(JOB_TYPES)
  type!: string;

  @ApiProperty({ type: [String], enum: BOARDS })
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(BOARDS, { each: true })
  boards!: string[];

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  subjects!: string[];

  @ApiProperty({ description: 'Classes 9-12' })
  @trimmed()
  @IsString()
  @MaxLength(60)
  classes!: string;

  @ApiProperty({ description: 'YYYY-MM' })
  @Matches(MONTH)
  from!: string;

  @ApiProperty({ type: String, nullable: true, description: 'YYYY-MM; null for the current job.' })
  @IsOptional()
  @Matches(MONTH)
  to!: string | null;

  @ApiProperty({ description: 'At most one entry is current.' })
  @IsBoolean()
  current!: boolean;
}

export class CareersPreferencesDto {
  @ApiProperty({ type: [String], enum: ROLES })
  @IsArray()
  @ArrayMaxSize(6)
  @IsIn(ROLES, { each: true })
  roles!: string[];

  @ApiProperty({ type: [String], enum: JOB_TYPES })
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(JOB_TYPES, { each: true })
  jobTypes!: string[];

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  cities!: string[];

  @ApiProperty()
  @IsBoolean()
  willingToRelocate!: boolean;
}

// ------------------------------------------------------------ the candidate

export class CandidatePhotoDto {
  @ApiProperty({ description: 'Changes when the photo does: a cache key for the image.' }) updatedAt!: string;
}

export class ResumeDto {
  @ApiProperty() fileName!: string;
  @ApiProperty() sizeBytes!: number;
  @ApiProperty() uploadedAt!: string;
}

export class CandidateDto {
  @ApiProperty({ format: 'uuid', description: 'The account’s id: a profile may not have been saved yet.' }) id!: string;
  @ApiProperty({ description: 'Empty until the candidate says it.' }) fullName!: string;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty() headline!: string;
  @ApiProperty() city!: string;
  @ApiProperty() experienceYears!: number;
  @ApiProperty({ type: [String] }) subjects!: string[];
  @ApiProperty({ type: [String], enum: BOARDS }) boards!: string[];
  @ApiProperty({ type: [String] }) qualifications!: string[];
  @ApiProperty() about!: string;
  @ApiProperty({ type: Number, nullable: true }) expectedMonthly!: number | null;
  @ApiProperty() noticeDays!: number;
  @ApiProperty({ type: [EducationEntryDto] }) education!: EducationEntryDto[];
  @ApiProperty({ type: [TrainingEntryDto] }) training!: TrainingEntryDto[];
  @ApiProperty({ type: [ExperienceEntryDto] }) experience!: ExperienceEntryDto[];
  @ApiProperty({ enum: GENDERS, nullable: true }) gender!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'YYYY-MM-DD' }) dateOfBirth!: string | null;
  @ApiProperty({ type: [String] }) languages!: string[];
  @ApiProperty({ type: [String] }) skills!: string[];
  @ApiProperty({ type: CareersPreferencesDto }) preferences!: CareersPreferencesDto;
  @ApiProperty({ type: Number, nullable: true }) currentMonthly!: number | null;
  @ApiProperty({ type: String, nullable: true, description: 'Derived from the current job.' }) currentSchool!: string | null;
  @ApiProperty({ type: String, nullable: true }) currentTitle!: string | null;
  @ApiProperty({ enum: EDUCATION_LEVELS, nullable: true, description: 'Derived from the education entries.' }) highestEducation!: string | null;
  @ApiProperty({ type: [String], enum: TRAINING_KINDS, description: 'Completed training and tests, derived.' }) trainingKinds!: string[];
  @ApiProperty({ type: ResumeDto, nullable: true }) resume!: ResumeDto | null;
  @ApiProperty({ type: CandidatePhotoDto, nullable: true, description: 'Read from GET /v1/careers/me/photo.' }) photo!: CandidatePhotoDto | null;
}

export class SaveProfileDto {
  @ApiProperty()
  @trimmed()
  @IsString()
  @Length(1, 120)
  fullName!: string;

  @ApiProperty()
  @trimmed()
  @IsString()
  @MaxLength(140)
  headline!: string;

  @ApiProperty()
  @trimmed()
  @IsString()
  @MaxLength(60)
  city!: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  subjects!: string[];

  @ApiProperty({ type: [String], enum: BOARDS })
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(BOARDS, { each: true })
  boards!: string[];

  @ApiProperty({ type: [EducationEntryDto] })
  @IsArray()
  @ArrayMaxSize(15)
  @ValidateNested({ each: true })
  @Type(() => EducationEntryDto)
  education!: EducationEntryDto[];

  @ApiProperty({ type: [TrainingEntryDto] })
  @IsArray()
  @ArrayMaxSize(15)
  @ValidateNested({ each: true })
  @Type(() => TrainingEntryDto)
  training!: TrainingEntryDto[];

  @ApiProperty({ type: [ExperienceEntryDto], description: 'Years of experience are counted from these.' })
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ExperienceEntryDto)
  experience!: ExperienceEntryDto[];

  @ApiProperty({ enum: GENDERS, nullable: true, description: 'Optional.' })
  @IsOptional()
  @IsIn(GENDERS)
  gender!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Optional. YYYY-MM-DD, at least 18 years ago.' })
  @IsOptional()
  @Matches(/^(19[4-9][0-9]|20[0-9]{2})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/)
  dateOfBirth!: string | null;

  @ApiProperty({ type: [String], description: 'Languages the candidate can teach in.' })
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(1, 40, { each: true })
  languages!: string[];

  @ApiProperty({ type: [String], description: 'Smart class, lab handling, Olympiad coaching.' })
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  skills!: string[];

  @ApiProperty({ type: CareersPreferencesDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => CareersPreferencesDto)
  preferences!: CareersPreferencesDto;

  @ApiProperty({ type: Number, nullable: true, description: 'Optional; only schools applied to see it.' })
  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(1_000_000)
  currentMonthly!: number | null;

  @ApiProperty()
  @IsString()
  @MaxLength(2000)
  about!: string;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(5000)
  @Max(1_000_000)
  expectedMonthly!: number | null;

  @ApiProperty({ minimum: 0, maximum: 180 })
  @IsInt()
  @Min(0)
  @Max(180)
  noticeDays!: number;
}

export class ApplyDto {
  @ApiProperty()
  @IsString()
  @MaxLength(2000)
  coverNote!: string;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(5000)
  @Max(1_000_000)
  expectedMonthly!: number | null;

  @ApiProperty({ minimum: 0, maximum: 180 })
  @IsInt()
  @Min(0)
  @Max(180)
  noticeDays!: number;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' }, description: 'By question id.' })
  @IsObject()
  answers!: Record<string, string>;

  @ApiProperty({ description: 'The same key twice is one application.' })
  @Matches(/^[A-Za-z0-9-]{8,100}$/)
  idempotencyKey!: string;
}

export const APPLICATION_STATUSES = ['submitted', 'viewed', 'shortlisted', 'interview', 'offered', 'hired', 'not_selected', 'withdrawn'] as const;

export class ApplicationStepDto {
  @ApiProperty({ enum: APPLICATION_STATUSES }) status!: string;
  @ApiProperty() at!: string;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
}

export class ApplicationDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: JobSummaryDto, description: 'The job as it was when they applied.' }) job!: JobSummaryDto;
  @ApiProperty({ enum: APPLICATION_STATUSES }) status!: string;
  @ApiProperty() submittedAt!: string;
  @ApiProperty({ type: [ApplicationStepDto] }) timeline!: ApplicationStepDto[];
  @ApiProperty({ type: String, nullable: true }) interviewAt!: string | null;
  @ApiProperty() coverNote!: string;
  @ApiProperty({ type: String, nullable: true, description: 'When Realtime Schools took the job off the network while this application was live (S4-API-54). The school still has it.' })
  postingRemovedAt!: string | null;
  @ApiPropertyOptional({ description: 'This key had already made this application.' }) replayed?: boolean;
}

export class ApplicationListDto {
  @ApiProperty({ type: [ApplicationDto] }) items!: ApplicationDto[];
}

export class IdParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;
}

// --------------------------------------------------------------- the school

export class SavePostingDto {
  @ApiProperty({ format: 'uuid', description: 'The campus the job is at.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty()
  @trimmed()
  @IsString()
  @Length(1, 140)
  title!: string;

  @ApiProperty({ enum: ROLES })
  @IsIn(ROLES)
  role!: string;

  @ApiProperty({ enum: ROLE_FAMILIES })
  @IsIn(ROLE_FAMILIES)
  family!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  subject?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  level?: string | null;

  @ApiProperty({ enum: JOB_TYPES })
  @IsIn(JOB_TYPES)
  type!: string;

  @ApiProperty({ description: 'Whole rupees a month. Required: every salary is on show.' })
  @IsInt()
  @Min(5000)
  @Max(1_000_000)
  salaryMin!: number;

  @ApiProperty({ description: 'Whole rupees a month. At least salaryMin.' })
  @IsInt()
  @Min(5000)
  @Max(1_000_000)
  salaryMax!: number;

  @ApiProperty({ minimum: 0, maximum: 50 })
  @IsInt()
  @Min(0)
  @Max(50)
  experienceMin!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  experienceMax?: number | null;

  @ApiProperty({ minimum: 1, maximum: 500 })
  @IsInt()
  @Min(1)
  @Max(500)
  openings!: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @Length(1, 40, { each: true })
  perks?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  urgent?: boolean;

  @ApiPropertyOptional({ enum: MEDIUMS, isArray: true, default: ['english'] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @IsIn(MEDIUMS, { each: true })
  mediums?: string[];

  @ApiPropertyOptional({ enum: TRAINING_KINDS, isArray: true, default: [] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(TRAINING_KINDS.length)
  @IsIn(TRAINING_KINDS, { each: true })
  requiredTraining?: string[];

  @ApiPropertyOptional({ enum: CAMPUS_KINDS, default: 'day' })
  @IsOptional()
  @IsIn(CAMPUS_KINDS)
  campus?: string;

  @ApiPropertyOptional({ enum: SCHOOL_PUPILS, default: 'co_ed' })
  @IsOptional()
  @IsIn(SCHOOL_PUPILS)
  pupils?: string;

  @ApiPropertyOptional({ enum: PERK_KEYS, isArray: true, default: [] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(PERK_KEYS.length)
  @IsIn(PERK_KEYS, { each: true })
  perkKeys?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  summary?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(1000, { each: true })
  about?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  responsibilities?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  requirements?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  benefits?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  hours?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  startDate?: string;

  @ApiPropertyOptional({ type: [ApplyQuestionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ApplyQuestionDto)
  questions?: ApplyQuestionDto[];

  @ApiPropertyOptional({ type: String, nullable: true, description: 'After this moment it leaves the board and takes no more applications.' })
  @IsOptional()
  @IsDateString()
  closesAt?: string | null;
}

export class PublishPostingDto {
  @ApiPropertyOptional({
    type: String,
    description: 'A new closing date, in the future. Needed to reopen a posting whose closing date has passed (S4-API-54); otherwise the one it has stays.',
  })
  @IsOptional()
  @IsDateString()
  closesAt?: string;
}

export class PostingTakenDownDto {
  @ApiProperty() at!: string;
  @ApiProperty({ description: 'Why, in the words Realtime Schools wrote for the school.' }) reason!: string;
}

export class PostingDto extends JobDto {
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ enum: ['draft', 'published', 'closed'], description: 'A posting Realtime Schools took down reads closed here, with takenDown set.' }) status!: string;
  @ApiProperty({ description: 'Applications, withdrawn ones not counted.' }) applicants!: number;
  @ApiProperty({ type: PostingTakenDownDto, nullable: true, description: 'Set once Realtime Schools has taken it down. It then does not change, and cannot be reopened.' })
  takenDown!: PostingTakenDownDto | null;
}

export class PostingListDto {
  @ApiProperty({ type: [PostingDto] }) items!: PostingDto[];
}

export const SCHOOL_MOVES = ['shortlisted', 'interview', 'offered', 'hired', 'not_selected'] as const;

export class MoveApplicationDto {
  @ApiProperty({ enum: SCHOOL_MOVES })
  @IsIn(SCHOOL_MOVES)
  status!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The candidate reads this on their timeline.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Required when the status is interview.' })
  @IsOptional()
  @IsDateString()
  interviewAt?: string | null;
}

export class FitDto {
  @ApiProperty({ minimum: 0, maximum: 100 }) score!: number;
  @ApiProperty({ enum: FIT_KEYS, isArray: true }) met!: string[];
  @ApiProperty({ enum: FIT_KEYS, isArray: true }) missed!: string[];
}

export class ApplicantDto {
  @ApiProperty({ format: 'uuid', description: 'The application’s id. A school is given no candidate id.' }) id!: string;
  @ApiProperty({ format: 'uuid' }) postingId!: string;
  @ApiProperty({ enum: APPLICATION_STATUSES }) status!: string;
  @ApiProperty() submittedAt!: string;
  @ApiProperty({ type: String, nullable: true }) interviewAt!: string | null;
  @ApiProperty() fullName!: string;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty() headline!: string;
  @ApiProperty() city!: string;
  @ApiProperty() experienceYears!: number;
  @ApiProperty({ type: [String] }) subjects!: string[];
  @ApiProperty({ type: [String] }) boards!: string[];
  @ApiProperty({ type: [String] }) qualifications!: string[];
  @ApiProperty() about!: string;
  @ApiProperty() coverNote!: string;
  @ApiProperty({ type: Number, nullable: true }) expectedMonthly!: number | null;
  @ApiProperty() noticeDays!: number;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } }) answers!: Record<string, string>;
  @ApiProperty({ type: [EducationEntryDto], description: 'Empty on an application sent before S4-API-58; qualifications holds its text.' }) education!: EducationEntryDto[];
  @ApiProperty({ type: [TrainingEntryDto] }) training!: TrainingEntryDto[];
  @ApiProperty({ type: [ExperienceEntryDto] }) experience!: ExperienceEntryDto[];
  @ApiProperty({ enum: GENDERS, nullable: true, description: 'Shown, never a filter.' }) gender!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Shown, never a filter.' }) dateOfBirth!: string | null;
  @ApiProperty({ type: [String] }) languages!: string[];
  @ApiProperty({ type: [String] }) skills!: string[];
  @ApiProperty({ type: [String] }) preferredCities!: string[];
  @ApiProperty() willingToRelocate!: boolean;
  @ApiProperty({ type: Number, nullable: true }) currentMonthly!: number | null;
  @ApiProperty({ type: String, nullable: true }) currentSchool!: string | null;
  @ApiProperty({ type: String, nullable: true }) currentTitle!: string | null;
  @ApiProperty({ enum: EDUCATION_LEVELS, nullable: true }) highestEducation!: string | null;
  @ApiProperty({ type: [String], enum: TRAINING_KINDS }) trainingKinds!: string[];
  @ApiProperty({ type: String, nullable: true }) resumeFileName!: string | null;
  @ApiProperty({ description: 'A photo came with it: GET /v1/careers/applications/{id}/photo.' }) hasPhoto!: boolean;
  @ApiProperty({ type: [ApplicationStepDto] }) timeline!: ApplicationStepDto[];
  @ApiProperty({ type: () => FitDto, description: 'How well this application meets the posting (S4-API-60).' }) fit!: FitDto;
}

export class ApplicantFacetsDto {
  @ApiProperty({ type: [FacetDto] }) status!: FacetDto[];
  @ApiProperty({ type: [FacetDto] }) training!: FacetDto[];
  @ApiProperty({ type: [FacetDto], description: 'bachelor, master, mphil, phd: each counts applicants at or above that level.' }) education!: FacetDto[];
  @ApiProperty({ description: 'Applicants who name a current school.' }) employed!: number;
  @ApiProperty({ description: 'Applicants whose expected pay is within the posting’s band, or unstated.' }) inBand!: number;
  @ApiProperty({ description: 'Applicants willing to relocate.' }) relocate!: number;
}

export class ApplicantListDto {
  @ApiProperty({ type: [ApplicantDto] }) items!: ApplicantDto[];
  @ApiProperty({ description: 'Every application to the posting, filters or not.' }) total!: number;
  @ApiProperty({ description: 'How many are left after the filters.' }) matching!: number;
  @ApiProperty({ type: ApplicantFacetsDto, description: 'Each counted with every other filter applied but its own.' }) facets!: ApplicantFacetsDto;
}

const BOOLEAN_WORD = ['true', 'false'] as const;

/** A repeated query key arrives as an array, a single one as a string. */
const listOf = () => Transform(({ value }: { value: unknown }) => (Array.isArray(value) ? value : value === undefined ? value : [value]));

/** Narrowing a posting's applicants (S4-API-60). Gender and age are not here, and the global whitelist refuses them. */
export class ApplicantQuery {
  @ApiPropertyOptional({ enum: APPLICATION_STATUSES })
  @IsOptional()
  @IsIn(APPLICATION_STATUSES)
  status?: string;

  @ApiPropertyOptional({ description: 'Words, all of which must appear in the name, headline, current school or current title.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  minYears?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  maxYears?: number;

  @ApiPropertyOptional({ enum: TRAINING_KINDS, isArray: true, description: 'Repeat it: the applicant must hold all of them.' })
  @IsOptional()
  @listOf()
  @IsArray()
  @ArrayMaxSize(TRAINING_KINDS.length)
  @IsIn(TRAINING_KINDS, { each: true })
  training?: string[];

  @ApiPropertyOptional({ enum: ['bachelor', 'master', 'mphil', 'phd'], description: 'At least this level.' })
  @IsOptional()
  @IsIn(['bachelor', 'master', 'mphil', 'phd'])
  education?: string;

  @ApiPropertyOptional({ enum: BOOLEAN_WORD, description: 'true: names a current school. false: does not.' })
  @IsOptional()
  @IsIn(BOOLEAN_WORD)
  employed?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 180, description: 'Days of notice, at most.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(180)
  maxNotice?: number;

  @ApiPropertyOptional({ enum: ['true'], description: 'Expected pay within the posting’s band, or not stated.' })
  @IsOptional()
  @IsIn(['true'])
  inBand?: string;

  @ApiPropertyOptional({ description: 'The applicant’s city or one they prefer.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  city?: string;

  @ApiPropertyOptional({ enum: ['true'] })
  @IsOptional()
  @IsIn(['true'])
  relocate?: string;

  @ApiPropertyOptional({ enum: BOARDS })
  @IsOptional()
  @IsIn(BOARDS)
  board?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  subject?: string;

  @ApiPropertyOptional({ enum: APPLICANT_SORTS, default: 'fit' })
  @IsOptional()
  @IsIn(APPLICANT_SORTS)
  sort?: string;
}

export class BulkMoveDto {
  @ApiProperty({ type: [String], format: 'uuid', minItems: 1, maxItems: 100, description: 'Applications of this posting.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  ids!: string[];

  @ApiProperty({ enum: SCHOOL_MOVES })
  @IsIn(SCHOOL_MOVES)
  status!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Each candidate reads this on their timeline.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Required when the status is interview.' })
  @IsOptional()
  @IsDateString()
  interviewAt?: string | null;
}

export class SkippedMoveDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ description: 'Why the database refused it.' }) reason!: string;
}

export class BulkMoveResultDto {
  @ApiProperty({ type: [ApplicantDto] }) moved!: ApplicantDto[];
  @ApiProperty({ type: [SkippedMoveDto], description: 'Hired and withdrawn applications do not move; they are skipped, not fatal.' }) skipped!: SkippedMoveDto[];
}

export class SaveSchoolProfileDto {
  @ApiProperty()
  @IsString()
  @MaxLength(160)
  tagline!: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(1000, { each: true })
  about!: string[];

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1700)
  @Max(2100)
  founded!: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'As the school states it; never counted from its records.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  students!: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'As the school states it; never counted from its records.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  staff!: number | null;

  @ApiProperty()
  @IsString()
  @MaxLength(60)
  classes!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(300)
  address!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(60)
  state!: string;

  @ApiProperty({ type: [SchoolFactDto] })
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SchoolFactDto)
  facts!: SchoolFactDto[];
}

export class SchoolProfileDto extends SaveSchoolProfileDto {}

// ---------------------------------------------------- a candidate's report (S4-PLT-04)

export const POSTING_REPORT_REASONS = ['misleading', 'fake_job', 'asks_for_money', 'discriminatory', 'inappropriate', 'other'] as const;
export const POSTING_REPORT_STATUSES = ['open', 'dismissed', 'actioned'] as const;

export class ReportPostingDto {
  @ApiProperty({ enum: POSTING_REPORT_REASONS })
  @IsIn(POSTING_REPORT_REASONS)
  reason!: (typeof POSTING_REPORT_REASONS)[number];

  @ApiPropertyOptional({ maxLength: 1000, description: 'What the candidate saw, in their words. Only Realtime Schools reads this.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

export class PostingReportReceivedDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: POSTING_REPORT_STATUSES }) status!: (typeof POSTING_REPORT_STATUSES)[number];
}

// ------------------------------------------------------- the platform (S4-PLT-04)

export const PLATFORM_POSTING_VIEWS = ['live', 'taken_down'] as const;
export const REPORT_OUTCOMES = ['dismissed', 'actioned'] as const;

class PlatformPageQuery {
  @ApiPropertyOptional({ description: 'Opaque: nextCursor from the page before.' })
  @IsOptional()
  @Matches(/^o[0-9]{1,6}$/)
  cursor?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class PlatformPostingQuery extends PlatformPageQuery {
  @ApiPropertyOptional({ enum: PLATFORM_POSTING_VIEWS, default: 'live', description: 'live is published and unexpired.' })
  @IsOptional()
  @IsIn(PLATFORM_POSTING_VIEWS)
  status?: (typeof PLATFORM_POSTING_VIEWS)[number];

  @ApiPropertyOptional({ description: 'Words, all of which must appear in the title, role, subject, school or city.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class PlatformReportQuery extends PlatformPageQuery {
  @ApiPropertyOptional({ enum: POSTING_REPORT_STATUSES, default: 'open' })
  @IsOptional()
  @IsIn(POSTING_REPORT_STATUSES)
  status?: (typeof POSTING_REPORT_STATUSES)[number];
}

export class PlatformPostingSchoolDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() name!: string;
  @ApiProperty() city!: string;
}

export class PlatformTakenDownDto extends PostingTakenDownDto {
  @ApiProperty({ description: 'The operator who took it down.' }) by!: string;
}

export class PlatformPostingDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: ROLES }) role!: string;
  @ApiProperty({ enum: ROLE_FAMILIES }) family!: string;
  @ApiProperty({ type: String, nullable: true }) subject!: string | null;
  @ApiProperty({ enum: JOB_TYPES }) type!: string;
  @ApiProperty({ type: SalaryBandDto }) salary!: SalaryBandDto;
  @ApiProperty() openings!: number;
  @ApiProperty({ enum: ['published', 'closed', 'taken_down'] }) status!: string;
  @ApiProperty({ type: PlatformPostingSchoolDto }) school!: PlatformPostingSchoolDto;
  @ApiProperty({ description: 'Applications, withdrawn ones not counted. Who applied is the school’s.' }) applicants!: number;
  @ApiProperty({ description: 'Candidates’ reports still open on this posting.' }) openReports!: number;
  @ApiProperty({ description: 'On the public board this moment: false while its school is off the network.' }) onBoard!: boolean;
  @ApiProperty() postedAt!: string;
  @ApiProperty({ type: String, nullable: true }) closesAt!: string | null;
  @ApiProperty({ type: PlatformTakenDownDto, nullable: true }) takenDown!: PlatformTakenDownDto | null;
}

export class PlatformPostingPageDto {
  @ApiProperty({ type: [PlatformPostingDto] }) items!: PlatformPostingDto[];
  @ApiProperty() total!: number;
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}

export class TakeDownPostingDto {
  @ApiProperty({ minLength: 3, maxLength: 500, description: 'Why. Those who hold careers at the school read these words, on the posting: name no candidate.' })
  @trimmed()
  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class PlatformReportPostingDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: ['published', 'closed', 'taken_down'] }) status!: string;
}

export class PlatformReportSchoolDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
}

export class PlatformReportDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: PlatformReportPostingDto }) posting!: PlatformReportPostingDto;
  @ApiProperty({ type: PlatformReportSchoolDto }) school!: PlatformReportSchoolDto;
  @ApiProperty({ enum: POSTING_REPORT_REASONS }) reason!: string;
  @ApiProperty({ type: String, nullable: true }) details!: string | null;
  @ApiProperty({ enum: POSTING_REPORT_STATUSES }) status!: string;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ type: String, nullable: true }) decidedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) decidedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) decisionNote!: string | null;
}

export class PlatformReportPageDto {
  @ApiProperty({ type: [PlatformReportDto] }) items!: PlatformReportDto[];
  @ApiProperty() total!: number;
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}

export class CloseReportDto {
  @ApiProperty({ enum: REPORT_OUTCOMES, description: 'dismissed: not borne out. actioned: the posting has been taken down, by the take-down route.' })
  @IsIn(REPORT_OUTCOMES)
  outcome!: (typeof REPORT_OUTCOMES)[number];

  @ApiProperty({ minLength: 3, maxLength: 1000, description: 'Why. Recorded in the audit trail; the school does not see it.' })
  @trimmed()
  @IsString()
  @Length(3, 1000)
  note!: string;
}
