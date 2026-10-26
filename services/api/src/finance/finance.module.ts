import { Module } from '@nestjs/common';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { StudentFeesService } from './student-fees.service';

@Module({
  controllers: [FinanceController],
  providers: [FinanceService, StudentFeesService],
  exports: [FinanceService],
})
export class FinanceModule {}
