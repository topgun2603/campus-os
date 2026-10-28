import { Module } from '@nestjs/common';
import { CampusReach } from '../facilities/facilities.shared';
import { PaymentsModule } from '../payments/payments.module';
import { AlumniController } from './alumni.controller';
import { AlumniService } from './alumni.service';
import { DonationsController } from './donations.controller';
import { DonationsService } from './donations.service';

/**
 * Alumni (the opt-in register, give-back) and donations (campaigns,
 * donations, 80G receipts, Form 10BD) (S4-API-10). Donations are paid
 * through PaymentsModule's payment row and webhook; the webhook receipts a
 * donation through donation-receipts.ts, which depends on neither module.
 */
@Module({
  imports: [PaymentsModule],
  controllers: [AlumniController, DonationsController],
  providers: [CampusReach, AlumniService, DonationsService],
})
export class AlumniModule {}
