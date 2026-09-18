import { Module } from '@nestjs/common';
import { PaymentsController, PaymentWebhookController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { Razorpay } from './razorpay';

@Module({
  controllers: [PaymentsController, PaymentWebhookController],
  providers: [PaymentsService, Razorpay],
  exports: [PaymentsService],
})
export class PaymentsModule {}
