import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  HttpCode,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Param,
  Post,
  Put,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { PAUSABLE, setPaused } from '../common/integration-pauses';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';
import { IntegrationStatus, integrations } from './integrations-env';
import { registerJob, runJob } from '../common/job-runs';

/**
 * What the platform may change about an integration from the console, and the
 * Test connection button (owner, 2026-11-02, S4-PLT-23).
 *
 * The keys themselves are not here and never will be: they live in the
 * server's environment, Secrets Manager in production, so a stolen operator
 * login cannot point fee money at another Razorpay account. Rotating one is
 * done there and the API restarted; the console says which key is in use and
 * whether it works.
 */
export class ChangeIntegration {
  @ApiPropertyOptional({ description: 'Pause sending: messages are logged, not sent. WhatsApp and SMS only.' })
  @IsOptional()
  @IsBoolean()
  paused?: boolean;

  @ApiPropertyOptional({ maxLength: 500, description: 'Who owns the account, where the runbook is. Never a key.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export interface TestOutcome {
  ok: boolean;
  detail: string;
}

type Http = typeof fetch;

/**
 * One harmless call per provider: a read that lists at most one thing, or a
 * health check. Nothing is created, nothing is sent to a person.
 */
export async function testConnection(key: string, env: NodeJS.ProcessEnv = process.env, http: Http = fetch): Promise<TestOutcome> {
  const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
  const call = async (url: string, headers: Record<string, string>, what: string): Promise<TestOutcome> => {
    const started = Date.now();
    let response: Response;
    try {
      response = await http(url, { headers, signal: AbortSignal.timeout(5_000) });
    } catch (error) {
      return { ok: false, detail: `${what} did not answer: ${(error as Error).message}.` };
    }
    const ms = Date.now() - started;
    if (response.ok) return { ok: true, detail: `${what} accepted the keys in ${ms} ms.` };
    if (response.status === 401 || response.status === 403) {
      return { ok: false, detail: `${what} refused the keys (${response.status}). They may have been revoked or rotated.` };
    }
    return { ok: false, detail: `${what} answered ${response.status}.` };
  };

  switch (key) {
    case 'razorpay':
      return call(
        `${(env['RAZORPAY_BASE_URL'] ?? 'https://api.razorpay.com/v1').replace(/\/$/, '')}/payments?count=1`,
        { authorization: basic(env['RAZORPAY_KEY_ID'] ?? '', env['RAZORPAY_KEY_SECRET'] ?? '') },
        'Razorpay',
      );
    case 'whatsapp':
      return call(
        `${(env['WHATSAPP_API_BASE'] ?? '').replace(/\/$/, '')}/${env['WHATSAPP_PHONE_NUMBER_ID'] ?? ''}`,
        { authorization: `Bearer ${env['WHATSAPP_API_TOKEN'] ?? ''}` },
        'The WhatsApp provider',
      );
    case 'video':
      return call(
        `${(env['MUX_BASE_URL'] || 'https://api.mux.com').replace(/\/$/, '')}/video/v1/assets?limit=1`,
        { authorization: basic(env['MUX_TOKEN_ID'] ?? '', env['MUX_TOKEN_SECRET'] ?? '') },
        'Mux',
      );
    case 'claude':
      return call(
        `${(env['AI_SERVICE_URL'] ?? '').replace(/\/$/, '')}/health`,
        { authorization: `Bearer ${env['AI_SERVICE_TOKEN'] ?? ''}` },
        'The AI gateway',
      );
    case 'storage': {
      try {
        const { S3Client, HeadBucketCommand } = await import('@aws-sdk/client-s3');
        const client = new S3Client({ region: env['AWS_REGION'] ?? 'ap-south-1' });
        await client.send(new HeadBucketCommand({ Bucket: env['UPLOADS_BUCKET'] ?? '' }));
        return { ok: true, detail: `The bucket ${env['UPLOADS_BUCKET']} answered, and this server may use it.` };
      } catch (error) {
        return { ok: false, detail: `The bucket did not answer: ${(error as Error).name || (error as Error).message}.` };
      }
    }
    default:
      return { ok: false, detail: 'There is no harmless test for this one.' };
  }
}

function caller(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.actorLabel ?? 'The platform';
}

interface Row {
  key: string;
  paused: boolean;
  note: string;
  last_test_at: Date | null;
  last_test_ok: boolean | null;
  last_test_detail: string | null;
  last_test_by_label: string | null;
}

/** How often another server notices a pause made on this one. */
const REFRESH_MS = 30_000;

@Injectable()
export class IntegrationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Integrations');
  private timer: NodeJS.Timeout | null = null;
  /** Swapped by the tests; the server's own environment and fetch otherwise. */
  env: NodeJS.ProcessEnv = process.env;
  http: Http = fetch;

  constructor(private readonly db: DatabaseService) {}

  onModuleInit(): void {
    void this.refreshPauses();
    registerJob('integration_pauses', 'Integration pauses', REFRESH_MS);
    this.timer = setInterval(() => void runJob('integration_pauses', () => this.refreshPauses()), REFRESH_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Reads the pauses from the platform tenant into the process. Never throws: a pause read failing keeps the last one. */
  async refreshPauses(): Promise<void> {
    try {
      const platform = await this.db.platformTenantId();
      if (!platform) return;
      const rows = await this.db.withTenant(platform, async (client) =>
        (await client.query<{ key: string }>('SELECT key FROM platform_integration WHERE paused')).rows,
      );
      setPaused(rows.map((r) => r.key));
    } catch (error) {
      this.logger.warn(`Could not read integration pauses: ${(error as Error).message}`);
    }
  }

  async list(): Promise<IntegrationStatus[]> {
    const rows = await this.db.withCurrentTenant(async (client) =>
      (
        await client.query<Row>(
          'SELECT key, paused, note, last_test_at, last_test_ok, last_test_detail, last_test_by_label FROM platform_integration',
        )
      ).rows,
    );
    const by = new Map(rows.map((r) => [r.key, r]));
    return integrations(this.env).map((i) => {
      const row = by.get(i.key);
      return {
        ...i,
        paused: i.pausable && Boolean(row?.paused),
        note: row?.note ?? '',
        lastTest:
          row?.last_test_at && row.last_test_ok !== null
            ? { at: row.last_test_at.toISOString(), ok: row.last_test_ok, detail: row.last_test_detail ?? '', by: row.last_test_by_label ?? '' }
            : null,
      };
    });
  }

  async test(key: string): Promise<IntegrationStatus> {
    const label = caller();
    const found = integrations(this.env).find((i) => i.key === key);
    if (!found) throw new NotFoundException('No such integration.');
    if (!found.testable) {
      throw new ConflictException(
        found.state === 'connected' ? `${found.name} has no harmless test.` : `${found.name} is not set on this server, so there is nothing to test.`,
      );
    }
    // Outside the transaction: a provider's latency must not hold a connection.
    const outcome = await testConnection(key, this.env, this.http);
    await this.db.mutate(async (client, audit) => {
      await client.query(
        `INSERT INTO platform_integration (tenant_id, branch_id, key, last_test_at, last_test_ok, last_test_detail, last_test_by_label, updated_by_label)
         SELECT app_current_tenant_id(), b.id, $1, now(), $2, $3, $4, $4
           FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1
         ON CONFLICT (tenant_id, key) DO UPDATE
            SET last_test_at = now(), last_test_ok = EXCLUDED.last_test_ok,
                last_test_detail = EXCLUDED.last_test_detail, last_test_by_label = EXCLUDED.last_test_by_label`,
        [key, outcome.ok, outcome.detail, label],
      );
      audit({
        action: 'integration.tested',
        entityType: 'platform_integration',
        summary: `Tested ${found.name}: ${outcome.ok ? 'working' : 'failing'}`,
        after: { key, ok: outcome.ok, detail: outcome.detail },
      });
    });
    return this.one(key);
  }

  async change(key: string, body: ChangeIntegration): Promise<IntegrationStatus> {
    const label = caller();
    const found = integrations(this.env).find((i) => i.key === key);
    if (!found) throw new NotFoundException('No such integration.');
    if (body.paused !== undefined && !found.pausable) {
      throw new BadRequestException(`${found.name} cannot be paused from here; only ${PAUSABLE.join(' and ')} can.`);
    }
    if (body.paused === undefined && body.note === undefined) throw new BadRequestException('Nothing to change.');
    const note = body.note?.trim();
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ paused: boolean; note: string }>(
        'SELECT paused, note FROM platform_integration WHERE key = $1 FOR UPDATE',
        [key],
      );
      const before = rows[0] ?? { paused: false, note: '' };
      const after = { paused: body.paused ?? before.paused, note: note ?? before.note };
      await client.query(
        `INSERT INTO platform_integration (tenant_id, branch_id, key, paused, note, updated_by_label)
         SELECT app_current_tenant_id(), b.id, $1, $2, $3, $4
           FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1
         ON CONFLICT (tenant_id, key) DO UPDATE
            SET paused = EXCLUDED.paused, note = EXCLUDED.note,
                updated_by_label = EXCLUDED.updated_by_label, updated_at = now()`,
        [key, after.paused, after.note, label],
      );
      audit({
        action: body.paused === undefined ? 'integration.noted' : after.paused ? 'integration.paused' : 'integration.resumed',
        entityType: 'platform_integration',
        summary:
          body.paused === undefined
            ? `Changed the note on ${found.name}`
            : after.paused
              ? `Paused ${found.name}: messages are logged, not sent`
              : `Resumed ${found.name}`,
        before: { key, ...before },
        after: { key, ...after },
      });
    });
    // This server at once; the others within REFRESH_MS.
    await this.refreshPauses();
    return this.one(key);
  }

  private async one(key: string): Promise<IntegrationStatus> {
    const found = (await this.list()).find((i) => i.key === key);
    if (!found) throw new NotFoundException('No such integration.');
    return found;
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/integrations', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Post(':key/test')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'testIntegration',
    summary: 'Make one harmless call to a provider with the keys this server holds, and record what it said',
    description: 'Nothing is created and nobody is messaged. The keys are never returned.',
  })
  @ApiOkResponse({ type: IntegrationStatus })
  @ApiConflictResponse({ description: 'Not set on this server, or no harmless test exists for it.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator who may change platform_tenants.' })
  test(@Param('key') key: string): Promise<IntegrationStatus> {
    return this.integrations.test(key);
  }

  @Put(':key')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'changeIntegration',
    summary: 'Pause or resume sending (WhatsApp, SMS), or change the operator note. Never a key.',
  })
  @ApiOkResponse({ type: IntegrationStatus })
  @ApiForbiddenResponse({ description: 'Not a platform operator who may change platform_tenants.' })
  change(@Param('key') key: string, @Body() body: ChangeIntegration): Promise<IntegrationStatus> {
    return this.integrations.change(key, body);
  }
}
