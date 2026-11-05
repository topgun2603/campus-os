import { PLATFORM_TEAM_ROLES } from '../auth/two-factor';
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
  Put,
  UnauthorizedException,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { hashPassword } from '../auth/password';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';
import { temporaryPassword } from './schools.service';

/**
 * The platform's own team (owner, 2026-11-01: "platform team and roles",
 * S4-PLT-15): who works on the platform, which platform roles each holds, and
 * whether they can sign in. Behind platform_tenants A - the operators who
 * open and suspend schools are the ones who staff the platform.
 *
 * Everything here is in the platform tenant, under its own policies, and
 * audited there. Two refusals keep the platform from locking itself out: an
 * operator cannot change their own roles, and cannot disable themselves.
 */

/** The roles the platform staffs with. 'vendor' is a marketplace vendor's, not the platform's. */
export const TEAM_ROLES = PLATFORM_TEAM_ROLES;

export class TeamRole {
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
}

export class TeamMember {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String }) email!: string | null;
  @ApiProperty({ nullable: true, type: String }) phone!: string | null;
  @ApiProperty({ enum: ['invited', 'active', 'disabled'] }) status!: 'invited' | 'active' | 'disabled';
  @ApiProperty({ type: [String] }) roles!: string[];
  @ApiProperty({ description: 'An authenticator app is set up (S4-PLT-46).' }) twoFactor!: boolean;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) lastSignInAt!: string | null;
  @ApiProperty({ format: 'date-time' }) joinedAt!: string;
  @ApiProperty({ description: 'The caller themself: their own roles and status cannot be changed here.' }) isYou!: boolean;
}

export class Team {
  @ApiProperty({ type: [TeamMember] }) members!: TeamMember[];
  @ApiProperty({ type: [TeamRole] }) roles!: TeamRole[];
}

export class InviteMember {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @ApiProperty() @IsEmail() @MaxLength(200) email!: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\+[1-9][0-9]{7,14}$/) phone?: string;
  @ApiProperty({ enum: TEAM_ROLES, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(TEAM_ROLES.length)
  @IsIn(TEAM_ROLES, { each: true })
  roles!: (typeof TEAM_ROLES)[number][];
}

export class ResetTwoFactor {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

export class InvitedMember {
  @ApiProperty({ type: TeamMember }) member!: TeamMember;
  @ApiProperty({ description: 'Shown once, never stored in the clear.' }) temporaryPassword!: string;
}

export class SetMemberRoles {
  @ApiProperty({ enum: TEAM_ROLES, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(TEAM_ROLES.length)
  @IsIn(TEAM_ROLES, { each: true })
  roles!: (typeof TEAM_ROLES)[number][];
}

export class SetMemberStatus {
  @ApiProperty({ enum: ['active', 'disabled'] }) @IsIn(['active', 'disabled']) status!: 'active' | 'disabled';
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

interface MemberRow {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  status: TeamMember['status'];
  last_login_at: Date | null;
  created_at: Date;
  roles: string[] | null;
  two_factor: boolean;
}

@Injectable()
export class TeamService {
  constructor(private readonly db: DatabaseService) {}

  async team(): Promise<Team> {
    const me = caller();
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<MemberRow>(
        `SELECT u.id, u.full_name, u.email, u.phone, u.status, u.created_at,
                -- Sign-in writes a session, not always last_login_at: the later of the two.
                greatest(u.last_login_at, (SELECT max(s.issued_at) FROM auth_session s WHERE s.user_id = u.id)) AS last_login_at,
                EXISTS (SELECT 1 FROM operator_two_factor f WHERE f.user_id = u.id AND f.confirmed_at IS NOT NULL) AS two_factor,
                array_remove(array_agg(r.key ORDER BY r.key), NULL) AS roles
           FROM app_user u
           LEFT JOIN role_grant g ON g.user_id = u.id
           LEFT JOIN role r ON r.id = g.role_id
          GROUP BY u.id
          ORDER BY u.status = 'disabled', u.full_name`,
      );
      const { rows: roles } = await client.query<{ key: string; name: string }>(
        'SELECT key, name FROM role WHERE key = ANY($1::text[]) ORDER BY name',
        [TEAM_ROLES],
      );
      return {
        members: rows.filter((r) => (r.roles ?? []).some((k) => (TEAM_ROLES as readonly string[]).includes(k)) || (r.roles ?? []).length === 0).map((r) => toMember(r, me.userId)),
        roles,
      };
    });
  }

  async invite(body: InviteMember): Promise<InvitedMember> {
    const password = temporaryPassword();
    const email = body.email.toLowerCase();
    const id = await this.db
      .mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO app_user (tenant_id, full_name, email, phone, status)
           VALUES (app_current_tenant_id(), $1, $2, $3, 'active') RETURNING id`,
          [body.name.trim(), email, body.phone ?? null],
        );
        const userId = rows[0]!.id;
        await client.query(
          `INSERT INTO user_credential (user_id, tenant_id, password_hash) VALUES ($1, app_current_tenant_id(), $2)`,
          [userId, await hashPassword(password)],
        );
        await grant(client, userId, body.roles);
        audit({
          action: 'platform_team.invited',
          entityType: 'app_user',
          entityId: userId,
          summary: `Added ${body.name.trim()} to the platform team as ${body.roles.join(' and ')}`,
          after: { email, roles: body.roles },
        });
        return userId;
      })
      .catch((error: unknown) => {
        if ((error as { code?: string }).code === '23505') throw new ConflictException('Someone on the platform already has that email.');
        throw error;
      });
    const member = (await this.team()).members.find((m) => m.id === id);
    if (!member) throw new NotFoundException('The new member could not be read back.');
    return { member, temporaryPassword: password };
  }

  async setRoles(userId: string, body: SetMemberRoles): Promise<TeamMember> {
    const me = caller();
    if (userId === me.userId) throw new UnprocessableEntityException('You cannot change your own roles. Ask another operator.');
    await this.db.mutate(async (client, audit) => {
      const before = await read(client, userId);
      await client.query(
        `DELETE FROM role_grant g USING role r
          WHERE g.role_id = r.id AND g.user_id = $1 AND r.key = ANY($2::text[])`,
        [userId, TEAM_ROLES],
      );
      await grant(client, userId, body.roles);
      audit({
        action: 'platform_team.roles_changed',
        entityType: 'app_user',
        entityId: userId,
        summary: `Gave ${before.full_name} ${body.roles.join(' and ')}`,
        before: { roles: before.roles ?? [] },
        after: { roles: body.roles },
      });
    });
    return this.member(userId);
  }

  async setStatus(userId: string, body: SetMemberStatus): Promise<TeamMember> {
    const me = caller();
    if (userId === me.userId) throw new UnprocessableEntityException('You cannot disable yourself.');
    await this.db.mutate(async (client, audit) => {
      const before = await read(client, userId);
      if (before.status === body.status) throw new ConflictException(`Already ${body.status}.`);
      await client.query('UPDATE app_user SET status = $2 WHERE id = $1', [userId, body.status]);
      if (body.status === 'disabled') {
        // Signed in somewhere already: those sessions end now, not when they lapse.
        await client.query(
          `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'disabled by the platform'
            WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
      }
      audit({
        action: body.status === 'disabled' ? 'platform_team.disabled' : 'platform_team.enabled',
        entityType: 'app_user',
        entityId: userId,
        summary: `${body.status === 'disabled' ? 'Disabled' : 'Re-enabled'} ${before.full_name}`,
        reason: body.reason.trim(),
        before: { status: before.status },
        after: { status: body.status },
      });
    });
    return this.member(userId);
  }

  /**
   * A lost phone (S4-PLT-46): someone else on the team clears it, with a reason,
   * and every session goes with it. Their next sign-in sets up an app again. Not
   * your own: a stolen session must not be able to take the second factor off.
   */
  async resetTwoFactor(userId: string, body: ResetTwoFactor): Promise<TeamMember> {
    const me = caller();
    if (userId === me.userId) throw new UnprocessableEntityException('Someone else on the team has to reset yours.');
    await this.db.mutate(async (client, audit) => {
      const before = await read(client, userId);
      const { rowCount } = await client.query('DELETE FROM operator_two_factor WHERE user_id = $1', [userId]);
      if (!rowCount) throw new ConflictException('They have no authenticator app set up.');
      await client.query('DELETE FROM operator_recovery_code WHERE user_id = $1', [userId]);
      await client.query(
        `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'two-factor reset by the platform'
          WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      );
      audit({
        action: 'platform_team.two_factor_reset',
        entityType: 'app_user',
        entityId: userId,
        summary: `Cleared ${before.full_name}\u2019s authenticator app and ended their sessions`,
        reason: body.reason.trim(),
      });
    });
    return this.member(userId);
  }

  private async member(id: string): Promise<TeamMember> {
    const found = (await this.team()).members.find((m) => m.id === id);
    if (!found) throw new NotFoundException('No such member.');
    return found;
  }
}

async function read(client: import('pg').PoolClient, userId: string): Promise<MemberRow> {
  const { rows } = await client.query<MemberRow>(
    `SELECT u.id, u.full_name, u.email, u.phone, u.status, u.last_login_at, u.created_at,
            array_remove(array_agg(r.key), NULL) AS roles
       FROM app_user u
       LEFT JOIN role_grant g ON g.user_id = u.id
       LEFT JOIN role r ON r.id = g.role_id
      WHERE u.id = $1
      GROUP BY u.id`,
    [userId],
  );
  if (!rows[0]) throw new NotFoundException('No such member.');
  return rows[0];
}

async function grant(client: import('pg').PoolClient, userId: string, roles: readonly string[]): Promise<void> {
  await client.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id)
     SELECT app_current_tenant_id(), $1, r.id FROM role r WHERE r.key = ANY($2::text[])
     ON CONFLICT DO NOTHING`,
    [userId, roles],
  );
}

function toMember(r: MemberRow, me: string): TeamMember {
  return {
    id: r.id,
    name: r.full_name,
    email: r.email,
    phone: r.phone,
    status: r.status,
    roles: (r.roles ?? []).filter((k) => (TEAM_ROLES as readonly string[]).includes(k)),
    twoFactor: r.two_factor === true,
    lastSignInAt: r.last_login_at?.toISOString() ?? null,
    joinedAt: r.created_at.toISOString(),
    isYou: r.id === me,
  };
}

function caller(): { userId: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { userId: context.userId, label: context.actorLabel ?? 'Someone' };
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/team', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'getPlatformTeam', summary: 'The platform team: each member, their platform roles, status and last sign-in' })
  @ApiOkResponse({ type: Team })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  list(): Promise<Team> {
    return this.team.team();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'inviteToPlatformTeam',
    summary: 'Add someone to the platform team with roles; their temporary password is shown once',
  })
  @ApiCreatedResponse({ type: InvitedMember })
  @ApiConflictResponse({ description: 'Someone on the platform already has that email.' })
  invite(@Body() body: InviteMember): Promise<InvitedMember> {
    return this.team.invite(body);
  }

  @Put(':id/roles')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'setPlatformMemberRoles', summary: 'Replace a member’s platform roles. Not your own.' })
  @ApiOkResponse({ type: TeamMember })
  @ApiUnprocessableEntityResponse({ description: 'Your own roles.' })
  roles(@Param('id', ParseUUIDPipe) id: string, @Body() body: SetMemberRoles): Promise<TeamMember> {
    return this.team.setRoles(id, body);
  }

  @Post(':id/status')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'setPlatformMemberStatus',
    summary: 'Disable a member (their sessions end now) or re-enable them, with a reason. Not yourself.',
  })
  @ApiOkResponse({ type: TeamMember })
  @ApiConflictResponse({ description: 'Already in that status.' })
  @ApiUnprocessableEntityResponse({ description: 'Yourself.' })
  status(@Param('id', ParseUUIDPipe) id: string, @Body() body: SetMemberStatus): Promise<TeamMember> {
    return this.team.setStatus(id, body);
  }

  @Post(':id/two-factor/reset')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'resetPlatformMemberTwoFactor',
    summary: 'Clear a member\u2019s authenticator app after a lost phone, with a reason: their sessions end now. Not your own.',
  })
  @ApiOkResponse({ type: TeamMember })
  @ApiConflictResponse({ description: 'They have none set up.' })
  @ApiUnprocessableEntityResponse({ description: 'Yourself.' })
  resetTwoFactor(@Param('id', ParseUUIDPipe) id: string, @Body() body: ResetTwoFactor): Promise<TeamMember> {
    return this.team.resetTwoFactor(id, body);
  }
}
