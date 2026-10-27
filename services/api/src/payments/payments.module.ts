import { Module } from '@nestjs/common';
import { SmsModule } from '../sms/sms.module';
import { CourseSalesService } from './course-sales.service';
import { InvoicePaymentsController } from './invoice-payments.controller';
import { MandatesController } from './mandates.controller';
import { MandatesService } from './mandates.service';
import { PaymentsController, PaymentWebhookController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { Razorpay } from './razorpay';
import { PayoutProposalsService } from './payout-proposals.service';
import { SettlementsController } from './settlements.controller';
import { SettlementsService } from './settlements.service';

/**
 * `SmsModule` because a debit cannot be taken without a notice first, and
 * the notice is an SMS. That is a regulatory dependency rather than a
 * convenience one: if messaging is unavailable, AutoPay must stop rather
 * than proceed quietly.
 */
@Module({
  imports: [SmsModule],
  controllers: [
    PaymentsController,
    PaymentWebhookController,
    InvoicePaymentsController,
    MandatesController,
    SettlementsController,
  ],
  providers: [
    PaymentsService,
    MandatesService,
    SettlementsService,
    PayoutProposalsService,
    CourseSalesService,
    Razorpay,
  ],
  exports: [PaymentsService, MandatesService, SettlementsService, CourseSalesService],
})
export class PaymentsModule {}
