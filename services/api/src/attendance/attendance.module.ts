import { Module } from '@nestjs/common';
import { ClassComparisonModule } from '../class-comparison/class-comparison.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';

@Module({
  imports: [ClassComparisonModule],
  controllers: [AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
