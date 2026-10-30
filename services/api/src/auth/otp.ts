import { Injectable, Logger } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { fixedOtpFor, isFixedOtpPhone } from './dev-fixed-otp';

/** Six digits, which is what people expect to be asked to type from an SMS. */
export const OTP_LENGTH = 6;

/** Long enough to switch apps and read a message, short enough to be worthless later. */
export const OTP_TTL_SECONDS = 300;

/** Per challenge. The sixth wrong guess ends it rather than costing an attempt. */
export const OTP_MAX_ATTEMPTS = 5;

/** How many codes one number may be sent, and over what window. */
export const OTP_MAX_REQUESTS = 3;
export const OTP_REQUEST_WINDOW_MINUTES = 15;

/**
 * randomInt, not Math.random and not `% 1000000`.
 *
 * Math.random is not a cryptographic source, and taking a modulus of random
 * bytes biases the low codes. randomInt rejects and redraws to stay uniform.
 */
export function generateOtpCode(phone?: string): string {
  // Local-testing demo numbers only (S4-API-24); refused at boot in production.
  const fixed = phone ? fixedOtpFor(phone) : undefined;
  if (fixed) return fixed;
  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
}

export interface OtpMessage {
  readonly phone: string;
  readonly code: string;
  readonly tenantName: string;
  readonly expiresInSeconds: number;
}

/**
 * Sending is a separate concern with a two week lead time attached to it.
 *
 * Indian SMS requires DLT-registered templates through a provider (S2-OPS-03),
 * and registration takes weeks. Everything else about the flow - challenges,
 * expiry, throttling, verification - can be built and tested now against this
 * interface, and the real provider is one class.
 */
export abstract class OtpSender {
  abstract send(message: OtpMessage): Promise<void>;
}

/**
 * Development only. Writes the code to the log so a developer can sign in.
 *
 * Registered under a name that says what it does, so nobody has to wonder why
 * codes appear in the log, and so it is obvious in a production log that the
 * wrong sender is wired up.
 */
@Injectable()
export class LoggingOtpSender extends OtpSender {
  private readonly logger = new Logger('OtpSender(logging)');

  /**
   * The last code sent to each number, so a developer or a test can finish a
   * sign-in with no SMS provider configured.
   *
   * Safe to keep on this class because this class cannot run in production -
   * send() throws there. The real provider (S2-OPS-03) holds nothing.
   */
  private static readonly recent = new Map<string, string>();

  static lastCodeFor(phone: string): string | undefined {
    return LoggingOtpSender.recent.get(phone);
  }

  static forget(): void {
    LoggingOtpSender.recent.clear();
  }

  send(message: OtpMessage): Promise<void> {
    if (process.env['NODE_ENV'] === 'production') {
      // Failing is right. A silent no-op would look like a working sign-in
      // flow that nobody can complete.
      throw new Error(
        'LoggingOtpSender must not run in production. Configure the SMS provider (S2-OPS-03).',
      );
    }
    LoggingOtpSender.recent.set(message.phone, message.code);
    if (isFixedOtpPhone(message.phone)) {
      // The fixed code is known to the developer and is never written to a log.
      this.logger.log(`OTP sent to ${message.phone} (fixed demo code, not logged)`);
      return Promise.resolve();
    }
    this.logger.log(`OTP for ${message.phone}: ${message.code} (valid ${message.expiresInSeconds}s)`);
    return Promise.resolve();
  }
}
