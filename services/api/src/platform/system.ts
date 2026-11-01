import { Controller, Get, Injectable, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { DatabaseService } from '../database/database.service';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';

/**
 * What the deployment is connected to, and how it is doing (owner,
 * 2026-11-01: "integrations status" S4-PLT-16, "system health" S4-PLT-18).
 *
 * Read from the process's own configuration and a few live checks. Never a
 * secret: a key is "set" or "not set", a Razorpay key says only whether it is
 * a test or a live one, and the Firebase project id - which every browser
 * already holds - is the one value shown.
 */
export class IntegrationStatus {
  @ApiProperty({ example: 'razorpay' }) key!: string;
  @ApiProperty({ example: 'Razorpay' }) name!: string;
  @ApiProperty({ enum: ['connected', 'log_only', 'not_set'] }) state!: 'connected' | 'log_only' | 'not_set';
  @ApiProperty({ description: 'What that means here, in words.' }) detail!: string;
  @ApiProperty({ description: 'What it is for.' }) purpose!: string;
}

export class HealthCheck {
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['ok', 'warn', 'down', 'unknown'] }) state!: 'ok' | 'warn' | 'down' | 'unknown';
  @ApiProperty() detail!: string;
  @ApiProperty({ nullable: true, type: Number, description: 'How long the check took, where it is a round trip.' }) ms!: number | null;
}

export class SystemStatus {
  @ApiProperty({ format: 'date-time' }) checkedAt!: string;
  @ApiProperty() environment!: string;
  @ApiProperty() version!: string;
  @ApiProperty({ type: [IntegrationStatus] }) integrations!: IntegrationStatus[];
  @ApiProperty({ type: [HealthCheck] }) health!: HealthCheck[];
}

const set = (name: string): boolean => Boolean(process.env[name]?.trim());

@Injectable()
export class SystemService {
  constructor(private readonly db: DatabaseService) {}

  async status(): Promise<SystemStatus> {
    return {
      checkedAt: new Date().toISOString(),
      environment: process.env['NODE_ENV'] ?? 'development',
      version: process.env['APP_VERSION'] ?? 'local',
      integrations: integrations(),
      health: await this.health(),
    };
  }

  private async health(): Promise<HealthCheck[]> {
    const out: HealthCheck[] = [];

    const started = Date.now();
    try {
      const facts = await this.db.withCurrentTenant(async (client) => {
        const { rows } = await client.query<{ bytes: string; now: Date }>(
          'SELECT pg_database_size(current_database())::text AS bytes, now() AS now',
        );
        return rows[0]!;
      });
      const ms = Date.now() - started;
      out.push({
        key: 'database',
        name: 'Database',
        state: ms > 500 ? 'warn' : 'ok',
        detail: `PostgreSQL answered; the database holds ${(Number(facts.bytes) / 1_048_576).toFixed(0)} MB.`,
        ms,
      });
    } catch {
      out.push({ key: 'database', name: 'Database', state: 'down', detail: 'PostgreSQL did not answer.', ms: Date.now() - started });
    }

    const ai = process.env['AI_SERVICE_URL'];
    if (ai) {
      const at = Date.now();
      try {
        const response = await fetch(`${ai.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(2500) });
        out.push({
          key: 'ai',
          name: 'Claude service',
          state: response.ok ? 'ok' : 'warn',
          detail: response.ok ? 'The AI gateway answered.' : `The AI gateway answered ${response.status}.`,
          ms: Date.now() - at,
        });
      } catch {
        out.push({ key: 'ai', name: 'Claude service', state: 'down', detail: 'The AI gateway did not answer within 2.5 seconds.', ms: Date.now() - at });
      }
    } else {
      out.push({ key: 'ai', name: 'Claude service', state: 'unknown', detail: 'AI_SERVICE_URL is not set on this deployment.', ms: null });
    }

    const memory = process.memoryUsage();
    const rss = memory.rss / 1_048_576;
    out.push({
      key: 'api',
      name: 'API',
      state: rss > 1024 ? 'warn' : 'ok',
      detail: `Up ${uptime(process.uptime())}, using ${rss.toFixed(0)} MB, on Node ${process.versions.node}.`,
      ms: null,
    });

    out.push({
      key: 'cache',
      name: 'Cache and live updates',
      state: set('REDIS_URL') ? 'ok' : 'warn',
      detail: set('REDIS_URL')
        ? 'Redis is configured for live bus tracking and chat across servers.'
        : 'No REDIS_URL: live updates work on one server only.',
      ms: null,
    });

    const sweeps = [
      ['NOTIFICATIONS_SWEEP_MS', 'notifications'],
      ['CHAT_RELEASE_SWEEP_MS', 'chat releases'],
      ['ANSWER_SHEET_SWEEP_MS', 'answer sheets'],
    ].filter(([env]) => process.env[env!] !== '0');
    out.push({
      key: 'jobs',
      name: 'Background jobs',
      state: 'ok',
      detail: `Running in this process: ${sweeps.map(([, name]) => name).join(', ')}.`,
      ms: null,
    });

    out.push({
      key: 'backups',
      name: 'Backups',
      state: process.env['NODE_ENV'] === 'production' ? 'unknown' : 'warn',
      detail:
        process.env['NODE_ENV'] === 'production'
          ? 'Taken by the database host (RDS snapshots); not visible from here.'
          : 'This deployment is not backed up. The database is a local container.',
      ms: null,
    });

    out.push({
      key: 'errors',
      name: 'Error reporting',
      state: set('SENTRY_DSN') ? 'ok' : 'warn',
      detail: set('SENTRY_DSN') ? 'Errors are sent to Sentry.' : 'Errors go to the log only: no SENTRY_DSN.',
      ms: null,
    });
    return out;
  }
}

function uptime(seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function integrations(env: NodeJS.ProcessEnv = process.env): IntegrationStatus[] {
  const has = (name: string) => Boolean(env[name]?.trim());
  const razorpayKey = env['RAZORPAY_KEY_ID']?.trim() ?? '';
  return [
    {
      key: 'razorpay',
      name: 'Razorpay',
      purpose: 'Fee payments, course purchases and the platform’s own billing.',
      ...(has('RAZORPAY_KEY_ID') && has('RAZORPAY_KEY_SECRET')
        ? {
            state: 'connected' as const,
            detail:
              `${razorpayKey.startsWith('rzp_live_') ? 'Live' : 'Test'} keys are set` +
              (has('RAZORPAY_WEBHOOK_SECRET') ? ', with the webhook secret.' : '; the webhook secret is missing.'),
          }
        : { state: 'not_set' as const, detail: 'No keys yet: payments cannot be taken.' }),
    },
    {
      key: 'firebase',
      name: 'Firebase',
      purpose: 'Signing in with Google, and phone codes in the apps.',
      ...(has('FIREBASE_PROJECT_ID')
        ? { state: 'connected' as const, detail: `Project ${env['FIREBASE_PROJECT_ID']}.` }
        : { state: 'not_set' as const, detail: 'Google sign-in is off.' }),
    },
    {
      key: 'sms',
      name: 'SMS',
      purpose: 'Sign-in codes and alerts by text, on DLT-registered templates.',
      ...(env['SMS_PROVIDER'] === 'aws'
        ? { state: 'connected' as const, detail: `Sent through AWS SNS${env['AWS_REGION'] ? ` in ${env['AWS_REGION']}` : ''}.` }
        : { state: 'log_only' as const, detail: 'Codes are written to the server log; no text is sent.' }),
    },
    {
      key: 'whatsapp',
      name: 'WhatsApp Business',
      purpose: 'Fee reminders, absence alerts and circulars to parents.',
      ...(env['WHATSAPP_PROVIDER'] === 'http' && has('WHATSAPP_API_TOKEN') && has('WHATSAPP_PHONE_NUMBER_ID')
        ? { state: 'connected' as const, detail: 'Sending through the WhatsApp Business API.' }
        : { state: 'log_only' as const, detail: 'Messages are written to the server log; nothing is sent.' }),
    },
    {
      key: 'video',
      name: 'Mux video',
      purpose: 'Lesson videos and shorts: upload, streaming and thumbnails.',
      ...(has('MUX_TOKEN_ID') && has('MUX_TOKEN_SECRET')
        ? { state: 'connected' as const, detail: has('MUX_SIGNING_KEY_ID') ? 'Uploads and signed playback are set.' : 'Uploads are set; playback is not signed.' }
        : { state: 'not_set' as const, detail: 'No Mux keys: video uploads are off.' }),
    },
    {
      key: 'storage',
      name: 'File storage',
      purpose: 'Uploads: answer sheets, documents, photos and course files.',
      ...(has('UPLOADS_BUCKET')
        ? { state: 'connected' as const, detail: `Amazon S3 bucket ${env['UPLOADS_BUCKET']}.` }
        : { state: 'log_only' as const, detail: `On this server’s disk${env['STORAGE_DIR'] ? ` (${env['STORAGE_DIR']})` : ''}: not for production.` }),
    },
    {
      key: 'claude',
      name: 'Claude (AI gateway)',
      purpose: 'Reading answer sheets, drafting papers and notes; it proposes, a person decides.',
      ...(has('AI_SERVICE_URL') && has('AI_SERVICE_TOKEN')
        ? { state: 'connected' as const, detail: 'The gateway address and its token are set.' }
        : { state: 'not_set' as const, detail: 'No AI gateway configured.' }),
    },
    {
      key: 'email',
      name: 'Email',
      purpose: 'Receipts, invoices and password resets by email.',
      state: 'not_set',
      detail: 'No email sender is built yet.',
    },
  ];
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/system', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class SystemController {
  constructor(private readonly system: SystemService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getSystemStatus',
    summary: 'What this deployment is connected to, and live health: database, Claude service, API, jobs, backups',
    description: 'No secret is ever returned: a key is set or not; a Razorpay key says only test or live.',
  })
  @ApiOkResponse({ type: SystemStatus })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  status(): Promise<SystemStatus> {
    return this.system.status();
  }
}
