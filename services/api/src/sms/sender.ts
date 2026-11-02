import { Injectable, Logger } from '@nestjs/common';
import { isPaused } from '../common/integration-pauses';

/**
 * Putting a message on a wire, behind one interface.
 *
 * Two implementations. `AwsSender` is the real one; `LoggingSender` is
 * what every environment without credentials gets, and it writes the
 * message to the log instead of sending it. That is not a stub for the
 * tests' benefit - it is what a developer wants locally, because the
 * alternative is either a silent no-op or a real SMS to a real phone
 * from somebody's laptop.
 */
export interface Outgoing {
  to: string;
  body: string;
  /** The registered header the school sends under. Six characters. */
  header: string;
  /** The school's DLT principal entity id. */
  entityId: string;
  /** The operator's id for the approved template. */
  templateId: string;
}

export interface Sent {
  /** The provider's own id, for asking them about it later. */
  ref: string | null;
  provider: string;
}

export abstract class SmsSender {
  abstract send(message: Outgoing): Promise<Sent>;
  /** What a record of this send should say it went through. */
  abstract readonly provider: string;
}

/**
 * No credentials, no send.
 *
 * Deliberately loud rather than silent: a developer who does not
 * realise SMS is unconfigured should see the message they expected a
 * parent to get, with its DLT ids, in their own logs.
 */
@Injectable()
export class LoggingSender extends SmsSender {
  readonly provider = 'log';
  private readonly logger = new Logger('SmsSender');

  send(message: Outgoing): Promise<Sent> {
    this.logger.log(
      `SMS not configured, so not sent. To ${message.to} as ${message.header} ` +
        `(entity ${message.entityId}, template ${message.templateId}): ${message.body}`,
    );
    return Promise.resolve({ ref: null, provider: this.provider });
  }
}

/**
 * AWS End User Messaging, per `ADR-0008`.
 *
 * The SDK rather than plain `fetch`, which is the opposite of the
 * choice `S2-PAY-01` made for Razorpay, and the reason is worth stating
 * so the inconsistency does not read as an accident. Razorpay is basic
 * auth over REST: a header and a URL. AWS is SigV4, which means
 * canonical request construction, a signing key derived per day per
 * region per service, and payload hashing - correct only if it is
 * exactly correct, and not something to hand-roll for the privilege of
 * one fewer dependency.
 *
 * Loaded through a dynamic import so the package is not required to
 * exist for the rest of the API to boot - the same shape as the
 * certificate renderer's Playwright.
 */
@Injectable()
export class AwsSender extends SmsSender {
  readonly provider = 'aws';
  private readonly logger = new Logger('SmsSender');
  private client: unknown;

  async send(message: Outgoing): Promise<Sent> {
    const { client, SendTextMessageCommand } = await this.load();

    /*
     * The DLT ids travel as India-specific attributes, not in the body.
     *
     * Without them the operator drops the message and nothing here
     * fails - the send succeeds, the delivery does not, and the school
     * finds out when a parent says they were never told.
     */
    const command = new SendTextMessageCommand({
      DestinationPhoneNumber: message.to,
      MessageBody: message.body,
      // Transactional: a fee reminder or an OTP must not be filtered as
      // marketing. A school sending genuine promotions registers a
      // separate header for them.
      MessageType: 'TRANSACTIONAL',
      OriginationIdentity: message.header,
      DestinationCountryParameters: {
        IN_ENTITY_ID: message.entityId,
        IN_TEMPLATE_ID: message.templateId,
      },
    });

    const response = (await (client as { send: (c: unknown) => Promise<unknown> }).send(
      command,
    )) as { MessageId?: string };

    return { ref: response.MessageId ?? null, provider: this.provider };
  }

  private async load(): Promise<{
    client: unknown;
    SendTextMessageCommand: new (input: unknown) => unknown;
  }> {
    /*
     * Imported by a name the bundler cannot see.
     *
     * `nest build` would otherwise try to resolve the package at build
     * time, and this API is deployed in images that have no reason to
     * carry an SMS SDK. The failure, if it is missing, is at the moment
     * somebody tries to send rather than at boot.
     */
    const name = '@aws-sdk/client-pinpoint-sms-voice-v2';
    const sdk = (await import(/* webpackIgnore: true */ name).catch(() => null)) as {
      PinpointSMSVoiceV2Client?: new (config: unknown) => unknown;
      SendTextMessageCommand?: new (input: unknown) => unknown;
    } | null;

    if (!sdk?.PinpointSMSVoiceV2Client || !sdk.SendTextMessageCommand) {
      throw new Error(
        `${name} is not installed, so SMS cannot be sent from this image. ` +
          'Install it, or leave SMS unconfigured and messages will be logged instead.',
      );
    }

    this.client ??= new sdk.PinpointSMSVoiceV2Client({
      region: process.env['AWS_REGION'] ?? 'ap-south-1',
    });
    this.logger.debug('AWS End User Messaging client ready');

    return { client: this.client, SendTextMessageCommand: sdk.SendTextMessageCommand };
  }
}

/**
 * Which sender a deployment gets.
 *
 * `SMS_PROVIDER=aws` opts in. Anything else, including unset, logs -
 * so no environment starts sending real messages because a variable was
 * copied from somewhere.
 */
export function senderFor(env: NodeJS.ProcessEnv = process.env): SmsSender {
  return env['SMS_PROVIDER'] === 'aws' ? new PausableSender(new AwsSender()) : new LoggingSender();
}

/**
 * The real sender, behind the platform's pause switch (S4-PLT-23). Paused, the
 * message is logged and recorded as sent through "paused". Sign-in codes do not
 * come through here, so a pause never locks anybody out.
 */
export class PausableSender extends SmsSender {
  private readonly logger = new Logger('SmsSender');

  constructor(private readonly inner: SmsSender) {
    super();
  }

  get provider(): string {
    return isPaused('sms') ? 'paused' : this.inner.provider;
  }

  async send(message: Outgoing): Promise<Sent> {
    if (!isPaused('sms')) return this.inner.send(message);
    this.logger.warn(`SMS is paused by the platform, so not sent. To ${message.to} as ${message.header}`);
    return { ref: null, provider: 'paused' };
  }
}
