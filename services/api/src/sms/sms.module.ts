import { Module } from '@nestjs/common';
import { SmsController } from './sms.controller';
import { SmsService } from './sms.service';

@Module({
  providers: [SmsService],
  exports: [SmsService],
})
export class SmsModule {}

/** The school's SMS routes; apart from SmsModule so importers do not register them (S4-API-30). */
@Module({
  imports: [SmsModule],
  controllers: [SmsController],
})
export class SmsRoutesModule {}