import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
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
import { BOARDS, EXPERIENCE_BANDS, JOB_TYPES, ROLE_FAMILIES, ROLES, SORTS } from './careers-board';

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

export class CareersSignInResultDto {
  @ApiProperty() accessToken!: string;
  @ApiProperty() refreshToken!: string;
  @ApiProperty() expiresIn!: number;
  @ApiProperty({ description: 'This proof opened a new account.' }) created!: boolean;
}

// ------------------------------------------------------------ the candidate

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
  @ApiProperty({ type: ResumeDto, nullable: true }) resume!: ResumeDto | null;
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

  @ApiProperty({ minimum: 0, maximum: 50 })
  @IsInt()
  @Min(0)
  @Max(50)
  experienceYears!: number;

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

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 120, { each: true })
  qualifications!: string[];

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

export class PostingDto extends JobDto {
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ enum: ['draft', 'published', 'closed'] }) status!: string;
  @ApiProperty({ description: 'Applications, withdrawn ones not counted.' }) applicants!: number;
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
  @ApiProperty({ type: String, nullable: true }) resumeFileName!: string | null;
  @ApiProperty({ type: [ApplicationStepDto] }) timeline!: ApplicationStepDto[];
}

export class ApplicantListDto {
  @ApiProperty({ type: [ApplicantDto] }) items!: ApplicantDto[];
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
