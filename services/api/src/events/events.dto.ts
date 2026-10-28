import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export const EVENT_STATUSES = ['draft', 'published', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const AUDIENCE_KINDS = ['campus', 'class', 'section'] as const;
export type AudienceKind = (typeof AUDIENCE_KINDS)[number];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MESSAGE = (field: string) => `${field} must be YYYY-MM-DD`;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIME_MESSAGE = (field: string) => `${field} must be HH:MM on a 24-hour clock`;

export class EventsQuery {
  @ApiPropertyOptional({ example: '2026-11-01', description: 'The first day to cover. Omitted, the start of this month.' })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE('from') })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30', description: 'The last day to cover. Omitted, a month after from.' })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE('to') })
  to?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'One campus. A campus the caller does not reach narrows to nothing.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: EVENT_STATUSES, description: 'Only events in this state. Readers without W see published ones only whatever is asked.' })
  @IsOptional()
  @IsIn(EVENT_STATUSES)
  status?: EventStatus;
}

export class EventAudience {
  @ApiProperty({
    enum: AUDIENCE_KINDS,
    description: 'campus: everybody at the campus. class: one class. section: one section.',
  })
  kind!: AudienceKind;

  @ApiProperty({ format: 'uuid', nullable: true, type: String }) classId!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) sectionId!: string | null;

  @ApiProperty({
    nullable: true,
    type: String,
    example: 'Grade 8 A',
    description: 'The class or section by name. Null for the whole campus.',
  })
  label!: string | null;
}

export class SchoolEvent {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) branchId!: string;
  @ApiProperty({ example: 'Annual sports day' }) title!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Main ground' }) location!: string | null;
  @ApiProperty({ example: '2026-12-12', description: 'The first day, inclusive.' }) startsOn!: string;
  @ApiProperty({ example: '2026-12-12', description: 'The last day, inclusive.' }) endsOn!: string;
  @ApiProperty({ type: String, nullable: true, example: '09:00', description: 'School time. Null with endsAt: an all-day event.' })
  startsAt!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '13:30' }) endsAt!: string | null;
  @ApiProperty({ type: EventAudience }) audience!: EventAudience;
  @ApiProperty({ enum: EVENT_STATUSES }) status!: EventStatus;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) publishedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) cancelledAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) cancelReason!: string | null;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class EventList {
  @ApiProperty({ example: '2026-11-01' }) from!: string;
  @ApiProperty({ example: '2026-11-30' }) to!: string;
  @ApiProperty({ type: [SchoolEvent], description: 'Every event that overlaps the window, earliest first.' })
  events!: SchoolEvent[];
}

class EventFields {
  @ApiProperty({ example: 'Annual sports day' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title!: string;
}

export class AudienceInput {
  @ApiPropertyOptional({ format: 'uuid', description: 'A class at the campus. Omit both for the whole campus.' })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A section at the campus. Not with classId.' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;
}

export class CreateEvent extends EventFields {
  @ApiProperty({ format: 'uuid', description: 'The campus the event is at.' })
  @IsUUID()
  branchId!: string;

  @ApiPropertyOptional({ example: 'Bring a water bottle and your house colours.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ example: 'Main ground' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @ApiProperty({ example: '2026-12-12' })
  @Matches(DAY, { message: DAY_MESSAGE('startsOn') })
  startsOn!: string;

  @ApiPropertyOptional({ example: '2026-12-12', description: 'Omitted, the event is one day.' })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE('endsOn') })
  endsOn?: string;

  @ApiPropertyOptional({ example: '09:00', description: 'With endsAt, or neither.' })
  @IsOptional()
  @Matches(TIME, { message: TIME_MESSAGE('startsAt') })
  startsAt?: string;

  @ApiPropertyOptional({ example: '13:30' })
  @IsOptional()
  @Matches(TIME, { message: TIME_MESSAGE('endsAt') })
  endsAt?: string;

  @ApiPropertyOptional({ type: AudienceInput, description: 'Omitted, the whole campus.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => AudienceInput)
  audience?: AudienceInput;
}

export class UpdateEvent {
  @ApiPropertyOptional({ example: 'Annual sports day' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Null removes it; omitted leaves it.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string | null;

  @ApiPropertyOptional({ example: '2026-12-12' })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE('startsOn') })
  startsOn?: string;

  @ApiPropertyOptional({ example: '2026-12-12', description: 'A new start with no new end moves the event and keeps its length.' })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE('endsOn') })
  endsOn?: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '09:00', description: 'Null with endsAt null makes it all-day.' })
  @IsOptional()
  @Matches(TIME, { message: TIME_MESSAGE('startsAt') })
  startsAt?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '13:30' })
  @IsOptional()
  @Matches(TIME, { message: TIME_MESSAGE('endsAt') })
  endsAt?: string | null;

  @ApiPropertyOptional({ type: AudienceInput, description: 'Replaces the audience. An empty object is the whole campus.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => AudienceInput)
  audience?: AudienceInput;
}

export class CancelEvent {
  @ApiPropertyOptional({ example: 'Rain forecast; we will fix a new date.', description: 'Shown to the people the event was published to.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class EventParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  eventId!: string;
}
