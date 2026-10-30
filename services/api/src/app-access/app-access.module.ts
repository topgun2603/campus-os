import { Module } from '@nestjs/common';
import { SmsModule } from '../sms/sms.module';
import {
  GuardianAccessController,
  PupilLoginController,
  StaffLoginController,
} from './app-access.controller';
import { AppAccessService } from './app-access.service';

@Module({
  imports: [SmsModule],
  controllers: [GuardianAccessController, PupilLoginController, StaffLoginController],
  providers: [AppAccessService],
  // The roster import links guardians and staff logins inside its own transaction.
  exports: [AppAccessService],
})
export class AppAccessModule {}
