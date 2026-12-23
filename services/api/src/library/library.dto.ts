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

export const COPY_STATUSES = ['available', 'on_loan', 'on_hold', 'lost', 'withdrawn'] as const;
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

  @ApiPropertyOptional({ format: 'uuid', description: 'Only titles with a copy on this rack (S4-API-135).' })
  @IsOptional()
  @IsUUID()
  rackId?: string;

  @ApiPropertyOptional({ description: 'Only titles with a copy in circulation that is on no rack yet.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  unshelved?: boolean;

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

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'One pupil’s loans only, for their profile. A pupil outside the caller’s reach is refused - the same ' +
      'answer for another section, another school and an id that names nobody.',
  })
  @IsOptional()
  @IsUUID()
  studentId?: string;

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
  @ApiProperty({ example: 1, description: 'How many times one loan may be renewed. 0: loans are not renewed.' })
  maxRenewals!: number;
  @ApiProperty({ example: 3, description: 'Days a copy set aside for a ready hold waits to be collected.' })
  holdDays!: number;
  @ApiProperty({ description: 'False while nobody has set this campus’s rules: these are the defaults.' })
  configured!: boolean;
}

export class CopyView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'ACC-00412' }) accessionNo!: string;
  @ApiProperty({
    enum: COPY_STATUSES,
    description:
      'available: on the shelf. on_loan: out. on_hold: set aside behind the counter for a ready hold. ' +
      'lost and withdrawn: out of circulation.',
  })
  status!: CopyStatus;
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 35000,
    description: `What replacing it costs, charged when a loan is closed as lost. Null when not recorded. ${MONEY}`,
  })
  pricePaise!: number | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Spine torn, pages missing',
    description: 'Why a withdrawn copy left circulation. Null on the shelf or out on loan.',
  })
  statusNote!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'The rack it is put back on. Null when not shelved yet.' })
  rackId!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'A3', description: 'The rack’s code, as painted on it.' })
  rackCode!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 2, description: 'The shelf on that rack, counted from the top. Null when not recorded.' })
  shelf!: number | null;
}

export class TitleView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'Wings of Fire' }) title!: string;
  @ApiProperty({ type: String, nullable: true, example: 'A. P. J. Abdul Kalam' }) author!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '9788173711466' }) isbn!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Biography' }) subject!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'English' }) language!: string | null;
  @ApiProperty({ example: 4, description: 'Copies in circulation: on the shelf, out or set aside; not lost, not withdrawn.' })
  copyCount!: number;
  @ApiProperty({ example: 2, description: 'Copies on the shelf now, not counting copies set aside for a hold.' })
  availableCount!: number;
  @ApiProperty({ example: 0, description: 'Borrowers waiting in the queue for this title.' }) waitingHolds!: number;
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
  @ApiProperty({ example: 0, description: 'How many times the loan has been renewed.' }) renewals!: number;
  @ApiProperty({ type: String, nullable: true, description: 'The reason a fine was waived.' }) fineNote!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'A3', description: 'The rack the copy goes back on (S4-API-135). Null when not shelved.' })
  rackCode!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 2, description: 'Its shelf on that rack, counted from the top.' })
  shelf!: number | null;
}

export class LoanPage {
  @ApiProperty({ type: [LoanView] }) items!: LoanView[];
  @ApiProperty({ example: 1 }) page!: number;
  @ApiProperty({ example: 25 }) pageSize!: number;
  @ApiProperty({ example: 14 }) total!: number;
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
  @ApiProperty({ example: 6, description: 'Holds waiting for a copy.' }) holdsWaiting!: number;
  @ApiProperty({ example: 2, description: 'Holds with a copy set aside, waiting to be collected.' }) holdsReady!: number;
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

  @ApiPropertyOptional({ format: 'uuid', description: 'The rack it goes on, at the title’s campus (S4-API-135).' })
  @IsOptional()
  @IsUUID()
  rackId?: string;

  @ApiPropertyOptional({ example: 2, description: 'Its shelf on that rack, counted from the top. Needs rackId.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  shelf?: number;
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

  @ApiPropertyOptional({ example: 1, minimum: 0, maximum: 10, description: 'Omitted, unchanged.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  maxRenewals?: number;

  @ApiPropertyOptional({ example: 3, minimum: 1, maximum: 30, description: 'Omitted, unchanged.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  holdDays?: number;
}

// ---------------------------------------------------------- upkeep (S4-API-127)

export class UpdateTitle {
  @ApiPropertyOptional({ example: 'Wings of Fire', description: 'Omitted, unchanged. Never blank.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Omitted, unchanged; null or blank clears it.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  author?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '978-81-7371-146-6',
    description: 'Omitted, unchanged; null or blank clears it.',
  })
  @IsOptional()
  @Matches(/^([0-9Xx-]{10,17})?$/, { message: 'isbn is 10 to 17 digits, X and hyphens' })
  isbn?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Omitted, unchanged; null or blank clears it.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  subject?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Omitted, unchanged; null or blank clears it.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  language?: string | null;
}

export class CopyParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  copyId!: string;
}

export class RepriceCopy {
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 42000,
    description:
      'The replacement cost; null when it is not known. It caps the overdue fine of a loan still out and is ' +
      `charged when one is closed as lost. A closed loan keeps the fine it was given. ${MONEY}`,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000000)
  pricePaise!: number | null;
}

export class CopyReason {
  @ApiProperty({ example: 'Spine torn, pages missing', description: 'Why. Shown on the catalogue and audited.' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export const IMPORT_ACTIONS = ['new_title', 'add_copy', 'refused'] as const;
export type ImportAction = (typeof IMPORT_ACTIONS)[number];

/**
 * One line of a spreadsheet. Loose on purpose: a sheet is checked row by row,
 * and a bad row is answered with its reason rather than refusing the request.
 */
export class ImportCatalogueRow {
  @ApiProperty({ example: 'Wings of Fire' }) @IsString() @MaxLength(400) title!: string;
  @ApiPropertyOptional({ example: 'A. P. J. Abdul Kalam' }) @IsOptional() @IsString() @MaxLength(400) author?: string;
  @ApiPropertyOptional({ example: '978-81-7371-146-6' }) @IsOptional() @IsString() @MaxLength(40) isbn?: string;
  @ApiPropertyOptional({ example: 'Biography' }) @IsOptional() @IsString() @MaxLength(200) subject?: string;
  @ApiPropertyOptional({ example: 'English' }) @IsOptional() @IsString() @MaxLength(100) language?: string;
  @ApiProperty({ example: 'ACC-00412' }) @IsString() @MaxLength(80) accessionNo!: string;
  @ApiPropertyOptional({ example: 35000, description: MONEY })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000000)
  pricePaise?: number;
  @ApiPropertyOptional({ example: 'A3', description: 'The code of a rack at the campus; a code it has no rack for refuses the row.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  rack?: string;
  @ApiPropertyOptional({ example: 2, description: 'The shelf on that rack. Needs rack.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  shelf?: number;
}

export class ImportCatalogue {
  @ApiProperty({ format: 'uuid', description: 'The campus library the books go into.' })
  @IsUUID()
  branchId!: string;

  @ApiPropertyOptional({ default: false, description: 'True answers what each row would do and writes nothing.' })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;

  @ApiPropertyOptional({ maxLength: 200, example: 'catalogue-2026.csv', description: 'Recorded on the audit event.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  fileName?: string;

  @ApiProperty({ type: [ImportCatalogueRow], description: 'One row per copy, at most 5000.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => ImportCatalogueRow)
  rows!: ImportCatalogueRow[];
}

export class ImportCatalogueOutcome {
  @ApiProperty({ example: 1, description: 'The row’s place in what was sent, counted from 1.' }) row!: number;
  @ApiProperty({ example: 'ACC-00412' }) accessionNo!: string;
  @ApiProperty({ example: 'Wings of Fire' }) title!: string;
  @ApiProperty({
    enum: IMPORT_ACTIONS,
    description:
      'new_title: the first copy of a title the library does not hold. add_copy: another copy of a title ' +
      'already held, or of one an earlier row makes. refused: see reason.',
  })
  action!: ImportAction;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'uuid',
    description: 'The title already held that this copy joins. Null for a new title and a refused row.',
  })
  titleId!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Accession number ACC-00412 is already in use at this school.' })
  reason!: string | null;
}

export class ImportCatalogueResult {
  @ApiProperty() dryRun!: boolean;
  @ApiProperty({ description: 'True when the rows were written. A run with any refused row writes nothing.' })
  imported!: boolean;
  @ApiProperty({ example: 120 }) newTitles!: number;
  @ApiProperty({ example: 340, description: 'Copies, the first copy of each new title included.' })
  copiesAdded!: number;
  @ApiProperty({ example: 0 }) refused!: number;
  @ApiProperty({ type: [ImportCatalogueOutcome] }) rows!: ImportCatalogueOutcome[];
}

// ------------------------------------------------- renewals and holds (S4-API-128)

export const HOLD_STATES = ['waiting', 'ready', 'fulfilled', 'cancelled'] as const;
export type HoldState = (typeof HOLD_STATES)[number];

export const HOLD_FILTERS = ['active', 'waiting', 'ready', 'closed', 'all'] as const;
export type HoldFilter = (typeof HOLD_FILTERS)[number];

export class PlaceHold {
  @ApiProperty({ format: 'uuid', description: 'The title to wait for. Every copy of it is out or set aside.' })
  @IsUUID()
  titleId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A pupil. Send this or staffId.' })
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A member of staff. Send this or studentId.' })
  @IsOptional()
  @IsUUID()
  staffId?: string;
}

export class HoldListQuery extends LibraryCampusQuery {
  @ApiPropertyOptional({
    enum: HOLD_FILTERS,
    default: 'active',
    description:
      'active: waiting or ready. waiting: in the queue. ready: a copy is set aside. closed: fulfilled or ' +
      'cancelled. all: every hold.',
  })
  @IsOptional()
  @IsIn(HOLD_FILTERS)
  status?: HoldFilter;

  @ApiPropertyOptional({ format: 'uuid', description: 'One title’s holds, in queue order.' })
  @IsOptional()
  @IsUUID()
  titleId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'One pupil’s holds. A pupil outside the caller’s reach is refused.',
  })
  @IsOptional()
  @IsUUID()
  studentId?: string;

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

export class HoldView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) titleId!: string;
  @ApiProperty({ example: 'Wings of Fire' }) title!: string;
  @ApiProperty({ type: Borrower }) borrower!: Borrower;
  @ApiProperty({ example: '2026-12-22T09:30:00.000Z' }) placedAt!: string;
  @ApiProperty({ enum: HOLD_STATES }) state!: HoldState;
  @ApiProperty({ type: Number, nullable: true, example: 2, description: 'Place in the queue while waiting, from 1.' })
  position!: number | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'The copy set aside, once ready.' })
  copyId!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'ACC-00412' }) accessionNo!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-22' }) readyOn!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-25', description: 'The last day to collect it.' })
  readyUntil!: string | null;
  @ApiProperty({ description: 'Ready and past its last day to collect: the counter cancels it to pass the copy on.' })
  expired!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'The loan that fulfilled it.' })
  loanId!: string | null;
  @ApiProperty({ type: String, nullable: true }) closedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Not collected in time' }) closeReason!: string | null;
}

export class HoldPage {
  @ApiProperty({ type: [HoldView] }) items!: HoldView[];
  @ApiProperty({ example: 1 }) page!: number;
  @ApiProperty({ example: 25 }) pageSize!: number;
  @ApiProperty({ example: 6 }) total!: number;
}

export class HoldParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  holdId!: string;
}

export class CancelHold {
  @ApiProperty({ example: 'Not collected in time', description: 'Why. Recorded on the hold and audited.' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

// ------------------------------------------------------------ racks (S4-API-135)

const RACK_CODE = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,19}$/;
const RACK_CODE_MESSAGE = 'code is letters, digits, spaces and . _ / - only, up to 20 characters';

export class RackView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'A3' }) code!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Fiction, English' }) name!: string | null;
  @ApiProperty({ example: 5, description: 'How many shelves, counted from the top.' }) shelves!: number;
  @ApiProperty({ description: 'No longer in use. A retired rack holds no copies and takes none.' }) retired!: boolean;
  @ApiProperty({ example: 120, description: 'Copies in circulation placed on it.' }) copies!: number;
  @ApiProperty({ example: 96, description: 'Of those, on the shelf now.' }) available!: number;
}

export class RackList {
  @ApiProperty({ type: [RackView] }) items!: RackView[];
  @ApiProperty({ example: 14, description: 'Copies in circulation at these campuses on no rack yet.' }) unshelved!: number;
}

export class RackQuery extends LibraryCampusQuery {
  @ApiPropertyOptional({ description: 'Include retired racks.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  retired?: boolean;
}

export class CreateRack {
  @ApiProperty({ format: 'uuid' }) @IsUUID() branchId!: string;
  @ApiProperty({ example: 'A3' }) @IsString() @Matches(RACK_CODE, { message: RACK_CODE_MESSAGE }) code!: string;
  @ApiPropertyOptional({ example: 'Fiction, English' }) @IsOptional() @IsString() @MaxLength(80) name?: string;
  @ApiPropertyOptional({ example: 5, description: 'How many shelves; 5 when not given.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  shelves?: number;
}

export class UpdateRack {
  @ApiPropertyOptional({ example: 'A4' }) @IsOptional() @IsString() @Matches(RACK_CODE, { message: RACK_CODE_MESSAGE }) code?: string;
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Null or blank clears it.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string | null;
  @ApiPropertyOptional({ example: 6, description: 'Fewer shelves than a copy stands on is refused.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  shelves?: number;
  @ApiPropertyOptional({ description: 'Retire it, or bring it back. Retiring a rack that holds copies is refused.' })
  @IsOptional()
  @IsBoolean()
  retired?: boolean;
}

export class RackParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() rackId!: string;
}

export class ShelveCopies {
  @ApiProperty({ type: [String], format: 'uuid', description: 'The copies to move, all at the rack’s campus.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  copyIds!: string[];

  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'The rack; null takes them off any rack.' })
  @IsOptional()
  @IsUUID()
  rackId!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 2, description: 'The shelf on it, counted from the top.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  shelf?: number | null;
}

export class ShelveResult {
  @ApiProperty({ example: 3, description: 'Copies whose place changed. Those already there are not counted.' }) moved!: number;
  @ApiProperty({ type: [TitleView], description: 'The titles of the copies, as they now read.' }) titles!: TitleView[];
}
