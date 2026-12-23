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
import { CounterPaymentsService } from './counter-payments.service';
import { CounterPaymentsController } from './counter-payments.controller';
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
  providers: [
    CommissionInvoicesService,
    PaymentsService,
    CounterPaymentsService,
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
    CounterPaymentsService,
    MandatesService,
    SettlementsService,
    PayoutProposalsService,
    CourseSalesService,
    CommissionInvoicesService,
    CreatorKycService,
    CreatorPayoutsService,
    PlatformPermissionGuard,
    Razorpay,
    SmsModule,
    OpenLearningModule,
  ],
})
export class PaymentsModule {}

/**
 * The school's money routes: fees, mandates, settlements, the commission
 * invoices a school is sent, and Razorpay's webhook.
 *
 * The webhook stays here because the platform has one Razorpay account and
 * Razorpay delivers to one URL (ADR-0025: payments are shared). A course
 * order and a fee order are reconciled by the same handler into the same
 * database, so learn-api sees a paid course the moment this service records it.
 */
@Module({
  imports: [PaymentsModule],
  controllers: [
    PaymentsController,
    PaymentWebhookController,
    InvoicePaymentsController,
    CounterPaymentsController,
    MandatesController,
    SettlementsController,
    CommissionInvoicesController,
  ],
})
export class PaymentsRoutesModule {}

/** A creator's KYC and payouts, and the platform's queues for both: LMS routes (S4-API-30). */
@Module({
  imports: [PaymentsModule],
  controllers: [CreatorKycController, CreatorKycQueueController, CreatorPayoutsController, PlatformCreatorPayoutsController],
})
export class CreatorMoneyRoutesModule {}
