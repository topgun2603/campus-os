import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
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

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const toNumber = ({ value }: { value: unknown }) => (value === undefined ? undefined : Number(value));

export const COPY_STATUSES = ['available', 'on_loan', 'lost', 'withdrawn'] as const;
export type CopyStatus = (typeof COPY_STATUSES)[number];

export const LOAN_FILTERS = ['open', 'overdue', 'returned', 'owed', 'all'] as const;
export type LoanFilter = (typeof LOAN_FILTERS)[number];

export const FINE_STATES = ['none', 'due', 'settled', 'waived'] as const;
export type FineState = (typeof FINE_STATES)[number];

const MONEY =
  'Money is whole paise, an integer: 100 is one rupee. A fine is recorded as a due on the loan for ' +
  'the school’s own counter; it is never routed through the platform.';

// ------------------------------------------------------------------ queries

export class LibraryCampusQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'One campus. Omitted, every campus the caller’s grants reach. A campus they do not reach ' +
      'narrows to nothing; it never widens anything.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class PolicyQuery {
  @ApiProperty({ format: 'uuid', description: 'The campus whose rules to read.' })
  @IsUUID()
  branchId!: string;
}

export class TitleSearchQuery extends LibraryCampusQuery {
  @ApiPropertyOptional({
    example: 'wings of fire',
    description: 'Matches a title, an author, an ISBN or an accession number, in any case.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;

  @ApiPropertyOptional({ description: 'Only titles with at least one copy on the shelf.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  availableOnly?: boolean;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 25, default: 25, maximum: 100 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class LoanListQuery extends LibraryCampusQuery {
  @ApiPropertyOptional({
    enum: LOAN_FILTERS,
    default: 'open',
    description:
      'open: out now. overdue: out now and past its due day. returned: closed. owed: closed with a ' +
      'fine still due. all: every loan.',
  })
  @IsOptional()
  @IsIn(LOAN_FILTERS)
  status?: LoanFilter;

  @ApiPropertyOptional({ description: 'A borrower’s name or a book’s title or accession number.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 25, default: 25, maximum: 100 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

// ----------------------------------------------------------------- answers

export class LibraryPolicy {
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 14 }) loanDays!: number;
  @ApiProperty({ example: 100, description: `Paise per day late. ${MONEY}` }) finePerDayPaise!: number;
  @ApiProperty({ example: 3, description: 'Books one borrower may hold at once.' }) maxOpenLoans!: number;
  @ApiProperty({ description: 'False while nobody has set this campus’s rules: these are the defaults.' })
  configured!: boolean;
}

export class CopyView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'ACC-00412' }) accessionNo!: string;
  @ApiProperty({ enum: COPY_STATUSES }) status!: CopyStatus;
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 35000,
    description: `What replacing it costs, charged when a loan is closed as lost. Null when not recorded. ${MONEY}`,
  })
  pricePaise!: number | null;
}

export class TitleView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'Wings of Fire' }) title!: string;
  @ApiProperty({ type: String, nullable: true, example: 'A. P. J. Abdul Kalam' }) author!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '9788173711466' }) isbn!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Biography' }) subject!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'English' }) language!: string | null;
  @ApiProperty({ example: 4, description: 'Copies in circulation or out: not lost, not withdrawn.' }) copyCount!: number;
  @ApiProperty({ example: 2, description: 'Copies on the shelf now.' }) availableCount!: number;
  @ApiProperty({ type: [CopyView] }) copies!: CopyView[];
}

export class TitlePage {
  @ApiProperty({ type: [TitleView] }) items!: TitleView[];
  @ApiProperty({ example: 1 }) page!: number;
  @ApiProperty({ example: 25 }) pageSize!: number;
  @ApiProperty({ example: 8240, description: 'Within this caller’s campuses and filters.' }) total!: number;
}

export class StaffBorrowerQuery extends LibraryCampusQuery {
  @ApiPropertyOptional({ example: 'iyer', description: 'Matches a name or an employee number, in any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;

  @ApiPropertyOptional({ example: 10, default: 10, maximum: 25 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(25)
  pageSize?: number;
}

/** What issuing needs to know about a member of staff, and nothing from the HR register. */
export class StaffBorrower {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'R. Iyer' }) displayName!: string;
  @ApiProperty({ example: 'EMP-0041', description: 'The school’s own employee number.' }) staffCode!: string;
  @ApiProperty() branchId!: string;
  @ApiProperty({ example: 'Main' }) branchName!: string;
}

export class StaffBorrowerList {
  @ApiProperty({ type: [StaffBorrower] }) items!: StaffBorrower[];
}

export class Borrower {
  @ApiProperty({ enum: ['student', 'staff'] }) kind!: 'student' | 'staff';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Ishita Sharma' }) name!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '11-A',
    description: 'A pupil’s class and section, or a member of staff’s employee number.',
  })
  label!: string | null;
}

export class LoanView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) copyId!: string;
  @ApiProperty({ example: 'ACC-00412' }) accessionNo!: string;
  @ApiProperty({ format: 'uuid' }) titleId!: string;
  @ApiProperty({ example: 'Wings of Fire' }) title!: string;
  @ApiProperty({ type: Borrower }) borrower!: Borrower;
  @ApiProperty({ example: '2026-10-14' }) issuedOn!: string;
  @ApiProperty({ example: '2026-10-28' }) dueOn!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-10-30' }) returnedOn!: string | null;
  @ApiProperty({ enum: ['returned', 'lost'], nullable: true, type: String }) outcome!: 'returned' | 'lost' | null;
  @ApiProperty({
    example: 11,
    description: 'Days past due: today for a loan still out, the return day for a closed one. Never negative.',
  })
  daysOverdue!: number;
  @ApiProperty({
    example: 1100,
    description:
      `The fine in paise. For a loan still out it is what has built up so far and grows daily; once ` +
      `closed it is frozen. ${MONEY}`,
  })
  finePaise!: number;
  @ApiProperty({ enum: FINE_STATES, description: 'none: nothing owed. due: owed. settled: collected. waived: forgiven.' })
  fineState!: FineState;
  @ApiProperty({ type: String, nullable: true, description: 'The reason a fine was waived.' }) fineNote!: string | null;
}

export class LoanPage {
  @ApiProperty({ type: [LoanView] }) items!: LoanView[];
  @ApiProperty({ example: 1 }) page!: number;
  @ApiProperty({ example: 25 }) pageSize!: number;
  @ApiProperty({ example: 14 }) total!: number;
}

export class AssetView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'Lab microscopes' }) name!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Science' }) category!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Physics lab' }) location!: string | null;
  @ApiProperty({ example: 20 }) totalQty!: number;
  @ApiProperty({ example: 18 }) workingQty!: number;
}

export class AssetList {
  @ApiProperty({ type: [AssetView] }) items!: AssetView[];
}

export class LibraryOverview {
  @ApiProperty({ example: 8240 }) titles!: number;
  @ApiProperty({ example: 9100, description: 'Copies not lost and not withdrawn.' }) copies!: number;
  @ApiProperty({ example: 412 }) onLoan!: number;
  @ApiProperty({ example: 14, description: 'Loans out and past their due day.' }) overdue!: number;
  @ApiProperty({
    example: 112000,
    description: `Fines built up on loans still out, in paise, as of today. ${MONEY}`,
  })
  accruingFinesPaise!: number;
  @ApiProperty({ example: 40000, description: `Fines on closed loans still due at the counter, in paise. ${MONEY}` })
  owedFinesPaise!: number;
}

// ---------------------------------------------------------------- writing

export class NewCopy {
  @ApiProperty({ example: 'ACC-00412', description: 'The number stamped inside the cover; unique across the school.' })
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9/._-]{0,39}$/, {
    message: 'accessionNo is letters, digits and / . _ - only, up to 40 characters',
  })
  accessionNo!: string;

  @ApiPropertyOptional({ example: 35000, description: `Replacement cost. ${MONEY}` })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000000)
  pricePaise?: number;
}

export class CreateTitle {
  @ApiProperty({ format: 'uuid', description: 'The campus library this title belongs to.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'Wings of Fire' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ example: 'A. P. J. Abdul Kalam' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  author?: string;

  @ApiPropertyOptional({ example: '978-81-7371-146-6' })
  @IsOptional()
  @Matches(/^[0-9Xx-]{10,17}$/, { message: 'isbn is 10 to 17 digits, X and hyphens' })
  isbn?: string;

  @ApiPropertyOptional({ example: 'Biography' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  subject?: string;

  @ApiPropertyOptional({ example: 'English' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  language?: string;

  @ApiProperty({ type: [NewCopy], description: 'At least one, at most a hundred, each with its own accession number.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => NewCopy)
  copies!: NewCopy[];
}

export class AddCopies {
  @ApiProperty({ type: [NewCopy] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => NewCopy)
  copies!: NewCopy[];
}

export class TitleParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  titleId!: string;
}

export class IssueLoan {
  @ApiPropertyOptional({ format: 'uuid', description: 'The copy, by id. Send this or accessionNo.' })
  @IsOptional()
  @IsUUID()
  copyId?: string;

  @ApiPropertyOptional({ example: 'ACC-00412', description: 'The copy, by the number on its cover (a scan).' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  accessionNo?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A pupil. Send this or staffId.' })
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A member of staff. Send this or studentId.' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({
    example: '2026-11-11',
    description: 'The due day. Omitted, the campus’s loan days from today. Not before today.',
  })
  @IsOptional()
  @Matches(DAY, { message: 'dueOn must be YYYY-MM-DD' })
  dueOn?: string;
}

export class ReturnLoan {
  @ApiPropertyOptional({
    default: false,
    description:
      'True when the book is not coming back. The loan closes as lost and the copy leaves ' +
      'circulation; the fine is the overdue fine plus the copy’s replacement cost.',
  })
  @IsOptional()
  @IsBoolean()
  lost?: boolean;
}

export class LoanParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  loanId!: string;
}

export class WaiveFine {
  @ApiProperty({ example: 'Book returned after the flood closure', description: 'Why. Recorded and audited.' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class SetLibraryPolicy {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 14, minimum: 1, maximum: 180 })
  @IsInt()
  @Min(1)
  @Max(180)
  loanDays!: number;

  @ApiProperty({ example: 100, minimum: 0, maximum: 100000, description: `Paise per day late. ${MONEY}` })
  @IsInt()
  @Min(0)
  @Max(100000)
  finePerDayPaise!: number;

  @ApiProperty({ example: 3, minimum: 1, maximum: 50 })
  @IsInt()
  @Min(1)
  @Max(50)
  maxOpenLoans!: number;
}

export class CreateAsset {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'Lab microscopes' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'Science' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({ example: 'Physics lab' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  location?: string;

  @ApiProperty({ example: 20, minimum: 0, maximum: 100000 })
  @IsInt()
  @Min(0)
  @Max(100000)
  totalQty!: number;

  @ApiProperty({ example: 18, minimum: 0, description: 'How many work. Not more than totalQty.' })
  @IsInt()
  @Min(0)
  @Max(100000)
  workingQty!: number;
}

export class UpdateAsset {
  @ApiPropertyOptional({ example: 'Lab microscopes' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 20 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  totalQty?: number;

  @ApiPropertyOptional({ example: 17 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  workingQty?: number;
}

export class AssetParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  assetId!: string;
}
