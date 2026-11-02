import { Module } from '@nestjs/common';
import { StaffController } from './staff.controller';
import { StaffImportService } from './staff-import';
import { StaffService } from './staff.service';

@Module({
  controllers: [StaffController],
  providers: [StaffService, StaffImportService],
  exports: [StaffService, StaffImportService],
})
export class StaffModule {}
