import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { NOT_RIDING_TODAY, type NotRidingToday } from './riding.dto';

export const VEHICLE_KINDS = ['bus', 'van', 'car'] as const;
export type VehicleKind = (typeof VEHICLE_KINDS)[number];

export const CREW_DUTIES = ['driver', 'attendant'] as const;
export type CrewDuty = (typeof CREW_DUTIES)[number];

export const BOARDING_KINDS = ['board', 'alight'] as const;
export type BoardingKind = (typeof BOARDING_KINDS)[number];

export const PAPER_STATES = ['ok', 'due_soon', 'expired'] as const;
export type PaperState = (typeof PAPER_STATES)[number];

const SENSITIVE =
  'Where a pupil boards and when is child-safety data. It is read only with the transport permission and only ' +
  'within reach: the campus for the office, a guardian’s own children, and for a driver or attendant only the ' +
  'route they crew, today. Kept 90 days (ADR-0019).';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// ----------------------------------------------------------------- params

export class TransportCampusQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'One campus. Omitted, every campus the caller reaches. A campus they do not reach narrows to nothing.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class RouteParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() routeId!: string;
}
export class AssignmentParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() assignmentId!: string;
}
export class StudentParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() studentId!: string;
}

// ---------------------------------------------------------------- answers

export class PaperCheck {
  @ApiProperty({ enum: ['fitness', 'permit', 'insurance'] }) paper!: 'fitness' | 'permit' | 'insurance';
  @ApiProperty({ example: '2027-03-31' }) expiresOn!: string;
  @ApiProperty({
    enum: PAPER_STATES,
    description: 'expired: the date has passed. due_soon: within 30 days. A lapsed paper is flagged, never hidden.',
  })
  state!: PaperState;
}

export class VehicleView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'KA01AB1234' }) registrationNo!: string;
  @ApiProperty({ enum: VEHICLE_KINDS }) kind!: VehicleKind;
  @ApiProperty({ example: 40 }) capacity!: number;
  @ApiProperty({ enum: ['active', 'retired'] }) status!: 'active' | 'retired';
  @ApiProperty({ type: [PaperCheck] }) papers!: PaperCheck[];
  @ApiProperty({
    type: [String],
    example: ['fitness_expired'],
    description: 'One per paper not ok: `<paper>_expired` or `<paper>_due_soon`. Empty when all three are in date.',
  })
  flags!: string[];
}

export class VehicleList {
  @ApiProperty({ type: [VehicleView] }) items!: VehicleView[];
}

export class CrewView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) staffId!: string;
  @ApiProperty({ example: 'Suresh Prasad' }) name!: string;
  @ApiProperty({ enum: CREW_DUTIES }) duty!: CrewDuty;
  @ApiProperty({ type: String, nullable: true }) licenceNo!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2028-01-31' }) licenceExpiresOn!: string | null;
}

export class CrewSearchQuery extends TransportCampusQuery {
  @ApiPropertyOptional({ example: 'suresh', description: 'Matches a name, in any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;

  @ApiPropertyOptional({ enum: CREW_DUTIES, description: 'Only drivers, or only attendants.' })
  @IsOptional()
  @IsIn(CREW_DUTIES)
  duty?: CrewDuty;

  @ApiPropertyOptional({ example: 10, default: 10, maximum: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(25)
  pageSize?: number;
}

/** What assigning a route needs to know about a crew member, and nothing from the HR register. */
export class CrewMember {
  @ApiProperty({ format: 'uuid', description: 'The transport crew id, as a route names it.' }) id!: string;
  @ApiProperty({ example: 'Suresh Prasad' }) name!: string;
  @ApiProperty({ enum: CREW_DUTIES }) duty!: CrewDuty;
  @ApiProperty({ type: String, nullable: true, example: '2028-01-31', description: 'Drivers only.' })
  licenceExpiresOn!: string | null;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'Main' }) branchName!: string;
}

export class CrewList {
  @ApiProperty({ type: [CrewMember] }) items!: CrewMember[];
}

export class StopView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 1 }) seq!: number;
  @ApiProperty({ example: 'Indiranagar 100ft Rd' }) name!: string;
  @ApiProperty({ example: 12.971599 }) lat!: number;
  @ApiProperty({ example: 77.640862 }) lng!: number;
  @ApiProperty({ example: 100, description: 'The geofence: a circle of this many metres around the point.' })
  radiusM!: number;
  @ApiProperty({ type: String, nullable: true, example: '07:10' }) pickupAt!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '15:40' }) dropAt!: string | null;
}

export class RouteVehicle {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'KA01AB1234' }) registrationNo!: string;
  @ApiProperty({ example: 40 }) capacity!: number;
  @ApiProperty({ type: [String], example: [] }) flags!: string[];
}

export const ROUTE_WARNINGS = ['fitness_expired', 'licence_expired'] as const;
export type RouteWarning = (typeof ROUTE_WARNINGS)[number];

export class RouteCrew {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Suresh Prasad' }) name!: string;
}

export class RouteView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'R-04' }) code!: string;
  @ApiProperty({ example: 'Indiranagar loop' }) name!: string;
  @ApiProperty({ enum: ['active', 'retired'] }) status!: 'active' | 'retired';
  @ApiProperty({ type: RouteVehicle, nullable: true }) vehicle!: RouteVehicle | null;
  @ApiProperty({ type: RouteCrew, nullable: true }) driver!: RouteCrew | null;
  @ApiProperty({ type: RouteCrew, nullable: true }) attendant!: RouteCrew | null;
  @ApiProperty({
    enum: ROUTE_WARNINGS,
    enumName: 'RouteWarning',
    isArray: true,
    description: 'A warning, never a refusal: the school decides.',
  })
  warnings!: RouteWarning[];
  @ApiProperty({ example: 31, description: 'Pupils assigned to the route now. Names are in the manifest.' })
  riders!: number;
  @ApiProperty({ type: [StopView] }) stops!: StopView[];
}

export class RouteList {
  @ApiProperty({ type: [RouteView] }) items!: RouteView[];
}

export class AssignmentView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ example: 'Ishita Sharma' }) studentName!: string;
  @ApiProperty({ format: 'uuid' }) routeId!: string;
  @ApiProperty({ example: 'R-04' }) routeCode!: string;
  @ApiProperty({ format: 'uuid' }) stopId!: string;
  @ApiProperty({ example: 'Indiranagar 100ft Rd' }) stopName!: string;
  @ApiProperty({ example: '2026-10-28' }) startsOn!: string;
  @ApiProperty({ type: String, nullable: true }) endsOn!: string | null;
}

export class BoardingView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) routeId!: string;
  @ApiProperty({ format: 'uuid' }) stopId!: string;
  @ApiProperty({ example: 'Indiranagar 100ft Rd' }) stopName!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ enum: BOARDING_KINDS }) kind!: BoardingKind;
  @ApiProperty({ example: '2026-10-28T01:42:10.000Z' }) occurredAt!: string;
  @ApiProperty({ example: '2026-10-28', description: 'The school’s day of occurredAt.' }) serviceDate!: string;
  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: 'Whether the device was inside the stop’s geofence. Null when the device sent no position.',
  })
  insideGeofence!: boolean | null;
}

export class RecordedBoarding extends BoardingView {
  @ApiProperty({
    description:
      'True when this key had already been recorded: the answer is the event written the first time, and nothing ' +
      'new was written.',
  })
  replayed!: boolean;
}

export class ManifestPupil {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ example: 'Ishita Sharma' }) name!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Grade 8 A' }) label!: string | null;
  @ApiProperty({ enum: [...BOARDING_KINDS, 'none'], description: 'Their last event today, or none.' })
  lastToday!: BoardingKind | 'none';

  @ApiProperty({ enum: NOT_RIDING_TODAY, enumName: 'NotRidingToday', description: 'A guardian said so today. Why stays with the desk.' })
  notRiding!: NotRidingToday;
}

export class ManifestStop extends StopView {
  @ApiProperty({ type: [ManifestPupil], description: SENSITIVE }) pupils!: ManifestPupil[];
}

export class Manifest {
  @ApiProperty({ format: 'uuid' }) routeId!: string;
  @ApiProperty({ example: 'R-04' }) code!: string;
  @ApiProperty({ example: 'Indiranagar loop' }) name!: string;
  @ApiProperty({ example: '2026-10-28', description: 'Today, at the school. A manifest is only ever today’s.' })
  serviceDate!: string;
  @ApiProperty({ type: RouteVehicle, nullable: true }) vehicle!: RouteVehicle | null;
  @ApiProperty({ type: [ManifestStop] }) stops!: ManifestStop[];
  @ApiProperty({ type: [BoardingView], description: SENSITIVE }) events!: BoardingView[];
}

export class PupilTransport {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ type: AssignmentView, nullable: true, description: SENSITIVE }) assignment!: AssignmentView | null;
  @ApiProperty({ type: StopView, nullable: true, description: 'Today’s, which a weekly stop can make another than the assignment’s.' })
  stop!: StopView | null;
  @ApiProperty({ type: String, nullable: true, example: 'R-04', description: 'The route ridden today.' }) routeCodeToday!: string | null;
  @ApiProperty({ enum: NOT_RIDING_TODAY, enumName: 'NotRidingToday' }) notRidingToday!: NotRidingToday;
  @ApiProperty({ type: [BoardingView], description: `Today’s. ${SENSITIVE}` }) today!: BoardingView[];
}

// ---------------------------------------------------------------- writing

export class CreateVehicle {
  @ApiProperty({ format: 'uuid' }) @IsUUID() branchId!: string;

  @ApiProperty({ example: 'KA 01 AB 1234', description: 'Spaces and hyphens are dropped and letters upper-cased.' })
  @IsString()
  @MinLength(4)
  @MaxLength(20)
  registrationNo!: string;

  @ApiProperty({ enum: VEHICLE_KINDS }) @IsIn(VEHICLE_KINDS) kind!: VehicleKind;

  @ApiProperty({ example: 40, minimum: 1, maximum: 120 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(120)
  capacity!: number;

  @ApiProperty({ example: '2027-03-31' }) @IsDateString({ strict: true }) fitnessExpiresOn!: string;
  @ApiProperty({ example: '2027-03-31' }) @IsDateString({ strict: true }) permitExpiresOn!: string;
  @ApiProperty({ example: '2027-03-31' }) @IsDateString({ strict: true }) insuranceExpiresOn!: string;
}

export class CreateCrew {
  @ApiProperty({ format: 'uuid', description: 'A member of staff at the campus.' }) @IsUUID() staffId!: string;
  @ApiProperty({ enum: CREW_DUTIES }) @IsIn(CREW_DUTIES) duty!: CrewDuty;

  @ApiPropertyOptional({ example: 'KA0120190001234', description: 'Required for a driver.' })
  @ValidateIf((o: CreateCrew) => o.duty === 'driver' || o.licenceNo !== undefined)
  @IsString()
  @MinLength(4)
  @MaxLength(30)
  licenceNo?: string;

  @ApiPropertyOptional({ example: '2030-01-31', description: 'Required for a driver.' })
  @ValidateIf((o: CreateCrew) => o.duty === 'driver' || o.licenceExpiresOn !== undefined)
  @IsDateString({ strict: true })
  licenceExpiresOn?: string;
}

export class CreateRoute {
  @ApiProperty({ format: 'uuid' }) @IsUUID() branchId!: string;
  @ApiProperty({ example: 'R-04' }) @IsString() @MinLength(1) @MaxLength(20) code!: string;
  @ApiProperty({ example: 'Indiranagar loop' }) @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() vehicleId?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() driverId?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() attendantId?: string;
}

export class UpdateRoute {
  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Another vehicle, or null for none. One with fewer seats than the route has riders is refused.',
  })
  @IsOptional()
  @IsUUID()
  vehicleId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true }) @IsOptional() @IsUUID() driverId?: string | null;
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) @IsOptional() @IsUUID() attendantId?: string | null;
}

export class CreateStop {
  @ApiProperty({ example: 1, description: 'Its place along the route, from 1.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  seq!: number;

  @ApiProperty({ example: 'Indiranagar 100ft Rd' }) @IsString() @MinLength(1) @MaxLength(120) name!: string;

  @ApiProperty({ example: 12.971599 }) @Type(() => Number) @IsNumber() @Min(-90) @Max(90) lat!: number;
  @ApiProperty({ example: 77.640862 }) @Type(() => Number) @IsNumber() @Min(-180) @Max(180) lng!: number;

  @ApiPropertyOptional({ example: 100, default: 100, minimum: 20, maximum: 1000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(20)
  @Max(1000)
  radiusM?: number;

  @ApiPropertyOptional({ example: '07:10' }) @IsOptional() @Matches(TIME) pickupAt?: string;
  @ApiPropertyOptional({ example: '15:40' }) @IsOptional() @Matches(TIME) dropAt?: string;
}

export class AssignPupil {
  @ApiProperty({ format: 'uuid' }) @IsUUID() studentId!: string;
  @ApiProperty({ format: 'uuid', description: 'The stop the pupil boards at; its route is the assignment’s.' })
  @IsUUID()
  stopId!: string;
}

export class RecordBoarding {
  @ApiProperty({
    example: 'dev-7f3a:2026-10-28:0042',
    description: 'The device’s key for this one tap. Sending it again records nothing new and answers the first event.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  idempotencyKey!: string;

  @ApiProperty({ format: 'uuid' }) @IsUUID() routeId!: string;
  @ApiProperty({ format: 'uuid' }) @IsUUID() stopId!: string;
  @ApiProperty({ format: 'uuid' }) @IsUUID() studentId!: string;
  @ApiProperty({ enum: BOARDING_KINDS }) @IsIn(BOARDING_KINDS) kind!: BoardingKind;

  @ApiProperty({ example: '2026-10-28T01:42:10.000Z', description: 'When the device saw it.' })
  @IsDateString()
  occurredAt!: string;

  @ApiPropertyOptional({ example: 12.9716 }) @IsOptional() @Type(() => Number) @IsNumber() @Min(-90) @Max(90) lat?: number;
  @ApiPropertyOptional({ example: 77.6409 }) @IsOptional() @Type(() => Number) @IsNumber() @Min(-180) @Max(180) lng?: number;
}

// ------------------------------------------------------- trips (S4-TRA-02)

export const TRIP_DIRECTIONS = ['to_school', 'from_school'] as const;
export type TripDirection = (typeof TRIP_DIRECTIONS)[number];

/**
 * Named, because the Dart generator merges identical inline enums and calls the
 * result after whichever schema it met first: adding a schema renamed the type
 * the crew's phone starts a trip with.
 */
export const TRIP_DIRECTION_SCHEMA = { enum: TRIP_DIRECTIONS, enumName: 'TripDirection' } as const;

/** The most fixes one post may carry: a few minutes offline at one every few seconds. */
export const MAX_FIXES_PER_POST = 500;

export class TripParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() tripId!: string;
}

export class StartTrip {
  @ApiProperty({
    example: 'dev-7f3a:trip:2026-10-31:am',
    description: 'The device’s key for this Start press. Sending it again starts nothing new and answers the first trip.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  idempotencyKey!: string;

  @ApiProperty({ format: 'uuid' }) @IsUUID() routeId!: string;
  @ApiProperty(TRIP_DIRECTION_SCHEMA) @IsIn(TRIP_DIRECTIONS) direction!: TripDirection;

  @ApiProperty({ example: '2026-10-31T01:50:00.000Z', description: 'When the crew pressed Start, by the phone’s clock.' })
  @IsDateString()
  startedAt!: string;
}

export class EndTrip {
  @ApiProperty({ example: '2026-10-31T02:45:00.000Z', description: 'When the crew pressed End, by the phone’s clock.' })
  @IsDateString()
  endedAt!: string;
}

export class TripView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) routeId!: string;
  @ApiProperty({ example: 'R-7' }) routeCode!: string;
  @ApiProperty(TRIP_DIRECTION_SCHEMA) direction!: TripDirection;
  @ApiProperty({ example: '2026-10-31' }) serviceDate!: string;
  @ApiProperty() startedAt!: string;
  @ApiProperty({ nullable: true, type: String }) endedAt!: string | null;
}

export class StartedTrip extends TripView {
  @ApiProperty({
    description: 'True when this key, or this trip’s End, had already been recorded: nothing new was written.',
  })
  replayed!: boolean;
}

export class Fix {
  @ApiProperty({ example: '2026-10-31T01:52:05.000Z', description: 'When the phone took the fix.' })
  @IsDateString()
  recordedAt!: string;

  @ApiProperty({ example: 11.0168 }) @Type(() => Number) @IsNumber() @Min(-90) @Max(90) lat!: number;
  @ApiProperty({ example: 76.9558 }) @Type(() => Number) @IsNumber() @Min(-180) @Max(180) lng!: number;

  @ApiPropertyOptional({ example: 32.5, description: 'km/h, as the phone reported it.' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(250)
  speedKmh?: number;

  @ApiPropertyOptional({ example: 270, description: 'Degrees clockwise from north.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(359)
  heading?: number;

  @ApiPropertyOptional({ example: 8, description: 'The phone’s own estimate of its error, in metres.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000)
  accuracyM?: number;
}

export class PostFixes {
  @ApiProperty({ type: [Fix], maxItems: MAX_FIXES_PER_POST })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FIXES_PER_POST)
  @ValidateNested({ each: true })
  @Type(() => Fix)
  fixes!: Fix[];
}

export class FixesReceived {
  @ApiProperty({ description: 'Fixes written now.' }) accepted!: number;
  @ApiProperty({ description: 'Fixes already held for this trip at that moment: a replay, written nothing.' })
  duplicates!: number;
  @ApiProperty({ description: 'Fixes from before Start or after End: dropped, since location is shared only during a trip.' })
  outside!: number;
}

export class LivePosition {
  @ApiProperty({ example: 11.0168 }) lat!: number;
  @ApiProperty({ example: 76.9558 }) lng!: number;
  @ApiProperty({ nullable: true, type: Number }) speedKmh!: number | null;
  @ApiProperty({ nullable: true, type: Number }) heading!: number | null;
  @ApiProperty() recordedAt!: string;
  @ApiProperty({ description: 'No fix for over two minutes: the phone may be out of signal.' }) stale!: boolean;
}

export class LiveRoute {
  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'Null when the pupil rides no route today.' })
  routeId!: string | null;
  @ApiProperty({ type: TripView, nullable: true, description: 'The trip running now, if any.' })
  trip!: TripView | null;
  @ApiProperty({ type: LivePosition, nullable: true, description: 'Where the bus is: null with no trip running, or before its first fix.' })
  position!: LivePosition | null;
}
