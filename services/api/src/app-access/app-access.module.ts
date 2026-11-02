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
  // The platform's import centre gives a school's parents access (S4-PLT-29).
  exports: [AppAccessService],
})
export class AppAccessModule {}
