import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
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

/**
 * Staff, payroll and leave.
 *
 * Money in paise as an integer, everywhere, for the same reason the finance
 * endpoints do it: a rupee float is a rounding argument with somebody's
 * salary.
 */

/**
 * What a payslip line may be made of.
 *
 * A form that asks for a componentId has to be able to offer the list, and
 * nothing returned it - so the console could open a payroll run and never
 * put anybody on it. `statutory` travels because the screen groups
 * Provident Fund and professional tax apart from voluntary deductions, and
 * that flag is on the row rather than in a list of keys in TypeScript.
 */
export class SalaryComponent {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'basic' })
  key!: string;

  @ApiProperty({ example: 'Basic' })
  name!: string;

  @ApiProperty({ enum: ['earning', 'deduction'], example: 'earning' })
  kind!: string;

  @ApiProperty({ example: false })
  statutory!: boolean;
}

/** The kinds of leave a school grants, for the form that asks for one. */
export class LeaveType {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'casual' })
  key!: string;

  @ApiProperty({ example: 'Casual leave' })
  name!: string;

  @ApiProperty({
    example: false,
    description:
      'Whether a day of it counts as loss of pay. The screen says so beside the name, ' +
      'because somebody applying for leave without pay should read that before they ' +
      'apply and not on the payslip.',
  })
  unpaid!: boolean;

  @ApiPropertyOptional({
    nullable: true,
    example: 12,
    description: 'Days granted a year. Null is uncapped, which sick leave often is.',
  })
  annualDays!: number | null;
}

/**
 * What somebody is paid, per component, over a period.
 *
 * The structure a payroll run drafts from. Dated because a raise must
 * not rewrite last month's payroll: ending one line and starting
 * another is how a rise is recorded, and it is what lets a run be
 * re-drafted for an old month and produce what it produced at the time.
 */
export class SalaryLine {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  componentId!: string;

  @ApiProperty({ example: 'basic' })
  component!: string;

  @ApiProperty({ example: 'Basic pay' })
  label!: string;

  @ApiProperty({ enum: ['earning', 'deduction'] })
  kind!: string;

  @ApiProperty({ example: 4000000, description: 'Paise, always positive.' })
  amountPaise!: number;

  @ApiProperty({ example: '₹40,000' })
  amount!: string;

  @ApiProperty({ example: '2026-04-01' })
  effectiveFrom!: string;

  @ApiPropertyOptional({ nullable: true, description: 'Null while it is the current figure.' })
  effectiveTo!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Annual increment, 10%' })
  note!: string | null;

  @ApiProperty({ example: true, description: 'Whether it applies today.' })
  current!: boolean;
}

export class SetSalaryLine {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  componentId!: string;

  @ApiProperty({ example: 4000000, description: 'Paise, always positive - the component’s kind decides the sign.' })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  amountPaise!: number;

  @ApiProperty({ example: '2026-04-01', description: 'Truncated to a date.' })
  @IsISO8601()
  effectiveFrom!: string;

  @ApiPropertyOptional({
    example: '2027-03-31',
    description:
      'Omitted means it is the current figure. Set it to record that a component ' +
      'stopped - which is not the same as deleting the line, because the months it ' +
      'covered still have to reconcile.',
  })
  @IsOptional()
  @IsISO8601()
  effectiveTo?: string;

  @ApiPropertyOptional({ example: 'Annual increment, 10%' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** What the register may be ordered by: a closed list, because it reaches an ORDER BY. */
export const STAFF_SORTS = ['name', 'employeeNo', 'designation', 'department', 'category', 'joinedOn', 'status'] as const;

export class StaffQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: ['active', 'on_leave', 'suspended', 'left'] })
  @IsOptional()
  @IsIn(['active', 'on_leave', 'suspended', 'left'])
  status?: string;

  @ApiPropertyOptional({ description: 'Name, employee number, phone or email.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ example: 'teaching', description: 'teaching, administration, support or transport.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @ApiPropertyOptional({ example: 'Science', description: 'As the register holds it; case does not matter.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  department?: string;

  @ApiPropertyOptional({ example: 'Teacher', description: 'As the register holds it; case does not matter.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  designation?: string;

  @ApiPropertyOptional({ description: 'true: only people who can sign in; false: only those who cannot.' })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : value === true || value === 'true'))
  @IsBoolean()
  hasLogin?: boolean;

  @ApiPropertyOptional({
    enum: STAFF_SORTS,
    description: 'Ordered by the database, so page two follows page one. Name when left out.',
  })
  @IsOptional()
  @IsIn(STAFF_SORTS)
  sort?: (typeof STAFF_SORTS)[number];

  @ApiPropertyOptional({ description: 'Descending.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  desc?: boolean;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 25, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  // The caller picks the number; the database pays for it.
  @Max(200)
  pageSize?: number;
}

export class StaffMember {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'EMP-0041' })
  employeeNo!: string;

  @ApiProperty({ example: 'Meera Iyer' })
  fullName!: string;

  @ApiPropertyOptional({ nullable: true, example: 'teaching' })
  category!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Senior Teacher' })
  designation!: string | null;

  @ApiProperty({ example: 'active' })
  status!: string;

  @ApiProperty({ example: '2020-06-01' })
  joinedOn!: string;

  @ApiPropertyOptional({ nullable: true })
  leftOn!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Science' })
  department!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '+919876543210' })
  phone!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'meera@school.example' })
  email!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Why somebody is on leave or has left, in the school’s words.',
  })
  statusNote!: string | null;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({
    example: false,
    description:
      'Whether this person has a login. Most support staff do not, and the register ' +
      'says so rather than implying an account that was never created.',
  })
  hasLogin!: boolean;

  @ApiPropertyOptional({
    nullable: true,
    example: '+919876543210',
    description:
      'The phone their login signs in to the teacher app with. Null with no login, or a ' +
      'login that has only an email - set it with PUT /v1/staff/{id}/login-phone.',
  })
  loginPhone!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'female', description: 'A value of the school’s Gender list.' })
  gender!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '1988-04-12' })
  dateOfBirth!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'o_pos', description: 'A value of the school’s Blood group list.' })
  bloodGroup!: string | null;

  @ApiPropertyOptional({ nullable: true })
  fatherOrSpouseName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  address!: string | null;

  @ApiPropertyOptional({ nullable: true })
  altPhone!: string | null;

  @ApiPropertyOptional({ nullable: true })
  emergencyName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  emergencyPhone!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Permanent', description: 'A label of the school’s Employment type list.' })
  employmentType!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'M.Sc., B.Ed.' })
  qualification!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Physics' })
  specialization!: string | null;

  @ApiPropertyOptional({ nullable: true, type: Number, example: 6.5, description: 'Years of experience before joining.' })
  experienceYears!: number | null;

  @ApiPropertyOptional({ nullable: true, example: 'ABCDE1234F' })
  pan!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '4321',
    description: 'The last four digits of Aadhaar. The full number is never stored.',
  })
  aadhaarLast4!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '100200300400', description: 'Universal Account Number (EPF).' })
  uan!: string | null;

  @ApiProperty({ description: 'Whether a photograph is on the record: GET /v1/staff/{id}/photo.' })
  hasPhoto!: boolean;

  @ApiPropertyOptional({ nullable: true, description: 'When the photograph last changed: a cache key for the image.' })
  photoUpdatedAt!: string | null;
}

export class StaffPage {
  @ApiProperty({ type: [StaffMember] })
  items!: StaffMember[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 25 })
  pageSize!: number;

  @ApiProperty({ example: 63 })
  total!: number;
}

export class PayslipLine {
  @ApiProperty({ example: 'basic' })
  component!: string;

  @ApiProperty({ example: 'Basic' })
  label!: string;

  @ApiProperty({ enum: ['earning', 'deduction'] })
  kind!: string;

  @ApiProperty({
    example: 4000000,
    description:
      'Always positive. Whether it adds or subtracts is the component’s kind - a ' +
      'signed amount means every reader has to remember which way round Provident Fund ' +
      'goes, and one of them gets it backwards in a year-end return.',
  })
  amountPaise!: number;

  @ApiProperty({ example: false })
  statutory!: boolean;
}

export class Payslip {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  staffId!: string;

  @ApiProperty({ example: 'Meera Iyer' })
  staffName!: string;

  @ApiProperty({ example: 4000000 })
  grossPaise!: number;

  @ApiProperty({ example: 480000 })
  deductionPaise!: number;

  @ApiProperty({ example: 3520000 })
  netPaise!: number;

  @ApiProperty({ example: 0 })
  lopDays!: number;

  @ApiProperty({ type: [PayslipLine] })
  lines!: PayslipLine[];
}

export class PayrollRun {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '2026-04-01', description: 'The first of the month it pays.' })
  period!: string;

  @ApiProperty({ enum: ['draft', 'approved', 'paid', 'cancelled'] })
  status!: string;

  @ApiProperty({ example: 12000000 })
  grossPaise!: number;

  @ApiProperty({ example: 1440000 })
  deductionPaise!: number;

  @ApiProperty({ example: 10560000 })
  netPaise!: number;

  @ApiProperty({ example: 3 })
  payslips!: number;

  @ApiPropertyOptional({ nullable: true })
  approvedByLabel!: string | null;

  @ApiPropertyOptional({ nullable: true })
  paidAt!: string | null;

  @ApiProperty({
    example: false,
    description:
      'Whether this run can still be changed. A paid run cannot: salary that has left ' +
      'the account is a fact, and the correction is an adjustment in the next run.',
  })
  editable!: boolean;
}

export class PayrollRunDetail extends PayrollRun {
  @ApiProperty({ type: [Payslip] })
  slips!: Payslip[];
}

/** Somebody on the roll a draft left out, and why. */
export class DraftSkip {
  @ApiProperty({ format: 'uuid' }) staffId!: string;
  @ApiProperty({ example: 'EMP-0041' }) employeeNo!: string;
  @ApiProperty({ example: 'Meera Iyer' }) fullName!: string;
}

/** A standing salary line a draft could not use, because its component is retired. */
export class DraftOmission {
  @ApiProperty({ format: 'uuid' }) staffId!: string;
  @ApiProperty({ example: 'Meera Iyer' }) fullName!: string;
  @ApiProperty({ example: 'Conveyance allowance' }) component!: string;
}

/** What drafting a run from standing salaries did (S4-API-96). */
export class DraftedPayroll {
  @ApiProperty({ type: PayrollRunDetail }) run!: PayrollRunDetail;
  @ApiProperty({ description: 'Payslips this request added.' }) added!: number;
  @ApiProperty({ description: 'People already on the run, left exactly as they were.' }) alreadyOn!: number;
  @ApiProperty({
    type: [DraftSkip],
    description: 'On the roll with no salary standing on the first of the month. Not drafted at zero: somebody has to decide.',
  })
  skipped!: DraftSkip[];
  @ApiProperty({ type: [DraftOmission], description: 'Salary lines left off because their component is retired.' })
  omitted!: DraftOmission[];
}

export class EndSalaryLine {
  @ApiProperty({ example: '2027-03-31', description: 'The last day the figure applies. A raise ends the old figure the day before the new one starts.' })
  @IsISO8601()
  effectiveTo!: string;
}

export class CreatePayrollRun {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({
    example: '2026-04-01',
    description: 'Any date in the month; it is truncated to the first.',
  })
  @IsISO8601()
  period!: string;
}

export class PayrollDecision {
  @ApiProperty({ enum: ['approved', 'paid', 'cancelled'] })
  @IsIn(['approved', 'paid', 'cancelled'])
  status!: string;
}

export class LeaveQuery {
  @ApiPropertyOptional({ enum: ['pending', 'approved', 'rejected', 'cancelled'] })
  @IsOptional()
  @IsIn(['pending', 'approved', 'rejected', 'cancelled'])
  status?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  /*
   * A day range, and a request is in it when any of its days is: leave from
   * the 30th to the 2nd belongs to both months, so asking about either finds
   * it. Both ends inclusive, the way the dates on the request are.
   */
  @ApiPropertyOptional({ example: '2026-05-01', description: 'Leave with any day on or after this one.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ example: '2026-05-31', description: 'Leave with any day on or before this one.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 25, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

export class LeaveRequest {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  staffId!: string;

  @ApiProperty({ example: 'Meera Iyer' })
  staffName!: string;

  @ApiProperty({ example: 'Casual leave' })
  leaveType!: string;

  @ApiProperty({ example: '2026-05-04' })
  startsOn!: string;

  @ApiProperty({ example: '2026-05-06' })
  endsOn!: string;

  @ApiProperty({ example: 3 })
  days!: number;

  @ApiProperty({ example: 'pending' })
  status!: string;

  @ApiPropertyOptional({ nullable: true })
  reason!: string | null;

  @ApiPropertyOptional({ nullable: true })
  decisionNote!: string | null;

  @ApiPropertyOptional({
    description: 'Decision responses only: covers this decision raised for the teacher’s lessons.',
  })
  coversRaised?: number;

  @ApiPropertyOptional({
    description: 'Decision responses only: covers this decision withdrew because nobody was assigned.',
  })
  coversWithdrawn?: number;

  @ApiPropertyOptional({
    description: 'Decision responses only: covers still assigned to a person, left for a human to unwind.',
  })
  coversStillAssigned?: number;
}

export class LeavePage {
  @ApiProperty({ type: () => [LeaveRequest] })
  items!: LeaveRequest[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 25 })
  pageSize!: number;

  @ApiProperty({ example: 42, description: 'Every request that matched, across all pages.' })
  total!: number;
}

export class RequestLeave {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  staffId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  leaveTypeId!: string;

  @ApiProperty({ example: '2026-05-04' })
  @IsISO8601()
  startsOn!: string;

  @ApiProperty({ example: '2026-05-06', description: 'Inclusive, the way a person says it.' })
  @IsISO8601()
  endsOn!: string;

  @ApiPropertyOptional({ example: 'Family wedding' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class LeaveDecision {
  @ApiProperty({
    enum: ['approved', 'rejected', 'cancelled'],
    description:
      'Approving raises an unassigned cover for each lesson the teacher has on the leave’s ' +
      'open days; rejecting or cancelling an approved leave withdraws the covers nobody was assigned to.',
  })
  @IsIn(['approved', 'rejected', 'cancelled'])
  status!: string;

  @ApiPropertyOptional({ example: 'Two other teachers are already away that week' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** The last four digits of an Aadhaar number, from the four or from all twelve. */
const lastFourOfAadhaar = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const digits = value.replace(/[\s-]/g, '');
  return /^[0-9]{12}$/.test(digits) ? digits.slice(-4) : digits;
};

const upperTrimmed = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

const trimmedValue = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * The fields of a staff record beyond the register's own (S4-API-77). One
 * class that both the add and the edit body extend, so the two cannot drift.
 * On an edit, null or an empty string clears a field and absent leaves it
 * alone; on an add, either is the same as not saying.
 */
export class StaffProfileFields {
  @ApiPropertyOptional({ nullable: true, example: 'female', description: 'A value of the Gender list.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  gender?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '1988-04-12' })
  @IsOptional()
  @IsISO8601({ strict: true })
  dateOfBirth?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'o_pos', description: 'A value of the Blood group list.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  bloodGroup?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'R. Iyer' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  fatherOrSpouseName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  altPhone?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  emergencyName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  emergencyPhone?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Permanent', description: 'One of the Employment type list.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  employmentType?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'M.Sc., B.Ed.' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  qualification?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Physics' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  specialization?: string | null;

  @ApiPropertyOptional({ nullable: true, type: Number, example: 6.5, description: 'Years before joining.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  @Max(60)
  experienceYears?: number | null;

  @ApiPropertyOptional({ nullable: true, example: 'ABCDE1234F' })
  @IsOptional()
  @Transform(upperTrimmed)
  @Matches(/^([A-Z]{5}[0-9]{4}[A-Z])?$/, {
    message: 'A PAN is five letters, four digits and a letter, like ABCDE1234F.',
  })
  pan?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '4321',
    description:
      'The last four digits, or the whole number - only its last four are kept. The full ' +
      'Aadhaar number is never stored.',
  })
  @IsOptional()
  @Transform(lastFourOfAadhaar)
  @Matches(/^([0-9]{4})?$/, { message: 'Give the last four digits of the Aadhaar number.' })
  aadhaarLast4?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '100200300400', description: 'Universal Account Number (EPF).' })
  @IsOptional()
  @Transform(trimmedValue)
  @Matches(/^([0-9]{12})?$/, { message: 'A UAN is twelve digits.' })
  uan?: string | null;
}

/** One choice the staff form offers, from the school's own Settings lists. */
export class StaffFormOption {
  @ApiProperty({ example: 'pgt' })
  value!: string;

  @ApiProperty({ example: 'Post Graduate Teacher (PGT)' })
  label!: string;
}

export class StaffFormOptions {
  @ApiProperty({ type: [StaffFormOption], description: 'Settings → Staff designation. The label is stored.' })
  designations!: StaffFormOption[];

  @ApiProperty({ type: [StaffFormOption], description: 'Settings → Department. The label is stored.' })
  departments!: StaffFormOption[];

  @ApiProperty({ type: [StaffFormOption], description: 'Settings → Employment type. The label is stored.' })
  employmentTypes!: StaffFormOption[];

  @ApiProperty({ type: [StaffFormOption], description: 'Settings → Staff document type. The label is stored.' })
  documentTypes!: StaffFormOption[];

  @ApiProperty({ type: [StaffFormOption], description: 'Settings → Gender. The value is stored.' })
  genders!: StaffFormOption[];

  @ApiProperty({ type: [StaffFormOption], description: 'Settings → Blood group. The value is stored.' })
  bloodGroups!: StaffFormOption[];
}

export class StaffDocument {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'B.Ed. certificate' })
  docType!: string;

  @ApiProperty({ example: 'B.Ed., Madras University, 2012' })
  title!: string;

  @ApiProperty({ enum: ['photo', 'pdf'] })
  kind!: 'photo' | 'pdf';

  @ApiProperty({ example: 'application/pdf' })
  contentType!: string;

  @ApiProperty({ example: 284133 })
  byteSize!: number;

  @ApiProperty({ example: 'bed-certificate.pdf' })
  fileName!: string;

  @ApiProperty({ example: 'Meera Iyer' })
  uploadedBy!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class UploadStaffDocument {
  @ApiProperty({ example: 'B.Ed. certificate', description: 'One of the Staff document type list.' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  docType!: string;

  @ApiPropertyOptional({ example: 'B.Ed., Madras University, 2012', description: 'Defaults to the document type.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;
}

export class CreateStaff extends StaffProfileFields {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'EMP-0041' })
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  employeeNo!: string;

  @ApiProperty({ example: 'Meera Iyer' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({ example: '2020-06-01' })
  @IsISO8601()
  joinedOn!: string;

  @ApiPropertyOptional({ example: 'teaching' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  category?: string;

  @ApiPropertyOptional({ example: 'Senior Teacher' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  designation?: string;

  @ApiPropertyOptional({ example: 'Science' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  department?: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @ApiPropertyOptional({ example: 'meera@school.example' })
  @IsOptional()
  @IsEmail()
  @MaxLength(160)
  email?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The login, where there is one. Most support staff have none.',
  })
  @IsOptional()
  @IsUUID()
  userId?: string;
}

export class UpdateStaff extends StaffProfileFields {
  @ApiPropertyOptional({ example: 'Meera Iyer' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional({ nullable: true, example: 'Senior Teacher' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  designation?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'teaching' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  category?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Science' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  department?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '+919876543210' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'meera@school.example' })
  @IsOptional()
  @IsEmail()
  @MaxLength(160)
  email?: string | null;

  @ApiPropertyOptional({ example: '2020-06-01' })
  @IsOptional()
  @IsISO8601()
  joinedOn?: string;

  @ApiPropertyOptional({
    enum: ['active', 'on_leave', 'suspended', 'left'],
    description:
      'Marking someone left needs leftOn and ends their login grants. Any other status clears leftOn.',
  })
  @IsOptional()
  @IsIn(['active', 'on_leave', 'suspended', 'left'])
  status?: string;

  @ApiPropertyOptional({ example: '2026-10-28', description: 'Required with status left.' })
  @IsOptional()
  @IsISO8601()
  leftOn?: string;

  @ApiPropertyOptional({ nullable: true, description: 'Why on leave or left. Required when left.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  statusNote?: string | null;
}

export class DeleteStaff {
  @ApiProperty({ example: 'Entered twice by mistake' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class SalaryComponentRef {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  componentId!: string;

  @ApiProperty({ example: 4000000, description: 'Paise, always positive.' })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  amountPaise!: number;
}

export class AddPayslip {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  staffId!: string;

  /*
   * ValidateNested and Type, both of them.
   *
   * Without Type, class-transformer hands class-validator plain objects and
   * the nested rules never run; with whitelist on, the array is then
   * stripped and the request fails as a 400 naming a field that was sent.
   * That is what it did on the first run, and it is the standard trap with
   * an array of DTOs.
   */
  @ApiProperty({ type: [SalaryComponentRef] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SalaryComponentRef)
  lines!: SalaryComponentRef[];

  @ApiPropertyOptional({ example: 0, description: 'Days not worked.' })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  lopDays?: number;
}

export class EmployeeNumber {
  @ApiProperty({ example: 'EMP-0041' })
  @Matches(/^[A-Za-z0-9/-]{1,32}$/)
  employeeNo!: string;
}
