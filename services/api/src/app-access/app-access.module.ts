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
})
export class AppAccessModule {}
