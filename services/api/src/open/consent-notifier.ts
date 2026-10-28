import { Injectable, Logger } from '@nestjs/common';

/**
 * What a parent is texted about a learner's consent request.
 *
 * request   a code and the link to the consent page, to approve or decline.
 * withdraw  a code only, to withdraw a consent already given.
 */
export interface ConsentMessage {
  readonly phone: string;
  readonly kind: 'request' | 'withdraw';
  readonly code: string;
  readonly firstName: string;
  /** MARKETPLACE_ORIGIN/consent/<token>. Absent for a withdrawal code. */
  readonly link?: string | undefined;
  readonly expiresInSeconds: number;
}

/**
 * Sending, behind one interface, as for sign-in codes (OtpSender).
 *
 * The text a parent gets needs a DLT-registered template like every other SMS
 * in India, and the platform's templates arrive with the SMS provider
 * (S2-OPS-03). Everything else - who is texted, when, how often, what the code
 * proves - is built and tested against this.
 */
export abstract class ConsentNotifier {
  abstract send(message: ConsentMessage): Promise<void>;
}

/**
 * Development and tests only. Writes the message to the log.
 *
 * Refuses to run in production, like LoggingOtpSender: a silent no-op would
 * be a consent flow no parent can ever complete.
 */
@Injectable()
export class LoggingConsentNotifier extends ConsentNotifier {
  private readonly logger = new Logger('ConsentNotifier(logging)');
  private static readonly recent = new Map<string, ConsentMessage>();

  /** The last message to a phone, so a test can play the parent. */
  static lastFor(phone: string): ConsentMessage | undefined {
    return LoggingConsentNotifier.recent.get(phone);
  }

  static forget(): void {
    LoggingConsentNotifier.recent.clear();
  }

  send(message: ConsentMessage): Promise<void> {
    if (process.env['NODE_ENV'] === 'production') {
      throw new Error(
        'LoggingConsentNotifier must not run in production. Configure the SMS provider (S2-OPS-03).',
      );
    }
    LoggingConsentNotifier.recent.set(message.phone, message);
    this.logger.log(
      `Consent ${message.kind} for ${message.firstName} to ${message.phone}: code ${message.code}` +
        (message.link ? `, ${message.link}` : ''),
    );
    return Promise.resolve();
  }
}

/**
 * Where the marketplace lives, from MARKETPLACE_ORIGIN (ADR-0020: the name and
 * domain are not chosen, so no code holds a literal host).
 *
 * Null when unset or unusable, and the caller refuses to start a consent
 * request it could not link to. https only in production.
 */
export function marketplaceOrigin(): string | null {
  const raw = process.env['MARKETPLACE_ORIGIN']?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const secure = url.protocol === 'https:';
  if (!secure && (process.env['NODE_ENV'] === 'production' || url.protocol !== 'http:')) return null;
  return url.origin;
}
