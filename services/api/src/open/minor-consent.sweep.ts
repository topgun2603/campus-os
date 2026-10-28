import { Injectable, Logger } from '@nestjs/common';
import type { BeforeApplicationShutdown, OnApplicationBootstrap } from '@nestjs/common';
import { MinorConsentService } from './minor-consent.service';

/**
 * Deletes consent requests no parent answered in time (ADR-0020: an
 * unapproved request expires and its data is deleted).
 *
 * A lapsed link already works for nobody - every lookup asks expires_at >
 * now() - so this is about the data, not the door. Hourly by default;
 * OPEN_CONSENT_SWEEP_MS=0 turns the in-process timer off, for a scheduled
 * task calling purgeExpired() instead.
 */
@Injectable()
export class MinorConsentSweep implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(MinorConsentSweep.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly consents: MinorConsentService) {}

  onApplicationBootstrap(): void {
    const every = Number(process.env['OPEN_CONSENT_SWEEP_MS'] ?? 3_600_000);
    if (!process.env['DATABASE_URL'] || !(every > 0)) return;
    this.timer = setInterval(() => void this.sweep(), every);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async sweep(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      return await this.consents.purgeExpired();
    } catch (error) {
      this.logger.error(`Consent expiry sweep failed: ${(error as Error).message}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}
