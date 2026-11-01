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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';

/**
 * Feature flags per school (owner, 2026-11-01, S4-PLT-19): a flag the
 * platform defines with a default, switched on or off for a school against it
 * (migration 0218). A school reads what is in force for it with
 * GET /v1/me/flags - key and on/off, nothing else.
 */
export class SchoolFlag {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty() schoolName!: string;
  @ApiProperty({ enum: ['default', 'on', 'off'] }) setting!: 'default' | 'on' | 'off';
  @ApiProperty({ description: 'What is in force: the setting, or the default.' }) enabled!: boolean;
}

export class FeatureFlag {
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty() description!: string;
  @ApiProperty() defaultOn!: boolean;
  @ApiProperty({ description: 'Schools it is on for, now.' }) onFor!: number;
  @ApiProperty({ type: [SchoolFlag] }) schools!: SchoolFlag[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class CreateFlag {
  @ApiProperty({ example: 'new_report_card' }) @Matches(/^[a-z][a-z0-9_]{1,47}$/) key!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) description?: string;
  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() defaultOn?: boolean;
}

export class SetFlagDefault {
  @ApiProperty() @IsBoolean() on!: boolean;
}

export class SetSchoolFlag {
  @ApiProperty({ enum: ['default', 'on', 'off'] }) @IsIn(['default', 'on', 'off']) setting!: 'default' | 'on' | 'off';
}

function caller(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.actorLabel ?? 'The platform';
}

@Injectable()
export class FlagsService {
  constructor(private readonly db: DatabaseService) {}

  /** What is in force for the caller's own tenant. */
  async mine(): Promise<Record<string, boolean>> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ key: string; enabled: boolean }>('SELECT * FROM app_my_feature_flags()');
      return Object.fromEntries(rows.map((r) => [r.key, r.enabled]));
    });
  }

  async list(): Promise<FeatureFlag[]> {
    const { flags, schools } = await this.db.withCurrentTenant(async (client) => ({
      flags: (
        await client.query<{ key: string; name: string; description: string; default_on: boolean; created_at: Date }>(
          'SELECT key, name, description, default_on, created_at FROM platform_feature_flag ORDER BY created_at DESC',
        )
      ).rows,
      schools: (await client.query<{ id: string; name: string }>('SELECT id, name FROM app_platform_school_states()')).rows,
    }));
    const settings = new Map<string, Map<string, boolean>>();
    for (const school of schools) {
      const rows = await this.db.withTenant(school.id, async (client) =>
        (await client.query<{ key: string; enabled: boolean }>('SELECT key, enabled FROM school_feature_flag')).rows,
      );
      settings.set(school.id, new Map(rows.map((r) => [r.key, r.enabled])));
    }
    return flags.map((f) => {
      const per = schools.map((s): SchoolFlag => {
        const own = settings.get(s.id)?.get(f.key);
        return {
          schoolId: s.id,
          schoolName: s.name,
          setting: own === undefined ? 'default' : own ? 'on' : 'off',
          enabled: own ?? f.default_on,
        };
      });
      return {
        key: f.key,
        name: f.name,
        description: f.description,
        defaultOn: f.default_on,
        onFor: per.filter((p) => p.enabled).length,
        schools: per,
        createdAt: f.created_at.toISOString(),
      };
    });
  }

  async create(body: CreateFlag): Promise<FeatureFlag> {
    const label = caller();
    await this.db
      .mutate(async (client, audit) => {
        await client.query(
          `INSERT INTO platform_feature_flag (tenant_id, branch_id, key, name, description, default_on, created_by_label)
           SELECT app_current_tenant_id(), b.id, $1, $2, $3, $4, $5
             FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1`,
          [body.key, body.name.trim(), body.description?.trim() ?? '', body.defaultOn ?? false, label],
        );
        audit({
          action: 'feature_flag.created',
          entityType: 'platform_feature_flag',
          summary: `Created the feature flag ${body.key} (${body.defaultOn ? 'on' : 'off'} by default)`,
          after: { key: body.key, defaultOn: body.defaultOn ?? false },
        });
      })
      .catch((error: unknown) => {
        if ((error as { code?: string }).code === '23505') throw new ConflictException('A flag with that key exists.');
        throw error;
      });
    return this.one(body.key);
  }

  async setDefault(key: string, on: boolean): Promise<FeatureFlag> {
    await this.db.mutate(async (client, audit) => {
      const { rowCount } = await client.query('UPDATE platform_feature_flag SET default_on = $2 WHERE key = $1', [key, on]);
      if (!rowCount) throw new NotFoundException('No such flag.');
      audit({
        action: 'feature_flag.default_changed',
        entityType: 'platform_feature_flag',
        summary: `Turned ${key} ${on ? 'on' : 'off'} by default for every school without a setting of its own`,
        after: { key, defaultOn: on },
      });
    });
    return this.one(key);
  }

  async setForSchool(key: string, schoolId: string, setting: SetSchoolFlag['setting']): Promise<FeatureFlag> {
    const label = caller();
    await this.one(key);
    await this.db.mutateAsTenant(
      { tenantId: schoolId, actorLabel: `${label} (platform)`, requestId: currentRequestId() },
      async (client, audit) => {
        if (setting === 'default') {
          await client.query('DELETE FROM school_feature_flag WHERE tenant_id = app_current_tenant_id() AND key = $1', [key]);
        } else {
          await client.query(
            `INSERT INTO school_feature_flag (tenant_id, key, enabled, set_by_label)
             VALUES (app_current_tenant_id(), $1, $2, $3)
             ON CONFLICT (tenant_id, key) DO UPDATE SET enabled = EXCLUDED.enabled, set_by_label = EXCLUDED.set_by_label, updated_at = now()`,
            [key, setting === 'on', `${label} (platform)`],
          );
        }
        audit({
          action: 'feature_flag.school_set',
          entityType: 'school_feature_flag',
          summary:
            setting === 'default'
              ? `The platform returned ${key} to its default for this school`
              : `The platform turned ${key} ${setting} for this school`,
          after: { key, setting },
        });
      },
    );
    return this.one(key);
  }

  private async one(key: string): Promise<FeatureFlag> {
    const found = (await this.list()).find((f) => f.key === key);
    if (!found) throw new NotFoundException('No such flag.');
    return found;
  }
}

@ApiTags('me')
@Controller({ path: 'me', version: '1' })
export class MyFlagsController {
  constructor(private readonly flags: FlagsService) {}

  @Get('flags')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getMyFlags', summary: 'Every feature flag as it stands for your school: key and on or off' })
  @ApiOkResponse({ schema: { type: 'object', additionalProperties: { type: 'boolean' } } })
  mine(): Promise<Record<string, boolean>> {
    return this.flags.mine();
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/flags', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class FlagsController {
  constructor(private readonly flags: FlagsService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listFeatureFlags', summary: 'Every flag, its default and where each school stands' })
  @ApiOkResponse({ type: [FeatureFlag] })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  list(): Promise<FeatureFlag[]> {
    return this.flags.list();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'createFeatureFlag', summary: 'Define a flag and its default' })
  @ApiCreatedResponse({ type: FeatureFlag })
  create(@Body() body: CreateFlag): Promise<FeatureFlag> {
    return this.flags.create(body);
  }

  @Put(':key/default')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'setFeatureFlagDefault', summary: 'Turn a flag on or off by default' })
  @ApiOkResponse({ type: FeatureFlag })
  setDefault(@Param('key') key: string, @Body() body: SetFlagDefault): Promise<FeatureFlag> {
    return this.flags.setDefault(key, body.on);
  }

  @Put(':key/schools/:schoolId')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'setSchoolFeatureFlag', summary: 'Turn a flag on or off for one school, or back to the default' })
  @ApiOkResponse({ type: FeatureFlag })
  setForSchool(
    @Param('key') key: string,
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Body() body: SetSchoolFlag,
  ): Promise<FeatureFlag> {
    return this.flags.setForSchool(key, schoolId, body.setting);
  }
}
