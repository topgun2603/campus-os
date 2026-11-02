import { ApiProperty } from '@nestjs/swagger';

/**
 * What each integration is, read from the server's own configuration
 * (S4-PLT-16, S4-PLT-23). Never a secret: a key is set or not, a Razorpay key
 * says test or live, and an identity is the public half masked to its last
 * four.
 */
export class IntegrationTest {
  @ApiProperty({ format: 'date-time' }) at!: string;
  @ApiProperty() ok!: boolean;
  @ApiProperty({ description: 'What the provider said, in words.' }) detail!: string;
  @ApiProperty({ description: 'Who pressed Test.' }) by!: string;
}

export class IntegrationStatus {
  @ApiProperty({ example: 'razorpay' }) key!: string;
  @ApiProperty({ example: 'Razorpay' }) name!: string;
  @ApiProperty({ enum: ['connected', 'log_only', 'not_set'] }) state!: 'connected' | 'log_only' | 'not_set';
  @ApiProperty({ description: 'What that means here, in words.' }) detail!: string;
  @ApiProperty({ description: 'What it is for.' }) purpose!: string;
  @ApiProperty({
    nullable: true,
    type: String,
    example: 'rzp_live_…a91F',
    description: 'Which account is in use: the public half of the key, masked to its last four. Never the secret.',
  })
  identity!: string | null;
  @ApiProperty({ nullable: true, type: String, format: 'date-time', description: 'When the key was last rotated, from <NAME>_ROTATED_AT.' })
  rotatedAt!: string | null;
  @ApiProperty({ description: 'Whether Test connection can make a harmless call to it on this server.' }) testable!: boolean;
  @ApiProperty({ description: 'Whether sending through it can be paused from the console.' }) pausable!: boolean;
  @ApiProperty() paused!: boolean;
  @ApiProperty({ description: "An operator's note: who owns the account, where the runbook is." }) note!: string;
  @ApiProperty({ type: IntegrationTest, nullable: true }) lastTest!: IntegrationTest | null;
}

/** What only the server's configuration can say; the console's settings are added on top. */
export type IntegrationFromEnv = Omit<IntegrationStatus, 'paused' | 'note' | 'lastTest'>;

/**
 * The public half of a key, enough to tell which account is in use: a Razorpay
 * key id keeps its rzp_live_ / rzp_test_ prefix, everything else only its last
 * four. A value too short to mask safely is not shown at all.
 */
export function masked(value: string | undefined): string | null {
  const v = value?.trim() ?? '';
  if (v.length < 8) return null;
  const prefix = /^rzp_(live|test)_/.exec(v)?.[0] ?? '';
  return `${prefix}…${v.slice(-4)}`;
}

function rotated(env: NodeJS.ProcessEnv, prefix: string | null): string | null {
  const raw = prefix ? env[`${prefix}_ROTATED_AT`]?.trim() : undefined;
  if (!raw) return null;
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

function host(url: string | undefined): string | null {
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
}

type FromEnv = Omit<IntegrationFromEnv, 'testable' | 'rotatedAt'> & {
  /** The prefix of <PREFIX>_ROTATED_AT, where the key is one that rotates. */
  rotates: string | null;
  canTest: boolean;
};

export function integrations(env: NodeJS.ProcessEnv = process.env): IntegrationFromEnv[] {
  const has = (name: string) => Boolean(env[name]?.trim());
  const razorpayKey = env['RAZORPAY_KEY_ID']?.trim() ?? '';
  const list: FromEnv[] = [
    {
      key: 'razorpay',
      name: 'Razorpay',
      purpose: 'Fee payments, course purchases and the platform’s own billing.',
      identity: masked(razorpayKey),
      rotates: 'RAZORPAY',
      canTest: true,
      pausable: false,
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
      identity: env['FIREBASE_PROJECT_ID']?.trim() || null,
      rotates: null,
      canTest: false,
      pausable: false,
      ...(has('FIREBASE_PROJECT_ID')
        ? { state: 'connected' as const, detail: `Project ${env['FIREBASE_PROJECT_ID']}.` }
        : { state: 'not_set' as const, detail: 'Google sign-in is off.' }),
    },
    {
      key: 'sms',
      name: 'SMS',
      purpose: 'Alerts by text, on DLT-registered templates. Sign-in codes are never paused with it.',
      identity: env['SMS_PROVIDER'] === 'aws' ? `AWS ${env['AWS_REGION'] ?? 'ap-south-1'}` : null,
      rotates: null,
      // A test would be a real text to a real phone.
      canTest: false,
      pausable: true,
      ...(env['SMS_PROVIDER'] === 'aws'
        ? { state: 'connected' as const, detail: `Sent through AWS SNS${env['AWS_REGION'] ? ` in ${env['AWS_REGION']}` : ''}.` }
        : { state: 'log_only' as const, detail: 'Codes are written to the server log; no text is sent.' }),
    },
    {
      key: 'whatsapp',
      name: 'WhatsApp Business',
      purpose: 'Fee reminders, absence alerts and circulars to parents.',
      identity: masked(env['WHATSAPP_PHONE_NUMBER_ID']),
      rotates: 'WHATSAPP',
      canTest: true,
      pausable: true,
      ...(env['WHATSAPP_PROVIDER'] === 'http' && has('WHATSAPP_API_TOKEN') && has('WHATSAPP_PHONE_NUMBER_ID')
        ? { state: 'connected' as const, detail: 'Sending through the WhatsApp Business API.' }
        : { state: 'log_only' as const, detail: 'Messages are written to the server log; nothing is sent.' }),
    },
    {
      key: 'video',
      name: 'Mux video',
      purpose: 'Lesson videos and shorts: upload, streaming and thumbnails.',
      identity: masked(env['MUX_TOKEN_ID']),
      rotates: 'MUX',
      canTest: true,
      pausable: false,
      ...(has('MUX_TOKEN_ID') && has('MUX_TOKEN_SECRET')
        ? { state: 'connected' as const, detail: has('MUX_SIGNING_KEY_ID') ? 'Uploads and signed playback are set.' : 'Uploads are set; playback is not signed.' }
        : { state: 'not_set' as const, detail: 'No Mux keys: video uploads are off.' }),
    },
    {
      key: 'storage',
      name: 'File storage',
      purpose: 'Uploads: answer sheets, documents, photos and course files.',
      identity: env['UPLOADS_BUCKET']?.trim() || null,
      rotates: null,
      canTest: true,
      pausable: false,
      ...(has('UPLOADS_BUCKET')
        ? { state: 'connected' as const, detail: `Amazon S3 bucket ${env['UPLOADS_BUCKET']}.` }
        : { state: 'log_only' as const, detail: `On this server’s disk${env['STORAGE_DIR'] ? ` (${env['STORAGE_DIR']})` : ''}: not for production.` }),
    },
    {
      key: 'claude',
      name: 'Claude (AI gateway)',
      purpose: 'Reading answer sheets, drafting papers and notes; it proposes, a person decides.',
      identity: host(env['AI_SERVICE_URL']),
      rotates: 'AI_SERVICE',
      canTest: true,
      pausable: false,
      ...(has('AI_SERVICE_URL') && has('AI_SERVICE_TOKEN')
        ? { state: 'connected' as const, detail: 'The gateway address and its token are set.' }
        : { state: 'not_set' as const, detail: 'No AI gateway configured.' }),
    },
    {
      key: 'email',
      name: 'Email',
      purpose: 'Receipts, invoices and password resets by email.',
      identity: null,
      rotates: null,
      canTest: false,
      pausable: false,
      state: 'not_set',
      detail: 'No email sender is built yet.',
    },
  ];
  return list.map(({ rotates, canTest, ...i }) => ({
    ...i,
    rotatedAt: rotated(env, rotates),
    // Testing something that is not set would only say so.
    testable: canTest && i.state === 'connected',
  }));
}
