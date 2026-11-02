import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UnauthorizedException,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsISO8601, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';

/**
 * Announcements from the platform to every school (owner, 2026-11-01,
 * S4-PLT-17): maintenance notices, new features, release notes. Written by
 * the platform in its own tenant (migration 0215) behind platform_tenants A;
 * read by every signed-in console through app_live_announcements, which
 * returns only what is live and only its words.
 */
export const TONES = ['info', 'maintenance', 'feature'] as const;

export class LiveAnnouncement {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() body!: string;
  @ApiProperty({ enum: TONES }) tone!: (typeof TONES)[number];
  @ApiProperty({ format: 'date-time' }) startsAt!: string;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) endsAt!: string | null;
}

export class Announcement extends LiveAnnouncement {
  @ApiProperty({ enum: ['scheduled', 'live', 'ended', 'withdrawn'] }) state!: 'scheduled' | 'live' | 'ended' | 'withdrawn';
  @ApiProperty({ nullable: true, type: String, format: 'uuid', description: 'One school only; null is every school (S4-PLT-27).' })
  schoolId!: string | null;
  @ApiProperty({ nullable: true, type: String }) schoolName!: string | null;
  @ApiProperty() createdBy!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class CreateAnnouncement {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(120) title!: string;
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(1000) body!: string;
  @ApiPropertyOptional({ enum: TONES, default: 'info' }) @IsOptional() @IsIn(TONES) tone?: (typeof TONES)[number];
  @ApiPropertyOptional({ format: 'date-time', description: 'From now when left out.' }) @IsOptional() @IsISO8601() startsAt?: string;
  @ApiPropertyOptional({ format: 'date-time', description: 'Until withdrawn when left out.' }) @IsOptional() @IsISO8601() endsAt?: string;
}

interface Row {
  id: string;
  title: string;
  body: string;
  tone: (typeof TONES)[number];
  starts_at: Date;
  ends_at: Date | null;
  withdrawn_at: Date | null;
  created_by_label: string;
  created_at: Date;
  school_id?: string | null;
  school_name?: string | null;
}

const live = (r: Pick<Row, 'id' | 'title' | 'body' | 'tone' | 'starts_at' | 'ends_at'>): LiveAnnouncement => ({
  id: r.id,
  title: r.title,
  body: r.body,
  tone: r.tone,
  startsAt: r.starts_at.toISOString(),
  endsAt: r.ends_at?.toISOString() ?? null,
});

function stateOf(r: Row, now = Date.now()): Announcement['state'] {
  if (r.withdrawn_at) return 'withdrawn';
  if (r.starts_at.getTime() > now) return 'scheduled';
  if (r.ends_at && r.ends_at.getTime() <= now) return 'ended';
  return 'live';
}

@Injectable()
export class AnnouncementsService {
  constructor(private readonly db: DatabaseService) {}

  /** What any signed-in console shows as a banner. */
  async live(): Promise<LiveAnnouncement[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>('SELECT * FROM app_live_announcements()');
      return rows.map(live);
    });
  }

  async list(): Promise<Announcement[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT a.*, s.name AS school_name
           FROM platform_announcement a
           LEFT JOIN app_platform_school_states() s ON s.id = a.school_id
          ORDER BY a.created_at DESC LIMIT 200`,
      );
      return rows.map((r) => ({
        ...live(r),
        state: stateOf(r),
        createdBy: r.created_by_label,
        createdAt: r.created_at.toISOString(),
        schoolId: r.school_id ?? null,
        schoolName: r.school_name ?? null,
      }));
    });
  }

  async create(body: CreateAnnouncement): Promise<Announcement> {
    const label = caller();
    const starts = body.startsAt ? new Date(body.startsAt) : null;
    const ends = body.endsAt ? new Date(body.endsAt) : null;
    if (ends && ends.getTime() <= (starts ?? new Date()).getTime()) {
      throw new UnprocessableEntityException('It has to end after it starts.');
    }
    const id = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO platform_announcement (tenant_id, branch_id, title, body, tone, starts_at, ends_at, created_by_label)
         SELECT app_current_tenant_id(), b.id, $1, $2, $3, coalesce($4::timestamptz, now()), $5, $6
           FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1
         RETURNING id`,
        [body.title.trim(), body.body.trim(), body.tone ?? 'info', starts, ends, label],
      );
      const made = rows[0]?.id;
      if (!made) throw new ConflictException('The platform has no campus to file this under.');
      audit({
        action: 'announcement.published',
        entityType: 'platform_announcement',
        entityId: made,
        summary: `Announced to every school: ${body.title.trim()}`,
        after: { title: body.title.trim(), tone: body.tone ?? 'info', startsAt: starts?.toISOString() ?? 'now', endsAt: ends?.toISOString() ?? null },
      });
      return made;
    });
    return this.one(id);
  }

  async withdraw(id: string): Promise<Announcement> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ title: string }>(
        'UPDATE platform_announcement SET withdrawn_at = now() WHERE id = $1 AND withdrawn_at IS NULL RETURNING title',
        [id],
      );
      if (!rows[0]) throw new NotFoundException('No such announcement, or it is already withdrawn.');
      audit({
        action: 'announcement.withdrawn',
        entityType: 'platform_announcement',
        entityId: id,
        summary: `Withdrew the announcement: ${rows[0].title}`,
      });
    });
    return this.one(id);
  }

  private async one(id: string): Promise<Announcement> {
    const found = (await this.list()).find((a) => a.id === id);
    if (!found) throw new NotFoundException('No such announcement.');
    return found;
  }
}

/**
 * A banner for one school only (S4-PLT-27): how the platform reminds a school
 * of its renewal, or of an overdue invoice, while there is no email sender.
 * Written inside the caller's transaction, with its audit event.
 */
export async function noticeToSchool(
  client: PoolClient,
  audit: AuditRecorder,
  notice: { schoolId: string; schoolName: string; title: string; body: string; endsAt: Date; label: string; why: string },
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO platform_announcement (tenant_id, branch_id, title, body, tone, ends_at, created_by_label, school_id)
     SELECT app_current_tenant_id(), b.id, $1, $2, 'info', $3, $4, $5
       FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1
     RETURNING id`,
    [notice.title, notice.body, notice.endsAt, notice.label, notice.schoolId],
  );
  const id = rows[0]?.id;
  if (!id) throw new ConflictException('The platform has no campus to file this under.');
  audit({
    action: 'announcement.school_notice',
    entityType: 'platform_announcement',
    entityId: id,
    summary: `Reminded ${notice.schoolName}: ${notice.why}`,
    after: { schoolId: notice.schoolId, title: notice.title, endsAt: notice.endsAt.toISOString() },
  });
  return id;
}

function caller(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.actorLabel ?? 'The platform';
}

/** The banner's read: any signed-in user, any tenant. */
@ApiTags('me')
@Controller({ path: 'me', version: '1' })
export class LiveAnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get('announcements')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getLiveAnnouncements', summary: 'The platform’s live announcements, for the banner' })
  @ApiOkResponse({ type: [LiveAnnouncement] })
  live(): Promise<LiveAnnouncement[]> {
    return this.announcements.live();
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/announcements', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listAnnouncements', summary: 'Every announcement, live, scheduled, ended or withdrawn' })
  @ApiOkResponse({ type: [Announcement] })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  list(): Promise<Announcement[]> {
    return this.announcements.list();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'publishAnnouncement', summary: 'Announce something to every school, now or from a moment, until a moment or withdrawn' })
  @ApiCreatedResponse({ type: Announcement })
  create(@Body() body: CreateAnnouncement): Promise<Announcement> {
    return this.announcements.create(body);
  }

  @Post(':id/withdraw')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'withdrawAnnouncement', summary: 'End an announcement now. It stays in the list.' })
  @ApiOkResponse({ type: Announcement })
  withdraw(@Param('id', ParseUUIDPipe) id: string): Promise<Announcement> {
    return this.announcements.withdraw(id);
  }
}
