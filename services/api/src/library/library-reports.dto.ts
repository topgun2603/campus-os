import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { LibraryCampusQuery } from './library.dto';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// ----------------------------------------------------------------- reports

export class LibraryReportQuery extends LibraryCampusQuery {
  @ApiProperty({ example: '2026-06-01', description: 'First day, inclusive.' })
  @Matches(DAY, { message: 'from must be a day, YYYY-MM-DD.' })
  from!: string;

  @ApiProperty({ example: '2027-03-31', description: 'Last day, inclusive. At most a year after from.' })
  @Matches(DAY, { message: 'to must be a day, YYYY-MM-DD.' })
  to!: string;
}

export class BorrowedTitle {
  @ApiProperty({ format: 'uuid' }) titleId!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ nullable: true, type: String }) author!: string | null;
  @ApiProperty({ description: 'Loans issued in the range.' }) loans!: number;
}

export class ClassBorrowing {
  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'Null: pupils placed in no class.' })
  classId!: string | null;
  @ApiProperty({ example: 'Grade 8', nullable: true, type: String }) className!: string | null;
  @ApiProperty({ description: 'Loans issued in the range to pupils of the class.' }) loans!: number;
  @ApiProperty({ description: 'Distinct pupils who borrowed.' }) borrowers!: number;
}

export class FineFigures {
  @ApiProperty({ description: 'Fines fixed on loans closed in the range, paise.' }) chargedPaise!: number;
  @ApiProperty({ description: 'Of those, settled at the desk, paise.' }) settledPaise!: number;
  @ApiProperty({ description: 'Of those, waived, paise.' }) waivedPaise!: number;
  @ApiProperty({ description: 'Of those, still owed, paise.' }) owedPaise!: number;
}

export class LibraryReport {
  @ApiProperty({ example: '2026-06-01' }) from!: string;
  @ApiProperty({ example: '2027-03-31' }) to!: string;
  @ApiProperty({ description: 'Loans issued in the range.' }) issued!: number;
  @ApiProperty({ description: 'Of all loans, those returned in the range.' }) returned!: number;
  @ApiProperty({ description: 'Loans closed as lost in the range.' }) lost!: number;
  @ApiProperty({ description: 'Loans issued to staff in the range.' }) staffLoans!: number;
  @ApiProperty({ description: 'Of the loans returned in the range, those returned late.' }) returnedLate!: number;
  @ApiProperty({ description: 'Open loans overdue today, whatever the range.' }) overdueNow!: number;
  @ApiProperty({ type: [BorrowedTitle], description: 'The ten most borrowed titles in the range.' })
  mostBorrowed!: BorrowedTitle[];
  @ApiProperty({ type: [ClassBorrowing], description: 'Pupils’ borrowing by class, the busiest first.' })
  byClass!: ClassBorrowing[];
  @ApiProperty({ type: FineFigures }) fines!: FineFigures;
}

// ------------------------------------------------------------- stock check

export const STOCK_CHECK_STATES = ['open', 'closed'] as const;
export type StockCheckState = (typeof STOCK_CHECK_STATES)[number];

export class StartStockCheck {
  @ApiProperty({ format: 'uuid', description: 'The campus whose shelves to check.' })
  @IsUUID()
  branchId!: string;
}

export class StockCheckParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  checkId!: string;
}

export class ScanCopy {
  @ApiProperty({ example: 'ACC-001', description: 'As scanned or typed. Case and spaces at the ends do not matter.' })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  accessionNo!: string;
}

export class CloseStockCheck {
  @ApiProperty({ description: 'Record every copy still missing as lost. Each is audited.' })
  @IsBoolean()
  markMissingLost!: boolean;

  @ApiPropertyOptional({ maxLength: 300, example: 'Annual check, shelves A to F.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class StockCopy {
  @ApiProperty({ format: 'uuid' }) copyId!: string;
  @ApiProperty() accessionNo!: string;
  @ApiProperty({ format: 'uuid' }) titleId!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: ['available', 'on_loan', 'on_hold', 'lost', 'withdrawn'] }) status!: string;
  @ApiProperty({ type: String, nullable: true, example: 'A3', description: 'Where it should stand (S4-API-135). Null when on no rack.' })
  rackCode!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 2 }) shelf!: number | null;
}

export class StockCheckView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ enum: STOCK_CHECK_STATES }) state!: StockCheckState;
  @ApiProperty() startedAt!: string;
  @ApiProperty() startedBy!: string;
  @ApiProperty({ nullable: true, type: String }) closedAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) closedBy!: string | null;
  @ApiProperty({ nullable: true, type: Number, description: 'Missing copies closing recorded as lost.' })
  markedLost!: number | null;
  @ApiProperty({ nullable: true, type: String }) note!: string | null;
  @ApiProperty({ description: 'Copies scanned.' }) seen!: number;
  @ApiProperty({ description: 'Copies the records put on the shelf: available or set aside for a hold.' })
  expected!: number;
  @ApiProperty({ description: 'Copies out on loan by the records.' }) onLoan!: number;
  @ApiProperty({
    description:
      'Copies on the shelf by the records that nobody scanned. While open, as of now; once closed, as of the close.',
  })
  missing!: number;
  @ApiProperty({
    type: [StockCopy],
    description: 'The missing copies, by accession number, at most 500. Empty once closed.',
  })
  missingCopies!: StockCopy[];
}

export class StockCheckList {
  @ApiProperty({ type: [StockCheckView], description: 'The latest twenty, newest first; missingCopies left empty.' })
  items!: StockCheckView[];
}

export const SCAN_RESULTS = ['seen', 'again', 'on_loan', 'lost', 'withdrawn', 'unknown'] as const;
export type ScanResult = (typeof SCAN_RESULTS)[number];

export class ScanOutcome {
  @ApiProperty({
    enum: SCAN_RESULTS,
    description:
      'seen: counted. again: already counted in this check. on_loan, lost, withdrawn: counted, but the ' +
      'records say it should not be on the shelf - put it right at the desk. unknown: no copy with that ' +
      'number at this campus; nothing counted.',
  })
  result!: ScanResult;
  @ApiProperty({ nullable: true, type: StockCopy }) copy!: StockCopy | null;
  @ApiProperty({ type: StockCheckView, description: 'The check’s counts after the scan; missingCopies left empty.' })
  check!: StockCheckView;
}
