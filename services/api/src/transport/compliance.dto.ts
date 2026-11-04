import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const VEHICLE_PAPERS = ['fitness', 'insurance', 'permit', 'puc', 'road_tax'] as const;
export const DRIVER_ONLY_PAPERS = ['licence'] as const;
export const CREW_PAPERS = ['licence', 'police_verification', 'medical', 'first_aid'] as const;
export const ALL_PAPERS = [...VEHICLE_PAPERS, ...CREW_PAPERS] as const;
export type PaperKind = (typeof ALL_PAPERS)[number];

export const SUBJECT_KINDS = ['vehicle', 'crew'] as const;
export type SubjectKind = (typeof SUBJECT_KINDS)[number];

export const REGISTER_STATES = ['expired', 'due_soon', 'missing', 'ok'] as const;
export type RegisterState = (typeof REGISTER_STATES)[number];

export const LOG_KINDS = ['odometer', 'fuel', 'service'] as const;
export type LogKind = (typeof LOG_KINDS)[number];

const PAPER_SCHEMA = { enum: ALL_PAPERS, enumName: 'TransportPaperKind' } as const;
const SUBJECT_SCHEMA = { enum: SUBJECT_KINDS, enumName: 'TransportPaperSubject' } as const;
const STATE_SCHEMA = { enum: REGISTER_STATES, enumName: 'TransportPaperState' } as const;
const LOG_SCHEMA = { enum: LOG_KINDS, enumName: 'VehicleLogKind' } as const;

const toNumber = ({ value }: { value: unknown }): unknown => (value === undefined || value === '' ? undefined : Number(value));

export class PaperParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() paperId!: string;
}

export class VehicleParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() vehicleId!: string;
}

export class RegisterQuery {
  @ApiPropertyOptional(SUBJECT_SCHEMA) @IsOptional() @IsIn(SUBJECT_KINDS) subject?: SubjectKind;
  @ApiPropertyOptional(STATE_SCHEMA) @IsOptional() @IsIn(REGISTER_STATES) state?: RegisterState;
  @ApiPropertyOptional({ example: 'TN07', description: 'Matches a registration or a name, in any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;

  @ApiPropertyOptional({ minimum: 1 }) @IsOptional() @Transform(toNumber) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 100 }) @IsOptional() @Transform(toNumber) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class RegisterRow {
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Null until the paper has been recorded.' }) paperId!: string | null;
  @ApiProperty(SUBJECT_SCHEMA) subject!: SubjectKind;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ example: 'TN07AB1111' }) subjectName!: string;
  @ApiProperty(PAPER_SCHEMA) paper!: PaperKind;
  @ApiProperty({ type: String, nullable: true }) number!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2027-03-31' }) expiresOn!: string | null;
  @ApiProperty(STATE_SCHEMA) state!: RegisterState;
  @ApiProperty() hasScan!: boolean;
}

export class RegisterCounts {
  @ApiProperty() expired!: number;
  @ApiProperty() dueSoon!: number;
  @ApiProperty() missing!: number;
}

export class RegisterList {
  @ApiProperty({ type: [RegisterRow] }) items!: RegisterRow[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: RegisterCounts, description: 'Across the whole register, whatever the filter.' }) counts!: RegisterCounts;
}

export class SetPaper {
  @ApiProperty(SUBJECT_SCHEMA) @IsIn(SUBJECT_KINDS) subject!: SubjectKind;
  @ApiProperty({ format: 'uuid' }) @IsUUID() subjectId!: string;
  @ApiProperty(PAPER_SCHEMA) @IsIn(ALL_PAPERS) paper!: PaperKind;
  @ApiPropertyOptional({ maxLength: 60 }) @IsOptional() @IsString() @MaxLength(60) number?: string;
  @ApiProperty({ example: '2027-03-31' }) @Matches(DAY) expiresOn!: string;
}

// -------------------------------------------------------------------- the log

export class AddLogEntry {
  @ApiProperty(LOG_SCHEMA) @IsIn(LOG_KINDS) kind!: LogKind;
  @ApiProperty({ example: '2026-11-04' }) @Matches(DAY) onDate!: string;
  @ApiProperty({ minimum: 0, example: 48210 }) @IsInt() @Min(0) odometerKm!: number;
  @ApiPropertyOptional({ example: 42.5, description: 'Fuel only.' }) @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) litres?: number;
  @ApiPropertyOptional({ minimum: 0, description: 'In paise.' }) @IsOptional() @IsInt() @Min(0) costPaise?: number;
  @ApiPropertyOptional({ maxLength: 300 }) @IsOptional() @IsString() @MinLength(1) @MaxLength(300) note?: string;
  @ApiPropertyOptional({ example: '2027-02-01', description: 'Service only.' }) @IsOptional() @Matches(DAY) nextServiceOn?: string;
  @ApiPropertyOptional({ minimum: 0, description: 'Service only.' }) @IsOptional() @IsInt() @Min(0) nextServiceKm?: number;
}

export class LogEntry {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty(LOG_SCHEMA) kind!: LogKind;
  @ApiProperty({ example: '2026-11-04' }) onDate!: string;
  @ApiProperty() odometerKm!: number;
  @ApiProperty({ type: Number, nullable: true }) litres!: number | null;
  @ApiProperty({ type: Number, nullable: true }) costPaise!: number | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ type: String, nullable: true }) nextServiceOn!: string | null;
  @ApiProperty({ type: Number, nullable: true }) nextServiceKm!: number | null;
  @ApiProperty() recordedBy!: string;
}

export class LogQuery {
  @ApiPropertyOptional({ example: '2026-11-01' }) @IsOptional() @Matches(DAY) from?: string;
  @ApiPropertyOptional({ example: '2026-11-30' }) @IsOptional() @Matches(DAY) to?: string;
  @ApiPropertyOptional({ minimum: 1 }) @IsOptional() @Transform(toNumber) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 100 }) @IsOptional() @Transform(toNumber) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class LogSummary {
  @ApiProperty({ description: 'Between the first and last reading in the range.' }) km!: number;
  @ApiProperty() litres!: number;
  @ApiProperty({ description: 'In paise, in the range.' }) costPaise!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'Null with no distance to divide by.' }) costPerKmPaise!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'The newest reading, whatever the range.' }) lastOdometerKm!: number | null;
  @ApiProperty({ type: String, nullable: true, description: 'From the newest service entry.' }) nextServiceOn!: string | null;
  @ApiProperty({ type: Number, nullable: true }) nextServiceKm!: number | null;
  @ApiProperty({ description: 'The date has come or the reading has passed the distance.' }) serviceDue!: boolean;
}

export class VehicleLog {
  @ApiProperty({ type: [LogEntry] }) items!: LogEntry[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: LogSummary }) summary!: LogSummary;
}
