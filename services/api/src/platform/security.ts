import { Controller, Get, Injectable, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { DatabaseService } from '../database/database.service';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';

/**
 * Suspicious sign-ins across schools, for the platform home (S4-PLT-46). The
 * thresholds are in the query, migration 0265. These are events to look at, not
 * findings: nothing here locks anybody out.
 */
const KINDS = ['account_failures', 'school_failures', 'new_country', 'many_devices'] as const;

export class SecurityAlert {
  @ApiProperty({ enum: KINDS, enumName: 'SecurityAlertKind' }) kind!: (typeof KINDS)[number];
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() school!: string;
  @ApiProperty({ nullable: true, type: String, description: 'The account, where the alert is about one.' }) person!: string | null;
  @ApiProperty({ description: 'Failed attempts, new-country sessions or addresses, by kind.' }) events!: number;
  @ApiProperty({ nullable: true, type: String, description: 'The country, on a new-country alert.' }) country!: string | null;
  @ApiProperty({ format: 'date-time' }) lastAt!: string;
}

export class SecurityAlerts {
  @ApiProperty({ type: [SecurityAlert] }) items!: SecurityAlert[];
}

interface Row {
  kind: SecurityAlert['kind'];
  tenant_id: string;
  school: string;
  subject: string | null;
  events: string;
  detail: string | null;
  last_at: Date;
}

@Injectable()
export class SecurityService {
  constructor(private readonly db: DatabaseService) {}

  async alerts(): Promise<SecurityAlerts> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>('SELECT * FROM app_platform_security_alerts()');
      return {
        items: rows.map((r) => ({
          kind: r.kind,
          schoolId: r.tenant_id,
          school: r.school,
          person: r.subject,
          events: Number(r.events),
          country: r.detail,
          lastAt: r.last_at.toISOString(),
        })),
      };
    });
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/security', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class SecurityController {
  constructor(private readonly security: SecurityService) {}

  @Get('alerts')
  @RequirePlatformPermission({ module: 'platform_tenants', level: 'R' })
  @ApiOperation({ operationId: 'getPlatformSecurityAlerts', summary: 'Suspicious sign-ins across every school, with the evidence.' })
  @ApiOkResponse({ type: SecurityAlerts })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  alerts(): Promise<SecurityAlerts> {
    return this.security.alerts();
  }
}
