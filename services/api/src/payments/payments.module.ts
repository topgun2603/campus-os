import { Module } from '@nestjs/common';
import { SmsModule } from '../sms/sms.module';
import { MandatesController } from './mandates.controller';
import { MandatesService } from './mandates.service';
import { PaymentsController, PaymentWebhookController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { Razorpay } from './razorpay';

/**
 * `SmsModule` because a debit cannot be taken without a notice first, and
 * the notice is an SMS. That is a regulatory dependency rather than a
 * convenience one: if messaging is unavailable, AutoPay must stop rather
 * than proceed quietly.
 */
@Module({
  imports: [SmsModule],
  controllers: [PaymentsController, PaymentWebhookController, MandatesController],
  providers: [PaymentsService, MandatesService, Razorpay],
  exports: [PaymentsService, MandatesService],
})
export class PaymentsModule {}
