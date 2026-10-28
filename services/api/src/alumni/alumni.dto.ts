import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const toNumber = ({ value }: { value: unknown }) => (value === undefined ? undefined : Number(value));

export const OPT_IN_SOURCES = ['form', 'email', 'event', 'in_person', 'phone', 'other'] as const;
export type OptInSource = (typeof OPT_IN_SOURCES)[number];

export const GIVE_BACK_KINDS = ['career_talk', 'mentorship', 'internship', 'content', 'other'] as const;
export type GiveBackKind = (typeof GIVE_BACK_KINDS)[number];

// ------------------------------------------------------------------ queries

export class AlumniCampusQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'One campus. Omitted, every campus the caller’s grants reach; one they do not reach narrows to nothing.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class AlumniListQuery extends AlumniCampusQuery {
  @ApiPropertyOptional({ example: 'malhotra', description: 'A name, in any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;

  @ApiPropertyOptional({ example: 2004 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1900)
  @Max(2200)
  batchYear?: number;

  @ApiPropertyOptional({ enum: ['active', 'opted_out', 'all'], default: 'active' })
  @IsOptional()
  @IsIn(['active', 'opted_out', 'all'])
  status?: 'active' | 'opted_out' | 'all';

  @ApiPropertyOptional({ default: 50, maximum: 200 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

export class AlumnusParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() alumnusId!: string;
}

// ------------------------------------------------------------------- bodies

export class RecordAlumnus {
  @ApiProperty({ format: 'uuid' }) @IsUUID() branchId!: string;
  @ApiPropertyOptional({ format: 'uuid', description: 'The pupil record they were, when the school still has it.' })
  @IsOptional()
  @IsUUID()
  studentId?: string;
  @ApiProperty({ example: 'Rakesh Malhotra' }) @IsString() @MinLength(1) @MaxLength(120) fullName!: string;
  @ApiProperty({ example: 2004, description: 'The year they left.' })
  @IsInt()
  @Min(1900)
  @Max(2200)
  batchYear!: number;
  @ApiProperty({ enum: OPT_IN_SOURCES, description: 'How they asked to be on the register. There is no row without one.' })
  @IsIn(OPT_IN_SOURCES)
  optInSource!: OptInSource;
  @ApiPropertyOptional({ description: 'They agreed to be contacted. Without it, no email or phone is held.' })
  @IsOptional()
  @IsBoolean()
  contactConsent?: boolean;
  @ApiPropertyOptional({ example: 'rakesh@example.com' }) @IsOptional() @IsString() @MaxLength(200) email?: string;
  @ApiPropertyOptional({ example: '+919812345678' }) @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @ApiPropertyOptional({ example: 'Pune' }) @IsOptional() @IsString() @MaxLength(80) city?: string;
  @ApiPropertyOptional({ example: 'Structural engineer' }) @IsOptional() @IsString() @MaxLength(120) occupation?: string;
}

export class SetContactConsent {
  @ApiProperty({ description: 'false withdraws it, and clears the email and phone held.' })
  @IsBoolean()
  given!: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) phone?: string;
}

export class OptOut {
  @ApiPropertyOptional({ example: 'Asked by email on 3 Nov' }) @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class RecordGiveBack {
  @ApiProperty({ enum: GIVE_BACK_KINDS }) @IsIn(GIVE_BACK_KINDS) kind!: GiveBackKind;
  @ApiProperty({ example: 'Career talk to grades 11 and 12 on civil engineering' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  note!: string;
  @ApiProperty({ example: '2026-10-20' })
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  happenedOn!: string;
}

// ----------------------------------------------------------------- answers

export class AlumnusView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) studentId!: string | null;
  @ApiProperty() fullName!: string;
  @ApiProperty() batchYear!: number;
  @ApiProperty({ enum: ['active', 'opted_out'] }) status!: 'active' | 'opted_out';
  @ApiProperty({ enum: OPT_IN_SOURCES }) optInSource!: OptInSource;
  @ApiProperty() optedInAt!: string;
  @ApiProperty() contactConsent!: boolean;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) city!: string | null;
  @ApiProperty({ type: String, nullable: true }) occupation!: string | null;
  @ApiProperty({ description: 'Give-back recorded against them.' }) giveBackCount!: number;
}

export class AlumniPage {
  @ApiProperty({ type: [AlumnusView] }) items!: AlumnusView[];
  @ApiProperty() total!: number;
}

export class GiveBackView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) alumnusId!: string;
  @ApiProperty() alumnusName!: string;
  @ApiProperty() batchYear!: number;
  @ApiProperty({ enum: GIVE_BACK_KINDS }) kind!: GiveBackKind;
  @ApiProperty() note!: string;
  @ApiProperty() happenedOn!: string;
}

export class GiveBackKindCount {
  @ApiProperty({ enum: GIVE_BACK_KINDS }) kind!: GiveBackKind;
  @ApiProperty({ description: 'Entries recorded this financial year.' }) entries!: number;
  @ApiProperty({ description: 'Different alumni behind them.' }) alumni!: number;
}

export class GiveBackSummary {
  @ApiProperty({ type: [GiveBackKindCount] }) byKind!: GiveBackKindCount[];
  @ApiProperty({ type: [GiveBackView] }) recent!: GiveBackView[];
}

export class AlumniOverview {
  @ApiProperty({ description: 'Alumni on the register who have not opted out.' }) onRecord!: number;
  @ApiProperty({ description: 'Of them, registered this financial year.' }) newThisYear!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'The earliest batch on record.' }) earliestBatch!: number | null;
  @ApiProperty({ description: 'Who may be contacted.' }) contactable!: number;
  @ApiProperty({ description: 'Alumni with a mentorship recorded this financial year.' }) mentors!: number;
}
