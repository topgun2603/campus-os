import { Global, Module } from '@nestjs/common';
import { SmsModule } from '../sms/sms.module';
import { MyNotificationsController, WhatsAppTemplatesController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { FCM_SENDER, WHATSAPP_SENDER, fcmSenderFor, whatsAppSenderFor } from './senders';

/**
 * Push, WhatsApp and SMS notifications (S3-MOB-10).
 *
 * Global, so the services that have something to say (chat, homework,
 * attendance, payments) take a NotificationsService without importing a module,
 * and nothing about an existing module's wiring changes.
 *
 * The senders are chosen by environment (senders.ts) and are providers under
 * tokens so a test can reach the logging fakes and make them fail.
 */
@Global()
@Module({
  imports: [SmsModule],
  providers: [
    NotificationsService,
    { provide: FCM_SENDER, useFactory: () => fcmSenderFor() },
    { provide: WHATSAPP_SENDER, useFactory: () => whatsAppSenderFor() },
  ],
  exports: [NotificationsService, FCM_SENDER, WHATSAPP_SENDER],
})
export class NotificationsModule {}

/**
 * A person's notification inbox and the school's WhatsApp templates.
 *
 * Apart from the global module because learn-api needs NotificationsService -
 * a course sale sends a receipt - without serving a school's templates.
 */
@Module({
  controllers: [MyNotificationsController, WhatsAppTemplatesController],
})
export class NotificationsRoutesModule {}
