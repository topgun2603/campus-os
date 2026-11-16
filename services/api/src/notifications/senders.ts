import { Logger } from '@nestjs/common';
import type { NotifyLanguage } from './templates';
import { createSign } from 'node:crypto';
import { isPaused } from '../common/integration-pauses';

/**
 * The two wires a notification can leave on, each behind an interface.
 *
 * No Firebase project and no WhatsApp Business account exists yet, so each has
 * a real adapter configured entirely by environment variables - nothing is
 * committed - and a logging fake that is what every environment without those
 * variables gets. The fakes are what a developer wants locally (the message
 * they expected a parent to get, in their own log) and what the tests drive:
 * `failNext` makes the next send fail the way a provider does.
 */

/** FCM said this token is dead: unregistered, or never a token. Prune it. */
export class InvalidTokenError extends Error {}
/** The provider could not be reached or asked us to slow down. Try again. */
export class TransientProviderError extends Error {}
/** The provider refused this message and will refuse it again. Do not retry. */
export class PermanentProviderError extends Error {}

export interface Sent {
  /** The provider's own id, for asking them about it later. */
  readonly ref: string | null;
}

// ------------------------------------------------------------------- push

export interface PushMessage {
  readonly token: string;
  /** Android resource names; the phone picks the language. */
  readonly titleLocKey: string;
  readonly bodyLocKey: string;
  /** Ids and the event kind only (events.ts). */
  readonly data: Readonly<Record<string, string>>;
  /** A repeat of the same notification replaces itself on the shade. */
  readonly tag: string;
}

export abstract class FcmSender {
  abstract readonly provider: string;
  abstract send(message: PushMessage): Promise<Sent>;
}

export const FCM_SENDER = Symbol('FCM_SENDER');

export class LoggingFcmSender extends FcmSender {
  readonly provider = 'log';
  readonly sent: PushMessage[] = [];
  private readonly logger = new Logger('FcmSender');
  private failures: Error[] = [];

  /** Test hook: the next send throws this. Queue several for several sends. */
  failNext(error: Error): void {
    this.failures.push(error);
  }

  reset(): void {
    this.sent.length = 0;
    this.failures = [];
  }

  send(message: PushMessage): Promise<Sent> {
    const failure = this.failures.shift();
    if (failure) return Promise.reject(failure);
    this.sent.push(message);
    this.logger.log(
      `FCM not configured, so not sent. To …${message.token.slice(-6)}: ` +
        `${message.titleLocKey} ${JSON.stringify(message.data)}`,
    );
    return Promise.resolve({ ref: `log-${this.sent.length}` });
  }
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
  project_id?: string;
}

/**
 * Firebase Cloud Messaging, HTTP v1.
 *
 * Configured by `FCM_PROJECT_ID` and a service account in
 * `FCM_SERVICE_ACCOUNT_JSON` (the JSON itself, or base64 of it - how a secrets
 * manager hands it over). The OAuth token is minted here with a signed JWT, so
 * the adapter needs no SDK.
 */
export class HttpFcmSender extends FcmSender {
  readonly provider = 'fcm';
  private cached: { token: string; expiresAt: number } | null = null;

  constructor(
    private readonly projectId: string,
    private readonly account: ServiceAccount,
    private readonly http: typeof fetch = fetch,
  ) {
    super();
  }

  async send(message: PushMessage): Promise<Sent> {
    const response = await this.post(
      `https://fcm.googleapis.com/v1/projects/${this.projectId}/messages:send`,
      {
        message: {
          token: message.token,
          data: message.data,
          android: {
            priority: 'HIGH',
            notification: {
              title_loc_key: message.titleLocKey,
              body_loc_key: message.bodyLocKey,
              channel_id: 'school_updates',
              tag: message.tag,
            },
          },
        },
      },
    );
    const body = (await response.json().catch(() => ({}))) as {
      name?: string;
      error?: { status?: string; message?: string; details?: { errorCode?: string }[] };
    };

    if (response.ok) return { ref: body.name ?? null };

    const code = body.error?.details?.find((d) => d.errorCode)?.errorCode ?? body.error?.status;
    const why = `FCM ${response.status} ${code ?? ''}: ${body.error?.message ?? ''}`.trim();
    if (code === 'UNREGISTERED' || code === 'INVALID_ARGUMENT' || response.status === 404) {
      throw new InvalidTokenError(why);
    }
    if (response.status === 429 || response.status >= 500) throw new TransientProviderError(why);
    throw new PermanentProviderError(why);
  }

  private async post(url: string, payload: unknown): Promise<Response> {
    try {
      return await this.http(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await this.accessToken()}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      // A network failure is the provider's to recover from, not a verdict.
      throw new TransientProviderError(`FCM unreachable: ${(error as Error).message}`);
    }
  }

  private async accessToken(): Promise<string> {
    if (this.cached && this.cached.expiresAt > Date.now() + 60_000) return this.cached.token;

    const now = Math.floor(Date.now() / 1000);
    const uri = this.account.token_uri ?? 'https://oauth2.googleapis.com/token';
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned =
      part({ alg: 'RS256', typ: 'JWT' }) +
      '.' +
      part({
        iss: this.account.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: uri,
        iat: now,
        exp: now + 3600,
      });
    const signature = createSign('RSA-SHA256')
      .update(unsigned)
      .sign(this.account.private_key)
      .toString('base64url');

    const response = await this.http(uri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!response.ok || !body.access_token) {
      throw new TransientProviderError(`Google OAuth refused the service account (${response.status})`);
    }
    this.cached = {
      token: body.access_token,
      expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
    };
    return body.access_token;
  }
}

/**
 * `PUSH_PROVIDER=fcm` opts in, and then the project and the account must be
 * there: a half-configured deployment fails at boot rather than logging every
 * push as if it had been sent.
 */
export function fcmSenderFor(env: NodeJS.ProcessEnv = process.env): FcmSender {
  if (env['PUSH_PROVIDER'] !== 'fcm') return new LoggingFcmSender();
  const raw = env['FCM_SERVICE_ACCOUNT_JSON']?.trim();
  if (!raw) throw new Error('PUSH_PROVIDER=fcm needs FCM_SERVICE_ACCOUNT_JSON.');
  const json = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  const account = JSON.parse(json) as ServiceAccount;
  const projectId = env['FCM_PROJECT_ID']?.trim() || account.project_id;
  if (!projectId) throw new Error('PUSH_PROVIDER=fcm needs FCM_PROJECT_ID.');
  return new HttpFcmSender(projectId, account);
}

// --------------------------------------------------------------- WhatsApp

export interface WhatsAppTemplateMessage {
  /** E.164, as app_user.phone stores it. */
  readonly to: string;
  /** The provider's approved name for the template. */
  readonly templateName: string;
  readonly language: NotifyLanguage;
  /** In order: {{1}}, {{2}}, ... */
  readonly variables: readonly string[];
  /** The DLT-style id recorded against the wording, for the provider's records. */
  readonly dltTemplateId: string | null;
  readonly idempotencyKey: string;
}

/**
 * Sending an approved template. BSP-neutral: nothing here names a provider, and
 * the adapter below speaks the shape the WhatsApp Business Cloud API defined,
 * which most BSPs reproduce. A BSP with its own shape is one more class.
 */
export abstract class WhatsAppSender {
  abstract readonly provider: string;
  abstract send(message: WhatsAppTemplateMessage): Promise<Sent>;
}

export const WHATSAPP_SENDER = Symbol('WHATSAPP_SENDER');

export class LoggingWhatsAppSender extends WhatsAppSender {
  readonly provider = 'log';
  readonly sent: WhatsAppTemplateMessage[] = [];
  private readonly logger = new Logger('WhatsAppSender');
  private failures: Error[] = [];

  failNext(error: Error): void {
    this.failures.push(error);
  }

  reset(): void {
    this.sent.length = 0;
    this.failures = [];
  }

  send(message: WhatsAppTemplateMessage): Promise<Sent> {
    const failure = this.failures.shift();
    if (failure) return Promise.reject(failure);
    this.sent.push(message);
    this.logger.log(
      `WhatsApp not configured, so not sent. To ${message.to}: template ` +
        `${message.templateName} (${message.language}) ${JSON.stringify(message.variables)}`,
    );
    return Promise.resolve({ ref: `log-${this.sent.length}` });
  }
}

/**
 * `WHATSAPP_API_BASE` (the provider's endpoint), `WHATSAPP_API_TOKEN` and
 * `WHATSAPP_PHONE_NUMBER_ID` - the business number the messages leave from.
 */
export class HttpWhatsAppSender extends WhatsAppSender {
  readonly provider = 'whatsapp-http';

  constructor(
    private readonly base: string,
    private readonly token: string,
    private readonly phoneNumberId: string,
    private readonly http: typeof fetch = fetch,
  ) {
    super();
  }

  async send(message: WhatsAppTemplateMessage): Promise<Sent> {
    let response: Response;
    try {
      response = await this.http(`${this.base.replace(/\/$/, '')}/${this.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          // The provider wants digits, no plus.
          to: message.to.replace(/^\+/, ''),
          type: 'template',
          template: {
            name: message.templateName,
            language: { code: message.language },
            components: [
              {
                type: 'body',
                parameters: message.variables.map((text) => ({ type: 'text', text })),
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new TransientProviderError(`WhatsApp provider unreachable: ${(error as Error).message}`);
    }
    const body = (await response.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { message?: string; code?: number };
    };
    if (response.ok) return { ref: body.messages?.[0]?.id ?? null };

    const why = `WhatsApp ${response.status} ${body.error?.code ?? ''}: ${body.error?.message ?? ''}`;
    if (response.status === 429 || response.status >= 500) throw new TransientProviderError(why);
    throw new PermanentProviderError(why.trim());
  }
}

export function whatsAppSenderFor(env: NodeJS.ProcessEnv = process.env): WhatsAppSender {
  if (env['WHATSAPP_PROVIDER'] !== 'http') return new LoggingWhatsAppSender();
  const base = env['WHATSAPP_API_BASE']?.trim();
  const token = env['WHATSAPP_API_TOKEN']?.trim();
  const phoneNumberId = env['WHATSAPP_PHONE_NUMBER_ID']?.trim();
  if (!base || !token || !phoneNumberId) {
    throw new Error(
      'WHATSAPP_PROVIDER=http needs WHATSAPP_API_BASE, WHATSAPP_API_TOKEN and WHATSAPP_PHONE_NUMBER_ID.',
    );
  }
  return new PausableWhatsAppSender(new HttpWhatsAppSender(base, token, phoneNumberId));
}

/**
 * The real sender, behind the platform's pause switch (S4-PLT-23). Paused, a
 * message is logged and reported sent through "paused" - the delivery row says
 * plainly that nothing left the building.
 */
export class PausableWhatsAppSender extends WhatsAppSender {
  private readonly logger = new Logger('WhatsAppSender');

  constructor(private readonly inner: WhatsAppSender) {
    super();
  }

  get provider(): string {
    return isPaused('whatsapp') ? 'paused' : this.inner.provider;
  }

  send(message: WhatsAppTemplateMessage): Promise<Sent> {
    if (!isPaused('whatsapp')) return this.inner.send(message);
    this.logger.warn(`WhatsApp is paused by the platform, so not sent. To ${message.to}: template ${message.templateName}`);
    return Promise.resolve({ ref: null });
  }
}
