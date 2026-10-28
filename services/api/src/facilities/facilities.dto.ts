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
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const toNumber = ({ value }: { value: unknown }) => (value === undefined ? undefined : Number(value));

export const TICKET_PRIORITIES = ['low', 'normal', 'urgent'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_STATUSES = ['open', 'assigned', 'closed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_FILTERS = ['active', 'open', 'assigned', 'closed', 'all'] as const;
export type TicketFilter = (typeof TICKET_FILTERS)[number];

// ------------------------------------------------------------------ queries

export class FacilitiesCampusQuery {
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

export class TicketListQuery extends FacilitiesCampusQuery {
  @ApiPropertyOptional({
    enum: TICKET_FILTERS,
    default: 'active',
    description: 'active: open or assigned. open, assigned, closed: that state. all: every job.',
  })
  @IsOptional()
  @IsIn(TICKET_FILTERS)
  status?: TicketFilter;

  @ApiPropertyOptional({ example: 40, default: 50, maximum: 100 })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class BookingListQuery extends FacilitiesCampusQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'One space.' })
  @IsOptional()
  @IsUUID()
  spaceId?: string;

  @ApiPropertyOptional({ example: '2026-10-28T00:00:00+05:30', description: 'Bookings ending after this instant. Default: now.' })
  @IsOptional()
  @IsISO8601()
  from?: string;
}

export class StaffQuery extends FacilitiesCampusQuery {
  @ApiPropertyOptional({ example: 'iyer', description: 'Matches a name or an employee number, in any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;
}

export class TicketParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() ticketId!: string;
}
export class BookingParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() bookingId!: string;
}
export class SpaceParams {
  @ApiProperty({ format: 'uuid' }) @IsUUID() spaceId!: string;
}

// ----------------------------------------------------------------- answers

export class TicketView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ enum: ['room', 'space'] }) targetKind!: 'room' | 'space';
  @ApiProperty({ format: 'uuid' }) targetId!: string;
  @ApiProperty({ example: 'Block A / 204', description: 'The room (block and label) or the space’s name. Names no pupil.' })
  targetLabel!: string;
  @ApiProperty({ example: 'Ceiling fan will not start' }) title!: string;
  @ApiProperty({ type: String, nullable: true }) detail!: string | null;
  @ApiProperty({ enum: TICKET_PRIORITIES }) priority!: TicketPriority;
  @ApiProperty({ description: 'While open, the room is in maintenance and no bed in it is allotted.' }) closesRoom!: boolean;
  @ApiProperty({ enum: TICKET_STATUSES }) status!: TicketStatus;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) assignedStaffId!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'R. Iyer' }) assignedStaffName!: string | null;
  @ApiProperty({ type: String, nullable: true }) resolution!: string | null;
  @ApiProperty({ example: '2026-10-28T09:30:00.000Z' }) raisedAt!: string;
  @ApiProperty({ type: String, nullable: true }) closedAt!: string | null;
}

export class TicketPage {
  @ApiProperty({ type: [TicketView] }) items!: TicketView[];
  @ApiProperty({ example: 12, description: 'Within this caller’s campuses and filter.' }) total!: number;
}

export class SpaceView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'Auditorium' }) name!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Hall' }) kind!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 400 }) capacity!: number | null;
  @ApiProperty() bookable!: boolean;
  @ApiProperty({ example: 2, description: 'Bookings from now that still hold the space.' }) upcomingBookings!: number;
}

export class SpaceList {
  @ApiProperty({ type: [SpaceView] }) items!: SpaceView[];
}

export class BookingView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ format: 'uuid' }) spaceId!: string;
  @ApiProperty({ example: 'Auditorium' }) spaceName!: string;
  @ApiProperty({ example: '2026-10-30T04:30:00.000Z' }) startsAt!: string;
  @ApiProperty({ example: '2026-10-30T06:30:00.000Z' }) endsAt!: string;
  @ApiProperty({ example: 'Annual day rehearsal' }) purpose!: string;
  @ApiProperty({ enum: ['booked', 'cancelled'] }) status!: 'booked' | 'cancelled';
  @ApiProperty({ example: 'Principal' }) bookedBy!: string;
}

export class BookingList {
  @ApiProperty({ type: [BookingView] }) items!: BookingView[];
}

export class RoomOption {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'Block A / 204' }) label!: string;
}

export class RoomOptionList {
  @ApiProperty({ type: [RoomOption] }) items!: RoomOption[];
}

export class MaintenanceStaff {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'R. Iyer' }) displayName!: string;
  @ApiProperty({ example: 'EMP-0041' }) staffCode!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
}

export class MaintenanceStaffList {
  @ApiProperty({ type: [MaintenanceStaff] }) items!: MaintenanceStaff[];
}

export class FacilitiesOverview {
  @ApiProperty({ example: 7 }) openTickets!: number;
  @ApiProperty({ example: 2 }) urgentTickets!: number;
  @ApiProperty({ example: 3 }) roomsInMaintenance!: number;
  @ApiProperty({ example: 5 }) spaces!: number;
  @ApiProperty({ example: 4 }) upcomingBookings!: number;
}

// ---------------------------------------------------------------- writing

export class RaiseTicket {
  @ApiPropertyOptional({ format: 'uuid', description: 'A hostel room. Name this or spaceId, not both.' })
  @IsOptional()
  @IsUUID()
  roomId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A space. Name this or roomId, not both.' })
  @IsOptional()
  @IsUUID()
  spaceId?: string;

  @ApiProperty({ example: 'Ceiling fan will not start' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  detail?: string;

  @ApiPropertyOptional({ enum: TICKET_PRIORITIES, default: 'normal' })
  @IsOptional()
  @IsIn(TICKET_PRIORITIES)
  priority?: TicketPriority;

  @ApiPropertyOptional({ default: false, description: 'Room only: take the room out of use until the job is closed.' })
  @IsOptional()
  @IsBoolean()
  closesRoom?: boolean;
}

export class AssignTicket {
  @ApiProperty({ format: 'uuid', description: 'A member of staff at the job’s campus.' })
  @IsUUID()
  staffId!: string;
}

export class CloseTicket {
  @ApiProperty({ example: 'Capacitor replaced', description: 'What was done; required.' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  resolution!: string;
}

export class CreateSpace {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: 'Auditorium' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'Hall' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  kind?: string;

  @ApiPropertyOptional({ example: 400 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  capacity?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  bookable?: boolean;
}

export class BookSpace {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  spaceId!: string;

  @ApiProperty({ example: '2026-10-30T10:00:00+05:30', description: 'Start of the booking, with an offset.' })
  @IsISO8601({ strict: true })
  startsAt!: string;

  @ApiProperty({ example: '2026-10-30T12:00:00+05:30', description: 'End of the booking. Half open: the next booking may start at this instant.' })
  @IsISO8601({ strict: true })
  endsAt!: string;

  @ApiProperty({ example: 'Annual day rehearsal' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  purpose!: string;
}
