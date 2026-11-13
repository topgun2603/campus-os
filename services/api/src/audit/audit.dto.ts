import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

/** The handoff's `?entity=&actor=&from=&to=`, plus what paging needs. */
export class SearchAuditQuery {
  @ApiPropertyOptional({
    description: 'Entity type, e.g. "student" or "invoice".',
    example: 'student',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  entity?: string;

  @ApiPropertyOptional({ description: 'One particular record.', format: 'uuid' })
  @IsOptional()
  @IsUUID()
  entityId?: string;

  @ApiPropertyOptional({ description: 'Who did it.', format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actor?: string;

  @ApiPropertyOptional({ description: 'Inclusive.', example: '2026-09-01T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'Exclusive.', example: '2026-10-01T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({
    description: 'From a previous response. Paging is by cursor, not page number.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @ApiPropertyOptional({ example: 50, default: 50, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

/** The list's filters without paging: a download is the whole filtered set. */
export class ExportAuditQuery {
  @ApiPropertyOptional({ description: 'Entity type, e.g. "student" or "invoice".', example: 'student' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  entity?: string;

  @ApiPropertyOptional({ description: 'One particular record.', format: 'uuid' })
  @IsOptional()
  @IsUUID()
  entityId?: string;

  @ApiPropertyOptional({ description: 'Who did it.', format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actor?: string;

  @ApiPropertyOptional({ description: 'Inclusive. With neither from nor to, the last 90 days.', example: '2026-09-01T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'Exclusive.', example: '2026-10-01T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class AuditEntry {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '2026-09-06T10:14:02.113Z' })
  occurredAt!: string;

  @ApiProperty({ example: 'invoice.voided' })
  action!: string;

  @ApiProperty({ example: 'invoice' })
  entityType!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  entityId?: string | null;

  @ApiPropertyOptional({ example: 'Lakshmi Raghavan', description: 'Kept even after the account is deleted.' })
  actorLabel?: string | null;

  @ApiPropertyOptional({
    example: 'principal',
    description: 'What they were acting as at the time, which is not what they hold now.',
  })
  actorRole?: string | null;

  @ApiProperty({ example: 'user', enum: ['user', 'system', 'ai'] })
  actorKind!: string;

  @ApiPropertyOptional()
  summary?: string | null;

  @ApiPropertyOptional({ description: 'Why, where the action called for one.' })
  reason?: string | null;

  @ApiPropertyOptional({
    example: 'Support: priya@campus-os.example',
    description: 'Present when a platform operator was acting as this user.',
  })
  impersonatedBy?: string | null;

  @ApiProperty({
    example: true,
    description:
      'Whether this event recorded a before and after. The values themselves are not ' +
      'returned here — see the description on this endpoint.',
  })
  hasChanges!: boolean;
}

export class AuditPage {
  @ApiProperty({ type: [AuditEntry] })
  items!: AuditEntry[];

  @ApiPropertyOptional({
    description: 'Pass as `cursor` for the next page. Absent when there are no more.',
  })
  nextCursor?: string | null;
}
