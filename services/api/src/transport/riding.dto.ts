import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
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
} from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const NOT_RIDING_SESSIONS = ['morning', 'evening', 'both'] as const;
export type NotRidingSession = (typeof NOT_RIDING_SESSIONS)[number];

export const NOT_RIDING_TODAY = ['none', ...NOT_RIDING_SESSIONS] as const;
export type NotRidingToday = (typeof NOT_RIDING_TODAY)[number];

export const STOP_CHANGE_KINDS = ['from_date', 'recurring'] as const;
export type StopChangeKind = (typeof STOP_CHANGE_KINDS)[number];

export const STOP_CHANGE_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn', 'ended'] as const;
export type StopChangeStatus = (typeof STOP_CHANGE_STATUSES)[number];

export class RidingStudentParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() studentId!: string;
}

export class NotRidingParams extends RidingStudentParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() notRidingId!: string;
}

export class StudentStopChangeParams extends RidingStudentParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() stopChangeId!: string;
}

export class StopChangeParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() stopChangeId!: string;
}

// ----------------------------------------------------------------- not riding

export class MarkNotRiding {
  @ApiProperty({ example: 'not-riding:7f3a', description: 'The phone’s key. Sending it again marks nothing new.' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  idempotencyKey!: string;

  @ApiProperty({ example: '2026-11-05' }) @Matches(DAY) from!: string;
  @ApiProperty({ example: '2026-11-05' }) @Matches(DAY) to!: string;
  @ApiProperty({ enum: NOT_RIDING_SESSIONS, enumName: 'NotRidingSession' }) @IsIn(NOT_RIDING_SESSIONS) session!: NotRidingSession;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class DeskMarkNotRiding extends MarkNotRiding {
  @ApiProperty({ format: 'uuid' }) @IsUUID() studentId!: string;
}

export class DeskNotRidingParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() notRidingId!: string;
}

export class NotRidingView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() studentName!: string;
  @ApiProperty({ example: '2026-11-05' }) from!: string;
  @ApiProperty({ example: '2026-11-05' }) to!: string;
  @ApiProperty({ enum: NOT_RIDING_SESSIONS, enumName: 'NotRidingSession' }) session!: NotRidingSession;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty() requestedBy!: string;
  @ApiProperty({ description: 'False once it has been called off.' }) active!: boolean;
  @ApiProperty({ type: String, nullable: true, example: 'R-04', description: 'The route the child rides on that first day.' })
  routeCode!: string | null;
}

export class NotRidingQuery {
  @ApiPropertyOptional({ example: '2026-11-01' }) @IsOptional() @Matches(DAY) from?: string;
  @ApiPropertyOptional({ example: '2026-11-30' }) @IsOptional() @Matches(DAY) to?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class NotRidingList {
  @ApiProperty({ type: [NotRidingView] }) items!: NotRidingView[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

// --------------------------------------------------------------- stop changes

export class AskStopChange {
  @ApiProperty({ example: 'stop-change:7f3a', description: 'The phone’s key. Sending it again asks nothing new.' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  idempotencyKey!: string;

  @ApiProperty({ format: 'uuid' }) @IsUUID() toStopId!: string;
  @ApiProperty({ enum: STOP_CHANGE_KINDS, enumName: 'StopChangeKind' }) @IsIn(STOP_CHANGE_KINDS) kind!: StopChangeKind;
  @ApiProperty({ example: '2026-11-07', description: 'The first day it applies.' }) @Matches(DAY) effectiveFrom!: string;

  @ApiPropertyOptional({ type: [Number], example: [5], description: 'ISO weekdays, Monday 1. Only for recurring.' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays?: number[];

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class StopChangeView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() studentName!: string;
  @ApiProperty({ example: 'R-04' }) fromRouteCode!: string;
  @ApiProperty() fromStopName!: string;
  @ApiProperty({ format: 'uuid' }) toRouteId!: string;
  @ApiProperty({ example: 'R-07' }) toRouteCode!: string;
  @ApiProperty({ format: 'uuid' }) toStopId!: string;
  @ApiProperty() toStopName!: string;
  @ApiProperty({ enum: STOP_CHANGE_KINDS, enumName: 'StopChangeKind' }) kind!: StopChangeKind;
  @ApiProperty({ example: '2026-11-07' }) effectiveFrom!: string;
  @ApiProperty({ type: [Number], nullable: true, example: [5] }) weekdays!: number[] | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ enum: STOP_CHANGE_STATUSES, enumName: 'StopChangeStatus' }) status!: StopChangeStatus;
  @ApiProperty({ type: String, nullable: true, description: 'What the desk said.' }) decisionReason!: string | null;
  @ApiProperty() requestedBy!: string;
  @ApiProperty({ example: '2026-11-04T09:12:00.000Z' }) requestedAt!: string;
}

export class DeskStopChangeView extends StopChangeView {
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Seats left on the route asked for, on the bus it has now. Null when it has no bus.',
  })
  seatsLeft!: number | null;
}

export class StopChangeQuery {
  @ApiPropertyOptional({ enum: STOP_CHANGE_STATUSES, enumName: 'StopChangeStatus' }) @IsOptional() @IsIn(STOP_CHANGE_STATUSES) status?: StopChangeStatus;
  @ApiPropertyOptional({ example: '2026-11-01', description: 'Asked on or after.' }) @IsOptional() @Matches(DAY) from?: string;
  @ApiPropertyOptional({ example: '2026-11-30', description: 'Asked on or before.' }) @IsOptional() @Matches(DAY) to?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class StopChangeList {
  @ApiProperty({ type: [DeskStopChangeView] }) items!: DeskStopChangeView[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty({ description: 'Waiting for the desk, whatever the filter.' }) pending!: number;
}

export class ApproveStopChange {
  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class RejectStopChange {
  @ApiProperty({ maxLength: 300, description: 'The parent reads this.' })
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  reason!: string;
}

// ---------------------------------------------------------- a parent's picture

export class StopOption {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true, example: '07:10' }) pickupAt!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '15:40' }) dropAt!: string | null;
}

export class RouteOption {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'R-04' }) code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: [StopOption] }) stops!: StopOption[];
}

export class RidingRequests {
  @ApiProperty({ type: [NotRidingView], description: 'Today’s and later, not called off.' }) notRiding!: NotRidingView[];
  @ApiProperty({ type: [StopChangeView], description: 'The latest, newest first.' }) stopChanges!: StopChangeView[];
  @ApiProperty({ type: [RouteOption], description: 'The active routes at the child’s campus.' }) routes!: RouteOption[];
}
