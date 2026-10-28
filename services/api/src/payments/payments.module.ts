import { Module } from '@nestjs/common';
import { OpenLearningModule } from '../open/open.module';
import { SmsModule } from '../sms/sms.module';
import { CommissionInvoicesController } from './commission-invoices.controller';
import { CommissionInvoicesService } from './commission-invoices.service';
import { CourseSalesService } from './course-sales.service';
import { CreatorKycController, CreatorKycQueueController } from './creator-kyc.controller';
import { CreatorKycService } from './creator-kyc.service';
import { CreatorPayoutsController, PlatformCreatorPayoutsController } from './creator-payouts.controller';
import { CreatorPayoutsService } from './creator-payouts.service';
import { PlatformPermissionGuard } from '../platform/platform-permission';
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
  imports: [SmsModule, OpenLearningModule],
  controllers: [
    PaymentsController,
    PaymentWebhookController,
    InvoicePaymentsController,
    MandatesController,
    SettlementsController,
    CommissionInvoicesController,
    CreatorKycController,
    CreatorKycQueueController,
    CreatorPayoutsController,
    PlatformCreatorPayoutsController,
  ],
  providers: [
    CommissionInvoicesService,
    PaymentsService,
    MandatesService,
    SettlementsService,
    PayoutProposalsService,
    CourseSalesService,
    CreatorKycService,
    CreatorPayoutsService,
    PlatformPermissionGuard,
    Razorpay,
  ],
  exports: [
    PaymentsService,
    MandatesService,
    SettlementsService,
    CourseSalesService,
    CommissionInvoicesService,
    CreatorPayoutsService,
  ],
})
export class PaymentsModule {}
