import { BadRequestException, Body, Controller, HttpCode, HttpStatus, Injectable, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { toE164 } from '../app-access/phone';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';

/**
 * Find a person across schools (owner, 2026-11-02, S4-PLT-31).
 *
 * By an exact phone number or email, with a reason, answered with the minimum
 * needed to route a support call: which school, what kind of account, its
 * state. Never a partial match and never a name, so it finds the person who
 * called and cannot be used to browse. Every search is audited in the
 * platform with the term masked, and in each school it found someone in - a
 * school can see that the platform looked, and why.
 */
export class FindPerson {
  @ApiPropertyOptional({ example: '98765 00011', description: 'A phone number; Indian when it has no country code.' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @ApiPropertyOptional({ example: 'parent@example.in' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  email?: string;

  @ApiProperty({ description: 'Why: a ticket, a call. Recorded with the search.' })
  @IsString()
  @MinLength(8)
  @MaxLength(300)
  reason!: string;
}

export class PersonMatch {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() school!: string;
  @ApiProperty({ description: 'First name and the initial of the rest; never the full name.' }) name!: string;
  @ApiProperty({ enum: ['parent', 'staff', 'pupil', 'other'] }) kind!: 'parent' | 'staff' | 'pupil' | 'other';
  @ApiProperty({ description: 'Children linked, for a parent.' }) children!: number;
  @ApiProperty() roles!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) lastSignInAt!: string | null;
}

export class PersonSearch {
  @ApiProperty({ description: 'What was searched for, masked.' }) searched!: string;
  @ApiProperty({ type: [PersonMatch] }) matches!: PersonMatch[];
}

/** "Lakshmi Raghavan Iyer" as "Lakshmi R." - enough to confirm who called, not to identify a stranger. */
export function maskName(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const [first, ...rest] = parts;
  return rest.length ? `${first} ${rest[0]!.charAt(0).toUpperCase()}.` : first!;
}

/** +919876500011 as +91 98•••••011; a@b.in as a•••@b.in. */
export function maskTerm(phone: string | null, email: string | null): string {
  if (phone) return `${phone.slice(0, 3)} ${phone.slice(3, 5)}${'•'.repeat(Math.max(0, phone.length - 8))}${phone.slice(-3)}`;
  if (email) {
    const [user, domain] = email.split('@');
    return `${(user ?? '').charAt(0)}•••@${domain ?? ''}`;
  }
  return '';
}

function operator(): { id: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { id: context.userId, label: context.actorLabel ?? 'The platform' };
}

@Injectable()
export class PeopleService {
  constructor(private readonly db: DatabaseService) {}

  async find(body: FindPerson): Promise<PersonSearch> {
    const op = operator();
    const phone = body.phone?.trim() ? toE164(body.phone) : null;
    if (body.phone?.trim() && !phone) throw new BadRequestException('That is not a phone number.');
    const email = body.email?.trim().toLowerCase() || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('That is not an email address.');
    if (!phone && !email) throw new BadRequestException('Search by an exact phone number or email.');
    const searched = maskTerm(phone, email);
    const reason = body.reason.trim();

    const rows = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        tenant_id: string; school: string; user_id: string; full_name: string; status: string; roles: string | null; children: string; is_staff: boolean; last_login_at: Date | null;
      }>('SELECT * FROM app_platform_find_person($1, $2)', [phone, email]);
      audit({
        action: 'person.searched',
        entityType: 'app_user',
        summary: `Looked up ${searched} across schools (${rows.length} found): ${reason}`,
        after: { searched, found: rows.length, schools: [...new Set(rows.map((r) => r.school))] },
      });
      return rows;
    });

    // Each school it found someone in is told the platform looked, and why.
    for (const schoolId of new Set(rows.map((r) => r.tenant_id))) {
      await this.db.mutateAsTenant(
        { tenantId: schoolId, userId: op.id, actorLabel: `${op.label} (platform support)`, requestId: currentRequestId(), impersonatedBy: { userId: op.id, label: op.label } },
        async (_client, audit) => {
          audit({ action: 'person.looked_up_by_platform', entityType: 'app_user', summary: `The platform looked up ${searched}: ${reason}` });
        },
      );
    }

    return {
      searched,
      matches: rows.map((r) => {
        const children = Number(r.children);
        const roles = r.roles ?? '';
        return {
          schoolId: r.tenant_id,
          school: r.school,
          name: maskName(r.full_name),
          kind: children > 0 ? 'parent' : r.is_staff ? 'staff' : /pupil|student/i.test(roles) ? 'pupil' : 'other',
          children,
          roles,
          status: r.status,
          lastSignInAt: r.last_login_at?.toISOString() ?? null,
        };
      }),
    };
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/people', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Post('find')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'findPerson',
    summary: 'Which schools hold an account with this exact phone or email, and what kind - with a reason, audited on both sides',
    description: 'A POST so the number is never in a URL or an access log. The name comes back masked.',
  })
  @ApiOkResponse({ type: PersonSearch })
  @ApiBadRequestResponse({ description: 'No phone or email, one that is not one, or no reason.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  find(@Body() body: FindPerson): Promise<PersonSearch> {
    return this.people.find(body);
  }
}
