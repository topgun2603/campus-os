import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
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
import { TRIP_DIRECTION_SCHEMA, TRIP_DIRECTIONS, type TripDirection } from './transport.dto';

const KEY = /^[a-z0-9_]{1,40}$/;

export class PreTripItem {
  @ApiProperty({ example: 'first_aid' })
  @Matches(KEY, { message: 'key must be lower case letters, digits or underscores.' })
  key!: string;

  @ApiProperty({ example: 'First-aid box', maxLength: 120 })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  label!: string;
}

export class PreTripItemsInput {
  @ApiProperty({ type: [PreTripItem], description: 'The whole list, in order. An item left out is retired.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => PreTripItem)
  items!: PreTripItem[];
}

export class PreTripItems {
  @ApiProperty({ type: [PreTripItem] }) items!: PreTripItem[];
  @ApiProperty({ description: 'True until the school has saved a list of its own.' }) isPreset!: boolean;
}

export class PreTripResult extends PreTripItem {
  @ApiProperty() @IsBoolean() passed!: boolean;

  @ApiPropertyOptional({ maxLength: 300, description: 'What the crew saw, for a failed item.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class PreTripPhotoInput {
  @ApiProperty({ example: 'check:7f3a', description: 'The key the check was sent with.' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  checkKey!: string;
}

export class PreTripCheckParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() checkId!: string;
}

export class PreTripCheckInput {
  @ApiProperty({ example: 'check:7f3a', description: 'The phone’s key. Sending it again records nothing new.' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  idempotencyKey!: string;

  @ApiProperty({ format: 'uuid' }) @IsUUID() routeId!: string;
  @ApiProperty(TRIP_DIRECTION_SCHEMA) @IsIn(TRIP_DIRECTIONS) direction!: TripDirection;
  @ApiProperty({ description: 'When the crew made the check, which may be well before it reaches us.' }) @IsDateString() checkedAt!: string;

  @ApiProperty({ type: [PreTripResult], description: 'What the crew was asked and answered, kept as it was.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => PreTripResult)
  results!: PreTripResult[];
}

export class PreTripCheckView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) routeId!: string;
  @ApiProperty() routeCode!: string;
  @ApiProperty({ nullable: true, type: String }) vehicle!: string | null;
  @ApiProperty(TRIP_DIRECTION_SCHEMA) direction!: TripDirection;
  @ApiProperty({ example: '2026-11-04' }) serviceDate!: string;
  @ApiProperty({ format: 'date-time' }) checkedAt!: string;
  @ApiProperty({ type: [PreTripResult] }) results!: PreTripResult[];
  @ApiProperty() failedCount!: number;
  @ApiProperty() checkedBy!: string;
  @ApiProperty({ description: 'The crew filed a photo of the empty bus.' }) hasPhoto!: boolean;
}

export class RecordedPreTripCheck extends PreTripCheckView {
  @ApiProperty({ description: 'True when this key had already recorded the check.' }) replayed!: boolean;
}

export class PreTripCheckQuery {
  @ApiPropertyOptional({ example: '2026-11-01' }) @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional({ example: '2026-11-30' }) @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() routeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  failedOnly?: boolean;

  @ApiPropertyOptional({ minimum: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 100 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class PreTripItemCount {
  @ApiProperty() key!: string;
  @ApiProperty() label!: string;
  @ApiProperty() passed!: number;
  @ApiProperty() failed!: number;
}

export class PreTripCheckList {
  @ApiProperty({ type: [PreTripCheckView] }) items!: PreTripCheckView[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ type: [PreTripItemCount], description: 'Over every check in the range, not just this page.' }) byItem!: PreTripItemCount[];
}
